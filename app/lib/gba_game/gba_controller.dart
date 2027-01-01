import 'dart:async';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';

import 'gba_core.dart';
import '../pcm_player.dart';

/// 🎮 GBA 控制器：驱动 mGBA 核心跑帧、转画面、连续重采样音频(65536→48000)、按键与存档
class GbaController {
  GbaCore? core;
  ui.Image? frame;
  String romName = '';
  bool paused = false;
  int fpsCount = 0;

  Timer? _timer;
  final _frameListeners = <VoidCallback>[];
  bool _converting = false;
  int _frameCount = 0;
  DateTime? _fpsAt;

  // 音频输出（48kHz 立体声 16-bit）
  PcmPlayer? _player;
  bool _soundOn = true;
  bool get soundOn => _soundOn;
  set soundOn(bool v) {
    if (_soundOn == v) return;
    _soundOn = v;
    if (!v) _player?.clear();
  }

  // 连续线性重采样状态（跨 retro_run 帧保持相位与上一帧尾样本，避免帧边界断点/音高漂移）
  static const double _srcRate = 65536;
  static const int _dstRate = 48000;
  static const double _ratio = _srcRate / _dstRate; // 1.36533...
  static const double _gbaFrameUs = 1000000.0 * 280896 / 16777216; // 16742.7us（59.7275fps）
  double _phase = 0;
  int _prevL = 0, _prevR = 0;
  bool _hasPrev = false;
  double _lpL = 0, _lpR = 0; // 输出端一阶低通（fc≈15kHz），柔化 65536→48000 重采样锯齿
  Int16List _outBuf = Int16List(4096);
  Uint8List? _pixelCopy;

  // 帧节奏：按墙钟补帧，Timer 抖动不拖慢/推快模拟速度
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
    final c = GbaCore.tryOpen();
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
    await _setupAudio();
  }

  Future<void> _setupAudio() async {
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
    _player?.clear();
  }

  /// 65536Hz 立体声 → 48000Hz 线性重采样（跨帧连续）后写入播放队列
  void _enqueueAudio(Int16List src) {
    if (!_soundOn || src.isEmpty) return;
    final player = _player;
    if (player == null) return;
    final inFrames = src.length >> 1;
    if (inFrames <= 0) return;
    if (!_hasPrev) {
      _prevL = src[0];
      _prevR = src[1];
      _hasPrev = true;
    }
    final maxOutFrames = ((inFrames + 2) / _ratio).ceil() + 2;
    if (_outBuf.length < maxOutFrames * 2) {
      _outBuf = Int16List(maxOutFrames * 4);
    }
    var out = 0;
    double pos = _phase;
    final double limit = inFrames - 1.0;
    while (pos <= limit) {
      final int i = pos.floor();
      final double frac = pos - i;
      int l, r;
      if (i < 0) {
        // 上一帧末尾样本(prev) → 本帧首样本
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
      pos += _ratio;
    }
    _phase = pos - inFrames; // 留在 (-1, 1) 的跨帧相位
    _prevL = src[(inFrames - 1) * 2];
    _prevR = src[(inFrames - 1) * 2 + 1];
    if (out > 0) player.writeInt16(_outBuf, 0, out * 2);
  }

  bool loadRomFile(String path, String name, {String? savPath}) {
    final c = core;
    if (c == null) return false;
    final ok = c.loadRom(path);
    if (!ok) return false;
    romName = name;
    paused = false;
    _buttons = 0;
    _resetAudioState();
    _clock?.reset();
    _nextDueUs = 0;
    if (savPath != null) _loadSramIfExists(c, savPath);
    return true;
  }

  void _loadSramIfExists(GbaCore c, String path) {
    try {
      final f = File(path);
      if (f.existsSync()) c.writeSram(f.readAsBytesSync());
    } catch (_) {}
  }

  void saveSramIf(String path) {
    final c = core;
    if (c == null) return;
    try {
      final data = c.readSram();
      if (data != null && data.isNotEmpty) File(path).writeAsBytesSync(data);
    } catch (_) {}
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
      // 暂停时重新对齐时钟，恢复后不会瞬间补一大堆帧
      _clock?.reset();
      _nextDueUs = 0;
      return;
    }
    final clock = _clock;
    if (clock == null) return;
    final double nowUs = clock.elapsedMicroseconds.toDouble();
    var ran = 0;
    while (ran < _maxCatchUpFrames && nowUs >= _nextDueUs) {
      try {
        c.runFrame();
        _enqueueAudio(c.getAudio());
      } catch (_) {
        break;
      }
      _nextDueUs += _gbaFrameUs;
      ran++;
      _frameCount++;
      final now = DateTime.now();
      if (_fpsAt == null) _fpsAt = now;
      if (now.difference(_fpsAt!).inSeconds >= 1) {
        fpsCount = _frameCount;
        if (const bool.fromEnvironment('TFJL_AUDIO_DEBUG')) {
          debugPrint('[GBADBG] fps=$fpsCount paused=$paused');
        }
        _frameCount = 0;
        _fpsAt = now;
      }
    }
    // 长时间卡顿/后台切回后重新对齐，避免追帧螺旋
    if (nowUs - _nextDueUs > 200000) {
      _nextDueUs = nowUs;
    }
    if (ran > 0 && !_converting) _convertFrame(c);
  }

  Future<void> _convertFrame(GbaCore c) async {
    final pixels = c.copyFrameRgba();
    if (pixels == null) return;
    final w = c.frameWidth, h = c.frameHeight;
    _converting = true;
    try {
      // 复用像素缓冲，避免每帧分配 150KB+ 引发 GC 卡顿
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
    stopAllTurbo();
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

/// libretro joypad 键位常量（与 tfjl_gba_bridge.c 的 mask 位一致）
class GbaBtn {
  static const int b = 0;
  static const int y = 1;
  static const int select = 2;
  static const int start = 3;
  static const int up = 4;
  static const int down = 5;
  static const int left = 6;
  static const int right = 7;
  static const int a = 8;
  static const int x = 9;
  static const int l = 10;
  static const int r = 11;
}
