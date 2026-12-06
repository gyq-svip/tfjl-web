import 'dart:convert';
import 'dart:io' show File;
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'data_store.dart';
import 'dr_system.dart';

/// 通用导入工具 —— 一劳永逸：所有「把外部内容变成 App 本地数据」的入口都走这里。
///
/// 调用场景：
///   - 需求墙「智能导入」（gist 链接）
///   - PC 备份文件导入（TFJL-backup-*.json）
///   - 系统分享 / 文件打开导入（脚本、减伤、阵容）
///   - 以后任何新入口
///
/// 统一产出 ImportResult（成功数/跳过数/消息），同名策略一致（自动加 _副本N）。
class ImportResult {
  final int projects;
  final int scripts;
  final int skipped;
  final String message;
  const ImportResult({this.projects = 0, this.scripts = 0, this.skipped = 0, required this.message});
  bool get ok => projects > 0 || scripts > 0;
}

class ImportUtil {
  /// 从 gist 链接/ID 智能导入（需求墙分享用）。
  /// 支持 raw 链接、gist.github.com 页面链接、纯 32 位 gistId。
  static Future<ImportResult> fromGistUrl(String url, {String defaultCategory = '需求墙导入'}) async {
    final gid = _gistIdFromUrl(url);
    if (gid == null || gid.isEmpty) return const ImportResult(message: '分享链接无效');
    try {
      final tok = await GistClient.fetchToken();
      final gr = await http.get(Uri.parse('https://api.github.com/gists/$gid'),
        headers: {'User-Agent': 'TFJL-App', 'Accept': 'application/vnd.github+json',
          if (tok.isNotEmpty) 'Authorization': 'token $tok'}).timeout(const Duration(seconds: 25));
      if (gr.statusCode != 200) {
        return ImportResult(message: gr.statusCode == 404 ? '分享已失效（作者可能已删除）' : 'HTTP ${gr.statusCode}');
      }
      final gj = jsonDecode(gr.body) as Map<String, dynamic>;
      final files = (gj['files'] as Map?)?.cast<String, dynamic>() ?? {};
      if (files.isEmpty) return const ImportResult(message: '分享内容为空');

      var projects = 0, scripts = 0;
      final contentResults = <ImportResult>[];
      for (final entry in files.entries) {
        var content = entry.value['content']?.toString() ?? '';
        if (content.isEmpty && entry.value['raw_url'] != null) {
          final cr = await http.get(Uri.parse(entry.value['raw_url'].toString())).timeout(const Duration(seconds: 25));
          content = cr.body;
        }
        contentResults.add(await fromText(content, entry.key, defaultCategory: defaultCategory));
      }
      for (final r in contentResults) {
        projects += r.projects;
        scripts += r.scripts;
      }
      return ImportResult(projects: projects, scripts: scripts,
        message: '✅ 导入完成：阵容 $projects 个${scripts > 0 ? '，脚本 $scripts 个（存到下载目录）' : ''}');
    } catch (e) {
      return ImportResult(message: '导入失败：$e');
    }
  }

  /// 从文本内容智能导入（本地文件 / 备份 / 脚本通用）。
  /// fileName 决定优先解析方式：.json 走阵容/备份，其它走脚本文本。
  static Future<ImportResult> fromText(String content, String fileName, {String defaultCategory = '导入'}) async {
    if (content.trim().isEmpty) return const ImportResult(message: '内容为空');
    if (fileName.toLowerCase().endsWith('.json')) {
      return fromJsonText(content, defaultCategory: defaultCategory);
    }
    // 非 json：存为脚本文本文件
    return fromScriptText(content, fileName);
  }

  /// JSON 内容导入：支持全量备份 {projects:[...]}、单项目 {project:{...}}、直接项目对象。
  /// 与 PC 备份格式互通，同名自动加 _副本N。
  static Future<ImportResult> fromJsonText(String jsonStr, {String defaultCategory = '导入', void Function(int done, int total)? onProgress}) async {
    try {
      final obj = jsonDecode(jsonStr);
      List<dynamic>? rows;
      if (obj is Map && obj['projects'] is List) rows = obj['projects'] as List;
      else if (obj is Map && obj['project'] is Map) rows = [obj['project']];
      else if (obj is Map && obj['myHandCards'] != null) rows = [obj];
      if (rows == null || rows.isEmpty) return const ImportResult(message: '不是可识别的阵容/备份 JSON');

      final lib = await ProjectLibrary.load();
      final existing = lib.map((e) => (e as Map)['name']?.toString() ?? '').toSet();
      var added = 0, skipped = 0;
      final cats = <String>{};

      for (var ri = 0; ri < rows.length; ri++) {
        final row = rows[ri];
        onProgress?.call(ri, rows.length);
        if (row is! Map) continue;
        var name = (row['name'] ?? '导入阵容').toString();
        if (existing.contains(name)) { skipped++; continue; }
        final project = Map<String, dynamic>.from(row);
        // 分类规则：优先用分享阵容自带的 category（如「深海」，与网页需求墙一致）；
        // 只有没带分类时才用 defaultCategory（需求墙导入 / PC导入）。
        final cat = (row['category']?.toString().isNotEmpty == true
                ? row['category'].toString()
                : defaultCategory);
        if (cat.isNotEmpty) cats.add(cat);
        await ProjectLibrary.addProject(cat, name, project);
        existing.add(name);
        added++;
      }
      onProgress?.call(rows.length, rows.length);
      // 备份里带的减伤表一起恢复
      if (obj is Map && obj['localStorage'] is Map) {
        final ls = obj['localStorage'] as Map;
        if (ls['tdjl_dr_tables_v2'] != null) {
          try { await DrSystem.restoreFromPcLocal(ls['tdjl_dr_tables_v2'].toString()); } catch (_) {}
        }
      }
      return ImportResult(projects: added, skipped: skipped,
        message: '✅ 导入成功：新增 $added 个项目${skipped > 0 ? '；跳过 $skipped 个同名' : ''}${cats.isNotEmpty ? '（分类 ${cats.join('、')}）' : ''}');
    } catch (e) {
      return ImportResult(message: 'JSON 解析失败：$e');
    }
  }

  /// 脚本文本导入：存到 App 外部下载目录，供 ScriptSheet / 老马脚本读取。
  static Future<ImportResult> fromScriptText(String content, String fileName) async {
    try {
      final dir = await getExternalStorageDirectory();
      final base = dir?.path ?? '/sdcard/Download';
      final safe = fileName.replaceAll(RegExp(r'[^\w.\-]'), '_');
      final f = File('$base/$safe');
      await f.writeAsString(content);
      return ImportResult(scripts: 1, message: '✅ 脚本已保存：$safe');
    } catch (e) {
      return ImportResult(message: '脚本保存失败：$e');
    }
  }

  static String? _gistIdFromUrl(String url) {
    final raw = RegExp(r'gist\.githubusercontent\.com/[^/]+/([0-9a-f]{32})/', caseSensitive: false).firstMatch(url);
    if (raw != null) return raw.group(1);
    final html = RegExp(r'gist\.github\.com/[^/]+/([0-9a-f]{32})', caseSensitive: false).firstMatch(url);
    if (html != null) return html.group(1);
    final api = RegExp(r'gists/([0-9a-f]{32})', caseSensitive: false).firstMatch(url);
    if (api != null) return api.group(1);
    if (RegExp(r'^[0-9a-f]{32}$', caseSensitive: false).hasMatch(url.trim())) return url.trim();
    return null;
  }
}
