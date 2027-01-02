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
// 🕹 打砖块：120 种图形 · 无限命无限关 · 手动发球 · 随机特殊砖块与道具
// ============================================================
class MiniBall {
  MiniBall(this.x, this.y, this.vx, this.vy, [this.stuck = false]);
  double x, y, vx, vy;
  bool stuck;
}

enum MiniPower {
  multiBall, slow, fast, wide, shield, pierce, bomb, score2x, magnet,
}

extension MiniPowerInfo on MiniPower {
  String get mark => switch (this) {
        MiniPower.multiBall => '×2', MiniPower.slow => '慢', MiniPower.fast => '快',
        MiniPower.wide => '宽', MiniPower.shield => '盾', MiniPower.pierce => '穿',
        MiniPower.bomb => '爆', MiniPower.score2x => '分', MiniPower.magnet => '磁',
      };
  String get name => switch (this) {
        MiniPower.multiBall => '小球翻倍', MiniPower.slow => '球速减慢',
        MiniPower.fast => '球速加快', MiniPower.wide => '挡板加长',
        MiniPower.shield => '底部护盾', MiniPower.pierce => '穿透球',
        MiniPower.bomb => '范围爆炸', MiniPower.score2x => '双倍得分',
        MiniPower.magnet => '挡板吸球',
      };
  Color get color => switch (this) {
        MiniPower.multiBall => const Color(0xFF7CFC9B),
        MiniPower.slow => const Color(0xFF64B5F6),
        MiniPower.fast => const Color(0xFFFF8A80),
        MiniPower.wide => const Color(0xFF4ECDC4),
        MiniPower.shield => const Color(0xFFB39DDB),
        MiniPower.pierce => const Color(0xFFFFB74D),
        MiniPower.bomb => const Color(0xFFFF5252),
        MiniPower.score2x => const Color(0xFFFFD24A),
        MiniPower.magnet => const Color(0xFFF06292),
      };
}

class BreakoutEngine extends MiniEngine {
  @override
  String get kind => 'breakout';
  @override
  String get title => '打砖块';
  @override
  String get hint => '∞ 命 · 按 A 发球 · 击中特殊砖掉道具 · 冲顶爆发多球';

  static const double cw = 320;
  static const double ch = 400;
  static const int bcols = 24;
  static const int brows = 34;
  static const double bx0 = 10;
  static const double by0 = 24;
  static const double cellW = 12.5;
  static const double cellH = 8.4;
  static const double paddleW = 150;
  static const double paddleY = 366;
  static const int maxBalls = 24; // 限制球数，避免指数膨胀与画面卡顿

  double paddleX = (cw - paddleW) / 2;
  double paddleSpeed = 520;
  double ballFactor = 0.85;
  final List<MiniBall> balls = [];
  List<int> alive = List<int>.filled(bcols * brows, 0);
  final List<int> _chain = [];
  bool _burstDone = false;
  double _burstCooldown = 0;
  double _sfxAcc = 0;
  double _bHold = 0; // 按住 B 的时长，越久加速越快
  int _aliveCount = 0;
  int wave = 0;
  final Set<String> _held = {};

  double _slowT = 0, _fastT = 0, _wideT = 0, _shieldT = 0, _pierceT = 0, _score2xT = 0, _magnetT = 0;
  double _multiCooldown = 0;
  int _chainBudget = 0; // 每次冲顶连锁的消除预算，防止瞬间清屏

  int get totalBricks => bcols * brows;
  int get aliveBricks => _aliveCount; // 可破坏砖数
  int get steelBricks => alive.where((v) => v == 2).length; // 打不掉的钢砖数
  bool get burstDone => _burstDone;
  bool get stuck => balls.isNotEmpty && balls.every((b) => b.stuck);
  double get speedFactor => 1.0 + (level - 1).clamp(0, 100) * 0.008; // 每关只 +0.8%
  double get curPaddleW => _wideT > 0 ? paddleW * 1.5 : paddleW;
  double get curVelMul => ballFactor * speedFactor * (_slowT > 0 ? 0.65 : 1.0) * (_fastT > 0 ? 1.3 : 1.0);
  double get boostFactor => 1.0 + _bHold.clamp(0.0, 3.0) * 0.35; // 按住 B 越久越快，最高 2.05×
  bool get shieldOn => _shieldT > 0;
  bool get pierceOn => _pierceT > 0;
  bool get magnetOn => _magnetT > 0;

  List<String> get activePowerLabels {
    final out = <String>[];
    void add(double t, MiniPower p) { if (t > 0) out.add('${p.mark} ${t.ceil()}s'); }
    add(_slowT, MiniPower.slow);
    add(_fastT, MiniPower.fast);
    add(_wideT, MiniPower.wide);
    add(_shieldT, MiniPower.shield);
    add(_pierceT, MiniPower.pierce);
    add(_score2xT, MiniPower.score2x);
    add(_magnetT, MiniPower.magnet);
    if (_bHold > 0.2) out.add('⚡${boostFactor.toStringAsFixed(1)}×');
    return out;
  }

  static int idx(int c, int r) => r * bcols + c;
  static bool isBomb(int i) => (i % 37 == 0) || (i % 101 == 0);
  static int colorIdx(int i, int level) => (i * 7 + level * 3 + i ~/ bcols) % 8;
  static int glyphIdx(int i, int level) => (i * 11 + level * 5 + (i ~/ bcols) * 3) % 12;

  /// 约每 71 块随机出 1 块道具砖，避免道具过密导致瞬间通关
  static MiniPower? powerAt(int i, int level) {
    final h = (i * 2654435761 + level * 40503) & 0xFFFFFFFF;
    if (h % 71 != 0) return null;
    return MiniPower.values[((h >> 5) % 9)];
  }

  BreakoutEngine() {
    reset();
  }

  @override
  void reset() {
    score = 0;
    extra = 0; // 无限命
    level = 1;
    wave = 0;
    over = false;
    paused = false;
    message = '';
    _slowT = _fastT = _wideT = _shieldT = _pierceT = _score2xT = _magnetT = 0;
    paddleX = (cw - paddleW) / 2;
    balls.clear();
    balls.add(MiniBall(cw / 2, paddleY - 8, 105, -145, true));
    _makeBricks();
  }

  // ---- 120 种图形：36 字母数字 + 24 汉字 + 60 参数化几何/花纹 ----
  static const String _latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  static const String _hanzi = '一二三十大水中日月山火木人口天王土上下左右心星';

  static const Map<String, List<int>> _font5x7 = {
    'A': [0x0E,0x11,0x11,0x1F,0x11,0x11,0x11], 'B': [0x1E,0x11,0x11,0x1E,0x11,0x11,0x1E],
    'C': [0x0E,0x11,0x10,0x10,0x10,0x11,0x0E], 'D': [0x1E,0x11,0x11,0x11,0x11,0x11,0x1E],
    'E': [0x1F,0x10,0x10,0x1E,0x10,0x10,0x1F], 'F': [0x1F,0x10,0x10,0x1E,0x10,0x10,0x10],
    'G': [0x0E,0x11,0x10,0x17,0x11,0x11,0x0F], 'H': [0x11,0x11,0x11,0x1F,0x11,0x11,0x11],
    'I': [0x0E,0x04,0x04,0x04,0x04,0x04,0x0E], 'J': [0x07,0x02,0x02,0x02,0x12,0x12,0x0C],
    'K': [0x11,0x12,0x14,0x18,0x14,0x12,0x11], 'L': [0x10,0x10,0x10,0x10,0x10,0x10,0x1F],
    'M': [0x11,0x1B,0x15,0x15,0x11,0x11,0x11], 'N': [0x11,0x19,0x15,0x13,0x11,0x11,0x11],
    'O': [0x0E,0x11,0x11,0x11,0x11,0x11,0x0E], 'P': [0x1E,0x11,0x11,0x1E,0x10,0x10,0x10],
    'Q': [0x0E,0x11,0x11,0x11,0x15,0x12,0x0D], 'R': [0x1E,0x11,0x11,0x1E,0x14,0x12,0x11],
    'S': [0x0F,0x10,0x10,0x0E,0x01,0x01,0x1E], 'T': [0x1F,0x04,0x04,0x04,0x04,0x04,0x04],
    'U': [0x11,0x11,0x11,0x11,0x11,0x11,0x0E], 'V': [0x11,0x11,0x11,0x11,0x11,0x0A,0x04],
    'W': [0x11,0x11,0x11,0x15,0x15,0x1B,0x11], 'X': [0x11,0x11,0x0A,0x04,0x0A,0x11,0x11],
    'Y': [0x11,0x11,0x0A,0x04,0x04,0x04,0x04], 'Z': [0x1F,0x01,0x02,0x04,0x08,0x10,0x1F],
    '0': [0x0E,0x11,0x13,0x15,0x19,0x11,0x0E], '1': [0x04,0x0C,0x04,0x04,0x04,0x04,0x0E],
    '2': [0x0E,0x11,0x01,0x02,0x04,0x08,0x1F], '3': [0x1E,0x01,0x01,0x0E,0x01,0x01,0x1E],
    '4': [0x02,0x06,0x0A,0x12,0x1F,0x02,0x02], '5': [0x1F,0x10,0x10,0x1E,0x01,0x01,0x1E],
    '6': [0x0E,0x10,0x10,0x1E,0x11,0x11,0x0E], '7': [0x1F,0x01,0x02,0x04,0x08,0x08,0x08],
    '8': [0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E], '9': [0x0E,0x11,0x11,0x0F,0x01,0x01,0x0E],
  };

  static const Map<String, List<int>> _font7x7 = {
    '一': [0x00,0x00,0x00,0x7F,0x00,0x00,0x00], '二': [0x00,0x00,0x7F,0x00,0x00,0x7F,0x00],
    '三': [0x7F,0x00,0x7F,0x00,0x7F,0x00,0x00], '十': [0x08,0x08,0x7F,0x08,0x08,0x00,0x00],
    '大': [0x08,0x08,0x7F,0x08,0x14,0x22,0x41], '水': [0x08,0x08,0x14,0x22,0x41,0x22,0x14],
    '中': [0x08,0x7F,0x48,0x7F,0x08,0x08,0x08], '日': [0x7F,0x41,0x41,0x7F,0x41,0x41,0x7F],
    '月': [0x7F,0x49,0x49,0x7F,0x49,0x49,0x41], '山': [0x0E,0x08,0x08,0x08,0x08,0x08,0x7F],
    '火': [0x08,0x08,0x14,0x14,0x22,0x41,0x41], '木': [0x08,0x08,0x7F,0x08,0x14,0x22,0x41],
    '人': [0x08,0x08,0x14,0x14,0x22,0x22,0x41], '口': [0x7F,0x41,0x41,0x41,0x41,0x41,0x7F],
    '天': [0x08,0x7F,0x08,0x14,0x22,0x41,0x41], '王': [0x7F,0x08,0x7F,0x08,0x08,0x08,0x7F],
    '土': [0x08,0x08,0x7F,0x08,0x08,0x08,0x7F], '上': [0x08,0x08,0x08,0x7F,0x08,0x08,0x7F],
    '下': [0x7F,0x08,0x08,0x7F,0x08,0x08,0x08], '左': [0x08,0x1C,0x2A,0x7F,0x08,0x14,0x22],
    '右': [0x08,0x7F,0x48,0x7F,0x08,0x14,0x22], '心': [0x00,0x22,0x7F,0x7F,0x7F,0x2A,0x08],
    '星': [0x7F,0x49,0x7F,0x08,0x7F,0x08,0x08],
  };

  static const List<String> _geoNames = [
    '三角实心','三角空心','三角双层','四方实心','四方空心','四方菱格','五边实心','五边空心',
    '五星光','六边实心','六边空心','六角雪花','七边星','八边实心','八角风车',
    '小圆环','中圆环','大圆环','双同心环','三同心环','椭圆横环','椭圆竖环','宽圆环','窄圆环',
    '斜纹细','斜纹粗','反斜纹','横条纹','竖条纹','棋盘密','棋盘疏',
    '波纹一','波纹二','波纹三','波浪横','波浪竖','螺旋左','螺旋右','对角交叉',
    '双塔','拱门','十字','菱形双','心形','五角星','城堡','笑脸','箭头','漏斗',
    '双螺旋','树形','新月','环形带','花朵','宽通道','密阵带缝','交叉网格','棋盘菱形','对称双翼',
    '放射星','双心形',
  ];

  static List<String> get shapeNames => [
        for (final ch in _latin.codeUnits) '字母 ${String.fromCharCode(ch)}',
        for (final ch in _hanzi.runes) '汉字 ${String.fromCharCode(ch)}',
        ..._geoNames,
      ];

  String get shapeName => shapeNames[(level - 1) % shapeNames.length];

  void startLevel(int n) {
    level = n.clamp(1, 9999);
    _makeBricks();
    balls.clear();
    balls.add(MiniBall(paddleX + paddleW / 2, paddleY - 8, 105, -145, true));
    message = '第 $level 关 · $shapeName · 按 A 发球';
  }

  bool _brickAt(int r, int c, int p, int tier) {
    // 所有图形顶部始终留 2 行通道 + 底部留空，保证一定能冲顶爆发
    if (r < 2 || r >= brows - 2) return false;
    if ((r % 8) == 7) return false; // 横向小缝，增加穿透机会

    final x = (c - (bcols - 1) / 2) / (bcols / 2);
    final y = (r - (brows - 1) / 2) / (brows / 2);

    // 36 种字母 / 数字点阵
    if (p < 36) {
      final rows = _font5x7[_latin[p]]!;
      final fc = (c - 2) ~/ 4, fr = (r - 4) ~/ 4;
      if (fc < 0 || fc >= 5 || fr < 0 || fr >= 7) return false;
      return (rows[fr] & (0x10 >> fc)) != 0;
    }
    // 24 种汉字点阵
    if (p < 60) {
      final ch = _hanzi.runes.elementAt(p - 36);
      final rows = _font7x7[String.fromCharCode(ch)] ?? _font7x7['一']!;
      final fc = (c - 1) ~/ 3, fr = (r - 5) ~/ 3;
      if (fc < 0 || fc >= 7 || fr < 0 || fr >= 7) return false;
      return (rows[fr] & (0x40 >> fc)) != 0;
    }
    // 60 种参数化几何 / 花纹
    final g = p - 60;
    final rad = math.sqrt(x * x + y * y);
    final ang = math.atan2(y, x);
    final gap = (tier > 5 ? 1 : 0);
    final poly = (int n, double rot, double scale) =>
        math.cos(ang * n + rot) * scale + 0.5;
    switch (g) {
      case 0: return rad <= poly(3, 0, 0.55);
      case 1: return rad <= poly(3, 0, 0.72) && rad >= poly(3, 0, 0.5);
      case 2: return rad <= poly(3, 0, 0.85) && (r % 3) != 0;
      case 3: return x.abs() <= 0.75 - gap * 0.05 && y.abs() <= 0.8;
      case 4: return (x.abs() - y.abs()).abs() <= 0.22 && rad <= 0.9;
      case 5: return ((c + r) % 4) < 2 && x.abs() + y.abs() <= 1.05;
      case 6: return rad <= poly(5, 0, 0.72);
      case 7: return rad <= poly(5, 0, 0.85) && rad >= poly(5, 0, 0.55);
      case 8: return rad <= 0.6 + 0.3 * math.cos(5 * ang);
      case 9: return rad <= poly(6, 0.3, 0.78);
      case 10: return rad <= poly(6, 0.3, 0.9) && rad >= poly(6, 0.3, 0.58);
      case 11: return rad <= 0.9 && (math.sin(6 * ang).abs() > 0.4 || rad < 0.3);
      case 12: return rad <= 0.65 + 0.25 * math.cos(7 * ang);
      case 13: return rad <= poly(8, 0, 0.82);
      case 14: return rad <= 0.9 && ((ang + rad * 2.5) % (math.pi / 2)) < 0.75;
      case 15: return rad >= 0.25 && rad <= 0.38;
      case 16: return rad >= 0.42 && rad <= 0.56;
      case 17: return rad >= 0.62 && rad <= 0.78;
      case 18: return (rad - 0.3).abs() <= 0.08 || (rad - 0.68).abs() <= 0.08;
      case 19: return (rad - 0.22).abs() <= 0.07 || (rad - 0.48).abs() <= 0.07 || (rad - 0.75).abs() <= 0.07;
      case 20: return (x * x / 0.85 + y * y / 0.45 <= 1) && (x * x / 0.85 + y * y / 0.45 >= 0.55);
      case 21: return (x * x / 0.45 + y * y / 0.85 <= 1) && (x * x / 0.45 + y * y / 0.85 >= 0.55);
      case 22: return rad >= 0.3 && rad <= 0.92;
      case 23: return rad >= 0.68 && rad <= 0.78;
      case 24: return ((c + r) % 8) < 2;
      case 25: return ((c + r) % 5) < 2;
      case 26: return ((c - r + 48) % 7) < 2;
      case 27: return (r % 4) < 2;
      case 28: return (c % 4) < 2;
      case 29: return (r + c) % 2 == 0;
      case 30: return (r + c) % 3 == 0;
      case 31: return ((r - 8 - 4 * math.sin(c * 0.55)).abs() < 2.2);
      case 32: return ((r - 12 - 5 * math.sin(c * 0.75)).abs() < 1.8);
      case 33: return ((c - 11 - 4 * math.sin(r * 0.6)).abs() < 2.0);
      case 34: return ((r - 14 - 3 * math.sin(c * 0.45)).abs() < 2.2) || ((r - 5 - 3 * math.sin(c * 0.45)).abs() < 2.2);
      case 35: return ((c - 11 - 4 * math.sin(r * 0.5)).abs() < 1.8);
      case 36: return (rad - ((ang * 2 + rad * 8) % 1.4)).abs() < 0.35;
      case 37: return (rad - ((-ang * 2 + rad * 8) % 1.4)).abs() < 0.35;
      case 38: return ((c + r) % 6) < 3 || ((c - r + 48) % 6) < 3;
      case 39: return c <= 3 + gap || c >= bcols - 4 - gap;
      case 40: return !(c >= 9 - gap && c <= 14 + gap && r > 6);
      case 41: return (c - 11.5).abs() <= 2.5 || (r - 16).abs() <= 2.5;
      case 42: return (x.abs() + (y - 0.45).abs() <= 0.55) || (x.abs() + (y + 0.45).abs() <= 0.55);
      case 43: { final hx = x * 1.15, hy = -y * 1.05 + 0.15; final v = hx * hx + hy * hy - 1;
        return v * v * v - hx * hx * hy * hy * hy <= 0; }
      case 44: return rad <= 0.55 + 0.42 * math.cos(5 * ang);
      case 45: return r < 4 || (r < 10 && (c < 4 || c > 19)) || (r >= 10 && (c % 5) != 0);
      case 46: return ((x + 0.35).abs() < 0.13 || (x - 0.35).abs() < 0.13) && y > -0.45 && y < -0.1 ||
                      (rad > 0.82 && rad < 0.96) || (y > 0.2 && y < 0.5 && x.abs() < 0.5 - y * 0.4);
      case 47: return (c - 11.5).abs() <= (r * 0.45 + 1.5);
      case 48: return c <= 3 + (r * 0.35) || c >= bcols - 4 - (r * 0.35) || (r % 5) == 3;
      case 49: return ((c - 11.5 - 4 * math.sin(r * 0.45)).abs() <= 2.2) ||
                      ((c - 11.5 + 4 * math.sin(r * 0.45)).abs() <= 2.2);
      case 50: return (c - 11.5).abs() <= (24 - r) * 0.28 + 1.5;
      case 51: return (x - 0.2) * (x - 0.2) + y * y <= 1 &&
                      ((x - 0.55) * (x - 0.55) + (y + 0.1) * (y + 0.1) > 0.62);
      case 52: return rad <= 0.95 && rad >= 0.55 || (c % 8) == 0;
      case 53: return rad <= 0.68 + 0.3 * math.cos(6 * ang);
      case 54: return (c - 11).abs() > 2 + gap;
      case 55: return (r % 4) != 3 && ((c + r) % 7) != 0;
      case 56: return ((c + r) % 6) < 3 && ((c - r + 48) % 6) >= 2;
      case 57: return (r + c) % 2 == 0 && (r - c).abs() < 14;
      case 58: return (rad < 0.88 && math.cos(8 * ang).abs() > 0.35) || rad < 0.18;
      case 59: {
        final h1x = x + 0.35, h2x = x - 0.35, hy = y - 0.1;
        final v1 = h1x * h1x + hy * hy - 0.32, v2 = h2x * h2x + hy * hy - 0.32;
        return v1 * v1 * v1 - h1x * h1x * hy * hy * hy <= 0 || v2 * v2 * v2 - h2x * h2x * hy * hy * hy <= 0;
      }
      default: return (c - 11.5).abs() > 1 + gap && (r % 5) != 4;
    }
  }

  void _makeBricks() {
    alive = List<int>.filled(totalBricks, 0);
    final p = (level - 1) % shapeNames.length;
    final tier = (level - 1) ~/ shapeNames.length; // 每 120 关才升一档
    for (int r = 0; r < brows; r++) {
      for (int c = 0; c < bcols; c++) {
        if (_brickAt(r, c, p, tier)) alive[idx(c, r)] = 1;
      }
    }
    // 钢砖（打不掉）：第 9 关起逐步出现，横排始终留 3~5 格入口缺口，越后面越难
    final steelRows = level < 9 ? 0 : (level < 21 ? 1 : (level < 41 ? 2 : 3));
    final gapW = level < 21 ? 5 : (level < 41 ? 4 : 3);
    for (int k = 0; k < steelRows; k++) {
      final r = [10, 20, 27][k];
      final gapStart = ((level * 7 + k * 11) % (bcols - gapW - 2)) + 1;
      for (int c = 0; c < bcols; c++) {
        if (c >= gapStart && c < gapStart + gapW) continue;
        alive[idx(c, r)] = 2;
      }
    }
    if (level >= 21) {
      final scatter = ((level - 21) ~/ 10).clamp(0, 8) + 2;
      for (int k = 0; k < scatter; k++) {
        final h = (k * 2654435761 + level * 40503) & 0xFFFFFFFF;
        final c = 1 + (h % (bcols - 2));
        final r = 4 + ((h >> 8) % (brows - 8));
        if (alive[idx(c, r)] == 1) alive[idx(c, r)] = 2;
      }
    }
    _aliveCount = alive.where((v) => v == 1).length;
    if (_aliveCount < 40) {
      for (int r = 4; r < 22; r++) {
        for (int c = 2; c < bcols - 2 && _aliveCount < 60; c++) {
          if (alive[idx(c, r)] == 0 && (r + c) % 3 == 0) {
            alive[idx(c, r)] = 1;
            _aliveCount++;
          }
        }
      }
    }
    _chain.clear();
    _burstDone = false;
    wave = 0;
  }

  void _launch() {
    final held = balls.where((b) => b.stuck).toList();
    if (held.isEmpty) return;
    final s = 145 * ballFactor * speedFactor;
    final pw = curPaddleW;
    for (int k = 0; k < held.length; k++) {
      final b = held[k];
      // 多个球扇形分散发射，避免完全重叠看起来只有 1 个球
      final t = held.length == 1 ? 0.0 : (k / (held.length - 1) - 0.5) * 1.5;
      b.stuck = false;
      b.vx = s * math.sin(t);
      b.vy = -s * math.cos(t);
      b.x = (paddleX + pw / 2 + (k - (held.length - 1) / 2) * 9).clamp(4.0, cw - 4.0);
      b.y = paddleY - 8;
    }
    MiniSfx.I.play('paddle');
  }

  void _applyPower(MiniPower p, double x, double y) {
    // 同时只保留一种限时道具，不叠加放大
    _slowT = _fastT = _wideT = _shieldT = _pierceT = _score2xT = _magnetT = 0;
    switch (p) {
      case MiniPower.multiBall:
        // 每次最多 +2 球，带冷却，球数上限 24
        if (_multiCooldown > 0 || balls.length >= 12) return;
        _multiCooldown = 2.0;
        for (int k = 0; k < 2 && balls.length < maxBalls; k++) {
          final ang = k == 0 ? -0.35 : 0.35;
          final spd = 145 * curVelMul;
          balls.add(MiniBall(x, y, spd * math.sin(ang), -spd * math.cos(ang)));
        }
      case MiniPower.slow: _slowT = 4.0;
      case MiniPower.fast: _fastT = 3.0;
      case MiniPower.wide: _wideT = 6.0;
      case MiniPower.shield: _shieldT = 4.5;
      case MiniPower.pierce: _pierceT = 2.5;
      case MiniPower.score2x: _score2xT = 5.0;
      case MiniPower.magnet: _magnetT = 4.0;
      case MiniPower.bomb:
        final cc = ((x - bx0) / cellW).round(), rr = ((y - by0) / cellH).round();
        for (int dr = -1; dr <= 1; dr++) {
          for (int dc = -1; dc <= 1; dc++) {
            final nc = cc + dc, nr = rr + dr;
            if (nc >= 0 && nc < bcols && nr >= 0 && nr < brows) _chain.add(idx(nc, nr));
          }
        }
    }
    message = '🎁 ${p.name}！';
    MiniSfx.I.play('gold');
  }

  bool _destroy(int i, {bool chain = true, double? hitX, double? hitY}) {
    if (i < 0 || i >= totalBricks || alive[i] != 1) return false; // 钢砖(2)与空格(0)都打不掉
    alive[i] = 0;
    _aliveCount--;
    score += (_score2xT > 0 ? 4 : 2);
    final power = powerAt(i, level);
    if (power != null) {
      _applyPower(power, hitX ?? bx0 + (i % bcols) * cellW, hitY ?? by0 + (i ~/ bcols) * cellH);
    }
    if (chain && _chain.length < 5000) {
      final c = i % bcols, r = i ~/ bcols;
      if (c > 0) _chain.add(i - 1);
      if (c < bcols - 1) _chain.add(i + 1);
      if (r > 0) _chain.add(i - bcols);
      if (r < brows - 1) _chain.add(i + bcols);
    }
    return true;
  }

  void _burst() {
    if (_burstDone) return;
    _burstDone = true;
    _burstCooldown = 2.2;
    wave += 1;
    final n = (10 + level).clamp(10, 18);
    _chainBudget = 48;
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
    if (key == 'start') { paused = !paused; return; }
    if (paused) return;
    if (stuck && (key == 'a' || key == 'up')) _launch();
  }

  @override
  void release(String key) => _held.remove(key);

  @override
  void step(double dt) {
    if (paused || over) return;
    _slowT = math.max(0, _slowT - dt);
    _fastT = math.max(0, _fastT - dt);
    _wideT = math.max(0, _wideT - dt);
    _shieldT = math.max(0, _shieldT - dt);
    _pierceT = math.max(0, _pierceT - dt);
    _score2xT = math.max(0, _score2xT - dt);
    _multiCooldown = math.max(0, _multiCooldown - dt);
    final pw = curPaddleW;
    // 磁铁到期后自动把仍粘着的球全部发出，避免「有的球接到了发不出去」
    final wasMagnet = _magnetT > 0;
    _magnetT = math.max(0, _magnetT - dt);
    if (wasMagnet && _magnetT <= 0 && stuck) _launch();
    if (stuck) {
      final held = balls.where((b) => b.stuck).toList();
      for (int k = 0; k < held.length; k++) {
        held[k].x = (paddleX + pw / 2 + (k - (held.length - 1) / 2) * 9).clamp(4.0, cw - 4.0);
        held[k].y = paddleY - 8;
      }
    }
    if (_held.contains('left')) paddleX = (paddleX - paddleSpeed * dt).clamp(0.0, cw - pw);
    if (_held.contains('right')) paddleX = (paddleX + paddleSpeed * dt).clamp(0.0, cw - pw);
    if (_held.contains('b')) _bHold += dt;
    else _bHold = 0;
    final boost = boostFactor;
    _sfxAcc += dt;
    if (_burstCooldown > 0) {
      _burstCooldown -= dt;
      if (_burstCooldown <= 0) _burstDone = false;
    }
    for (int k = 0; k < 8 && _chain.isNotEmpty && _chainBudget > 0; k++) {
      _chainBudget--;
      final i = _chain.removeLast();
      if (_destroy(i, chain: false) && _sfxAcc > 0.06) {
        MiniSfx.I.play('brick');
        _sfxAcc = 0;
      }
    }

    final vel = curVelMul;
    for (final ball in List<MiniBall>.from(balls)) {
      if (ball.stuck) continue;
      ball.x += ball.vx * dt * boost * vel;
      ball.y += ball.vy * dt * boost * vel;
      if (ball.x < 3.5) { ball.x = 3.5; ball.vx = ball.vx.abs(); }
      if (ball.x > cw - 3.5) { ball.x = cw - 3.5; ball.vx = -ball.vx.abs(); }
      if (ball.y < 3.5) { ball.y = 3.5; ball.vy = ball.vy.abs(); }

      final cc0 = ((ball.x - bx0) / cellW).floor();
      final rr0 = ((ball.y - by0) / cellH).floor();
      if (cc0 >= 0 && cc0 < bcols && rr0 >= 0 && rr0 < brows) {
        if (_pierceT > 0) {
          final i = idx(cc0, rr0);
          if (alive[i] == 2) {
            // 穿透球也打不掉钢砖：反弹
            ball.vx = -ball.vx;
            ball.vy = -ball.vy;
            if (_sfxAcc > 0.06) { MiniSfx.I.play('steel'); _sfxAcc = 0; }
          } else if (alive[i] == 1) {
            _destroy(i, chain: true, hitX: ball.x, hitY: ball.y);
            if (_sfxAcc > 0.05) { MiniSfx.I.play('brick'); _sfxAcc = 0; }
          }
        } else {
          outer:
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
                if (alive[i] == 2) {
                  // 钢砖只反弹，不消除、不加分、不触发道具或分裂
                  if (_sfxAcc > 0.06) { MiniSfx.I.play('steel'); _sfxAcc = 0; }
                } else {
                  final bomb = isBomb(i);
                  _destroy(i, chain: (bomb && _chainBudget <= 0) || (i % 11 == 0), hitX: ball.x, hitY: ball.y);
                  if (bomb && balls.length < maxBalls) {
                    balls.add(MiniBall(ball.x, ball.y, ball.vx.abs() + 25, -70));
                    balls.add(MiniBall(ball.x, ball.y, -ball.vx.abs() - 25, -70));
                  }
                  if (_sfxAcc > 0.055) {
                    MiniSfx.I.play(bomb ? 'gold' : 'brick');
                    _sfxAcc = 0;
                  }
                }
                break outer;
              }
            }
          }
        }
      }
      if (!_burstDone && ball.y <= by0 + cellH * 2) _burst();
      if (ball.vy > 0 && ball.y >= paddleY - 4 && ball.y <= paddleY + 14 &&
          ball.x >= paddleX - 4 && ball.x <= paddleX + pw + 4) {
        ball.y = paddleY - 5;
        if (_magnetT > 0 && balls.where((b) => b.stuck).length < 3) {
          ball.stuck = true;
          message = '🧲 吸球 · 按 A 瞄准发球';
          MiniSfx.I.play('paddle');
        } else {
          final hit = ((ball.x - paddleX) / pw - 0.5).clamp(-0.5, 0.5);
          final spd = math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy).clamp(100.0, 210.0);
          final ang = hit * 1.35;
          ball.vx = spd * math.sin(ang);
          ball.vy = -spd * math.cos(ang);
          if (_sfxAcc > 0.08) { MiniSfx.I.play('paddle'); _sfxAcc = 0; }
        }
      }
      if (_shieldT > 0 && ball.y > ch - 6 && ball.vy > 0) {
        ball.y = ch - 7;
        ball.vy = -ball.vy.abs();
        MiniSfx.I.play('paddle');
      }
      if (ball.y > ch + 10) balls.remove(ball);
    }

    if (balls.isEmpty) {
      balls.add(MiniBall(paddleX + pw / 2, paddleY - 8, 105, -145, true));
      message = '∞ 命 · 按 A 发球';
    }
    if (_aliveCount <= 0 || !alive.contains(1)) {
      _aliveCount = 0;
      level += 1;
      _makeBricks();
      balls
        ..clear()
        ..add(MiniBall(paddleX + pw / 2, paddleY - 8, 105, -145, true));
      message = '🎉 第 $level 关 · $shapeName · 按 A 发球';
      MiniSfx.I.play('clear');
    }
  }

  @override
  Map<String, dynamic> snapshot() => {
        'score': score, 'extra': extra, 'level': level, 'wave': wave,
        'paddleX': paddleX, 'burst': _burstDone ? 1 : 0,
        'balls': balls.map((b) => [b.x, b.y, b.vx, b.vy, b.stuck ? 1 : 0]).toList(),
        'bricks': alive,
      };

  @override
  void restore(Map<String, dynamic> d) {
    score = (d['score'] as num?)?.toInt() ?? 0;
    extra = 0;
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
      _aliveCount = alive.where((v) => v == 1).length;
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

TextPainter _cachedText(Map<String, TextPainter> cache, String key, String text, TextStyle style) =>
    cache.putIfAbsent(key, () => TextPainter(text: TextSpan(text: text, style: style), textDirection: ui.TextDirection.ltr)..layout());

class _BreakoutPainter extends CustomPainter {
  _BreakoutPainter(this.e);
  final BreakoutEngine e;
  static final Map<String, TextPainter> _glyphCache = {};
  static final Map<String, TextPainter> _powerCache = {};
  static const String _letters = 'ABCDEFGHJK';

  @override
  void paint(Canvas canvas, Size size) {
    final box = Paint()..style = PaintingStyle.fill;
    for (int i = 0; i < e.alive.length; i++) {
      if (e.alive[i] == 0) continue;
      final c = i % BreakoutEngine.bcols;
      final r = i ~/ BreakoutEngine.bcols;
      final rx = BreakoutEngine.bx0 + c * BreakoutEngine.cellW;
      final ry = BreakoutEngine.by0 + r * BreakoutEngine.cellH;
      final power = BreakoutEngine.powerAt(i, e.level);
      final bomb = BreakoutEngine.isBomb(i);
      final ci = BreakoutEngine.colorIdx(i, e.level);
      final col = power != null ? power.color : (bomb ? const Color(0xFFFFE57F) : _breakoutPalette[ci]);
      final rect = Rect.fromLTWH(rx + 0.5, ry + 0.5,
          BreakoutEngine.cellW - 1.2, BreakoutEngine.cellH - 1.2);
      if (e.alive[i] == 2) {
        // 钢砖：金属灰 + 斜纹 + 铆钉，明确表示打不掉
        canvas.drawRRect(RRect.fromRectAndRadius(rect, const Radius.circular(1.2)),
          box..color = const Color(0xFF6E7B91));
        canvas.drawRRect(RRect.fromRectAndRadius(rect, const Radius.circular(1.2)),
          Paint()..style = PaintingStyle.stroke..color = const Color(0xFFCFD8E6)..strokeWidth = 0.8);
        canvas.drawLine(Offset(rx + 2, ry + BreakoutEngine.cellH - 2),
            Offset(rx + BreakoutEngine.cellW - 2, ry + 2),
            Paint()..color = const Color(0xAA3A4558)..strokeWidth = 1.0);
        canvas.drawCircle(Offset(rx + 2.5, ry + 2.5), 0.9, Paint()..color = const Color(0xFFE8EDF5));
        continue;
      }
      canvas.drawRRect(RRect.fromRectAndRadius(rect, const Radius.circular(1.5)), box..color = col);
      if (power != null) {
        // 特殊道具砖：白色描边 + 道具字样
        canvas.drawRRect(RRect.fromRectAndRadius(rect, const Radius.circular(1.5)),
          Paint()..style = PaintingStyle.stroke..color = Colors.white..strokeWidth = 0.9);
        final tp = _cachedText(_powerCache, power.mark, power.mark,
            const TextStyle(color: Color(0xFF141824), fontSize: 6, fontWeight: FontWeight.bold));
        tp.paint(canvas, Offset(rx + (BreakoutEngine.cellW - tp.width) / 2, ry + 0.3));
      } else {
        final gi = BreakoutEngine.glyphIdx(i, e.level);
        if (gi < 8) {
          final key = '${gi % 8}_$ci';
          final tp = _cachedText(_glyphCache, key, _letters[gi % 8],
              const TextStyle(color: Color(0xCC101524), fontSize: 6.8, fontWeight: FontWeight.bold));
          tp.paint(canvas, Offset(rx + 2.2, ry + 0.1));
        } else {
          final cx = rx + BreakoutEngine.cellW / 2, cy = ry + BreakoutEngine.cellH / 2;
          final p = Paint()..color = const Color(0xAA101524);
          switch (gi % 4) {
            case 0: canvas.drawCircle(Offset(cx, cy), 2.1, p); break;
            case 1:
              canvas.drawPath(Path()..moveTo(cx, cy - 2.4)..lineTo(cx + 2.4, cy + 2)..lineTo(cx - 2.4, cy + 2)..close(), p);
              break;
            case 2:
              canvas.drawPath(Path()..moveTo(cx, cy - 2.5)..lineTo(cx + 2.5, cy)..lineTo(cx, cy + 2.5)..lineTo(cx - 2.5, cy)..close(), p);
              break;
            default:
              canvas.drawRect(Rect.fromLTWH(cx - 2.2, cy - 0.7, 4.4, 1.4), p);
              canvas.drawRect(Rect.fromLTWH(cx - 0.7, cy - 2.2, 1.4, 4.4), p);
          }
        }
        if (bomb) canvas.drawCircle(Offset(rx + BreakoutEngine.cellW - 2.2, ry + 2), 1.2, Paint()..color = Colors.white);
      }
    }
    // 护盾条
    if (e.shieldOn) {
      canvas.drawRect(Rect.fromLTWH(0, BreakoutEngine.ch - 4, BreakoutEngine.cw, 3),
        Paint()..color = const Color(0xCCB39DDB));
    }
    // 挡板
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromLTWH(e.paddleX, BreakoutEngine.paddleY, e.curPaddleW, 11),
        const Radius.circular(5.5)),
      Paint()..color = e.magnetOn ? const Color(0xFFF06292) : const Color(0xFF4ECDC4),
    );
    canvas.drawRect(
      Rect.fromLTWH(e.paddleX + 12, BreakoutEngine.paddleY + 3, e.curPaddleW - 24, 2),
      Paint()..color = Colors.white.withOpacity(0.55),
    );
    final ballPaint = Paint()..color = e.pierceOn ? const Color(0xFFFFB74D) : Colors.white;
    for (final ball in e.balls) {
      canvas.drawCircle(Offset(ball.x, ball.y), 3.2, ballPaint);
    }
    if (e.stuck) {
      final tp = _cachedText(_powerCache, 'launch', '按 A / Space 发球',
          const TextStyle(color: Colors.white70, fontSize: 13));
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
