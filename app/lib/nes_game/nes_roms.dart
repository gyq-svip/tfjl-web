import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// 内置 ROM 条目
class BuiltinRom {
  const BuiltinRom({required this.asset, required this.name, required this.fileName});

  final String asset;     // assets/games/nes/xxx.nes
  final String name;      // 游戏列表显示名
  final String fileName;  // 文件名
}

const String _lastRomKey = 'tfjl_nes_last_rom_v1';

/// 兜底清单：AssetManifest 读取失败时使用（与 assets/games/nes/ 目录保持一致）
const List<BuiltinRom> kFallbackRoms = [
  BuiltinRom(asset: 'assets/games/nes/contra.nes', name: '魂斗罗改版 / 超级玛丽（内置）', fileName: 'contra.nes'),
  BuiltinRom(asset: 'assets/games/nes/contra_30lives.nes', name: '魂斗罗 30命 S枪（内置）', fileName: 'contra_30lives.nes'),
  BuiltinRom(asset: 'assets/games/nes/cuban_warrior_cn.nes', name: '古巴战士·惊风汉化（内置）', fileName: 'cuban_warrior_cn.nes'),
  BuiltinRom(asset: 'assets/games/nes/final_fight_hack.nes', name: '快打旋风·阿木一坑2026（内置）', fileName: 'final_fight_hack.nes'),
  BuiltinRom(asset: 'assets/games/nes/bomberman_god.nes', name: '炸弹人不死（内置）', fileName: 'bomberman_god.nes'),
  BuiltinRom(asset: 'assets/games/nes/super_mario_2_crack.nes', name: '超级玛丽2 破解版（内置）', fileName: 'super_mario_2_crack.nes'),
  BuiltinRom(asset: 'assets/games/nes/super_mario_2_invisible.nes', name: '超级玛丽2 隐身版（内置）', fileName: 'super_mario_2_invisible.nes'),
];

/// 自动发现 assets/games/nes/ 下所有 .nes 文件。
/// 新增内置游戏：只需把 .nes 放进 D:/tfjl_app/assets/games/nes/，然后重新打包 IPA/APK，
/// 无需再改 pubspec.yaml（已按整个目录注册）或本文件。
Future<List<BuiltinRom>> loadBuiltinRoms() async {
  try {
    final txt = await rootBundle.loadString('AssetManifest.json');
    final manifest = jsonDecode(txt) as Map<String, dynamic>;
    final files = manifest.keys
        .where((k) => k.startsWith('assets/games/nes/') && k.toLowerCase().endsWith('.nes'))
        .toList();
    if (files.isNotEmpty) {
      // 内置首款 contra.nes 排最前，其余按文件名排序
      files.sort((a, b) {
        if (a == 'assets/games/nes/contra.nes') return -1;
        if (b == 'assets/games/nes/contra.nes') return 1;
        return a.compareTo(b);
      });
      return files.map((f) => BuiltinRom(asset: f, name: _displayName(f), fileName: f.split('/').last)).toList();
    }
  } catch (_) {}
  return kFallbackRoms;
}

String _displayName(String asset) {
  const overrides = {
    'assets/games/nes/contra.nes': '魂斗罗改版 / 超级玛丽（内置）',
    'assets/games/nes/contra_30lives.nes': '魂斗罗 30命 S枪（内置）',
    'assets/games/nes/cuban_warrior_cn.nes': '古巴战士·惊风汉化（内置）',
    'assets/games/nes/final_fight_hack.nes': '快打旋风·阿木一坑2026（内置）',
    'assets/games/nes/bomberman_god.nes': '炸弹人不死（内置）',
    'assets/games/nes/super_mario_2_crack.nes': '超级玛丽2 破解版（内置）',
    'assets/games/nes/super_mario_2_invisible.nes': '超级玛丽2 隐身版（内置）',
  };
  if (overrides.containsKey(asset)) return overrides[asset]!;
  final base = asset.split('/').last.replaceAll(RegExp(r'\.nes$', caseSensitive: false), '');
  final clean = base.replaceAll('_', ' ').trim();
  return '${clean.isEmpty ? '未命名游戏' : clean}（内置）';
}

Future<String?> loadLastRom() async {
  try {
    return (await SharedPreferences.getInstance()).getString(_lastRomKey);
  } catch (_) {
    return null;
  }
}

Future<void> saveLastRom(String asset) async {
  try {
    await (await SharedPreferences.getInstance()).setString(_lastRomKey, asset);
  } catch (_) {}
}
