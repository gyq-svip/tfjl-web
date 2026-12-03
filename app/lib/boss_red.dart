import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'data_store.dart';

/// 🛡️ Boss 减伤参考（手机端只读）—— 移植自网页 app-core.js 的 Boss减伤计算器。
/// 数据源：全网共享公开 Gist boss_reduction.json（管理员在网页后台「🛡️ Boss减伤管理」维护），
///   手机端只读取、不写入。raw 直链读，无限流；失败退回本地缓存（离线也能看上次数据）。
/// 数据结构：{ '寒冰': {'200':{'info':'...'},...}, '暗月':{...}, '漩涡':{...},
///            '深海': { 'Boss名': {'130':{'info':'...'},...}, ... } }
class BossRedSystem {
  static const gistId = '3d9b72b00cddf7e15ba5da5e82c4c8e9';
  static const fileName = 'boss_reduction.json';
  static const sections = ['寒冰', '暗月', '漩涡', '深海'];
  static const waveMax = {'寒冰': 210, '暗月': 210, '漩涡': 210, '深海': 210};

  Map<String, dynamic> _data = {};
  bool _loaded = false;
  String _error = '';
  String get error => _error;

  Future<void> load({bool force = false}) async {
    if (_loaded && !force) return;
    _loaded = true;
    // 先读本地缓存兜底
    final cached = await _readCache();
    if (cached != null) _data = cached;
    // 再拉云端（公开 Gist，raw 直链，无需 token）
    try {
      final txt = await GistClient.readFile(gistId, fileName)
          .timeout(const Duration(seconds: 20));
      if (txt != null && txt.isNotEmpty) {
        final d = jsonDecode(txt);
        if (d is Map) {
          final parsed = <String, dynamic>{};
          for (final s in sections) {
            final v = d[s];
            parsed[s] = (v is Map) ? Map<String, dynamic>.from(v) : <String, dynamic>{};
          }
          _data = parsed;
          _error = '';
          await _writeCache(txt);
          return;
        }
      }
      _error = cached == null ? '云端暂无数据（管理员尚未配置）' : '';
    } catch (e) {
      _error = cached == null ? '读取失败：$e' : '';
    }
  }

  bool get hasData => _data.values.any((v) => v is Map && v.isNotEmpty);

  /// 某板块的波次→info 映射（深海需传 boss 名）
  Map<String, dynamic> waves(String section, {String? boss}) {
    final s = _data[section];
    if (s is! Map) return {};
    if (section == '深海') {
      if (boss == null || boss.isEmpty) return {};
      final b = s[boss];
      return (b is Map) ? Map<String, dynamic>.from(b) : {};
    }
    return Map<String, dynamic>.from(s);
  }

  /// 深海的 Boss 名列表
  List<String> get deepBosses {
    final s = _data['深海'];
    if (s is! Map) return [];
    return s.keys.map((k) => k.toString()).toList();
  }

  /// 某板块最大波次（有数据则取最大配置的波次，否则用默认 210）
  int maxWave(String section, {String? boss}) {
    var max = waveMax[section] ?? 210;
    for (final k in waves(section, boss: boss).keys) {
      final n = int.tryParse(k) ?? 0;
      if (n > max) max = ((n + 9) ~/ 10) * 10;
    }
    return max;
  }

  /// 某波次的减伤 info 文本（空=暂无数据）
  String info(String section, int wave, {String? boss}) {
    final e = waves(section, boss: boss)[wave.toString()];
    if (e is Map) return (e['info'] ?? '').toString();
    return '';
  }

  Future<File?> _cacheFile() async {
    try {
      final dir = await getApplicationSupportDirectory();
      return File('${dir.path}${Platform.pathSeparator}boss_red_cache.json');
    } catch (_) { return null; }
  }

  Future<Map<String, dynamic>?> _readCache() async {
    try {
      final f = await _cacheFile();
      if (f == null || !await f.exists()) return null;
      final d = jsonDecode(await f.readAsString());
      if (d is! Map) return null;
      final parsed = <String, dynamic>{};
      for (final s in sections) {
        final v = d[s];
        parsed[s] = (v is Map) ? Map<String, dynamic>.from(v) : <String, dynamic>{};
      }
      return parsed;
    } catch (_) { return null; }
  }

  Future<void> _writeCache(String raw) async {
    try {
      final f = await _cacheFile();
      if (f != null) await f.writeAsString(raw);
    } catch (_) {}
  }
}
