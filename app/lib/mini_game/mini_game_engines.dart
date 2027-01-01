import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import 'mini_game_sfx.dart';

/// 内置原创街机引擎：零 ROM / 零第三方素材，4 款益智玩法共用同一套输入与存档接口。
abstract class MiniEngine {
  String get kind;
  String get title;
  String get hint;
  int score = 0;
  int best = 0;
  int extra = 0;
  int level = 1;
  bool over = false;
  bool paused = false;
  String message = '';
  void reset();
  void press(String key);
  void release(String key);
  void step(double dt);
  Map<String, dynamic> snapshot();
  void restore(Map<String, dynamic> d);
  CustomPainter painter();
}

final List<Color> miniColors = const [
  Color(0x00FFFFFF),
  Color(0xFF4ECDC4), // I
  Color(0xFFFFD24A), // O
  Color(0xFFC792EA), // T
  Color(0xFF7CFC9B), // S
  Color(0xFFFF6E6E), // Z
  Color(0xFF64B5F6), // J
  Color(0xFFFFB74D), // L
];

// ============================================================
// 🕹 打砖块：6 种关卡图形 + 道具砖多球分裂 + 慢球快挡板
// ============================================================
class MiniBall {
  MiniBall(this.x, this.y, this.vx, this.vy, [this.stuck = false]);
  double x, y, vx, vy;
  bool stuck;
}

class BreakoutEngine extends MiniEngine {
  @override
  String get kind => 'breakout';
  @override
  String get title => '打砖块';
  @override
  String get hint => '← → 移动 · A 发球 · B 加速 · 金砖分裂多球';

  static const double cw = 320;
  static const double ch = 400;
  static const double paddleW = 78;
  static const double paddleY = 362;
  double paddleX = 121;
  double paddleSpeed = 440; // 挡板显著加快，接球更容易
  double ballFactor = 0.85; // 球速系数（可调）
  final List<MiniBall> balls = [];
  List<List<int>> bricks = []; // [col,row,alive(1普通/2金砖),colorIdx]

  bool get stuck => balls.isNotEmpty && balls.every((b) => b.stuck);

  BreakoutEngine() {
    reset();
  }

  @override
  void reset() {
    score = 0;
    extra = 3;
    level = 1;
    over = false;
    paused = false;
    message = '';
    paddleX = (cw - paddleW) / 2;
    balls.clear();
    balls.add(MiniBall(cw / 2, paddleY - 8, 95, -135, true));
    _makeBricks();
  }

  void _makeBricks() {
    bricks = [];
    final pattern = (level - 1) % 6;
    for (int r = 0; r < 6; r++) {
      for (int c = 0; c < 8; c++) {
        bool on = true;
        switch (pattern) {
          case 0: // 经典满阵
            on = r < 5;
            break;
          case 1: // 金字塔
            on = c >= r && c < 8 - r;
            break;
          case 2: // 棋盘
            on = (r + c) % 2 == 0;
            break;
          case 3: // V 字
            on = c == r || c == 7 - r;
            break;
          case 4: // 钻石
            on = (r - 2.5).abs() + (c - 3.5).abs() <= 3.2;
            break;
          case 5: // 双通道（球易进内部触发分裂）
            on = c != 3 && c != 4;
            break;
        }
        if (!on) continue;
        final gold = (r == 0 && (c == 1 || c == 6)) || (pattern == 5 && r == 2 && (c == 2 || c == 5));
        bricks.add([c, r, gold ? 2 : 1, gold ? 2 : ((r + c) % 5) + 1]);
      }
    }
  }

  void _launch() {
    for (final b in balls) {
      if (b.stuck) {
        b.stuck = false;
        b.vx = 95 * ballFactor;
        b.vy = -135 * ballFactor;
      }
    }
  }

  @override
  void press(String key) {
    _held.add(key);
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'up' || key == 'start')) { reset(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (stuck && (key == 'a' || key == 'up')) _launch();
  }

  @override
  void release(String key) => _held.remove(key);

  @override
  void step(double dt) {
    if (paused || over) return;
    // 左右移动
    if (_held.contains('left')) paddleX = (paddleX - paddleSpeed * dt).clamp(0.0, cw - paddleW);
    if (_held.contains('right')) paddleX = (paddleX + paddleSpeed * dt).clamp(0.0, cw - paddleW);
    final boost = _held.contains('b') ? 1.45 : 1.0;
    final bw = (cw - 16) / 8;
    const bh = 18.0;
    for (final ball in List<MiniBall>.from(balls)) {
      if (ball.stuck) {
        ball.x = paddleX + paddleW / 2;
        ball.y = paddleY - 8;
        continue;
      }
      ball.x += ball.vx * dt * boost * ballFactor;
      ball.y += ball.vy * dt * boost * ballFactor;
      if (ball.x < 5) { ball.x = 5; ball.vx = ball.vx.abs(); }
      if (ball.x > cw - 5) { ball.x = cw - 5; ball.vx = -ball.vx.abs(); }
      if (ball.y < 5) { ball.y = 5; ball.vy = ball.vy.abs(); }
      // 挡板
      if (ball.vy > 0 && ball.y >= paddleY - 5 && ball.y <= paddleY + 12 &&
          ball.x >= paddleX - 4 && ball.x <= paddleX + paddleW + 4) {
        ball.y = paddleY - 6;
        final hit = ((ball.x - paddleX) / paddleW - 0.5).clamp(-0.5, 0.5);
        final spd = math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy).clamp(90.0, 220.0);
        final ang = hit * 1.2;
        ball.vx = spd * math.sin(ang);
        ball.vy = -spd * math.cos(ang);
        MiniSfx.I.play('paddle');
      }
      // 砖块
      for (final b in bricks) {
        if (b[2] == 0) continue;
        final rx = 8 + b[0] * bw;
        final ry = 28 + b[1] * (bh + 3);
        if (ball.x + 5 > rx && ball.x - 5 < rx + bw && ball.y + 5 > ry && ball.y - 5 < ry + bh) {
          b[2] = 0;
          ball.vy = -ball.vy;
          score += b[3] == 2 ? 30 : 10;
          // 金砖分裂多球（最多 6 个，方便打穿最里层快速过关）
          if (b[3] == 2 && balls.length < 6) {
            balls.add(MiniBall(ball.x, ball.y, ball.vx.abs() + 40, ball.vy));
            balls.add(MiniBall(ball.x, ball.y, -ball.vx.abs() - 40, ball.vy));
            message = '✨ 多球分裂！';
            MiniSfx.I.play('gold');
          } else {
            MiniSfx.I.play('brick');
          }
          break;
        }
      }
      if (ball.y > ch + 10) balls.remove(ball);
    }
    if (balls.isEmpty) {
      extra -= 1;
      if (extra <= 0) {
        over = true;
        message = '游戏结束 · 按 A 重新开始';
        MiniSfx.I.play('lose');
      } else {
        balls.add(MiniBall(paddleX + paddleW / 2, paddleY - 8, 95, -135, true));
        message = '剩余生命 $extra · 按 A 发球';
      }
    }
    if (bricks.isNotEmpty && bricks.every((b) => b[2] == 0)) {
      level += 1;
      _makeBricks();
      final nb = balls.isEmpty ? MiniBall(paddleX + paddleW / 2, paddleY - 8, 95, -135, true) : balls.first;
      balls
        ..clear()
        ..add(nb);
      nb.stuck = true;
      message = '🎉 过关！第 $level 关';
      MiniSfx.I.play('clear');
    }
  }

  final Set<String> _held = {};

  @override
  Map<String, dynamic> snapshot() => {
        'score': score,
        'extra': extra,
        'level': level,
        'paddleX': paddleX,
        'balls': balls.map((b) => [b.x, b.y, b.vx, b.vy, b.stuck ? 1 : 0]).toList(),
        'bricks': bricks,
      };

  @override
  void restore(Map<String, dynamic> d) {
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 3;
    level = (d['level'] as num?)?.toInt() ?? 1;
    paddleX = (d['paddleX'] as num?)?.toDouble() ?? 121;
    balls.clear();
    final rawBalls = d['balls'] as List<dynamic>?;
    if (rawBalls != null && rawBalls.isNotEmpty) {
      for (final e in rawBalls) {
        final a = (e as List<dynamic>).map((v) => (v as num).toDouble()).toList();
        if (a.length >= 5) balls.add(MiniBall(a[0], a[1], a[2], a[3], a[4] == 1));
      }
    } else {
      balls.add(MiniBall(cw / 2, paddleY - 8, 95, -135, true));
    }
    final raw = d['bricks'] as List<dynamic>?;
    bricks = raw != null && raw.isNotEmpty
        ? raw.map((e) => (e as List<dynamic>).map((v) => (v as num).toInt()).toList()).toList()
        : _makeBricksAndReturn();
    over = false;
    paused = true;
    message = '已读档 · 按 START 继续';
  }

  List<List<int>> _makeBricksAndReturn() {
    _makeBricks();
    return bricks;
  }

  @override
  CustomPainter painter() => _BreakoutPainter(this);
}

class _BreakoutPainter extends CustomPainter {
  _BreakoutPainter(this.e);
  final BreakoutEngine e;
  @override
  void paint(Canvas canvas, Size size) {
    const bh = 18.0;
    final bw = (size.width - 16) / 8;
    for (final b in e.bricks) {
      if (b[2] == 0) continue;
      final r = Offset(8 + b[0] * bw, 28 + b[1] * (bh + 3));
      final col = b[3] == 2 ? const Color(0xFFFFD24A) : miniColors[(b[3] % 8).clamp(1, 7)];
      canvas.drawRRect(
        RRect.fromRectAndRadius(r & Size(bw - 2, bh), const Radius.circular(3)),
        Paint()..color = col,
      );
      if (b[3] == 2) {
        canvas.drawCircle(r + Offset(bw / 2 - 1, bh / 2), 3,
            Paint()..color = Colors.white.withOpacity(0.85));
      }
    }
    canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(e.paddleX, BreakoutEngine.paddleY, BreakoutEngine.paddleW, 10),
          const Radius.circular(5)),
      Paint()..color = const Color(0xFF4ECDC4),
    );
    for (final ball in e.balls) {
      canvas.drawCircle(Offset(ball.x, ball.y), 5, Paint()..color = Colors.white);
    }
    if (e.stuck) {
      final tp = TextPainter(
        text: const TextSpan(text: '按 A / Space 发球', style: TextStyle(color: Colors.white70, fontSize: 13)),
        textDirection: ui.TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset((size.width - tp.width) / 2, 300));
    }
    _paintOverlay(canvas, size, e.over, e.paused, e.message);
  }
  @override
  bool shouldRepaint(covariant _BreakoutPainter old) => true;
}

// ============================================================
// 🟦 俄罗斯方块：落点投影 + DAS/ARR 手感 + 按 A 重开
// ============================================================
class TetrisEngine extends MiniEngine {
  @override
  String get kind => 'tetris';
  @override
  String get title => '俄罗斯方块';
  @override
  String get hint => '← → 移动 · A 旋转 · C 速降 · B 加速 · 结束后按 A 重开';

  static const int cols = 10;
  static const int rows = 20;
  static const double cell = 16;
  static const List<List<List<int>>> shapes = [
    [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    [[1, 1], [1, 1]],
    [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
    [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    [[0, 0, 1], [1, 1, 1], [0, 0, 0]],
  ];
  List<int> board = List<int>.filled(cols * rows, 0);
  int curType = 1, curRot = 0, curX = 3, curY = 0, nextType = 2;
  double dropAcc = 0;
  double dasDelay = 0.18; // 长按后开始连续横移的延迟
  double dasRepeat = 0.085; // 连续横移间隔（不再一按就冲到边）
  int _dasDir = 0;
  double _dasAcc = 0;
  double _dasRepeatAcc = 0;
  final Set<String> _held = {};

  TetrisEngine() { reset(); }

  @override
  void reset() {
    score = 0; extra = 0; level = 1; over = false; paused = false; message = '';
    board = List<int>.filled(cols * rows, 0);
    final rnd = math.Random();
    curType = 1 + rnd.nextInt(7);
    nextType = 1 + rnd.nextInt(7);
    curRot = 0; curX = 3; curY = 0; dropAcc = 0;
    _dasDir = 0; _dasAcc = 0; _dasRepeatAcc = 0;
  }

  List<List<int>> shapeCells(int type, int rot) {
    var m = shapes[(type - 1).clamp(0, shapes.length - 1)];
    for (int r = 0; r < rot % 4; r++) {
      final n = m.length;
      final out = List.generate(n, (_) => List<int>.filled(n, 0));
      for (int y = 0; y < n; y++) {
        for (int x = 0; x < n; x++) { out[x][n - 1 - y] = m[y][x]; }
      }
      m = out;
    }
    return m;
  }

  bool fits(int type, int rot, int ox, int oy) {
    final m = shapeCells(type, rot);
    for (int y = 0; y < m.length; y++) {
      for (int x = 0; x < m[y].length; x++) {
        if (m[y][x] == 0) continue;
        final gx = ox + x, gy = oy + y;
        if (gx < 0 || gx >= cols || gy >= rows) return false;
        if (gy >= 0 && board[gy * cols + gx] != 0) return false;
      }
    }
    return true;
  }

  int ghostY() {
    int gy = curY;
    while (fits(curType, curRot, curX, gy + 1)) gy++;
    return gy;
  }

  void _rotate() {
    final nextRot = (curRot + 1) % 4;
    for (final shift in [0, -1, 1, -2, 2]) {
      if (fits(curType, nextRot, curX + shift, curY)) {
        curRot = nextRot;
        curX += shift;
        MiniSfx.I.play('rotate');
        return;
      }
    }
  }

  void _move(int dx) {
    if (fits(curType, curRot, curX + dx, curY)) curX += dx;
  }

  void _merge() {
    final m = shapeCells(curType, curRot);
    for (int y = 0; y < m.length; y++) {
      for (int x = 0; x < m[y].length; x++) {
        if (m[y][x] == 0) continue;
        final gy = curY + y, gx = curX + x;
        if (gy >= 0 && gy < rows && gx >= 0 && gx < cols) board[gy * cols + gx] = curType;
      }
    }
    int cleared = 0;
    for (int y = rows - 1; y >= 0; y--) {
      bool full = true;
      for (int x = 0; x < cols; x++) {
        if (board[y * cols + x] == 0) { full = false; break; }
      }
      if (full) {
        cleared++;
        for (int yy = y; yy > 0; yy--) {
          for (int x = 0; x < cols; x++) board[yy * cols + x] = board[(yy - 1) * cols + x];
        }
        for (int x = 0; x < cols; x++) board[x] = 0;
        y++;
      }
    }
    if (cleared > 0) {
      extra += cleared;
      score += [0, 100, 300, 500, 800][cleared.clamp(0, 4)] * level;
      level = 1 + extra ~/ 10;
      message = cleared == 4 ? '四连消！' : '消除 $cleared 行';
      MiniSfx.I.play('clear');
    } else {
      MiniSfx.I.play('drop');
    }
    curType = nextType;
    nextType = 1 + math.Random().nextInt(7);
    curRot = 0; curX = 3; curY = 0; dropAcc = 0;
    if (!fits(curType, curRot, curX, curY)) {
      over = true;
      message = '游戏结束 · 按 A 重新开始';
      MiniSfx.I.play('lose');
    }
  }

  void _hardDrop() {
    while (fits(curType, curRot, curX, curY + 1)) curY++;
    _merge();
  }

  @override
  void press(String key) {
    _held.add(key);
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'start')) { reset(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (key == 'left') { _move(-1); _dasDir = -1; _dasAcc = 0; _dasRepeatAcc = 0; }
    if (key == 'right') { _move(1); _dasDir = 1; _dasAcc = 0; _dasRepeatAcc = 0; }
    if (key == 'a' || key == 'up') _rotate();
    if (key == 'b' || key == 'c') _hardDrop();
  }

  @override
  void release(String key) {
    _held.remove(key);
    if ((key == 'left' && _dasDir == -1) || (key == 'right' && _dasDir == 1)) {
      if (!_held.contains('left') && !_held.contains('right')) _dasDir = 0;
    }
  }

  @override
  void step(double dt) {
    if (paused || over) return;
    // DAS / ARR：按一下只移动一格，按住超过延迟后匀速连移
    if (_dasDir != 0 && (_held.contains(_dasDir < 0 ? 'left' : 'right'))) {
      _dasAcc += dt;
      if (_dasAcc >= dasDelay) {
        _dasRepeatAcc += dt;
        while (_dasRepeatAcc >= dasRepeat) {
          _dasRepeatAcc -= dasRepeat;
          _move(_dasDir);
        }
      }
    }
    final interval = math.max(0.10, 0.72 - (level - 1) * 0.05);
    dropAcc += dt * (_held.contains('x') || _held.contains('down') ? 7.0 : 1.0);
    if (dropAcc >= interval) {
      dropAcc = 0;
      if (fits(curType, curRot, curX, curY + 1)) curY++;
      else _merge();
    }
  }

  @override
  Map<String, dynamic> snapshot() => {
        'score': score, 'extra': extra, 'level': level,
        'board': board, 'curType': curType, 'curRot': curRot,
        'curX': curX, 'curY': curY, 'nextType': nextType,
      };

  @override
  void restore(Map<String, dynamic> d) {
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 0;
    level = (d['level'] as num?)?.toInt() ?? 1;
    final raw = d['board'] as List<dynamic>?;
    board = raw != null && raw.length == cols * rows
        ? raw.map((v) => (v as num).toInt()).toList()
        : List<int>.filled(cols * rows, 0);
    curType = (d['curType'] as num?)?.toInt() ?? 1;
    curRot = (d['curRot'] as num?)?.toInt() ?? 0;
    curX = (d['curX'] as num?)?.toInt() ?? 3;
    curY = (d['curY'] as num?)?.toInt() ?? 0;
    nextType = (d['nextType'] as num?)?.toInt() ?? 2;
    over = false; paused = true;
    message = '已读档 · 按 START 继续';
  }

  @override
  CustomPainter painter() => _TetrisPainter(this);
}

class _TetrisPainter extends CustomPainter {
  _TetrisPainter(this.e);
  final TetrisEngine e;
  @override
  void paint(Canvas canvas, Size size) {
    final ox = (size.width - TetrisEngine.cols * TetrisEngine.cell) / 2;
    final oy = 18.0;
    canvas.drawRect(
      Rect.fromLTWH(ox - 2, oy - 2, TetrisEngine.cols * TetrisEngine.cell + 4, TetrisEngine.rows * TetrisEngine.cell + 4),
      Paint()..color = Colors.white12..style = PaintingStyle.stroke..strokeWidth = 1.5,
    );
    final grid = Paint()..color = Colors.white10..strokeWidth = 0.5;
    for (int x = 0; x <= TetrisEngine.cols; x++) {
      canvas.drawLine(Offset(ox + x * TetrisEngine.cell, oy),
          Offset(ox + x * TetrisEngine.cell, oy + TetrisEngine.rows * TetrisEngine.cell), grid);
    }
    for (int y = 0; y <= TetrisEngine.rows; y++) {
      canvas.drawLine(Offset(ox, oy + y * TetrisEngine.cell),
          Offset(ox + TetrisEngine.cols * TetrisEngine.cell, oy + y * TetrisEngine.cell), grid);
    }
    void drawCell(int gx, int gy, int type, {double alpha = 1, bool outline = false}) {
      if (type <= 0 || type >= miniColors.length || gy < 0 || gy >= TetrisEngine.rows) return;
      final r = Rect.fromLTWH(ox + gx * TetrisEngine.cell + 0.5, oy + gy * TetrisEngine.cell + 0.5,
          TetrisEngine.cell - 1.5, TetrisEngine.cell - 1.5);
      if (outline) {
        canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(2)),
          Paint()..color = miniColors[type].withOpacity(alpha)..style = PaintingStyle.stroke..strokeWidth = 1.5);
      } else {
        canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(2)),
          Paint()..color = miniColors[type].withOpacity(alpha));
      }
    }
    for (int y = 0; y < TetrisEngine.rows; y++) {
      for (int x = 0; x < TetrisEngine.cols; x++) drawCell(x, y, e.board[y * TetrisEngine.cols + x]);
    }
    // 落点投影：虚线轮廓显示当前方块会落到哪一行
    final gy = e.ghostY();
    if (gy != e.curY) {
      final m = e.shapeCells(e.curType, e.curRot);
      for (int y = 0; y < m.length; y++) {
        for (int x = 0; x < m[y].length; x++) {
          if (m[y][x] != 0) drawCell(e.curX + x, gy + y, e.curType, alpha: 0.55, outline: true);
        }
      }
    }
    final m = e.shapeCells(e.curType, e.curRot);
    for (int y = 0; y < m.length; y++) {
      for (int x = 0; x < m[y].length; x++) {
        if (m[y][x] != 0) drawCell(e.curX + x, e.curY + y, e.curType);
      }
    }
    final nt = TextPainter(
      text: const TextSpan(text: 'NEXT', style: TextStyle(color: Colors.white70, fontSize: 10)),
      textDirection: ui.TextDirection.ltr,
    )..layout();
    nt.paint(canvas, Offset(ox + TetrisEngine.cols * TetrisEngine.cell + 10, oy + 6));
    final nm = e.shapeCells(e.nextType, 0);
    for (int y = 0; y < nm.length; y++) {
      for (int x = 0; x < nm[y].length; x++) {
        if (nm[y][x] == 0) continue;
        final r = Rect.fromLTWH(ox + TetrisEngine.cols * TetrisEngine.cell + 10 + x * (TetrisEngine.cell - 2),
            oy + 24 + y * (TetrisEngine.cell - 2), TetrisEngine.cell - 3, TetrisEngine.cell - 3);
        canvas.drawRect(r, Paint()..color = miniColors[e.nextType]);
      }
    }
    _paintOverlay(canvas, size, e.over, e.paused, e.message);
  }
  @override
  bool shouldRepaint(covariant _TetrisPainter old) => true;
}

// ============================================================
// 🐍 贪吃蛇
// ============================================================
class SnakeEngine extends MiniEngine {
  @override
  String get kind => 'snake';
  @override
  String get title => '贪吃蛇';
  @override
  String get hint => '十字键转向 · A 暂停/重开 · 吃食物变长加分';

  static const int grid = 20;
  static const double cell = 16;
  List<List<int>> snake = [[10, 10], [9, 10], [8, 10]];
  List<int> dir = [1, 0];
  List<int> nextDir = [1, 0];
  List<int> food = [15, 10];
  double acc = 0;
  final _rnd = math.Random();

  SnakeEngine() { reset(); }

  void _newFood() {
    for (int i = 0; i < 200; i++) {
      final p = [_rnd.nextInt(grid), _rnd.nextInt(grid)];
      if (!snake.any((s) => s[0] == p[0] && s[1] == p[1])) { food = p; return; }
    }
  }

  @override
  void reset() {
    score = 0; extra = 3; level = 1; over = false; paused = false; message = '';
    snake = [[10, 10], [9, 10], [8, 10]];
    dir = [1, 0]; nextDir = [1, 0]; acc = 0;
    _newFood();
  }

  @override
  void press(String key) {
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'start')) { reset(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (key == 'left' && dir[0] != 1) nextDir = [-1, 0];
    if (key == 'right' && dir[0] != -1) nextDir = [1, 0];
    if (key == 'up' && dir[1] != 1) nextDir = [0, -1];
    if (key == 'down' && dir[1] != -1) nextDir = [0, 1];
  }

  @override
  void release(String key) {}

  @override
  void step(double dt) {
    if (paused || over) return;
    acc += dt;
    final interval = math.max(0.07, 0.18 - (level - 1) * 0.01);
    if (acc < interval) return;
    acc = 0;
    dir = nextDir;
    final head = [snake.first[0] + dir[0], snake.first[1] + dir[1]];
    if (head[0] < 0 || head[0] >= grid || head[1] < 0 || head[1] >= grid ||
        snake.any((s) => s[0] == head[0] && s[1] == head[1])) {
      over = true;
      message = '游戏结束 · 按 A 重新开始';
      MiniSfx.I.play('lose');
      return;
    }
    snake.insert(0, head);
    if (head[0] == food[0] && head[1] == food[1]) {
      score += 10;
      MiniSfx.I.play('eat');
      extra = snake.length - 3;
      level = 1 + extra ~/ 5;
      message = '🍎 +10';
      _newFood();
    } else {
      snake.removeLast();
    }
  }

  @override
  Map<String, dynamic> snapshot() => {
        'score': score, 'extra': extra, 'level': level,
        'snake': snake, 'dir': dir, 'nextDir': nextDir, 'food': food,
      };

  @override
  void restore(Map<String, dynamic> d) {
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 0;
    level = (d['level'] as num?)?.toInt() ?? 1;
    final raw = d['snake'] as List<dynamic>?;
    if (raw != null && raw.isNotEmpty) {
      snake = raw.map((e) => (e as List<dynamic>).map((v) => (v as num).toInt()).toList()).toList();
    }
    final rd = d['dir'] as List<dynamic>?;
    if (rd != null && rd.length == 2) dir = rd.map((v) => (v as num).toInt()).toList();
    final rnd = d['nextDir'] as List<dynamic>?;
    if (rnd != null && rnd.length == 2) nextDir = rnd.map((v) => (v as num).toInt()).toList();
    final rf = d['food'] as List<dynamic>?;
    if (rf != null && rf.length == 2) food = rf.map((v) => (v as num).toInt()).toList();
    over = false; paused = true; message = '已读档 · 按 START 继续';
  }

  @override
  CustomPainter painter() => _SnakePainter(this);
}

class _SnakePainter extends CustomPainter {
  _SnakePainter(this.e);
  final SnakeEngine e;
  @override
  void paint(Canvas canvas, Size size) {
    final ox = (size.width - SnakeEngine.grid * SnakeEngine.cell) / 2;
    final oy = (size.height - SnakeEngine.grid * SnakeEngine.cell) / 2;
    canvas.drawRect(
      Rect.fromLTWH(ox - 2, oy - 2, SnakeEngine.grid * SnakeEngine.cell + 4, SnakeEngine.grid * SnakeEngine.cell + 4),
      Paint()..color = Colors.white12..style = PaintingStyle.stroke..strokeWidth = 1.5,
    );
    final grid = Paint()..color = Colors.white10..strokeWidth = 0.5;
    for (int i = 0; i <= SnakeEngine.grid; i++) {
      canvas.drawLine(Offset(ox + i * SnakeEngine.cell, oy),
          Offset(ox + i * SnakeEngine.cell, oy + SnakeEngine.grid * SnakeEngine.cell), grid);
      canvas.drawLine(Offset(ox, oy + i * SnakeEngine.cell),
          Offset(ox + SnakeEngine.grid * SnakeEngine.cell, oy + i * SnakeEngine.cell), grid);
    }
    canvas.drawCircle(
      Offset(ox + e.food[0] * SnakeEngine.cell + 8, oy + e.food[1] * SnakeEngine.cell + 8),
      6, Paint()..color = const Color(0xFFFF6E6E),
    );
    for (int i = 0; i < e.snake.length; i++) {
      final s = e.snake[i];
      final r = Rect.fromLTWH(ox + s[0] * SnakeEngine.cell + 1, oy + s[1] * SnakeEngine.cell + 1,
          SnakeEngine.cell - 2, SnakeEngine.cell - 2);
      canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(3)),
        Paint()..color = i == 0 ? const Color(0xFF7CFC9B) : const Color(0xFF4ECDC4).withOpacity(0.85));
    }
    _paintOverlay(canvas, size, e.over, e.paused, e.message);
  }
  @override
  bool shouldRepaint(covariant _SnakePainter old) => true;
}

// ============================================================
// 🔢 2048
// ============================================================
class Game2048Engine extends MiniEngine {
  @override
  String get kind => '2048';
  @override
  String get title => '2048';
  @override
  String get hint => '十字键滑动合并 · A 重新开始 · 合成 2048 获胜';

  static const int n = 4;
  List<int> tiles = List<int>.filled(n * n, 0);
  final _rnd = math.Random();

  Game2048Engine() { reset(); }

  void _spawn() {
    final empty = <int>[];
    for (int i = 0; i < tiles.length; i++) if (tiles[i] == 0) empty.add(i);
    if (empty.isEmpty) return;
    tiles[empty[_rnd.nextInt(empty.length)]] = _rnd.nextDouble() < 0.9 ? 2 : 4;
  }

  bool _canMove() {
    for (int y = 0; y < n; y++) {
      for (int x = 0; x < n; x++) {
        final v = tiles[y * n + x];
        if (v == 0) return true;
        if (x + 1 < n && tiles[y * n + x + 1] == v) return true;
        if (y + 1 < n && tiles[(y + 1) * n + x] == v) return true;
      }
    }
    return false;
  }

  @override
  void reset() {
    score = 0; extra = 0; level = 1; over = false; paused = false; message = '';
    tiles = List<int>.filled(n * n, 0);
    _spawn(); _spawn();
  }

  int _slide(List<int> line, int scoreAdd) {
    final compact = line.where((v) => v != 0).toList();
    final out = <int>[];
    for (int i = 0; i < compact.length; i++) {
      if (i + 1 < compact.length && compact[i] == compact[i + 1]) {
        final v = compact[i] * 2;
        out.add(v);
        scoreAdd += v;
        extra = math.max(extra, v);
        i++;
      } else {
        out.add(compact[i]);
      }
    }
    while (out.length < n) out.add(0);
    for (int i = 0; i < n; i++) line[i] = out[i];
    return scoreAdd;
  }

  void _move(String dir) {
    int gained = 0;
    for (int i = 0; i < n; i++) {
      final line = <int>[];
      for (int j = 0; j < n; j++) {
        if (dir == 'left') line.add(tiles[i * n + j]);
        if (dir == 'right') line.add(tiles[i * n + (n - 1 - j)]);
        if (dir == 'up') line.add(tiles[j * n + i]);
        if (dir == 'down') line.add(tiles[(n - 1 - j) * n + i]);
      }
      gained += _slide(line, 0);
      for (int j = 0; j < n; j++) {
        if (dir == 'left') tiles[i * n + j] = line[j];
        if (dir == 'right') tiles[i * n + (n - 1 - j)] = line[j];
        if (dir == 'up') tiles[j * n + i] = line[j];
        if (dir == 'down') tiles[(n - 1 - j) * n + i] = line[j];
      }
    }
    if (gained > 0) {
      score += gained;
      message = '+$gained';
      MiniSfx.I.play('merge');
      _spawn();
      if (!_canMove()) {
        over = true;
        message = '无路可走 · 按 A 重新开始';
        MiniSfx.I.play('lose');
      }
    }
  }

  @override
  void press(String key) {
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'start')) { reset(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (key == 'left' || key == 'right' || key == 'up' || key == 'down') _move(key);
  }

  @override
  void release(String key) {}
  @override
  void step(double dt) {}

  @override
  Map<String, dynamic> snapshot() => {
        'score': score, 'extra': extra, 'level': level, 'tiles': tiles,
      };

  @override
  void restore(Map<String, dynamic> d) {
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 0;
    final raw = d['tiles'] as List<dynamic>?;
    tiles = raw != null && raw.length == n * n
        ? raw.map((v) => (v as num).toInt()).toList()
        : List<int>.filled(n * n, 0);
    over = !_canMove();
    paused = true;
    message = '已读档 · 按 START 继续';
  }

  @override
  CustomPainter painter() => _2048Painter(this);
}

class _2048Painter extends CustomPainter {
  _2048Painter(this.e);
  final Game2048Engine e;
  @override
  void paint(Canvas canvas, Size size) {
    final pad = 16.0;
    final gap = 6.0;
    final cell = (size.width - pad * 2 - gap * 3) / 4;
    final oy = 40.0;
    canvas.drawRRect(
      RRect.fromRectAndRadius(Rect.fromLTWH(pad - 6, oy - 6, cell * 4 + gap * 3 + 12, cell * 4 + gap * 3 + 12),
          const Radius.circular(10)),
      Paint()..color = const Color(0xFF2A2A44),
    );
    for (int y = 0; y < 4; y++) {
      for (int x = 0; x < 4; x++) {
        final v = e.tiles[y * 4 + x];
        final r = Rect.fromLTWH(pad + x * (cell + gap), oy + y * (cell + gap), cell, cell);
        final col = switch (v) {
          0 => const Color(0xFF1E1E36),
          2 => const Color(0xFFEEE4DA),
          4 => const Color(0xFFEDE0C8),
          8 => const Color(0xFFF2B179),
          16 => const Color(0xFFF59563),
          32 => const Color(0xFFF67C5F),
          64 => const Color(0xFFF65E3B),
          128 => const Color(0xFFEDCF72),
          256 => const Color(0xFFEDCC61),
          512 => const Color(0xFFEDC850),
          _ => const Color(0xFFEDC22E),
        };
        canvas.drawRRect(RRect.fromRectAndRadius(r, const Radius.circular(6)), Paint()..color = col);
        if (v > 0) {
          final tp = TextPainter(
            text: TextSpan(text: '$v', style: TextStyle(
              color: v <= 4 ? const Color(0xFF3A3A50) : Colors.white,
              fontSize: v >= 1024 ? 20 : 26, fontWeight: FontWeight.bold)),
            textAlign: TextAlign.center, textDirection: ui.TextDirection.ltr,
          )..layout(maxWidth: cell);
          tp.paint(canvas, r.center - Offset(tp.width / 2, tp.height / 2));
        }
      }
    }
    _paintOverlay(canvas, size, e.over, e.paused, e.message);
  }
  @override
  bool shouldRepaint(covariant _2048Painter old) => true;
}

void _paintOverlay(Canvas canvas, Size size, bool over, bool paused, String message) {
  if (!over && !paused) return;
  canvas.drawRect(Offset.zero & size, Paint()..color = Colors.black.withOpacity(0.55));
  final tp = TextPainter(
    text: TextSpan(
      text: over ? 'GAME OVER\n按 A 重新开始' : 'PAUSED\n按 START 继续',
      style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.bold),
    ),
    textAlign: TextAlign.center,
    textDirection: ui.TextDirection.ltr,
  )..layout(maxWidth: size.width);
  tp.paint(canvas, Offset((size.width - tp.width) / 2, size.height / 2 - tp.height / 2));
}

MiniEngine createMiniEngine(String kind) => switch (kind) {
      'tetris' => TetrisEngine(),
      'snake' => SnakeEngine(),
      '2048' => Game2048Engine(),
      _ => BreakoutEngine(),
    };
