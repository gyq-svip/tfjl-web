import 'dart:async';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:tfjl_assistant/nes_core/nes/bus.dart';
import 'package:tfjl_assistant/nes_core/nes/cartridge/cartridge.dart';
import 'package:tfjl_assistant/nes_core/nes/event/event_bus.dart';
import 'package:tfjl_assistant/nes_core/nes/event/nes_event.dart';
import 'package:tfjl_assistant/nes_core/nes/nes.dart';

/// 🕹 NES 模拟器控制器（NESd 0.6.0 纯 Dart 核心）
/// 负责加载 ROM、跑帧、输出画面、按键与 X/Y 连击。
class NesController {
  NES? nes;
  EventBus? eventBus;
  ui.Image? frame;
  String romName = '';
  bool paused = false;
  int fps = 0;

  final _frameListeners = <VoidCallback>[];
  final _turboTimers = <NesButton, Timer>{};
  StreamSubscription<NesEvent>? _sub;
  bool _converting = false;
  int _frameCount = 0;
  DateTime? _fpsAt;

  void addFrameListener(VoidCallback cb) => _frameListeners.add(cb);
  void removeFrameListener(VoidCallback cb) => _frameListeners.remove(cb);

  Future<void> loadAsset() async {
    final data = await rootBundle.load('assets/roms/contra.nes');
    await load(data.buffer.asUint8List(), '超级玛丽 / 魂斗罗改版（内置）');
  }

  Future<void> loadFile(String path, Uint8List bytes) async {
    await load(bytes, path.split(RegExp(r'[\\/]')).last);
  }

  Future<void> load(Uint8List bytes, String name) async {
    dispose();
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
        if (!_converting) _convertFrame();
      }
    });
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
    nes?.reset();
    paused = false;
    nes?.resume();
  }

  void stopAllTurbo() {
    for (final t in _turboTimers.values) t.cancel();
    _turboTimers.clear();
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
  }
}
