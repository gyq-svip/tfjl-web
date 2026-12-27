import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// 云端 ROM 条目（来自 Gitee tfjl-app-store/games/<system>/index.json）
class GameRom {
  const GameRom({
    required this.name,
    required this.file,
    required this.size,
    required this.sha,
  });

  final String name;
  final String file;
  final int size;
  final String sha;

  factory GameRom.fromJson(Map<String, dynamic> j) => GameRom(
        name: (j['name'] ?? '').toString(),
        file: (j['file'] ?? '').toString(),
        size: (j['size'] as num?)?.toInt() ?? 0,
        sha: (j['sha'] ?? '').toString(),
      );

  Map<String, dynamic> toJson() => {'name': name, 'file': file, 'size': size, 'sha': sha};

  String get displayName => name.isEmpty ? file.replaceAll(RegExp(r'\.(nes|gba)$', caseSensitive: false), '') : name;
}

/// 已缓存到手机的 ROM（含本地文件路径）
class CachedGameRom {
  const CachedGameRom({required this.rom, required this.localFile});

  final GameRom rom;
  final String localFile; // 仅文件名，配合 cacheDir 使用
}

/// 🕹 云端游戏库（按平台实例：NES / GBA）：
/// 管理员在网页后台上传/删除 ROM，手机端自动拉取清单并缓存到本地。
class GameRomCloud {
  GameRomCloud(this.platform);
  final String platform;
  static final nes = GameRomCloud('nes');
  static final gba = GameRomCloud('gba');

  // 首选 Gitee 主域 Contents API（国内快、绕开 raw.giteeusercontent.com）
  String get _giteeApi => 'https://gitee.com/api/v5/repos/dragon-soars-across-the-world_0/tfjl-app-store/contents/games/$platform/';

  // 🔐 与网页后台同款加密内置只读用途令牌（XOR+Base64）：Gitee 匿名 API 按 IP 限流 403，
  //    带令牌走 5000 次/小时，避免云端游戏列表/下载回退到过期的 GitHub Pages 兜底。
  static const _encGiteeToken = 'MXd7ex5WUlcFFSIrZHcnNydzKU5QBwcHSXArMnB3N3I=';
  static String? _giteeTokCache;
  static String _giteeToken() {
    final c = _giteeTokCache;
    if (c != null) return c;
    try {
      final raw = base64Decode(_encGiteeToken);
      final key = utf8.encode('TFJL-2026-GITEE');
      final out = BytesBuilder();
      for (var i = 0; i < raw.length; i++) out.addByte(raw[i] ^ key[i % key.length]);
      return _giteeTokCache = utf8.decode(out.takeBytes());
    } catch (_) {
      return _giteeTokCache = '';
    }
  }
  String get _giteeAuth => '&access_token=${Uri.encodeComponent(_giteeToken())}';
  // GitHub 兜底
  String get _indexUrl => 'https://gyq-svip.github.io/tfjl-web/games/$platform/index.json';
  String get _pagesBase => 'https://gyq-svip.github.io/tfjl-web/games/$platform/';
  String get _rawBase => 'https://raw.githubusercontent.com/gyq-svip/tfjl-web/main/games/$platform/';
  String get _listKey => 'tfjl_games_${platform}_roms_v1';
  static const _maxRomBytes = 32 * 1024 * 1024; // 单款上限 32MB（GBA 硬件上限）
  static const _maxRoms = 30;

  bool _syncing = false;

  Future<Directory> cacheDir() async {
    final d = await getApplicationDocumentsDirectory();
    final dir = Directory('${d.path}/games/$platform');
    if (!await dir.exists()) await dir.create(recursive: true);
    return dir;
  }

  String get _ext => platform == 'gba' ? '.gba' : '.nes';

  /// 拉取云端清单（首选 Gitee 主域 API，403/429 退避重试，失败才回退 GitHub Pages）
  Future<List<GameRom>> fetchIndex() async {
    Exception? lastErr;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        final r = await http.get(
          Uri.parse('${_giteeApi}index.json?t=${DateTime.now().millisecondsSinceEpoch}$_giteeAuth'),
        ).timeout(const Duration(seconds: 8));
        if (r.statusCode == 200) {
          final j = jsonDecode(utf8.decode(r.bodyBytes)) as Map<String, dynamic>;
          final b64 = (j['content'] ?? '').toString().replaceAll(RegExp(r'\s'), '');
          if (b64.isNotEmpty) {
            final idx = jsonDecode(utf8.decode(base64Decode(b64))) as Map<String, dynamic>;
            return _parseItems(idx['items'] as List?);
          }
        }
        lastErr = Exception('Gitee HTTP ${r.statusCode}');
        if (r.statusCode == 403 || r.statusCode == 429 || r.statusCode >= 500) {
          await Future<void>.delayed(Duration(milliseconds: 400 * (attempt + 1)));
          continue;
        }
        break;
      } catch (e) {
        lastErr = e is Exception ? e : Exception(e.toString());
      }
    }
    try {
      final r = await http.get(
        Uri.parse('$_indexUrl?t=${DateTime.now().millisecondsSinceEpoch}'),
        headers: {'Cache-Control': 'no-cache'},
      ).timeout(const Duration(seconds: 8));
      if (r.statusCode == 200) {
        final j = jsonDecode(utf8.decode(r.bodyBytes)) as Map<String, dynamic>;
        return _parseItems(j['items'] as List?);
      }
      lastErr = Exception('GitHub HTTP ${r.statusCode}');
    } catch (e) {
      lastErr = e is Exception ? e : Exception(e.toString());
    }
    throw lastErr ?? Exception('清单获取失败');
  }

  List<GameRom> _parseItems(List? items) => (items ?? [])
      .whereType<Map>()
      .map((m) => GameRom.fromJson(Map<String, dynamic>.from(m)))
      .where((e) => e.file.toLowerCase().endsWith(_ext))
      .toList();

  /// 读本地已缓存清单（自动过滤文件已不存在的条目）
  Future<List<CachedGameRom>> cachedList() async {
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_listKey);
      if (txt == null || txt.isEmpty) return [];
      final arr = jsonDecode(txt) as List;
      final dir = await cacheDir();
      final out = <CachedGameRom>[];
      for (final m in arr) {
        final mm = Map<String, dynamic>.from(m as Map);
        final fn = (mm['localFile'] ?? '').toString();
        if (fn.isEmpty) continue;
        final f = File('${dir.path}/$fn');
        if (!await f.exists()) continue;
        out.add(CachedGameRom(rom: GameRom.fromJson(Map<String, dynamic>.from(mm['rom'] as Map)), localFile: fn));
      }
      return out;
    } catch (_) {
      return [];
    }
  }

  Future<void> _saveList(List<CachedGameRom> list) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_listKey, jsonEncode(list.map((e) => {'rom': e.rom.toJson(), 'localFile': e.localFile}).toList()));
    } catch (_) {}
  }

  /// 同款 ROM 的本地文件名（用 sha 前 12 位避免重名/覆盖）
  String _localName(GameRom r) {
    final safeSha = r.sha.replaceAll(RegExp(r'[^0-9a-zA-Z]'), '');
    return '${safeSha.isEmpty ? 'rom' : safeSha.substring(0, safeSha.length < 12 ? safeSha.length : 12)}$_ext';
  }

  bool _validRom(Uint8List b) {
    if (b.length < 16) return false;
    if (platform == 'nes') return b[0] == 0x4E && b[1] == 0x45 && b[2] == 0x53;
    return true; // GBA 等其它平台只校验最小长度
  }

  Future<File> _download(GameRom r) async {
    final dir = await cacheDir();
    final target = File('${dir.path}/${_localName(r)}');
    final tmp = File('${target.path}.part');
    final encoded = Uri.encodeComponent(r.file);
    Exception? lastErr;

    // 1) 首选 Gitee 主域 API（公开仓库无需令牌，返回 base64 content）
    try {
      final req = await http.get(Uri.parse('$_giteeApi$encoded?$_giteeAuth'.replaceFirst('?&', '?'))).timeout(const Duration(seconds: 40));
      if (req.statusCode == 200) {
        final j = jsonDecode(utf8.decode(req.bodyBytes)) as Map<String, dynamic>;
        final b64 = (j['content'] ?? '').toString().replaceAll(RegExp(r'\s'), '');
        final bytes = b64.isNotEmpty ? base64Decode(b64) : Uint8List(0);
        if (_validRom(bytes)) {
          await tmp.writeAsBytes(bytes);
          if (await target.exists()) await target.delete();
          await tmp.rename(target.path);
          return target;
        }
      }
      lastErr = Exception('Gitee HTTP ${req.statusCode}');
    } catch (e) {
      lastErr = e is Exception ? e : Exception(e.toString());
    }

    // 2) 兜底 GitHub Pages / raw 二进制
    for (final base in [_pagesBase, _rawBase]) {
      try {
        final req = await http.Client().get(Uri.parse('$base$encoded')).timeout(const Duration(seconds: 25));
        if (req.statusCode == 200 && _validRom(req.bodyBytes)) {
          await tmp.writeAsBytes(req.bodyBytes);
          if (await target.exists()) await target.delete();
          await tmp.rename(target.path);
          return target;
        }
        lastErr = Exception('HTTP ${req.statusCode}');
      } catch (e) {
        lastErr = e is Exception ? e : Exception(e.toString());
      }
    }
    try { if (await tmp.exists()) await tmp.delete(); } catch (_) {}
    throw lastErr ?? Exception('下载失败');
  }

  /// 同步远端清单到本地缓存：删掉远端已移除的、下载新增/更新的（不阻塞游戏）
  Future<List<CachedGameRom>> sync(List<GameRom> remote) async {
    if (_syncing) return cachedList();
    _syncing = true;
    try {
      final dir = await cacheDir();
      final cur = await cachedList();
      final remoteByFile = {for (final r in remote) r.file: r};

      final keep = <CachedGameRom>[];
      for (final c in cur) {
        if (remoteByFile.containsKey(c.rom.file)) {
          keep.add(c);
        } else {
          try { final f = File('${dir.path}/${c.localFile}'); if (await f.exists()) await f.delete(); } catch (_) {}
        }
      }

      for (final r in remote.take(_maxRoms)) {
        if (r.size > _maxRomBytes) continue;
        final exist = keep.firstWhere((c) => c.rom.file == r.file, orElse: () => const CachedGameRom(rom: GameRom(name: '', file: '', size: 0, sha: ''), localFile: ''));
        if (exist.localFile.isNotEmpty && exist.rom.sha == r.sha && exist.rom.sha.isNotEmpty) continue;
        try {
          final f = await _download(r);
          keep.removeWhere((c) => c.rom.file == r.file);
          keep.add(CachedGameRom(rom: r, localFile: _localName(r)));
          await _saveList(keep);
        } catch (_) {}
      }
      await _saveList(keep);
      return keep;
    } finally {
      _syncing = false;
    }
  }

  /// 单独下载并缓存一款云端 ROM（菜单里点未缓存游戏时用）
  Future<CachedGameRom?> downloadOne(GameRom r) async {
    final cur = await cachedList();
    for (final c in cur) {
      if (c.rom.file == r.file && c.rom.sha.isNotEmpty && c.rom.sha == r.sha) return c;
    }
    await _download(r);
    final c = CachedGameRom(rom: r, localFile: _localName(r));
    final updated = [...cur.where((x) => x.rom.file != r.file), c];
    await _saveList(updated);
    return c;
  }

  /// 找到某款云端 ROM 对应的本地缓存文件
  Future<File?> localFileFor(GameRom r) async {
    final list = await cachedList();
    final dir = await cacheDir();
    for (final c in list) {
      if (c.rom.file == r.file) {
        final f = File('${dir.path}/${c.localFile}');
        if (await f.exists()) return f;
      }
    }
    return null;
  }
}
