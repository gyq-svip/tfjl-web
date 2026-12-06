import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'data_store.dart';
import 'dr_system.dart';
import 'import_util.dart';

/// 📤📥 阵容备份导入导出 —— 与 PC 端「数据导出/导入」同格式（TFJL-backup-*.json）
/// PC 格式：{ version:'2.1', exportDate, categories:[], projects:[扁平项目行], localStorage:{} }
/// PC 项目行是扁平的（name/category/myHandCards/...），APP 本地库是嵌套的 {name, category, project:{...}}
/// 卡结构两边一致：{id, name, placed, isEngineering, profession, type}
class BackupTransfer {
  /// 📥 导入 PC 备份文件。返回结果文案（含导入数量）
  static Future<String> importFromPc(BuildContext context) async {
    final picked = await FilePicker.platform.pickFiles(
      type: FileType.custom, allowedExtensions: ['json'], withData: true);
    final path = picked?.files.single.path;
    if (path == null) return '';
    try {
      final txt = await File(path).readAsString();
      final data = jsonDecode(txt);
      if (data is! Map || data['projects'] is! List) {
        return '❌ 文件格式不正确（不是 PC 端导出的 TFJL-backup 备份）';
      }
      // 统一走 ImportUtil（与需求墙智能导入、系统分享导入同一套逻辑）
      // 🔴 2026-12-06：导入加实时进度弹窗，避免点了没反馈
      var progress = 0, total = 0;
      StateSetter? setProgress;
      showDialog<void>(
        context: context, barrierDismissible: false,
        builder: (dctx) => StatefulBuilder(builder: (dctx2, setS) {
          setProgress = setS;
          return AlertDialog(
            backgroundColor: const Color(0xFF161A2C),
            title: const Text('📥 正在导入阵容', style: TextStyle(fontSize: 15, color: Color(0xFFFFD54F))),
            content: SizedBox(width: 300, child: Column(mainAxisSize: MainAxisSize.min, children: [
              LinearProgressIndicator(value: total > 0 ? progress / total : null, minHeight: 5),
              const SizedBox(height: 10),
              Text('正在写入 $progress / $total 个阵容…', style: const TextStyle(fontSize: 12, color: Color(0xFFCFD6E6))),
            ])),
          );
        }),
      );
      Future<void> closeDlg() async { if (Navigator.of(context, rootNavigator: true).canPop()) Navigator.of(context, rootNavigator: true).pop(); }
      final result = await ImportUtil.fromJsonText(txt, defaultCategory: 'PC导入', onProgress: (done, all) {
        progress = done; total = all;
        try { setProgress?.call(() {}); } catch (_) {}
      });
      await closeDlg();
      final pcVer = data['version']?.toString() ?? '?';
      if (!result.ok) return '❌ ${result.message}';
      return '✅ 导入成功（PC备份 v$pcVer）：${result.message.replaceFirst('✅ 导入成功：', '')}';
    } catch (e) {
      return '❌ 导入失败：$e';
    }
  }

  /// 📤 导出全部阵容为 PC 兼容备份文件
  static Future<String> exportToPc(BuildContext context) async {
    var closed = false;
    void closeDlg() {
      if (closed) return;
      closed = true;
      try {
        final nav = Navigator.of(context, rootNavigator: true);
        if (nav.canPop()) nav.pop();
      } catch (_) {}
    }
    showDialog<void>(
      context: context, barrierDismissible: false,
      builder: (_) => const AlertDialog(
        backgroundColor: Color(0xFF161A2C),
        title: Text('📤 正在生成备份', style: TextStyle(fontSize: 15, color: Color(0xFF4CAF50))),
        content: SizedBox(width: 260, child: Column(mainAxisSize: MainAxisSize.min, children: [
          LinearProgressIndicator(minHeight: 5), SizedBox(height: 10),
          Text('正在打包全部阵容…', style: TextStyle(fontSize: 12, color: Color(0xFFCFD6E6))),
        ])),
      ),
    );
    try {
      final lib = await ProjectLibrary.load();
      if (lib.isEmpty) return '本地还没有任何阵容项目';
      final projects = <Map<String, dynamic>>[];
      final cats = <String>[];
      for (final it in lib) {
        final m = it as Map;
        final p = (m['project'] as Map?) ?? {};
        // APP 嵌套结构 → PC 扁平项目行
        final flat = Map<String, dynamic>.from(p);
        flat['name'] = m['name'];
        flat['category'] = m['category'] ?? '默认分类';
        flat['timestamp'] = flat['timestamp'] ?? DateTime.now().toIso8601String();
        projects.add(flat);
        final c = (m['category'] ?? '默认分类').toString();
        if (!cats.contains(c)) cats.add(c);
      }
      final exportData = {
        'version': '2.1',
        'exportDate': DateTime.now().toIso8601String(),
        'categories': cats,
        'projects': projects,
        // 减伤表一起带走（PC 导入时可恢复洗炼/特殊技能）
        'localStorage': {'tdjl_dr_tables_v2': DrSystem.exportForPc()},
      };
      final jsonStr = const JsonEncoder.withIndent('  ').convert(exportData);
      closeDlg();   // 先收弹窗，再弹系统文件选择器，避免被挡
      final fileName = 'TFJL-backup-${DateTime.now().toIso8601String().slice(0, 10)}.json';
      final save = await FilePicker.platform.saveFile(fileName: fileName, type: FileType.custom, allowedExtensions: ['json']);
      if (save == null) return '';   // 用户取消
      try {
        final f = File(save);
        await f.writeAsString(jsonStr);
        return '✅ 已导出 ${projects.length} 个项目到：$save（PC 端「导入数据」可直接恢复）';
      } catch (e) {
        return '❌ 写入失败：$e';
      }
    } finally {
      closeDlg();
    }
  }
}

extension _Slice on String {
  String slice(int start, int end) => substring(start, end < length ? end : length);
}
