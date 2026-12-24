import 'dart:convert';
import 'package:shared_preferences/shared_preferences.dart';

/// 🕹 NES 自由画布控件类型（仿 mqtt_ios_app 自由画布）
enum NesWidgetType { screen, dpad, joystick, abxy, startSelect }

class NesWidgetItem {
  NesWidgetItem({
    required this.id,
    required this.type,
    required this.x,
    required this.y,
    required this.w,
    required this.h,
  });

  final String id;
  final NesWidgetType type;
  double x, y, w, h;

  NesWidgetItem copy() => NesWidgetItem(id: id, type: type, x: x, y: y, w: w, h: h);

  Map<String, dynamic> toJson() => {
        'id': id, 'type': type.name, 'x': x, 'y': y, 'w': w, 'h': h,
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
      );

  static String label(NesWidgetType t) => const {
        NesWidgetType.screen: '🖥 显示屏幕',
        NesWidgetType.dpad: '✚ 十字方向键',
        NesWidgetType.joystick: '🕹 摇杆',
        NesWidgetType.abxy: '🔘 ABXY 按键',
        NesWidgetType.startSelect: '⏻ Start/Select',
      }[t]!;
}

/// 自由画布基准宽（设计像素，所有坐标按此换算，与 mqtt 项目一致）
const double nesCanvasBaseW = 360;
const double nesCanvasBaseH = 620;
const String _layoutKey = 'tfjl_nes_layout_v1';
const String _turboKey = 'tfjl_nes_turbo_hz_v1';

class NesLayout {
  static List<NesWidgetItem> defaults() => [
        NesWidgetItem(id: 'screen', type: NesWidgetType.screen, x: 20, y: 8, w: 320, h: 300),
        NesWidgetItem(id: 'dpad', type: NesWidgetType.dpad, x: 14, y: 372, w: 136, h: 136),
        NesWidgetItem(id: 'abxy', type: NesWidgetType.abxy, x: 216, y: 372, w: 130, h: 130),
        NesWidgetItem(id: 'start', type: NesWidgetType.startSelect, x: 125, y: 530, w: 110, h: 48),
      ];

  static Future<List<NesWidgetItem>> load() async {
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_layoutKey);
      if (txt != null && txt.isNotEmpty) {
        final arr = jsonDecode(txt) as List;
        final items = arr.whereType<Map>().map((m) => NesWidgetItem.fromJson(m.cast<String, dynamic>())).toList();
        if (items.isNotEmpty) return items;
      }
    } catch (_) {}
    return defaults();
  }

  static Future<void> save(List<NesWidgetItem> items) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_layoutKey, jsonEncode(items.map((e) => e.toJson()).toList()));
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
}
