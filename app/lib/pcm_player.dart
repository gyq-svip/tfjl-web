import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter_pcm_sound/flutter_pcm_sound.dart';

/// 稳定的 PCM 流播放器（flutter_pcm_sound 封装，NES / GBA 共用）
///
/// 关键约束（此前 NES 卡顿、GBA 哒哒声的根因）：
///  - flutter_pcm_sound 的 feed 回调是「每次 feed 只触发一次低水位事件」；
///  - 若回调里喂的数据量 ≤ 阈值，会立刻再次触发回调 → 形成死循环风暴，把主 isolate 打满；
///  - 这里固定每次回调都喂满一个 chunk（默认 100ms，阈值 50ms），
///    缓冲不足时补静音到满，保证回调节奏恒定为约 100ms 一次，绝不风暴。
class PcmPlayer {
  PcmPlayer({required this.sampleRate, required this.channels})
      : _chunkFrames = (sampleRate ~/ 8).clamp(256, 8192),
        _thresholdFrames = (sampleRate ~/ 12).clamp(128, 4096),
        _capacity = (sampleRate * channels * 0.6).round() {
    _chunk = Int16List(_chunkFrames * channels);
    _ring = Int16List(_capacity);
  }

  final int sampleRate;
  final int channels;
  final int _chunkFrames; // 每次回调喂的帧数（100ms）
  final int _thresholdFrames; // 低水位阈值（50ms）
  final int _capacity; // 环形缓冲容量（采样点，约 2 秒）

  late Int16List _chunk;
  late Int16List _ring;
  int _readPos = 0;
  int _writePos = 0;
  int _size = 0; // 已缓冲采样点数

  bool _ready = false;
  bool _disposed = false;
  bool enabled = true;

  // 诊断统计（仅 --dart-define=TFJL_AUDIO_DEBUG=true 时输出）
  static const bool _dbg = bool.fromEnvironment('TFJL_AUDIO_DEBUG');
  int _dbgFeeds = 0;
  int _dbgZeroFeeds = 0;
  int _dbgMinAvail = -1;
  int _dbgPadFrames = 0;
  final Stopwatch _dbgClock = Stopwatch()..start();

  bool get isReady => _ready;

  Future<void> setup() async {
    if (_ready || _disposed) return;
    await FlutterPcmSound.setup(sampleRate: sampleRate, channelCount: channels);
    await FlutterPcmSound.setFeedThreshold(_thresholdFrames);
    FlutterPcmSound.setFeedCallback(_onFeed);
    _ready = true;
    // 起步：喂一个静音 chunk 启动播放线程与回调链
    _chunk.fillRange(0, _chunk.length, 0);
    await FlutterPcmSound.feed(PcmArrayInt16.fromList(_chunk));
  }

  /// 写入交错 int16 采样（长度应为 channels 的倍数）
  void writeInt16(Int16List src, [int offset = 0, int? count]) {
    if (_disposed || !_ready) return;
    final n = count ?? (src.length - offset);
    if (n <= 0) return;
    // 溢出时丢弃最旧数据，限制延迟在约 2 秒内
    if (_size + n > _capacity) {
      final drop = _size + n - _capacity;
      _readPos = (_readPos + drop) % _capacity;
      _size -= drop;
      if (_size < 0) _size = 0;
    }
    var remaining = n;
    var si = offset;
    while (remaining > 0) {
      final canWrite = _capacity - _writePos;
      final k = remaining < canWrite ? remaining : canWrite;
      _ring.setRange(_writePos, _writePos + k, src, si);
      _writePos = (_writePos + k) % _capacity;
      _size += k;
      si += k;
      remaining -= k;
    }
  }

  /// 写入单声道 Float32（-1..1，NES APU 输出）
  void writeMonoFloat32(Float32List src) {
    if (_disposed || !_ready || src.isEmpty) return;
    final tmp = Int16List(src.length);
    for (var i = 0; i < src.length; i++) {
      final v = (src[i] * 32767.0).round();
      tmp[i] = v < -32768 ? -32768 : (v > 32767 ? 32767 : v);
    }
    writeInt16(tmp);
  }

  /// 回调：恒定喂满一个 chunk（数据不足补 0），绝不产生回调风暴
  void _onFeed(int remainingFrames) {
    if (!_ready || _disposed) return;
    _chunk.fillRange(0, _chunk.length, 0);
    final availFrames = _size ~/ channels;
    if (_dbg) {
      _dbgFeeds++;
      if (availFrames <= 0) _dbgZeroFeeds++;
      if (_dbgMinAvail < 0 || availFrames < _dbgMinAvail) _dbgMinAvail = availFrames;
      if (availFrames < _chunkFrames) _dbgPadFrames += _chunkFrames - availFrames;
      if (_dbgClock.elapsedMilliseconds >= 2000) {
        debugPrint('[PCMDBG] ch=$channels feeds=$_dbgFeeds zeroFeeds=$_dbgZeroFeeds '
            'minAvailFrames=$_dbgMinAvail padFrames=$_dbgPadFrames elapsedMs=${_dbgClock.elapsedMilliseconds}');
        _dbgFeeds = 0; _dbgZeroFeeds = 0; _dbgMinAvail = -1; _dbgPadFrames = 0;
        _dbgClock.reset();
      }
    }
    if (enabled && _size > 0) {
      final want = _chunkFrames * channels;
      final n = want < _size ? want : _size;
      var copied = 0;
      while (copied < n) {
        final canRead = _capacity - _readPos;
        final k = (n - copied) < canRead ? (n - copied) : canRead;
        _chunk.setRange(copied, copied + k, _ring, _readPos);
        _readPos = (_readPos + k) % _capacity;
        _size -= k;
        copied += k;
      }
    }
    try {
      FlutterPcmSound.feed(PcmArrayInt16.fromList(_chunk));
    } catch (_) {}
  }

  void clear() {
    _readPos = 0;
    _writePos = 0;
    _size = 0;
  }

  /// 立即重建音频通道（暂停时用）：release 会直接停掉 AudioTrack，残留声音立刻消失
  Future<void> restart() async {
    if (_disposed) return;
    final wasReady = _ready;
    _ready = false;
    clear();
    if (wasReady) {
      try {
        FlutterPcmSound.setFeedCallback(null);
        await FlutterPcmSound.release();
      } catch (_) {}
      if (_disposed) return;
      try {
        await setup();
      } catch (_) {}
    }
  }

  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    final wasReady = _ready;
    _ready = false;
    clear();
    if (wasReady) {
      try {
        FlutterPcmSound.setFeedCallback(null);
        await FlutterPcmSound.release();
      } catch (_) {}
    }
  }
}
