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
// 🕹 打砖块：数百个字母/图形小砖块 + 冲顶瞬间爆发多球连锁 + 长挡板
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
  String get hint => '∞ 命 · ← → 长挡板 · 打穿顶部爆发多球 · 图形逐关变难';

  static const double cw = 320;
  static const double ch = 400;
  static const int bcols = 24;
  static const int brows = 34; // 24×34 = 816 块小砖
  static const double bx0 = 10;
  static const double by0 = 24;
  static const double cellW = 12.5;
  static const double cellH = 8.4;
  static const double paddleW = 150; // 加长挡板，接球容错高
  static const double paddleY = 366;
  static const int maxBalls = 160;

  double paddleX = (cw - paddleW) / 2;
  double paddleSpeed = 520;
  double ballFactor = 0.85;
  final List<MiniBall> balls = [];
  List<int> alive = List<int>.filled(bcols * brows, 0);
  final List<int> _chain = [];
  bool _burstDone = false;
  double _burstCooldown = 0;
  double _autoLaunchAcc = 0;
  double _sfxAcc = 0;
  int _aliveCount = 0;
  int wave = 0; // 本关冲顶爆发的波次
  final Set<String> _held = {};

  int get totalBricks => bcols * brows;
  int get aliveBricks => _aliveCount;
  bool get burstDone => _burstDone;
  bool get stuck => balls.isNotEmpty && balls.every((b) => b.stuck);
  double get speedFactor => 1.0 + (level - 1).clamp(0, 30) * 0.012; // 每关只加 1.2% 球速

  static int idx(int c, int r) => r * bcols + c;
  static bool isBomb(int i) => (i % 37 == 0) || (i % 101 == 0);
  static int colorIdx(int i, int level) => (i * 7 + level * 3 + i ~/ bcols) % 8;
  static int glyphIdx(int i, int level) => (i * 11 + level * 5 + (i ~/ bcols) * 3) % 12;

  BreakoutEngine() {
    reset();
  }

  @override
  void reset() {
    score = 0;
    extra = 0; // 无限命：不扣命、不 game over
    level = 1;
    wave = 0;
    over = false;
    paused = false;
    message = '';
    paddleX = (cw - paddleW) / 2;
    balls.clear();
    balls.add(MiniBall(cw / 2, paddleY - 8, 105, -145, true));
    _autoLaunchAcc = 0;
    _makeBricks();
  }

  /// 12 种不同图形，难度由形状密度决定；每 12 关才升一档，缓慢加难，
  /// 且每种图形都留有通往顶部的缝隙/通道，保证能冲顶爆发。
  static const List<String> shapeNames = [
    '宽通道', '双塔', '菱形', 'V 字', '棋盘', '阶梯',
    '拱门', '十字', '蜂窝', '波浪', '漏斗', '密阵带缝',
  ];

  String get shapeName => shapeNames[(level - 1) % shapeNames.length];

  /// 直接切到指定关卡并生成对应图形（无限关，也便于测试各形状）
  void startLevel(int n) {
    level = n.clamp(1, 9999);
    _makeBricks();
    balls.clear();
    balls.add(MiniBall(paddleX + paddleW / 2, paddleY - 8, 105, -145, true));
    _autoLaunchAcc = 0;
    message = '第 $level 关 · 图形：$shapeName';
  }

  bool _brickAt(int r, int c, int pattern, int tier) {
    final x = (c - (bcols - 1) / 2) / (bcols / 2);
    final y = (r - (brows - 1) / 2) / (brows / 2);
    // 随关卡轮次极缓慢收窄通道（最多收窄 2 格），始终保持可冲顶
    final gap = (tier > 4 ? 2 : tier);
    switch (pattern) {
      case 0: // 宽通道（最易）
        return (c - 11 - gap).abs() > 2 && (r % 7) != 6;
      case 1: // 双塔
        return c <= 5 + gap || c >= bcols - 6 - gap;
      case 2: // 菱形
        return x.abs() + y.abs() <= 1.12 - tier * 0.02;
      case 3: // V 字 + 横缝
        return ((c - r * 0.7).abs() < 3 || (c - (bcols - 1 - r * 0.7)).abs() < 3) && (r % 6) != 5;
      case 4: // 棋盘
        return (r + c) % 2 == 0;
      case 5: // 阶梯（左右交错，留斜通道）
        return ((c + r) % 9) >= gap && ((c + r) % 9) < 8;
      case 6: // 拱门
        return !(c >= 9 - gap && c <= 14 + gap && r > 6);
      case 7: // 十字
        return (c - 11.5).abs() <= 3 + gap || (r - 16).abs() <= 3 + gap;
      case 8: // 蜂窝（错行 + 小孔）
        return ((c + (r.isOdd ? 1 : 0)) % 5) != 0 && (r % 8) != 7;
      case 9: // 波浪
        return ((r - 10 - 5 * math.sin(c * 0.6)).abs() > 3 - gap * 0.4);
      case 10: // 漏斗（顶部开口大，越往下越密）
        return c <= 3 + (r * 0.35) || c >= bcols - 4 - (r * 0.35) || (r % 5) == 3;
      default: // 密阵带缝（最难，但每 4 行留 1 行空）
        return (r % 4) != 3 && ((c + r) % 7) != 0;
    }
  }

  void _makeBricks() {
    alive = List<int>.filled(totalBricks, 0);
    final pattern = (level - 1) % shapeNames.length;
    final tier = (level - 1) ~/ shapeNames.length;
    int count = 0;
    for (int r = 0; r < brows; r++) {
      for (int c = 0; c < bcols; c++) {
        // 最顶两行始终留通道，让球一定能打穿到顶部触发爆发
        if (r < 2 && (pattern == 0 || pattern == 6 || pattern == 10)) continue;
        if (_brickAt(r, c, pattern, tier)) {
          alive[idx(c, r)] = 1;
          count++;
        }
      }
    }
    _aliveCount = count;
    _chain.clear();
    _burstDone = false;
    wave = 0;
  }

  void _launch() {
    for (final b in balls) {
      if (b.stuck) {
        b.stuck = false;
        b.vx = 105 * ballFactor;
        b.vy = -145 * ballFactor;
      }
    }
  }

  /// 消除一块砖；连锁开启时把上下左右邻居压进连锁队列，形成「互相碰撞」波浪
  bool _destroy(int i, {bool chain = true}) {
    if (i < 0 || i >= totalBricks || alive[i] == 0) return false;
    alive[i] = 0;
    _aliveCount--;
    score += 2;
    if (chain && _chain.length < 4000) {
      final c = i % bcols, r = i ~/ bcols;
      if (c > 0) _chain.add(i - 1);
      if (c < bcols - 1) _chain.add(i + 1);
      if (r > 0) _chain.add(i - bcols);
      if (r < brows - 1) _chain.add(i + bcols);
    }
    return true;
  }

  /// 球打穿到最顶部：瞬间爆发几十个小球，并沿顶排触发整片连锁坍塌
  void _burst() {
    if (_burstDone) return;
    _burstDone = true;
    _burstCooldown = 2.2; // 冷却后可触发下一波，波次持续递增
    wave += 1;
    final n = (30 + level * 2).clamp(30, 56);
    for (int k = 0; k < n && balls.length < maxBalls; k++) {
      final x = bx0 + ((k % bcols) + 0.5) * cellW;
      final y = by0 + cellH * 1.2 + (k % 3) * 3;
      final angle = -1.25 + (k / n) * 2.5;
      final spd = (125 + (k % 7) * 12) * ballFactor * speedFactor;
      balls.add(MiniBall(x, y, spd * math.sin(angle), spd * math.cos(angle) + 25));
    }
    for (int c = 0; c < bcols; c++) {
      _chain.add(c);
      _chain.add(bcols + c);
    }
    message = '💥 第 $wave 波冲顶爆发！${balls.length} 球连锁';
    MiniSfx.I.play('gold');
  }

  @override
  void press(String key) {
    _held.add(key);
    if (key == 'select') { reset(); return; }
    if (over && (key == 'a' || key == 'up' || key == 'start')) { reset(); return; }
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (stuck && (key == 'a' || key == 'up')) { _autoLaunchAcc = 0; _launch(); }
  }

  @override
  void release(String key) => _held.remove(key);

  @override
  void step(double dt) {
    if (paused || over) return;
    // 点开自动发球，避免以为不能玩
    if (stuck) {
      _autoLaunchAcc += dt;
      if (_autoLaunchAcc >= 0.9) _launch();
    } else {
      _autoLaunchAcc = 0;
    }
    if (_held.contains('left')) paddleX = (paddleX - paddleSpeed * dt).clamp(0.0, cw - paddleW);
    if (_held.contains('right')) paddleX = (paddleX + paddleSpeed * dt).clamp(0.0, cw - paddleW);
    final boost = _held.contains('b') ? 1.45 : 1.0;
    _sfxAcc += dt;
    if (_burstCooldown > 0) {
      _burstCooldown -= dt;
      if (_burstCooldown <= 0) _burstDone = false;
    }
    final vel = ballFactor * speedFactor;

    // 连锁坍塌：每帧最多处理 16 块，形成可见的连锁蔓延而不是一次性清空
    for (int k = 0; k < 16 && _chain.isNotEmpty; k++) {
      final i = _chain.removeLast();
      if (_destroy(i, chain: _burstDone) && _sfxAcc > 0.06) {
        MiniSfx.I.play('brick');
        _sfxAcc = 0;
      }
    }

    for (final ball in List<MiniBall>.from(balls)) {
      if (ball.stuck) {
        ball.x = paddleX + paddleW / 2;
        ball.y = paddleY - 8;
        continue;
      }
      ball.x += ball.vx * dt * boost * vel;
      ball.y += ball.vy * dt * boost * vel;
      if (ball.x < 3.5) { ball.x = 3.5; ball.vx = ball.vx.abs(); }
      if (ball.x > cw - 3.5) { ball.x = cw - 3.5; ball.vx = -ball.vx.abs(); }
      if (ball.y < 3.5) { ball.y = 3.5; ball.vy = ball.vy.abs(); }

      // 用网格定位做 O(1) 砖块碰撞，支持 800+ 砖与上百个球
      final cc0 = ((ball.x - bx0) / cellW).floor();
      final rr0 = ((ball.y - by0) / cellH).floor();
      for (int rr = rr0 - 1; rr <= rr0 + 1; rr++) {
        if (rr < 0 || rr >= brows) continue;
        for (int cc = cc0 - 1; cc <= cc0 + 1; cc++) {
          if (cc < 0 || cc >= bcols) continue;
          final i = idx(cc, rr);
          if (alive[i] == 0) continue;
          final rx = bx0 + cc * cellW;
          final ry = by0 + rr * cellH;
          if (ball.x + 3.2 > rx && ball.x - 3.2 < rx + cellW &&
              ball.y + 3.2 > ry && ball.y - 3.2 < ry + cellH) {
            final ox = math.min(ball.x + 3.2 - rx, rx + cellW - (ball.x - 3.2));
            final oy = math.min(ball.y + 3.2 - ry, ry + cellH - (ball.y - 3.2));
            if (ox < oy) ball.vx = -ball.vx;
            else ball.vy = -ball.vy;
            final bomb = isBomb(i);
            _destroy(i, chain: _burstDone || bomb || (i % 3 == 0));
            if (bomb && balls.length < maxBalls) {
              balls.add(MiniBall(ball.x, ball.y, ball.vx.abs() + 25, -70));
              balls.add(MiniBall(ball.x, ball.y, -ball.vx.abs() - 25, -70));
            }
            if (_sfxAcc > 0.055) {
              MiniSfx.I.play(bomb ? 'gold' : 'brick');
              _sfxAcc = 0;
            }
            break;
          }
        }
      }

      // 打穿到顶排 → 爆发
      if (!_burstDone && ball.y <= by0 + cellH * 2) _burst();

      // 长挡板反弹
      if (ball.vy > 0 && ball.y >= paddleY - 4 && ball.y <= paddleY + 14 &&
          ball.x >= paddleX - 4 && ball.x <= paddleX + paddleW + 4) {
        ball.y = paddleY - 5;
        final hit = ((ball.x - paddleX) / paddleW - 0.5).clamp(-0.5, 0.5);
        final spd = math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy).clamp(100.0, 210.0);
        final ang = hit * 1.35;
        ball.vx = spd * math.sin(ang);
        ball.vy = -spd * math.cos(ang);
        if (_sfxAcc > 0.08) { MiniSfx.I.play('paddle'); _sfxAcc = 0; }
      }
      if (ball.y > ch + 10) balls.remove(ball);
    }

    if (balls.isEmpty) {
      // 无限命：球掉光立刻补发，不扣命、不结束
      balls.add(MiniBall(paddleX + paddleW / 2, paddleY - 8, 105, -145, true));
      _autoLaunchAcc = 0;
      message = '∞ 命 · 自动补球继续';
    }
    if (_aliveCount <= 0) {
      level += 1;
      _makeBricks();
      final nb = balls.isEmpty ? MiniBall(paddleX + paddleW / 2, paddleY - 8, 105, -145, true) : balls.first;
      balls
        ..clear()
        ..add(nb);
      nb.stuck = true;
      _autoLaunchAcc = 0;
      message = '🎉 第 $level 关 · 图形：${shapeNames[(level - 1) % shapeNames.length]}';
      MiniSfx.I.play('clear');
    }
  }

  @override
  Map<String, dynamic> snapshot() => {
        'score': score,
        'extra': extra,
        'level': level,
        'wave': wave,
        'paddleX': paddleX,
        'burst': _burstDone ? 1 : 0,
        'balls': balls.map((b) => [b.x, b.y, b.vx, b.vy, b.stuck ? 1 : 0]).toList(),
        'bricks': alive,
      };

  @override
  void restore(Map<String, dynamic> d) {
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = (d['extra'] as num?)?.toInt() ?? 3;
    level = (d['level'] as num?)?.toInt() ?? 1;
    wave = (d['wave'] as num?)?.toInt() ?? 0;
    paddleX = (d['paddleX'] as num?)?.toDouble() ?? (cw - paddleW) / 2;
    _burstDone = (d['burst'] as num?)?.toInt() == 1;
    balls.clear();
    final rawBalls = d['balls'] as List<dynamic>?;
    if (rawBalls != null && rawBalls.isNotEmpty) {
      for (final e in rawBalls) {
        final a = (e as List<dynamic>).map((v) => (v as num).toDouble()).toList();
        if (a.length >= 5) balls.add(MiniBall(a[0], a[1], a[2], a[3], a[4] == 1));
      }
    } else {
      balls.add(MiniBall(paddleX + paddleW / 2, paddleY - 8, 105, -145, true));
    }
    final raw = d['bricks'] as List<dynamic>?;
    if (raw != null && raw.length == totalBricks) {
      alive = raw.map((v) => (v as num).toInt()).toList();
      _aliveCount = alive.where((v) => v != 0).length;
    } else {
      _makeBricks();
    }
    _chain.clear();
    over = false;
    paused = true;
    message = '已读档 · 按 START 继续';
  }

  @override
  CustomPainter painter() => _BreakoutPainter(this);
}

const List<Color> _breakoutPalette = [
  Color(0xFF4ECDC4), Color(0xFFFFD24A), Color(0xFFC792EA), Color(0xFF7CFC9B),
  Color(0xFFFF6E6E), Color(0xFF64B5F6), Color(0xFFFFB74D), Color(0xFFF06292),
];

class _BreakoutPainter extends CustomPainter {
  _BreakoutPainter(this.e);
  final BreakoutEngine e;
  static final Map<String, TextPainter> _glyphCache = {};
  static const String _letters = 'ABCDEFGHJK';

  static TextPainter _glyph(int gi, int ci) {
    final key = '${gi % 8}_$ci';
    return _glyphCache.putIfAbsent(key, () => TextPainter(
      text: TextSpan(
        text: _letters[gi % 8],
        style: TextStyle(
          color: const Color(0xCC101524), fontSize: 6.8, fontWeight: FontWeight.bold),
      ),
      textDirection: ui.TextDirection.ltr,
    )..layout());
  }

  @override
  void paint(Canvas canvas, Size size) {
    final box = Paint()..style = PaintingStyle.fill;
    for (int i = 0; i < e.alive.length; i++) {
      if (e.alive[i] == 0) continue;
      final c = i % BreakoutEngine.bcols;
      final r = i ~/ BreakoutEngine.bcols;
      final rx = BreakoutEngine.bx0 + c * BreakoutEngine.cellW;
      final ry = BreakoutEngine.by0 + r * BreakoutEngine.cellH;
      final bomb = BreakoutEngine.isBomb(i);
      final ci = BreakoutEngine.colorIdx(i, e.level);
      final col = bomb ? const Color(0xFFFFE57F) : _breakoutPalette[ci];
      final rect = Rect.fromLTWH(rx + 0.5, ry + 0.5,
          BreakoutEngine.cellW - 1.2, BreakoutEngine.cellH - 1.2);
      canvas.drawRRect(RRect.fromRectAndRadius(rect, const Radius.circular(1.5)), box..color = col);
      final gi = BreakoutEngine.glyphIdx(i, e.level);
      if (gi < 8) {
        _glyph(gi, ci).paint(canvas, Offset(rx + 2.2, ry + 0.1));
      } else {
        // 图形砖：圆 / 三角 / 菱形 / 十字
        final cx = rx + BreakoutEngine.cellW / 2;
        final cy = ry + BreakoutEngine.cellH / 2;
        final p = Paint()..color = const Color(0xAA101524);
        switch (gi % 4) {
          case 0:
            canvas.drawCircle(Offset(cx, cy), 2.1, p);
            break;
          case 1:
            final path = Path()
              ..moveTo(cx, cy - 2.4)
              ..lineTo(cx + 2.4, cy + 2)
              ..lineTo(cx - 2.4, cy + 2)
              ..close();
            canvas.drawPath(path, p);
            break;
          case 2:
            final path = Path()
              ..moveTo(cx, cy - 2.5)
              ..lineTo(cx + 2.5, cy)
              ..lineTo(cx, cy + 2.5)
              ..lineTo(cx - 2.5, cy)
              ..close();
            canvas.drawPath(path, p);
            break;
          case 3:
            canvas.drawRect(Rect.fromLTWH(cx - 2.2, cy - 0.7, 4.4, 1.4), p);
            canvas.drawRect(Rect.fromLTWH(cx - 0.7, cy - 2.2, 1.4, 4.4), p);
            break;
        }
      }
      if (bomb) {
        canvas.drawCircle(Offset(rx + BreakoutEngine.cellW - 2.2, ry + 2), 1.2,
          Paint()..color = Colors.white);
      }
    }
    // 长挡板
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(e.paddleX, BreakoutEngine.paddleY, BreakoutEngine.paddleW, 11),
        const Radius.circular(5.5)),
      Paint()..color = const Color(0xFF4ECDC4),
    );
    canvas.drawRect(
      Rect.fromLTWH(e.paddleX + 12, BreakoutEngine.paddleY + 3, BreakoutEngine.paddleW - 24, 2),
      Paint()..color = Colors.white.withOpacity(0.55),
    );
    final ballPaint = Paint()..color = Colors.white;
    for (final ball in e.balls) {
      canvas.drawCircle(Offset(ball.x, ball.y), 3.2, ballPaint);
    }
    // 右侧关卡 / 波次 / 球数面板
    final hud = Rect.fromLTWH(236, 318, 78, 42);
    canvas.drawRRect(
      RRect.fromRectAndRadius(hud, const Radius.circular(6)),
      Paint()..color = const Color(0xAA0E1628),
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(hud, const Radius.circular(6)),
      Paint()..style = PaintingStyle.stroke..color = const Color(0x66FFD24A)..strokeWidth = 0.8,
    );
    TextPainter(
      text: TextSpan(
        text: '第 ${e.level} 关\n第 ${e.wave} 波 · ${e.balls.length} 球',
        style: const TextStyle(color: Color(0xFFFFD24A), fontSize: 9.5, fontWeight: FontWeight.bold, height: 1.35),
      ),
      textAlign: TextAlign.right,
      textDirection: ui.TextDirection.ltr,
    )..layout(maxWidth: 74)
      ..paint(canvas, Offset(240, 322));
    if (e.stuck) {
      final tp = TextPainter(
        text: const TextSpan(text: '按 A / Space 发球', style: TextStyle(color: Colors.white70, fontSize: 13)),
        textDirection: ui.TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset((size.width - tp.width) / 2, 330));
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
    if (fits(curType, curRot, curX + dx, curY)) {
      curX += dx;
      MiniSfx.I.play('move');
    }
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
      if (fits(curType, curRot, curX, curY + 1)) {
        curY++;
        if (_held.contains('x') || _held.contains('down')) MiniSfx.I.play('move');
      } else _merge();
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
