import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../telemetry.dart';
import 'mini_game_engines.dart';
import 'mini_layout.dart';

/// 👾 街机模拟器内置原创益智游戏：打砖块 / 俄罗斯方块 / 贪吃蛇 / 2048
/// 纯 Dart 原创绘制，不含任何 ROM / BIOS / 第三方素材；
/// 支持自定义控件布局、3 存档卡槽（带日期）、电脑键盘与 emu_play 埋点。
class MiniGamePage extends StatefulWidget {
  const MiniGamePage({super.key, this.initialKind = 'breakout'});

  final String initialKind; // breakout | tetris | snake | 2048

  @override
  State<MiniGamePage> createState() => _MiniGamePageState();
}

class _MiniGamePageState extends State<MiniGamePage> {
  static const String _bestPrefix = 'tfjl_mini_best_v1_';
  static const String _savePrefix = 'tfjl_mini_save_v1_';
  static const String _tuneKey = 'tfjl_mini_tune_v1';
  static const List<String> _kinds = ['breakout', 'tetris', 'snake', '2048'];

  late MiniEngine _engine;
  List<MiniCtlItem> _items = MiniLayout.defaults();
  bool _editing = false;
  final ValueNotifier<int> _frameNotifier = ValueNotifier<int>(0);
  Timer? _timer;
  Timer? _turboTimer;
  OverlayEntry? _dragLayer;
  DateTime _lastTick = DateTime.now();
  double _ballFactor = 0.85;
  double _dasDelay = 0.18;

  @override
  void initState() {
    super.initState();
    _engine = createMiniEngine(_kinds.contains(widget.initialKind) ? widget.initialKind : 'breakout');
    _loadPrefs();
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': 'builtin:${_engine.kind}'});
    _lastTick = DateTime.now();
    _timer = Timer.periodic(const Duration(milliseconds: 16), (_) => _tick());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _turboTimer?.cancel();
    _dragLayer?.remove();
    _frameNotifier.dispose();
    super.dispose();
  }

  Future<void> _loadPrefs() async {
    try {
      final p = await SharedPreferences.getInstance();
      final items = await MiniLayout.load();
      _ballFactor = (p.getDouble(_tuneKey + '_ball') ?? 0.85).clamp(0.55, 1.4);
      _dasDelay = (p.getDouble(_tuneKey + '_das') ?? 0.18).clamp(0.08, 0.4);
      if (_engine is BreakoutEngine) (_engine as BreakoutEngine).ballFactor = _ballFactor;
      if (_engine is TetrisEngine) (_engine as TetrisEngine).dasDelay = _dasDelay;
      _engine.best = p.getInt('$_bestPrefix${_engine.kind}') ?? 0;
      if (mounted) setState(() => _items = items);
    } catch (_) {}
  }

  Future<void> _loadBestFor(String kind) async {
    try {
      final p = await SharedPreferences.getInstance();
      final v = p.getInt('$_bestPrefix$kind') ?? 0;
      if (mounted && _engine.kind == kind) {
        _engine.best = v;
        _frameNotifier.value++;
      }
    } catch (_) {}
  }

  Future<void> _persistLayout() async => MiniLayout.save(_items);

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(text), duration: const Duration(seconds: 2)),
    );
  }

  void _switchKind(String kind) {
    if (!_kinds.contains(kind) || kind == _engine.kind) return;
    _turboTimer?.cancel();
    _engine = createMiniEngine(kind);
    if (_engine is BreakoutEngine) (_engine as BreakoutEngine).ballFactor = _ballFactor;
    if (_engine is TetrisEngine) (_engine as TetrisEngine).dasDelay = _dasDelay;
    setState(() {});
    _frameNotifier.value++;
    _loadBestFor(kind);
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': 'builtin:$kind'});
  }

  void _press(String key) {
    _engine.press(key);
    _frameNotifier.value++;
  }

  void _release(String key) {
    _engine.release(key);
    _frameNotifier.value++;
  }

  void _tick() {
    final now = DateTime.now();
    double dt = now.difference(_lastTick).inMicroseconds / 1e6;
    _lastTick = now;
    if (dt > 0.05) dt = 0.05;
    _engine.step(dt);
    if (_engine.score > _engine.best) {
      _engine.best = _engine.score;
      _saveBest();
    }
    _frameNotifier.value++;
  }

  Future<void> _saveBest() async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setInt('$_bestPrefix${_engine.kind}', _engine.best);
    } catch (_) {}
  }

  // ---- 3 存档卡槽（带日期，显示最新） ----
  String _slotKey(int slot) => '${_savePrefix}${_engine.kind}_$slot';

  Future<List<Map<String, dynamic>?>> _readSlots() async {
    final sp = await SharedPreferences.getInstance();
    return Future.wait(List.generate(3, (i) async {
      final raw = sp.getString(_slotKey(i + 1));
      if (raw == null) return null;
      try { return jsonDecode(raw) as Map<String, dynamic>; } catch (_) { return null; }
    }));
  }

  Future<void> _saveSlot(int slot) async {
    try {
      final sp = await SharedPreferences.getInstance();
      await sp.setString(_slotKey(slot), jsonEncode({
            'kind': _engine.kind,
            ..._engine.snapshot(),
            'best': _engine.best,
            'ts': DateTime.now().millisecondsSinceEpoch,
          }));
      _toast('💾 已保存到卡槽 $slot');
    } catch (e) {
      _toast('保存失败：$e');
    }
  }

  void _restoreFrom(Map<String, dynamic> d) {
    final kind = (d['kind'] ?? _engine.kind).toString();
    if (kind != _engine.kind) _switchKind(kind);
    _engine.best = (d['best'] as num?)?.toInt() ?? _engine.best;
    _engine.restore(d);
    _frameNotifier.value++;
  }

  void _showSaveMenu() async {
    final slots = await _readSlots();
    if (!mounted) return;
    int latest = -1, maxTs = -1;
    for (int i = 0; i < 3; i++) {
      final ts = (slots[i]?['ts'] as num?)?.toInt() ?? -1;
      if (ts > maxTs) { maxTs = ts; latest = i; }
    }
    if (!mounted) return;
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1E2235),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Padding(
            padding: EdgeInsets.all(14),
            child: Text('💾 存档卡槽（3 个）',
                style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.bold)),
          ),
          ...List.generate(3, (i) {
            final d = slots[i];
            String sub = '空卡槽';
            if (d != null) {
              final dt = DateTime.fromMillisecondsSinceEpoch((d['ts'] as num).toInt());
              final mm = dt.month.toString().padLeft(2, '0');
              final dd = dt.day.toString().padLeft(2, '0');
              final hh = dt.hour.toString().padLeft(2, '0');
              final mi = dt.minute.toString().padLeft(2, '0');
              sub = '$mm-$dd $hh:$mi · 分数 ${d['score'] ?? 0}${i == latest ? ' · 最新' : ''}';
            }
            return ListTile(
              title: Text('卡槽 ${i + 1}', style: const TextStyle(color: Colors.white)),
              subtitle: Text(sub, style: const TextStyle(color: Colors.white70, fontSize: 12)),
              trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                TextButton(onPressed: () { Navigator.pop(ctx); _saveSlot(i + 1); },
                    child: const Text('保存', style: TextStyle(color: Color(0xFF4ECDC4)))),
                if (d != null)
                  TextButton(onPressed: () { Navigator.pop(ctx); _restoreFrom(d); },
                      child: const Text('读取', style: TextStyle(color: Color(0xFFFFD24A)))),
              ]),
            );
          }),
          const SizedBox(height: 8),
        ]),
      ),
    );
  }

  // ---- 顶栏标题：切换模拟器 ----
  Future<String?> _pickEmulator() async => showModalBottomSheet<String>(
        context: context,
        backgroundColor: const Color(0xFF1A1A34),
        useSafeArea: true,
        isScrollControlled: true,
        builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Padding(padding: EdgeInsets.fromLTRB(14, 12, 14, 4),
            child: Text('🎮 切换模拟器', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
          ListTile(leading: const Icon(Icons.sports_esports, color: Color(0xFF7CFC9B)),
            title: const Text('🕹 NES 模拟器', style: TextStyle(fontSize: 13)),
            onTap: () => Navigator.pop(ctx, 'nes')),
          ListTile(leading: const Icon(Icons.sports_esports, color: Color(0xFF64B5F6)),
            title: const Text('🎮 GBA 模拟器', style: TextStyle(fontSize: 13)),
            onTap: () => Navigator.pop(ctx, 'gba')),
          ListTile(leading: const Icon(Icons.sports_esports, color: Color(0xFFFFB74D)),
            title: const Text('👾 街机模拟器（PGM / 本地 ROM）', style: TextStyle(fontSize: 13)),
            onTap: () => Navigator.pop(ctx, 'arcade')),
          Padding(padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
            child: SizedBox(width: double.infinity, child: TextButton(
              onPressed: () => Navigator.pop(ctx),
              style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
              child: const Text('↩ 返回当前游戏', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13)),
            ))),
        ])),
      );

  Future<void> _pickGame() async {
    final kind = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.fromLTRB(14, 12, 14, 4),
          child: Text('🧩 选择内置街机游戏', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFFFFB74D)))),
        for (final k in _kinds)
          ListTile(
            dense: true,
            leading: Icon(Icons.casino, size: 18,
              color: k == _engine.kind ? const Color(0xFF7CFC9B) : const Color(0xFFFF8A80)),
            title: Text('${createMiniEngine(k).title}${k == _engine.kind ? '（当前）' : ''}',
                style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            subtitle: Text(createMiniEngine(k).hint,
                style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
            onTap: () => Navigator.pop(ctx, k),
          ),
        Padding(padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
          child: SizedBox(width: double.infinity, child: TextButton(
            onPressed: () => Navigator.pop(ctx),
            style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
            child: const Text('↩ 返回游戏', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13)),
          ))),
      ])),
    );
    if (kind != null && mounted) _switchKind(kind);
  }

  // ---- 更多设置：编辑布局 / 手感 / 恢复默认 ----
  Future<void> _moreMenu() async {
    final act = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
          child: Row(children: [
            const Text('⚙ 更多设置', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
            const Spacer(),
            TextButton(onPressed: () => Navigator.pop(ctx),
              child: const Text('关闭', style: TextStyle(fontSize: 12, color: Color(0xFF9AA4B8)))),
          ])),
        ListTile(dense: true, leading: const Icon(Icons.edit, color: Color(0xFF4ECDC4)),
          title: Text(_editing ? '✅ 完成编辑（保存布局）' : '✏️ 自定义控件布局',
            style: const TextStyle(fontSize: 13)),
          subtitle: const Text('可自由添加/拖动/缩放/删除按键与屏幕',
            style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
          onTap: () => Navigator.pop(ctx, 'edit')),
        ListTile(dense: true, leading: const Icon(Icons.restore, color: Color(0xFFFFD24A)),
          title: const Text('↩ 恢复默认布局', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'reset')),
        ListTile(dense: true, leading: const Icon(Icons.tune, color: Color(0xFFFF8A80)),
          title: const Text('🎚 手感设置（球速 / 左右连移延迟）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'tune')),
        ListTile(dense: true, leading: const Icon(Icons.swap_horiz, color: Color(0xFFCE93D8)),
          title: const Text('🎮 切换模拟器（NES / GBA / 街机）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'emu')),
      ]))),
    );
    if (act == null || !mounted) return;
    if (act == 'edit') {
      setState(() => _editing = !_editing);
      if (!_editing) await _persistLayout();
    } else if (act == 'reset') {
      setState(() => _items = MiniLayout.defaults());
      await _persistLayout();
      _toast('已恢复默认布局');
    } else if (act == 'emu') {
      final target = await _pickEmulator();
      if (target != null && mounted) Navigator.pop(context, target);
    } else if (act == 'tune') {
      _tuneMenu();
    }
  }

  Future<void> _tuneMenu() async {
    var bs = _ballFactor, ds = _dasDelay;
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(builder: (ctx, setSheet) => SafeArea(
        child: SingleChildScrollView(child: Padding(padding: const EdgeInsets.all(16), child: Column(
          mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('🎚 手感设置', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
          const SizedBox(height: 14),
          const Text('打砖块球速（越小越慢、越好接）', style: TextStyle(fontSize: 12, color: Color(0xFFCFD6E6))),
          Slider(value: bs, min: 0.55, max: 1.4, divisions: 17,
            activeColor: const Color(0xFF4ECDC4),
            onChanged: (v) {
              bs = v;
              if (_engine is BreakoutEngine) (_engine as BreakoutEngine).ballFactor = v;
              setSheet(() {});
              _frameNotifier.value++;
            }),
          Text('当前 ${bs.toStringAsFixed(2)}×', style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8))),
          const SizedBox(height: 12),
          const Text('俄罗斯方块按住左右后开始连移的等待时间', style: TextStyle(fontSize: 12, color: Color(0xFFCFD6E6))),
          Slider(value: ds, min: 0.08, max: 0.4, divisions: 16,
            activeColor: const Color(0xFFFFD24A),
            onChanged: (v) {
              ds = v;
              if (_engine is TetrisEngine) (_engine as TetrisEngine).dasDelay = v;
              setSheet(() {});
            }),
          Text('当前 ${ds.toStringAsFixed(2)} 秒（按一下只走一格）',
              style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8))),
          const SizedBox(height: 14),
          SizedBox(width: double.infinity, child: TextButton(
            onPressed: () => Navigator.pop(ctx),
            style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
            child: const Text('完成', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13)),
          )),
        ]))),
      )),
    );
    _ballFactor = bs;
    _dasDelay = ds;
    try {
      final p = await SharedPreferences.getInstance();
      await p.setDouble(_tuneKey + '_ball', bs);
      await p.setDouble(_tuneKey + '_das', ds);
    } catch (_) {}
  }

  // ---- 编辑模式：添加控件 ----
  Future<void> _addCtlMenu() async {
    final t = await showModalBottomSheet<MiniCtlType>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('➕ 添加控件', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        for (final v in MiniCtlType.values)
          ListTile(dense: true, title: Text(v.label, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            onTap: () => Navigator.pop(ctx, v)),
      ]))),
    );
    if (t == null || !mounted) return;
    final it = MiniLayout.itemFor(t);
    final cnt = _items.where((e) => e.type == t).length;
    if (cnt > 0) { it.x += 28.0 * cnt; it.y += 24.0 * cnt; }
    setState(() => _items.add(it));
    await _persistLayout();
  }

  void _startDrag(Offset pointerStart, MiniCtlItem item, double scale, bool resize) {
    final startSize = Size(item.w, item.h);
    final start = Offset(item.x, item.y);
    late final Listener listener;
    listener = Listener(
      behavior: HitTestBehavior.opaque,
      onPointerMove: (e) {
        final dx = (e.localPosition.dx - pointerStart.dx) / scale;
        final dy = (e.localPosition.dy - pointerStart.dy) / scale;
        setState(() {
          if (resize) {
            item.w = (startSize.width + dx).clamp(34, 340);
            item.h = (startSize.height + dy).clamp(28, 480);
          } else {
            item.x = (start.dx + dx).clamp(0, MiniLayout.baseW - item.w);
            item.y = (start.dy + dy).clamp(0, MiniLayout.baseH - item.h);
          }
        });
      },
      onPointerUp: (_) { _persistLayout(); _dragLayer?.remove(); _dragLayer = null; },
      onPointerCancel: (_) { _persistLayout(); _dragLayer?.remove(); _dragLayer = null; },
      child: const SizedBox.expand(),
    );
    _dragLayer?.remove();
    _dragLayer = OverlayEntry(builder: (_) => listener);
    Overlay.of(context).insert(_dragLayer!);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF101020),
      body: Focus(
        autofocus: true,
        onKeyEvent: (node, e) {
          final k = _keyName(e.logicalKey);
          if (k == null) return KeyEventResult.ignored;
          if (e is KeyDownEvent) _press(k);
          if (e is KeyUpEvent) _release(k);
          return KeyEventResult.handled;
        },
        child: SafeArea(
          top: true, bottom: true,
          child: Column(children: [
            // 顶栏：点标题切换模拟器
            Container(
              height: 52,
              color: Colors.black.withOpacity(0.55),
              child: Row(children: [
                IconButton(icon: const Icon(Icons.arrow_back, color: Colors.white),
                    onPressed: () => Navigator.pop(context)),
                Expanded(
                  child: InkWell(
                    onTap: () async {
                      final target = await _pickEmulator();
                      if (target != null && mounted) Navigator.pop(context, target);
                    },
                    child: Text('🕹 街机 · ${_engine.title}（内置）▾',
                        style: const TextStyle(color: Colors.white, fontSize: 14.5, fontWeight: FontWeight.bold),
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                ),
                IconButton(tooltip: '切换内置游戏', icon: const Icon(Icons.swap_horiz, color: Color(0xFF7CFC9B)),
                    onPressed: _pickGame),
                IconButton(tooltip: '存档卡槽', icon: const Icon(Icons.save, color: Color(0xFFFFD24A)),
                    onPressed: _showSaveMenu),
                IconButton(tooltip: '重新开始', icon: const Icon(Icons.restart_alt, color: Colors.white70),
                    onPressed: () { _engine.reset(); _toast('已重新开始'); _frameNotifier.value++; }),
                IconButton(tooltip: '更多设置（自定义按键/手感/切换模拟器）',
                    icon: const Icon(Icons.more_vert, color: Colors.white),
                    onPressed: _moreMenu),
                IconButton(tooltip: '暂停', icon: Icon(_engine.paused ? Icons.play_arrow : Icons.pause, color: Colors.white70),
                    onPressed: () { _engine.paused = !_engine.paused; _frameNotifier.value++; }),
              ]),
            ),
            // 状态条（不占画布）
            ValueListenableBuilder<int>(
              valueListenable: _frameNotifier,
              builder: (_, __, ___) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 3, horizontal: 10),
                child: Column(children: [
                  Text('分数 ${_engine.score} · 最高 ${_engine.best} · '
                      '${_engine.kind == "breakout" ? "生命 ${_engine.extra} · 第 ${_engine.level} 关"
                          : (_engine.kind == "tetris" ? "消行 ${_engine.extra} · 等级 ${_engine.level}"
                              : (_engine.kind == "snake" ? "长度 ${_engine.extra + 3} · 等级 ${_engine.level}"
                                  : "最大块 ${_engine.extra}"))}',
                      style: const TextStyle(color: Colors.white, fontSize: 11.5)),
                  Text(_engine.message.isNotEmpty ? _engine.message : _engine.hint,
                      style: const TextStyle(color: Colors.white60, fontSize: 9.5),
                      maxLines: 1, overflow: TextOverflow.ellipsis),
                ]),
              ),
            ),
            // 编辑工具条
            if (_editing)
              Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                child: Row(children: [
                  TextButton.icon(onPressed: _addCtlMenu,
                    icon: const Icon(Icons.add, size: 15, color: Color(0xFF7CFC9B)),
                    label: const Text('添加控件', style: TextStyle(fontSize: 11, color: Color(0xFF7CFC9B)))),
                  const Spacer(),
                  TextButton(onPressed: () async {
                    setState(() => _items = MiniLayout.defaults());
                    await _persistLayout();
                  }, child: const Text('恢复默认', style: TextStyle(fontSize: 11, color: Color(0xFFFFD24A)))),
                  TextButton(onPressed: () async {
                    setState(() => _editing = false);
                    await _persistLayout();
                  }, child: const Text('✅ 完成', style: TextStyle(fontSize: 11, color: Color(0xFF4ECDC4)))),
                ])),
            // 自由画布
            Expanded(
              child: LayoutBuilder(builder: (context, con) {
                final scale = math.min(con.maxWidth / MiniLayout.baseW, con.maxHeight / MiniLayout.baseH);
                return Center(
                  child: SizedBox(
                    width: MiniLayout.baseW * scale,
                    height: MiniLayout.baseH * scale,
                    child: Stack(children: [
                      for (final item in _items)
                        Positioned(
                          left: item.x * scale,
                          top: item.y * scale,
                          width: item.w * scale,
                          height: item.h * scale,
                          child: _miniItem(item, scale),
                        ),
                    ]),
                  ),
                );
              }),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _miniItem(MiniCtlItem item, double scale) {
    final Widget child = item.type == MiniCtlType.screen
        ? ValueListenableBuilder<int>(
            valueListenable: _frameNotifier,
            builder: (_, __, ___) => Transform.scale(
              scaleX: item.w / 320,
              scaleY: item.h / 400,
              alignment: Alignment.topLeft,
              child: SizedBox(
                width: 320, height: 400,
                child: Container(
                  decoration: BoxDecoration(
                    color: Colors.black.withOpacity(0.45),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: Colors.white24),
                  ),
                  child: CustomPaint(painter: _engine.painter()),
                ),
              ),
            ),
          )
        : ValueListenableBuilder<int>(
            valueListenable: _frameNotifier,
            builder: (_, __, ___) => _MiniControl(
              item: item,
              press: _press,
              release: _release,
              startTurbo: _startTurbo,
              stopTurbo: _stopTurbo,
            ),
          );
    if (!_editing) return child;
    return Stack(children: [
      Positioned.fill(child: child),
      Positioned.fill(
        child: Listener(
          behavior: HitTestBehavior.opaque,
          onPointerDown: (e) => _startDrag(e.localPosition, item, scale, false),
          child: Container(decoration: BoxDecoration(
            border: Border.all(color: const Color(0xFF7CFC9B), width: 1.2),
          ), alignment: Alignment.topLeft,
          child: Text(item.type.label.split(' ').first,
              style: const TextStyle(fontSize: 9, color: Color(0xFF07231F), backgroundColor: Color(0xCC7CFC9B)))),
        ),
      ),
      Positioned(right: 0, top: 0,
        child: GestureDetector(
          onTap: () { setState(() => _items.remove(item)); _persistLayout(); },
          child: Container(width: 18, height: 18, color: const Color(0xDDFF8A80),
            child: const Icon(Icons.close, size: 12, color: Colors.white)),
        )),
      Positioned(right: 0, bottom: 0,
        child: Listener(
          behavior: HitTestBehavior.opaque,
          onPointerDown: (e) => _startDrag(e.localPosition, item, scale, true),
          child: Container(width: 18, height: 18, color: const Color(0xDD4ECDC4),
            child: const Icon(Icons.open_in_full, size: 10, color: Colors.white)),
        )),
    ]);
  }

  void _startTurbo(String key) {
    _turboTimer?.cancel();
    _press(key);
    _turboTimer = Timer.periodic(const Duration(milliseconds: 110), (_) {
      _press(key);
      _release(key);
    });
  }

  void _stopTurbo(String key) {
    _turboTimer?.cancel();
    _turboTimer = null;
    _release(key);
  }

  String? _keyName(LogicalKeyboardKey key) {
    if (key == LogicalKeyboardKey.arrowLeft || key == LogicalKeyboardKey.keyA) return 'left';
    if (key == LogicalKeyboardKey.arrowRight || key == LogicalKeyboardKey.keyD) return 'right';
    if (key == LogicalKeyboardKey.arrowUp || key == LogicalKeyboardKey.keyW ||
        key == LogicalKeyboardKey.space) return 'up';
    if (key == LogicalKeyboardKey.arrowDown || key == LogicalKeyboardKey.keyS) return 'down';
    if (key == LogicalKeyboardKey.keyJ) return 'a';
    if (key == LogicalKeyboardKey.keyK) return 'b';
    if (key == LogicalKeyboardKey.keyL) return 'c';
    if (key == LogicalKeyboardKey.keyP) return 'select';
    if (key == LogicalKeyboardKey.enter) return 'start';
    return null;
  }
}

/// 单个触屏控件：十字方向键 / 摇杆 / A/B/C/START/SELECT / X/Y 连发
class _MiniControl extends StatelessWidget {
  const _MiniControl({
    required this.item, required this.press, required this.release,
    required this.startTurbo, required this.stopTurbo,
  });
  final MiniCtlItem item;
  final void Function(String) press, release, startTurbo, stopTurbo;

  @override
  Widget build(BuildContext context) {
    switch (item.type) {
      case MiniCtlType.dpad:
        return _Dpad(press: press, release: release);
      case MiniCtlType.joystick:
        return _Stick(press: press, release: release);
      case MiniCtlType.a:
        return _Btn(label: 'A', color: const Color(0xFF7CFC9B), btnKey: 'a', press: press, release: release);
      case MiniCtlType.b:
        return _Btn(label: 'B', color: const Color(0xFFFF8A80), btnKey: 'b', press: press, release: release);
      case MiniCtlType.c:
        return _Btn(label: 'C', color: const Color(0xFFFFD24A), btnKey: 'c', press: press, release: release);
      case MiniCtlType.start:
        return _Btn(label: 'START', color: const Color(0xFFB0BEC5), btnKey: 'start', press: press, release: release);
      case MiniCtlType.select:
        return _Btn(label: 'SELECT', color: const Color(0xFFB0BEC5), btnKey: 'select', press: press, release: release);
      case MiniCtlType.turboX:
        return _Btn(label: 'X 连发', color: const Color(0xFFCE93D8), btnKey: 'a',
            press: startTurbo, release: stopTurbo);
      case MiniCtlType.turboY:
        return _Btn(label: 'Y 连发', color: const Color(0xFFCE93D8), btnKey: 'b',
            press: startTurbo, release: stopTurbo);
      case MiniCtlType.screen:
        return const SizedBox.shrink();
    }
  }
}

class _Btn extends StatefulWidget {
  const _Btn({required this.label, required this.color, required this.btnKey, required this.press, required this.release});
  final String label, btnKey;
  final Color color;
  final void Function(String) press, release;
  @override
  State<_Btn> createState() => _BtnState();
}

class _BtnState extends State<_Btn> {
  bool _down = false;
  void _press() { if (!_down) { setState(() => _down = true); widget.press(widget.btnKey); } }
  void _release() { if (_down) { setState(() => _down = false); widget.release(widget.btnKey); } }
  @override
  void dispose() { if (_down) widget.release(widget.btnKey); super.dispose(); }
  @override
  Widget build(BuildContext context) => Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (_) => _press(),
        onPointerUp: (_) => _release(),
        onPointerCancel: (_) => _release(),
        child: Container(
          decoration: BoxDecoration(
            color: widget.color.withOpacity(_down ? 0.98 : 0.82),
            shape: BoxShape.circle,
            border: Border.all(color: Colors.white70, width: 1.5),
          ),
          alignment: Alignment.center,
          child: FittedBox(fit: BoxFit.scaleDown,
            child: Padding(padding: const EdgeInsets.symmetric(horizontal: 5),
              child: Text(widget.label, style: TextStyle(
                color: const Color(0xFF162033),
                fontSize: widget.label.length > 2 ? 10 : 18, fontWeight: FontWeight.bold)))),
        ),
      );
}

class _Dpad extends StatefulWidget {
  const _Dpad({required this.press, required this.release});
  final void Function(String) press, release;
  @override
  State<_Dpad> createState() => _DpadState();
}

class _DpadState extends State<_Dpad> {
  final Set<String> _held = {};
  void _down(String k) { if (_held.add(k)) widget.press(k); }
  void _up(String k) { if (_held.remove(k)) widget.release(k); }
  @override
  Widget build(BuildContext context) {
    Widget arrow(IconData icon, Alignment align, String k) => Align(
      alignment: align,
      child: Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (_) => _down(k),
        onPointerUp: (_) => _up(k),
        onPointerCancel: (_) => _up(k),
        child: Container(width: 42, height: 42,
          decoration: BoxDecoration(color: const Color(0xCC90CAF9).withOpacity(_held.contains(k) ? 1 : 0.82),
              shape: BoxShape.circle, border: Border.all(color: Colors.white70, width: 1.2)),
          child: Icon(icon, size: 22, color: const Color(0xFF162033))),
      ),
    );
    return LayoutBuilder(builder: (_, c) => Stack(children: [
      Center(child: Container(width: c.maxWidth * 0.38, height: c.maxHeight * 0.38,
        decoration: BoxDecoration(color: const Color(0xAA90CAF9), shape: BoxShape.circle))),
      arrow(Icons.keyboard_arrow_up, Alignment.topCenter, 'up'),
      arrow(Icons.keyboard_arrow_down, Alignment.bottomCenter, 'down'),
      arrow(Icons.keyboard_arrow_left, Alignment.centerLeft, 'left'),
      arrow(Icons.keyboard_arrow_right, Alignment.centerRight, 'right'),
    ]));
  }
}

class _Stick extends StatefulWidget {
  const _Stick({required this.press, required this.release});
  final void Function(String) press, release;
  @override
  State<_Stick> createState() => _StickState();
}

class _StickState extends State<_Stick> {
  Offset _knob = Offset.zero;
  final Set<String> _held = {};
  void _update(Offset d) {
    final max = 34.0;
    final dist = d.distance;
    final off = dist > max ? d / dist * max : d;
    final k = <String>[];
    if (off.dx > 14) k.add('right');
    if (off.dx < -14) k.add('left');
    if (off.dy > 14) k.add('down');
    if (off.dy < -14) k.add('up');
    for (final x in _held.where((e) => !k.contains(e)).toList()) { _held.remove(x); widget.release(x); }
    for (final x in k.where((e) => !_held.contains(e))) { _held.add(x); widget.press(x); }
    setState(() => _knob = off);
  }
  void _clear() {
    for (final x in _held.toList()) widget.release(x);
    _held.clear();
    setState(() => _knob = Offset.zero);
  }
  @override
  Widget build(BuildContext context) => Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (e) => _update(e.localPosition - const Offset(68, 68)),
        onPointerMove: (e) => _update(e.localPosition - const Offset(68, 68)),
        onPointerUp: (_) => _clear(),
        onPointerCancel: (_) => _clear(),
        child: Container(
          decoration: BoxDecoration(color: const Color(0x55222A44), shape: BoxShape.circle,
              border: Border.all(color: const Color(0x66FFFFFF), width: 1.5)),
          child: Center(child: Transform.translate(offset: _knob,
            child: Container(width: 44, height: 44,
              decoration: BoxDecoration(color: const Color(0xCC7CFC9B), shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.4), blurRadius: 6)])))),
        ),
      );
}
