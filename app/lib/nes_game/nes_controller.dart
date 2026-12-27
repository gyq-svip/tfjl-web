import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tfjl_assistant/nes_core/nes/apu/apu.dart' show apuSampleRate;
import 'package:tfjl_assistant/nes_core/nes/bus.dart';
import 'package:tfjl_assistant/nes_core/nes/cartridge/cartridge.dart';
import 'package:tfjl_assistant/nes_core/nes/event/event_bus.dart';
import 'package:tfjl_assistant/nes_core/nes/event/nes_event.dart';
import 'package:tfjl_assistant/nes_core/nes/nes.dart';
import 'package:tfjl_assistant/nes_core/nes/nes_state.dart';
import 'package:tfjl_assistant/pcm_player.dart';

/// 🕹 NES 模拟器控制器（NESd 0.6.0 纯 Dart 核心）
/// 负责加载 ROM、跑帧、输出画面与声音(48kHz PCM)、按键与 X/Y 连击。
class NesController {
  static const _soundKey = 'tfjl_nes_sound_on_v1';

  NES? nes;
  EventBus? eventBus;
  ui.Image? frame;
  String romName = '';
  bool paused = false;
  bool soundOn = true;
  int fps = 0;

  final _frameListeners = <VoidCallback>[];
  final _turboTimers = <NesButton, Timer>{};
  StreamSubscription<NesEvent>? _sub;
  bool _converting = false;
  int _frameCount = 0;
  DateTime? _fpsAt;

  // 低延迟 PCM 播放（48kHz 单声道 16-bit）
  PcmPlayer? _player;
  bool _wasPausedBeforeGba = false;

  // DSP：NES APU 输出是单极性（带明显直流偏置）且无低通，直接播放会闷/发毛刺
  // 这里做一阶去直流高通 + 一阶低通柔化 + 适度增益（近似 FC 功放耦合特性）
  Float32List _dspBuf = Float32List(0);
  double _dcPrevX = 0, _dcY = 0;
  double _lpY = 0;

  void addFrameListener(VoidCallback cb) => _frameListeners.add(cb);
  void removeFrameListener(VoidCallback cb) => _frameListeners.remove(cb);

  /// 进入游戏时调用：恢复游戏声音开关状态并初始化 PCM 输出
  Future<void> initAudio() async {
    try {
      soundOn = (await SharedPreferences.getInstance()).getBool(_soundKey) ?? true;
    } catch (_) {
      soundOn = true;
    }
    await _setupAudio();
  }

  Future<void> _setupAudio() async {
    if (_player?.isReady == true) return;
    try {
      final p = PcmPlayer(sampleRate: apuSampleRate, channels: 1);
      await p.setup();
      p.enabled = soundOn;
      _player = p;
    } catch (_) {
      _player = null;
    }
  }

  Future<void> setSound(bool v) async {
    soundOn = v;
    _player?.enabled = v;
    if (!v) _player?.clear();
    try {
      await (await SharedPreferences.getInstance()).setBool(_soundKey, v);
    } catch (_) {}
  }

  void _resetDsp() {
    _dcPrevX = 0;
    _dcY = 0;
    _lpY = 0;
  }

  void _enqueueSamples(Float32List samples) {
    if (!soundOn || samples.isEmpty) return;
    final player = _player;
    if (player == null) return;
    if (_dspBuf.length < samples.length) _dspBuf = Float32List(samples.length + 512);
    for (var i = 0; i < samples.length; i++) {
      final x = samples[i];
      // 去直流：y[n] = x[n] - x[n-1] + R*y[n-1]（fc≈38Hz @48k）
      _dcY = x - _dcPrevX + 0.995 * _dcY;
      _dcPrevX = x;
      // 低通：fc≈13kHz，柔化方波锯齿
      _lpY += 0.80 * (_dcY - _lpY);
      _dspBuf[i] = _lpY * 1.5;
    }
    player.writeMonoFloat32(Float32List.view(_dspBuf.buffer, 0, samples.length));
  }

  Future<void> loadAsset([String asset = 'assets/games/nes/contra.nes', String? name]) async {
    final data = await rootBundle.load(asset);
    await load(data.buffer.asUint8List(), name ?? asset.split('/').last);
  }

  Future<void> loadFile(String path, Uint8List bytes) async {
    await load(bytes, path.split(RegExp(r'[\\/]')).last);
  }

  Future<void> load(Uint8List bytes, String name) async {
    // 🔴 切游戏前必须彻底关闭上一个游戏：取消事件订阅 + 停掉旧主循环 + 清连击 + 释放音频
    //    旧实现直接覆盖 nes/_sub，旧 NES.run() 的 while(on) 循环会永远空转并继续推帧/推音频，
    //    每切一次就多一套引擎，表现为「切游戏越来越卡，退出重开就丝滑」。
    stopAllTurbo();
    await _sub?.cancel();
    _sub = null;
    await nes?.stopAndAwait();
    nes = null;
    eventBus = null;
    _converting = false;
    await _releaseAudio();
    final cart = Cartridge.fromFile(name, bytes);
    final bus = EventBus();
    final engine = NES(cartridge: cart, eventBus: bus);
    nes = engine;
    eventBus = bus;
    romName = name;
    paused = false;
    _resetDsp();
    engine.reset();

    _sub = bus.stream.listen((e) {
      if (e is FrameNesEvent) {
        _frameCount++;
        final now = DateTime.now();
        if (_fpsAt == null) _fpsAt = now;
        if (now.difference(_fpsAt!).inSeconds >= 1) {
          fps = _frameCount;
          _frameCount = 0;
          _fpsAt = now;
        }
        _enqueueSamples(e.samples);
        if (!_converting) _convertFrame();
      }
    });
    await _setupAudio();
    engine.run();
  }

  Future<void> _convertFrame() async {
    final engine = nes;
    if (engine == null) return;
    _converting = true;
    try {
      final fb = engine.ppu.frameBuffer;
      final buffer = await ui.ImmutableBuffer.fromUint8List(fb.pixels);
      final desc = ui.ImageDescriptor.raw(
        buffer,
        width: fb.width,
        height: fb.height,
        pixelFormat: ui.PixelFormat.rgba8888,
      );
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

  void press(NesButton b) => nes?.buttonDown(0, b);
  void release(NesButton b) => nes?.buttonUp(0, b);

  /// 连击（X/Y 用）：按住期间按 hz 频率自动连打
  void startTurbo(NesButton b, {int hz = 10}) {
    stopTurbo(b);
    press(b);
    var down = true;
    _turboTimers[b] = Timer.periodic(Duration(milliseconds: 1000 ~/ hz.clamp(1, 30)), (_) {
      down = !down;
      if (down) press(b); else release(b);
    });
  }

  void stopTurbo(NesButton b) {
    _turboTimers.remove(b)?.cancel();
    release(b);
  }

  void togglePause() {
    paused = !paused;
    if (paused) {
      nes?.pause();
      // 暂停立即静音：清空缓冲并重建 AudioTrack，残留在设备里的声音马上停
      final p = _player;
      if (p != null) {
        p.clear();
        p.restart();
      }
    } else {
      _resetDsp();
      nes?.unpause();
    }
  }

  void reset() {
    _resetDsp();
    _player?.clear();
    nes?.reset();
    paused = false;
    nes?.unpause();
  }

  /// 切到 GBA 页面前：彻底停掉 NES 主循环并释放 PCM 通道（保留内存状态，返回可续玩）
  Future<void> suspendForGba() async {
    _wasPausedBeforeGba = paused;
    stopAllTurbo();
    await _sub?.cancel();
    _sub = null;
    paused = true;
    await nes?.stopAndAwait();
    await _releaseAudio();
  }

  /// 从 GBA 页返回后：重新订阅并启动 NES 主循环，恢复音频与暂停状态
  Future<void> resumeFromGba() async {
    final engine = nes;
    final bus = eventBus;
    if (engine == null || bus == null) return;
    await _setupAudio();
    _sub = bus.stream.listen((e) {
      if (e is FrameNesEvent) {
        _frameCount++;
        final now = DateTime.now();
        if (_fpsAt == null) _fpsAt = now;
        if (now.difference(_fpsAt!).inSeconds >= 1) {
          fps = _frameCount;
          _frameCount = 0;
          _fpsAt = now;
        }
        _enqueueSamples(e.samples);
        if (!_converting) _convertFrame();
      }
    });
    if (!_wasPausedBeforeGba) {
      paused = false;
      engine.run();
    }
  }

  /// 保存当前进度快照（完整 CPU/PPU/APU/卡带状态，暂停瞬间取状态避免跑帧不一致）
  Future<Uint8List?> saveState() async {
    final engine = nes;
    if (engine == null) return null;
    final wasPaused = paused;
    if (!wasPaused) engine.pause();
    try {
      await Future<void>.delayed(const Duration(milliseconds: 20));
      return engine.state.serialize();
    } catch (_) {
      return null;
    } finally {
      if (!wasPaused) engine.unpause();
    }
  }

  /// 读取进度快照并恢复到当前游戏
  bool loadState(Uint8List bytes) {
    final engine = nes;
    if (engine == null) return false;
    final wasPaused = paused;
    if (!wasPaused) engine.pause();
    try {
      engine.state = NESState.fromBytes(bytes);
      return true;
    } catch (_) {
      return false;
    } finally {
      if (!wasPaused) engine.unpause();
    }
  }

  void stopAllTurbo() {
    for (final t in _turboTimers.values) t.cancel();
    _turboTimers.clear();
  }

  Future<void> _releaseAudio() async {
    final p = _player;
    _player = null;
    if (p != null) {
      try {
        await p.dispose();
      } catch (_) {}
    }
  }

  void dispose() {
    stopAllTurbo();
    _sub?.cancel();
    _sub = null;
    nes?.stop();
    nes = null;
    eventBus = null;
    frame?.dispose();
    frame = null;
    _releaseAudio();
  }
}
