import 'dart:ffi';
import 'dart:io';
import 'dart:typed_data';

import 'package:ffi/ffi.dart';

/// 🎮 GBA 核心（mGBA libretro 精简桥，原生库 libmgba_libretro.so）
/// 导出符号见 native_gba/mgba_libretro/src/platform/libretro/tfjl_gba_bridge.c
class GbaCore {
  GbaCore._(this._lib) {
    _init = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_gba_init');
    _deinit = _lib.lookupFunction<Void Function(), void Function()>('tfjl_gba_deinit');
    _setSystemDir = _lib.lookupFunction<Void Function(Pointer<Utf8>), void Function(Pointer<Utf8>)>('tfjl_gba_set_system_dir');
    _loadRom = _lib.lookupFunction<Int32 Function(Pointer<Utf8>), int Function(Pointer<Utf8>)>('tfjl_gba_load_rom');
    _unload = _lib.lookupFunction<Void Function(), void Function()>('tfjl_gba_unload_rom');
    _runFrame = _lib.lookupFunction<Void Function(), void Function()>('tfjl_gba_run_frame');
    _reset = _lib.lookupFunction<Void Function(), void Function()>('tfjl_gba_reset');
    _setButtons = _lib.lookupFunction<Void Function(Uint32), void Function(int)>('tfjl_gba_set_buttons');
    _frameW = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_gba_frame_width');
    _frameH = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_gba_frame_height');
    _hasFrame = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_gba_has_frame');
    _copyFrame = _lib.lookupFunction<Void Function(Pointer<Uint8>), void Function(Pointer<Uint8>)>('tfjl_gba_copy_frame_rgba');
    _getAudio = _lib.lookupFunction<Int32 Function(Pointer<Int16>, Int32), int Function(Pointer<Int16>, int)>('tfjl_gba_get_audio');
    _stateSize = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_gba_state_size');
    _saveState = _lib.lookupFunction<Int32 Function(Pointer<Uint8>, Int32), int Function(Pointer<Uint8>, int)>('tfjl_gba_save_state');
    _loadState = _lib.lookupFunction<Int32 Function(Pointer<Uint8>, Int32), int Function(Pointer<Uint8>, int)>('tfjl_gba_load_state');
    _sramSize = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_gba_sram_size');
    _getSram = _lib.lookupFunction<Int32 Function(Pointer<Uint8>, Int32), int Function(Pointer<Uint8>, int)>('tfjl_gba_get_sram');
    _setSram = _lib.lookupFunction<Int32 Function(Pointer<Uint8>, Int32), int Function(Pointer<Uint8>, int)>('tfjl_gba_set_sram');
  }

  final DynamicLibrary _lib;
  late final int Function() _init;
  late final void Function() _deinit;
  late final void Function(Pointer<Utf8>) _setSystemDir;
  late final int Function(Pointer<Utf8>) _loadRom;
  late final void Function() _unload;
  late final void Function() _runFrame;
  late final void Function() _reset;
  late final void Function(int) _setButtons;
  late final int Function() _frameW;
  late final int Function() _frameH;
  late final int Function() _hasFrame;
  late final void Function(Pointer<Uint8>) _copyFrame;
  late final int Function(Pointer<Int16>, int) _getAudio;
  late final int Function() _stateSize;
  late final int Function(Pointer<Uint8>, int) _saveState;
  late final int Function(Pointer<Uint8>, int) _loadState;
  late final int Function() _sramSize;
  late final int Function(Pointer<Uint8>, int) _getSram;
  late final int Function(Pointer<Uint8>, int) _setSram;

  bool _inited = false;
  bool _romLoaded = false;
  int _frameWCache = 240;
  int _frameHCache = 160;
  Pointer<Uint8>? _rgba;
  Pointer<Int16>? _audio;
  static const int _audioCapacity = 8192; // 帧数（立体声）

  static GbaCore? tryOpen() {
    try {
      if (Platform.isAndroid) {
        return GbaCore._(DynamicLibrary.open('libmgba_libretro.so'));
      }
      if (Platform.isIOS) {
        return GbaCore._(DynamicLibrary.process());
      }
    } catch (_) {}
    return null;
  }

  bool get isRomLoaded => _romLoaded;
  int get frameWidth => _frameWCache;
  int get frameHeight => _frameHCache;
  bool get hasFrame => _inited && _romLoaded && _hasFrame() != 0;

  void ensureInit(String systemDir) {
    if (_inited) return;
    _init();
    final dir = systemDir.toNativeUtf8();
    try {
      _setSystemDir(dir);
    } finally {
      malloc.free(dir);
    }
    _rgba ??= malloc.allocate<Uint8>(240 * 160 * 4);
    _audio ??= malloc.allocate<Int16>(_audioCapacity * 2);
    _inited = true;
  }

  /// 加载 ROM，成功返回 true
  bool loadRom(String path) {
    if (!_inited) return false;
    if (_romLoaded) {
      _unload();
      _romLoaded = false;
    }
    final p = path.toNativeUtf8();
    try {
      final ok = _loadRom(p) != 0;
      _romLoaded = ok;
      if (ok) {
        _frameWCache = _frameW();
        _frameHCache = _frameH();
      } else {
        _frameWCache = 240;
        _frameHCache = 160;
      }
      return ok;
    } finally {
      malloc.free(p);
    }
  }

  void unloadRom() {
    if (!_inited || !_romLoaded) return;
    _unload();
    _romLoaded = false;
  }

  void runFrame() {
    if (!_inited || !_romLoaded) return;
    _runFrame();
    _frameWCache = _frameW();
    _frameHCache = _frameH();
  }

  void reset() {
    if (!_inited || !_romLoaded) return;
    _reset();
  }

  void setButtons(int mask) {
    if (!_inited) return;
    _setButtons(mask & 0xFFFF);
  }

  /// 取当前帧 RGBA8888 像素（复用内部缓冲，调用方尽快使用）
  Uint8List? copyFrameRgba() {
    final buf = _rgba;
    if (buf == null || !hasFrame) return null;
    final w = _frameWCache, h = _frameHCache;
    if (w <= 0 || h <= 0) return null;
    _copyFrame(buf);
    return buf.asTypedList(w * h * 4);
  }

  /// 取音频（立体声交错 int16，返回帧数；每帧 2 个 int16）
  Int16List getAudio() {
    final buf = _audio;
    if (buf == null || !_inited) return Int16List(0);
    final n = _getAudio(buf, _audioCapacity);
    if (n <= 0) return Int16List(0);
    return Int16List.fromList(buf.asTypedList(n * 2));
  }

  int get stateSize => _inited ? _stateSize() : 0;

  Uint8List? saveState() {
    if (!_inited || !_romLoaded) return null;
    final sz = _stateSize();
    if (sz <= 0) return null;
    final buf = malloc.allocate<Uint8>(sz);
    try {
      final written = _saveState(buf, sz);
      if (written <= 0) return null;
      return Uint8List.fromList(buf.asTypedList(written));
    } finally {
      malloc.free(buf);
    }
  }

  bool loadState(Uint8List data) {
    if (!_inited || !_romLoaded || data.isEmpty) return false;
    final buf = malloc.allocate<Uint8>(data.length);
    try {
      buf.asTypedList(data.length).setAll(0, data);
      return _loadState(buf, data.length) != 0;
    } finally {
      malloc.free(buf);
    }
  }

  Uint8List? readSram() {
    if (!_inited || !_romLoaded) return null;
    final sz = _sramSize();
    if (sz <= 0) return null;
    final buf = malloc.allocate<Uint8>(sz);
    try {
      final n = _getSram(buf, sz);
      if (n <= 0) return null;
      return Uint8List.fromList(buf.asTypedList(n));
    } finally {
      malloc.free(buf);
    }
  }

  bool writeSram(Uint8List data) {
    if (!_inited || !_romLoaded || data.isEmpty) return false;
    final buf = malloc.allocate<Uint8>(data.length);
    try {
      buf.asTypedList(data.length).setAll(0, data);
      return _setSram(buf, data.length) > 0;
    } finally {
      malloc.free(buf);
    }
  }

  void dispose() {
    if (_romLoaded) {
      try { _unload(); } catch (_) {}
      _romLoaded = false;
    }
    if (_inited) {
      try { _deinit(); } catch (_) {}
      _inited = false;
    }
    if (_rgba != null) { malloc.free(_rgba!); _rgba = null; }
    if (_audio != null) { malloc.free(_audio!); _audio = null; }
  }
}
