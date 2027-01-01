import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// 🕹 内置街机游戏触屏控件（与 NES / GBA / 街机一致的自由画布自定义布局）
enum MiniCtlType { screen, dpad, joystick, a, b, c, start, select, turboX, turboY }

extension MiniCtlInfo on MiniCtlType {
  String get label => switch (this) {
        MiniCtlType.screen => '🖥 显示屏幕',
        MiniCtlType.dpad => '✚ 十字方向键',
        MiniCtlType.joystick => '🕹 摇杆',
        MiniCtlType.a => '🅰 A 键（旋转/发球/重开）',
        MiniCtlType.b => '🅱 B 键（加速）',
        MiniCtlType.c => '🅲 C 键（速降）',
        MiniCtlType.start => '⏻ START（暂停/重开）',
        MiniCtlType.select => '⏻ SELECT（暂停）',
        MiniCtlType.turboX => '⚡ X 连发（反复 A）',
        MiniCtlType.turboY => '⚡ Y 连发（反复 B）',
      };
}

class MiniCtlItem {
  MiniCtlItem({required this.type, required this.x, required this.y, required this.w, required this.h});
  MiniCtlType type;
  double x, y, w, h;

  Map<String, dynamic> toJson() => {'type': type.name, 'x': x, 'y': y, 'w': w, 'h': h};

  static MiniCtlItem? fromJson(dynamic j) {
    if (j is! Map) return null;
    for (final v in MiniCtlType.values) {
      if (v.name == (j['type'] ?? '').toString()) {
        double n(dynamic k, double def) => k is num ? k.toDouble() : def;
        return MiniCtlItem(
          type: v,
          x: n(j['x'], 0),
          y: n(j['y'], 0),
          w: n(j['w'], 100).clamp(30, 640),
          h: n(j['h'], 100).clamp(24, 500),
        );
      }
    }
    return null;
  }

  MiniCtlItem clone() => MiniCtlItem(type: type, x: x, y: y, w: w, h: h);
}

/// 内置游戏布局持久化（360x620 竖屏自由画布，可拖动/缩放/增删/恢复默认）
class MiniLayout {
  static const double baseW = 360;
  static const double baseH = 620;
  static const String _key = 'tfjl_mini_layout_v1';

  static List<MiniCtlItem> defaults() => [
        MiniCtlItem(type: MiniCtlType.screen, x: 20, y: 8, w: 320, h: 400),
        MiniCtlItem(type: MiniCtlType.dpad, x: 14, y: 430, w: 136, h: 136),
        MiniCtlItem(type: MiniCtlType.start, x: 168, y: 430, w: 56, h: 40),
        MiniCtlItem(type: MiniCtlType.b, x: 170, y: 484, w: 62, h: 62),
        MiniCtlItem(type: MiniCtlType.a, x: 242, y: 446, w: 68, h: 68),
        MiniCtlItem(type: MiniCtlType.c, x: 254, y: 524, w: 56, h: 56),
        MiniCtlItem(type: MiniCtlType.turboX, x: 168, y: 556, w: 56, h: 48),
        MiniCtlItem(type: MiniCtlType.turboY, x: 242, y: 580, w: 56, h: 40),
      ];

  static MiniCtlItem itemFor(MiniCtlType t) => switch (t) {
        MiniCtlType.screen => MiniCtlItem(type: t, x: 20, y: 8, w: 320, h: 400),
        MiniCtlType.dpad => MiniCtlItem(type: t, x: 14, y: 430, w: 136, h: 136),
        MiniCtlType.joystick => MiniCtlItem(type: t, x: 14, y: 430, w: 136, h: 136),
        MiniCtlType.a => MiniCtlItem(type: t, x: 242, y: 446, w: 68, h: 68),
        MiniCtlType.b => MiniCtlItem(type: t, x: 170, y: 484, w: 62, h: 62),
        MiniCtlType.c => MiniCtlItem(type: t, x: 254, y: 524, w: 56, h: 56),
        MiniCtlType.start => MiniCtlItem(type: t, x: 168, y: 430, w: 56, h: 40),
        MiniCtlType.select => MiniCtlItem(type: t, x: 112, y: 430, w: 56, h: 40),
        MiniCtlType.turboX => MiniCtlItem(type: t, x: 168, y: 556, w: 56, h: 48),
        MiniCtlType.turboY => MiniCtlItem(type: t, x: 242, y: 580, w: 56, h: 40),
      };

  static Future<List<MiniCtlItem>> load() async {
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_key);
      if (txt != null && txt.isNotEmpty) {
        final arr = jsonDecode(txt);
        if (arr is List) {
          final items = arr.whereType<Map>().map((m) => MiniCtlItem.fromJson(m)).whereType<MiniCtlItem>().toList();
          if (items.isNotEmpty) return items;
        }
      }
    } catch (_) {}
    return defaults();
  }

  static Future<void> save(List<MiniCtlItem> items) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_key, jsonEncode(items.map((e) => e.toJson()).toList()));
    } catch (_) {}
  }
}
