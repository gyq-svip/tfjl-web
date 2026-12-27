// ignore_for_file: non_constant_identifier_names

import 'dart:async';

import 'package:binarize/binarize.dart';
import 'package:tfjl_assistant/nes_core/nes/apu/apu.dart';
import 'package:tfjl_assistant/nes_core/nes/bus.dart';
import 'package:tfjl_assistant/nes_core/nes/cartridge/cartridge.dart';
import 'package:tfjl_assistant/nes_core/nes/cpu/cpu.dart';
import 'package:tfjl_assistant/nes_core/nes/cpu/instruction.dart';
import 'package:tfjl_assistant/nes_core/nes/cpu/operation.dart';
import 'package:tfjl_assistant/nes_core/nes/event/event_bus.dart';
import 'package:tfjl_assistant/nes_core/nes/event/nes_event.dart';
import 'package:tfjl_assistant/nes_core/nes/nes_state.dart';
import 'package:tfjl_assistant/nes_core/nes/ppu/ppu.dart';
import 'package:tfjl_assistant/nes_core/util/wait.dart';

class NES {
  NES({required Cartridge cartridge, required this.eventBus})
      : bus = Bus(cartridge) {
    bus
      ..cpu = cpu
      ..ppu = ppu
      ..apu = apu;

    cartridge.mapper.bus = bus;
  }

  final Bus bus;
  late final CPU cpu = CPU(eventBus: eventBus, bus: bus);
  late final PPU ppu = PPU(bus);
  late final APU apu = APU(bus);

  final EventBus eventBus;

  bool on = false;
  bool running = false;
  bool paused = false;
  bool stopAfterNextFrame = false;

  // 防止重复 run() 导致多个主循环并存（切游戏/切模拟器时残留旧循环会持续吃 CPU）
  bool _loopActive = false;
  Future<void>? _runFuture;

  bool fastForward = false;

  late DateTime _frameStart;

  int cycles = 0;

  var _sleepBudget = Duration.zero;



  NESState get state => NESState(
        cpuState: cpu.state,
        ppuState: ppu.state,
        apuState: apu.state,
        cartridgeState: bus.cartridge.state,
        cycles: cycles,
      );

  set state(NESState state) {
    cpu.state = state.cpuState;
    ppu.state = state.ppuState;
    apu.state = state.apuState;
    bus.cartridge.state = state.cartridgeState;
    cycles = state.cycles;

    _frameStart = DateTime.now();
    _sleepBudget = Duration.zero;
  }



  Uint8List? save() => bus.cartridge.save();

  void load(Uint8List save) => bus.cartridge.load(save);

  void reset() {
    cycles = 0;

    _frameStart = DateTime.now();
    _sleepBudget = Duration.zero;

    fastForward = false;

    bus.cartridge.reset();

    cpu.reset();
    apu.reset();
    ppu.reset();
  }

  Future<void> run() {
    if (_loopActive) return _runFuture ?? Future.value();
    on = true;
    running = true;
    paused = false;
    _runFuture = _runLoop();
    return _runFuture!;
  }

  /// 停止主循环并等待其真正退出，避免 stop()/run() 竞态留下两个循环
  Future<void> stopAndAwait() async {
    stop();
    final f = _runFuture;
    if (f != null) {
      try { await f.timeout(const Duration(milliseconds: 150)); } catch (_) {}
    }
    _runFuture = null;
  }

  Future<void> _runLoop() async {
    _loopActive = true;
    _frameStart = DateTime.now();

    var frameTime = Duration.zero;

    try {
    while (on) {
      if (!running) {
        await wait(const Duration(milliseconds: 10));

        continue;
      }

      final vblankBefore = ppu.PPUSTATUS_V;

      step();

      if (vblankBefore == 0 && ppu.PPUSTATUS_V == 1) {
        eventBus.add(
          FrameNesEvent(
            samples: apu.sampleBuffer.sublist(0, apu.sampleIndex),
            frameTime: frameTime, // last frame time
            sleepBudget: _sleepBudget,
          ),
        );

        if (stopAfterNextFrame) {
          stopAfterNextFrame = false;

          pause();
        }

        frameTime = DateTime.now().difference(_frameStart);

        _frameStart = DateTime.now();

        final sleepTime = _calculateSleepTime(frameTime, apu.sampleIndex);

        apu.sampleIndex = 0;

        _sleepBudget += sleepTime;

        if (_sleepBudget.isNegative) {
          _sleepBudget = Duration.zero;
        }

        await wait(_sleepBudget);
      }
    }
    } finally {
      _loopActive = false;
      on = false;
    }
  }

  Duration _calculateSleepTime(Duration elapsedTime, int samples) {
    if (fastForward) {
      return Duration.zero;
    }

    final targetAudioTime = 1000000 * samples / apuSampleRate;
    final time = targetAudioTime - elapsedTime.inMicroseconds;

    return Duration(microseconds: time.floor());
  }

  void pause() {
    paused = true;

    suspend();
  }

  void togglePause() {
    if (running) {
      pause();
    } else {
      unpause();
    }
  }

  void toggleFastForward() {
    fastForward = !fastForward;

    if (fastForward) {
      _sleepBudget = Duration.zero;
    }
  }

  void unpause() {
    paused = false;

    resume();
  }

  void suspend() {
    running = false;

    eventBus.add(SuspendNesEvent());
  }

  void resume() {
    if (!paused) {
      running = true;
      _frameStart = DateTime.now();
      _sleepBudget = Duration.zero;

      eventBus.add(ResumeNesEvent());
    }
  }

  void stop() {
    on = false;
    running = false;
  }

  void runUntilFrame() {
    stopAfterNextFrame = true;

    unpause();
  }

  void buttonDown(int controller, NesButton button) {
    bus.buttonDown(controller, button);
  }

  void buttonUp(int controller, NesButton button) {
    bus.buttonUp(controller, button);
  }

  void step() {
    final diff = cycles - cpu.cycles * 12;

    if (diff > 0) {
      cycles += diff;
    }

    final cpuCycles = cpu.step();

    cycles += cpuCycles * 12;

    final ppuDiff = cycles - ppu.cycles * 4;

    for (var i = 0; i < ppuDiff; i++) {
      ppu.step();
    }

    final apuDiff = cycles - apu.cycles * 12;

    for (var i = 0; i < apuDiff; i++) {
      apu.step();
    }

  }

  void stepInto() {
    final start = cpu.PC;

    do {
      step();
      apu.sampleIndex = 0;
    } while (start == cpu.PC);

    eventBus.add(DebuggerNesEvent());
  }

  void stepOver() {
    final op = ops[bus.cpuRead(cpu.PC)];

    if (op == null) {
      return;
    }

    if (op.instruction != JSR && op.instruction != BRK) {
      stepInto();

      return;
    }

    final next = cpu.PC + op.addressMode.operandCount + 1;

    do {
      step();

      apu.sampleIndex = 0;
    } while (cpu.PC != next);

    eventBus.add(DebuggerNesEvent());
  }

  void stepOut() {
    if (cpu.callStack.isEmpty) {
      stepInto();

      return;
    }

    final returnAddress = cpu.callStack.last;

    do {
      step();

      apu.sampleIndex = 0;
    } while (cpu.PC != returnAddress);

    eventBus.add(DebuggerNesEvent());
  }
}
