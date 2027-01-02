import 'package:flutter/material.dart';

/// 全模拟器统一的「＋ 添加控件」面板
/// NES / GBA / 街机 ROM / 内置街机游戏四端都调用这一个函数，
/// 选项顺序、文案、样式、取消按钮完全一致；每个页面只负责把统一控件名映射到自己的内部类型。
class GameControlAdd {
  static const String joystick = 'joystick';
  static const String dpad = 'dpad';
  static const String a = 'a';
  static const String b = 'b';
  static const String x = 'x';
  static const String y = 'y';
  static const String cAb = 'c_ab';
  static const String turboX = 'turboX';
  static const String turboY = 'turboY';
  static const String l = 'l';
  static const String r = 'r';
  static const String start = 'start';
  static const String select = 'select';
  static const String screen = 'screen';
  static const String macro = 'macro';

  /// 固定顺序，四端一致
  static const List<String> all = [
    joystick, dpad,
    a, b, x, y,
    cAb, turboX, turboY,
    l, r, start, select,
    screen, macro,
  ];

  static String label(String key) => switch (key) {
        joystick => '🕹 摇杆',
        dpad => '✚ 方向键',
        a => 'A 键',
        b => 'B 键',
        x => 'X 键',
        y => 'Y 键',
        cAb => 'C = AB 组合键',
        turboX => '⚡ X 连跳（按住连发 A）',
        turboY => '⚡ Y 连发（按住连发 B）',
        l => 'L 键',
        r => 'R 键',
        start => 'START',
        select => 'SELECT',
        screen => '🖥 显示屏幕',
        macro => '⚡ 自定义连招宏（可添加多个）',
        _ => key,
      };

  static IconData icon(String key) => switch (key) {
        joystick => Icons.gamepad,
        dpad => Icons.control_camera,
        screen => Icons.tv,
        macro => Icons.bolt,
        turboX => Icons.flash_on,
        turboY => Icons.flash_on,
        _ => Icons.radio_button_checked,
      };

  /// [hide] 隐藏当前系统不支持的项（如 NES 无 L/R，内置游戏无 ROM 宏）
  static Future<String?> show(BuildContext context, {Set<String> hide = const {}}) {
    return showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Padding(
              padding: EdgeInsets.fromLTRB(14, 12, 14, 6),
              child: Text('＋ 添加控件（NES / GBA / 街机 / 内置游戏统一）',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
            ),
            for (final key in all)
              if (!hide.contains(key))
                ListTile(
                  dense: true,
                  leading: Icon(icon(key), size: 18,
                      color: key == macro ? const Color(0xFFFFD24A) : const Color(0xFF4ECDC4)),
                  title: Text(label(key),
                      style: TextStyle(fontSize: 13,
                          color: key == macro ? const Color(0xFFFFD24A) : const Color(0xFFE8EAF2))),
                  onTap: () => Navigator.pop(ctx, key),
                ),
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 6, 14, 14),
              child: SizedBox(
                width: double.infinity,
                child: TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
                  child: const Text('↩ 取消', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13)),
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }

  /// 四端共用：新增控件落在画面中部可见区并自动错开，不再默认堆到最下面，
  /// 与 NES 的「添加后直接拖到想放的位置」一致。
  static ({double x, double y}) placeNew(
    int existingCount, {
    required double w,
    required double h,
    double baseW = 360,
    double baseH = 620,
    bool isScreen = false,
  }) {
    if (isScreen) return (x: (baseW - w) / 2, y: 8.0);
    final slot = existingCount % 12;
    final col = slot % 4;
    final row = slot ~/ 4;
    final x = (baseW - w) / 2 + (col - 1.5) * 62;
    final y = 330.0 + row * 72.0 + (col % 2) * 12.0;
    return (
      x: x.clamp(0.0, baseW - w),
      y: y.clamp(0.0, baseH - h),
    );
  }

  /// 四端共用：全屏 Overlay 捕获拖动/缩放，避免拖出控件范围后丢失 pointer move 导致位置错乱。
  /// [onUpdate] 回调 (dx, dy, finished)，dx/dy 为换算到 360x620 画布逻辑坐标的增量。
  static void startDrag(
    BuildContext context, {
    required Offset startGlobal,
    required double scale,
    required void Function(double dx, double dy, bool finished) onUpdate,
  }) {
    OverlayEntry? entry;
    entry = OverlayEntry(
      builder: (_) => Listener(
        behavior: HitTestBehavior.opaque,
        onPointerMove: (e) => onUpdate(
          (e.position.dx - startGlobal.dx) / scale,
          (e.position.dy - startGlobal.dy) / scale,
          false,
        ),
        onPointerUp: (_) {
          onUpdate(0, 0, true);
          entry?.remove();
        },
        onPointerCancel: (_) {
          onUpdate(0, 0, true);
          entry?.remove();
        },
        child: const SizedBox.expand(),
      ),
    );
    Overlay.of(context).insert(entry);
  }
}
