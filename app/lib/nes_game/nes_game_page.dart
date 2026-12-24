import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:tfjl_assistant/nes_core/nes/bus.dart';
import 'nes_controller.dart';
import 'nes_layout.dart';

/// 🕹 NES 游戏页面：App 内可缩放浮层 + 仿 mqtt 自由画布按键布局
class NesGamePage extends StatefulWidget {
  const NesGamePage({super.key});

  @override
  State<NesGamePage> createState() => _NesGamePageState();
}

class _NesGamePageState extends State<NesGamePage> {
  final _ctrl = NesController();
  List<NesWidgetItem> _items = NesLayout.defaults();
  bool _editing = false; // false = 锁定（正常游玩），true = 编辑布局
  int _turboHz = 10;
  OverlayEntry? _mini;
  String _status = '加载中…';

  late final VoidCallback _frameCb = () {
    if (mounted) setState(() {});
  };

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final items = await NesLayout.load();
    final hz = await NesLayout.loadTurboHz();
    _ctrl.addFrameListener(_frameCb);
    if (!mounted) return;
    setState(() {
      _items = items;
      _turboHz = hz;
    });
    try {
      await _ctrl.loadAsset();
      if (mounted) setState(() => _status = _ctrl.romName);
    } catch (e) {
      if (mounted) setState(() => _status = '加载失败：$e');
    }
  }

  @override
  void dispose() {
    _mini?.remove();
    _ctrl.removeFrameListener(_frameCb);
    _ctrl.dispose();
    super.dispose();
  }

  void _persist() => NesLayout.save(_items);

  void _setEditing(bool v) {
    _ctrl.stopAllTurbo();
    setState(() => _editing = v);
  }

  Future<void> _pickRom() async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: ['nes'],
        withData: false,
      );
      final path = res?.files.first.path;
      if (path == null) return;
      final bytes = await File(path).readAsBytes();
      setState(() => _status = '加载中…');
      await _ctrl.loadFile(path, bytes);
      if (mounted) setState(() => _status = _ctrl.romName);
    } catch (e) {
      if (mounted) setState(() => _status = 'ROM 读取失败：$e');
    }
  }

  void _addWidget(NesWidgetType type) {
    final id = '${type.name}_${DateTime.now().millisecondsSinceEpoch}';
    final size = switch (type) {
      NesWidgetType.screen => const Size(320, 300),
      NesWidgetType.dpad => const Size(136, 136),
      NesWidgetType.joystick => const Size(130, 130),
      NesWidgetType.abxy => const Size(130, 130),
      NesWidgetType.startSelect => const Size(110, 48),
    };
    setState(() {
      _items.add(NesWidgetItem(
        id: id, type: type,
        x: (nesCanvasBaseW - size.width) / 2,
        y: 320, w: size.width, h: size.height,
      ));
    });
    _persist();
  }

  void _addMenu() async {
    final t = await showModalBottomSheet<NesWidgetType>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('＋ 添加控件', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        for (final type in NesWidgetType.values)
          ListTile(
            leading: Text(NesWidgetItem.label(type), style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            onTap: () => Navigator.pop(ctx, type),
          ),
      ])),
    );
    if (t != null) _addWidget(t);
  }

  void _turboMenu() async {
    final hz = await showModalBottomSheet<int>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('⚡ X/Y 连击频率', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A)))),
        for (final v in [5, 8, 10, 12, 15, 20, 25, 30])
          ListTile(title: Text('每秒 $v 次', style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            trailing: _turboHz == v ? const Icon(Icons.check, color: Color(0xFF7CFC9B)) : null,
            onTap: () => Navigator.pop(ctx, v)),
      ])),
    );
    if (hz != null) {
      setState(() => _turboHz = hz);
      NesLayout.saveTurboHz(hz);
    }
  }

  /// 最小化成 App 内右下角悬浮球（iOS/Android 通用）
  void _minimize() {
    _ctrl.stopAllTurbo();
    _mini?.remove();
    _mini = OverlayEntry(builder: (_) => Positioned(
      right: 14, bottom: 90,
      child: GestureDetector(
        onTap: () { _mini?.remove(); _mini = null; },
        child: Container(
          width: 56, height: 56,
          decoration: BoxDecoration(color: const Color(0xFF2BB3A3), shape: BoxShape.circle,
            boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.45), blurRadius: 10)]),
          child: const Center(child: Text('🕹', style: TextStyle(fontSize: 26))),
        ),
      ),
    ));
    Overlay.of(context).insert(_mini!);
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0C0C18),
      appBar: AppBar(
        backgroundColor: const Color(0xFF16162C),
        title: Text('🕹 NES 模拟器 · ${_ctrl.romName.isEmpty ? _status : _ctrl.romName}',
            style: const TextStyle(fontSize: 12.5, color: Color(0xFF7CFC9B)), maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(tooltip: '${_editing ? "锁定布局" : "编辑布局"}',
            icon: Icon(_editing ? Icons.lock_open : Icons.lock, size: 18, color: _editing ? const Color(0xFFFFD24A) : const Color(0xFF7CFC9B)),
            onPressed: () => _setEditing(!_editing)),
          if (_editing) ...[
            IconButton(tooltip: '添加控件', icon: const Icon(Icons.add_circle_outline, size: 19), onPressed: _addMenu),
            IconButton(tooltip: '恢复默认布局', icon: const Icon(Icons.restore, size: 18), onPressed: () {
              setState(() => _items = NesLayout.defaults());
              _persist();
            }),
          ],
          IconButton(tooltip: 'X/Y 连击频率', icon: const Icon(Icons.flash_on, size: 18, color: Color(0xFFFFD24A)), onPressed: _turboMenu),
          IconButton(tooltip: '选择本地 .nes', icon: const Icon(Icons.folder_open, size: 18), onPressed: _pickRom),
          IconButton(tooltip: _ctrl.paused ? '继续' : '暂停', icon: Icon(_ctrl.paused ? Icons.play_arrow : Icons.pause, size: 18),
            onPressed: () { setState(() => _ctrl.togglePause()); }),
          IconButton(tooltip: '重开', icon: const Icon(Icons.restart_alt, size: 18), onPressed: () => setState(() => _ctrl.reset())),
          IconButton(tooltip: '最小化悬浮', icon: const Icon(Icons.minimize, size: 18), onPressed: _minimize),
        ],
      ),
      body: LayoutBuilder(builder: (context, con) {
        final scale = math.min(con.maxWidth / nesCanvasBaseW, con.maxHeight / nesCanvasBaseH);
        return Center(
          child: SizedBox(
            width: nesCanvasBaseW * scale,
            height: nesCanvasBaseH * scale,
            child: Stack(children: [
              for (final item in _items)
                Positioned(
                  left: item.x * scale, top: item.y * scale,
                  width: item.w * scale, height: item.h * scale,
                  child: _itemFrame(item, scale),
                ),
            ]),
          ),
        );
      }),
    );
  }

  /// 控件外框：编辑模式下可拖动位置 + 右下角拖缩放
  Widget _itemFrame(NesWidgetItem item, double scale) {
    final child = _buildItem(item, scale);
    if (!_editing) return child;
    return Stack(children: [
      Positioned.fill(child: child),
      Positioned.fill(
        child: Listener(
          onPointerDown: (e) => _startDrag(e, item, scale, false),
          onPointerMove: (e) => _moveDrag(e, item, scale, false),
          onPointerUp: (_) => _persist(),
          child: Container(decoration: BoxDecoration(
            border: Border.all(color: const Color(0xFF7CFC9B), width: 1.2),
          ), alignment: Alignment.topLeft,
          child: Padding(padding: const EdgeInsets.all(2),
            child: Text(NesWidgetItem.label(item.type),
                style: const TextStyle(fontSize: 8, color: Color(0xFF07231F),
                    backgroundColor: Color(0xCC7CFC9B))))),
        ),
      ),
      Positioned(
        right: 0, bottom: 0,
        child: Listener(
          onPointerDown: (e) => _startDrag(e, item, scale, true),
          onPointerMove: (e) => _moveDrag(e, item, scale, true),
          onPointerUp: (_) => _persist(),
          child: Container(width: 18, height: 18, color: const Color(0xFF7CFC9B),
            child: const Icon(Icons.drag_handle, size: 12, color: Color(0xFF07231F))),
        ),
      ),
    ]);
  }

  Offset? _dragStart;
  double? _dragX, _dragY, _dragW, _dragH;
  bool _dragResize = false;
  NesWidgetItem? _dragItem;

  void _startDrag(PointerDownEvent e, NesWidgetItem item, double scale, bool resize) {
    _dragStart = e.localPosition;
    _dragItem = item;
    _dragResize = resize;
    _dragX = item.x; _dragY = item.y; _dragW = item.w; _dragH = item.h;
  }

  void _moveDrag(PointerMoveEvent e, NesWidgetItem item, double scale, bool resize) {
    if (_dragStart == null || _dragItem != item || _dragResize != resize) return;
    final dx = (e.localPosition.dx - _dragStart!.dx) / scale;
    final dy = (e.localPosition.dy - _dragStart!.dy) / scale;
    setState(() {
      if (resize) {
        item.w = (_dragW! + dx).clamp(40.0, nesCanvasBaseW - item.x);
        item.h = (_dragH! + dy).clamp(40.0, nesCanvasBaseH - item.y);
      } else {
        item.x = (_dragX! + dx).clamp(0.0, nesCanvasBaseW - item.w);
        item.y = (_dragY! + dy).clamp(0.0, nesCanvasBaseH - item.h);
      }
    });
  }

  Widget _buildItem(NesWidgetItem item, double scale) {
    switch (item.type) {
      case NesWidgetType.screen:
        return Container(
          decoration: BoxDecoration(color: Colors.black, borderRadius: BorderRadius.circular(4),
            border: Border.all(color: const Color(0x44FFFFFF))),
          child: _ctrl.frame == null
              ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
              : RawImage(image: _ctrl.frame!, fit: BoxFit.fill),
        );
      case NesWidgetType.dpad:
        return _Dpad(ctrl: _ctrl, locked: !_editing);
      case NesWidgetType.joystick:
        return _Joystick(ctrl: _ctrl, locked: !_editing);
      case NesWidgetType.abxy:
        return _Abxy(ctrl: _ctrl, turboHz: _turboHz, locked: !_editing);
      case NesWidgetType.startSelect:
        return _StartSelect(ctrl: _ctrl, locked: !_editing);
    }
  }
}

/// 十字方向键
class _Dpad extends StatefulWidget {
  const _Dpad({required this.ctrl, required this.locked});
  final NesController ctrl;
  final bool locked;
  @override
  State<_Dpad> createState() => _DpadState();
}

class _DpadState extends State<_Dpad> {
  NesButton? _cur;
  void _dir(Offset p, Size s) {
    final dx = p.dx - s.width / 2, dy = p.dy - s.height / 2;
    if (dx.abs() > dy.abs()) {
      _set(dx > 0 ? NesButton.right : NesButton.left);
    } else {
      _set(dy > 0 ? NesButton.down : NesButton.up);
    }
  }
  void _set(NesButton? b) {
    if (b == _cur) return;
    if (_cur != null) widget.ctrl.release(_cur!);
    _cur = b;
    if (b != null) widget.ctrl.press(b);
  }
  @override
  void dispose() { _set(null); super.dispose(); }
  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: widget.locked ? (e) => _dir(e.localPosition, context.size!) : null,
    onPointerMove: widget.locked ? (e) { if (e.buttons != 0) _dir(e.localPosition, context.size!); } : null,
    onPointerUp: widget.locked ? (_) => _set(null) : null,
    onPointerCancel: widget.locked ? (_) => _set(null) : null,
    child: LayoutBuilder(builder: (_, c) {
      final w = c.maxWidth, h = c.maxHeight, arm = math.min(w, h) / 3;
      return Stack(children: [
        Center(child: Container(width: arm, height: h, color: const Color(0xAA2A2A44))),
        Center(child: Container(width: w, height: arm, color: const Color(0xAA2A2A44))),
        Center(child: Container(width: arm * 0.7, height: arm * 0.7,
          decoration: const BoxDecoration(color: Color(0xFF444466), shape: BoxShape.circle))),
      ]);
    }),
  );
}

/// 摇杆（模拟四向）
class _Joystick extends StatefulWidget {
  const _Joystick({required this.ctrl, required this.locked});
  final NesController ctrl;
  final bool locked;
  @override
  State<_Joystick> createState() => _JoystickState();
}

class _JoystickState extends State<_Joystick> {
  NesButton? _cur;
  Offset _knob = Offset.zero;
  void _update(Offset p, Size s) {
    final c = Offset(s.width / 2, s.height / 2);
    final d = p - c;
    final maxR = math.min(s.width, s.height) * 0.35;
    _knob = d.distance > maxR ? c + d / d.distance * maxR : p;
    final dir = d.distance < maxR * 0.25
        ? null
        : (d.dx.abs() > d.dy.abs() ? (d.dx > 0 ? NesButton.right : NesButton.left)
            : (d.dy > 0 ? NesButton.down : NesButton.up));
    if (dir != _cur) {
      if (_cur != null) widget.ctrl.release(_cur!);
      _cur = dir;
      if (dir != null) widget.ctrl.press(dir);
    }
    setState(() {});
  }
  void _reset() {
    if (_cur != null) widget.ctrl.release(_cur!);
    _cur = null; _knob = Offset.zero; setState(() {});
  }
  @override
  void dispose() { if (_cur != null) widget.ctrl.release(_cur!); super.dispose(); }
  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: widget.locked ? (e) => _update(e.localPosition, context.size!) : null,
    onPointerMove: widget.locked ? (e) { if (e.buttons != 0) _update(e.localPosition, context.size!); } : null,
    onPointerUp: widget.locked ? (_) => _reset() : null,
    onPointerCancel: widget.locked ? (_) => _reset() : null,
    child: LayoutBuilder(builder: (_, c) {
      final center = Offset(c.maxWidth / 2, c.maxHeight / 2);
      final pos = _knob == Offset.zero ? center : _knob;
      return Stack(children: [
        Center(child: Container(width: math.min(c.maxWidth, c.maxHeight) * 0.9,
          height: math.min(c.maxWidth, c.maxHeight) * 0.9,
          decoration: BoxDecoration(color: const Color(0x55222A44), shape: BoxShape.circle,
            border: Border.all(color: const Color(0x66FFFFFF), width: 1.5)))),
        Positioned(left: pos.dx - 22, top: pos.dy - 22,
          child: Container(width: 44, height: 44,
            decoration: BoxDecoration(color: const Color(0xCC7CFC9B), shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.4), blurRadius: 6)]))),
      ]);
    }),
  );
}

/// A/B 单击 + X/Y 连击
class _Abxy extends StatelessWidget {
  const _Abxy({required this.ctrl, required this.turboHz, required this.locked});
  final NesController ctrl;
  final int turboHz;
  final bool locked;

  Widget _btn(String label, NesButton b, bool turbo, double left, double top, Color color) =>
      Positioned(
        left: left, top: top,
        child: Listener(
          onPointerDown: locked ? (_) {
            if (turbo) ctrl.startTurbo(b, hz: turboHz); else ctrl.press(b);
          } : null,
          onPointerUp: locked ? (_) {
            if (turbo) ctrl.stopTurbo(b); else ctrl.release(b);
          } : null,
          onPointerCancel: locked ? (_) {
            if (turbo) ctrl.stopTurbo(b); else ctrl.release(b);
          } : null,
          child: Container(width: 48, height: 48,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle,
              border: Border.all(color: Colors.white.withOpacity(0.5), width: 1.5)),
            child: Center(child: Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF0A0A18))))),
        ),
      );

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (_, c) {
    final sx = c.maxWidth / 130, sy = c.maxHeight / 130;
    return Stack(children: [
      _btn('Y', NesButton.b, true, 4 * sx, 10 * sy, const Color(0xFFCE93D8)),
      _btn('X', NesButton.a, true, 68 * sx, 10 * sy, const Color(0xFFCE93D8)),
      _btn('B', NesButton.b, false, 4 * sx, 72 * sy, const Color(0xFFFF8A80)),
      _btn('A', NesButton.a, false, 68 * sx, 72 * sy, const Color(0xFF7CFC9B)),
    ]);
  });
}

/// Start / Select
class _StartSelect extends StatelessWidget {
  const _StartSelect({required this.ctrl, required this.locked});
  final NesController ctrl;
  final bool locked;
  Widget _btn(String label, NesButton b) => Expanded(child: Listener(
    onPointerDown: locked ? (_) => ctrl.press(b) : null,
    onPointerUp: locked ? (_) => ctrl.release(b) : null,
    onPointerCancel: locked ? (_) => ctrl.release(b) : null,
    child: Container(margin: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(color: const Color(0xAA445577), borderRadius: BorderRadius.circular(16)),
      child: Center(child: Text(label, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: Colors.white)))),
  ));
  @override
  Widget build(BuildContext context) => Row(children: [_btn('SELECT', NesButton.select), _btn('START', NesButton.start)]);
}
