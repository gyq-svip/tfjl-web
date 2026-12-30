import 'dart:ffi';
import 'dart:io';
import 'dart:typed_data';

import 'package:ffi/ffi.dart';

/// 🕹 街机核心（FBNeo PGM libretro 精简桥，原生库 libfbneo_pgm_libretro.so）
/// 导出符号见 native_arcade/libretro/FBNeo-master/src/burner/libretro/tfjl_pgm_bridge.c
/// 版权边界：仅接入开源模拟器核心，不含任何 ROM/BIOS；由用户在本地自行导入 pgm.zip 与游戏 zip。
class ArcadeCore {
  ArcadeCore._(this._lib) {
    _init = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_pgm_init');
    _deinit = _lib.lookupFunction<Void Function(), void Function()>('tfjl_pgm_deinit');
    _setSystemDir = _lib.lookupFunction<Void Function(Pointer<Utf8>), void Function(Pointer<Utf8>)>('tfjl_pgm_set_system_dir');
    _loadGame = _lib.lookupFunction<Int32 Function(Pointer<Utf8>), int Function(Pointer<Utf8>)>('tfjl_pgm_load_game');
    _unload = _lib.lookupFunction<Void Function(), void Function()>('tfjl_pgm_unload_game');
    _runFrame = _lib.lookupFunction<Void Function(), void Function()>('tfjl_pgm_run_frame');
    _reset = _lib.lookupFunction<Void Function(), void Function()>('tfjl_pgm_reset');
    _setButtons = _lib.lookupFunction<Void Function(Uint32), void Function(int)>('tfjl_pgm_set_buttons');
    _frameW = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_pgm_frame_width');
    _frameH = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_pgm_frame_height');
    _hasFrame = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_pgm_has_frame');
    _getAvInfo = _lib.lookupFunction<Void Function(Pointer<Int32>, Pointer<Int32>), void Function(Pointer<Int32>, Pointer<Int32>)>('tfjl_pgm_get_av_info');
    _copyFrame = _lib.lookupFunction<Void Function(Pointer<Uint8>), void Function(Pointer<Uint8>)>('tfjl_pgm_copy_frame_rgba');
    _getAudio = _lib.lookupFunction<Int32 Function(Pointer<Int16>, Int32), int Function(Pointer<Int16>, int)>('tfjl_pgm_get_audio');
    _clearAudio = _lib.lookupFunction<Void Function(), void Function()>('tfjl_pgm_clear_audio');
    _stateSize = _lib.lookupFunction<Int32 Function(), int Function()>('tfjl_pgm_state_size');
    _saveState = _lib.lookupFunction<Int32 Function(Pointer<Uint8>, Int32), int Function(Pointer<Uint8>, int)>('tfjl_pgm_save_state');
    _loadState = _lib.lookupFunction<Int32 Function(Pointer<Uint8>, Int32), int Function(Pointer<Uint8>, int)>('tfjl_pgm_load_state');
  }

  final DynamicLibrary _lib;
  late final int Function() _init;
  late final void Function() _deinit;
  late final void Function(Pointer<Utf8>) _setSystemDir;
  late final int Function(Pointer<Utf8>) _loadGame;
  late final void Function() _unload;
  late final void Function() _runFrame;
  late final void Function() _reset;
  late final void Function(int) _setButtons;
  late final int Function() _frameW;
  late final int Function() _frameH;
  late final int Function() _hasFrame;
  late final void Function(Pointer<Int32>, Pointer<Int32>) _getAvInfo;
  late final void Function(Pointer<Uint8>) _copyFrame;
  late final int Function(Pointer<Int16>, int) _getAudio;
  late final void Function() _clearAudio;
  late final int Function() _stateSize;
  late final int Function(Pointer<Uint8>, int) _saveState;
  late final int Function(Pointer<Uint8>, int) _loadState;

  bool _inited = false;
  bool _gameLoaded = false;
  int _frameWCache = 448;
  int _frameHCache = 224;
  int _fps = 60;
  int _sampleRate = 48000;
  Pointer<Uint8>? _rgba;
  Pointer<Int16>? _audio;
  static const int _audioCapacity = 16384; // 立体声帧数

  static ArcadeCore? tryOpen() {
    try {
      if (Platform.isAndroid) {
        final lib = DynamicLibrary.open('libfbneo_pgm_libretro.so');
        if (lib.providesSymbol('tfjl_pgm_init')) return ArcadeCore._(lib);
      }
      if (Platform.isIOS) {
        // iOS 侧为静态库，已 -force_load 链接进 Runner 可执行文件
        final lib = DynamicLibrary.process();
        if (lib.providesSymbol('tfjl_pgm_init')) return ArcadeCore._(lib);
      }
    } catch (_) {}
    return null;
  }

  bool get isGameLoaded => _gameLoaded;
  int get frameWidth => _frameWCache;
  int get frameHeight => _frameHCache;
  int get fps => _fps;
  int get sampleRate => _sampleRate;
  bool get hasFrame => _inited && _gameLoaded && _hasFrame() != 0;

  void ensureInit(String systemDir) {
    if (_inited) return;
    _init();
    final dir = systemDir.toNativeUtf8();
    try {
      _setSystemDir(dir);
    } finally {
      malloc.free(dir);
    }
    _readAvInfo();
    _rgba ??= malloc.allocate<Uint8>(640 * 512 * 4);
    _audio ??= malloc.allocate<Int16>(_audioCapacity * 2);
    _inited = true;
  }

  void _readAvInfo() {
    final pFps = malloc.allocate<Int32>(1);
    final pRate = malloc.allocate<Int32>(1);
    try {
      _getAvInfo(pFps, pRate);
      final f = pFps.value;
      final r = pRate.value;
      if (f >= 15 && f <= 120) _fps = f;
      if (r >= 8000 && r <= 96000) _sampleRate = r;
    } catch (_) {} finally {
      malloc.free(pFps);
      malloc.free(pRate);
    }
  }

  /// 加载本地游戏 zip（如 orlegend.zip）；BIOS pgm.zip 需位于 systemDir
  bool loadGame(String path) {
    if (!_inited) return false;
    if (_gameLoaded) {
      _unload();
      _gameLoaded = false;
    }
    final p = path.toNativeUtf8();
    try {
      final ok = _loadGame(p) != 0;
      _gameLoaded = ok;
      if (ok) {
        _readAvInfo();
        _frameWCache = _frameW();
        _frameHCache = _frameH();
      } else {
        _frameWCache = 448;
        _frameHCache = 224;
      }
      return ok;
    } finally {
      malloc.free(p);
    }
  }

  void unloadGame() {
    if (!_inited || !_gameLoaded) return;
    _unload();
    _gameLoaded = false;
  }

  void runFrame() {
    if (!_inited || !_gameLoaded) return;
    _runFrame();
    _frameWCache = _frameW();
    _frameHCache = _frameH();
  }

  void reset() {
    if (!_inited || !_gameLoaded) return;
    _reset();
  }

  void setButtons(int mask) {
    if (!_inited) return;
    _setButtons(mask & 0xFFFF);
  }

  /// 当前帧 RGBA8888（复用内部缓冲，调用方应尽快拷贝）
  Uint8List? copyFrameRgba() {
    final buf = _rgba;
    if (buf == null || !hasFrame) return null;
    final w = _frameWCache, h = _frameHCache;
    if (w <= 0 || h <= 0 || w > 640 || h > 512) return null;
    _copyFrame(buf);
    return buf.asTypedList(w * h * 4);
  }

  /// 取音频（立体声交错 int16，返回帧数）
  Int16List getAudio() {
    final buf = _audio;
    if (buf == null || !_inited) return Int16List(0);
    final n = _getAudio(buf, _audioCapacity);
    if (n <= 0) return Int16List(0);
    return Int16List.fromList(buf.asTypedList(n * 2));
  }

  void clearAudio() {
    if (_inited) _clearAudio();
  }

  int get stateSize => _inited ? _stateSize() : 0;

  Uint8List? saveState() {
    if (!_inited || !_gameLoaded) return null;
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
    if (!_inited || !_gameLoaded || data.isEmpty) return false;
    final buf = malloc.allocate<Uint8>(data.length);
    try {
      buf.asTypedList(data.length).setAll(0, data);
      return _loadState(buf, data.length) != 0;
    } finally {
      malloc.free(buf);
    }
  }

  void dispose() {
    if (_gameLoaded) {
      try { _unload(); } catch (_) {}
      _gameLoaded = false;
    }
    if (_inited) {
      try { _deinit(); } catch (_) {}
      _inited = false;
    }
    if (_rgba != null) { malloc.free(_rgba!); _rgba = null; }
    if (_audio != null) { malloc.free(_audio!); _audio = null; }
  }
}

/// libretro joypad 键位常量（与 tfjl_pgm_bridge.c 的 mask 位一致）
class ArcadeBtn {
  static const int b = 0;         // 街机 A（轻拳）
  static const int y = 1;         // 街机 B（重拳）
  static const int select = 2;
  static const int start = 3;
  static const int up = 4;
  static const int down = 5;
  static const int left = 6;
  static const int right = 7;
  static const int a = 8;         // 街机 C（脚）
  static const int x = 9;         // 街机 D
  static const int l = 10;
  static const int r = 11;
}
