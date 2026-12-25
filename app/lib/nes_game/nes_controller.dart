import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter_pcm_sound/flutter_pcm_sound.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tfjl_assistant/nes_core/nes/apu/apu.dart' show apuSampleRate;
import 'package:tfjl_assistant/nes_core/nes/bus.dart';
import 'package:tfjl_assistant/nes_core/nes/cartridge/cartridge.dart';
import 'package:tfjl_assistant/nes_core/nes/event/event_bus.dart';
import 'package:tfjl_assistant/nes_core/nes/event/nes_event.dart';
import 'package:tfjl_assistant/nes_core/nes/nes.dart';
import 'package:tfjl_assistant/nes_core/nes/nes_state.dart';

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
  bool _audioReady = false;
  bool _feeding = false;
  final List<int> _pcm = <int>[];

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
    if (_audioReady) return;
    try {
      await FlutterPcmSound.setup(sampleRate: apuSampleRate, channelCount: 1);
      await FlutterPcmSound.setFeedThreshold(apuSampleRate ~/ 30);
      FlutterPcmSound.setFeedCallback(_onFeed);
      _audioReady = true;
      // 主动起步，让原生侧开始触发低水位回调
      await FlutterPcmSound.feed(PcmArrayInt16.zeros(count: 800));
    } catch (_) {
      _audioReady = false;
    }
  }

  Future<void> setSound(bool v) async {
    soundOn = v;
    if (!v) _pcm.clear();
    try {
      await (await SharedPreferences.getInstance()).setBool(_soundKey, v);
    } catch (_) {}
  }

  void _onFeed(int remainingFrames) {
    if (!_audioReady || _feeding) return;
    _feeding = true;
    try {
      if (soundOn && _pcm.isNotEmpty) {
        final take = _pcm.length >= 2400 ? 2400 : _pcm.length; // ~50ms 一块
        final chunk = _pcm.sublist(0, take);
        _pcm.removeRange(0, take);
        FlutterPcmSound.feed(PcmArrayInt16.fromList(chunk));
      } else {
        // 静音填充，保持回调链不断（关闭声音/队列空时）
        FlutterPcmSound.feed(PcmArrayInt16.zeros(count: 800));
      }
    } catch (_) {}
    _feeding = false;
  }

  void _enqueueSamples(Float32List samples) {
    if (!soundOn || !_audioReady) return;
    for (final s in samples) {
      _pcm.add((s * 32767).clamp(-32768, 32767).toInt());
    }
    // 队列过长（>1.5秒）说明供数过快，丢弃旧样本避免延迟累积
    if (_pcm.length > apuSampleRate * 3) {
      _pcm.removeRange(0, _pcm.length - apuSampleRate);
    }
  }

  Future<void> loadAsset([String asset = 'assets/games/nes/contra.nes', String? name]) async {
    final data = await rootBundle.load(asset);
    await load(data.buffer.asUint8List(), name ?? asset.split('/').last);
  }

  Future<void> loadFile(String path, Uint8List bytes) async {
    await load(bytes, path.split(RegExp(r'[\\/]')).last);
  }

  Future<void> load(Uint8List bytes, String name) async {
    _releaseAudio();
    final cart = Cartridge.fromFile(name, bytes);
    final bus = EventBus();
    final engine = NES(cartridge: cart, eventBus: bus);
    nes = engine;
    eventBus = bus;
    romName = name;
    paused = false;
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
    if (paused) nes?.pause(); else nes?.resume();
  }

  void reset() {
    stopAllTurbo();
    _pcm.clear();
    nes?.reset();
    paused = false;
    nes?.resume();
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

  void _releaseAudio() {
    _pcm.clear();
    if (_audioReady) {
      FlutterPcmSound.setFeedCallback(null);
      FlutterPcmSound.release().catchError((_) {});
      _audioReady = false;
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
