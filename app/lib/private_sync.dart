// ============================================================
// 🔐 个人加密阵容同步（Flutter / 手机端）v1  2026-12-06
//   与网页 tfjl-private-sync.js 完全同算法：
//   PBKDF2-HMAC-SHA256 → HMAC 流加密 → HMAC 校验
//   密码只绑定一次（SharedPreferences），之后打开图库自动拉取
// ============================================================
import 'dart:convert';
import 'dart:io' show gzip;

import 'package:crypto/crypto.dart';
import 'package:http/http.dart' as http;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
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
    List<int> data = _u8(jsonEncode(plain));
    var zipped = false;
    final gz = gzip.encode(data);
    if (gz.length < data.length) { data = gz; zipped = true; }   // 🔴 压缩后加密：3MB → 约 300KB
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
      'zip': zipped ? 1 : 0,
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
    final plain = env['zip'] == 1 ? gzip.decode(out) : out;   // 兼容旧版未压缩数据
    return jsonDecode(utf8.decode(plain)) as Map<String, dynamic>;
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
  /// raw 直链读取单文件（绝不走 API：API 会返回整个 gist 含 3MB 文件，国内常被截断）
  static Future<String?> _rawRead(String name, {void Function(String)? onProgress, bool silent = false, bool allowApiFallback = false}) async {
    void tip(String s) { if (!silent) onProgress?.call(s); }
    // 🔴 实测：源1约1.3秒、源3(raw.githubusercontent)国内20秒超时失败 → 源1优先，超时缩到25秒快速失败
    final urls = [
      'https://gist.githubusercontent.com/gyq-svip/$gistId/raw/$name',
      'https://gist.githubusercontent.com/raw/$gistId/$name',
    ];
    for (var i = 0; i < urls.length; i++) {
      try {
        tip('连接云端直链 ${i + 1}/${urls.length}（国内较慢，请耐心）…');
        final r = await http.get(Uri.parse('${urls[i]}?x=${DateTime.now().millisecondsSinceEpoch}'),
            headers: {'User-Agent': 'TFJL-App'}).timeout(const Duration(seconds: 25));
        tip('已收到 ${(r.bodyBytes.length / 1024).toStringAsFixed(0)} KB，校验中…');
        if (r.statusCode == 200 && r.body.isNotEmpty) return r.body;
      } catch (e) {
        tip('直链 ${i + 1} 失败：${e.toString().contains('Timeout') ? '超时' : '连接错误'}，换下一个…');
      }
    }
    // 🔴 2026-12-09 两个 raw 直链都失败才退回 API（仅目录/manifest读取开启，普通项目读取不用）：
    //    API 拉整个 gist(~1MB/300文件)国内不开代理要2~9秒，raw直链只要1~2秒；但raw域名偶发不稳，留API保底。
    if (allowApiFallback) {
      tip('直链都失败，改用 API 兜底（可能较慢）…');
      try { return await GistClient.readFileApiFirst(gistId, name); } catch (_) {}
    }
    return null;
  }

  static Future<void> _touch(String name, String action, [int size = 0]) async {
    try {
      final raw = await _rawRead(metaFile);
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

  /// 🔴 只拉目录绑定（DNS式）：读 manifest（几KB）+ 写设置/目录缓存，不拉项目文件。
  /// 项目文件内容等首页点选时才 raw 拉 + 缓存。返回项目数。
  static Future<int> bindOnly(String pwd, {void Function(String)? onProgress}) async {
    final name = fileNameFor(pwd);

    // 🔴 15分钟未绑定失效校验（只拦首次：云端meta里bound=true的老数据直接放行）
    // 读 meta 失败/网络问题一律跳过检查，避免误伤正常用户
    try {
      final metaRaw = await _rawRead(metaFile, silent: true);
      if (metaRaw != null && metaRaw.isNotEmpty) {
        final meta = jsonDecode(metaRaw) as Map<String, dynamic>;
        final items = (meta['items'] as Map?) ?? {};
        final entry = (items[name] as Map?) ?? {};
        final bound = entry['bound'] == true;
        final lastUpload = entry['lastUpload'] is int ? entry['lastUpload'] as int : 0;
        if (!bound && lastUpload > 0) {
          final age = DateTime.now().millisecondsSinceEpoch - lastUpload;
          if (age > staleUnboundMs) {
            throw const FormatException('该备份已超过15分钟未绑定，已失效，请在电脑端重新上传后再绑定');
          }
        }
      }
    } on FormatException catch (e) {
      if (e.message.contains('已失效')) rethrow; // 我们主动抛的失效提示，透传
    } catch (_) {} // 其它异常(网络/解析)忽略，不阻断绑定

    onProgress?.call('正在读取云端目录（几KB，很快）…');
    final txt = await _rawRead(name, allowApiFallback: true);
    if (txt == null || txt.isEmpty) throw const FormatException('没有找到该密码对应的云端数据，请检查网络和密码');
    final trimmed = txt.trimRight();
    if (!trimmed.endsWith('}') || !trimmed.contains('"ct"')) {
      throw const FormatException('云端目录读取不完整，请重试');
    }
    onProgress?.call('正在解密目录…');
    final env = jsonDecode(txt) as Map<String, dynamic>;
    final m = decrypt(env, pwd);
    if (m['v'] != 2 || m['projects'] is! List) {
      throw const FormatException('云端是旧格式，请用「一次拉取全部」兼容模式');
    }
    final prefs = await SharedPreferences.getInstance();
    // 写目录缓存（带 file 地址）
    final projects = (m['projects'] as List).whereType<Map<String, dynamic>>().toList();
    final idx = projects.map((pr) => {
      'name': (pr['name'] ?? '').toString(),
      'category': (pr['category'] ?? '').toString(),
      'file': (pr['file'] ?? '').toString(),
    }).toList();
    await prefs.setString('cloud_index_cache', jsonEncode({'projects': idx, 'ts': DateTime.now().millisecondsSinceEpoch}));
    await prefs.setInt('cloud_index_refresh_at', DateTime.now().millisecondsSinceEpoch);
    // 写设置（manifest.settings.data）
    final settings = (m['settings'] as Map?) ?? {};
    final data = (settings['data'] as Map?) ?? {};
    data.forEach((k, v) {
      final key = k.toString();
      if (key.contains('token') || key.startsWith('_')) return;
      final val = v.toString();
      if (val.startsWith('data:image')) return;
      prefs.setString(key, val);
    });
    await bind(pwd);
    // 🔴 绑定成功即置 bound=true：否则用户只点选看项目(不拉全部)时meta永远是false，15分钟后会误判失效
    await _touch(name, 'pull', txt.length);
    return idx.length;
  }

  // ===== 🔴 后台批量拉取：进度持久化，退到后台/杀进程后可续传 =====

  /// 清掉旧的后台拉取进度（目录变化时作废，避免显示假的"已缓存102/102"）
  static Future<void> clearBatchProgress() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove('cloud_batch_progress');
    } catch (_) {}
  }

  /// 改后台拉取状态（running/paused/done）
  static Future<void> setBatchStatus(String status) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final s = prefs.getString('cloud_batch_progress');
      if (s == null || s.isEmpty) return;
      final m = jsonDecode(s) as Map<String, dynamic>;
      m['status'] = status;
      m['ts'] = DateTime.now().millisecondsSinceEpoch;
      await prefs.setString('cloud_batch_progress', jsonEncode(m));
    } catch (_) {}
  }

  /// 读后台批量拉取进度 {done,total,status,ts}；无记录返回 null
  static Future<Map<String, dynamic>?> getBatchProgress() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final s = prefs.getString('cloud_batch_progress');
      if (s == null || s.isEmpty) return null;
      return jsonDecode(s) as Map<String, dynamic>;
    } catch (_) { return null; }
  }

  /// 启动后台批量拉取（不阻塞UI）：读目录→逐项目拉+写缓存→每一步更新进度。
  /// 已缓存项目自动跳过（续传）。App退到后台会中断，下次点「继续后台拉取」从断点接着拉。
  static Future<void> startBatchDownload(String pwd) async {
    final prefs = await SharedPreferences.getInstance();
    // 读目录（含每个项目的 file）
    final idxRaw = prefs.getString('cloud_index_cache');
    if (idxRaw == null || idxRaw.isEmpty) throw const FormatException('还没有云端目录，请先绑定');
    final idx = jsonDecode(idxRaw) as Map<String, dynamic>;
    final projects = ((idx['projects'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
    final total = projects.length;
    if (total == 0) return;
    // 进度：标记 running
    await prefs.setString('cloud_batch_progress', jsonEncode({'done': 0, 'total': total, 'status': 'running', 'ts': DateTime.now().millisecondsSinceEpoch}));
    var done = 0;
    // 🔴 并发拉取：串行101个×1.3秒=2分钟太慢；并发6个提速数倍。每完成一个写一次进度。
    const concurrency = 6;
    for (var batchStart = 0; batchStart < total; batchStart += concurrency) {
      final batch = projects.skip(batchStart).take(concurrency).toList();
      await Future.wait(batch.map((pr) async {
        final file = (pr['file'] ?? '').toString();
        if (file.isEmpty) return;
        final cachedKey = 'cloud_proj_$file';
        if ((prefs.getString(cachedKey) ?? '').isNotEmpty) return; // 已缓存跳过
        try {
          final ptxt = await _rawRead(file, silent: true);
          if (ptxt != null && ptxt.isNotEmpty) {
            final penv = jsonDecode(ptxt) as Map<String, dynamic>;
            final pobj = decrypt(penv, pwd);
            final p = pobj['project'];
            if (p is Map) {
              final pm = Map<String, dynamic>.from(p);
              pm['_file'] = file;
              await prefs.setString(cachedKey, jsonEncode(pm));
            }
          }
        } catch (_) {}
      }));
      done = (batchStart + batch.length).clamp(0, total);
      await prefs.setString('cloud_batch_progress', jsonEncode({'done': done, 'total': total, 'status': 'running', 'ts': DateTime.now().millisecondsSinceEpoch}));
    }
    await prefs.setString('cloud_batch_progress', jsonEncode({'done': done, 'total': total, 'status': 'done', 'ts': DateTime.now().millisecondsSinceEpoch}));
  }

  /// 拉取云端快照（不落盘）
  static Future<Map<String, dynamic>> download(String pwd, {void Function(String)? onProgress}) async {
    final name = fileNameFor(pwd);
    onProgress?.call('正在读取云端（与图库相同链路）…');
    // 🔴 2026-12-09 改为 raw 直链优先（国内不开代理时 API 拉整个gist要2~9秒，raw只要1~2秒）
    final txt = await _rawRead(name, allowApiFallback: true);
    if (txt == null || txt.isEmpty) throw const FormatException('没有找到该密码对应的云端数据，请检查网络和密码');
    final trimmed = txt.trimRight();
    if (!trimmed.endsWith('}') || !trimmed.contains('"ct"')) {
      throw const FormatException('云端数据读取不完整（被截断），请重试强制刷新');
    }
    onProgress?.call('正在用密码解密清单…');
    final env = jsonDecode(txt) as Map<String, dynamic>;
    final head = decrypt(env, pwd);

    // 🔴 新格式 v2：manifest（设置+项目清单）+ 每项目单独文件
    if (head['v'] == 2 && head['projects'] is List) {
      final projects = head['projects'] as List;
      final out = Map<String, dynamic>.from((head['settings'] as Map?) ?? {'v': 1, 'data': <String, dynamic>{}});
      final loadedProjects = <Map<String, dynamic>>[];
      final total = projects.length;
      final prefs = await SharedPreferences.getInstance();
      // 🔴 缓存版本：用本次 manifest 的 ts 前缀，云端重新上传后 ts 变了 → 缓存自动失效重拉
      final cacheVer = (head['ts'] is int) ? head['ts'].toString() : '0';
      final results = List<Map<String, dynamic>?>.filled(total, null);
      var done = 0;
      const CONCURRENCY = 8;   // 8个并发，102项目从~5分钟降到~40秒
      for (var start = 0; start < total; start += CONCURRENCY) {
        final end = (start + CONCURRENCY < total) ? start + CONCURRENCY : total;
        await Future.wait(List.generate(end - start, (off) async {
          final i = start + off;
          try {
            final pf = (projects[i] as Map?) ?? {};
            final pname = pf['file']?.toString() ?? '';
            if (pname.isEmpty) return;
            final cachedKey = 'cloud_proj_${cacheVer}_$pname';
            // 🔴 续传：缓存存在 → 跳过网络
            final cachedStr = prefs.getString(cachedKey);
            if (cachedStr != null && cachedStr.isNotEmpty) {
              try {
                final cm = Map<String, dynamic>.from(jsonDecode(cachedStr) as Map);
                cm['_file'] = pname;
                results[i] = cm; return;
              } catch (_) {}
            }
            final ptxt = await _rawRead(pname, silent: true);
            if (ptxt != null && ptxt.isNotEmpty) {
              final penv = jsonDecode(ptxt) as Map<String, dynamic>;
              final pobj = decrypt(penv, pwd);
              final p = pobj['project'];
              if (p is Map) {
                final pm = Map<String, dynamic>.from(p);
                pm['_file'] = pname;   // 🔴 内部字段：记下项目文件名，供首页点选精确加载
                results[i] = pm;
                await prefs.setString(cachedKey, jsonEncode(pm));   // 下好的写缓存，供续传
              }
            }
          } catch (_) {}
        }));
        done = end;
        onProgress?.call('正在下载 $done/$total 个项目（${(done * 100 / total).round()}%）…');
      }
      loadedProjects.addAll(results.whereType<Map<String, dynamic>>());
      out['lineups'] = {'projects': loadedProjects};
      await _touch(name, 'pull', txt.length);
      return out;
    }

    // 旧格式 v1：单文件快照（兼容之前上传的数据）
    onProgress?.call('兼容旧格式，正在写入…');
    if (head['v'] != 1 || head['data'] is! Map) throw const FormatException('云端数据格式不正确');
    await _touch(name, 'pull', txt.length);
    return head;
  }

  /// 拉取并缓存到本地（自动同步用）
  static Future<Map<String, dynamic>?> autoPull() async {
    final pwd = await boundPwd();
    if (pwd == null || pwd.isEmpty) return null;
    try {
      final snap = await download(pwd);
      await apply(snap);
      return snap;
    } catch (e) {
      debugPrint('[PrivateSync] autoPull failed: $e');
      return null;
    }
  }

  // ===== 🔴 DNS式按需加载：索引只存目录，点哪个项目才拉哪个 + 缓存（对齐共享阵容机制） =====

  /// 🔴 只读本地目录缓存（秒开，零网络）—— 同步完成后直接用，不卡顿
  static Future<List<Map<String, dynamic>>> loadIndexCached() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final c = prefs.getString('cloud_index_cache');
      if (c == null || c.isEmpty) return [];
      final cj = jsonDecode(c) as Map<String, dynamic>;
      return ((cj['projects'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
    } catch (_) { return []; }
  }

  /// 🔴 每天最多静默拉新一次目录（避免每次进云端都联网卡顿）；返回新目录或 null
  static Future<List<Map<String, dynamic>>?> maybeRefreshIndexDaily(String pwd) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final last = prefs.getInt('cloud_index_refresh_at') ?? 0;
      if (DateTime.now().millisecondsSinceEpoch - last < 24 * 3600 * 1000) return null;
      final name = fileNameFor(pwd);
      final txt = await _rawRead(name, allowApiFallback: true);
      if (txt == null || txt.isEmpty) return null;
      final env = jsonDecode(txt) as Map<String, dynamic>;
      final m = decrypt(env, pwd);
      if (m['v'] != 2 || m['projects'] is! List) return null;
      final list = (m['projects'] as List).whereType<Map<String, dynamic>>().toList();
      await prefs.setString('cloud_index_cache', jsonEncode({'projects': list, 'ts': DateTime.now().millisecondsSinceEpoch}));
      await prefs.setInt('cloud_index_refresh_at', DateTime.now().millisecondsSinceEpoch);
      return list;
    } catch (_) { return null; }
  }

  /// 拉 manifest 索引（缓存优先秒开），返回轻量目录列表 [{i,name,category,file,size}]
  /// onFresh: 后台拉到新索引后回调（刷新列表）
  static Future<List<Map<String, dynamic>>> loadIndex(String pwd, {void Function(List<Map<String, dynamic>>)? onFresh}) async {
    final prefs = await SharedPreferences.getInstance();
    List<Map<String, dynamic>> cachedList = [];
    final c = prefs.getString('cloud_index_cache');
    if (c != null && c.isNotEmpty) {
      try {
        final cj = jsonDecode(c) as Map<String, dynamic>;
        cachedList = ((cj['projects'] as List?) ?? []).whereType<Map<String, dynamic>>().toList();
      } catch (_) {}
    }
    // 后台拉新（不阻塞）
    (() async {
      try {
        final name = fileNameFor(pwd);
        final txt = await _rawRead(name, allowApiFallback: true);
        if (txt == null || txt.isEmpty) return;
        final env = jsonDecode(txt) as Map<String, dynamic>;
        final m = decrypt(env, pwd);
        if (m['v'] == 2 && m['projects'] is List) {
          final list = (m['projects'] as List).whereType<Map<String, dynamic>>().toList();
          await prefs.setString('cloud_index_cache', jsonEncode({'projects': list, 'ts': DateTime.now().millisecondsSinceEpoch}));
          onFresh?.call(list);
        }
      } catch (e) { debugPrint('[PrivateSync] loadIndex fresh failed: $e'); }
    })();
    return cachedList;
  }

  /// 强制刷新索引（点「刷新」按钮）：忽略缓存直接拉新
  static Future<List<Map<String, dynamic>>> refreshIndex(String pwd) async {
    final name = fileNameFor(pwd);
    final txt = await _rawRead(name, allowApiFallback: true);
    if (txt == null || txt.isEmpty) return [];
    final env = jsonDecode(txt) as Map<String, dynamic>;
    final m = decrypt(env, pwd);
    if (m['v'] != 2 || m['projects'] is! List) return [];
    final list = (m['projects'] as List).whereType<Map<String, dynamic>>().toList();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('cloud_index_cache', jsonEncode({'projects': list, 'ts': DateTime.now().millisecondsSinceEpoch}));
    return list;
  }

  /// 按文件名拉单个项目完整内容 + 写缓存（对齐 GistClient.readProject）
  static Future<Map<String, dynamic>?> readProject(String pwd, String file, {void Function(String)? onProgress}) async {
    onProgress?.call('连接云端…');
    final ptxt = await _rawRead(file, silent: true);
    if (ptxt == null || ptxt.isEmpty) return null;
    onProgress?.call('解密中…');
    try {
      final penv = jsonDecode(ptxt) as Map<String, dynamic>;
      final pobj = decrypt(penv, pwd);
      final p = pobj['project'];
      if (p is Map) {
        final proj = Map<String, dynamic>.from(p);
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString('cloud_proj_$file', jsonEncode(proj));
        return proj;
      }
    } catch (_) {}
    return null;
  }

  /// 读缓存的项目（秒开）
  static Future<Map<String, dynamic>?> readProjectCached(String file) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final c = prefs.getString('cloud_proj_$file');
      if (c != null && c.isNotEmpty) return jsonDecode(c) as Map<String, dynamic>;
    } catch (_) {}
    return null;
  }

  /// 按项目名读缓存（同步时 apply 写入，首页云端点选秒开）
  static Future<Map<String, dynamic>?> readProjectCachedByName(String name) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final c = prefs.getString('cloud_proj_by_name_$name');
      if (c != null && c.isNotEmpty) return jsonDecode(c) as Map<String, dynamic>;
    } catch (_) {}
    return null;
  }

  /// 把云端快照写入本地：缓存 + 设置项 + 主页本地项目（精选不进个人同步）
  static Future<int> apply(Map<String, dynamic> snap) async {
    final p = await SharedPreferences.getInstance();
    await p.setString(cacheKey, jsonEncode(snap));
    await p.setInt(atKey, DateTime.now().millisecondsSinceEpoch);
    var n = 0;
    final data = (snap['data'] as Map?) ?? {};
    data.forEach((k, v) {
      final key = k.toString();
      if (key.contains('token') || key.startsWith('_')) return;   // 仅排除凭证/内部键
      final val = v.toString();
      if (val.startsWith('data:image')) return;   // 参考图不传，避免文件太大拉不动
      p.setString(key, val);
      n++;
    });
    final lineups = snap['lineups'];
    if (lineups != null) {
      await p.setString('tfjl_sync_lineups', jsonEncode(lineups));
      // 🔴 同步完把每个项目写一份"按需点选缓存"（不带版本key），首页云端点选秒开不联网
      final ps = (lineups['projects'] as List?) ?? [];
      for (final pr in ps) {
        if (pr is! Map) continue;
        final name = pr['name']?.toString() ?? '';
        if (name.isEmpty) continue;
        try { await p.setString('cloud_proj_by_name_$name', jsonEncode(pr)); } catch (_) {}
      }
    }
    // 🔴 同步时写一份轻量目录缓存（带 file），首页云端切换时读它秒开
    if (lineups != null) {
      final ps = ((lineups['projects'] as List?) ?? []).whereType<Map>();
      final idx = ps.map((pr) {
        final nm = (pr['name'] ?? '').toString();
        final fl = (pr['_file'] ?? '').toString();
        return {
          'name': nm,
          'category': (pr['category'] ?? '').toString(),
          'file': fl,
        };
      }).toList();
      // by_name 缓存用 _file 精确覆盖，避免名字对不上查不到
      for (final pr in ps) {
        final fl = (pr['_file'] ?? '').toString();
        if (fl.isNotEmpty) {
          try { await p.setString('cloud_proj_$fl', jsonEncode(pr)); } catch (_) {}
        }
      }
      await p.setString('cloud_index_cache', jsonEncode({'projects': idx, 'ts': DateTime.now().millisecondsSinceEpoch}));
      await p.setInt('cloud_index_refresh_at', DateTime.now().millisecondsSinceEpoch);
    }
    return n;
  }

  /// 工具页用的完整同步弹窗：绑定 / 强制刷新 / 查看缓存 / 解绑
  static void showToolDialog(BuildContext context, {VoidCallback? onApplied}) {
    final ctrl = TextEditingController();
    String msg = '';
    bool busy = false;
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(builder: (ctx2, setD) {
        if (ctrl.text.isEmpty) {
          boundPwd().then((b) { if (b != null && b.isNotEmpty) ctrl.text = b; });
        }
        Future<void> sync({required bool force}) async {
          final p = ctrl.text.trim();
          final err = checkPwd(p);
          if (err != null) { setD(() => msg = '❌ $err'); return; }
          setD(() { busy = true; msg = force ? '⏳ 强制刷新云端目录中…' : '⏳ 正在绑定并读取云端目录…'; });
          try {
            // 🔴 DNS式：绑定只拉目录(几KB秒完)，项目内容等首页点选时再拉
            final count = await bindOnly(p, onProgress: (s) { setD(() => msg = '⏳ $s'); })
                .timeout(const Duration(seconds: 90));
            setD(() { busy = false; msg = '✅ 已绑定：云端目录 $count 个项目（秒开）。\n回主页 → 来源选「🔐云端」→ 点项目即加载。\n想先把全部项目存本地：主页云端旁 ⋮ → 一次拉取全部。'; });
            onApplied?.call();
          } catch (e) {
            // 🔴 旧格式(v1单文件)兜底：走原来的全量下载
            try {
              setD(() => msg = '⏳ 旧格式兼容模式：正在拉取全部…');
              final snap = await download(p, onProgress: (s) { setD(() => msg = '⏳ $s'); })
                  .timeout(const Duration(seconds: 360));
              await bind(p);
              await apply(snap);
              final projects = (((snap['lineups'] as Map?)?['projects'] as List?) ?? []).length;
              setD(() { busy = false; msg = '✅ 同步成功（旧格式）：$projects 个项目。'; });
              onApplied?.call();
            } catch (e2) {
              setD(() { busy = false; msg = '❌ ${e2.toString().replaceAll('Exception: ', '')}\n检查网络 / 密码是否与 PC 一致'; });
            }
          }
        }
        return AlertDialog(
          backgroundColor: const Color(0xFF161A2C),
          title: const Text('🔐 个人加密同步', style: TextStyle(fontSize: 15, color: Color(0xFF7CFC9B))),
          content: SizedBox(width: 380, child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(width: double.infinity, padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: const Color(0x33FF5252), borderRadius: BorderRadius.circular(9),
                border: Border.all(color: const Color(0xFFFF5252), width: 2)),
              child: const Text('🚨 密码即唯一钥匙 · 端到端加密 · 无法找回\n忘记密码 = 云端数据永久无法解密，任何人（包括我们自己）都救不回来！\n请务必先记在安全的地方。',
                style: TextStyle(fontSize: 11, color: Color(0xFFFFD6D6), height: 1.6))),
            const SizedBox(height: 10),
            TextField(controller: ctrl, obscureText: true, style: const TextStyle(color: Colors.white, fontSize: 13),
              decoration: const InputDecoration(hintText: '同步密码（至少8位，字母+数字）', hintStyle: TextStyle(color: Colors.white30), border: OutlineInputBorder())),
            if (busy) const Padding(padding: EdgeInsets.only(top: 8), child: LinearProgressIndicator(minHeight: 3)),
            if (msg.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text(msg, style: const TextStyle(fontSize: 11, color: Color(0xFFFFB74D)))),
            const SizedBox(height: 10),
            Row(children: [
              Expanded(child: ElevatedButton(style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF2BB3A3)),
                onPressed: busy ? null : () => sync(force: false),
                child: const Text('绑定并同步', style: TextStyle(fontSize: 11)))),
              const SizedBox(width: 6),
              Expanded(child: OutlinedButton(
                onPressed: busy ? null : () => sync(force: true),
                child: const Text('🔄 强制刷新云端', style: TextStyle(fontSize: 11, color: Color(0xFF4FC3F7))))),
            ]),
            // 🔴 双向同步：手机改了云端项目后，增量回传（只传改动的那几个文件）
            FutureBuilder<int>(
              future: pendingEditCount(),
              builder: (ctx, snap) {
                final n = snap.data ?? 0;
                return Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: SizedBox(width: double.infinity,
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.cloud_upload, size: 14),
                      label: Text(n > 0 ? '📤 同步 $n 个改动到云端' : '📤 同步改动到云端（暂无改动）'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: n > 0 ? const Color(0xFF7CFC9B) : const Color(0xFF8A96AC),
                        side: BorderSide(color: n > 0 ? const Color(0xFF7CFC9B) : const Color(0xFF4A5568))),
                      onPressed: (busy || n == 0) ? null : () async {
                        final p = ctrl.text.trim();
                        final err = checkPwd(p);
                        if (err != null) { setD(() => msg = '❌ $err'); return; }
                        // 🔴 上传冷却3分钟
                        final cool = await PrivateSync.uploadCooldownLeft();
                        if (cool != null) { setD(() => msg = '⏳ $cool'); return; }
                        setD(() { busy = true; msg = '⏳ 正在上传改动…'; });
                        try {
                          final done = await uploadChangedProjects(p, onProgress: (s) {
                            setD(() => msg = '⏳ $s');
                          });
                          await PrivateSync.markUploaded(); // 成功才计冷却
                          setD(() { busy = false; msg = '✅ 已同步 $done 个项目到云端。PC 端点「下载并覆盖」即可拿到。'; });
                        } catch (e) {
                          setD(() { busy = false; msg = '❌ $e'; });
                        }
                      },
                    ),
                  ),
                );
              },
            ),
            Row(children: [
              TextButton(onPressed: () async {
                final snap = await cached();
                if (snap == null) { setD(() => msg = '暂无缓存，请先绑定并同步'); return; }
                final projects = (((snap['lineups'] as Map?)?['projects'] as List?) ?? []).length;
                setD(() => msg = '本地缓存：${((snap['data'] as Map?) ?? {}).length} 项设置 · 主页项目 $projects 个');
              }, child: const Text('查看缓存', style: TextStyle(fontSize: 11, color: Color(0xFF4FC3F7)))),
              TextButton(onPressed: () async { await unbind(); setD(() => msg = '已解绑'); onApplied?.call(); },
                child: const Text('解绑', style: TextStyle(fontSize: 11, color: Color(0xFFFF8A80)))),
            ]),
            // 🔴 同步本地阵容到云端：弹多选列表，勾选后追加到云端（后者覆盖前者）
            Row(children: [
              Expanded(child: TextButton.icon(
                icon: const Icon(Icons.add_to_photos, size: 14),
                label: const Text('📥 同步本地阵容到云端', style: TextStyle(fontSize: 11)),
                style: TextButton.styleFrom(foregroundColor: const Color(0xFFFFD54F)),
                onPressed: busy ? null : () async {
                  final p = ctrl.text.trim();
                  final err = checkPwd(p);
                  if (err != null) { setD(() => msg = '❌ $err'); return; }
                  // 🔴 上传冷却3分钟（选阵容前先检查，避免选完才被告知）
                  final cool = await PrivateSync.uploadCooldownLeft();
                  if (cool != null) { setD(() => msg = '⏳ $cool'); return; }
                  final lib = await ProjectLibrary.load();
                  if (lib.isEmpty) { setD(() => msg = '❌ 没有本地阵容可同步'); return; }
                  if (!ctx2.mounted) return;
                  final picked = await showDialog<List<int>>(
                    context: ctx2,
                    builder: (dctx) => _LocalPickDialog(items: lib),
                  );
                  if (picked == null || picked.isEmpty || !ctx2.mounted) return;
                  final chosen = picked.map((i) => (lib[i] as Map).cast<String, dynamic>()).toList();
                  setD(() { busy = true; msg = '⏳ 正在同步 ${chosen.length} 个本地阵容到云端…'; });
                  try {
                    final done = await syncLocalProjectsToCloud(p, chosen, onProgress: (s) {
                      setD(() => msg = '⏳ $s');
                    });
                    await PrivateSync.markUploaded(); // 成功才计冷却
                    setD(() { busy = false; msg = '✅ 已追加 $done 个本地阵容到云端（同名/同编号后者覆盖前者）。'; });
                    onApplied?.call();
                  } catch (e) {
                    setD(() { busy = false; msg = '❌ ${e.toString().replaceAll('Exception: ', '')}'; });
                  }
                },
              )),
            ]),
          ]))),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('关闭'))],
        );
      }),
    );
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

  // ===== 🔴 双向同步：手机改云端项目后，增量回传单个项目文件（2026-12-08） =====
  /// 上传冷却：两次上传间隔至少3分钟，避免短时间反复上传触发GitHub限流。
  /// 返回 null=可以上传，否则返回剩余时间提示文字。
  static const _lastUploadKey = 'tfjl_mobile_last_upload_at';
  static const _uploadCooldownMs = 3 * 60 * 1000;
  static Future<String?> uploadCooldownLeft() async {
    final p = await SharedPreferences.getInstance();
    final lastAt = p.getInt(_lastUploadKey) ?? 0;
    if (lastAt == 0) return null;
    final elapsed = DateTime.now().millisecondsSinceEpoch - lastAt;
    if (elapsed >= _uploadCooldownMs) return null;
    final left = ((_uploadCooldownMs - elapsed) / 1000).ceil();
    return '上传太频繁：距上次上传不足 3 分钟，请再等 ${left ~/ 60} 分 ${left % 60} 秒。短时间反复上传会触发云端限流。';
  }

  /// 上传成功后调用，记录冷却起点（失败不调用）
  static Future<void> markUploaded() async {
    final p = await SharedPreferences.getInstance();
    await p.setInt(_lastUploadKey, DateTime.now().millisecondsSinceEpoch);
  }

  static const pendingEditsKey = 'tfjl_cloud_pending_edits'; // 待上传的 _pNNNN.json 列表

  /// 递归清洗参考图（与PC端stripImages一致）：referenceImages/img/image/base64/dataUrl 字段全剔除
  static dynamic _stripImages(dynamic obj) {
    if (obj is List) return obj.map((e) => _stripImages(e)).toList();
    if (obj is Map) {
      final o = <String, dynamic>{};
      obj.forEach((k, v) {
        final key = k.toString();
        if (RegExp(r'referenceImages|img|image|base64|dataUrl', caseSensitive: false).hasMatch(key)) return;
        if (key == 'content' && v is String && v.trim().startsWith('{')) {
          try { o[k] = jsonEncode(_stripImages(jsonDecode(v))); return; } catch (_) {}
        }
        o[k] = _stripImages(v);
      });
      return o;
    }
    return obj;
  }

  /// 标记一个云端项目被改动：写缓存 + 记入待上传列表
  static Future<void> markCloudEdit(String file, Map<String, dynamic> proj) async {
    final p = await SharedPreferences.getInstance();
    final clean = (_stripImages(proj) as Map).cast<String, dynamic>();
    await p.setString('cloud_proj_$file', jsonEncode(clean));
    final set = (p.getStringList(pendingEditsKey) ?? <String>[]).toSet();
    set.add(file);
    await p.setStringList(pendingEditsKey, set.toList());
  }

  /// 读待上传项目数
  static Future<int> pendingEditCount() async {
    final p = await SharedPreferences.getInstance();
    return (p.getStringList(pendingEditsKey) ?? <String>[]).length;
  }

  /// 某项目是否有本地未上传改动（有则不能被云端静默拉新覆盖）
  static Future<bool> hasPendingEdit(String file) async {
    final p = await SharedPreferences.getInstance();
    return (p.getStringList(pendingEditsKey) ?? <String>[]).contains(file);
  }

  /// 增量上传：只传待上传列表里的项目文件，不动manifest，不碰参考图
  /// 明文结构与PC端一致：{'v':1, 'project': {...}} → encrypt → writeFile(_pNNNN.json)
  static Future<int> uploadChangedProjects(String pwd, {void Function(String)? onProgress}) async {
    final p = await SharedPreferences.getInstance();
    final files = p.getStringList(pendingEditsKey) ?? <String>[];
    if (files.isEmpty) return 0;
    final chk = checkPwd(pwd);
    if (chk != null) throw FormatException(chk);
    int done = 0;
    final okFiles = <String>[];
    for (final file in files) {
      onProgress?.call('上传 ${file.split('_').last}（${done + 1}/${files.length}）…');
      try {
        final raw = p.getString('cloud_proj_$file');
        if (raw == null || raw.isEmpty) continue;
        final proj = (_stripImages(jsonDecode(raw)) as Map).cast<String, dynamic>();
        final env = encrypt({'v': 1, 'project': proj}, pwd);
        final ok = await GistClient.writeFile(gistId, file, jsonEncode(env));
        if (ok) { done++; okFiles.add(file); }
      } catch (e) { debugPrint('[PrivateSync] 上传 $file 失败: $e'); }
    }
    // 只清除上传成功的，失败的留着下次重试
    if (okFiles.isNotEmpty) {
      final remain = files.where((f) => !okFiles.contains(f)).toList();
      if (remain.isEmpty) await p.remove(pendingEditsKey);
      else await p.setStringList(pendingEditsKey, remain);
    }
    return done;
  }

  /// 🔴 同步本地阵容到云端：读manifest→追加项目(时间戳编号)→写项目文件+写回manifest
  /// 后者覆盖前者：新项目直接追加，编号用毫秒时间戳避免与PC端pNNNN冲突。
  /// [projects] 是本地项目列表 [{name, category, project}]
  static Future<int> syncLocalProjectsToCloud(String pwd, List<Map<String, dynamic>> projects,
      {void Function(String)? onProgress}) async {
    final chk = checkPwd(pwd);
    if (chk != null) throw FormatException(chk);
    if (projects.isEmpty) return 0;
    final name = fileNameFor(pwd);

    // 1) 读 manifest（raw直链优先，失败才退API）
    onProgress?.call('读取云端目录…');
    final mtxt = await _rawRead(name, allowApiFallback: true);
    if (mtxt == null || mtxt.isEmpty) throw const FormatException('读不到云端目录，请先绑定/上传一次');
    final env = jsonDecode(mtxt) as Map<String, dynamic>;
    final manifest = decrypt(env, pwd);
    if (manifest['v'] != 2 || manifest['projects'] is! List) {
      throw const FormatException('云端是旧格式(v1)，请先在PC端重新上传一次');
    }
    final mprojects = (manifest['projects'] as List).whereType<Map<String, dynamic>>().toList();

    // 2) 逐项目：时间戳编号 → 写项目文件 → 追加清单条目
    int done = 0;
    final now = DateTime.now().millisecondsSinceEpoch;
    for (var i = 0; i < projects.length; i++) {
      final item = projects[i];
      final proj = (_stripImages(item['project'] ?? item) as Map).cast<String, dynamic>();
      final pname = proj['name']?.toString() ?? item['name']?.toString() ?? '未命名';
      final cat = proj['category']?.toString() ?? item['category']?.toString() ?? '';
      onProgress?.call('上传「$pname」（${i + 1}/${projects.length}）…');
      // 毫秒时间戳 + 序号，绝对唯一
      final file = '${name.substring(0, name.length - 5)}_p${now + i}.json';
      final penc = jsonEncode(encrypt({'v': 1, 'project': proj}, pwd));
      final ok = await GistClient.writeFile(gistId, file, penc);
      if (!ok) { debugPrint('[PrivateSync] 写项目文件失败: $file'); continue; }
      mprojects.add({
        'i': mprojects.length,
        'file': file,
        'size': penc.length,
        'name': pname,
        'category': cat,
      });
      // 同时写本地缓存，云端目录立即能看到
      final p = await SharedPreferences.getInstance();
      await p.setString('cloud_proj_$file', jsonEncode({...proj, '_file': file}));
      done++;
    }

    if (done == 0) return 0;

    // 3) 写回 manifest（清单追加了新项目）
    onProgress?.call('更新云端目录…');
    manifest['projects'] = mprojects;
    manifest['ts'] = DateTime.now().millisecondsSinceEpoch;
    final menv = jsonEncode(encrypt(Map<String, dynamic>.from(manifest), pwd));
    final mOk = await GistClient.writeFile(gistId, name, menv);
    if (!mOk) {
      // manifest 写失败：项目文件已传但目录没更新，提示用户重开刷新
      debugPrint('[PrivateSync] manifest 写回失败，新项目文件已上传但目录未更新');
      throw const FormatException('项目已上传，但云端目录更新失败，请稍后点「强制刷新云端」');
    }

    // 4) 更新本地目录缓存（追加新条目，秒开可见）
    final p = await SharedPreferences.getInstance();
    final idxRaw = p.getString('cloud_index_cache');
    final idx = idxRaw != null ? (jsonDecode(idxRaw) as Map<String, dynamic>) : {'projects': <dynamic>[]};
    final idxList = (idx['projects'] as List?) ?? <dynamic>[];
    for (final mp in mprojects.skip(mprojects.length - done)) {
      idxList.add({'name': mp['name'] ?? '', 'category': mp['category'] ?? '', 'file': mp['file'] ?? ''});
    }
    idx['projects'] = idxList;
    idx['ts'] = DateTime.now().millisecondsSinceEpoch;
    await p.setString('cloud_index_cache', jsonEncode(idx));
    return done;
  }
}

/// 本地阵容多选对话框（同步到云端用）
class _LocalPickDialog extends StatefulWidget {
  final List<dynamic> items;
  const _LocalPickDialog({required this.items});
  @override
  State<_LocalPickDialog> createState() => _LocalPickDialogState();
}

class _LocalPickDialogState extends State<_LocalPickDialog> {
  final Set<int> _sel = <int>{};
  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: const Color(0xFF161A2C),
      title: const Text('选择本地阵容同步到云端', style: TextStyle(fontSize: 14, color: Color(0xFFFFD54F))),
      content: SizedBox(
        width: 360,
        height: 420,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text('已选 ${_sel.length} 个 · 同名后者覆盖前者', style: const TextStyle(fontSize: 11, color: Color(0xFF8A96AC))),
          ),
          Expanded(child: ListView.builder(
            itemCount: widget.items.length,
            itemBuilder: (ctx, i) {
              final it = (widget.items[i] as Map).cast<String, dynamic>();
              final nm = it['name']?.toString() ?? '未命名';
              final cat = it['category']?.toString() ?? '';
              return CheckboxListTile(
                dense: true,
                value: _sel.contains(i),
                activeColor: const Color(0xFF7CFC9B),
                title: Text(nm, style: const TextStyle(fontSize: 12, color: Colors.white)),
                subtitle: Text(cat, style: const TextStyle(fontSize: 10, color: Color(0xFF8A96AC))),
                onChanged: (v) => setState(() { if (v == true) _sel.add(i); else _sel.remove(i); }),
              );
            },
          )),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('取消')),
        TextButton(
          onPressed: () => Navigator.pop(context, _sel.toList()),
          child: const Text('同步选中', style: TextStyle(color: Color(0xFF7CFC9B))),
        ),
      ],
    );
  }
}
