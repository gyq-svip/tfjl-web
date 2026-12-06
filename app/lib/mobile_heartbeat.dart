import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'data_store.dart';
import 'telemetry.dart';
import 'desktop_stats_report.dart';

/// 手机在线心跳 —— 上报到诊断 Gist（与桌面托盘同款），platform='mobile'。
/// 网页诊断面板会显示 📱 手机在线（昵称·版本·平台）。
class MobileHeartbeat {
  // 诊断 Gist（与网页 app-core.js 的 DIAG_GIST_ID 一致）
  static const diagGistId = 'deb09eba308f044c3b78935507972717';
  static const _deviceKey = 'mobile_device_anonid';
  static const _nickKey = 'mobile_heartbeat_nick';
  static const _lastKey = 'mobile_heartbeat_last';
  static const appVersion = '1.9.8';

  Timer? _timer;
  bool _writing = false;
  bool _again = false;
  static final MobileHeartbeat I = MobileHeartbeat._();
  MobileHeartbeat._();

  /// APP 启动后调用：立即上报一次 + 每 5 分钟心跳（面板在线阈值通常 30~60 分钟）
  void start() {
    _tick();
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(minutes: 5), (_) => _tick());
  }

  void stop() { _timer?.cancel(); _timer = null; }

  /// 门禁注册完昵称后立即补报一次（否则要等下一个 5 分钟心跳才带上昵称）
  void pokeNow() { _tick(); }

  Future<void> _tick() async {
    if (_writing) { _again = true; return; }
    _writing = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      var anonId = prefs.getString(_deviceKey) ?? '';
      if (anonId.isEmpty) {
        anonId = 'm' + DateTime.now().microsecondsSinceEpoch.toString().substring(6);
        await prefs.setString(_deviceKey, anonId);
      }
      // 注册昵称（与网页 TFJL_UserName 同名同义）：老用户的旧键做兼容兜底
      final nick = prefs.getString('TFJL_UserName')?.isNotEmpty == true
          ? prefs.getString('TFJL_UserName')!
          : (prefs.getString(_nickKey) ?? '手机用户');
      final now = DateTime.now().millisecondsSinceEpoch;
      final tel = Telemetry.I.snapshot();
      // 🔴 2026-12-03 读旧 entries 并合并本次操作计数（网页同款累加，避免每次心跳覆盖成0）
      final mergedEntries = await _mergedEntries(anonId, tel);
      // 与网页 payload 同构，platform='mobile' 是关键标识
      final payload = {
        'anonId': anonId,
        'deviceId': anonId,
        'nick': nick,
        'lastUpload': now,
        'heartbeat': true,
        'writeOk': true,
        'appVersion': appVersion,
        'appExeVersion': appVersion,
        'platform': 'mobile',
        // 🔴 2026-11-24 系统标识：后台区分「📱 安卓 / 🍎 苹果 / 🖥️ PC / 🌐 网页」
        'os': Platform.isIOS ? 'ios' : (Platform.isAndroid ? 'android' : 'other'),
        'day': DateTime.now().toString().substring(0, 10),
        'dayUploads': 1,
        // 🔴 2026-12-03 修复手机用户"总操作数全是0"：面板从 entries[].count 统计，
        //   原来写死空数组。这里把 actionCounts/pageViews 转成 entries（gistId='feature'=非写入本地操作），
        //   并读取旧文件 entries 累加，和网页/桌面端口径一致。
        'entries': mergedEntries,
        'reportCount': 1,
        // 📊 操作/异常/会话（仅操作名与计数，不含阵容内容/卡名）
        'events': tel['events'],
        'session': tel['session'],
        'actionCounts': tel['actionCounts'],
        'pageViews': tel['pageViews'],
        'pageMs': tel['pageMs'],
        'dropped': tel['dropped'],
      };
      final ok = await GistClient.writeFile(diagGistId, 'diag-$anonId.json', jsonEncode(payload));
      if (ok) {
        await prefs.setInt(_lastKey, now);
        await Telemetry.I.confirmFlush((tel['seq'] as num?)?.toInt() ?? 0);
      }
      debugPrint('[心跳] 手机在线上报 ${ok ? '成功' : '失败'} ($anonId)');
      // 🔴 和 PC 端一样随心跳写统计：管理端「数据分析」读 counter.json、「登录打卡」读 login-log.json，
      //    之前手机只写诊断 Gist，所以两个面板都看不到安卓/苹果 APP。
      await DesktopStatsReport.I.report(
        deviceId: anonId,
        nick: nick,
        os: Platform.isIOS ? 'ios' : (Platform.isAndroid ? 'android' : 'other'),
      );
    } catch (e) {
      debugPrint('[心跳] 异常: $e');
    } finally {
      _writing = false;
      if (_again) {
        _again = false;
        _tick();
      }
    }
  }

  /// 🔴 2026-12-03 构造 entries 并合并旧文件（与网页 _mergeDiagEntries 同口径）:
  ///   手机埋点 actionCounts/pageViews → entries {fn, gistId:'feature', count}（非写入本地操作）
  ///   这样管理端「全量上报文件」的总操作数/非写入列不再全是0。
  Future<List<Map<String, dynamic>>> _mergedEntries(String anonId, Map<String, dynamic> tel) async {
    final acc = <String, int>{};
    // 本次埋点：操作名→次数 + 页面浏览→次数
    final ac = tel['actionCounts'];
    if (ac is Map) ac.forEach((k, v) { final n = v is int ? v : int.tryParse(v.toString()) ?? 0; if (n > 0) acc[k.toString()] = (acc[k.toString()] ?? 0) + n; });
    final pv = tel['pageViews'];
    if (pv is Map) pv.forEach((k, v) { final n = v is int ? v : int.tryParse(v.toString()) ?? 0; if (n > 0) acc['页面:$k'] = (acc['页面:$k'] ?? 0) + n; });
    // 读旧文件的 entries 累加（防止每次心跳覆盖历史）
    try {
      final old = await GistClient.readFileApiFirst(diagGistId, 'diag-$anonId.json')
          .timeout(const Duration(seconds: 10));
      if (old != null && old.isNotEmpty) {
        final p = jsonDecode(old);
        final es = (p is Map ? p['entries'] : null);
        if (es is List) {
          for (final e in es) {
            if (e is! Map) continue;
            final fn = e['fn']?.toString() ?? '';
            final n = e['count'] is int ? e['count'] as int : (int.tryParse(e['count']?.toString() ?? '') ?? 0);
            if (fn.isNotEmpty && n > 0) acc[fn] = (acc[fn] ?? 0) + n;
          }
        }
      }
    } catch (_) {}
    return acc.entries.map((e) => <String, dynamic>{'fn': e.key, 'gistId': 'feature', 'count': e.value}).toList();
  }

  /// 🔴 管理员远程改名（对齐网页 applyServerNickOverride）：
  /// 读本机 diag-<anonId>.json，若管理员打了 nickManagedByAdmin 且服务器 nick ≠ 本机 → 覆盖本机注册昵称。
  /// 返回是否发生了覆盖（用于刷新界面）。
  Future<bool> applyAdminNickOverride() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final anonId = prefs.getString(_deviceKey) ?? '';
      if (anonId.isEmpty) return false;
      final txt = await GistClient.readFile(diagGistId, 'diag-$anonId.json');
      if (txt == null || txt.isEmpty) return false;
      final obj = jsonDecode(txt);
      if (obj is! Map || obj['nickManagedByAdmin'] != true) return false;
      final payload = obj['payload'];
      final serverNick = (payload is Map ? payload['nick'] : null) ?? obj['nick'] ?? '';
      if (serverNick.toString().isEmpty) return false;
      if (serverNick.toString() == (prefs.getString('TFJL_UserName') ?? '')) return false;
      await prefs.setString('TFJL_UserName', serverNick.toString());
      debugPrint('[昵称管理] 已应用管理员远程昵称: ${prefs.getString('TFJL_UserName')} → $serverNick');
      return true;
    } catch (e) {
      debugPrint('[昵称管理] 应用服务器昵称失败(降级): $e');
      return false;
    }
  }
}
