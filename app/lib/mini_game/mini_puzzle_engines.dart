import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import 'mini_game_engines.dart';
import 'mini_game_sfx.dart';

/// 经典华容道（4×5 棋盘，横刀立马等 6 关）：把 2×2 曹操移到最下方中央出口。
class KlotskiEngine extends MiniEngine {
  @override
  String get kind => 'klotski';
  @override
  String get title => '华容道';
  @override
  String get hint => '点块选中 + 十字键滑动 · A 选中/下一关 · B 取消';

  static const int cols = 4;
  static const int rows = 5;
  static const double cell = 60;
  static const double ox = 40;
  static const double oy = 68;

  List<_KlotBlock> blocks = [];
  int selId = -1;
  int curX = 1, curY = 0; // 光标位置（未选中块时移动）

  // 6 个经典布局：[name, x, y, w, h]（曹操始终是 2×2 id=0）
  static const List<List<Object>> layouts = [
    ['横刀立马', [1,0,2,2], [0,0,1,2], [3,0,1,2], [1,2,2,1], [0,2,1,2], [3,2,1,2], [0,4,1,1], [1,3,1,1], [2,3,1,1], [3,4,1,1]],
    ['兵分三路', [1,0,2,2], [0,0,1,2], [3,0,1,2], [0,2,1,2], [3,2,1,2], [1,3,1,1], [2,3,1,1], [0,4,1,1], [3,4,1,1], [1,2,2,1]],
    ['齐头并进', [1,0,2,2], [0,0,1,2], [3,0,1,2], [0,2,1,2], [3,2,1,2], [1,2,1,1], [2,2,1,1], [1,3,1,1], [2,3,1,1], [0,4,1,1]],
    ['层层设防', [1,0,2,2], [0,0,1,2], [3,0,1,2], [0,2,1,1], [3,2,1,1], [1,2,2,1], [0,3,1,2], [3,3,1,2], [1,3,1,1], [2,3,1,1]],
    ['水泄不通', [1,0,2,2], [0,0,2,1], [2,0,2,1], [0,1,1,2], [3,1,1,2], [1,1,1,1], [2,1,1,1], [0,3,1,2], [3,3,1,2], [1,3,2,1]],
    ['小燕出巢', [1,0,2,2], [0,0,1,2], [3,0,1,2], [0,2,1,2], [3,2,1,2], [1,2,2,1], [1,3,1,1], [2,3,1,1], [0,4,1,1], [3,4,1,1]],
  ];

  static const List<String> names = ['曹操', '关羽', '张飞', '赵云', '马超', '黄忠', '卒', '卒', '卒', '卒'];
  static const List<Color> colors = [
    Color(0xFFFF8A65), Color(0xFF7CFC9B),
    Color(0xFF64B5F6), Color(0xFFBA68C8), Color(0xFFFFD24A), Color(0xFF4ECDC4),
    Color(0xFFB0BEC5), Color(0xFFB0BEC5), Color(0xFFB0BEC5), Color(0xFFB0BEC5),
  ];

  KlotskiEngine() { reset(); }

  @override
  void reset() {
    score = 0;
    extra = 0; // 步数
    over = false;
    paused = false;
    message = '';
    _buildLevel();
  }

  void _buildLevel() {
    final data = layouts[(level - 1) % layouts.length];
    blocks = <_KlotBlock>[];
    for (int i = 1; i < data.length; i++) {
      final a = data[i] as List<int>;
      blocks.add(_KlotBlock(i - 1, a[0], a[1], a[2], a[3]));
    }
    // 第 5 关布局有重叠时以简单横刀立马兜底
    if (!_validLayout()) {
      final fallback = layouts[0];
      blocks = <_KlotBlock>[];
      for (int i = 1; i < fallback.length; i++) {
        final a = fallback[i] as List<int>;
        blocks.add(_KlotBlock(i - 1, a[0], a[1], a[2], a[3]));
      }
    }
    extra = 0;
    selId = -1;
    curX = 1;
    curY = 0;
    message = '\${data[0]} · 把曹操移到最下方出口';
  }

  bool _validLayout() {
    final occ = List<bool>.filled(cols * rows, false);
    for (final b in blocks) {
      for (int dx = 0; dx < b.w; dx++) {
        for (int dy = 0; dy < b.h; dy++) {
          final x = b.x + dx, y = b.y + dy;
          if (x < 0 || x >= cols || y < 0 || y >= rows) return false;
          final i = y * cols + x;
          if (occ[i]) return false;
          occ[i] = true;
        }
      }
    }
    return true;
  }

  _KlotBlock? _blockAt(int x, int y) {
    for (final b in blocks) {
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b;
    }
    return null;
  }

  bool _canMove(_KlotBlock b, int dx, int dy) {
    final nx = b.x + dx, ny = b.y + dy;
    if (nx < 0 || ny < 0 || nx + b.w > cols || ny + b.h > rows) return false;
    for (final o in blocks) {
      if (o.id == b.id) continue;
      if (nx < o.x + o.w && nx + b.w > o.x && ny < o.y + o.h && ny + b.h > o.y) return false;
    }
    return true;
  }

  bool tryMove(_KlotBlock b, int dx, int dy) {
    if (!_canMove(b, dx, dy)) return false;
    b.x += dx;
    b.y += dy;
    extra += 1;
    score = math.max(score, 1000 - extra * 5);
    MiniSfx.I.play('move');
    final cao = blocks.first;
    if (cao.x == 1 && cao.y == rows - 2) {
      over = true;
      message = '🎉 过关！用了 \$extra 步 · 按 A 下一关';
      MiniSfx.I.play('clear');
    } else {
      message = '已走 \$extra 步';
    }
    return true;
  }

  /// 直接点棋盘格子：点已选块则滑动一格，否则改选新块
  void tapCell(int c, int r) {
    if (over) { _nextLevel(); return; }
    final b = _blockAt(c, r);
    if (b == null) return;
    if (selId == b.id) {
      final dx = c - curX, dy = r - curY;
      if (dx.abs() + dy.abs() == 1) {
        if (!tryMove(b, dx, dy)) MiniSfx.I.play('steel');
        return;
      }
    }
    selId = b.id;
    curX = c;
    curY = r;
    MiniSfx.I.play('click');
  }

  void _nextLevel() {
    level += 1;
    _buildLevel();
    over = false;
    MiniSfx.I.play('clear');
  }

  @override
  void press(String key) {
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'up' || key == 'start')) { _nextLevel(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    int dx = 0, dy = 0;
    if (key == 'left') dx = -1;
    if (key == 'right') dx = 1;
    if (key == 'up') dy = -1;
    if (key == 'down') dy = 1;
    if (dx != 0 || dy != 0) {
      if (selId >= 0) {
        final b = blocks.firstWhere((e) => e.id == selId, orElse: () => blocks.first);
        if (!tryMove(b, dx, dy)) MiniSfx.I.play('steel');
      } else {
        curX = (curX + dx).clamp(0, cols - 1);
        curY = (curY + dy).clamp(0, rows - 1);
      }
      return;
    }
    if (key == 'a') {
      if (selId >= 0) selId = -1;
      else {
        final b = _blockAt(curX, curY);
        if (b != null) { selId = b.id; MiniSfx.I.play('click'); }
      }
    }
    if (key == 'b') selId = -1;
  }

  @override
  void release(String key) {}

  @override
  void step(double dt) {}

  @override
  void onTapCell(int c, int r) => tapCell(c, r);

  @override
  Map<String, dynamic> snapshot() => {
        'level': level, 'score': score, 'extra': extra,
        'selId': selId, 'curX': curX, 'curY': curY,
        'blocks': blocks.map((b) => [b.id, b.x, b.y, b.w, b.h]).toList(),
      };

  @override
  void restore(Map<String, dynamic> d) {
    level = (d['level'] as num?)?.toInt() ?? 1;
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 0;
    selId = (d['selId'] as num?)?.toInt() ?? -1;
    curX = (d['curX'] as num?)?.toInt() ?? 1;
    curY = (d['curY'] as num?)?.toInt() ?? 0;
    final raw = d['blocks'] as List<dynamic>?;
    if (raw != null && raw.isNotEmpty) {
      blocks = raw.map((e) {
        final a = (e as List<dynamic>).map((v) => (v as num).toInt()).toList();
        return _KlotBlock(a[0], a[1], a[2], a[3], a[4]);
      }).toList();
    } else {
      _buildLevel();
    }
    over = false;
    paused = true;
    message = '已读档 · 按 START 继续';
  }

  @override
  CustomPainter painter() => _KlotskiPainter(this);
}

class _KlotBlock {
  _KlotBlock(this.id, this.x, this.y, this.w, this.h);
  final int id;
  int x, y;
  final int w, h;
}

class _KlotskiPainter extends CustomPainter {
  _KlotskiPainter(this.e);
  final KlotskiEngine e;

  @override
  void paint(Canvas canvas, Size size) {
    final bw = KlotskiEngine.cols * KlotskiEngine.cell;
    final bh = KlotskiEngine.rows * KlotskiEngine.cell;
    final ox = KlotskiEngine.ox, oy = KlotskiEngine.oy;
    canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(ox - 4, oy - 4, bw + 8, bh + 8), const Radius.circular(8)),
      Paint()..color = const Color(0x66162230),
    );
    for (int r = 0; r < KlotskiEngine.rows; r++) {
      for (int c = 0; c < KlotskiEngine.cols; c++) {
        canvas.drawRect(Rect.fromLTWH(ox + c * KlotskiEngine.cell, oy + r * KlotskiEngine.cell,
            KlotskiEngine.cell, KlotskiEngine.cell),
          Paint()..color = const Color(0x33FFFFFF)..style = PaintingStyle.stroke..strokeWidth = 0.6);
      }
    }
    // 出口箭头
    final ex = ox + KlotskiEngine.cell, ew = KlotskiEngine.cell * 2;
    canvas.drawRect(Rect.fromLTWH(ex, oy + bh + 2, ew, 5), Paint()..color = const Color(0xFFFF8A65));
    final labelStyle = const TextStyle(color: Color(0xFF162033), fontSize: 13, fontWeight: FontWeight.bold);
    for (final b in e.blocks) {
      final sel = b.id == e.selId;
      final r = Rect.fromLTWH(ox + b.x * KlotskiEngine.cell + 2, oy + b.y * KlotskiEngine.cell + 2,
          b.w * KlotskiEngine.cell - 4, b.h * KlotskiEngine.cell - 4);
      canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(6)),
        Paint()..color = KlotskiEngine.colors[b.id % KlotskiEngine.colors.length]);
      if (sel) {
        canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(6)),
          Paint()..style = PaintingStyle.stroke..color = Colors.white..strokeWidth = 2.5);
      }
      final tp = TextPainter(
        text: TextSpan(text: KlotskiEngine.names[b.id % KlotskiEngine.names.length], style: labelStyle),
        textDirection: ui.TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(r.center.dx - tp.width / 2, r.center.dy - tp.height / 2));
    }
    if (e.selId < 0) {
      canvas.drawRect(
        Rect.fromLTWH(ox + e.curX * KlotskiEngine.cell + 2, oy + e.curY * KlotskiEngine.cell + 2,
            KlotskiEngine.cell - 4, KlotskiEngine.cell - 4),
        Paint()..style = PaintingStyle.stroke..color = const Color(0xFFFFD24A)..strokeWidth = 2,
      );
    }
    _paintPuzzleOverlay(canvas, size, e.over, e.paused, e.message);
  }

  @override
  bool shouldRepaint(covariant _KlotskiPainter old) => true;
}

/// 经典推箱子（6 关）：十字键移动并推箱，B 撤销，A 重开/下一关。
class SokobanEngine extends MiniEngine {
  @override
  String get kind => 'sokoban';
  @override
  String get title => '推箱子';
  @override
  String get hint => '十字键推箱 · B 撤销 · A 重开/下一关';

  static const double tile = 28;
  static const List<List<String>> levels = [
    [
      '#######',
      '#  .  #',
      '#  \$  #',
      '#  @  #',
      '#######',
    ],
    [
      '########',
      '#  .   #',
      '#  \$   #',
      '#  @ \$ #',
      '#   .  #',
      '########',
    ],
    [
      '########',
      '#  . . #',
      '# \$\$   #',
      '#  @   #',
      '#  #   #',
      '########',
    ],
    [
      '#########',
      '#   #   #',
      '# \$ # . #',
      '#  \$@# . #',
      '#   #   #',
      '#########',
    ],
    [
      '#########',
      '# .  #  #',
      '# .\$ \$  #',
      '#  @#   #',
      '#   #   #',
      '#########',
    ],
    [
      '##########',
      '#  #  .  #',
      '# \$# \$ . #',
      '#  @  \$  #',
      '#  #  .  #',
      '##########',
    ],
  ];

  List<String> board = [];
  final List<List<int>> _history = [];

  SokobanEngine() { reset(); }

  @override
  void reset() {
    score = 0;
    extra = 0; // 步数
    over = false;
    paused = false;
    message = '';
    _loadLevel();
  }

  void _loadLevel() {
    board = List<String>.from(levels[(level - 1) % levels.length]);
    _history.clear();
    extra = 0;
    message = '第 \$level 关 · 把箱子全部推到目标点';
  }

  int _playerIndex() => board.expand((r) => r.split('')).toList().indexOf('@');
  int _goalCount() => board.join().split('').where((c) => c == '.' || c == '*' || c == '+').length;
  int _boxOnGoal() => board.join().split('').where((c) => c == '*').length;

  List<String> _chars() => board.expand((r) => r.split('')).toList();
  void _setChars(List<String> ch) {
    int k = 0;
    board = board.map((row) => List.generate(row.length, (_) => ch[k++]).join()).toList();
  }

  void _step(int dx, int dy) {
    if (over || paused) return;
    final cols = board.first.length;
    final rows = board.length;
    final ch = _chars();
    final p = ch.indexOf('@');
    if (p < 0) return;
    final px = p % cols, py = p ~/ cols;
    final nx = px + dx, ny = py + dy;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) return;
    final ni = ny * cols + nx;
    if (ch[ni] == '#') { MiniSfx.I.play('steel'); return; }
    _history.add([p, ni, ch[ni] == '\$' || ch[ni] == '*' ? 1 : 0]);
    if (ch[ni] == '\$' || ch[ni] == '*') {
      final bx = nx + dx, by = ny + dy;
      if (bx < 0 || by < 0 || bx >= cols || by >= rows) { _history.removeLast(); return; }
      final bi = by * cols + bx;
      if (ch[bi] == '#' || ch[bi] == '\$' || ch[bi] == '*') { _history.removeLast(); return; }
      ch[bi] = ch[bi] == '.' ? '*' : '\$';
      ch[ni] = ch[ni] == '*' ? '+' : '@';
      ch[p] = ' ';
      MiniSfx.I.play('drop');
    } else {
      ch[ni] = ch[ni] == '.' ? '+' : '@';
      ch[p] = ' ';
      MiniSfx.I.play('move');
    }
    _setChars(ch);
    extra += 1;
    if (_boxOnGoal() >= _goalCount()) {
      over = true;
      score = math.max(score, 1000 - extra * 5);
      message = '🎉 过关！用了 \$extra 步 · 按 A 下一关';
      MiniSfx.I.play('clear');
    } else {
      message = '已走 \$extra 步 · 归位 \$_boxOnGoal()/\$_goalCount()';
    }
  }

  void undo() {
    if (_history.isEmpty || over) return;
    final h = _history.removeLast();
    final p = h[0], ni = h[1], pushed = h[2] == 1;
    final cols = board.first.length;
    final ch = _chars();
    final px = p % cols, py = p ~/ cols;
    final nx = ni % cols, ny = ni ~/ cols;
    if (pushed) {
      final bx = nx + (nx - px), by = ny + (ny - py);
      final bi = by * cols + bx;
      ch[bi] = ch[bi] == '*' ? '.' : ' ';
      ch[ni] = ch[ni] == '+' ? '.' : ' ';
    } else {
      ch[ni] = ch[ni] == '+' ? '.' : ' ';
    }
    ch[p] = '@';
    _setChars(ch);
    extra = math.max(0, extra - 1);
    MiniSfx.I.play('rotate');
  }

  @override
  void press(String key) {
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'up' || key == 'start')) {
      level += 1; _loadLevel(); over = false; MiniSfx.I.play('clear'); return;
    }
    if (key == 'a') { if (over) return; reset(); return; }
    if (key == 'b') { undo(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (key == 'left') _step(-1, 0);
    if (key == 'right') _step(1, 0);
    if (key == 'up') _step(0, -1);
    if (key == 'down') _step(0, 1);
  }

  @override
  void release(String key) {}
  @override
  void step(double dt) {}

  @override
  Map<String, dynamic> snapshot() => {
        'level': level, 'score': score, 'extra': extra, 'board': board,
      };

  @override
  void restore(Map<String, dynamic> d) {
    level = (d['level'] as num?)?.toInt() ?? 1;
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 0;
    final raw = d['board'] as List<dynamic>?;
    board = raw != null && raw.isNotEmpty ? raw.map((e) => e.toString()).toList() : List<String>.from(levels[0]);
    _history.clear();
    over = false;
    paused = true;
    message = '已读档 · 按 START 继续';
  }

  @override
  CustomPainter painter() => _SokobanPainter(this);
}

class _SokobanPainter extends CustomPainter {
  _SokobanPainter(this.e);
  final SokobanEngine e;

  @override
  void paint(Canvas canvas, Size size) {
    if (e.board.isEmpty) return;
    final cols = e.board.first.length, rows = e.board.length;
    final t = math.min(SokobanEngine.tile, (size.width - 20) / cols);
    final ox = (size.width - cols * t) / 2;
    final oy = (size.height - rows * t) / 2;
    final wall = Paint()..color = const Color(0xFF58637A);
    final floor = Paint()..color = const Color(0xFF1E2740);
    for (int r = 0; r < rows; r++) {
      for (int c = 0; c < cols; c++) {
        final ch = e.board[r][c];
        final rect = Rect.fromLTWH(ox + c * t, oy + r * t, t, t);
        canvas.drawRect(rect, ch == '#' ? wall : floor);
        if (ch == '.' || ch == '*' || ch == '+') {
          canvas.drawCircle(Offset(rect.center.dx, rect.center.dy), t * 0.16,
            Paint()..color = const Color(0xFFFFD24A));
        }
        if (ch == '\$' || ch == '*') {
          canvas.drawRRect(
            RRect.fromRectAndRadius(rect.deflate(3), const Radius.circular(4)),
            Paint()..color = ch == '*' ? const Color(0xFF7CFC9B) : const Color(0xFFFFB74D),
          );
        }
        if (ch == '@' || ch == '+') {
          canvas.drawCircle(Offset(rect.center.dx, rect.center.dy), t * 0.32,
            Paint()..color = const Color(0xFF4ECDC4));
        }
      }
    }
    _paintPuzzleOverlay(canvas, size, e.over, e.paused, e.message);
  }

  @override
  bool shouldRepaint(covariant _SokobanPainter old) => true;
}

void _paintPuzzleOverlay(Canvas canvas, Size size, bool over, bool paused, String message) {
  if (!over && !paused) return;
  canvas.drawRect(Offset.zero & size, Paint()..color = Colors.black.withOpacity(0.55));
  final tp = TextPainter(
    text: TextSpan(
      text: over ? 'CLEAR!\n按 A 下一关' : 'PAUSED\n按 START 继续',
      style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.bold),
    ),
    textAlign: TextAlign.center,
    textDirection: ui.TextDirection.ltr,
  )..layout(maxWidth: size.width);
  tp.paint(canvas, Offset((size.width - tp.width) / 2, size.height / 2 - tp.height / 2));
}
