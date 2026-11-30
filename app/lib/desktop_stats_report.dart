import 'dart:convert';
import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'data_store.dart';

/// 与 PC 端（src-tauri/lib.rs）一致的统计上报：随心跳写入两个公开 Gist。
///
/// 之前 Flutter App 只写诊断 Gist（deb09e...），所以管理端「数据分析」和「登录打卡」
/// 都看不到手机端——那两个面板分别读 counter.json 和 login-log.json。
/// 本模块照搬 PC 端 heartbeat 的写入格式：
///   1) counter.json：只更新本设备 online_users[deviceId] = {t,nick,src:'mobile',os}
///      （保留其他设备与其它字段，绝不整体覆盖）
///   2) login-log.json：每个本地自然天第一次追加 {nick,ts}（天级去重）
class DesktopStatsReport {
  static const counterGistId = 'e1bd9a5139e1c4e011bfea707e917d61';
  static const counterFile = 'counter.json';
  static const loginGistId = '51e7030023fa57de40aaf59bc48e9969';
  static const loginFile = 'login-log.json';

  static const _lastCheckinKey = 'mobile_last_checkin_day';
  static final DesktopStatsReport I = DesktopStatsReport._();
  DesktopStatsReport._();
  bool _writing = false;
  bool _visitCounted = false;   // 本次会话是否已计过访问

  /// 手机每次心跳都调：done(online更新) + 每天一次 checkin。
  /// 与 PC 端 Rust 心跳同节奏（App 端每 5 分钟一次）。
  Future<void> report({required String deviceId, required String nick, required String os}) async {
    if (_writing) return;
    _writing = true;
    try {
      // 本次启动计一次「访问」（等价 PC 打开一次页面）。心跳 5 分钟一次，绝不能每次都加。
      await _countVisitOnce(deviceId: deviceId, nick: nick, os: os);
      await _updateOnline(deviceId: deviceId, nick: nick, os: os);
      await _dailyCheckin(nick: nick);
    } catch (e) {
      debugPrint('[统计上报] 异常: $e');
    } finally {
      _writing = false;
    }
  }

  Future<Map<String, String>> _authHeaders() async {
    final tok = await GistClient.fetchToken();
    return {
      'User-Agent': 'TFJL-App-Heartbeat/1.0',
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      if (tok.isNotEmpty) 'Authorization': 'token $tok',
    };
  }

  /// 每次启动计一次访问：完全照搬网页 `updateCounter(type:'visit')` 的口径 ——
  /// device_visits[设备]+1、daily_device_visits[今天][设备].v/a+1、sources.app_visits+1、
  /// daily_stats[今天].visits/app_visits+1、hourly_visits[小时]+1、unique_users 去重登记。
  /// 之前 App 只写 online_users，所以「访问次数/数据分析」里手机端是 0。
  Future<void> _countVisitOnce({required String deviceId, required String nick, required String os}) async {
    if (_visitCounted) return;
    _visitCounted = true;
    try {
      final h = await _authHeaders();
      final uri = Uri.parse('https://api.github.com/gists/$counterGistId');
      final g = await http.get(uri, headers: h).timeout(const Duration(seconds: 20));
      if (g.statusCode != 200) { _visitCounted = false; return; }
      final gj = jsonDecode(g.body) as Map<String, dynamic>;
      final files = gj['files'] as Map<String, dynamic>?;
      final f = files?[counterFile] as Map<String, dynamic>?;
      var content = f?['content']?.toString() ?? '{}';
      if (f?['truncated'] == true && f?['raw_url'] != null) {
        final r2 = await http.get(Uri.parse(f!['raw_url'].toString()), headers: h).timeout(const Duration(seconds: 25));
        content = r2.body;
      }
      Map<String, dynamic> c;
      try { c = jsonDecode(content) as Map<String, dynamic>; } catch (_) { c = {}; }

      final now = DateTime.now();
      final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
      int asInt(dynamic v) => (v is num) ? v.toInt() : int.tryParse(v?.toString() ?? '') ?? 0;

      // ① 按设备累计（total_visits = 各设备求和）
      final dv = (c['device_visits'] is Map) ? (c['device_visits'] as Map) : <String, dynamic>{};
      if (dv.isEmpty && asInt(c['total_visits']) > 0) dv['_legacy'] = asInt(c['total_visits']);
      dv[deviceId] = asInt(dv[deviceId]) + 1;
      c['device_visits'] = dv;
      var sum = 0;
      dv.forEach((k, v) => sum += asInt(v));
      c['total_visits'] = sum;

      // ② 当日按设备明细（a = APP 访问）
      final ddv = (c['daily_device_visits'] is Map) ? (c['daily_device_visits'] as Map) : <String, dynamic>{};
      final dayMap = (ddv[today] is Map) ? (ddv[today] as Map) : <String, dynamic>{};
      final ent = (dayMap[deviceId] is Map) ? Map<String, dynamic>.from(dayMap[deviceId] as Map) : <String, dynamic>{'v': 0, 'a': 0, 'w': 0};
      ent['v'] = asInt(ent['v']) + 1;
      ent['a'] = asInt(ent['a']) + 1;
      dayMap[deviceId] = ent;
      ddv[today] = dayMap;
      c['daily_device_visits'] = ddv;

      // ③ 来源累计
      final src = (c['sources'] is Map) ? Map<String, dynamic>.from(c['sources'] as Map) : <String, dynamic>{};
      src['app_visits'] = asInt(src['app_visits']) + 1;
      if (!src.containsKey('web_visits')) src['web_visits'] = 0;
      c['sources'] = src;

      // ④ 当日统计 + 时段
      final ds = (c['daily_stats'] is Map) ? (c['daily_stats'] as Map) : <String, dynamic>{};
      final dst = (ds[today] is Map) ? Map<String, dynamic>.from(ds[today] as Map) : <String, dynamic>{};
      dst['visits'] = asInt(dst['visits']) + 1;
      dst['app_visits'] = asInt(dst['app_visits']) + 1;
      final hv = (dst['hourly_visits'] is List)
          ? (dst['hourly_visits'] as List).map(asInt).toList()
          : List<int>.filled(24, 0);
      while (hv.length < 24) {
        hv.add(0);
      }
      hv[now.hour] = hv[now.hour] + 1;
      dst['hourly_visits'] = hv;
      ds[today] = dst;
      c['daily_stats'] = ds;

      // ⑤ 新设备登记（设备数/平台归属用）
      final uu = (c['unique_users'] is List) ? (c['unique_users'] as List).map((e) => e.toString()).toList() : <String>[];
      if (!uu.contains(deviceId)) {
        uu.add(deviceId);
        c['unique_users'] = uu;
        c['total_users'] = uu.length;
        final up = (c['user_platforms'] is Map) ? Map<String, dynamic>.from(c['user_platforms'] as Map) : <String, dynamic>{};
        up[deviceId] = 'mobile';
        c['user_platforms'] = up;
      }

      final ok = await http.patch(uri, headers: h,
          body: jsonEncode({'files': {counterFile: {'content': jsonEncode(c)}}})).timeout(const Duration(seconds: 25));
      if (ok.statusCode >= 300) {
        _visitCounted = false;   // 失败下个心跳重试
        debugPrint('[统计上报] 访问计数写入 ${ok.statusCode}');
      } else {
        debugPrint('[统计上报] 已计一次访问 ($deviceId)');
      }
    } catch (e) {
      _visitCounted = false;
      debugPrint('[统计上报] 访问计数异常: $e');
    }
  }

  /// 读 counter.json → 只改本设备在线条目 → PATCH 回去（保留其他设备）。
  Future<void> _updateOnline({required String deviceId, required String nick, required String os}) async {
    try {
      final h = await _authHeaders();
      final uri = Uri.parse('https://api.github.com/gists/$counterGistId');
      final g = await http.get(uri, headers: h).timeout(const Duration(seconds: 20));
      if (g.statusCode == 403) return; // 限流：本次跳过，下个 tick 再试
      if (g.statusCode != 200) {
        debugPrint('[统计上报] counter GET ${g.statusCode}');
        return;
      }
      final gj = jsonDecode(g.body) as Map<String, dynamic>;
      final files = gj['files'] as Map<String, dynamic>?;
      final f = files?[counterFile] as Map<String, dynamic>?;
      var content = f?['content']?.toString() ?? '{}';
      if (f?['truncated'] == true && f?['raw_url'] != null) {
        final r2 = await http.get(Uri.parse(f!['raw_url'].toString()), headers: h).timeout(const Duration(seconds: 25));
        content = r2.body;
      }
      Map<String, dynamic> counter;
      try { counter = jsonDecode(content) as Map<String, dynamic>; } catch (_) { counter = {}; }
      final online = (counter['online_users'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
      final exist = online[deviceId] as Map?;
      final finalNick = (exist?['nick']?.toString().isNotEmpty == true) ? exist!['nick'].toString() : nick;
      online[deviceId] = {
        't': DateTime.now().millisecondsSinceEpoch,
        'nick': finalNick,
        'src': 'mobile', // PC=app、网页=web、手机=mobile（面板 _platInfo 据此显示 📱/🍎）
        'os': os,
      };
      counter['online_users'] = online;
      final body = jsonEncode({'files': {counterFile: {'content': jsonEncode(counter)}}});
      final p = await http.patch(uri, headers: h, body: body).timeout(const Duration(seconds: 20));
      if (p.statusCode != 200 && p.statusCode != 201) {
        debugPrint('[统计上报] counter PATCH ${p.statusCode}');
      }
    } catch (e) {
      debugPrint('[统计上报] online 失败: $e');
    }
  }

  /// 每个本地自然天第一次：读 login-log.json → 追加 {nick,ts} → PATCH（天级去重）。
  Future<void> _dailyCheckin({required String nick}) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final today = DateTime.now().toString().substring(0, 10);
      if (prefs.getString(_lastCheckinKey) == today) return; // 本机今天已打卡

      final h = await _authHeaders();
      final uri = Uri.parse('https://api.github.com/gists/$loginGistId');
      final g = await http.get(uri, headers: h).timeout(const Duration(seconds: 20));
      if (g.statusCode == 403) return;
      if (g.statusCode != 200) {
        debugPrint('[统计上报] login GET ${g.statusCode}');
        return;
      }
      final gj = jsonDecode(g.body) as Map<String, dynamic>;
      final files = gj['files'] as Map<String, dynamic>?;
      final f = files?[loginFile] as Map<String, dynamic>?;
      var content = f?['content']?.toString() ?? '[]';
      if (f?['truncated'] == true && f?['raw_url'] != null) {
        final r2 = await http.get(Uri.parse(f!['raw_url'].toString()), headers: h).timeout(const Duration(seconds: 25));
        content = r2.body;
      }
      List arr;
      try { arr = jsonDecode(content) as List; } catch (_) { arr = []; }
      // Gist 层再做一次天级去重（本地记录被清过也不重复打）
      final now = DateTime.now().millisecondsSinceEpoch;
      final todayLocal = DateTime.now().toString().substring(0, 10);
      for (var i = arr.length - 1; i >= 0 && i >= arr.length - 30; i--) {
        final e = arr[i];
        if (e is Map && e['nick']?.toString() == nick) {
          final ts = (e['ts'] as num?)?.toInt() ?? 0;
          if (ts > 0 && DateTime.fromMillisecondsSinceEpoch(ts).toString().substring(0, 10) == todayLocal) {
            await prefs.setString(_lastCheckinKey, today);
            return;
          }
        }
      }
      arr.add({'nick': nick, 'ts': now});
      while (arr.length > 20000) arr.removeAt(0);
      final body = jsonEncode({'files': {loginFile: {'content': jsonEncode(arr)}}});
      final p = await http.patch(uri, headers: h, body: body).timeout(const Duration(seconds: 20));
      if (p.statusCode == 200 || p.statusCode == 201) {
        await prefs.setString(_lastCheckinKey, today);
        debugPrint('[统计上报] 今日打卡已写入 ($nick)');
      } else {
        debugPrint('[统计上报] login PATCH ${p.statusCode}');
      }
    } catch (e) {
      debugPrint('[统计上报] checkin 失败: $e');
    }
  }
}
