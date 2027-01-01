import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// GBA 触屏控件类型（自由画布布局，可拖动/缩放/增删）
enum GbaCtlType { screen, joystick, dpad, a, b, l, r, start, select, c_ab, macro, turboX, turboY }

extension GbaCtlInfo on GbaCtlType {
  String get label {
    switch (this) {
      case GbaCtlType.screen:
        return '🖥 显示屏幕';
      case GbaCtlType.joystick:
        return '摇杆';
      case GbaCtlType.dpad:
        return '方向键';
      case GbaCtlType.a:
        return 'A';
      case GbaCtlType.b:
        return 'B';
      case GbaCtlType.l:
        return 'L';
      case GbaCtlType.r:
        return 'R';
      case GbaCtlType.start:
        return 'START';
      case GbaCtlType.select:
        return 'SELECT';
      case GbaCtlType.c_ab:
        return 'C(AB)';
      case GbaCtlType.macro:
        return '⚡ 自定义连招宏';
      case GbaCtlType.turboX:
        return '⚡ X 连跳（按住连发 A）';
      case GbaCtlType.turboY:
        return '⚡ Y 连发（按住连发 B）';
    }
  }
}

class GbaCtlItem {
  GbaCtlItem({required this.type, required this.x, required this.y, required this.w, required this.h, this.macroId});
  GbaCtlType type;
  double x, y, w, h;
  String? macroId;

  Map<String, dynamic> toJson() => {
        'type': type.name, 'x': x, 'y': y, 'w': w, 'h': h,
        if (macroId != null) 'macroId': macroId,
      };

  static GbaCtlItem? fromJson(dynamic j) {
    if (j is! Map) return null;
    final name = (j['type'] ?? '').toString();
    GbaCtlType? t;
    for (final v in GbaCtlType.values) {
      if (v.name == name) { t = v; break; }
    }
    if (t == null) return null;
    double num2(dynamic v, double def) => v is num ? v.toDouble() : def;
    return GbaCtlItem(
      type: t,
      x: num2(j['x'], 0),
      y: num2(j['y'], 0),
      w: num2(j['w'], 100).clamp(30, 640),
      h: num2(j['h'], 100).clamp(24, 320),
      macroId: j['macroId']?.toString(),
    );
  }

  GbaCtlItem clone() => GbaCtlItem(type: type, x: x, y: y, w: w, h: h, macroId: macroId);
}

/// GBA 控件布局持久化（与 NES 统一的 360x620 竖屏画布，屏幕在上、摇杆左下、ABXY 右下）
class GbaLayout {
  static const double baseW = 360;
  static const double baseH = 620;
  static const String _key = 'tfjl_gba_layout_v3';

  static List<GbaCtlItem> defaults({bool joystick = true}) => [
        GbaCtlItem(type: GbaCtlType.screen, x: 20, y: 8, w: 320, h: 214),
        if (joystick)
          GbaCtlItem(type: GbaCtlType.joystick, x: 14, y: 430, w: 136, h: 136)
        else
          GbaCtlItem(type: GbaCtlType.dpad, x: 14, y: 430, w: 136, h: 136),
        GbaCtlItem(type: GbaCtlType.l, x: 14, y: 330, w: 76, h: 42),
        GbaCtlItem(type: GbaCtlType.r, x: 270, y: 330, w: 76, h: 42),
        GbaCtlItem(type: GbaCtlType.select, x: 112, y: 352, w: 64, h: 36),
        GbaCtlItem(type: GbaCtlType.start, x: 184, y: 352, w: 64, h: 36),
        GbaCtlItem(type: GbaCtlType.b, x: 176, y: 466, w: 72, h: 72),
        GbaCtlItem(type: GbaCtlType.a, x: 254, y: 434, w: 72, h: 72),
        GbaCtlItem(type: GbaCtlType.c_ab, x: 254, y: 516, w: 72, h: 48),
        GbaCtlItem(type: GbaCtlType.turboX, x: 176, y: 566, w: 54, h: 48),
        GbaCtlItem(type: GbaCtlType.turboY, x: 254, y: 568, w: 54, h: 48),
      ];

  static Future<List<GbaCtlItem>> load() async {
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_key);
      if (txt != null && txt.isNotEmpty) {
        final arr = jsonDecode(txt);
        if (arr is List) {
          final items = <GbaCtlItem>[];
          for (final e in arr) {
            final it = GbaCtlItem.fromJson(e);
            if (it != null) items.add(it);
          }
          if (items.isNotEmpty) {
            // 旧布局增量补上 X 连跳 / Y 连发，不覆盖用户自定义控件
            var added = false;
            if (!items.any((e) => e.type == GbaCtlType.turboX)) {
              items.add(GbaCtlItem(type: GbaCtlType.turboX, x: 176, y: 566, w: 54, h: 48));
              added = true;
            }
            if (!items.any((e) => e.type == GbaCtlType.turboY)) {
              items.add(GbaCtlItem(type: GbaCtlType.turboY, x: 254, y: 568, w: 54, h: 48));
              added = true;
            }
            if (added) await save(items);
            return items;
          }
        }
      }
    } catch (_) {}
    return defaults();
  }

  static Future<void> save(List<GbaCtlItem> items) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_key, jsonEncode(items.map((e) => e.toJson()).toList()));
    } catch (_) {}
  }
}
