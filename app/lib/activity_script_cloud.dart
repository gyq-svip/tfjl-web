import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';
import 'data_store.dart';

/// 🏆 活动阵容脚本规则云端共享（与 web activity-script-cloud.js 同格式）
/// 存 masterGist 的 activity_script_rules.json：{ v:1, ts, groups: { "activity_d1_A": {...rules} } }
/// 本地缓存秒开，后台读云端覆盖；编辑后写本地 + 写云端供 web 读取。
class ActivityScriptCloud {
  static const file = 'activity_script_rules.json';
  static const _cacheKey = 'tfjl_activity_script_rules_v1';
  static Map<String, dynamic>? _cache;

  static String groupKey(String tab, String lid, String side) =>
      '${tab.isEmpty ? 'activity' : tab}_${lid}_${side.isEmpty ? 'A' : side}';

  static Map<String, dynamic> _norm(dynamic d) {
    if (d is! Map) return <String, dynamic>{'v': 1, 'ts': 0, 'groups': <String, dynamic>{}};
    final m = Map<String, dynamic>.from(d);
    m.putIfAbsent('v', () => 1);
    m.putIfAbsent('ts', () => 0);
    if (m['groups'] is! Map) m['groups'] = <String, dynamic>{};
    return m;
  }

  static Future<Map<String, dynamic>> _local() async {
    if (_cache != null) return _cache!;
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_cacheKey);
      if (txt != null && txt.isNotEmpty) {
        _cache = _norm(jsonDecode(txt));
        return _cache!;
      }
    } catch (_) {}
    _cache = _norm(null);
    return _cache!;
  }

  static Future<void> _saveLocal(Map<String, dynamic> d) async {
    _cache = d;
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_cacheKey, jsonEncode(d));
    } catch (_) {}
  }

  /// 读云端（raw直链优先，无限流快），失败返回 null
  static Future<Map<String, dynamic>?> _readCloud() async {
    try {
      final txt = await GistClient.readFile(GistClient.masterGist, file)
          .timeout(const Duration(seconds: 20));
      if (txt != null && txt.isNotEmpty && txt.trimLeft().startsWith('{')) {
        return _norm(jsonDecode(txt));
      }
    } catch (_) {}
    return null;
  }

  /// 先返回本地缓存秒开，后台静默拉云端覆盖（返回最新已知数据）
  /// onCloud: 后台拉到较新云端规则时回调，供界面无感更新（不阻塞首屏）
  static Future<Map<String, dynamic>> loadAll({void Function(Map<String, dynamic> cloud)? onCloud}) async {
    final local = await _local();
    _readCloud().then((cloud) async {
      if (cloud != null && (cloud['ts'] as num? ?? 0) >= (local['ts'] as num? ?? 0)) {
        await _saveLocal(cloud);
        onCloud?.call(cloud);
      }
    });
    return local;
  }

  /// 公开读云端（供弹窗后台静默刷新用，不阻塞首屏）
  static Future<Map<String, dynamic>?> fetchCloud() => _readCloud();

  /// 强制刷新云端（需要马上拿最新规则时用）
  static Future<Map<String, dynamic>> refresh() async {
    final cloud = await _readCloud();
    if (cloud != null) {
      await _saveLocal(cloud);
      return cloud;
    }
    return await _local();
  }

  static Map<String, dynamic>? get(String key, Map<String, dynamic> all) {
    final g = all['groups'];
    if (g is! Map) return null;
    final v = g[key];
    return v is Map ? Map<String, dynamic>.from(v) : null;
  }

  static Future<bool> save(String key, Map<String, dynamic> rules) async {
    final all = await _local();
    final groups = Map<String, dynamic>.from(all['groups'] as Map);
    groups[key] = rules;
    all['groups'] = groups;
    all['ts'] = DateTime.now().millisecondsSinceEpoch;
    await _saveLocal(all);
    try {
      return await GistClient.writeFile(GistClient.masterGist, file, jsonEncode(all));
    } catch (_) {
      return false;
    }
  }
}
