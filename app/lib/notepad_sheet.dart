import 'dart:math' as math;

import 'package:flutter/foundation.dart' show ValueListenable;
import 'package:flutter/material.dart';

/// 记事本内容（对齐网页：项目 notepad 纯文本 + notepadMarks 逐字彩色标记，随项目走、自动保存）
///
/// 网页那边并不是富文本存储：正文在隐藏 textarea(#notepad).value，颜色另存为
/// notepadMarks = [{text,color,glow,start}]，渲染时用 <span style="color:..."> 切片。
/// 所以手机端用 RichText/TextSpan 就能还原，不需要 contenteditable 或富文本编辑器。
class NotepadSheet extends StatefulWidget {
  final Map<String, dynamic> proj;
  final VoidCallback onChanged;   // 保存回调（persistProject）
  final bool readOnly;            // 共享项目：只读（防止误改云端阵容的笔记）
  const NotepadSheet({super.key, required this.proj, required this.onChanged, this.readOnly = false});

  @override
  State<NotepadSheet> createState() => _NotepadSheetState();
}

/// 网页 color-picker.js 的 NBPC.Marks.anchor 的 Dart 版：
/// 文本编辑后按标记文本重新定位 start（原文被删则丢弃），坐标与网页同语义。
List<Map<String, dynamic>> anchorMarks(String text, List marks) {
  final sorted = marks.whereType<Map>().toList()
    ..sort((a, b) => ((a['start'] as num?)?.toInt() ?? 0).compareTo((b['start'] as num?)?.toInt() ?? 0));
  final out = <Map<String, dynamic>>[];
  var cursor = 0;
  for (final m in sorted) {
    final t = m['text']?.toString() ?? '';
    if (t.isEmpty) continue;
    var idx = text.indexOf(t, cursor);
    if (idx < 0) idx = text.indexOf(t);
    if (idx < 0) continue;
    out.add({
      'start': idx,
      'text': t,
      'color': m['color']?.toString() ?? '#e0e0e0',
      'glow': m['glow'] == true,
    });
    cursor = idx + t.length;
  }
  return out;
}

/// Color → #RRGGBB（网页 notepadMarks 的 color 字段格式）
String _hexOf(Color c) =>
    '#${((c.red << 16) | (c.green << 8) | c.blue).toRadixString(16).padLeft(6, '0').toUpperCase()}';

Color _parseMarkColor(String? s) {
  if (s == null) return const Color(0xFFE0E0E0);
  var v = s.trim();
  if (v.startsWith('#')) v = v.substring(1);
  if (v.length == 6) {
    final n = int.tryParse(v, radix: 16);
    if (n != null) return Color(0xFF000000 | n);
  }
  return const Color(0xFFE0E0E0);
}

class _NotepadSheetState extends State<NotepadSheet> {
  late TextEditingController _ctrl;
  /// 上一次锚定时所依据的文本（= 颜色段的坐标基准），用于判断「文字是否真的改过」
  String _anchorBase = '';
  double fontSize = 15;
  bool _editing = false;
  /// 显示模式下长按/拖动选中的文字区间（网页同款：选中文字 → 点 🎨 给这一段上色）
  TextSelection? _sel;
  /// 编辑模式下 TextField 里最近一次非空选区（切到 🎨 前先记住，避免点按钮时选区被清掉）
  TextSelection? _editSel;
  /// 悬浮取色器（Overlay，不随对话框关闭；可拖可缩放）
  OverlayEntry? _pickerEntry;
  /// 打开取色器时定格的选区（浮窗操作期间不丢选区）
  TextRange? _applyRange;
  /// 悬浮取色器标题（实时反映当前选区，重选文字后不用重开）
  final ValueNotifier<String> _pickerLabel = ValueNotifier<String>('给选中的文字上色');

  List get _marks => (widget.proj['notepadMarks'] as List?) ?? const [];

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.proj['notepad']?.toString() ?? '');
    _anchorBase = _ctrl.text;
    // 编辑模式：记住非空选区，点右上角 🎨 时按它给选中的字上色
    _ctrl.addListener(() {
      final s = _ctrl.selection;
      if (s.isValid && !s.isCollapsed && s.end <= _ctrl.text.length) _editSel = s;
    });
  }

  @override
  void dispose() {
    try { _pickerEntry?.remove(); } catch (_) {}
    _pickerEntry = null;
    _pickerLabel.dispose();
    _save();
    _ctrl.dispose();
    super.dispose();
  }

  void _save() {
    if (widget.readOnly) return;
    final text = _ctrl.text;
    widget.proj['notepad'] = text;
    // 只有「文字真的被改过」才按文本重新锚定（anchorMarks 是靠 indexOf 找位置，
    // 笔记里重复词多，无脑重锚会把颜色挪位）。上色本身不动文字，不该重锚。
    final marks = _marks;
    if (marks.isNotEmpty && text != _anchorBase) {
      widget.proj['notepadMarks'] = anchorMarks(text, marks);
      _anchorBase = text;
    }
    widget.onChanged();
  }

  /// 打开/关闭悬浮取色器（与网页一致：点 🎨 开，再点一次或点 ✕ 才关；
  /// 点别处不会关闭 —— 方便边看笔记边调色，浮窗还能拖动/拖大拖小）。
  void _togglePicker() {
    if (widget.readOnly) return;
    if (_pickerEntry != null) { _closePicker(); return; }
    final text = _ctrl.text;
    final sel = _editing ? (_editSel ?? _sel) : _sel;
    final hasSel = sel != null && sel.start >= 0 && sel.end > sel.start && sel.end <= text.length;
    _applyRange = hasSel ? TextRange(start: sel.start, end: sel.end) : null;
    _pickerLabel.value = hasSel ? '给选中的 ${sel.end - sel.start} 个字上色' : '未选中文字 → 整篇换色';
    final entry = OverlayEntry(builder: (_) => _FloatingPicker(
      initial: hasSel ? _colorAt(sel.start) : const Color(0xFFE0E0E0),
      label: _pickerLabel,
      onApply: _applyPicked,
      onClose: _closePicker,
    ));
    _pickerEntry = entry;
    Overlay.of(context, rootOverlay: true).insert(entry);
    setState(() {});
  }

  void _closePicker() {
    _pickerEntry?.remove();
    _pickerEntry = null;
    if (mounted) setState(() {});
  }

  /// 把颜色落到「打开取色器时记住的选区」上（浮窗不会因为点别处而丢掉选区）
  void _applyPicked(Color picked) {
    if (widget.readOnly) return;
    final text = _ctrl.text;
    final r = _applyRange;
    final hasSel = r != null && r.start >= 0 && r.end > r.start && r.end <= text.length;
    final hex = _hexOf(picked);
    final cur = _linked();
    if (hasSel) {
      final s0 = r.start, e0 = r.end;
      // 与选区重叠的旧标记：不整段丢弃，按网页语义「拆段」——保留选区左侧/右侧的残段，
      // 否则给长句里的一个字上色会把整句原来的颜色弄丢（用户会以为颜色被吃了）。
      final kept = <Map<String, dynamic>>[];
      for (final m in cur) {
        final ms = (m['start'] as int?) ?? 0;
        final mt = (m['text'] as String?) ?? '';
        final me = ms + mt.length;
        if (me <= s0 || ms >= e0) { kept.add(m); continue; }
        if (ms < s0) {
          kept.add({'start': ms, 'text': text.substring(ms, s0), 'color': m['color'] ?? '#E0E0E0', 'glow': m['glow'] == true});
        }
        if (me > e0) {
          kept.add({'start': e0, 'text': text.substring(e0, me), 'color': m['color'] ?? '#E0E0E0', 'glow': m['glow'] == true});
        }
      }
      kept.add({'start': s0, 'text': text.substring(s0, e0), 'color': hex, 'glow': false});
      kept.sort((a, b) => (a['start'] as int).compareTo((b['start'] as int)));
      // 🔴 这里绝不能再用 anchorMarks 重排：它是「按文本重找位置」，笔记里重复词多（血马/马车…）
      //    会把刚上好的色段挪到别处（表现为整行变色/串色）。位置本来就是精确的，直接用。
      widget.proj['notepadMarks'] = kept;
    } else {
      widget.proj['notepadMarks'] = [
        {'start': 0, 'text': text, 'color': hex, 'glow': false},
      ];
    }
    widget.onChanged();
    setState(() {});
  }

  /// 取某个位置当前的颜色（用于色轮初始指针）
  Color _colorAt(int pos) {
    for (final m in _linked()) {
      final s = (m['start'] as int?) ?? 0;
      final t = (m['text'] as String?) ?? '';
      if (pos >= s && pos < s + t.length) return _parseMarkColor(m['color']?.toString());
    }
    return const Color(0xFFE0E0E0);
  }

  /// 位置优先的标记解析（网页渲染用的就是这个语义）：
  /// ① 如果 mark.start 处的文本仍等于 mark.text → 直接用原位置（上色后不会被「按文本重找」串位）；
  /// ② 只有文本被编辑过、位置失效时，才退回按文本搜索。
  /// 说明书里有大量重复词（血马/主马车/马车…），一律按文本重找会把颜色整段挪走。
  List<Map<String, dynamic>> _linked() {
    final text = _ctrl.text;
    final out = <Map<String, dynamic>>[];
    for (final m in _marks) {
      final t = m['text']?.toString() ?? '';
      if (t.isEmpty) continue;
      var s = (m['start'] as num?)?.toInt() ?? -1;
      final ok = s >= 0 && s + t.length <= text.length && text.substring(s, s + t.length) == t;
      if (!ok) {
        s = text.indexOf(t);
        if (s < 0) continue;
      }
      out.add({
        'start': s,
        'text': t,
        'color': m['color']?.toString() ?? '#E0E0E0',
        'glow': m['glow'] == true,
      });
    }
    out.sort((a, b) => (a['start'] as int).compareTo(b['start'] as int));
    return out;
  }

  /// 按网页渲染规则切片：未标记文字用整篇默认色，标记段用各自颜色（glow 用柔和阴影近似）。
  List<TextSpan> _spans(String text) {
    final base = TextStyle(fontSize: fontSize, height: 1.5, color: const Color(0xFFE0E0E0));
    final spans = <TextSpan>[];
    var cursor = 0;
    for (final m in _linked()) {
      final start = (m['start'] as int?) ?? 0;
      final t = (m['text'] as String?) ?? '';
      if (t.isEmpty || start < cursor || start >= text.length) continue;
      var end = start + t.length;
      if (end > text.length) end = text.length;
      if (cursor < start) spans.add(TextSpan(text: text.substring(cursor, start), style: base));
      final c = _parseMarkColor(m['color']?.toString());
      spans.add(TextSpan(
        text: text.substring(start, end),
        style: base.copyWith(
          color: c,
          shadows: m['glow'] == true ? [Shadow(color: c.withAlpha(140), blurRadius: 8)] : null,
        ),
      ));
      cursor = end;
    }
    if (cursor < text.length) spans.add(TextSpan(text: text.substring(cursor), style: base));
    if (spans.isEmpty) spans.add(TextSpan(text: text, style: base));
    return spans;
  }

  @override
  Widget build(BuildContext context) {
    final text = _ctrl.text;
    return Column(children: [
      if (widget.readOnly)
        const Padding(
          padding: EdgeInsets.only(top: 6),
          child: Text('☁ 共享项目 · 记事本只读，点「复制到本地」后可编辑',
              style: TextStyle(fontSize: 10, color: Color(0xFFFFB300))),
        ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        child: Row(children: [
          if (!widget.readOnly) ...[
            const Text('字号', style: TextStyle(fontSize: 10, color: Colors.white54)),
            const SizedBox(width: 4),
            for (final fs in [12.0, 15.0, 18.0, 22.0])
              GestureDetector(
                onTap: () => setState(() => fontSize = fs),
                child: Container(
                  margin: const EdgeInsets.only(right: 4),
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: fontSize == fs ? const Color(0xFFFFD24A) : Colors.white.withAlpha(35),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(fs == 12 ? '小' : fs == 15 ? '中' : fs == 18 ? '大' : '特大',
                      style: TextStyle(fontSize: 9, color: fontSize == fs ? const Color(0xFF1A1A2E) : Colors.white70)),
                ),
              ),
            const SizedBox(width: 6),
            GestureDetector(
              onTap: _togglePicker,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: _pickerEntry != null ? const Color(0xFFFFD24A) : Colors.white.withAlpha(35),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text('🎨 取色',
                    style: TextStyle(fontSize: 10,
                        color: _pickerEntry != null ? const Color(0xFF1A1A2E) : Colors.white70)),
              ),
            ),
            const SizedBox(width: 6),
            GestureDetector(
              onTap: () {
                if (_editing) {
                  _save();
                  setState(() => _editing = false);
                } else {
                  setState(() => _editing = true);
                }
              },
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                decoration: BoxDecoration(
                  color: _editing ? const Color(0xFFFFD24A) : Colors.white.withAlpha(35),
                  borderRadius: BorderRadius.circular(4),
                ),
                child: Text(_editing ? '✓ 完成' : '✎ 编辑',
                    style: TextStyle(fontSize: 10, color: _editing ? const Color(0xFF1A1A2E) : Colors.white70)),
              ),
            ),
          ] else ...[
            const Text('📝 随共享项目带过来的笔记', style: TextStyle(fontSize: 10, color: Colors.white38)),
            if (_marks.isNotEmpty)
              const Text(' · 彩色', style: TextStyle(fontSize: 10, color: Color(0xFF4ECDC4))),
          ],
          const Spacer(),
          if (!widget.readOnly && _editing)
            GestureDetector(
              onTap: () {
                _ctrl.clear();
                _save();
                setState(() {});
              },
              child: const Text('清空', style: TextStyle(fontSize: 10, color: Color(0xFFFF8A80))),
            ),
        ]),
      ),
      Expanded(
        child: Container(
          margin: const EdgeInsets.fromLTRB(8, 0, 8, 8),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: Colors.black.withAlpha(60),
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: const Color(0xFF7986CB).withAlpha(90)),
          ),
          child: (!widget.readOnly && _editing)
              ? TextField(
                  controller: _ctrl,
                  maxLines: null,
                  expands: true,
                  textAlignVertical: TextAlignVertical.top,
                  style: TextStyle(fontSize: fontSize, color: const Color(0xFFE0E0E0), height: 1.5),
                  decoration: const InputDecoration(
                    hintText: '在这里记录笔记…（自动保存，随项目走；点「完成」查看彩色效果）',
                    hintStyle: TextStyle(color: Colors.white30),
                    border: InputBorder.none,
                  ),
                  onChanged: (_) => _save(),
                )
              : SingleChildScrollView(
                  child: SelectableText.rich(
                    TextSpan(children: _spans(text)),
                    // 🔴 关掉系统自带的「Cut/Copy/Paste/Share/Select all」浮条：
                    //    它在手机上会正好盖住选区上方的文字，改用我们自己的悬浮取色器。
                    contextMenuBuilder: (ctx, state) => const SizedBox.shrink(),
                    onSelectionChanged: (sel, cause) {
                      // 只在「显示模式」记录选区；长按选词/拖动扩选都能拿到范围
                      setState(() => _sel = sel);
                      if (_pickerEntry != null) {
                        final t = _ctrl.text;
                        final ok = sel.start >= 0 && sel.end > sel.start && sel.end <= t.length;
                        _applyRange = ok ? TextRange(start: sel.start, end: sel.end) : null;
                        _pickerLabel.value = ok ? '给选中的 ${sel.end - sel.start} 个字上色' : '未选中文字 → 整篇换色';
                      }
                    },
                  ),
                ),
        ),
      ),
    ]);
  }
}

/// 网页 color-picker.js 的 NBPC.Wheel 的 Dart 版（悬浮窗形态）：
/// 圆形 HSV 色盘 + 亮度条 + 常用色 + 实时预览，整窗**可拖动、可拖大拖小**，
/// 只有点 ✕ 或再点记事本上的 🎨 才关闭（点别处不会关，方便边看笔记边调色）。
class _FloatingPicker extends StatefulWidget {
  final Color initial;
  final ValueListenable<String> label;
  final void Function(Color) onApply;
  final VoidCallback onClose;
  const _FloatingPicker({required this.initial, required this.label,
      required this.onApply, required this.onClose});

  @override
  State<_FloatingPicker> createState() => _FloatingPickerState();
}

class _FloatingPickerState extends State<_FloatingPicker> {
  late HSVColor _hsv;
  Offset? _pos;
  Size _size = const Size(256, 386);
  String _flash = '';
  static const _minW = 212.0, _maxW = 430.0, _minH = 310.0, _maxH = 640.0;
  static const _presets = <String>[
    '#E0E0E0', '#FF5252', '#FF9800', '#FFD24A', '#8BC34A', '#4ECDC4',
    '#4FC3F7', '#7986CB', '#BA68C8', '#F06292', '#E05EC0', '#008EE0',
  ];

  @override
  void initState() {
    super.initState();
    _hsv = HSVColor.fromColor(widget.initial);
  }

  Color get _color => _hsv.toColor();
  String get _hex => _hexOf(_color);

  void _setFromOffset(Offset local, Size size) {
    if (size.width <= 2 || size.height <= 2) return;
    final c = Offset(size.width / 2, size.height / 2);
    final r = math.min(size.width, size.height) / 2;
    final d = local - c;
    final s = (d.distance / r).clamp(0.0, 1.0);
    var ang = math.atan2(d.dy, d.dx) * 180 / math.pi;
    if (ang < 0) ang += 360;
    setState(() => _hsv = _hsv.withHue(ang).withSaturation(s));
  }

  void _apply() {
    widget.onApply(_color);
    setState(() => _flash = '✓ 已上色');
    Future.delayed(const Duration(milliseconds: 1200), () {
      if (mounted) setState(() => _flash = '');
    });
  }

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context).size;
    _pos ??= Offset((media.width - _size.width) / 2,
        (media.height - _size.height) / 2 - 60);
    final pos = Offset(
      _pos!.dx.clamp(0.0, math.max(0.0, media.width - _size.width)),
      _pos!.dy.clamp(0.0, math.max(0.0, media.height - _size.height)),
    );
    final wheelSide = math.min(_size.width - 30, _size.height - 208).clamp(96.0, 300.0);

    return Stack(children: [
      Positioned(
        left: pos.dx,
        top: pos.dy,
        child: Material(
          color: Colors.transparent,
          child: Container(
            width: _size.width,
            height: _size.height,
            decoration: BoxDecoration(
              color: const Color(0xFF1A1A2E).withAlpha(248),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF4ECDC4).withAlpha(120)),
              boxShadow: [BoxShadow(color: Colors.black.withAlpha(140), blurRadius: 18)],
            ),
            child: Column(children: [
              // 标题栏：拖动这里移动整个窗口
              // 🔴 用 Listener（原始指针事件）而不是 GestureDetector：浮窗下面还有滚动视图，
              //    pan 手势会和它抢手势竞技场，导致拖不动；Listener 不参战，必定收到移动。
              Listener(
                behavior: HitTestBehavior.opaque,
                onPointerMove: (e) => setState(() {
                  final base = Offset(_pos!.dx, _pos!.dy);
                  _pos = base + e.delta;
                }),
                child: Container(
                  height: 34,
                  padding: const EdgeInsets.only(left: 10, right: 4),
                  decoration: BoxDecoration(
                    color: Colors.white.withAlpha(12),
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
                  ),
                  child: Row(children: [
                    const Text('🎨', style: TextStyle(fontSize: 12)),
                    const SizedBox(width: 6),
                    Expanded(
                      child: ValueListenableBuilder<String>(
                        valueListenable: widget.label,
                        builder: (_, v, __) => Text(v,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 10.5, color: Colors.white70)),
                      ),
                    ),
                    if (_flash.isNotEmpty)
                      Text(_flash, style: const TextStyle(fontSize: 9.5, color: Color(0xFF4ECDC4))),
                    GestureDetector(
                      onTap: widget.onClose,
                      child: const Padding(
                        padding: EdgeInsets.all(6),
                        child: Icon(Icons.close, size: 15, color: Colors.white54),
                      ),
                    ),
                  ]),
                ),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
                  child: Column(children: [
                    SizedBox(
                      width: wheelSide,
                      height: wheelSide,
                      child: LayoutBuilder(builder: (ctx, cons) {
                        final size = Size(cons.maxWidth, cons.maxHeight);
                        return GestureDetector(
                          onPanDown: (d) => _setFromOffset(d.localPosition, size),
                          onPanUpdate: (d) => _setFromOffset(d.localPosition, size),
                          child: CustomPaint(painter: _WheelPainter(hsv: _hsv)),
                        );
                      }),
                    ),
                    const SizedBox(height: 4),
                    Row(children: [
                      const Text('亮度', style: TextStyle(fontSize: 9.5, color: Colors.white54)),
                      Expanded(
                        child: SliderTheme(
                          data: SliderTheme.of(context).copyWith(trackHeight: 6),
                          child: Slider(
                            value: _hsv.value.clamp(0.0, 1.0),
                            onChanged: (v) => setState(() => _hsv = _hsv.withValue(v)),
                          ),
                        ),
                      ),
                      Container(
                        width: 26, height: 16,
                        decoration: BoxDecoration(color: _color, borderRadius: BorderRadius.circular(3),
                            border: Border.all(color: Colors.white24)),
                      ),
                    ]),
                    Expanded(
                      child: SingleChildScrollView(
                        child: Wrap(spacing: 6, runSpacing: 6, children: [
                          for (final h in _presets)
                            GestureDetector(
                              onTap: () => setState(() => _hsv = HSVColor.fromColor(_parseMarkColor(h))),
                              child: Container(
                                width: 19, height: 19,
                                decoration: BoxDecoration(
                                  color: _parseMarkColor(h),
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: _hex.toUpperCase() == h ? Colors.white : Colors.white24,
                                    width: _hex.toUpperCase() == h ? 2 : 1,
                                  ),
                                ),
                              ),
                            ),
                        ]),
                      ),
                    ),
                    Row(children: [
                      Text(_hex, style: const TextStyle(fontSize: 9.5, color: Colors.white38)),
                      const Spacer(),
                      TextButton(
                        onPressed: _apply,
                        style: TextButton.styleFrom(
                          minimumSize: const Size(0, 28),
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          backgroundColor: const Color(0xFFFFD24A),
                        ),
                        child: const Text('应用', style: TextStyle(fontSize: 11,
                            color: Color(0xFF1A1A2E), fontWeight: FontWeight.bold)),
                      ),
                      const SizedBox(width: 18),   // 给右下角缩放把手留位，避免抢「应用」的点击
                    ]),
                  ]),
                ),
              ),
            ]),
          ),
        ),
      ),
      // 右下角拖拽把手：拖大拖小
      Positioned(
        left: pos.dx + _size.width - 30,
        top: pos.dy + _size.height - 30,
        child: Listener(
          behavior: HitTestBehavior.opaque,   // 透明区域也要能接住拖拽
          onPointerMove: (e) => setState(() {
            _size = Size(
              (_size.width + e.delta.dx).clamp(_minW, _maxW),
              (_size.height + e.delta.dy).clamp(_minH, _maxH),
            );
          }),
          child: Container(
            width: 30, height: 30,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: Colors.white.withAlpha(18),
              borderRadius: const BorderRadius.only(topLeft: Radius.circular(8), bottomRight: Radius.circular(12)),
            ),
            child: const Icon(Icons.open_in_full, size: 14, color: Colors.white54),
          ),
        ),
      ),
    ]);
  }
}

/// HSV 圆盘：色相用 SweepGradient，饱和度叠径向白→透明，亮度用黑色半透明覆盖。
class _WheelPainter extends CustomPainter {
  final HSVColor hsv;
  _WheelPainter({required this.hsv});

  @override
  void paint(Canvas canvas, Size size) {
    final c = Offset(size.width / 2, size.height / 2);
    final r = math.min(size.width, size.height) / 2;
    final rect = Rect.fromCircle(center: c, radius: r);

    // 色相环
    canvas.drawCircle(c, r, Paint()..shader = const SweepGradient(
      colors: [
        Color(0xFFFF0000), Color(0xFFFFFF00), Color(0xFF00FF00),
        Color(0xFF00FFFF), Color(0xFF0000FF), Color(0xFFFF00FF), Color(0xFFFF0000),
      ],
    ).createShader(rect));

    // 饱和度：中心白 → 边缘透明
    canvas.drawCircle(c, r, Paint()..shader = RadialGradient(
      colors: [Colors.white, Colors.white.withAlpha(0)],
      stops: const [0.0, 1.0],
    ).createShader(rect));

    // 亮度：越暗盖得越黑
    final dark = 1.0 - hsv.value.clamp(0.0, 1.0);
    if (dark > 0.001) {
      canvas.drawCircle(c, r, Paint()..color = Colors.black.withAlpha((dark * 255).round()));
    }

    // 指针
    final ang = hsv.hue * math.pi / 180;
    final pos = c + Offset(math.cos(ang), math.sin(ang)) * (hsv.saturation.clamp(0.0, 1.0) * r);
    canvas.drawCircle(pos, 7, Paint()..color = Colors.black.withAlpha(90)..style = PaintingStyle.stroke..strokeWidth = 3);
    canvas.drawCircle(pos, 7, Paint()..color = Colors.white..style = PaintingStyle.stroke..strokeWidth = 1.8);
  }

  @override
  bool shouldRepaint(covariant _WheelPainter old) => old.hsv != hsv;
}
