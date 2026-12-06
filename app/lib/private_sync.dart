// ============================================================
// 🔐 个人加密阵容同步（Flutter / 手机端）v1  2026-12-06
//   与网页 tfjl-private-sync.js 完全同算法：
//   PBKDF2-HMAC-SHA256 → HMAC 流加密 → HMAC 校验
//   密码只绑定一次（SharedPreferences），之后打开图库自动拉取
// ============================================================
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'data_store.dart';

class PrivateSync {
  static const gistId = 'c2f94e81f3077b63f6fd386fd2040133';
  static const pwdKey = 'tfjl_private_sync_pwd';
  static const cacheKey = 'tfjl_private_sync_cache';
  static const atKey = 'tfjl_private_sync_at';
  static const _pre = 'tfjl_priv_';
  static const metaFile = 'sync_index.json';
  static const staleUnboundMs = 15 * 60 * 1000;
  static const staleInactiveDays = 180;

  static Uint8List _u8(String s) => Uint8List.fromList(utf8.encode(s));
  static String _b64u(List<int> bytes) => base64Url.encode(bytes).replaceAll('=', '');
  static List<int> _unb64u(String s) {
    var t = s.trim().replaceAll('-', '+').replaceAll('_', '/');
    while (t.length % 4 != 0) t += '=';
    return base64.decode(t);
  }

  static String fileNameFor(String pwd) {
    final d = sha256.convert(_u8('tfjl-file-$pwd')).bytes;
    return _pre + d.take(12).map((b) => b.toRadixString(16).padLeft(2, '0')).join() + '.json';
  }

  /// 密码强度校验（与 Web tfjl-private-sync.js 一致）
  static const _weakPwds = ['12345678', '123456789', 'password', 'qwerty', 'abc12345',
    '11111111', '00000000', 'admin123', 'iloveyou', '66666666', '88888888'];
  static String? checkPwd(String p) {
    if (p.length < 8) return '密码至少 8 位';
    if (!p.contains(RegExp(r'[a-zA-Z]')) || !p.contains(RegExp(r'[0-9]'))) return '必须同时包含字母和数字';
    if (_weakPwds.contains(p.toLowerCase())) return '这个密码太常见，换一个';
    return null;
  }

  /// PBKDF2-HMAC-SHA256（crypto 包 3.0.3 无 Pbkdf2 类，手写标准实现）
  static List<int> _pbkdf2(List<int> pwd, List<int> salt, int iterations, int dkLen) {
    final hmac = Hmac(sha256, pwd);
    final out = <int>[];
    var block = 1;
    while (out.length < dkLen) {
      final u = hmac.convert([...salt, (block >>> 24) & 255, (block >>> 16) & 255, (block >>> 8) & 255, block & 255]).bytes;
      final t = List<int>.from(u);
      for (var i = 1; i < iterations; i++) {
        final u2 = hmac.convert(u).bytes;
        for (var j = 0; j < t.length; j++) { t[j] ^= u2[j]; u[j] = u2[j]; }
      }
      out.addAll(t);
      block++;
    }
    return out.sublist(0, dkLen);
  }

  static List<int> _derive(String pwd, List<int> salt, String label) {
    final root = _pbkdf2(_u8(pwd), salt, 120000, 32);
    return Hmac(sha256, root).convert(_u8(label)).bytes;
  }

  static List<int> _xor(List<int> a, List<int> b) =>
      List<int>.generate(a.length, (i) => a[i] ^ b[i % b.length]);

  static Map<String, dynamic> encrypt(Map<String, dynamic> plain, String pwd) {
    final salt = DateTime.now().microsecondsSinceEpoch.toString() +
        DateTime.now().microsecond.toString().padLeft(3, '0');
    final saltBytes = _u8(salt.substring(salt.length - 16).padLeft(16, '0'));
    final data = _u8(jsonEncode(plain));
    final encKey = _derive(pwd, saltBytes, 'tfjl-enc-v1');
    final macKey = _derive(pwd, saltBytes, 'tfjl-mac-v1');
    final out = <int>[];
    final blocks = (data.length / 32).ceil();
    for (var b = 0; b < blocks; b++) {
      final ctr = <int>[b >>> 24, (b >>> 16) & 255, (b >>> 8) & 255, b & 255];
      final ks = Hmac(sha256, encKey).convert([...saltBytes, ...ctr]).bytes;
      final from = b * 32, to = (from + 32).clamp(0, data.length).toInt();
      out.addAll(_xor(data.sublist(from, to), ks));
    }
    final tag = Hmac(sha256, macKey).convert([...saltBytes, ...out]).bytes.take(16).toList();
    return {
      'v': 1,
      'alg': 'hmac-stream-v1',
      'salt': _b64u(saltBytes),
      'ct': _b64u(out),
      'tag': _b64u(tag),
    };
  }

  static Map<String, dynamic> decrypt(Map<String, dynamic> env, String pwd) {
    if (env['v'] != 1 || env['alg'] != 'hmac-stream-v1') throw const FormatException('不支持的加密格式');
    final salt = _unb64u(env['salt']?.toString() ?? '');
    final ct = _unb64u(env['ct']?.toString() ?? '');
    final tag = _unb64u(env['tag']?.toString() ?? '');
    final encKey = _derive(pwd, salt, 'tfjl-enc-v1');
    final macKey = _derive(pwd, salt, 'tfjl-mac-v1');
    final tag2 = Hmac(sha256, macKey).convert([...salt, ...ct]).bytes.take(16).toList();
    if (tag.length != tag2.length) throw const FormatException('密码错误或数据损坏');
    for (var i = 0; i < tag.length; i++) {
      if (tag[i] != tag2[i]) throw const FormatException('密码错误或数据被篡改');
    }
    final out = <int>[];
    final blocks = (ct.length / 32).ceil();
    for (var b = 0; b < blocks; b++) {
      final ctr = <int>[b >>> 24, (b >>> 16) & 255, (b >>> 8) & 255, b & 255];
      final ks = Hmac(sha256, encKey).convert([...salt, ...ctr]).bytes;
      final from = b * 32, to = (from + 32).clamp(0, ct.length).toInt();
      out.addAll(_xor(ct.sublist(from, to), ks));
    }
    return jsonDecode(utf8.decode(out)) as Map<String, dynamic>;
  }

  /// 绑定一次密码（之后自动同步用）
  static Future<void> bind(String pwd) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(pwdKey, pwd);
  }

  static Future<String?> boundPwd() async {
    final p = await SharedPreferences.getInstance();
    return p.getString(pwdKey);
  }

  static Future<void> unbind() async {
    final p = await SharedPreferences.getInstance();
    await p.remove(pwdKey);
    await p.remove(cacheKey);
  }

  /// 更新明文活跃索引：只记哈希文件名 + 时间，不记密码/昵称
  static Future<void> _touch(String name, String action, [int size = 0]) async {
    try {
      final raw = await GistClient.readFileApiFirst(gistId, metaFile) ??
          await GistClient.readFile(gistId, metaFile);
      Map<String, dynamic> meta;
      if (raw == null || raw.isEmpty) {
        meta = {'v': 1, 'items': <String, dynamic>{}};
      } else {
        meta = jsonDecode(raw) as Map<String, dynamic>;
      }
      final items = (meta['items'] as Map?) ?? {};
      final entry = (items[name] as Map?) ?? {'first': DateTime.now().millisecondsSinceEpoch, 'bound': false};
      final now = DateTime.now().millisecondsSinceEpoch;
      entry['lastSeen'] = now;
      if (action == 'pull') { entry['lastPull'] = now; entry['bound'] = true; }
      if (action == 'upload') { entry['lastUpload'] = now; entry['size'] = size; }
      items[name] = entry;
      meta['items'] = items;
      await GistClient.writeFile(gistId, metaFile, jsonEncode(meta));
    } catch (e) {
      debugPrint('[PrivateSync] touch failed: $e');
    }
  }

  /// 拉取云端快照（不落盘）
  static Future<Map<String, dynamic>> download(String pwd) async {
    final name = fileNameFor(pwd);
    final txt = await GistClient.readFileApiFirst(gistId, name) ??
        await GistClient.readFile(gistId, name);
    if (txt == null || txt.isEmpty) throw const FormatException('没有找到该密码对应的云端数据');
    final env = jsonDecode(txt) as Map<String, dynamic>;
    final snap = decrypt(env, pwd);
    if (snap['v'] != 1 || snap['data'] is! Map) throw const FormatException('云端数据格式不正确');
    await _touch(name, 'pull', txt.length);
    return snap;
  }

  /// 拉取并缓存到本地（自动同步用）
  static Future<Map<String, dynamic>?> autoPull() async {
    final pwd = await boundPwd();
    if (pwd == null || pwd.isEmpty) return null;
    try {
      final snap = await download(pwd);
      final p = await SharedPreferences.getInstance();
      await p.setString(cacheKey, jsonEncode(snap));
      await p.setInt(atKey, DateTime.now().millisecondsSinceEpoch);
      return snap;
    } catch (e) {
      debugPrint('[PrivateSync] autoPull failed: $e');
      return null;
    }
  }

  /// 本地缓存（离线也能看）
  static Future<Map<String, dynamic>?> cached() async {
    final p = await SharedPreferences.getInstance();
    final t = p.getString(cacheKey);
    if (t == null || t.isEmpty) return null;
    try { return jsonDecode(t) as Map<String, dynamic>; } catch (_) { return null; }
  }

  /// 上传手机端快照（预留：把手机端关键设置打包上传）
  static Future<bool> upload(Map<String, dynamic> data, String pwd) async {
    try {
      final env = encrypt({'v': 1, 'ts': DateTime.now().millisecondsSinceEpoch, 'app': 'tfjl-app', 'keys': data.length, 'data': data}, pwd);
      return await GistClient.writeFile(gistId, fileNameFor(pwd), jsonEncode(env));
    } catch (e) {
      debugPrint('[PrivateSync] upload failed: $e');
      return false;
    }
  }
}
