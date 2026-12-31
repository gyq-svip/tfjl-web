import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// ⚡ 一键连招宏：可添加多个自定义宏键，每个键绑定一条带毫秒时序的按键序列。
/// 适用于 NES / GBA / 街机（FBNeo PGM）三端；不含任何 ROM/作弊码，仅模拟按键输入。

enum MacroOp { down, up, tap, turboOn, turboOff }

extension MacroOpLabel on MacroOp {
  String get label => switch (this) {
        MacroOp.down => '按下',
        MacroOp.up => '松开',
        MacroOp.tap => '点按（按下后 40ms 松开）',
        MacroOp.turboOn => '连发开（按住连打）',
        MacroOp.turboOff => '连发关',
      };
}

class MacroStep {
  MacroStep({required this.op, required this.button, required this.delayMs});
  MacroOp op;
  String button;
  int delayMs; // 执行本步之前等待的毫秒（0 = 立即）

  Map<String, dynamic> toJson() => {'op': op.name, 'button': button, 'delayMs': delayMs};

  factory MacroStep.fromJson(Map<String, dynamic> j) => MacroStep(
        op: MacroOp.values.firstWhere((e) => e.name == j['op'], orElse: () => MacroOp.down),
        button: (j['button'] ?? 'a').toString(),
        delayMs: ((j['delayMs'] as num?)?.toInt() ?? 0).clamp(0, 3000),
      );

  String describe([String Function(String)? labelOf]) {
    final lb = labelOf?.call(button) ?? button.toUpperCase();
    final d = delayMs > 0 ? '${delayMs}ms→' : '';
    return '$d${op.label} $lb';
  }
}

class MacroDef {
  MacroDef({
    required this.id,
    required this.name,
    required this.steps,
    this.autoRelease = true,
  });
  String id;
  String name;
  List<MacroStep> steps;
  bool autoRelease; // 序列跑完后自动松开本宏按下的键

  String summary([String Function(String)? labelOf]) =>
      steps.isEmpty ? '（空宏）' : steps.map((s) => s.describe(labelOf)).join(' · ');

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'steps': steps.map((e) => e.toJson()).toList(),
        'autoRelease': autoRelease,
      };

  factory MacroDef.fromJson(Map<String, dynamic> j) => MacroDef(
        id: (j['id'] ?? '').toString(),
        name: (j['name'] ?? '自定义宏').toString(),
        steps: ((j['steps'] as List?) ?? [])
            .whereType<Map>()
            .map((m) => MacroStep.fromJson(m.cast<String, dynamic>()))
            .toList(),
        autoRelease: j['autoRelease'] as bool? ?? true,
      );

  MacroDef copy() => MacroDef(
        id: id,
        name: name,
        steps: steps.map((s) => MacroStep(op: s.op, button: s.button, delayMs: s.delayMs)).toList(),
        autoRelease: autoRelease,
      );
}

/// 各系统可用按钮（内部统一名；街机显示按街机习惯映射）
const List<String> macroButtonsNes = ['a', 'b', 'start', 'select', 'up', 'down', 'left', 'right'];
const List<String> macroButtonsGba = [
  'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select', 'up', 'down', 'left', 'right'
];
const List<String> macroButtonsArcade = [
  'a', 'b', 'x', 'y', 'l', 'r', 'start', 'select', 'up', 'down', 'left', 'right'
];

String macroButtonLabel(String system, String b) {
  if (system == 'arcade') {
    const arcadeNames = {
      'a': 'A 轻拳', 'b': 'B 重拳', 'x': 'C 脚', 'y': 'D',
    };
    return arcadeNames[b] ?? b.toUpperCase();
  }
  return b.toUpperCase();
}

List<String> macroButtonsFor(String system) => switch (system) {
      'nes' => macroButtonsNes,
      'gba' => macroButtonsGba,
      _ => macroButtonsArcade,
    };

/// 宏执行目标：由各模拟器页面提供适配
abstract class MacroSink {
  bool supports(String button);
  void down(String button);
  void up(String button);
  void turboOn(String button, int hz);
  void turboOff(String button);
}

/// 宏持久化（NES / GBA / 街机各自一套）
class MacroStore extends ChangeNotifier {
  MacroStore._();
  static final MacroStore instance = MacroStore._();

  final Map<String, List<MacroDef>> _bySystem = {};
  final Map<String, bool> _loaded = {};

  String _key(String system) => 'tfjl_game_macro_v2_$system';

  Future<void> ensureLoaded(String system) async {
    if (_loaded[system] == true) return;
    _loaded[system] = true;
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_key(system));
      if (txt != null && txt.isNotEmpty) {
        final arr = jsonDecode(txt);
        if (arr is List) {
          _bySystem[system] = arr
              .whereType<Map>()
              .map((m) => MacroDef.fromJson(m.cast<String, dynamic>()))
              .where((d) => d.id.isNotEmpty)
              .toList();
        }
      }
    } catch (_) {}
    notifyListeners();
  }

  List<MacroDef> list(String system) => _bySystem[system] ?? const [];

  MacroDef? get(String system, String id) {
    for (final d in list(system)) {
      if (d.id == id) return d;
    }
    return null;
  }

  Future<void> save(String system, MacroDef def) async {
    final items = List<MacroDef>.from(list(system));
    final idx = items.indexWhere((e) => e.id == def.id);
    if (idx >= 0) items[idx] = def;
    else items.add(def);
    _bySystem[system] = items;
    notifyListeners();
    await _persist(system);
  }

  Future<void> remove(String system, String id) async {
    final items = list(system).where((e) => e.id != id).toList();
    _bySystem[system] = items;
    notifyListeners();
    await _persist(system);
  }

  Future<void> _persist(String system) async {
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_key(system), jsonEncode(list(system).map((e) => e.toJson()).toList()));
    } catch (_) {}
  }

  String newId() => 'm_${DateTime.now().microsecondsSinceEpoch}';
}

/// 宏执行器：按 delayMs 顺序执行步骤；支持取消与防重入
class MacroRunner {
  MacroRunner._();
  static final MacroRunner I = MacroRunner._();

  int _gen = 0;
  final Map<String, int> _tokenGen = {};
  final Map<String, Set<String>> _heldByToken = {};
  final Map<String, MacroSink> _sinkByToken = {};

  Future<void> run(MacroDef def, MacroSink sink, {required String token}) async {
    cancel(token);
    final gen = ++_gen;
    _tokenGen[token] = gen;
    final held = <String>{};
    _heldByToken[token] = held;
    _sinkByToken[token] = sink;
    for (final s in def.steps) {
      if (gen != _gen || _tokenGen[token] != gen) return;
      if (s.delayMs > 0) {
        await Future<void>.delayed(Duration(milliseconds: s.delayMs));
      }
      if (gen != _gen || _tokenGen[token] != gen) return;
      if (!sink.supports(s.button)) continue;
      switch (s.op) {
        case MacroOp.down:
          sink.down(s.button);
          held.add(s.button);
          break;
        case MacroOp.up:
          sink.up(s.button);
          held.remove(s.button);
          break;
        case MacroOp.tap:
          sink.down(s.button);
          held.add(s.button);
          await Future<void>.delayed(const Duration(milliseconds: 40));
          if (gen != _gen || _tokenGen[token] != gen) return;
          sink.up(s.button);
          held.remove(s.button);
          break;
        case MacroOp.turboOn:
          sink.turboOn(s.button, 10);
          held.add(s.button);
          break;
        case MacroOp.turboOff:
          sink.turboOff(s.button);
          held.remove(s.button);
          break;
      }
    }
    if (def.autoRelease && _tokenGen[token] == gen) {
      _releaseHeld(token, sink, held);
    }
  }

  void cancel([String? token]) {
    if (token == null) {
      _gen++;
      for (final t in List<String>.from(_heldByToken.keys)) {
        final held = _heldByToken[t];
        final sink = _sinkByToken[t];
        if (held != null && sink != null) _releaseHeld(t, sink, held);
      }
      _tokenGen.clear();
      _heldByToken.clear();
      _sinkByToken.clear();
      return;
    }
    _tokenGen.remove(token);
    final held = _heldByToken.remove(token);
    final sink = _sinkByToken.remove(token);
    if (held != null && sink != null) _releaseHeld(token, sink, held);
  }

  void _releaseHeld(String token, MacroSink sink, Set<String> held) {
    for (final b in List<String>.from(held)) {
      if (!sink.supports(b)) continue;
      // turbo 与普通按键分开释放，避免状态残留（NES 侧两种状态独立）
      sink.turboOff(b);
      sink.up(b);
    }
    held.clear();
  }
}

/// 通用「⚡ 自定义宏键」按钮（可放进 NES / GBA / 街机自由画布）
class MacroKeyButton extends StatefulWidget {
  const MacroKeyButton({
    super.key,
    required this.def,
    required this.sink,
    required this.enabled,
    required this.small,
  });
  final MacroDef def;
  final MacroSink sink;
  final bool enabled;
  final bool small;

  @override
  State<MacroKeyButton> createState() => _MacroKeyButtonState();
}

class _MacroKeyButtonState extends State<MacroKeyButton> {
  bool _down = false;
  late final String _token = 'key_${DateTime.now().microsecondsSinceEpoch}_${identityHashCode(this)}';

  void _press() {
    if (!widget.enabled || _down) return;
    setState(() => _down = true);
    MacroRunner.I.run(widget.def, widget.sink, token: _token);
  }

  void _release() {
    if (!widget.enabled) return;
    setState(() => _down = false);
    if (!widget.def.autoRelease) MacroRunner.I.cancel(_token);
  }

  @override
  void dispose() {
    MacroRunner.I.cancel(_token);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: (_) => _press(),
      onPointerUp: (_) => _release(),
      onPointerCancel: (_) => _release(),
      child: Container(
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 3),
        decoration: BoxDecoration(
          color: _down ? const Color(0xFFFFD24A) : const Color(0xFFE6B84C),
          borderRadius: BorderRadius.circular(widget.small ? 12 : 20),
          border: Border.all(color: Colors.white.withOpacity(0.75), width: 1.5),
        ),
        child: Text(
          widget.def.name,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            color: const Color(0xFF162033),
            fontSize: widget.small ? 11 : 14,
            fontWeight: FontWeight.bold,
          ),
        ),
      ),
    );
  }
}
