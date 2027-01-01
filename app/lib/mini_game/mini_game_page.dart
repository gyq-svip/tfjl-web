import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../telemetry.dart';

/// 👾 街机模拟器内置原创游戏（打砖块 / 俄罗斯方块）
/// 纯 Dart 原创绘制，不含任何 ROM / BIOS / 第三方素材
/// 竖屏透明背景、统一虚拟按键、电脑键盘、3 存档卡槽（带日期）与 emu_play 埋点。
class MiniGamePage extends StatefulWidget {
  const MiniGamePage({super.key, this.initialKind = 'breakout'});

  final String initialKind; // breakout | tetris

  @override
  State<MiniGamePage> createState() => _MiniGamePageState();
}

class _MiniGamePageState extends State<MiniGamePage> {
  static const double _cw = 320;
  static const double _ch = 400;
  static const String _bestPrefix = 'tfjl_mini_best_v1_';
  static const String _savePrefix = 'tfjl_mini_save_v1_';

  String _kind = 'breakout'; // breakout | tetris（在 initState 取 initialKind）
  final Set<String> _held = <String>{};
  // 每帧只通知画布重绘，不再靠整页 setState（修复画面停在初始帧的问题）
  final ValueNotifier<int> _frameNotifier = ValueNotifier<int>(0);
  Timer? _timer;
  DateTime _lastTick = DateTime.now();
  bool _paused = false;
  bool _over = false;
  int _score = 0;
  int _best = 0;
  int _extra = 0; // 打砖块=生命 / 俄罗斯方块=消行数
  int _level = 1;
  String _message = '';

  // 打砖块状态
  double _paddleX = 128;
  double _bx = 160, _by = 330, _bvx = 150, _bvy = -210;
  bool _ballStuck = true;
  List<List<int>> _bricks = []; // [col,row,alive,colorIdx]

  // 俄罗斯方块状态
  static const int _cols = 10;
  static const int _rows = 20;
  static const double _cell = 16;
  List<int> _board = List<int>.filled(_cols * _rows, 0);
  int _curType = 0, _curRot = 0, _curX = 3, _curY = 0;
  int _nextType = 0;
  double _dropAcc = 0;

  static const List<List<List<int>>> _shapes = [
    [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]], // I
    [[1, 1], [1, 1]], // O
    [[0, 1, 0], [1, 1, 1], [0, 0, 0]], // T
    [[0, 1, 1], [1, 1, 0], [0, 0, 0]], // S
    [[1, 1, 0], [0, 1, 1], [0, 0, 0]], // Z
    [[1, 0, 0], [1, 1, 1], [0, 0, 0]], // J
    [[0, 0, 1], [1, 1, 1], [0, 0, 0]], // L
  ];
  static const List<Color> _colors = [
    Color(0x00FFFFFF),
    Color(0xFF4ECDC4), // I
    Color(0xFFFFD24A), // O
    Color(0xFFC792EA), // T
    Color(0xFF7CFC9B), // S
    Color(0xFFFF6E6E), // Z
    Color(0xFF64B5F6), // J
    Color(0xFFFFB74D), // L
  ];

  @override
  void initState() {
    super.initState();
    _kind = widget.initialKind == 'tetris' ? 'tetris' : 'breakout';
    _resetGame();
    _loadBest();
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': 'builtin:$_kind'});
    _lastTick = DateTime.now();
    _timer = Timer.periodic(const Duration(milliseconds: 16), (_) => _tick());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _frameNotifier.dispose();
    super.dispose();
  }

  Future<void> _loadBest() async {
    try {
      final sp = await SharedPreferences.getInstance();
      if (!mounted) return;
      setState(() => _best = sp.getInt('$_bestPrefix$_kind') ?? 0);
    } catch (_) {}
  }

  Future<void> _saveBest() async {
    if (_score <= _best) return;
    try {
      final sp = await SharedPreferences.getInstance();
      await sp.setInt('$_bestPrefix$_kind', _score);
      if (mounted) setState(() => _best = _score);
    } catch (_) {}
  }

  void _switchKind(String kind) {
    if (kind == _kind) return;
    setState(() => _kind = kind);
    _resetGame();
    _loadBest();
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': 'builtin:$_kind'});
  }

  void _resetGame() {
    _score = 0;
    _level = 1;
    _paused = false;
    _over = false;
    _message = '';
    _held.clear();
    if (_kind == 'breakout') {
      _extra = 3;
      _paddleX = 128;
      _ballStuck = false; // 点开即自动发球，不用先找按键
      _bx = 160;
      _by = 330;
      _bvx = 150;
      _bvy = -210;
      _makeBricks();
    } else {
      _extra = 0;
      _board = List<int>.filled(_cols * _rows, 0);
      final rnd = math.Random();
      _curType = 1 + rnd.nextInt(7);
      _nextType = 1 + rnd.nextInt(7);
      _curRot = 0;
      _curX = 3;
      _curY = 0;
      _dropAcc = 0;
    }
    _frameNotifier.value++;
  }

  void _makeBricks() {
    _bricks = [];
    for (int r = 0; r < 5; r++) {
      for (int c = 0; c < 8; c++) {
        _bricks.add([c, r, 1, (r % 5) + 1]);
      }
    }
  }

  void _press(String key) {
    _held.add(key);
    if (key == 'start') {
      if (_over) {
        _resetGame();
      } else if (_paused) {
        setState(() => _paused = false);
      }
    }
    if (key == 'select') {
      setState(() => _paused = !_paused);
    }
    if (_kind == 'breakout' && _ballStuck && !_paused && !_over) {
      if (key == 'a' || key == 'start') {
        _ballStuck = false;
      }
    }
    if (_paused || _over) return;
    if (_kind == 'tetris') {
      if (key == 'a') _rotate();
      if (key == 'c') _hardDrop();
    }
    _frameNotifier.value++;
  }

  void _release(String key) {
    _held.remove(key);
    _frameNotifier.value++;
  }

  void _tick() {
    final now = DateTime.now();
    double dt = now.difference(_lastTick).inMicroseconds / 1e6;
    _lastTick = now;
    if (dt > 0.05) dt = 0.05;
    if (_paused || _over) return;

    if (_kind == 'breakout') {
      _tickBreakout(dt);
    } else {
      _tickTetris(dt);
    }
    _frameNotifier.value++;
  }

  void _tickBreakout(double dt) {
    double dir = 0;
    if (_held.contains('left')) dir -= 1;
    if (_held.contains('right')) dir += 1;
    if (dir != 0) {
      _paddleX = (_paddleX + dir * 310 * dt).clamp(0.0, _cw - 64);
    }
    if (_ballStuck) {
      _bx = _paddleX + 32;
      _by = 360;
      return;
    }
    final speed = _held.contains('b') ? 1.65 : 1.0;
    final step = dt * speed;
    _bx += _bvx * step;
    _by += _bvy * step;
    if (_bx < 5) {
      _bx = 5;
      _bvx = _bvx.abs();
    }
    if (_bx > _cw - 5) {
      _bx = _cw - 5;
      _bvx = -_bvx.abs();
    }
    if (_by < 5) {
      _by = 5;
      _bvy = _bvy.abs();
    }
    // 挡板碰撞
    if (_bvy > 0 && _by >= 360 && _by <= 374 &&
        _bx >= _paddleX - 4 && _bx <= _paddleX + 68) {
      _by = 359;
      final hit = ((_bx - _paddleX) / 64 - 0.5).clamp(-0.5, 0.5);
      final spd = math.sqrt(_bvx * _bvx + _bvy * _bvy);
      final ang = hit * 1.15;
      _bvx = spd * math.sin(ang);
      _bvy = -spd * math.cos(ang);
    }
    // 砖块碰撞
    final bw = (_cw - 16) / 8;
    final bh = 18.0;
    for (final b in _bricks) {
      if (b[2] == 0) continue;
      final rx = 8 + b[0] * bw;
      final ry = 28 + b[1] * (bh + 3);
      if (_bx + 5 > rx && _bx - 5 < rx + bw && _by + 5 > ry && _by - 5 < ry + bh) {
        b[2] = 0;
        _bvy = -_bvy;
        _score += 10;
        break;
      }
    }
    if (_score >= _best) _saveBest();
    if (_bricks.every((b) => b[2] == 0)) {
      _level += 1;
      _makeBricks();
      _bvx *= 1.12;
      _bvy *= 1.12;
      _ballStuck = true;
      _message = '第 $_level 关';
    }
    if (_by > _ch + 10) {
      _extra -= 1;
      if (_extra <= 0) {
        _over = true;
        _message = '游戏结束 · 按 A 重新开始';
        _saveBest();
      } else {
        _ballStuck = true;
        _bvx = 150;
        _bvy = -210;
      }
    }
  }

  List<List<int>> _shapeCells(int type, int rot) {
    var m = _shapes[type - 1];
    for (int r = 0; r < rot % 4; r++) {
      final n = m.length;
      final out = List.generate(n, (_) => List<int>.filled(n, 0));
      for (int y = 0; y < n; y++) {
        for (int x = 0; x < n; x++) {
          out[x][n - 1 - y] = m[y][x];
        }
      }
      m = out;
    }
    return m;
  }

  bool _fits(int type, int rot, int ox, int oy) {
    final m = _shapeCells(type, rot);
    for (int y = 0; y < m.length; y++) {
      for (int x = 0; x < m[y].length; x++) {
        if (m[y][x] == 0) continue;
        final gx = ox + x, gy = oy + y;
        if (gx < 0 || gx >= _cols || gy >= _rows) return false;
        if (gy >= 0 && _board[gy * _cols + gx] != 0) return false;
      }
    }
    return true;
  }

  void _rotate() {
    final nextRot = (_curRot + 1) % 4;
    for (final shift in [0, -1, 1, -2, 2]) {
      if (_fits(_curType, nextRot, _curX + shift, _curY)) {
        _curRot = nextRot;
        _curX += shift;
        return;
      }
    }
  }

  void _move(int dx) {
    if (_fits(_curType, _curRot, _curX + dx, _curY)) _curX += dx;
  }

  void _merge() {
    final m = _shapeCells(_curType, _curRot);
    for (int y = 0; y < m.length; y++) {
      for (int x = 0; x < m[y].length; x++) {
        if (m[y][x] == 0) continue;
        final gy = _curY + y, gx = _curX + x;
        if (gy >= 0 && gy < _rows && gx >= 0 && gx < _cols) {
          _board[gy * _cols + gx] = _curType;
        }
      }
    }
    int cleared = 0;
    for (int y = _rows - 1; y >= 0; y--) {
      bool full = true;
      for (int x = 0; x < _cols; x++) {
        if (_board[y * _cols + x] == 0) { full = false; break; }
      }
      if (full) {
        cleared++;
        for (int yy = y; yy > 0; yy--) {
          for (int x = 0; x < _cols; x++) {
            _board[yy * _cols + x] = _board[(yy - 1) * _cols + x];
          }
        }
        for (int x = 0; x < _cols; x++) _board[x] = 0;
        y++;
      }
    }
    if (cleared > 0) {
      _extra += cleared;
      _score += [0, 100, 300, 500, 800][cleared.clamp(0, 4)] * _level;
      _level = 1 + _extra ~/ 10;
      _message = cleared == 4 ? '四连消 +$cleared' : '消除 $cleared 行';
      _saveBest();
    }
    final rnd = math.Random();
    _curType = _nextType;
    _nextType = 1 + rnd.nextInt(7);
    _curRot = 0;
    _curX = 3;
    _curY = 0;
    if (!_fits(_curType, _curRot, _curX, _curY)) {
      _over = true;
      _message = '游戏结束 · 按 A 重新开始';
      _saveBest();
    }
  }

  void _hardDrop() {
    while (_fits(_curType, _curRot, _curX, _curY + 1)) _curY++;
    _merge();
  }

  void _tickTetris(double dt) {
    if (_held.contains('left')) _move(-1);
    if (_held.contains('right')) _move(1);
    final interval = math.max(0.08, 0.7 - (_level - 1) * 0.06);
    _dropAcc += dt * (_held.contains('b') ? 8.0 : 1.0);
    if (_dropAcc >= interval) {
      _dropAcc = 0;
      if (_fits(_curType, _curRot, _curX, _curY + 1)) {
        _curY++;
      } else {
        _merge();
      }
    }
  }

  // ---- 3 存档卡槽（带日期，显示最新） ----
  String _slotKey(int slot) => '${_savePrefix}${_kind}_$slot';

  Future<List<Map<String, dynamic>?>> _readSlots() async {
    final sp = await SharedPreferences.getInstance();
    return Future.wait(List.generate(3, (i) async {
      final raw = sp.getString(_slotKey(i + 1));
      if (raw == null) return null;
      try {
        return jsonDecode(raw) as Map<String, dynamic>;
      } catch (_) {
        return null;
      }
    }));
  }

  Map<String, dynamic> _snapshot() => {
        'kind': _kind,
        'score': _score,
        'best': _best,
        'extra': _extra,
        'level': _level,
        'ts': DateTime.now().millisecondsSinceEpoch,
        if (_kind == 'breakout') ...{
          'paddleX': _paddleX,
          'bx': _bx,
          'by': _by,
          'bvx': _bvx,
          'bvy': _bvy,
          'stuck': _ballStuck,
          'bricks': _bricks,
        } else ...{
          'board': _board,
          'curType': _curType,
          'curRot': _curRot,
          'curX': _curX,
          'curY': _curY,
          'nextType': _nextType,
        },
      };

  Future<void> _saveSlot(int slot) async {
    try {
      final sp = await SharedPreferences.getInstance();
      await sp.setString(_slotKey(slot), jsonEncode(_snapshot()));
      _toast('💾 已保存到卡槽 $slot');
    } catch (e) {
      _toast('保存失败：$e');
    }
  }

  void _restoreFrom(Map<String, dynamic> d) {
    _score = (d['score'] as num?)?.toInt() ?? 0;
    _extra = (d['extra'] as num?)?.toInt() ?? 0;
    _level = (d['level'] as num?)?.toInt() ?? 1;
    _over = false;
    _paused = true;
    if (_kind == 'breakout') {
      _paddleX = (d['paddleX'] as num?)?.toDouble() ?? 128;
      _bx = (d['bx'] as num?)?.toDouble() ?? 160;
      _by = (d['by'] as num?)?.toDouble() ?? 330;
      _bvx = (d['bvx'] as num?)?.toDouble() ?? 150;
      _bvy = (d['bvy'] as num?)?.toDouble() ?? -210;
      _ballStuck = d['stuck'] as bool? ?? true;
      final raw = d['bricks'] as List<dynamic>?;
      if (raw != null && raw.length == 40) {
        _bricks = raw.map((e) => (e as List<dynamic>).map((v) => (v as num).toInt()).toList()).toList();
      } else {
        _makeBricks();
      }
    } else {
      final raw = d['board'] as List<dynamic>?;
      _board = raw != null && raw.length == _cols * _rows
          ? raw.map((v) => (v as num).toInt()).toList()
          : List<int>.filled(_cols * _rows, 0);
      _curType = (d['curType'] as num?)?.toInt() ?? 1;
      _curRot = (d['curRot'] as num?)?.toInt() ?? 0;
      _curX = (d['curX'] as num?)?.toInt() ?? 3;
      _curY = (d['curY'] as num?)?.toInt() ?? 0;
      _nextType = (d['nextType'] as num?)?.toInt() ?? 2;
    }
    _message = '已读档 · 按 START 继续';
  }

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(text), duration: const Duration(seconds: 2)),
    );
  }

  void _showSaveMenu() async {
    final slots = await _readSlots();
    if (!mounted) return;
    int latest = -1;
    int maxTs = -1;
    for (int i = 0; i < 3; i++) {
      final ts = (slots[i]?['ts'] as num?)?.toInt() ?? -1;
      if (ts > maxTs) { maxTs = ts; latest = i; }
    }
    if (!mounted) return;
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF1E2235),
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
              final ts = (d['ts'] as num).toInt();
              final dt = DateTime.fromMillisecondsSinceEpoch(ts);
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
                  TextButton(onPressed: () {
                    Navigator.pop(ctx);
                    _restoreFrom(d);
                  }, child: const Text('读取', style: TextStyle(color: Color(0xFFFFD24A)))),
              ]),
            );
          }),
          const SizedBox(height: 8),
        ]),
      ),
    );
  }

  String? _keyName(LogicalKeyboardKey key) {
    if (key == LogicalKeyboardKey.arrowLeft || key == LogicalKeyboardKey.keyA) return 'left';
    if (key == LogicalKeyboardKey.arrowRight || key == LogicalKeyboardKey.keyD) return 'right';
    if (key == LogicalKeyboardKey.arrowUp || key == LogicalKeyboardKey.keyW ||
        key == LogicalKeyboardKey.space) return 'a';
    if (key == LogicalKeyboardKey.arrowDown || key == LogicalKeyboardKey.keyS) return 'b';
    if (key == LogicalKeyboardKey.keyP) return 'select';
    if (key == LogicalKeyboardKey.enter) return 'start';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final padTop = MediaQuery.of(context).padding.top;
    final padBottom = MediaQuery.of(context).padding.bottom;
    final size = MediaQuery.of(context).size;
    final ctrlBottom = padBottom + 18;
    // 画布按可用高度缩放，兼容小屏 iPhone 且不被顶部状态栏 / 底部控件遮挡
    final canvasScale = math.min(1.0, (size.height - padTop - 62 - 172) / _ch).clamp(0.60, 1.0);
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
        child: Stack(children: [
          // 顶栏：SafeArea 避让 iOS 状态栏，返回键始终可点
          Positioned(
            top: 0, left: 0, right: 0,
            child: SafeArea(
              top: true, bottom: false,
              child: Container(
                height: 56,
                color: Colors.black.withOpacity(0.55),
                child: Row(children: [
                  IconButton(icon: const Icon(Icons.arrow_back, color: Colors.white),
                      onPressed: () => Navigator.pop(context)),
                  Expanded(child: Text('🕹 街机 · ${_kind == 'breakout' ? '打砖块' : '俄罗斯方块'}（内置）',
                      style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.bold))),
                  IconButton(
                      tooltip: '切换游戏',
                      icon: Icon(Icons.swap_horiz,
                          color: _kind == 'breakout' ? const Color(0xFF7CFC9B) : const Color(0xFFFFB74D)),
                      onPressed: () => _switchKind(_kind == 'breakout' ? 'tetris' : 'breakout')),
                  IconButton(tooltip: '存档卡槽', icon: const Icon(Icons.save, color: Color(0xFFFFD24A)),
                      onPressed: _showSaveMenu),
                  IconButton(tooltip: '重新开始', icon: const Icon(Icons.restart_alt, color: Colors.white70),
                      onPressed: () { _resetGame(); _toast('已重新开始'); }),
                  IconButton(tooltip: '暂停', icon: Icon(_paused ? Icons.play_arrow : Icons.pause, color: Colors.white70),
                      onPressed: () { setState(() => _paused = !_paused); _frameNotifier.value++; }),
                ]),
              ),
            ),
          ),
          // 游戏画布与状态：只重绘画布，不重建整页控件
          Positioned(
            top: padTop + 62, left: 0, right: 0,
            child: ValueListenableBuilder<int>(
              valueListenable: _frameNotifier,
              builder: (_, __, ___) => Column(children: [
                SizedBox(
                  width: _cw * canvasScale,
                  height: _ch * canvasScale,
                  child: Transform.scale(
                    scale: canvasScale,
                    alignment: Alignment.topLeft,
                    child: Container(
                      width: _cw, height: _ch,
                      decoration: BoxDecoration(
                        color: Colors.black.withOpacity(0.55),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: Colors.white24),
                      ),
                      child: CustomPaint(painter: _MiniPainter(
                        kind: _kind, score: _score, best: _best, extra: _extra, level: _level,
                        over: _over, paused: _paused, message: _message,
                        paddleX: _paddleX, bx: _bx, by: _by, stuck: _ballStuck,
                        bricks: _bricks, board: _board,
                        curType: _curType, curRot: _curRot, curX: _curX, curY: _curY,
                        nextType: _nextType, colors: _colors,
                        shapes: _shapes, cell: _cell, cols: _cols, rows: _rows,
                      )),
                    ),
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  _kind == 'breakout'
                      ? '分数 $_score  ·  最高 $_best  ·  生命 $_extra  ·  第 $_level 关'
                      : '分数 $_score  ·  最高 $_best  ·  消行 $_extra  ·  等级 $_level',
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                ),
                const Text('← → / A D 移动 · Space / W 发球或旋转 · S 加速 · P 暂停',
                    style: TextStyle(color: Colors.white60, fontSize: 10)),
              ]),
            ),
          ),
          // 虚拟按键：经典十字方向键 + 右下斜排 A/B/C/START，不再挤成一排
          ValueListenableBuilder<int>(
            valueListenable: _frameNotifier,
            builder: (_, __, ___) => Stack(children: [
              // 左下十字方向键：◀ ▶ 移动，▲ 旋转/发球，▼ 加速
              Positioned(left: 18, bottom: ctrlBottom + 56,
                  child: _padBtn('◀', 'left', 50, const Color(0xFF90CAF9))),
              Positioned(left: 18 + 112, bottom: ctrlBottom + 56,
                  child: _padBtn('▶', 'right', 50, const Color(0xFF90CAF9))),
              Positioned(left: 18 + 56, bottom: ctrlBottom + 112,
                  child: _padBtn('▲', 'a', 50, const Color(0xFF7CFC9B))),
              Positioned(left: 18 + 56, bottom: ctrlBottom,
                  child: _padBtn('▼', 'b', 50, const Color(0xFF90CAF9))),
              // 右下动作键：斜向排布，符合街机手感
              Positioned(right: 26, bottom: ctrlBottom + 16,
                  child: _padBtn('B', 'b', 54, const Color(0xFFFF8A80))),
              Positioned(right: 94, bottom: ctrlBottom + 56,
                  child: _padBtn('A', 'a', 56, const Color(0xFF7CFC9B))),
              Positioned(right: 24, bottom: ctrlBottom + 88,
                  child: _padBtn('C', 'c', 48, const Color(0xFFFFD24A))),
              Positioned(right: 102, bottom: ctrlBottom + 120,
                  child: _padBtn('START', 'start', 44, const Color(0xFFB0BEC5))),
            ]),
          ),
          Positioned(
            left: 0, right: 0, bottom: padBottom + 2,
            child: ValueListenableBuilder<int>(
              valueListenable: _frameNotifier,
              builder: (_, __, ___) => Center(child: Text(
                _over ? _message : (_paused ? '⏸ 已暂停 · 点 START 继续' : _message),
                style: const TextStyle(color: Color(0xFFFFD24A), fontSize: 11),
              )),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _padBtn(String label, String key, double size, Color color) {
    final down = _held.contains(key);
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: (_) => _press(key),
      onPointerUp: (_) => _release(key),
      onPointerCancel: (_) => _release(key),
      child: Container(
        width: size, height: size,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: color.withOpacity(down ? 0.95 : 0.72),
          border: Border.all(color: Colors.white70, width: 1.5),
        ),
        alignment: Alignment.center,
        child: Text(label, style: TextStyle(
            color: const Color(0xFF162033), fontSize: label.length > 2 ? 9 : 18, fontWeight: FontWeight.bold)),
      ),
    );
  }
}

class _MiniPainter extends CustomPainter {
  _MiniPainter({
    required this.kind, required this.score, required this.best, required this.extra,
    required this.level, required this.over, required this.paused, required this.message,
    required this.paddleX, required this.bx, required this.by, required this.stuck,
    required this.bricks, required this.board, required this.curType, required this.curRot,
    required this.curX, required this.curY, required this.nextType, required this.colors,
    required this.shapes, required this.cell, required this.cols, required this.rows,
  });

  final String kind, message;
  final int score, best, extra, level, curType, curRot, curX, curY, nextType, cols, rows;
  final bool over, paused, stuck;
  final double paddleX, bx, by, cell;
  final List<List<int>> bricks;
  final List<int> board;
  final List<Color> colors;
  final List<List<List<int>>> shapes;

  @override
  void paint(Canvas canvas, Size size) {
    if (kind == 'breakout') {
      _paintBreakout(canvas, size);
    } else {
      _paintTetris(canvas, size);
    }
    if (paused || over) {
      canvas.drawRect(Offset.zero & size, Paint()..color = Colors.black.withOpacity(0.55));
      final tp = TextPainter(
        text: TextSpan(
          text: over ? 'GAME OVER\n按 A 重新开始' : 'PAUSED\n按 START 继续',
          style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.bold),
        ),
        textAlign: TextAlign.center,
        textDirection: ui.TextDirection.ltr,
      )..layout(maxWidth: size.width);
      tp.paint(canvas, Offset((size.width - tp.width) / 2, size.height / 2 - tp.height / 2));
    }
  }

  void _paintBreakout(Canvas canvas, Size size) {
    final bw = (size.width - 16) / 8;
    final bh = 18.0;
    for (final b in bricks) {
      if (b[2] == 0) continue;
      final r = Offset(8 + b[0] * bw, 28 + b[1] * (bh + 3));
      canvas.drawRRect(
        RRect.fromRectAndRadius(r & Size(bw - 2, bh), const Radius.circular(3)),
        Paint()..color = colors[b[3].clamp(0, colors.length - 1)],
      );
    }
    canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(paddleX, 360, 64, 10), const Radius.circular(5)),
      Paint()..color = const Color(0xFF4ECDC4),
    );
    canvas.drawCircle(Offset(bx, by), 5, Paint()..color = Colors.white);
    if (stuck) {
      final tp = TextPainter(
        text: const TextSpan(text: '按 A / Space 发球', style: TextStyle(color: Colors.white70, fontSize: 13)),
        textDirection: ui.TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset((size.width - tp.width) / 2, 300));
    }
  }

  void _paintTetris(Canvas canvas, Size size) {
    final ox = (size.width - cols * cell) / 2;
    final oy = 18.0;
    // 棋盘边界与网格
    canvas.drawRect(Rect.fromLTWH(ox - 2, oy - 2, cols * cell + 4, rows * cell + 4),
        Paint()..color = Colors.white12..style = PaintingStyle.stroke..strokeWidth = 1.5);
    final grid = Paint()..color = Colors.white10..strokeWidth = 0.5;
    for (int x = 0; x <= cols; x++) {
      canvas.drawLine(Offset(ox + x * cell, oy), Offset(ox + x * cell, oy + rows * cell), grid);
    }
    for (int y = 0; y <= rows; y++) {
      canvas.drawLine(Offset(ox, oy + y * cell), Offset(ox + cols * cell, oy + y * cell), grid);
    }
    void drawCell(int gx, int gy, int type) {
      if (type <= 0 || type >= colors.length || gy < 0 || gy >= rows) return;
      final r = Rect.fromLTWH(ox + gx * cell + 0.5, oy + gy * cell + 0.5, cell - 1.5, cell - 1.5);
      canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(2)), Paint()..color = colors[type]);
    }
    for (int y = 0; y < rows; y++) {
      for (int x = 0; x < cols; x++) {
        drawCell(x, y, board[y * cols + x]);
      }
    }
    // 当前块
    var m = shapes[(curType - 1).clamp(0, shapes.length - 1)];
    for (int r = 0; r < curRot % 4; r++) {
      final n = m.length;
      final out = List.generate(n, (_) => List<int>.filled(n, 0));
      for (int y = 0; y < n; y++) {
        for (int x = 0; x < n; x++) { out[x][n - 1 - y] = m[y][x]; }
      }
      m = out;
    }
    for (int y = 0; y < m.length; y++) {
      for (int x = 0; x < m[y].length; x++) {
        if (m[y][x] != 0) drawCell(curX + x, curY + y, curType);
      }
    }
    // 下一块预览
    final nt = TextPainter(
      text: const TextSpan(text: 'NEXT', style: TextStyle(color: Colors.white70, fontSize: 10)),
      textDirection: ui.TextDirection.ltr,
    )..layout();
    nt.paint(canvas, Offset(ox + cols * cell + 10, oy + 6));
    final nm = shapes[(nextType - 1).clamp(0, shapes.length - 1)];
    for (int y = 0; y < nm.length; y++) {
      for (int x = 0; x < nm[y].length; x++) {
        if (nm[y][x] == 0) continue;
        final r = Rect.fromLTWH(ox + cols * cell + 10 + x * (cell - 2),
            oy + 24 + y * (cell - 2), cell - 3, cell - 3);
        canvas.drawRect(r, Paint()..color = colors[nextType]);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _MiniPainter old) => true;
}
