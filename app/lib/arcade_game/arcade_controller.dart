import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';

import '../pcm_player.dart';
import 'arcade_core.dart';

/// 🕹 街机控制器：驱动 FBNeo PGM 核心跑帧、转画面、音频重采样(44100/48000→48000)、按键与存档
class ArcadeController {
  ArcadeCore? core;
  ui.Image? frame;
  String gameName = '';
  bool paused = false;
  int fpsCount = 0;

  Timer? _timer;
  final _frameListeners = <VoidCallback>[];
  bool _converting = false;
  int _frameCount = 0;
  DateTime? _fpsAt;

  static const int _dstRate = 48000;
  PcmPlayer? _player;
  bool _soundOn = true;
  bool get soundOn => _soundOn;
  set soundOn(bool v) {
    if (_soundOn == v) return;
    _soundOn = v;
    if (!v) _player?.clear();
  }

  // 连续线性重采样状态（跨帧保持相位，避免帧边界断点/音高漂移）
  double _phase = 0;
  int _prevL = 0, _prevR = 0;
  bool _hasPrev = false;
  double _lpL = 0, _lpR = 0;
  Int16List _outBuf = Int16List(4096);
  Uint8List? _pixelCopy;

  Stopwatch? _clock;
  double _nextDueUs = 0;
  static const int _tickMs = 4;
  static const int _maxCatchUpFrames = 3;

  int _buttons = 0;

  bool get available => core != null;
  bool get isRunning => _timer != null;

  void addFrameListener(VoidCallback cb) => _frameListeners.add(cb);
  void removeFrameListener(VoidCallback cb) => _frameListeners.remove(cb);

  bool init(String systemDir) {
    final c = ArcadeCore.tryOpen();
    if (c == null) return false;
    try {
      c.ensureInit(systemDir);
    } catch (_) {
      c.dispose();
      return false;
    }
    core = c;
    return true;
  }

  Future<void> initAudio({bool enable = true}) async {
    _soundOn = enable;
    if (_player?.isReady == true) return;
    try {
      final p = PcmPlayer(sampleRate: _dstRate, channels: 2);
      await p.setup();
      _player = p;
    } catch (_) {
      _player = null;
    }
  }

  void _resetAudioState() {
    _phase = 0;
    _prevL = 0;
    _prevR = 0;
    _hasPrev = false;
    _lpL = 0;
    _lpR = 0;
    core?.clearAudio();
    _player?.clear();
  }

  /// 线性重采样到 48kHz 立体声后写入播放队列
  void _enqueueAudio(Int16List src) {
    if (!_soundOn || src.isEmpty) return;
    final player = _player;
    final c = core;
    if (player == null || c == null) return;
    final inFrames = src.length >> 1;
    if (inFrames <= 0) return;
    final srcRate = c.sampleRate;
    if (srcRate <= 0) return;
    final double ratio = srcRate / _dstRate;
    if (!_hasPrev) {
      _prevL = src[0];
      _prevR = src[1];
      _hasPrev = true;
    }
    final maxOutFrames = ((inFrames / ratio).ceil() + 4).clamp(1, 8192).toInt();
    if (_outBuf.length < maxOutFrames * 2) {
      _outBuf = Int16List(maxOutFrames * 4);
    }
    var out = 0;
    double pos = _phase;
    final double limit = inFrames - 1.0;
    while (pos <= limit && out < maxOutFrames) {
      final int i = pos.floor();
      final double frac = pos - i;
      int l, r;
      if (i < 0) {
        l = frac <= 0 ? _prevL : (_prevL + (src[0] - _prevL) * frac).round();
        r = frac <= 0 ? _prevR : (_prevR + (src[1] - _prevR) * frac).round();
      } else {
        final int base = i * 2;
        if (frac == 0.0 || i >= inFrames - 1) {
          l = src[base];
          r = src[base + 1];
        } else {
          l = (src[base] + (src[base + 2] - src[base]) * frac).round();
          r = (src[base + 1] + (src[base + 3] - src[base + 1]) * frac).round();
        }
      }
      _lpL += 0.86 * (l - _lpL);
      _lpR += 0.86 * (r - _lpR);
      _outBuf[out * 2] = _lpL.round();
      _outBuf[out * 2 + 1] = _lpR.round();
      out++;
      pos += ratio;
    }
    _phase = pos - inFrames;
    _prevL = src[(inFrames - 1) * 2];
    _prevR = src[(inFrames - 1) * 2 + 1];
    if (out > 0) player.writeInt16(_outBuf, 0, out * 2);
  }

  bool loadGameFile(String path, String name) {
    final c = core;
    if (c == null) return false;
    final ok = c.loadGame(path);
    if (!ok) return false;
    gameName = name;
    paused = false;
    _buttons = 0;
    _resetAudioState();
    _clock?.reset();
    _nextDueUs = 0;
    return true;
  }

  void start() {
    if (_timer != null) return;
    _clock = Stopwatch()..start();
    _nextDueUs = 0;
    _timer = Timer.periodic(const Duration(milliseconds: _tickMs), (_) => _tick());
  }

  void _tick() {
    final c = core;
    if (c == null) return;
    if (paused) {
      _clock?.reset();
      _nextDueUs = 0;
      return;
    }
    final clock = _clock;
    if (clock == null) return;
    final double nowUs = clock.elapsedMicroseconds.toDouble();
    final double frameUs = 1000000.0 / (c.fps > 0 ? c.fps : 60);
    var ran = 0;
    while (ran < _maxCatchUpFrames && nowUs >= _nextDueUs) {
      try {
        c.runFrame();
        _enqueueAudio(c.getAudio());
      } catch (_) {
        break;
      }
      _nextDueUs += frameUs;
      ran++;
      _frameCount++;
      final now = DateTime.now();
      if (_fpsAt == null) _fpsAt = now;
      if (now.difference(_fpsAt!).inSeconds >= 1) {
        fpsCount = _frameCount;
        if (const bool.fromEnvironment('TFJL_AUDIO_DEBUG')) {
          debugPrint('[ARCADEDBG] fps=$fpsCount paused=$paused');
        }
        _frameCount = 0;
        _fpsAt = now;
      }
    }
    if (nowUs - _nextDueUs > 200000) {
      _nextDueUs = nowUs;
    }
    if (ran > 0 && !_converting) _convertFrame(c);
  }

  Future<void> _convertFrame(ArcadeCore c) async {
    final pixels = c.copyFrameRgba();
    if (pixels == null) return;
    final w = c.frameWidth, h = c.frameHeight;
    _converting = true;
    try {
      final copy = _pixelCopy;
      final Uint8List src;
      if (copy != null && copy.length == pixels.length) {
        copy.setAll(0, pixels);
        src = copy;
      } else {
        _pixelCopy = Uint8List.fromList(pixels);
        src = _pixelCopy!;
      }
      final buf = await ui.ImmutableBuffer.fromUint8List(src);
      final desc = ui.ImageDescriptor.raw(buf, width: w, height: h, pixelFormat: ui.PixelFormat.rgba8888);
      final codec = await desc.instantiateCodec();
      final f = await codec.getNextFrame();
      frame?.dispose();
      frame = f.image;
      desc.dispose();
      for (final cb in _frameListeners) {
        cb();
      }
    } catch (_) {}
    _converting = false;
  }

  void setButtons(int mask) {
    if (mask == _buttons) return;
    _buttons = mask;
    core?.setButtons(mask);
  }

  void pressButton(int bit) => setButtons(_buttons | (1 << bit));
  void releaseButton(int bit) => setButtons(_buttons & ~(1 << bit));

  final _turboTimers = <int, Timer>{};

  /// 连发（X 连跳 / Y 连发 / 宏连发）：按住期间按 hz 频率自动反复按下松开
  void startTurbo(int bit, {int hz = 10}) {
    stopTurbo(bit);
    pressButton(bit);
    var down = true;
    _turboTimers[bit] = Timer.periodic(Duration(milliseconds: 1000 ~/ hz.clamp(1, 30)), (_) {
      down = !down;
      if (down) pressButton(bit); else releaseButton(bit);
    });
  }

  void stopTurbo(int bit) {
    _turboTimers.remove(bit)?.cancel();
    releaseButton(bit);
  }

  void stopAllTurbo() {
    for (final t in _turboTimers.values) t.cancel();
    _turboTimers.clear();
  }

  void togglePause() {
    paused = !paused;
    if (paused) {
      final p = _player;
      if (p != null) {
        p.clear();
        p.restart();
      }
    } else {
      _clock?.reset();
      _nextDueUs = 0;
    }
  }

  void reset() {
    _resetAudioState();
    _clock?.reset();
    _nextDueUs = 0;
    core?.reset();
    paused = false;
  }

  Uint8List? saveState() => core?.saveState();

  bool loadState(Uint8List data) {
    final ok = core?.loadState(data) ?? false;
    if (ok) _resetAudioState();
    return ok;
  }

  void stop() {
    stopAllTurbo();
    _timer?.cancel();
    _timer = null;
  }

  void dispose() {
    stop();
    final p = _player;
    _player = null;
    if (p != null) {
      try { p.dispose(); } catch (_) {}
    }
    frame?.dispose();
    frame = null;
    core?.dispose();
    core = null;
  }
}
