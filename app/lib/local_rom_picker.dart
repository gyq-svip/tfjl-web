import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';

/// 统一的「选择本地游戏」弹层：NES / GBA / 街机共用
/// 自带「↩ 返回」按钮 + 已缓存本地游戏列表，避免系统文件选择器无返回入口时卡死在选文件界面。
/// 返回null = 用户取消；返回路径 = 选中的本地文件。
Future<String?> pickLocalRomPath(BuildContext context, String platform) async {
  final ext = platform == 'gba' ? '.gba' : (platform == 'arcade' ? '.zip' : '.nes');
  final String? chosen = await showModalBottomSheet<String>(
    context: context,
    backgroundColor: const Color(0xFF1A1A34),
    isScrollControlled: true,
    useSafeArea: true,
    constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height - MediaQuery.of(context).padding.top - 24),
    builder: (ctx) => SafeArea(
      child: FutureBuilder<List<File>>(
        future: _localFiles(platform, ext),
        builder: (ctx, snap) {
          final files = snap.data ?? const <File>[];
          return SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 10, 8, 4),
                child: Row(children: [
                  Text('📂 选择本地 $ext 游戏',
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
                  const Spacer(),
                  TextButton.icon(
                    onPressed: () => Navigator.pop(ctx),
                    icon: const Icon(Icons.arrow_back, size: 15, color: Color(0xFF9AA4B8)),
                    label: const Text('返回', style: TextStyle(fontSize: 11.5, color: Color(0xFF9AA4B8))),
                  ),
                ]),
              ),
              ListTile(
                dense: true,
                leading: const Icon(Icons.folder_open, size: 18, color: Color(0xFFFFD24A)),
                title: const Text('📱 打开系统文件选择器', style: TextStyle(fontSize: 13, color: Color(0xFFFFD24A))),
                subtitle: Text('任何目录的 $ext 文件（取消可直接返回本页）', style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                onTap: () => Navigator.pop(ctx, '__system__'),
              ),
              if (files.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 2),
                  child: Text('本机已缓存（${files.length} 款，点开即玩）',
                      style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8))),
                ),
              for (final f in files)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.sports_esports, size: 18, color: Color(0xFF4ECDC4)),
                  title: Text(f.uri.pathSegments.isNotEmpty ? f.uri.pathSegments.last : f.path,
                      style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
                  onTap: () => Navigator.pop(ctx, f.path),
                ),
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 8, 14, 12),
                child: SizedBox(
                  width: double.infinity,
                  child: TextButton(
                    onPressed: () => Navigator.pop(ctx),
                    style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
                    child: const Text('↩ 返回游戏', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13)),
                  ),
                ),
              ),
            ]),
          );
        },
      ),
    ),
  );

  if (chosen == null || chosen == '__system__') {
    if (chosen == null) return null;
    try {
      final res = await FilePicker.platform.pickFiles(type: FileType.any, withData: false);
      return res?.files.isNotEmpty == true ? res!.files.first.path : null;
    } catch (_) {
      return null;
    }
  }
  return chosen;
}

Future<List<File>> _localFiles(String platform, String ext) async {
  try {
    final docs = await getApplicationDocumentsDirectory();
    final dir = Directory(platform == 'arcade'
        ? '${docs.path}/games/arcade/roms'
        : '${docs.path}/games/$platform');
    if (!await dir.exists()) return const <File>[];
    final entities = await dir.list().toList();
    final files = entities.whereType<File>().toList();
    return files.where((f) => f.path.toLowerCase().endsWith(ext)).toList()
      ..sort((a, b) => a.path.compareTo(b.path));
  } catch (_) {
    return const <File>[];
  }
}
