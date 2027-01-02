import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../arcade_game/arcade_layout.dart';
import '../emu_hub_page.dart';
import '../game_control_add_sheet.dart';
import '../telemetry.dart';
import 'mini_game_engines.dart';
import 'mini_game_sfx.dart';

/// 👾 街机模拟器内置原创益智游戏：打砖块 / 俄罗斯方块 / 华容道 / 推箱子
/// 纯 Dart 原创绘制与合成音效，不含任何 ROM / BIOS / 第三方素材；
/// 与 NES / GBA / 街机 PGM 共用同一套自定义控件布局（ArcadeLayout），
/// 支持每个按键自由映射到当前游戏动作、3 存档卡槽、电脑键盘与 emu_play 埋点。
class MiniGamePage extends StatefulWidget {
  const MiniGamePage({super.key, this.initialKind = 'breakout'});

  final String initialKind; // breakout | tetris | klotski | sokoban

  @override
  State<MiniGamePage> createState() => _MiniGamePageState();
}

class _MiniGamePageState extends State<MiniGamePage> {
  static const String _bestPrefix = 'tfjl_mini_best_v1_';
  static const String _savePrefix = 'tfjl_mini_save_v1_';
  static const String _tuneKey = 'tfjl_mini_tune_v1';
  static const String _keyMapKey = 'tfjl_mini_keymap_v1_';
  static const String _soundKey = 'tfjl_mini_sound_v1';
  static const List<String> _kinds = ['breakout', 'tetris', 'klotski', 'sokoban'];
  static const List<String> _physKeys = [
    'left', 'right', 'up', 'down', 'A', 'B', 'X', 'Y', 'L', 'R', 'START', 'SELECT'
  ];

  late MiniEngine _engine;
  List<ArcadeCtlItem> _items = ArcadeLayout.miniDefaults();
  Map<String, List<String>> _keyMap = {};
  bool _editing = false;
  bool _soundOn = true;
  final ValueNotifier<int> _frameNotifier = ValueNotifier<int>(0);
  Timer? _timer;
  Timer? _turboTimer;
  final Set<String> _activePhysical = {};
  DateTime _lastTick = DateTime.now();
  double _ballFactor = 0.85;
  double _dasDelay = 0.18;

  /// 当前游戏可配置的动作（内部动作名 → 中文说明）
  Map<String, String> get _actions => switch (_engine.kind) {
        'breakout' => const {
            'left': '◀ 左移挡板', 'right': '▶ 右移挡板',
            'a': '发球', 'b': '加速球（按住）',
            'start': '暂停 / 继续', 'select': '重新开始',
          },
        'tetris' => const {
            'left': '◀ 左移', 'right': '▶ 右移',
            'a': '旋转方块', 'b': '快速下落（硬降）', 'x': '加速下落（按住软降）',
            'start': '暂停 / 继续', 'select': '重新开始',
          },
        'klotski' => const {
            'up': '▲ 上 / 推块', 'down': '▼ 下 / 推块',
            'left': '◀ 左 / 推块', 'right': '▶ 右 / 推块',
            'a': '选中 / 切换块', 'b': '取消选中',
            'start': '暂停 / 继续', 'select': '重新开始',
          },
        _ => const {
            'up': '▲ 上推', 'down': '▼ 下推', 'left': '◀ 左推', 'right': '▶ 右推',
            'a': '重新开始 / 下一关', 'b': '撤销一步',
            'start': '暂停 / 继续', 'select': '重新开始',
          },
      };

  Map<String, List<String>> _defaultKeyMap(String kind) => switch (kind) {
        'breakout' => {
            'left': ['left'], 'right': ['right'],
            'a': ['A', 'up'], 'b': ['B'],
            'start': ['START'], 'select': ['SELECT'],
          },
        'tetris' => {
            'left': ['left'], 'right': ['right'],
            'a': ['A', 'up'], 'b': ['B'], 'x': ['X', 'down'],
            'start': ['START'], 'select': ['SELECT'],
          },
        'klotski' => {
            'up': ['up'], 'down': ['down'], 'left': ['left'], 'right': ['right'],
            'a': ['A'], 'b': ['B'],
            'start': ['START'], 'select': ['SELECT'],
          },
        _ => {
            'up': ['up'], 'down': ['down'], 'left': ['left'], 'right': ['right'],
            'a': ['A'], 'b': ['B'],
            'start': ['START'], 'select': ['SELECT'],
          },
      };

  @override
  void initState() {
    super.initState();
    _engine = createMiniEngine(_kinds.contains(widget.initialKind) ? widget.initialKind : 'breakout');
    _keyMap = _defaultKeyMap(_engine.kind);
    _loadPrefs();
    MiniSfx.I.ensure();
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': 'builtin:${_engine.kind}'});
    _lastTick = DateTime.now();
    _timer = Timer.periodic(const Duration(milliseconds: 16), (_) => _tick());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _turboTimer?.cancel();
    _frameNotifier.dispose();
    super.dispose();
  }

  Future<void> _loadPrefs() async {
    try {
      final p = await SharedPreferences.getInstance();
      final items = await ArcadeLayout.load(
          key: ArcadeLayout.miniKey, orElse: ArcadeLayout.miniDefaults);
      _ballFactor = (p.getDouble(_tuneKey + '_ball') ?? 0.85).clamp(0.55, 1.4);
      _dasDelay = (p.getDouble(_tuneKey + '_das') ?? 0.18).clamp(0.08, 0.4);
      _soundOn = p.getBool(_soundKey) ?? true;
      MiniSfx.I.setEnabled(_soundOn);
      final kmRaw = p.getString('$_keyMapKey${_engine.kind}');
      if (kmRaw != null && kmRaw.isNotEmpty) {
        final m = jsonDecode(kmRaw) as Map<String, dynamic>;
        _keyMap = m.map((k, v) => MapEntry(k, (v as List<dynamic>).map((e) => e.toString()).toList()));
        for (final a in _actions.keys) {
          _keyMap.putIfAbsent(a, () => _defaultKeyMap(_engine.kind)[a] ?? const []);
        }
      }
      if (_engine is BreakoutEngine) (_engine as BreakoutEngine).ballFactor = _ballFactor;
      if (_engine is TetrisEngine) (_engine as TetrisEngine).dasDelay = _dasDelay;
      _engine.best = p.getInt('$_bestPrefix${_engine.kind}') ?? 0;
      if (mounted) setState(() {});
    } catch (_) {}
  }

  Future<void> _toggleSound() async {
    _soundOn = !_soundOn;
    MiniSfx.I.setEnabled(_soundOn);
    if (_soundOn) { await MiniSfx.I.ensure(); MiniSfx.I.play('click'); }
    setState(() {});
    try { final p = await SharedPreferences.getInstance(); await p.setBool(_soundKey, _soundOn); } catch (_) {}
  }

  Future<void> _saveKeyMap() async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString('$_keyMapKey${_engine.kind}', jsonEncode(_keyMap));
    } catch (_) {}
  }

  Future<void> _persistLayout() async =>
      ArcadeLayout.save(_items, key: ArcadeLayout.miniKey);

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(text), duration: const Duration(seconds: 2)),
    );
  }

  void _switchKind(String kind) {
    if (!_kinds.contains(kind) || kind == _engine.kind) return;
    _turboTimer?.cancel();
    _activePhysical.clear();
    _engine = createMiniEngine(kind);
    _keyMap = _defaultKeyMap(kind);
    if (_engine is BreakoutEngine) (_engine as BreakoutEngine).ballFactor = _ballFactor;
    if (_engine is TetrisEngine) (_engine as TetrisEngine).dasDelay = _dasDelay;
    setState(() {});
    _frameNotifier.value++;
    MiniSfx.I.ensure();
    _loadPrefs();
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': 'builtin:$kind'});
  }

  /// 物理键按下/松开 → 按自定义映射分发到引擎动作
  void _firePhysical(String physical, bool down) {
    if (down && !MiniSfx.I.isReady) MiniSfx.I.ensure();
    if (down) _activePhysical.add(physical);
    else _activePhysical.remove(physical);
    for (final action in _actions.keys) {
      if ((_keyMap[action] ?? []).contains(physical)) {
        if (down) _engine.press(action);
        else _engine.release(action);
      }
    }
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

  // ---- ⌨️ 按键功能映射：当前游戏的每个动作可自由绑定任意按键 ----
  Future<void> _keyMapMenu() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: StatefulBuilder(builder: (ctx, setSheet) =>
        SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
            child: Row(children: [
              const Text('⌨️ 按键功能设置', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
              const Spacer(),
              TextButton(onPressed: () => Navigator.pop(ctx),
                child: const Text('完成', style: TextStyle(fontSize: 12, color: Color(0xFF4ECDC4)))),
            ])),
          Padding(padding: const EdgeInsets.fromLTRB(14, 0, 14, 6),
            child: Text('${_engine.title} · 点任意动作绑定按键（可多选），例如 A=旋转、B=快速下落',
                style: const TextStyle(fontSize: 10.5, color: Color(0xFF9AA4B8)))),
          for (final action in _actions.keys)
            ListTile(
              dense: true,
              title: Text(_actions[action]!, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
              trailing: Text((_keyMap[action] ?? []).isEmpty ? '未绑定' : (_keyMap[action] ?? []).join(' + '),
                  style: const TextStyle(fontSize: 11.5, color: Color(0xFFFFD24A))),
              onTap: () async {
                final picked = await showModalBottomSheet<List<String>>(
                  context: ctx,
                  backgroundColor: const Color(0xFF1A1A34),
                  useSafeArea: true,
                  isScrollControlled: true,
                  builder: (c2) => StatefulBuilder(builder: (c2, set2) {
                    final sel = List<String>.from(_keyMap[action] ?? []);
                    return SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Padding(padding: const EdgeInsets.all(12),
                        child: Text('为「${_actions[action]}」选择按键（可多选）',
                            style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
                      Wrap(spacing: 8, runSpacing: 8, children: [
                        for (final pk in _physKeys)
                          ChoiceChip(
                            label: Text(_physLabel(pk), style: const TextStyle(fontSize: 11)),
                            selected: sel.contains(pk),
                            selectedColor: const Color(0xFF7CFC9B),
                            onSelected: (v) => set2(() {
                              if (v) { if (!sel.contains(pk)) sel.add(pk); }
                              else if (sel.length > 1) sel.remove(pk);
                            }),
                          ),
                      ]),
                      Padding(padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                        child: SizedBox(width: double.infinity, child: TextButton(
                          onPressed: () {
                            _keyMap[action] = sel;
                            _saveKeyMap();
                            Navigator.pop(c2, sel);
                          },
                          style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
                          child: const Text('确定', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13))),
                        )),
                    ]));
                  }),
                );
                if (picked != null) setSheet(() {});
              },
            ),
          Padding(padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
            child: Row(children: [
              Expanded(child: OutlinedButton(
                onPressed: () { setSheet(() => _keyMap = _defaultKeyMap(_engine.kind)); _saveKeyMap(); },
                child: const Text('恢复默认键位', style: TextStyle(fontSize: 12)))),
              const SizedBox(width: 8),
              Expanded(child: OutlinedButton(
                onPressed: () { _keyMap.clear(); _saveKeyMap(); },
                child: const Text('清空全部键位', style: TextStyle(fontSize: 12)))),
            ])),
        ])))),
    );
  }

  static String _physLabel(String pk) => switch (pk) {
        'left' => '◀', 'right' => '▶', 'up' => '▲', 'down' => '▼',
        _ => pk,
      };

  // ---- 更多设置：手感 / 恢复默认布局 / 切换模拟器 ----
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
          title: Text(_editing ? '🔒 锁定布局（开始游戏）' : '✏️ 编辑布局（拖动/缩放/删除控件）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'edit')),
        ListTile(dense: true, leading: const Icon(Icons.add_circle_outline, color: Color(0xFF7CFC9B)),
          title: const Text('➕ 添加控件（摇杆/方向键/A·B·X·Y…）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'add')),
        ListTile(dense: true, leading: const Icon(Icons.keyboard, color: Color(0xFFFFD24A)),
          title: const Text('⌨️ 按键功能设置（A/B 自定义）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'keys')),
        ListTile(dense: true, leading: Icon(_engine.paused ? Icons.play_arrow : Icons.pause, color: Color(0xFFFFD24A)),
          title: Text(_engine.paused ? '▶ 继续游戏' : '⏸ 暂停游戏', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'pause')),
        ListTile(dense: true, leading: const Icon(Icons.restore, color: Color(0xFFFF8A80)),
          title: const Text('↩ 恢复默认布局', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'reset')),
        ListTile(dense: true, leading: const Icon(Icons.tune, color: Color(0xFFCE93D8)),
          title: const Text('🎚 手感设置（球速 / 左右连移延迟）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'tune')),
        ListTile(dense: true, leading: const Icon(Icons.casino, color: Color(0xFFFFB74D)),
          title: const Text('🎲 切换内置游戏（打砖块 / 俄罗斯方块 / 华容道 / 推箱子）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'game')),
        ListTile(dense: true, leading: const Icon(Icons.swap_horiz, color: Color(0xFF64B5F6)),
          title: const Text('🎮 切换模拟器（NES / GBA / 街机）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'emu')),
      ]))),
    );
    if (act == null || !mounted) return;
    if (act == 'edit') {
      setState(() => _editing = !_editing);
      if (!_editing) await _persistLayout();
    } else if (act == 'add') {
      await _enterEdit();
    } else if (act == 'keys') {
      _keyMapMenu();
    } else if (act == 'pause') {
      _engine.paused = !_engine.paused;
      _frameNotifier.value++;
    } else if (act == 'reset') {
      setState(() => _items = ArcadeLayout.miniDefaults());
      await _persistLayout();
      _toast('已恢复与街机一致的默认布局');
    } else if (act == 'game') {
      _pickGame();
    } else if (act == 'emu') {
      await switchEmulatorFromTitle(context, 'arcade');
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

  // ---- 编辑模式：四端统一的添加控件面板 ----
  Future<void> _enterEdit() async {
    setState(() => _editing = true);
    await _addCtlMenu();
  }

  Future<void> _addCtlMenu() async {
    final key = await GameControlAdd.show(context, hide: {GameControlAdd.macro});
    if (key == null || !mounted) return;
    final t = switch (key) {
      GameControlAdd.joystick => ArcadeCtlType.joystick,
      GameControlAdd.dpad => ArcadeCtlType.dpad,
      GameControlAdd.a => ArcadeCtlType.a,
      GameControlAdd.b => ArcadeCtlType.b,
      GameControlAdd.x => ArcadeCtlType.x,
      GameControlAdd.y => ArcadeCtlType.y,
      GameControlAdd.cAb => ArcadeCtlType.c_ab,
      GameControlAdd.turboX => ArcadeCtlType.turboX,
      GameControlAdd.turboY => ArcadeCtlType.turboY,
      GameControlAdd.l => ArcadeCtlType.l,
      GameControlAdd.r => ArcadeCtlType.r,
      GameControlAdd.start => ArcadeCtlType.start,
      GameControlAdd.select => ArcadeCtlType.select,
      _ => ArcadeCtlType.screen,
    };
    final it = ArcadeLayout.itemFor(t);
    final pos = GameControlAdd.placeNew(_items.length, w: it.w, h: it.h,
      baseW: ArcadeLayout.baseW, baseH: ArcadeLayout.baseH,
      isScreen: t == ArcadeCtlType.screen);
    it.x = pos.x;
    it.y = pos.y;
    setState(() => _items.add(it));
    await _persistLayout();
  }

  ControlDrag? _drag;

  ControlDrag _beginDrag(PointerDownEvent e, ArcadeCtlItem item, double scale, bool resize) {
    final sx = item.x, sy = item.y, sw = item.w, sh = item.h;
    return GameControlAdd.beginDrag(e, scale,
      onUpdate: (dx, dy, finished) {
        if (!mounted) return;
        if (finished) { _persistLayout(); return; }
        setState(() {
          if (resize) {
            item.w = (sw + dx).clamp(34.0, ArcadeLayout.baseW - item.x);
            item.h = (sh + dy).clamp(28.0, ArcadeLayout.baseH - item.y);
          } else {
            item.x = (sx + dx).clamp(0.0, ArcadeLayout.baseW - item.w);
            item.y = (sy + dy).clamp(0.0, ArcadeLayout.baseH - item.h);
          }
        });
      });
  }

  void _startTurbo(String phys) {
    _turboTimer?.cancel();
    _firePhysical(phys, true);
    _turboTimer = Timer.periodic(const Duration(milliseconds: 110), (_) {
      _firePhysical(phys, false);
      _firePhysical(phys, true);
    });
  }

  void _stopTurbo(String phys) {
    _turboTimer?.cancel();
    _turboTimer = null;
    _firePhysical(phys, false);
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
          if (e is KeyDownEvent) _firePhysical(k, true);
          if (e is KeyUpEvent) _firePhysical(k, false);
          return KeyEventResult.handled;
        },
        child: SafeArea(
          top: true, bottom: true,
          child: Column(children: [
            // 顶栏：标题可点切换模拟器，编辑布局与键位设置一键直达
            Container(
              height: 52,
              color: Colors.black.withOpacity(0.55),
              child: Row(children: [
                IconButton(icon: const Icon(Icons.arrow_back, color: Colors.white),
                    onPressed: () => Navigator.pop(context)),
                Expanded(
                  child: InkWell(
                    onTap: () => switchEmulatorFromTitle(context, 'arcade'),
                    child: Text('🕹 街机 · ${_engine.title}▾',
                        style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.bold),
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
                ),
                IconButton(tooltip: '游戏库 / 切换内置游戏', icon: const Icon(Icons.sports_esports, color: Color(0xFF4ECDC4)),
                    onPressed: _pickGame),
                IconButton(tooltip: '编辑布局', icon: Icon(Icons.edit,
                    color: _editing ? const Color(0xFF7CFC9B) : Colors.white70),
                    onPressed: () async {
                      if (!_editing) { await _enterEdit(); }
                      else { setState(() => _editing = false); await _persistLayout(); }
                    }),
                IconButton(tooltip: '存档（3 个卡槽）', icon: const Icon(Icons.save, size: 20, color: Color(0xFFFFD24A)),
                    onPressed: _showSaveMenu),
                IconButton(tooltip: '声音开关', icon: Icon(_soundOn ? Icons.volume_up : Icons.volume_off,
                    color: _soundOn ? const Color(0xFF4ECDC4) : Colors.white54),
                    onPressed: _toggleSound),
                IconButton(tooltip: '更多设置', icon: const Icon(Icons.more_vert, color: Colors.white),
                    onPressed: _moreMenu),
              ]),
            ),
            // 状态条 + 一键切换内置游戏
            ValueListenableBuilder<int>(
              valueListenable: _frameNotifier,
              builder: (_, __, ___) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 3, horizontal: 10),
                child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('分数 ${_engine.score} · 最高 ${_engine.best} · '
                        '${_engine.kind == "breakout"
                            ? "∞ 命 · 砖 ${(_engine as BreakoutEngine).aliveBricks}"
                            : (_engine.kind == "tetris" ? "消行 ${_engine.extra} · 等级 ${_engine.level}"
                                : (_engine.kind == "klotski"
                                    ? "步数 ${_engine.extra} · 第 ${_engine.level} 关"
                                    : "步数 ${_engine.extra} · 第 ${_engine.level} 关"))}',
                        style: const TextStyle(color: Colors.white, fontSize: 11.5)),
                    Text(_engine.message.isNotEmpty ? _engine.message : _engine.hint,
                        style: const TextStyle(color: Colors.white60, fontSize: 9.5),
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                  ])),
                  const SizedBox(width: 6),
                  InkWell(
                    onTap: _enterEdit,
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                      decoration: BoxDecoration(
                        color: const Color(0xDD7CFC9B),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: const Text('✏️ 编辑布局',
                          style: TextStyle(color: Color(0xFF07231F), fontSize: 10.5, fontWeight: FontWeight.bold)),
                    ),
                  ),
                  const SizedBox(width: 6),
                  InkWell(
                    onTap: _pickGame,
                    borderRadius: BorderRadius.circular(8),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                      decoration: BoxDecoration(
                        color: const Color(0xDDFFB74D),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: const Text('🎲 换游戏',
                          style: TextStyle(color: Color(0xFF2B2108), fontSize: 10.5, fontWeight: FontWeight.bold)),
                    ),
                  ),
                ]),
              ),
            ),
            // 打砖块关卡/波次/道具条：放在画面外，不遮挡游戏窗口
            if (_engine.kind == 'breakout')
              ValueListenableBuilder<int>(
                valueListenable: _frameNotifier,
                builder: (_, __, ___) {
                  final b = _engine as BreakoutEngine;
                  final powers = b.activePowerLabels;
                  return Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                      decoration: BoxDecoration(
                        color: const Color(0xAA1A2038),
                        borderRadius: BorderRadius.circular(7),
                        border: Border.all(color: const Color(0x66FFD24A), width: 0.8),
                      ),
                      child: Row(children: [
                        Text('第 ${b.level} 关 · 第 ${b.wave} 波 · ${b.shapeName}',
                            style: const TextStyle(color: Color(0xFFFFD24A), fontSize: 10.5, fontWeight: FontWeight.bold)),
                        const Spacer(),
                        Text('${b.balls.length} 球${b.steelBricks > 0 ? ' · 钢 ${b.steelBricks}' : ''}',
                            style: const TextStyle(color: Color(0xFF7CFC9B), fontSize: 10.5)),
                        if (powers.isNotEmpty) ...[
                          const SizedBox(width: 6),
                          Flexible(child: Text(powers.join(' '),
                              style: const TextStyle(color: Color(0xFFCE93D8), fontSize: 9.5),
                              maxLines: 1, overflow: TextOverflow.ellipsis)),
                        ],
                      ]),
                    ),
                  );
                },
              ),
            // 编辑工具条（与街机页一致）
            if (_editing)
              Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                child: Row(children: [
                  TextButton.icon(onPressed: _addCtlMenu,
                    icon: const Icon(Icons.add, size: 15, color: Color(0xFF7CFC9B)),
                    label: const Text('➕ 添加控件', style: TextStyle(fontSize: 11, color: Color(0xFF7CFC9B)))),
                  const Spacer(),
                  TextButton(onPressed: () async {
                    setState(() => _items = ArcadeLayout.miniDefaults());
                    await _persistLayout();
                  }, child: const Text('恢复默认', style: TextStyle(fontSize: 11, color: Color(0xFFFFD24A)))),
                  TextButton(onPressed: () async {
                    setState(() => _editing = false);
                    await _persistLayout();
                  }, child: const Text('✅ 完成', style: TextStyle(fontSize: 11, color: Color(0xFF4ECDC4)))),
                ])),
            // 自由画布（与街机 PGM 共用 ArcadeLayout）
            Expanded(
              child: LayoutBuilder(builder: (context, con) {
                final scale = math.min(con.maxWidth / ArcadeLayout.baseW, con.maxHeight / ArcadeLayout.baseH);
                return Center(
                  child: SizedBox(
                    width: ArcadeLayout.baseW * scale,
                    height: ArcadeLayout.baseH * scale,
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

  Widget _miniItem(ArcadeCtlItem item, double scale) {
    final Widget child = item.type == ArcadeCtlType.screen
        ? ValueListenableBuilder<int>(
            valueListenable: _frameNotifier,
            builder: (_, __, ___) => FittedBox(
              fit: BoxFit.contain, // 等比缩放居中，绝不把画面压扁或拉伸
              child: SizedBox(
                width: 320, height: 400,
                child: Listener(
                  behavior: HitTestBehavior.opaque,
                  onPointerUp: (e) {
                    if (_engine.kind == 'klotski') {
                      final c = ((e.localPosition.dx - 40) / 60).floor();
                      final r = ((e.localPosition.dy - 68) / 60).floor();
                      if (c >= 0 && c < 4 && r >= 0 && r < 5) {
                        _engine.onTapCell(c, r);
                        _frameNotifier.value++;
                      }
                    }
                  },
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
            ),
          )
        : ValueListenableBuilder<int>(
            valueListenable: _frameNotifier,
            builder: (_, __, ___) => _MiniControl(
              item: item,
              active: _activePhysical,
              press: (p) => _firePhysical(p, true),
              release: (p) => _firePhysical(p, false),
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
          onPointerDown: (e) => _drag = _beginDrag(e, item, scale, false),
          onPointerMove: (e) => _drag?.move(e),
          onPointerUp: (_) { _drag?.end(); _drag = null; },
          onPointerCancel: (_) { _drag?.end(); _drag = null; },
          child: Container(decoration: BoxDecoration(
            border: Border.all(color: const Color(0xFF7CFC9B), width: 1.2),
          ), alignment: Alignment.topLeft,
          child: Text(item.type.label.split('(').first,
              style: const TextStyle(fontSize: 9, color: Color(0xFF07231F), backgroundColor: Color(0xCC7CFC9B)))),
        ),
      ),
      Positioned(right: 0, top: 0,
        child: GestureDetector(
          onTap: () { setState(() => _items.remove(item)); _persistLayout(); },
          child: Container(width: 26, height: 26, color: const Color(0xDDFF8A80),
            child: const Icon(Icons.close, size: 12, color: Colors.white)),
        )),
      Positioned(right: 0, bottom: 0,
        child: Listener(
          behavior: HitTestBehavior.opaque,
          onPointerDown: (e) => _drag = _beginDrag(e, item, scale, true),
          onPointerMove: (e) => _drag?.move(e),
          onPointerUp: (_) { _drag?.end(); _drag = null; },
          onPointerCancel: (_) { _drag?.end(); _drag = null; },
          child: Container(width: 28, height: 28, color: const Color(0xDD4ECDC4),
            child: const Icon(Icons.open_in_full, size: 10, color: Colors.white)),
        )),
    ]);
  }

  String? _keyName(LogicalKeyboardKey key) {
    if (key == LogicalKeyboardKey.arrowLeft || key == LogicalKeyboardKey.keyA) return 'left';
    if (key == LogicalKeyboardKey.arrowRight || key == LogicalKeyboardKey.keyD) return 'right';
    if (key == LogicalKeyboardKey.arrowUp || key == LogicalKeyboardKey.keyW ||
        key == LogicalKeyboardKey.space) return 'up';
    if (key == LogicalKeyboardKey.arrowDown || key == LogicalKeyboardKey.keyS) return 'down';
    if (key == LogicalKeyboardKey.keyJ) return 'A';
    if (key == LogicalKeyboardKey.keyK) return 'B';
    if (key == LogicalKeyboardKey.keyL) return 'X';
    if (key == LogicalKeyboardKey.keyU) return 'Y';
    if (key == LogicalKeyboardKey.keyP) return 'SELECT';
    if (key == LogicalKeyboardKey.enter) return 'START';
    return null;
  }
}

/// 与街机 PGM 完全相同的控件集合，只是把物理键交给当前游戏的自定义功能映射
class _MiniControl extends StatelessWidget {
  const _MiniControl({
    required this.item, required this.active,
    required this.press, required this.release,
    required this.startTurbo, required this.stopTurbo,
  });
  final ArcadeCtlItem item;
  final Set<String> active;
  final void Function(String) press, release, startTurbo, stopTurbo;

  @override
  Widget build(BuildContext context) {
    switch (item.type) {
      case ArcadeCtlType.dpad:
        return _Dpad(active: active, press: press, release: release);
      case ArcadeCtlType.joystick:
        return _Stick(press: press, release: release);
      case ArcadeCtlType.a:
        return _Btn(label: 'A', phys: 'A', active: active, color: const Color(0xFF7CFC9B), press: press, release: release);
      case ArcadeCtlType.b:
        return _Btn(label: 'B', phys: 'B', active: active, color: const Color(0xFFFF8A80), press: press, release: release);
      case ArcadeCtlType.x:
        return _Btn(label: 'X', phys: 'X', active: active, color: const Color(0xFF64B5F6), press: press, release: release);
      case ArcadeCtlType.y:
        return _Btn(label: 'Y', phys: 'Y', active: active, color: const Color(0xFFC792EA), press: press, release: release);
      case ArcadeCtlType.l:
        return _Btn(label: 'L', phys: 'L', active: active, color: const Color(0xFF90CAF9), press: press, release: release);
      case ArcadeCtlType.r:
        return _Btn(label: 'R', phys: 'R', active: active, color: const Color(0xFF90CAF9), press: press, release: release);
      case ArcadeCtlType.start:
        return _Btn(label: 'START', phys: 'START', active: active, color: const Color(0xFFB0BEC5), press: press, release: release);
      case ArcadeCtlType.select:
        return _Btn(label: 'SELECT', phys: 'SELECT', active: active, color: const Color(0xFFB0BEC5), press: press, release: release);
      case ArcadeCtlType.c_ab:
        return _ComboBtn(label: 'C', physA: 'A', physB: 'B', active: active,
            color: const Color(0xFFFFD24A), press: press, release: release);
      case ArcadeCtlType.turboX:
        return _Btn(label: 'X 连发', phys: 'A', active: active, color: const Color(0xFFCE93D8),
            press: startTurbo, release: stopTurbo);
      case ArcadeCtlType.turboY:
        return _Btn(label: 'Y 连发', phys: 'B', active: active, color: const Color(0xFFCE93D8),
            press: startTurbo, release: stopTurbo);
      case ArcadeCtlType.macro:
        return Center(child: Text('宏(街机ROM)', style: TextStyle(fontSize: 9, color: Colors.white54)));
      case ArcadeCtlType.screen:
        return const SizedBox.shrink();
    }
  }
}

class _Btn extends StatelessWidget {
  const _Btn({required this.label, required this.phys, required this.active,
    required this.color, required this.press, required this.release});
  final String label, phys;
  final Set<String> active;
  final Color color;
  final void Function(String) press, release;
  @override
  Widget build(BuildContext context) {
    final down = active.contains(phys);
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: (_) => press(phys),
      onPointerUp: (_) => release(phys),
      onPointerCancel: (_) => release(phys),
      child: Container(
        decoration: BoxDecoration(
          color: color.withOpacity(down ? 0.98 : 0.85),
          shape: BoxShape.circle,
          border: Border.all(color: Colors.white70, width: 1.5),
        ),
        alignment: Alignment.center,
        child: FittedBox(fit: BoxFit.scaleDown,
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 5),
            child: Text(label, style: TextStyle(
              color: const Color(0xFF162033),
              fontSize: label.length > 2 ? 10 : 18, fontWeight: FontWeight.bold)))),
      ),
    );
  }
}

class _ComboBtn extends StatelessWidget {
  const _ComboBtn({required this.label, required this.physA, required this.physB,
    required this.active, required this.color, required this.press, required this.release});
  final String label, physA, physB;
  final Set<String> active;
  final Color color;
  final void Function(String) press, release;
  @override
  Widget build(BuildContext context) {
    final down = active.contains(physA) && active.contains(physB);
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: (_) { press(physA); press(physB); },
      onPointerUp: (_) { release(physA); release(physB); },
      onPointerCancel: (_) { release(physA); release(physB); },
      child: Container(
        decoration: BoxDecoration(
          color: color.withOpacity(down ? 0.98 : 0.85),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: Colors.white70, width: 1.5),
        ),
        alignment: Alignment.center,
        child: FittedBox(fit: BoxFit.scaleDown,
          child: Text(label, style: const TextStyle(
            color: Color(0xFF162033), fontSize: 13, fontWeight: FontWeight.bold))),
      ),
    );
  }
}

class _Dpad extends StatefulWidget {
  const _Dpad({required this.active, required this.press, required this.release});
  final Set<String> active;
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
          decoration: BoxDecoration(
            color: const Color(0xCC90CAF9).withOpacity(widget.active.contains(k) ? 1 : 0.82),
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
