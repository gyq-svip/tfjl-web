import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import '../emu_hub_page.dart';
import '../local_rom_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:tfjl_assistant/nes_core/nes/bus.dart';
import '../bg_setting.dart';
import '../game_keymap.dart';
import '../game_macro.dart';
import '../game_macro_sheet.dart';
import '../telemetry.dart';
import '../ui_alpha.dart';
import '../gba_game/gba_game_page.dart';
import 'nes_controller.dart';
import 'nes_layout.dart';
import 'game_rom_cloud.dart';
import 'nes_roms.dart';

/// 🕹 NES 游戏页面：App 内可缩放浮层 + 仿 mqtt 自由画布按键布局
class NesGamePage extends StatefulWidget {
  const NesGamePage({super.key});

  @override
  State<NesGamePage> createState() => _NesGamePageState();
}

class _NesGamePageState extends State<NesGamePage> {
  final _ctrl = NesController();
  List<NesWidgetItem> _items = NesLayout.defaults();
  bool _editing = false; // false = 锁定（正常游玩），true = 编辑布局
  bool _landscape = false; // 手动切横屏（GBA 原生横屏，NES 也可横屏玩）
  bool _gbaOpen = false; // GBA 页覆盖在上层时，停用 NES 键盘映射
  final Map<PhysicalKeyboardKey, NesButton> _heldKeys = {}; // 硬件键盘按键映射（WASD + J/K）
  int _turboHz = 10;
  double _alpha = 1.0; // 底层动画背景可见度（BgSetting.opacity）
  bool _bgSoundBefore = true; // 进入游戏前的背景声音设置，退出时恢复
  OverlayEntry? _mini;
  String _status = '加载中…';
  List<BuiltinRom> _roms = [];
  List<GameRom> _cloudRoms = [];
  List<CachedGameRom> _cached = [];
  String _cloudStatus = '';
  String _currentAsset = '';
  String? _currentCloudFile;

  final ValueNotifier<ui.Image?> _frameNotifier = ValueNotifier<ui.Image?>(null);
  // 每帧只刷新游戏画面这一小块，不再整页 setState（大幅减少 UI 线程负担）
  late final VoidCallback _frameCb = () {
    _frameNotifier.value = _ctrl.frame;
  };

  @override
  void initState() {
    super.initState();
    HardwareKeyboard.instance.addHandler(_onKeyEvent);
    if (const bool.fromEnvironment('TFJL_AUDIO_DEBUG')) debugPrint('[KEYDBG] NES init addHandler');
    GameKeymap.instance.ensureLoaded();
    MacroStore.instance.ensureLoaded('nes');
    MacroStore.instance.addListener(_onMacroChanged);
    _init();
  }

  NesButton? _actionToNes(GameAction a) {
    switch (a) {
      case GameAction.up: return NesButton.up;
      case GameAction.down: return NesButton.down;
      case GameAction.left: return NesButton.left;
      case GameAction.right: return NesButton.right;
      case GameAction.a: return NesButton.a;
      case GameAction.b: return NesButton.b;
      case GameAction.start: return NesButton.start;
      case GameAction.select: return NesButton.select;
      case GameAction.l:
      case GameAction.r:
        return null; // NES 无肩键
    }
  }

  bool _onKeyEvent(KeyEvent e) {
    if (const bool.fromEnvironment('TFJL_AUDIO_DEBUG')) {
      debugPrint('[KEYDBG] NES raw ${e.runtimeType} ${e.logicalKey.keyLabel} cap=${GameKeymap.instance.capturing}');
    }
    if (GameKeymap.instance.capturing) {
      GameKeymap.instance.handleCaptureEvent(e);
      return true;
    }
    if (_editing || _gbaOpen) return false;
    if (_ctrl.romName.isEmpty) return false;
    if (e is KeyDownEvent) {
      final act = GameKeymap.instance.actionFor(e.logicalKey, includeLR: false, arrowsAsDirections: true);
      final b = act == null ? null : _actionToNes(act);
      if (b == null) return false;
      if (_heldKeys[e.physicalKey] == null) {
        _heldKeys[e.physicalKey] = b;
        _ctrl.press(b);
      }
      if (const bool.fromEnvironment('TFJL_AUDIO_DEBUG')) {
        debugPrint('[KEYDBG] NES down ${e.logicalKey.keyLabel} -> ${b.name}');
      }
      return true;
    }
    if (e is KeyUpEvent) {
      final b = _heldKeys.remove(e.physicalKey);
      if (b == null) return false;
      if (!_heldKeys.values.contains(b)) _ctrl.release(b);
      return true;
    }
    return false;
  }

  void _releaseHeldKeys() {
    if (_heldKeys.isEmpty) return;
    final bits = _heldKeys.values.toSet();
    _heldKeys.clear();
    for (final b in bits) {
      _ctrl.release(b);
    }
  }

  Future<void> _init() async {
    // 进入游戏自动静音背景视频声音，退出时恢复用户原设置
    _bgSoundBefore = BgSetting.soundOn;
    if (_bgSoundBefore) {
      await BgSetting.setSound(false);
      UiAlpha.notifier.notifyListeners(); // 触发 main.dart 重建 BgLayer
    }
    await _ctrl.initAudio();
    Telemetry.I.enterPage('nes_game');
    final items = await NesLayout.load();
    final hz = await NesLayout.loadTurboHz();
    _ctrl.addFrameListener(_frameCb);
    if (!mounted) return;
    setState(() {
      _items = items;
      _turboHz = hz;
      _alpha = BgSetting.opacity;
    });
    // 内置游戏先秒开，云端清单与缓存放到后台，不阻塞进游戏
    try {
      _roms = await loadBuiltinRoms();
      final last = await loadLastRom();
      BuiltinRom? chosen;
      CachedGameRom? cachedChosen;
      if (last != null && last.startsWith('cloud:')) {
        final file = last.substring(6);
        for (final c in await GameRomCloud.nes.cachedList()) {
          if (c.rom.file == file) { cachedChosen = c; break; }
        }
      }
      if (last != null && !last.startsWith('cloud:')) {
        for (final r in _roms) {
          if (r.asset == last) { chosen = r; break; }
        }
      }
      chosen ??= _roms.isNotEmpty ? _roms.first : null;
      if (cachedChosen != null) {
        await _openCached(cachedChosen);
      } else if (chosen != null) {
        await _openBuiltin(chosen);
      } else {
        await _ctrl.loadAsset();
        if (mounted) setState(() => _status = _ctrl.romName);
      }
    } catch (e) {
      if (mounted) setState(() => _status = '加载失败：$e');
    }
    _refreshCloud();
  }

  Future<void> _openBuiltin(BuiltinRom rom) async {
    setState(() => _status = '加载中…');
    await _ctrl.loadAsset(rom.asset, rom.name);
    _currentAsset = rom.asset;
    _currentCloudFile = null;
    await saveLastRom(rom.asset);
    Telemetry.I.action('emu_play', {'system': 'nes', 'game': _ctrl.romName});
    if (mounted) setState(() => _status = _ctrl.romName);
  }

  Future<void> _openCached(CachedGameRom c) async {
    final dir = await GameRomCloud.nes.cacheDir();
    final path = '${dir.path}/${c.localFile}';
    final bytes = await File(path).readAsBytes();
    setState(() => _status = '加载中…');
    await _ctrl.loadFile(path, bytes);
    _currentAsset = '';
    _currentCloudFile = c.rom.file;
    await saveLastRom('cloud:${c.rom.file}');
    Telemetry.I.action('emu_play', {'system': 'nes', 'game': _ctrl.romName});
    if (mounted) setState(() => _status = _ctrl.romName);
  }

  /// 后台拉云端清单并同步本地缓存（断网不影响已缓存/内置游戏）
  Future<void> _refreshCloud() async {
    try {
      final remote = await GameRomCloud.nes.fetchIndex();
      if (!mounted) return;
      setState(() {
        _cloudRoms = remote;
        _cloudStatus = '云端 ${remote.length} 款 · 缓存中…';
      });
      final cached = await GameRomCloud.nes.sync(remote);
      if (!mounted) return;
      setState(() {
        _cached = cached;
        _cloudStatus = '云端 ${remote.length} 款 · 已缓存 ${cached.length} 款';
      });
    } catch (_) {
      if (mounted) setState(() => _cloudStatus = '云端暂不可用（已缓存游戏仍可玩）');
    }
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg), duration: const Duration(seconds: 2)));
  }

  /// 每款游戏独立存档文件（按当前 ROM 标识做 md5，内置/云端/本地互不覆盖）
  String get _romKey {
    if (_currentAsset.isNotEmpty) return _currentAsset;
    if (_currentCloudFile != null && _currentCloudFile!.isNotEmpty) return 'cloud:$_currentCloudFile';
    return _ctrl.romName;
  }

  /// 3 个独立存档卡槽（每款游戏互不覆盖）；卡槽1 兼容旧单存档路径
  Future<File> _saveFile(int slot) async {
    final dir = await GameRomCloud.nes.cacheDir();
    final saves = Directory('${dir.path}/saves');
    if (!await saves.exists()) await saves.create(recursive: true);
    final hash = md5.convert(utf8.encode(_romKey)).toString();
    final f = File('${saves.path}/${hash}_slot$slot.state');
    if (slot == 1 && !await f.exists()) {
      final old = File('${saves.path}/$hash.state');
      if (await old.exists()) return old;
    }
    return f;
  }

  Future<void> _doSaveState(File f) async {
    final bytes = await _ctrl.saveState();
    if (bytes == null) { _toast('❌ 保存失败：游戏未运行'); return; }
    await f.writeAsBytes(bytes);
    _toast('✅ 进度已保存（${(bytes.length / 1024).toStringAsFixed(1)} KB）');
  }

  Future<void> _doLoadState(File f) async {
    if (!await f.exists()) { _toast('暂无存档，先点「保存进度」'); return; }
    final ok = _ctrl.loadState(await f.readAsBytes());
    _toast(ok ? '✅ 已恢复上次保存的进度' : '❌ 存档读取失败（可能版本不兼容）');
  }

  String _slotInfo(File f) {
    if (!f.existsSync()) return '暂无存档';
    final st = f.statSync();
    final t = st.modified;
    final d = '${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')} '
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return '$d · ${(st.size / 1024).toStringAsFixed(1)} KB';
  }

  void _saveMenu() async {
    final slots = <int, File>{for (final s in [1, 2, 3]) s: await _saveFile(s)};
    final info = <int, String>{};
    int? latestSlot;
    DateTime? latestTime;
    for (final e in slots.entries) {
      info[e.key] = _slotInfo(e.value);
      if (e.value.existsSync()) {
        final m = e.value.statSync().modified;
        if (latestTime == null || m.isAfter(latestTime)) {
          latestTime = m;
          latestSlot = e.key;
        }
      }
    }
    if (!mounted) return;
    final act = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.fromLTRB(12, 12, 12, 4),
          child: Text('💾 游戏进度 · 3 个卡槽', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A)))),
        for (final s in [1, 2, 3]) ...[
          Padding(padding: const EdgeInsets.fromLTRB(14, 8, 14, 2),
            child: Row(children: [
              Text('卡槽 $s', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
              if (latestSlot == s) ...[
                const SizedBox(width: 6),
                Container(padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                  decoration: BoxDecoration(color: const Color(0xAA7CFC9B), borderRadius: BorderRadius.circular(4)),
                  child: const Text('最新', style: TextStyle(fontSize: 9, color: Color(0xFF07231F), fontWeight: FontWeight.bold))),
              ],
              const Spacer(),
              Text(info[s]!, style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8))),
            ])),
          Padding(padding: const EdgeInsets.symmetric(horizontal: 10), child: Row(children: [
            Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(ctx, 'save:$s'),
              child: const Text('💾 保存', style: TextStyle(fontSize: 12)))),
            const SizedBox(width: 6),
            Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(ctx, 'load:$s'),
              child: const Text('📂 读取', style: TextStyle(fontSize: 12)))),
            if (info[s] != '暂无存档') ...[
              const SizedBox(width: 6),
              Expanded(child: OutlinedButton(onPressed: () => Navigator.pop(ctx, 'del:$s'),
                child: const Text('🗑 删除', style: TextStyle(fontSize: 12, color: Color(0xFFFF8A80))))),
            ],
          ])),
        ],
        const SizedBox(height: 10),
      ]))),
    );
    if (act == null || !mounted) return;
    final parts = act.split(':');
    if (parts.length != 2) return;
    final slot = int.tryParse(parts[1]);
    if (slot == null || !slots.containsKey(slot)) return;
    final f = slots[slot]!;
    try {
      if (parts[0] == 'save') await _doSaveState(f);
      else if (parts[0] == 'load') await _doLoadState(f);
      else if (parts[0] == 'del') { await f.delete(); _toast('🗑 卡槽 $slot 存档已删除'); }
    } catch (e) {
      _toast('❌ 操作失败：$e');
    }
  }

  /// 切换横屏/竖屏（GBA 原生 240x160 横屏，横屏时画布自动旋转适配）
  Future<void> _toggleOrientation() async {
    _landscape = !_landscape;
    await SystemChrome.setPreferredOrientations(_landscape
        ? [DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]
        : [DeviceOrientation.portraitUp]);
    if (mounted) setState(() {});
    _toast(_landscape ? '🔄 已切到横屏（编辑布局请切回竖屏）' : '🔄 已切回竖屏');
  }

  /// 游戏库：内置（离线保底）+ 云端（后台管理、自动缓存）+ 本地文件
  void _romMenu() async {
    final pick = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      useSafeArea: true,
      constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height - MediaQuery.of(context).padding.top - 24),
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.fromLTRB(10, 8, 6, 4),
          child: Row(children: [
            TextButton.icon(onPressed: () => Navigator.pop(ctx),
              icon: const Icon(Icons.arrow_back, size: 15, color: Color(0xFF7CFC9B)),
              label: const Text('返回游戏', style: TextStyle(fontSize: 11.5, color: Color(0xFF7CFC9B)))),
            const Spacer(),
            const Text('🎮 游戏库', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
            const Spacer(),
            TextButton.icon(onPressed: () { Navigator.pop(ctx); _refreshCloud(); },
              icon: const Icon(Icons.refresh, size: 15, color: Color(0xFF4ECDC4)),
              label: const Text('刷新云端', style: TextStyle(fontSize: 11, color: Color(0xFF4ECDC4)))),
          ])),
        ListTile(
          dense: true,
          leading: const Icon(Icons.folder_open, size: 18, color: Color(0xFFFFD24A)),
          title: const Text('📂 选择本地 .nes 游戏文件', style: TextStyle(fontSize: 13, color: Color(0xFFFFD24A))),
          onTap: () { Navigator.pop(ctx); _pickRom(); },
        ),
        Padding(padding: const EdgeInsets.fromLTRB(12, 4, 12, 2),
          child: Text('📦 内置（离线保底 · ${_roms.length} 款）',
            style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        for (final r in _roms)
          ListTile(
            dense: true,
            leading: const Icon(Icons.sports_esports, size: 18, color: Color(0xFF4ECDC4)),
            title: Text(r.name, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            trailing: _currentAsset == r.asset && _currentCloudFile == null
                ? const Icon(Icons.check, color: Color(0xFF7CFC9B))
                : null,
            onTap: () => Navigator.pop(ctx, 'builtin:${r.asset}'),
          ),
        Padding(padding: const EdgeInsets.fromLTRB(12, 10, 12, 2),
          child: Text('☁ 云端游戏（后台管理 · ${_cloudStatus.isEmpty ? '加载中…' : _cloudStatus}）',
            style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        for (final r in _cloudRoms)
          ListTile(
            dense: true,
            leading: const Icon(Icons.cloud_download, size: 18, color: Color(0xFFFFD24A)),
            title: Text(r.displayName, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            subtitle: Text(_cached.any((c) => c.rom.file == r.file)
                ? '已缓存到本地 · 点开即玩'
                : '未缓存 · 点此下载（${(r.size / 1024).toStringAsFixed(0)} KB）',
                style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
            trailing: _currentCloudFile == r.file
                ? const Icon(Icons.check, color: Color(0xFF7CFC9B))
                : null,
            onTap: () => Navigator.pop(ctx, 'cloud:${r.file}'),
          ),
        if (_cloudRoms.isEmpty)
          ListTile(dense: true,
            title: Text(_cloudStatus.isEmpty ? '正在获取云端游戏列表…' : _cloudStatus,
              style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 8, 14, 12),
          child: SizedBox(width: double.infinity, child: TextButton(
            onPressed: () => Navigator.pop(ctx),
            style: TextButton.styleFrom(backgroundColor: const Color(0xFF2A2A4A)),
            child: const Text('↩ 返回游戏（取消选游戏）', style: TextStyle(color: Color(0xFFE8EAF2), fontSize: 13)),
          )),
        ),
      ]))),
    );
    if (pick == null || !mounted) return;
    try {
      if (pick.startsWith('builtin:')) {
        final asset = pick.substring(8);
        for (final r in _roms) {
          if (r.asset == asset) { await _openBuiltin(r); return; }
        }
      } else if (pick.startsWith('cloud:')) {
        final file = pick.substring(6);
        for (final r in _cloudRoms) {
          if (r.file == file) { await _openCloud(r); return; }
        }
      }
    } catch (e) {
      if (mounted) {
        setState(() => _status = '加载失败：$e');
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('❌ 加载失败：$e')));
      }
    }
  }

  Future<void> _openCloud(GameRom r) async {
    for (final c in await GameRomCloud.nes.cachedList()) {
      if (c.rom.file == r.file) { await _openCached(c); return; }
    }
    if (!mounted) return;
    setState(() => _status = '下载 ${r.displayName}…');
    final c = await GameRomCloud.nes.downloadOne(r);
    if (c == null) throw Exception('下载失败，请检查网络');
    if (!mounted) return;
    final cached = await GameRomCloud.nes.cachedList();
    setState(() => _cached = cached);
    await _openCached(c);
  }

  @override
  void dispose() {
    HardwareKeyboard.instance.removeHandler(_onKeyEvent);
    MacroRunner.I.cancel();
    MacroStore.instance.removeListener(_onMacroChanged);
    _releaseHeldKeys();
    _frameNotifier.dispose();
    _mini?.remove();
    // 退出游戏恢复竖屏（主界面为竖屏设计）
    SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
    _ctrl.removeFrameListener(_frameCb);
    _ctrl.dispose();
    // 退出游戏恢复背景声音
    if (_bgSoundBefore && !BgSetting.soundOn) {
      BgSetting.setSound(true).then((_) => UiAlpha.notifier.notifyListeners());
    }
    super.dispose();
  }

  void _persist() => NesLayout.save(_items);

  void _onMacroChanged() {
    if (mounted) setState(() {});
  }

  /// 切到 GBA 页面：先暂停 NES 引擎并释放 PCM 通道，返回后再恢复，避免双引擎同时跑导致卡顿/抢音频
  Future<void> _openGbaPage() async {
    if (!mounted) return;
    _gbaOpen = true;
    _releaseHeldKeys();
    await _ctrl.suspendForGba();
    if (!mounted) {
      _gbaOpen = false;
      return;
    }
    await Navigator.push(context, MaterialPageRoute(builder: (_) => const GbaGamePage()));
    _gbaOpen = false;
    if (!mounted) return;
    await _ctrl.resumeFromGba();
    if (mounted) setState(() {});
  }

  void _setEditing(bool v) {
    if (v) _releaseHeldKeys();
    if (v && _landscape) { _toast('请先切回竖屏再编辑布局'); return; }
    _ctrl.stopAllTurbo();
    setState(() => _editing = v);
  }

  Future<void> _toggleSound() async {
    await _ctrl.setSound(!_ctrl.soundOn);
    if (mounted) setState(() {});
  }

  Future<void> _pickRom() async {
    try {
      final path = await pickLocalRomPath(context, 'nes');
      if (path == null) return; // 取消：返回游戏页
      final bytes = await File(path).readAsBytes();
      if (bytes.length < 16 || bytes[0] != 0x4E || bytes[1] != 0x45 || bytes[2] != 0x53) {
        if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('❌ 不是有效的 .nes 游戏文件')));
        return;
      }
      setState(() => _status = '加载中…');
      await _ctrl.loadFile(path, bytes);
      _currentAsset = '';
      _currentCloudFile = null;
      Telemetry.I.action('emu_play', {'system': 'nes', 'game': _ctrl.romName});
      if (mounted) setState(() => _status = _ctrl.romName);
    } catch (e) {
      if (mounted) {
        setState(() => _status = 'ROM 读取失败：$e');
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('❌ 读取失败：$e')));
      }
    }
  }

  void _addWidget(NesWidgetType type, [String? btn, String? macroId]) {
    final id = '${type.name}${btn ?? ''}_${DateTime.now().millisecondsSinceEpoch}';
    final size = switch (type) {
      NesWidgetType.screen => const Size(320, 300),
      NesWidgetType.dpad => const Size(136, 136),
      NesWidgetType.joystick => const Size(130, 130),
      NesWidgetType.abxy => const Size(130, 130),
      NesWidgetType.singleBtn => const Size(56, 56),
      NesWidgetType.startSelect => const Size(110, 48),
      NesWidgetType.macro => const Size(84, 48),
    };
    final macroCount = _items.where((e) => e.type == NesWidgetType.macro).length;
    setState(() {
      _items.add(NesWidgetItem(
        id: id, type: type, btn: btn, macroId: macroId,
        x: type == NesWidgetType.macro
            ? ((nesCanvasBaseW - size.width) / 2 + ((macroCount % 3) - 1) * 92)
                .clamp(0.0, nesCanvasBaseW - size.width)
            : (nesCanvasBaseW - size.width) / 2,
        y: type == NesWidgetType.macro
            ? (320.0 - (macroCount ~/ 3) * 56).clamp(0.0, nesCanvasBaseH - size.height)
            : 320,
        w: size.width, h: size.height,
      ));
    });
    _persist();
  }

  void _addMenu() async {
    // A/B/X/Y 可单独添加，位置自由摆放；同时保留整组 ABXY 快捷选项
    const opts = <MapEntry<NesWidgetType, String?>>[
      MapEntry(NesWidgetType.screen, null),
      MapEntry(NesWidgetType.joystick, null),
      MapEntry(NesWidgetType.dpad, null),
      MapEntry(NesWidgetType.singleBtn, 'a'),
      MapEntry(NesWidgetType.singleBtn, 'b'),
      MapEntry(NesWidgetType.singleBtn, 'x'),
      MapEntry(NesWidgetType.singleBtn, 'y'),
      MapEntry(NesWidgetType.singleBtn, 'c'),
      MapEntry(NesWidgetType.singleBtn, 'z'),
      MapEntry(NesWidgetType.abxy, null),
      MapEntry(NesWidgetType.startSelect, null),
    ];
    final pick = await showModalBottomSheet<MapEntry<NesWidgetType, String?>>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('＋ 添加控件（A/B/X/Y 可单独添加）', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        ListTile(
          dense: true,
          leading: const Icon(Icons.bolt, color: Color(0xFFFFD24A), size: 18),
          title: const Text('⚡ 自定义连招宏（可添加多个）', style: TextStyle(fontSize: 13, color: Color(0xFFFFD24A))),
          onTap: () async {
            Navigator.pop(ctx);
            await showGameMacroSheet(context, system: 'nes',
                onAddToCanvas: (def) => _addWidget(NesWidgetType.macro, null, def.id));
          },
        ),
        for (final o in opts)
          ListTile(
            dense: true,
            leading: Text(NesWidgetItem.label(o.key, o.value), style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            onTap: () => Navigator.pop(ctx, o),
          ),
      ]))),
    );
    if (pick != null) _addWidget(pick.key, pick.value);
  }

  void _removeWidget(NesWidgetItem item) {
    _ctrl.stopAllTurbo();
    setState(() => _items.removeWhere((e) => e.id == item.id));
    _persist();
  }

  void _turboMenu() async {
    final hz = await showModalBottomSheet<int>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('⚡ X/Y 连击频率', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A)))),
        for (final v in [5, 8, 10, 12, 15, 20, 25, 30])
          ListTile(title: Text('每秒 $v 次', style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            trailing: _turboHz == v ? const Icon(Icons.check, color: Color(0xFF7CFC9B)) : null,
            onTap: () => Navigator.pop(ctx, v)),
      ]))),
    );
    if (hz != null) {
      setState(() => _turboHz = hz);
      NesLayout.saveTurboHz(hz);
    }
  }

  /// 透明度调节：让游戏层透出底层动画背景
  /// 更多设置菜单（避免顶栏按钮过多溢出导致点不到）
  void _moreMenu() async {
    final act = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('⚙ 游戏设置', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        ListTile(leading: Icon(_editing ? Icons.lock : Icons.lock_open, color: const Color(0xFF7CFC9B)),
          title: Text(_editing ? '🔒 锁定布局（开始游戏）' : '✏️ 编辑布局（拖动/缩放/加控件）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'edit')),
        if (_editing) ...[
          ListTile(leading: const Icon(Icons.add_circle_outline, color: Color(0xFF7CFC9B)),
            title: const Text('➕ 添加控件（含 C=AB / Z=XY 组合键）', style: TextStyle(fontSize: 13)),
            onTap: () => Navigator.pop(ctx, 'add')),
          ListTile(leading: const Icon(Icons.restore),
            title: const Text('♻️ 恢复默认布局（摇杆）', style: TextStyle(fontSize: 13)),
            onTap: () => Navigator.pop(ctx, 'restore')),
        ],
        ListTile(leading: const Icon(Icons.sports_esports, color: Color(0xFFFFD24A)),
          title: Text('🎮 游戏库（内置 ${_roms.length} + 云端 ${_cloudRoms.length}）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'roms')),
        ListTile(leading: const Icon(Icons.videogame_asset, color: Color(0xFF7CFC9B)),
          title: const Text('🎮 切换到 GBA 游戏（mGBA 核心）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'gba')),
        ListTile(leading: const Icon(Icons.keyboard, color: Color(0xFF4ECDC4)),
          title: const Text('⌨️ 键盘按键设置（NES / GBA 通用）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'keymap')),
        ListTile(leading: const Icon(Icons.bolt, color: Color(0xFFFFD24A)),
          title: const Text('⚡ 一键连招宏（添加多个自定义宏键）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'macro')),
        ListTile(leading: const Icon(Icons.screen_rotation, color: Color(0xFF4ECDC4)),
          title: Text(_landscape ? '📱 切回竖屏' : '🔄 切换横屏（横屏游戏推荐）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'orient')),
        ListTile(leading: Icon(_ctrl.soundOn ? Icons.volume_up : Icons.volume_off,
            color: _ctrl.soundOn ? const Color(0xFF7CFC9B) : const Color(0xFFFF8A80)),
          title: Text(_ctrl.soundOn ? '游戏声音：开' : '游戏声音：关', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'sound')),
        ListTile(leading: Icon(Icons.opacity, color: Color(0xFF4ECDC4)),
          title: Text('动画背景亮度 ${(_alpha * 100).round()}%', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'alpha')),
        ListTile(leading: Icon(Icons.flash_on, color: Color(0xFFFFD24A)),
          title: Text('X/Y 连击频率 $_turboHz 次/秒', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'turbo')),
        ListTile(leading: Icon(_ctrl.paused ? Icons.play_arrow : Icons.pause),
          title: Text(_ctrl.paused ? '继续游戏' : '暂停游戏', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'pause')),
        ListTile(leading: Icon(Icons.restart_alt),
          title: Text('重开游戏', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'reset')),
        ListTile(leading: const Icon(Icons.minimize, color: Color(0xFF4ECDC4)),
          title: const Text('最小化悬浮', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'minimize')),
      ]))),
    );
    switch (act) {
      case 'edit':
        _setEditing(!_editing);
        break;
      case 'roms':
        _romMenu();
        break;
      case 'gba':
        await _openGbaPage();
        break;
      case 'keymap':
        await showGameKeymapSheet(context, showLR: true);
        break;
      case 'macro':
        await showGameMacroSheet(context, system: 'nes',
            onAddToCanvas: (def) => _addWidget(NesWidgetType.macro, null, def.id));
        break;
      case 'save':
        _saveMenu();
        break;
      case 'orient':
        _toggleOrientation();
        break;
      case 'sound':
        await _ctrl.setSound(!_ctrl.soundOn);
        if (mounted) setState(() {});
        break;
      case 'alpha':
        _alphaMenu();
        break;
      case 'turbo':
        _turboMenu();
        break;
      case 'pause':
        setState(() => _ctrl.togglePause());
        break;
      case 'reset':
        setState(() => _ctrl.reset());
        break;
      case 'minimize':
        _minimize();
        break;
      case 'add':
        _addMenu();
        break;
      case 'restore':
        setState(() => _items = NesLayout.defaults());
        _persist();
        break;
    }
  }

  void _setBgOpacity(double v) {
    BgSetting.opacity = v.clamp(0.15, 1.0);
    BgSetting.save(); // 同步存盘（与主页背景设置一致）
    UiAlpha.notifier.notifyListeners(); // 触发 main.dart 底层 BgLayer 重建
    setState(() => _alpha = BgSetting.opacity);
  }

  void _alphaMenu() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      builder: (ctx) => SafeArea(child: StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: const EdgeInsets.all(16),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Row(children: [
              const Text('💧 动画背景亮度', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
              const Spacer(),
              Text('${(_alpha * 100).round()}%', style: const TextStyle(fontSize: 13, color: Color(0xFFFFD24A))),
            ]),
            const SizedBox(height: 8),
            Slider(
              value: _alpha, min: 0.15, max: 1.0, divisions: 17,
              activeColor: const Color(0xFF7CFC9B),
              onChanged: (v) { setS(() => {}); _setBgOpacity(v); },
            ),
            const Text('调节底层动画背景的明暗，游戏画面和按键保持清晰', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
            const SizedBox(height: 6),
            Row(children: [
              for (final v in [0.35, 0.6, 0.85, 1.0])
                Expanded(child: Padding(padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: OutlinedButton(onPressed: () => _setBgOpacity(v),
                    child: Text('${(v * 100).round()}%', style: const TextStyle(fontSize: 10))))),
            ]),
          ]),
        ),
      )),
    );
  }

  /// 最小化成 App 内右下角悬浮球（iOS/Android 通用）
  void _minimize() {
    _ctrl.stopAllTurbo();
    _mini?.remove();
    _mini = OverlayEntry(builder: (_) => Positioned(
      right: 14, bottom: 90,
      child: GestureDetector(
        onTap: () { _mini?.remove(); _mini = null; },
        child: Container(
          width: 56, height: 56,
          decoration: BoxDecoration(color: const Color(0xFF2BB3A3), shape: BoxShape.circle,
            boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.45), blurRadius: 10)]),
          child: const Center(child: Text('🕹', style: TextStyle(fontSize: 26))),
        ),
      ),
    ));
    Overlay.of(context).insert(_mini!);
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent, // 透出 main.dart 底层 BgLayer 动画背景
      appBar: AppBar(
        backgroundColor: const Color(0x9916162C), // 半透明，透出底层动画背景
        elevation: 0,
        title: InkWell(
          onTap: () => switchEmulatorFromTitle(context, 'nes'),
          borderRadius: BorderRadius.circular(8),
          child: Padding(padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Flexible(child: Text('🕹 NES/GBA · ${_ctrl.romName.isEmpty ? _status : _ctrl.romName}',
                style: const TextStyle(fontSize: 12.5, color: Color(0xFF7CFC9B)),
                maxLines: 1, overflow: TextOverflow.ellipsis)),
              const Icon(Icons.keyboard_arrow_down, size: 14, color: Color(0xFF7CFC9B)),
            ])),
        ),
        // 与 GBA 页保持一致的顶部按钮顺序：游戏库 / 本地文件 / 声音 / 进度 / 更多设置
        actions: [
          IconButton(tooltip: '游戏库', icon: const Icon(Icons.sports_esports, size: 20, color: Color(0xFF4ECDC4)),
            onPressed: _romMenu),
          IconButton(tooltip: '选择本地游戏文件', icon: const Icon(Icons.folder_open, size: 20, color: Color(0xFF4ECDC4)),
            onPressed: _pickRom),
          IconButton(tooltip: '存档（3 个卡槽）', icon: const Icon(Icons.save, size: 20, color: Color(0xFFFFD24A)),
            onPressed: _saveMenu),
          IconButton(tooltip: '声音开关', icon: Icon(_ctrl.soundOn ? Icons.volume_up : Icons.volume_off, size: 20),
            onPressed: _toggleSound),
          IconButton(tooltip: '更多设置（布局/横竖屏/键盘/进度）', icon: const Icon(Icons.more_vert, size: 20),
            onPressed: _moreMenu),
        ],
      ),
      body: LayoutBuilder(builder: (context, con) {
        final landscape = con.maxWidth > con.maxHeight;
        final baseW = landscape ? nesCanvasBaseH : nesCanvasBaseW;
        final baseH = landscape ? nesCanvasBaseW : nesCanvasBaseH;
        final scale = math.min(con.maxWidth / baseW, con.maxHeight / baseH);
        return Center(
          child: SizedBox(
            width: baseW * scale,
            height: baseH * scale,
            child: Stack(children: [
              for (final item in _items)
                Positioned(
                  left: (landscape ? item.y : item.x) * scale,
                  top: (landscape ? nesCanvasBaseW - (item.x + item.w) : item.y) * scale,
                  width: (landscape ? item.h : item.w) * scale,
                  height: (landscape ? item.w : item.h) * scale,
                  child: _itemFrame(item, scale),
                ),
              // 单独保存进度按钮（编辑布局时隐藏，不挡控件）
              if (!_editing)
                Positioned(
                  right: 8 * scale, top: 8 * scale,
                  child: GestureDetector(
                    onTap: _saveMenu,
                    child: Container(
                      width: 34 * scale, height: 34 * scale,
                      decoration: BoxDecoration(
                        color: const Color(0xCC1A1A34), shape: BoxShape.circle,
                        border: Border.all(color: const Color(0xAAFFD24A), width: 1.2),
                      ),
                      child: Icon(Icons.save, size: 18 * scale, color: const Color(0xFFFFD24A)),
                    ),
                  ),
                ),
            ]),
          ),
        );
      }),
    );
  }

  /// 控件外框：编辑模式下可拖动位置 + 右下角拖缩放
  Widget _itemFrame(NesWidgetItem item, double scale) {
    final child = _buildItem(item, scale);
    if (!_editing) return child;
    return Stack(children: [
      Positioned.fill(child: child),
      Positioned.fill(
        child: Listener(
          onPointerDown: (e) => _startDrag(e, item, scale, false),
          onPointerMove: (e) => _moveDrag(e, item, scale, false),
          onPointerUp: (_) => _persist(),
          child: Container(decoration: BoxDecoration(
            border: Border.all(color: const Color(0xFF7CFC9B), width: 1.2),
          ), alignment: Alignment.topLeft,
          child: Padding(padding: const EdgeInsets.all(2),
            child: Text(NesWidgetItem.label(item.type, item.btn),
                style: const TextStyle(fontSize: 8, color: Color(0xFF07231F),
                    backgroundColor: Color(0xCC7CFC9B))))),
        ),
      ),
      // 右上角 ✕ 删除控件
      Positioned(
        right: 0, top: 0,
        child: GestureDetector(
          onTap: () => _removeWidget(item),
          child: Container(width: 18, height: 18, color: const Color(0xDDFF8A80),
            child: const Icon(Icons.close, size: 12, color: Colors.white)),
        ),
      ),
      Positioned(
        right: 0, bottom: 0,
        child: Listener(
          onPointerDown: (e) => _startDrag(e, item, scale, true),
          onPointerMove: (e) => _moveDrag(e, item, scale, true),
          onPointerUp: (_) => _persist(),
          child: Container(width: 18, height: 18, color: const Color(0xFF7CFC9B),
            child: const Icon(Icons.drag_handle, size: 12, color: Color(0xFF07231F))),
        ),
      ),
    ]);
  }

  Offset? _dragStart;
  double? _dragX, _dragY, _dragW, _dragH;
  bool _dragResize = false;
  NesWidgetItem? _dragItem;

  void _startDrag(PointerDownEvent e, NesWidgetItem item, double scale, bool resize) {
    _dragStart = e.localPosition;
    _dragItem = item;
    _dragResize = resize;
    _dragX = item.x; _dragY = item.y; _dragW = item.w; _dragH = item.h;
  }

  void _moveDrag(PointerMoveEvent e, NesWidgetItem item, double scale, bool resize) {
    if (_dragStart == null || _dragItem != item || _dragResize != resize) return;
    final dx = (e.localPosition.dx - _dragStart!.dx) / scale;
    final dy = (e.localPosition.dy - _dragStart!.dy) / scale;
    setState(() {
      if (resize) {
        item.w = (_dragW! + dx).clamp(40.0, nesCanvasBaseW - item.x);
        item.h = (_dragH! + dy).clamp(40.0, nesCanvasBaseH - item.y);
      } else {
        item.x = (_dragX! + dx).clamp(0.0, nesCanvasBaseW - item.w);
        item.y = (_dragY! + dy).clamp(0.0, nesCanvasBaseH - item.h);
      }
    });
  }

  Widget _buildItem(NesWidgetItem item, double scale) {
    switch (item.type) {
      case NesWidgetType.screen:
        return Container(
          decoration: BoxDecoration(color: Colors.transparent, borderRadius: BorderRadius.circular(4),
            border: Border.all(color: const Color(0x44FFFFFF))),
          child: ValueListenableBuilder<ui.Image?>(
            valueListenable: _frameNotifier,
            builder: (_, img, __) => img == null
                ? const Center(child: CircularProgressIndicator(strokeWidth: 2))
                : RepaintBoundary(child: RawImage(image: img, fit: BoxFit.fill)),
          ),
        );
      case NesWidgetType.dpad:
        return _Dpad(ctrl: _ctrl, locked: !_editing);
      case NesWidgetType.joystick:
        return _Joystick(ctrl: _ctrl, locked: !_editing);
      case NesWidgetType.abxy:
        return _Abxy(ctrl: _ctrl, turboHz: _turboHz, locked: !_editing);
      case NesWidgetType.singleBtn:
        return _SingleButton(ctrl: _ctrl, turboHz: _turboHz, locked: !_editing,
          label: (item.btn ?? 'a').toUpperCase(), btn: item.btn ?? 'a');
      case NesWidgetType.startSelect:
        return _StartSelect(ctrl: _ctrl, locked: !_editing);
      case NesWidgetType.macro:
        final def = MacroStore.instance.get('nes', item.macroId ?? '');
        if (def == null) return const SizedBox.shrink();
        return MacroKeyButton(def: def, sink: _NesMacroSink(_ctrl), enabled: !_editing, small: true);
    }
  }
}

/// NES 宏执行适配（连发与普通按键共用同一套 NesController 接口）
class _NesMacroSink implements MacroSink {
  _NesMacroSink(this.ctrl);
  final NesController ctrl;
  static const _map = <String, NesButton>{
    'a': NesButton.a, 'b': NesButton.b,
    'start': NesButton.start, 'select': NesButton.select,
    'up': NesButton.up, 'down': NesButton.down,
    'left': NesButton.left, 'right': NesButton.right,
  };
  @override
  bool supports(String button) => _map.containsKey(button);
  @override
  void down(String button) => ctrl.press(_map[button]!);
  @override
  void up(String button) => ctrl.release(_map[button]!);
  @override
  void turboOn(String button, int hz) => ctrl.startTurbo(_map[button]!, hz: hz);
  @override
  void turboOff(String button) => ctrl.stopTurbo(_map[button]!);
}

/// 十字方向键
class _Dpad extends StatefulWidget {
  const _Dpad({required this.ctrl, required this.locked});
  final NesController ctrl;
  final bool locked;
  @override
  State<_Dpad> createState() => _DpadState();
}

class _DpadState extends State<_Dpad> {
  NesButton? _cur;
  void _dir(Offset p, Size s) {
    final dx = p.dx - s.width / 2, dy = p.dy - s.height / 2;
    if (dx.abs() > dy.abs()) {
      _set(dx > 0 ? NesButton.right : NesButton.left);
    } else {
      _set(dy > 0 ? NesButton.down : NesButton.up);
    }
  }
  void _set(NesButton? b) {
    if (b == _cur) return;
    if (_cur != null) widget.ctrl.release(_cur!);
    _cur = b;
    if (b != null) widget.ctrl.press(b);
  }
  @override
  void dispose() { _set(null); super.dispose(); }
  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: widget.locked ? (e) => _dir(e.localPosition, context.size!) : null,
    onPointerMove: widget.locked ? (e) { if (e.buttons != 0) _dir(e.localPosition, context.size!); } : null,
    onPointerUp: widget.locked ? (_) => _set(null) : null,
    onPointerCancel: widget.locked ? (_) => _set(null) : null,
    child: LayoutBuilder(builder: (_, c) {
      final w = c.maxWidth, h = c.maxHeight, arm = math.min(w, h) / 3;
      return Stack(children: [
        Center(child: Container(width: arm, height: h, color: const Color(0xAA2A2A44))),
        Center(child: Container(width: w, height: arm, color: const Color(0xAA2A2A44))),
        Center(child: Container(width: arm * 0.7, height: arm * 0.7,
          decoration: const BoxDecoration(color: Color(0xFF444466), shape: BoxShape.circle))),
      ]);
    }),
  );
}

/// 摇杆（模拟四向）
class _Joystick extends StatefulWidget {
  const _Joystick({required this.ctrl, required this.locked});
  final NesController ctrl;
  final bool locked;
  @override
  State<_Joystick> createState() => _JoystickState();
}

class _JoystickState extends State<_Joystick> {
  NesButton? _cur;
  Offset _knob = Offset.zero;
  void _update(Offset p, Size s) {
    final c = Offset(s.width / 2, s.height / 2);
    final d = p - c;
    final maxR = math.min(s.width, s.height) * 0.35;
    _knob = d.distance > maxR ? c + d / d.distance * maxR : p;
    final dir = d.distance < maxR * 0.25
        ? null
        : (d.dx.abs() > d.dy.abs() ? (d.dx > 0 ? NesButton.right : NesButton.left)
            : (d.dy > 0 ? NesButton.down : NesButton.up));
    if (dir != _cur) {
      if (_cur != null) widget.ctrl.release(_cur!);
      _cur = dir;
      if (dir != null) widget.ctrl.press(dir);
    }
    setState(() {});
  }
  void _reset() {
    if (_cur != null) widget.ctrl.release(_cur!);
    _cur = null; _knob = Offset.zero; setState(() {});
  }
  @override
  void dispose() { if (_cur != null) widget.ctrl.release(_cur!); super.dispose(); }
  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: widget.locked ? (e) => _update(e.localPosition, context.size!) : null,
    onPointerMove: widget.locked ? (e) { if (e.buttons != 0) _update(e.localPosition, context.size!); } : null,
    onPointerUp: widget.locked ? (_) => _reset() : null,
    onPointerCancel: widget.locked ? (_) => _reset() : null,
    child: LayoutBuilder(builder: (_, c) {
      final center = Offset(c.maxWidth / 2, c.maxHeight / 2);
      final pos = _knob == Offset.zero ? center : _knob;
      return Stack(children: [
        Center(child: Container(width: math.min(c.maxWidth, c.maxHeight) * 0.9,
          height: math.min(c.maxWidth, c.maxHeight) * 0.9,
          decoration: BoxDecoration(color: const Color(0x55222A44), shape: BoxShape.circle,
            border: Border.all(color: const Color(0x66FFFFFF), width: 1.5)))),
        Positioned(left: pos.dx - 22, top: pos.dy - 22,
          child: Container(width: 44, height: 44,
            decoration: BoxDecoration(color: const Color(0xCC7CFC9B), shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.4), blurRadius: 6)]))),
      ]);
    }),
  );
}

/// A/B 单击 + X/Y 连击
class _Abxy extends StatelessWidget {
  const _Abxy({required this.ctrl, required this.turboHz, required this.locked});
  final NesController ctrl;
  final int turboHz;
  final bool locked;

  Widget _btn(String label, NesButton b, bool turbo, double left, double top, Color color) =>
      Positioned(
        left: left, top: top,
        child: Listener(
          onPointerDown: locked ? (_) {
            if (turbo) ctrl.startTurbo(b, hz: turboHz); else ctrl.press(b);
          } : null,
          onPointerUp: locked ? (_) {
            if (turbo) ctrl.stopTurbo(b); else ctrl.release(b);
          } : null,
          onPointerCancel: locked ? (_) {
            if (turbo) ctrl.stopTurbo(b); else ctrl.release(b);
          } : null,
          child: Container(width: 48, height: 48,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle,
              border: Border.all(color: Colors.white.withOpacity(0.5), width: 1.5)),
            child: Center(child: Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF0A0A18))))),
        ),
      );

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (_, c) {
    final sx = c.maxWidth / 130, sy = c.maxHeight / 130;
    return Stack(children: [
      _btn('Y', NesButton.b, true, 4 * sx, 10 * sy, const Color(0xFFCE93D8)),
      _btn('X', NesButton.a, true, 68 * sx, 10 * sy, const Color(0xFFCE93D8)),
      _btn('B', NesButton.b, false, 4 * sx, 72 * sy, const Color(0xFFFF8A80)),
      _btn('A', NesButton.a, false, 68 * sx, 72 * sy, const Color(0xFF7CFC9B)),
    ]);
  });
}

/// Start / Select
class _StartSelect extends StatelessWidget {
  const _StartSelect({required this.ctrl, required this.locked});
  final NesController ctrl;
  final bool locked;
  Widget _btn(String label, NesButton b) => Expanded(child: Listener(
    onPointerDown: locked ? (_) => ctrl.press(b) : null,
    onPointerUp: locked ? (_) => ctrl.release(b) : null,
    onPointerCancel: locked ? (_) => ctrl.release(b) : null,
    child: Container(margin: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(color: const Color(0xAA445577), borderRadius: BorderRadius.circular(16)),
      child: Center(child: Text(label, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.bold, color: Colors.white)))),
  ));
  @override
  Widget build(BuildContext context) => Row(children: [_btn('SELECT', NesButton.select), _btn('START', NesButton.start)]);
}

/// 单独添加的 A/B/X/Y 按键（A/B 单击，X/Y 连击）
class _SingleButton extends StatelessWidget {
  const _SingleButton({
    required this.ctrl,
    required this.turboHz,
    required this.locked,
    required this.label,
    required this.btn,
  });
  final NesController ctrl;
  final int turboHz;
  final bool locked;
  final String label;
  final String btn;

  bool get _turbo => btn == 'x' || btn == 'y';
  NesButton get _nesBtn => (btn == 'a' || btn == 'x') ? NesButton.a : NesButton.b;
  Color get _color {
    if (btn == 'c') return const Color(0xFFFFD24A); // C = A+B 同时按
    if (btn == 'z') return const Color(0xFF9FA8DA); // Z = X+Y 同时连击
    return _turbo ? const Color(0xFFCE93D8) : (btn == 'a' ? const Color(0xFF7CFC9B) : const Color(0xFFFF8A80));
  }

  void _down() {
    if (btn == 'c') {
      ctrl.press(NesButton.a);
      ctrl.press(NesButton.b);
    } else if (btn == 'z') {
      ctrl.startTurbo(NesButton.a, hz: turboHz);
      ctrl.startTurbo(NesButton.b, hz: turboHz);
    } else if (_turbo) {
      ctrl.startTurbo(_nesBtn, hz: turboHz);
    } else {
      ctrl.press(_nesBtn);
    }
  }

  void _up() {
    if (btn == 'c') {
      ctrl.release(NesButton.a);
      ctrl.release(NesButton.b);
    } else if (btn == 'z') {
      ctrl.stopTurbo(NesButton.a);
      ctrl.stopTurbo(NesButton.b);
    } else if (_turbo) {
      ctrl.stopTurbo(_nesBtn);
    } else {
      ctrl.release(_nesBtn);
    }
  }

  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: locked ? (_) => _down() : null,
        onPointerUp: locked ? (_) => _up() : null,
        onPointerCancel: locked ? (_) => _up() : null,
        child: LayoutBuilder(builder: (_, c) => Center(
          child: Container(
            width: c.maxWidth, height: c.maxHeight,
            decoration: BoxDecoration(color: _color, shape: BoxShape.circle,
              border: Border.all(color: Colors.white.withOpacity(0.5), width: 1.5)),
            child: Center(child: Text(label,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Color(0xFF0A0A18)))),
          ),
        )),
      );
}
