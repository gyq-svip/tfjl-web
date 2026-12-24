import 'dart:async';

import 'package:tfjl_assistant/nes_core/nes/event/nes_event.dart';

class EventBus {
  EventBus() : _streamController = StreamController.broadcast(sync: true);

  final StreamController<NesEvent> _streamController;

  Stream<NesEvent> get stream => _streamController.stream;

  void add(NesEvent event) => _streamController.add(event);
}
