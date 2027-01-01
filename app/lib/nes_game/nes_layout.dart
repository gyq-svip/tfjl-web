import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';

/// 🕹 NES 自由画布控件类型（仿 mqtt_ios_app 自由画布）
enum NesWidgetType { screen, dpad, joystick, abxy, singleBtn, startSelect, macro }

class NesWidgetItem {
  NesWidgetItem({
    required this.id,
    required this.type,
    required this.x,
    required this.y,
    required this.w,
    required this.h,
    this.btn, // singleBtn 时用：a/b/x/y
    this.macroId, // macro 时用：关联 MacroDef.id
  });

  final String id;
  final NesWidgetType type;
  double x, y, w, h;
  final String? btn;
  final String? macroId;

  NesWidgetItem copy() => NesWidgetItem(id: id, type: type, x: x, y: y, w: w, h: h, btn: btn, macroId: macroId);

  Map<String, dynamic> toJson() => {
        'id': id, 'type': type.name, 'x': x, 'y': y, 'w': w, 'h': h,
        if (btn != null) 'btn': btn,
        if (macroId != null) 'macroId': macroId,
      };

  factory NesWidgetItem.fromJson(Map<String, dynamic> j) => NesWidgetItem(
        id: (j['id'] ?? '').toString(),
        type: NesWidgetType.values.firstWhere(
          (e) => e.name == j['type'],
          orElse: () => NesWidgetType.abxy,
        ),
        x: (j['x'] as num?)?.toDouble() ?? 0,
        y: (j['y'] as num?)?.toDouble() ?? 0,
        w: (j['w'] as num?)?.toDouble() ?? 60,
        h: (j['h'] as num?)?.toDouble() ?? 60,
        btn: j['btn']?.toString(),
        macroId: j['macroId']?.toString(),
      );

  static String label(NesWidgetType t, [String? btn]) => switch (t) {
        NesWidgetType.screen => '🖥 显示屏幕',
        NesWidgetType.dpad => '✚ 十字方向键',
        NesWidgetType.joystick => '🕹 摇杆',
        NesWidgetType.abxy => '🔘 ABXY 按键',
        NesWidgetType.startSelect => '⏻ Start/Select',
        NesWidgetType.singleBtn => switch (btn) {
            'a' => '🔘 A 键（单击）',
            'b' => '🔘 B 键（单击）',
            'x' => '⚡ X 键（按住连跳 = 连发 A）',
            'y' => '⚡ Y 键（按住连发 = 连发 B）',
            'c' => '🅲 组合键 C（A+B 一起按）',
            'z' => '🆉 组合键 Z（X+Y 一起连击）',
            _ => '🔘 单键',
          },
        NesWidgetType.macro => '⚡ 自定义连招宏',
      };
}

/// 自由画布基准宽（设计像素，所有坐标按此换算，与 mqtt 项目一致）
const double nesCanvasBaseW = 360;
const double nesCanvasBaseH = 620;
const String _layoutKey = 'tfjl_nes_layout_v1';
const String _layoutVerKey = 'tfjl_nes_layout_ver_v1';
const int _layoutVer = 3; // v3: 默认补上 X 连跳 / Y 连发键
const String _turboKey = 'tfjl_nes_turbo_hz_v1';
const String _alphaKey = 'tfjl_nes_alpha_v1';

class NesLayout {
  /// 默认布局：屏幕在上，START/SELECT 放上方，左下摇杆、右下 ABXY
  static List<NesWidgetItem> defaults() => [
        NesWidgetItem(id: 'screen', type: NesWidgetType.screen, x: 20, y: 8, w: 320, h: 300),
        NesWidgetItem(id: 'start', type: NesWidgetType.startSelect, x: 215, y: 325, w: 120, h: 48),
        NesWidgetItem(id: 'joystick', type: NesWidgetType.joystick, x: 16, y: 430, w: 136, h: 136),
        NesWidgetItem(id: 'turbo_x', type: NesWidgetType.singleBtn, btn: 'x', x: 156, y: 430, w: 52, h: 54),
        NesWidgetItem(id: 'turbo_y', type: NesWidgetType.singleBtn, btn: 'y', x: 156, y: 492, w: 52, h: 54),
        NesWidgetItem(id: 'abxy', type: NesWidgetType.abxy, x: 210, y: 430, w: 134, h: 134),
      ];

  /// 旧默认布局（十字键）判断：仅自动迁移未被用户自定义过的旧默认
  static bool _isOldDefault(List<NesWidgetItem> items) =>
      items.length == 4 &&
      items.any((e) => e.type == NesWidgetType.dpad) &&
      items.every((e) => ['screen', 'dpad', 'abxy', 'start'].contains(e.id));

  static Future<List<NesWidgetItem>> load() async {
    try {
      final p = await SharedPreferences.getInstance();
      final ver = p.getInt(_layoutVerKey) ?? 1;
      final txt = p.getString(_layoutKey);
      if (txt != null && txt.isNotEmpty) {
        final arr = jsonDecode(txt) as List;
        final items = arr.whereType<Map>().map((m) => NesWidgetItem.fromJson(m.cast<String, dynamic>())).toList();
        if (items.isNotEmpty) {
          if (ver < _layoutVer && _isOldDefault(items)) {
            final fresh = defaults();
            await save(fresh);
            return fresh;
          }
          // 旧布局增量补上 X 连跳 / Y 连发，不覆盖用户自定义控件
          var added = false;
          if (!items.any((e) => e.type == NesWidgetType.singleBtn && e.btn == 'x')) {
            items.add(NesWidgetItem(id: 'turbo_x', type: NesWidgetType.singleBtn, btn: 'x', x: 156, y: 430, w: 52, h: 54));
            added = true;
          }
          if (!items.any((e) => e.type == NesWidgetType.singleBtn && e.btn == 'y')) {
            items.add(NesWidgetItem(id: 'turbo_y', type: NesWidgetType.singleBtn, btn: 'y', x: 156, y: 492, w: 52, h: 54));
            added = true;
          }
          if (added) await save(items);
          return items;
        }
      }
    } catch (_) {}
    return defaults();
  }

  static Future<void> save(List<NesWidgetItem> items) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_layoutKey, jsonEncode(items.map((e) => e.toJson()).toList()));
      await p.setInt(_layoutVerKey, _layoutVer);
    } catch (_) {}
  }

  static Future<int> loadTurboHz() async {
    try {
      return (await SharedPreferences.getInstance()).getInt(_turboKey) ?? 10;
    } catch (_) {
      return 10;
    }
  }

  static Future<void> saveTurboHz(int hz) async {
    try {
      await (await SharedPreferences.getInstance()).setInt(_turboKey, hz);
    } catch (_) {}
  }

  /// 游戏层透明度（0.15~1.0），透出底层动画背景
  static Future<double> loadAlpha() async {
    try {
      final v = (await SharedPreferences.getInstance()).getDouble(_alphaKey);
      if (v != null) return v.clamp(0.15, 1.0);
    } catch (_) {}
    return 1.0;
  }

  static Future<void> saveAlpha(double a) async {
    try {
      await (await SharedPreferences.getInstance()).setDouble(_alphaKey, a.clamp(0.15, 1.0));
    } catch (_) {}
  }
}
