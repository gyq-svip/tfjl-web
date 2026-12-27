import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// 模拟器键盘动作（NES / GBA 共用一套自定义键位）
enum GameAction { up, down, left, right, a, b, start, select, l, r }

extension GameActionLabel on GameAction {
  String get cnLabel {
    switch (this) {
      case GameAction.up:
        return '方向 上';
      case GameAction.down:
        return '方向 下';
      case GameAction.left:
        return '方向 左';
      case GameAction.right:
        return '方向 右';
      case GameAction.a:
        return 'A 键';
      case GameAction.b:
        return 'B 键';
      case GameAction.start:
        return 'START';
      case GameAction.select:
        return 'SELECT';
      case GameAction.l:
        return 'L 肩键';
      case GameAction.r:
        return 'R 肩键';
    }
  }
}

class _KeyBinding {
  _KeyBinding(this.keyId, this.label);
  final int keyId;
  final String label;
}

/// 统一键盘键位管理：NES / GBA 共用，持久化到本机
class GameKeymap extends ChangeNotifier {
  GameKeymap._();
  static final GameKeymap instance = GameKeymap._();
  static const _prefsKey = 'tfjl_game_keymap_v1';

  static final Map<GameAction, LogicalKeyboardKey> _defaultKeys = {
    GameAction.up: LogicalKeyboardKey.keyW,
    GameAction.down: LogicalKeyboardKey.keyS,
    GameAction.left: LogicalKeyboardKey.keyA,
    GameAction.right: LogicalKeyboardKey.keyD,
    GameAction.a: LogicalKeyboardKey.keyJ,
    GameAction.b: LogicalKeyboardKey.keyK,
    GameAction.start: LogicalKeyboardKey.enter,
    GameAction.select: LogicalKeyboardKey.shiftRight,
    GameAction.l: LogicalKeyboardKey.keyQ,
    GameAction.r: LogicalKeyboardKey.keyE,
  };

  final Map<GameAction, _KeyBinding> _map = {};
  bool _loaded = false;

  /// 正在等待用户按下新按键时，游戏页面不要处理键盘输入，而是把事件交给 captureHandler
  bool capturing = false;
  void Function(LogicalKeyboardKey key)? captureHandler;

  /// 由游戏页面的键盘处理器调用（页面处理器本身已验证能收到按键）：捕获改键
  bool handleCaptureEvent(KeyEvent e) {
    if (!capturing) return false;
    if (e is KeyDownEvent) {
      if (e.logicalKey == LogicalKeyboardKey.escape) {
        captureHandler?.call(LogicalKeyboardKey.escape);
        return true;
      }
      captureHandler?.call(e.logicalKey);
      return true;
    }
    if (e is KeyUpEvent) return true;
    return false;
  }

  Future<void> ensureLoaded() async {
    if (_loaded) return;
    _loaded = true;
    try {
      final p = await SharedPreferences.getInstance();
      final txt = p.getString(_prefsKey);
      if (txt != null && txt.isNotEmpty) {
        final m = jsonDecode(txt);
        if (m is Map) {
          for (final a in GameAction.values) {
            final v = m[a.name];
            if (v is Map) {
              final id = (v['keyId'] as num?)?.toInt();
              final lb = (v['label'] ?? '').toString();
              if (id != null && LogicalKeyboardKey.findKeyByKeyId(id) != null) {
                _map[a] = _KeyBinding(id, lb.isEmpty ? _pretty(LogicalKeyboardKey.findKeyByKeyId(id)!) : lb);
              }
            }
          }
        }
      }
    } catch (_) {}
    notifyListeners();
  }

  LogicalKeyboardKey keyOf(GameAction a) {
    final b = _map[a];
    if (b != null) {
      final k = LogicalKeyboardKey.findKeyByKeyId(b.keyId);
      if (k != null) return k;
    }
    return _defaultKeys[a]!;
  }

  String labelOf(GameAction a) {
    final b = _map[a];
    if (b != null && b.label.isNotEmpty) return b.label;
    return _pretty(keyOf(a));
  }

  static String _pretty(LogicalKeyboardKey k) {
    final s = k.keyLabel;
    if (s.isEmpty) return 'Key#${k.keyId}';
    if (s.length == 1) return s.toUpperCase();
    return s;
  }

  Future<void> setBinding(GameAction a, LogicalKeyboardKey key) async {
    // 若其他动作占用了这个键，清掉冲突动作（回到默认值）
    final kid = key.keyId;
    for (final other in GameAction.values) {
      if (other != a && _map[other] != null && _map[other]!.keyId == kid) {
        _map.remove(other);
      }
    }
    _map[a] = _KeyBinding(kid, _pretty(key));
    notifyListeners();
    await _save();
  }

  Future<void> resetDefaults() async {
    _map.clear();
    notifyListeners();
    await _save();
  }

  Future<void> _save() async {
    try {
      final p = await SharedPreferences.getInstance();
      final out = <String, dynamic>{};
      for (final e in _map.entries) {
        out[e.key.name] = {'keyId': e.value.keyId, 'label': e.value.label};
      }
      await p.setString(_prefsKey, jsonEncode(out));
    } catch (_) {}
  }

  /// 按键 → 动作（含 ↑↓←→ 方向键作为方向固定别名，兼容模拟器/方向盘把 WASD 映射成方向键的情况）
  GameAction? actionFor(LogicalKeyboardKey key, {required bool includeLR, required bool arrowsAsDirections}) {
    for (final a in GameAction.values) {
      if (a == GameAction.l || a == GameAction.r) {
        if (!includeLR) continue;
      }
      if (keyOf(a).keyId == key.keyId) return a;
    }
    if (arrowsAsDirections) {
      if (key == LogicalKeyboardKey.arrowUp) return GameAction.up;
      if (key == LogicalKeyboardKey.arrowDown) return GameAction.down;
      if (key == LogicalKeyboardKey.arrowLeft) return GameAction.left;
      if (key == LogicalKeyboardKey.arrowRight) return GameAction.right;
    }
    if (key == LogicalKeyboardKey.space || key == LogicalKeyboardKey.numpadEnter) return GameAction.start;
    return null;
  }
}

/// 统一的「键盘按键设置」弹层：NES / GBA 通用
Future<void> showGameKeymapSheet(BuildContext context, {required bool showLR}) async {
  final km = GameKeymap.instance;
  await km.ensureLoaded();
  if (!context.mounted) return;
  await showModalBottomSheet<void>(
    context: context,
    backgroundColor: const Color(0xFF1A1A34),
    isScrollControlled: true,
    builder: (ctx) => _KeymapSheet(showLR: showLR),
  );
}

class _KeymapSheet extends StatefulWidget {
  const _KeymapSheet({required this.showLR});
  final bool showLR;
  @override
  State<_KeymapSheet> createState() => _KeymapSheetState();
}

class _KeymapSheetState extends State<_KeymapSheet> {
  GameAction? _capturing;

  List<GameAction> get _actions => [
        GameAction.up,
        GameAction.down,
        GameAction.left,
        GameAction.right,
        GameAction.a,
        GameAction.b,
        GameAction.start,
        GameAction.select,
        if (widget.showLR) GameAction.l,
        if (widget.showLR) GameAction.r,
      ];

  @override
  void dispose() {
    GameKeymap.instance.capturing = false;
    GameKeymap.instance.captureHandler = null;
    super.dispose();
  }

  void _startCapture(GameAction a) {
    final km = GameKeymap.instance;
    km.capturing = true;
    km.captureHandler = (key) {
      if (key == LogicalKeyboardKey.escape) {
        km.capturing = false;
        km.captureHandler = null;
        if (mounted) setState(() => _capturing = null);
        return;
      }
      km.capturing = false;
      km.captureHandler = null;
      if (mounted) setState(() => _capturing = null);
      km.setBinding(a, key).then((_) {
        if (mounted) setState(() {});
      });
    };
    setState(() => _capturing = a);
  }

  @override
  Widget build(BuildContext context) {
    final km = GameKeymap.instance;
    // 弹层自身处理键盘事件：部分 Android/模拟器里弹层的焦点节点会先消费按键，
    // 导致游戏页注册的 HardwareKeyboard 全局 handler 收不到，改键无反应。
    return Focus(
      autofocus: true,
      onKeyEvent: (node, e) {
        if (!km.capturing) return KeyEventResult.ignored;
        return km.handleCaptureEvent(e) ? KeyEventResult.handled : KeyEventResult.ignored;
      },
      child: SafeArea(
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 10, 4),
            child: Row(children: [
              const Text('⌨️ 键盘按键设置（NES / GBA 通用）',
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
              const Spacer(),
              TextButton(
                onPressed: () async {
                  await km.resetDefaults();
                  if (mounted) setState(() {});
                },
                child: const Text('恢复默认', style: TextStyle(fontSize: 11.5, color: Color(0xFFFFD24A))),
              ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 14, 6),
            child: Text('点某一项后按键盘新键完成改键，Esc 取消；↑↓←→ 方向键始终可用于方向。默认：WASD 方向 · J=A · K=B · Enter=START · 右Shift=SELECT · Q/E=L/R',
                style: const TextStyle(fontSize: 10.5, color: Color(0xFF9AA4B8), height: 1.5)),
          ),
          for (final a in _actions)
            ListTile(
              dense: true,
              title: Text(a.cnLabel, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
              trailing: _capturing == a
                  ? const Text('请按下新按键…', style: TextStyle(fontSize: 12, color: Color(0xFFFFD24A), fontWeight: FontWeight.bold))
                  : Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        color: const Color(0xFF2A2A4A),
                        borderRadius: BorderRadius.circular(6),
                        border: Border.all(color: const Color(0x554ECDC4)),
                      ),
                      child: Text(km.labelOf(a), style: const TextStyle(fontSize: 12, color: Color(0xFF4ECDC4), fontWeight: FontWeight.bold)),
                    ),
              onTap: () => _startCapture(a),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
            child: SizedBox(
              width: double.infinity,
              child: TextButton(
                onPressed: () => Navigator.pop(context),
                style: TextButton.styleFrom(backgroundColor: const Color(0xFF2F80ED)),
                child: const Text('完成', style: TextStyle(color: Colors.white, fontSize: 13)),
              ),
            ),
          ),
        ]),
      ),
      ),
    );
  }
}
