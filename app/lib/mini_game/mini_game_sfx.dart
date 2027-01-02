import 'dart:math' as math;
import 'dart:typed_data';

import '../pcm_player.dart';

/// 🔊 内置原创街机游戏音效：纯 Dart 合成方波/三角波，零音频素材、零版权依赖。
/// 复用项目已有的低水位 PcmPlayer，避免 flutter_pcm_sound 回调风暴。
class MiniSfx {
  MiniSfx._();
  static final MiniSfx I = MiniSfx._();

  PcmPlayer? _player;
  bool enabled = true;

  Future<void> ensure() async {
    final p = _player;
    if (p != null && p.isReady) return;
    final np = PcmPlayer(sampleRate: 44100, channels: 1);
    try {
      await np.setup();
      _player = np;
    } catch (_) {}
  }

  bool get isReady => _player?.isReady == true;

  void setEnabled(bool v) => enabled = v;

  void dispose() {
    _player = null;
  }

  void play(String name) {
    if (!enabled) return;
    final p = _player;
    if (p == null || !p.isReady) return;
    try {
      p.writeInt16(_synth(name));
    } catch (_) {}
  }

  static const int _rate = 44100;

  Int16List _synth(String name) {
    // 每个音效由若干 (频率Hz, 持续ms, 音量) 音符组成，指数衰减包络
    final notes = switch (name) {
      'brick' => const [(620.0, 60, 13000)],
      'steel' => const [(980.0, 40, 10000), (1320.0, 35, 8000)],
      'gold' => const [(523.0, 55, 14000), (659.0, 55, 14000), (784.0, 55, 14000), (1046.0, 120, 16000)],
      'paddle' => const [(300.0, 55, 12000)],
      'lose' => const [(320.0, 110, 14000), (220.0, 130, 13000), (140.0, 160, 12000)],
      'rotate' => const [(480.0, 55, 12000), (640.0, 45, 11000)],
      'move' => const [(360.0, 35, 9000)],
      'drop' => const [(180.0, 85, 15000)],
      'clear' => const [(523.0, 55, 15000), (659.0, 55, 15000), (784.0, 55, 15000), (1046.0, 110, 17000)],
      'eat' => const [(740.0, 70, 13000)],
      'merge' => const [(580.0, 65, 12000)],
      'click' => const [(420.0, 30, 8000)],
      _ => const <(double, int, int)>[],
    };
    int total = 0;
    for (final n in notes) { total += (_rate * n.$2 ~/ 1000); }
    final out = Int16List(total);
    int idx = 0;
    for (final note in notes) {
      final freq = note.$1, ms = note.$2, amp = note.$3;
      final frames = _rate * ms ~/ 1000;
      for (int i = 0; i < frames && idx < total; i++, idx++) {
        final t = i / _rate;
        final env = math.exp(-5.0 * i / frames); // 快速衰减，干脆利落
        // 方波带轻微三角成分，模拟 8-bit 街机音色
        final phase = (freq * t) % 1.0;
        final sq = phase < 0.5 ? 1.0 : -1.0;
        final tri = 1.0 - 4.0 * (phase - 0.5).abs();
        out[idx] = (amp * env * (sq * 0.65 + tri * 0.35)).round().clamp(-32767, 32767);
      }
    }
    return out;
  }
}
