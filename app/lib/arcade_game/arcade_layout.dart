import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// 🕹 街机触屏控件类型（沿用 NES/GBA 自由画布布局模型）
enum ArcadeCtlType { screen, joystick, dpad, a, b, x, y, l, r, start, select, c_ab, macro, turboX, turboY }

extension ArcadeCtlInfo on ArcadeCtlType {
  String get label {
    switch (this) {
      case ArcadeCtlType.screen:
        return '🖥 显示屏幕';
      case ArcadeCtlType.joystick:
        return '摇杆';
      case ArcadeCtlType.dpad:
        return '方向键';
      case ArcadeCtlType.a:
        return 'A';
      case ArcadeCtlType.b:
        return 'B';
      case ArcadeCtlType.x:
        return 'X';
      case ArcadeCtlType.y:
        return 'Y';
      case ArcadeCtlType.l:
        return 'L';
      case ArcadeCtlType.r:
        return 'R';
      case ArcadeCtlType.start:
        return 'START';
      case ArcadeCtlType.select:
        return 'SELECT';
      case ArcadeCtlType.c_ab:
        return 'C(AB)';
      case ArcadeCtlType.macro:
        return '⚡ 自定义连招宏';
      case ArcadeCtlType.turboX:
        return '⚡ X 连跳（按住连发 A）';
      case ArcadeCtlType.turboY:
        return '⚡ Y 连发（按住连发 B）';
    }
  }
}

class ArcadeCtlItem {
  ArcadeCtlItem({required this.type, required this.x, required this.y, required this.w, required this.h, this.macroId});
  ArcadeCtlType type;
  double x, y, w, h;
  String? macroId;

  Map<String, dynamic> toJson() => {
        'type': type.name, 'x': x, 'y': y, 'w': w, 'h': h,
        if (macroId != null) 'macroId': macroId,
      };

  static ArcadeCtlItem? fromJson(dynamic j) {
    if (j is! Map) return null;
    final name = (j['type'] ?? '').toString();
    ArcadeCtlType? t;
    for (final v in ArcadeCtlType.values) {
      if (v.name == name) { t = v; break; }
    }
    if (t == null) return null;
    double num2(dynamic v, double def) => v is num ? v.toDouble() : def;
    return ArcadeCtlItem(
      type: t,
      x: num2(j['x'], 0),
      y: num2(j['y'], 0),
      w: num2(j['w'], 100).clamp(30, 640),
      h: num2(j['h'], 100).clamp(24, 320),
      macroId: j['macroId']?.toString(),
    );
  }

  ArcadeCtlItem clone() => ArcadeCtlItem(type: type, x: x, y: y, w: w, h: h, macroId: macroId);
}

/// 街机控件布局持久化（与 NES/GBA 统一的 360x620 竖屏画布）
class ArcadeLayout {
  static const double baseW = 360;
  static const double baseH = 620;
  static const String _key = 'tfjl_arcade_layout_v1';

  static List<ArcadeCtlItem> defaults({bool joystick = true}) => [
        ArcadeCtlItem(type: ArcadeCtlType.screen, x: 20, y: 8, w: 320, h: 214),
        if (joystick)
          ArcadeCtlItem(type: ArcadeCtlType.joystick, x: 14, y: 430, w: 136, h: 136)
        else
          ArcadeCtlItem(type: ArcadeCtlType.dpad, x: 14, y: 430, w: 136, h: 136),
        ArcadeCtlItem(type: ArcadeCtlType.l, x: 14, y: 330, w: 76, h: 42),
        ArcadeCtlItem(type: ArcadeCtlType.r, x: 270, y: 330, w: 76, h: 42),
        ArcadeCtlItem(type: ArcadeCtlType.select, x: 112, y: 352, w: 64, h: 36),
        ArcadeCtlItem(type: ArcadeCtlType.start, x: 184, y: 352, w: 64, h: 36),
        ArcadeCtlItem(type: ArcadeCtlType.b, x: 176, y: 466, w: 72, h: 72),
        ArcadeCtlItem(type: ArcadeCtlType.a, x: 254, y: 434, w: 72, h: 72),
        ArcadeCtlItem(type: ArcadeCtlType.c_ab, x: 254, y: 516, w: 72, h: 48),
        ArcadeCtlItem(type: ArcadeCtlType.turboX, x: 176, y: 566, w: 54, h: 48),
        ArcadeCtlItem(type: ArcadeCtlType.turboY, x: 254, y: 568, w: 54, h: 48),
      ];

  /// 添加单个控件时的默认坐标（与默认布局一致）
  static ArcadeCtlItem itemFor(ArcadeCtlType t) => switch (t) {
        ArcadeCtlType.screen => ArcadeCtlItem(type: t, x: 20, y: 8, w: 320, h: 214),
        ArcadeCtlType.joystick => ArcadeCtlItem(type: t, x: 14, y: 430, w: 136, h: 136),
        ArcadeCtlType.dpad => ArcadeCtlItem(type: t, x: 14, y: 430, w: 136, h: 136),
        ArcadeCtlType.l => ArcadeCtlItem(type: t, x: 14, y: 330, w: 76, h: 42),
        ArcadeCtlType.r => ArcadeCtlItem(type: t, x: 270, y: 330, w: 76, h: 42),
        ArcadeCtlType.select => ArcadeCtlItem(type: t, x: 112, y: 352, w: 64, h: 36),
        ArcadeCtlType.start => ArcadeCtlItem(type: t, x: 184, y: 352, w: 64, h: 36),
        ArcadeCtlType.b => ArcadeCtlItem(type: t, x: 176, y: 466, w: 72, h: 72),
        ArcadeCtlType.a => ArcadeCtlItem(type: t, x: 254, y: 434, w: 72, h: 72),
        ArcadeCtlType.c_ab => ArcadeCtlItem(type: t, x: 254, y: 516, w: 72, h: 48),
        ArcadeCtlType.turboX => ArcadeCtlItem(type: t, x: 176, y: 566, w: 54, h: 48),
        ArcadeCtlType.turboY => ArcadeCtlItem(type: t, x: 254, y: 568, w: 54, h: 48),
        ArcadeCtlType.x => ArcadeCtlItem(type: t, x: 150, y: 440, w: 60, h: 60),
        ArcadeCtlType.y => ArcadeCtlItem(type: t, x: 150, y: 508, w: 60, h: 60),
        ArcadeCtlType.macro => ArcadeCtlItem(type: t, x: 140, y: 516, w: 84, h: 48),
      };

  /// 内置原创益智游戏独立存档键：控件类型与按键位置和街机一致，
  /// 仅屏幕控件高度适配 320x400 竖屏画面，不与街机 ROM 页互相覆盖。
  static const String miniKey = 'tfjl_mini_layout_v2';

  static List<ArcadeCtlItem> miniDefaults() => [
        ArcadeCtlItem(type: ArcadeCtlType.screen, x: 20, y: 8, w: 320, h: 310),
        ...defaults().skip(1), // 其余按键坐标与街机完全同一套
      ];

  static Future<List<ArcadeCtlItem>> load({String? key, List<ArcadeCtlItem> Function()? orElse}) async {
    final kk = key ?? _key;
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(kk);
      if (txt != null && txt.isNotEmpty) {
        final arr = jsonDecode(txt);
        if (arr is List) {
          final items = <ArcadeCtlItem>[];
          for (final e in arr) {
            final it = ArcadeCtlItem.fromJson(e);
            if (it != null) items.add(it);
          }
          if (items.isNotEmpty) {
            // 旧布局增量补上 X 连跳 / Y 连发，不覆盖用户自定义控件
            var added = false;
            if (!items.any((e) => e.type == ArcadeCtlType.turboX)) {
              items.add(ArcadeCtlItem(type: ArcadeCtlType.turboX, x: 176, y: 566, w: 54, h: 48));
              added = true;
            }
            if (!items.any((e) => e.type == ArcadeCtlType.turboY)) {
              items.add(ArcadeCtlItem(type: ArcadeCtlType.turboY, x: 254, y: 568, w: 54, h: 48));
              added = true;
            }
            if (added) await save(items, key: kk);
            return items;
          }
        }
      }
    } catch (_) {}
    return (orElse ?? defaults)();
  }

  static Future<void> save(List<ArcadeCtlItem> items, {String? key}) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(key ?? _key, jsonEncode(items.map((e) => e.toJson()).toList()));
    } catch (_) {}
  }
}
