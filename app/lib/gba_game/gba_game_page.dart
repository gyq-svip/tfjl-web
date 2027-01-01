import 'dart:async';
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
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../bg_setting.dart';
import '../game_keymap.dart';
import '../game_macro.dart';
import '../game_macro_sheet.dart';
import '../telemetry.dart';
import '../nes_game/game_rom_cloud.dart';
import '../ui_alpha.dart';
import 'gba_controller.dart';
import 'gba_layout.dart';

/// 🎮 GBA 游戏页面（mGBA 原生核心，横屏体验，支持自由布局控件：摇杆/方向键可切换、按键可拖动缩放/增删）
class GbaGamePage extends StatefulWidget {
  const GbaGamePage({super.key});

  @override
  State<GbaGamePage> createState() => _GbaGamePageState();
}

class _GbaGamePageState extends State<GbaGamePage> {
  final _ctrl = GbaController();
  final _cloud = GameRomCloud.gba;
  static const _soundKey = 'tfjl_gba_sound_on_v1';

  bool _coreReady = false;
  bool _coreChecked = false;
  String _status = '加载中…';
  String _romKey = '';
  String _saveDir = '';

  List<GameRom> _cloudRoms = [];
  List<CachedGameRom> _cached = [];
  String _cloudStatus = '';
  bool _bgSoundBefore = true;
  double _alpha = 1.0; // 底层动画背景可见度（BgSetting.opacity，与 NES 一致）
  Timer? _sramTimer;
  final Map<PhysicalKeyboardKey, int> _heldKeys = {}; // 硬件键盘映射（统一键位设置）

  // 触屏控件自由布局
  List<GbaCtlItem> _items = GbaLayout.defaults();
  bool _editing = false;
  bool _landscape = false; // 横竖屏自由切换（与 NES 一致，默认竖屏）
  static const _orientKey = 'tfjl_gba_orient_v1';
  Offset? _dragStart;
  double? _dragX, _dragY, _dragW, _dragH;
  bool _dragResize = false;
  GbaCtlItem? _dragItem;

  final ValueNotifier<ui.Image?> _frameNotifier = ValueNotifier<ui.Image?>(null);
  // 每帧只刷新游戏画面这一小块，不再整页 setState
  late final VoidCallback _frameCb = () {
    _frameNotifier.value = _ctrl.frame;
  };

  @override
  void initState() {
    super.initState();
    HardwareKeyboard.instance.addHandler(_onKeyEvent);
    GameKeymap.instance.ensureLoaded();
    MacroStore.instance.ensureLoaded('gba');
    MacroStore.instance.addListener(_onMacroChanged);
    Telemetry.I.enterPage('gba_game');
    _init();
  }

  int _actionToGba(GameAction a) {
    switch (a) {
      case GameAction.up:
        return GbaBtn.up;
      case GameAction.down:
        return GbaBtn.down;
      case GameAction.left:
        return GbaBtn.left;
      case GameAction.right:
        return GbaBtn.right;
      case GameAction.a:
        return GbaBtn.a;
      case GameAction.b:
        return GbaBtn.b;
      case GameAction.start:
        return GbaBtn.start;
      case GameAction.select:
        return GbaBtn.select;
      case GameAction.l:
        return GbaBtn.l;
      case GameAction.r:
        return GbaBtn.r;
    }
  }

  bool _onKeyEvent(KeyEvent e) {
    if (GameKeymap.instance.capturing) {
      GameKeymap.instance.handleCaptureEvent(e);
      return true;
    }
    if (_editing) return false;
    if (!_coreReady || _ctrl.romName.isEmpty) return false;
    if (e is KeyDownEvent) {
      final act = GameKeymap.instance.actionFor(e.logicalKey, includeLR: true, arrowsAsDirections: true);
      if (act == null) return false;
      final bit = _actionToGba(act);
      if (_heldKeys[e.physicalKey] == null) {
        _heldKeys[e.physicalKey] = bit;
        _ctrl.pressButton(bit);
      }
      if (const bool.fromEnvironment('TFJL_AUDIO_DEBUG')) {
        debugPrint('[KEYDBG] GBA down ${e.logicalKey.keyLabel} -> ${act.name}');
      }
      return true;
    }
    if (e is KeyUpEvent) {
      final bit = _heldKeys.remove(e.physicalKey);
      if (bit == null) return false;
      if (!_heldKeys.values.contains(bit)) _ctrl.releaseButton(bit);
      return true;
    }
    return false;
  }

  void _releaseHeldKeys() {
    if (_heldKeys.isEmpty) return;
    final bits = _heldKeys.values.toSet();
    _heldKeys.clear();
    for (final b in bits) {
      _ctrl.releaseButton(b);
    }
  }

  Future<void> _applyOrientation() async {
    await SystemChrome.setPreferredOrientations(_landscape
        ? const [DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]
        : const [DeviceOrientation.portraitUp]);
  }

  Future<void> _toggleOrientation() async {
    setState(() => _landscape = !_landscape);
    await _applyOrientation();
    try { await (await SharedPreferences.getInstance()).setString(_orientKey, _landscape ? 'landscape' : 'portrait'); } catch (_) {}
    if (mounted) setState(() {});
  }

  Future<void> _init() async {
    // 默认竖屏（与 NES 一致），仅在用户明确选过横屏时才横屏
    try {
      final o = (await SharedPreferences.getInstance()).getString(_orientKey);
      _landscape = o == 'landscape';
    } catch (_) {}
    await _applyOrientation();
    _bgSoundBefore = BgSetting.soundOn;
    if (_bgSoundBefore) {
      await BgSetting.setSound(false);
      UiAlpha.notifier.notifyListeners();
    }
    _alpha = BgSetting.opacity;
    final docs = await getApplicationDocumentsDirectory();
    _saveDir = '${docs.path}/games/gba/saves';
    try { await Directory(_saveDir).create(recursive: true); } catch (_) {}
    try { _items = await GbaLayout.load(); } catch (_) {}
    _coreReady = _ctrl.init('${docs.path}/games/gba');
    _coreChecked = true;
    bool sound = true;
    try { sound = (await SharedPreferences.getInstance()).getBool(_soundKey) ?? true; } catch (_) {}
    await _ctrl.initAudio(enable: sound);
    _ctrl.addFrameListener(_frameCb);
    if (!mounted) return;
    setState(() {});
    if (!_coreReady) {
      setState(() => _status = 'GBA 核心不可用（仅支持 Android arm64 / iOS arm64）');
      return;
    }
    // 先刷新云端列表（不阻塞），再自动打开上次玩的那款
    unawaited(_refreshCloud());
    String? last;
    try { last = (await SharedPreferences.getInstance()).getString('tfjl_gba_last_rom_v1'); } catch (_) {}
    if (last != null) {
      final c = await _findCachedByKey(last);
      if (c != null && mounted) { await _openCached(c); }
    }
  }

  Future<CachedGameRom?> _findCachedByKey(String key) async {
    for (final c in await _cloud.cachedList()) {
      if (c.rom.file == key) return c;
    }
    return null;
  }

  Future<void> _rememberLast(String key) async {
    try { await (await SharedPreferences.getInstance()).setString('tfjl_gba_last_rom_v1', key); } catch (_) {}
  }

  Future<void> _refreshCloud() async {
    try {
      final remote = await _cloud.fetchIndex();
      if (!mounted) return;
      setState(() {
        _cloudRoms = remote;
        _cloudStatus = '云端 ${remote.length} 款 · 缓存中…';
      });
      final cached = await _cloud.sync(remote);
      if (!mounted) return;
      setState(() {
        _cached = cached;
        _cloudStatus = '云端 ${remote.length} 款 · 已缓存 ${cached.length} 款';
      });
      // 若还没打开任何游戏，自动打开第一款已缓存 GBA
      if (_ctrl.romName.isEmpty && cached.isNotEmpty && _coreReady) {
        await _openCached(cached.first);
      }
    } catch (_) {
      if (mounted) setState(() => _cloudStatus = '云端暂不可用');
      // 无网时尝试直接打开本地已缓存的第一款
      if (_ctrl.romName.isEmpty && _coreReady) {
        final list = await _cloud.cachedList();
        if (list.isNotEmpty && mounted) await _openCached(list.first);
      }
    }
  }

  Future<void> _openCached(CachedGameRom c) async {
    final dir = await _cloud.cacheDir();
    final path = '${dir.path}/${c.localFile}';
    if (!File(path).existsSync()) return;
    _startRom(path, c.rom.file, c.rom.displayName);
    await _rememberLast(c.rom.file);
  }

  Future<void> _openCloudRom(GameRom r) async {
    final cached = await _cloud.cachedList();
    for (final c in cached) {
      if (c.rom.file == r.file) { await _openCached(c); return; }
    }
    if (!mounted) return;
    setState(() => _status = '下载 ${r.displayName}…');
    final c = await _cloud.downloadOne(r);
    if (c == null) { if (mounted) setState(() => _status = '下载失败'); return; }
    final list = await _cloud.cachedList();
    if (mounted) setState(() => _cached = list);
    await _openCached(c);
  }

  void _startRom(String path, String key, String name) {
    final saf = '$_saveDir/${md5.convert(utf8.encode(key))}.sav';
    final ok = _ctrl.loadRomFile(path, name, savPath: saf);
    if (!ok) {
      if (mounted) setState(() => _status = '加载失败：$name');
      return;
    }
    _romKey = key;
    _ctrl.start();
    _sramTimer?.cancel();
    _sramTimer = Timer.periodic(const Duration(seconds: 5), (_) => _saveSram());
    Telemetry.I.action('emu_play', {'system': 'gba', 'game': name});
    if (mounted) setState(() => _status = name);
  }

  void _saveSram() {
    if (!_coreReady || _romKey.isEmpty) return;
    try { _ctrl.saveSramIf('$_saveDir/${md5.convert(utf8.encode(_romKey))}.sav'); } catch (_) {}
  }

  Future<void> _pickLocalRom() async {
    try {
      final path = await pickLocalRomPath(context, 'gba');
      if (path == null) return;
      final bytes = await File(path).readAsBytes();
      final isGba = bytes.length >= 0xC0 && bytes[0xB2] == 0x96; // GBA 卡带头固定字节
      if (!isGba && bytes.length < 64) {
        if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('❌ 不是有效的 .gba 游戏文件')));
        return;
      }
      final name = path.split(RegExp(r'[\\/]')).last;
      _startRom(path, 'local:$name', name);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('❌ 读取失败：$e')));
    }
  }

  // ==================== 存档（即时存档 state + 电池 SRAM） ====================
  String get _stateFileKey => md5.convert(utf8.encode(_romKey)).toString();

  /// 3 个独立存档卡槽（每款游戏互不覆盖）；卡槽1 兼容旧单存档路径
  File _stateFile(int slot) {
    final f = File('$_saveDir/${_stateFileKey}_slot$slot.state');
    if (slot == 1 && !f.existsSync()) {
      final old = File('$_saveDir/$_stateFileKey.state');
      if (old.existsSync()) return old;
    }
    return f;
  }

  String _slotInfo(File f) {
    if (!f.existsSync()) return '暂无存档';
    final st = f.statSync();
    final t = st.modified;
    final d = '${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')} '
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return '$d · ${(st.size / 1024).toStringAsFixed(1)} KB';
  }

  Future<void> _saveMenu() async {
    if (_ctrl.romName.isEmpty) { _toast('请先选择游戏'); return; }
    final slots = <int, File>{for (final s in [1, 2, 3]) s: _stateFile(s)};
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
    if (parts[0] == 'save') {
      final data = _ctrl.saveState();
      if (data == null) { _toast('❌ 保存失败'); return; }
      f.writeAsBytesSync(data);
      _saveSram();
      _toast('✅ 卡槽 $slot 进度已保存（${(data.length / 1024).toStringAsFixed(1)} KB）');
    } else if (parts[0] == 'load') {
      if (!f.existsSync()) { _toast('卡槽 $slot 暂无存档，先点保存'); return; }
      final ok = _ctrl.loadState(f.readAsBytesSync());
      _toast(ok ? '✅ 已恢复卡槽 $slot 的进度' : '❌ 存档读取失败');
    } else if (parts[0] == 'del') {
      try { f.deleteSync(); } catch (_) {}
      _toast('🗑 卡槽 $slot 存档已删除');
    }
  }

  void _toast(String s) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(s), duration: const Duration(seconds: 2)));
  }

  // ==================== 游戏库菜单 ====================
  Future<void> _romMenu() async {
    final pick = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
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
        ListTile(dense: true,
          leading: const Icon(Icons.folder_open, size: 18, color: Color(0xFFFFD24A)),
          title: const Text('📂 选择本地 .gba 游戏文件', style: TextStyle(fontSize: 13, color: Color(0xFFFFD24A))),
          onTap: () { Navigator.pop(ctx); _pickLocalRom(); }),
        Padding(padding: const EdgeInsets.fromLTRB(12, 8, 12, 2),
          child: Text('☁ 云端游戏（后台管理 · ${_cloudStatus.isEmpty ? "加载中…" : _cloudStatus}）',
            style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        for (final r in _cloudRoms)
          ListTile(dense: true,
            leading: const Icon(Icons.cloud_download, size: 18, color: Color(0xFFFFD24A)),
            title: Text(r.displayName, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            subtitle: Text(_cached.any((c) => c.rom.file == r.file)
                ? '已缓存到本地 · 点开即玩'
                : '未缓存 · 点此下载（${(r.size / 1024).toStringAsFixed(0)} KB）',
                style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
            trailing: _romKey == r.file ? const Icon(Icons.check, color: Color(0xFF7CFC9B)) : null,
            onTap: () => Navigator.pop(ctx, 'cloud:${r.file}')),
        if (_cloudRoms.isEmpty)
          ListTile(dense: true, title: Text(_cloudStatus.isEmpty ? '正在获取云端列表…' : _cloudStatus,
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
    if (pick.startsWith('cloud:')) {
      final file = pick.substring(6);
      for (final r in _cloudRoms) {
        if (r.file == file) { try { await _openCloudRom(r); } catch (e) { _toast('❌ 加载失败：$e'); } return; }
      }
    }
  }

  // ==================== 设置 / 自定义控件 ====================
  GbaCtlItem _defaultItemFor(GbaCtlType t) {
    switch (t) {
      case GbaCtlType.screen:
        return GbaCtlItem(type: t, x: 20, y: 8, w: 320, h: 214);
      case GbaCtlType.joystick:
      case GbaCtlType.dpad:
        return GbaCtlItem(type: t, x: 14, y: 430, w: 136, h: 136);
      case GbaCtlType.a:
        return GbaCtlItem(type: t, x: 254, y: 434, w: 72, h: 72);
      case GbaCtlType.b:
        return GbaCtlItem(type: t, x: 176, y: 466, w: 72, h: 72);
      case GbaCtlType.l:
        return GbaCtlItem(type: t, x: 14, y: 330, w: 76, h: 42);
      case GbaCtlType.r:
        return GbaCtlItem(type: t, x: 270, y: 330, w: 76, h: 42);
      case GbaCtlType.select:
        return GbaCtlItem(type: t, x: 112, y: 352, w: 64, h: 36);
      case GbaCtlType.start:
        return GbaCtlItem(type: t, x: 184, y: 352, w: 64, h: 36);
      case GbaCtlType.c_ab:
        return GbaCtlItem(type: t, x: 254, y: 516, w: 72, h: 48);
      case GbaCtlType.macro:
        return GbaCtlItem(type: t, x: 140, y: 516, w: 84, h: 48);
      case GbaCtlType.turboX:
        return GbaCtlItem(type: t, x: 176, y: 566, w: 54, h: 48);
      case GbaCtlType.turboY:
        return GbaCtlItem(type: t, x: 254, y: 568, w: 54, h: 48);
    }
  }

  Future<void> _moreMenu() async {
    final hasJoystick = _items.any((i) => i.type == GbaCtlType.joystick);
    final act = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('⚙ GBA 设置', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        ListTile(leading: Icon(_editing ? Icons.lock : Icons.lock_open, color: const Color(0xFF7CFC9B)),
          title: Text(_editing ? '🔒 锁定布局（开始游戏）' : '✏️ 编辑布局（拖动/缩放/删除控件）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'edit')),
        ListTile(leading: const Icon(Icons.screen_rotation, color: Color(0xFF4ECDC4)),
          title: Text(_landscape ? '📱 切换竖屏（单手/竖屏也能玩）' : '🔄 切换横屏（GBA 原生比例）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'orient')),
        ListTile(leading: const Icon(Icons.gamepad, color: Color(0xFFFFD24A)),
          title: Text('🕹 移动控制：切换为${hasJoystick ? "方向键" : "摇杆"}', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'switchMove')),
        ListTile(leading: const Icon(Icons.add_circle_outline, color: Color(0xFF4ECDC4)),
          title: const Text('➕ 添加控件（摇杆/方向键/A/B/L/R/START/SELECT）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'add')),
        ListTile(leading: const Icon(Icons.restore, color: Color(0xFFFFD24A)),
          title: const Text('♻️ 恢复默认布局', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'restore')),
        ListTile(leading: const Icon(Icons.keyboard, color: Color(0xFF4ECDC4)),
          title: const Text('⌨️ 键盘按键设置（NES / GBA 通用）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'keymap')),
        ListTile(leading: const Icon(Icons.bolt, color: Color(0xFFFFD24A)),
          title: const Text('⚡ 一键连招宏（添加多个自定义宏键）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'macro')),
        ListTile(leading: const Icon(Icons.videogame_asset, color: Color(0xFF7CFC9B)),
          title: const Text('🎮 返回 NES 模拟器', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'nes')),
        ListTile(leading: Icon(_ctrl.paused ? Icons.play_arrow : Icons.pause),
          title: Text(_ctrl.paused ? '继续游戏' : '暂停游戏', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'pause')),
        ListTile(leading: const Icon(Icons.restart_alt),
          title: const Text('重开游戏', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'reset')),
        ListTile(leading: const Icon(Icons.opacity, color: Color(0xFF4ECDC4)),
          title: Text('动画背景亮度 ${(_alpha * 100).round()}%', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'alpha')),
      ]))),
    );
    if (act == null || !mounted) return;
    switch (act) {
      case 'edit':
        _releaseHeldKeys();
        setState(() => _editing = !_editing);
        break;
      case 'orient':
        await _toggleOrientation();
        break;
      case 'switchMove':
        _switchMoveType();
        break;
      case 'add':
        await _addCtlMenu();
        break;
      case 'restore':
        setState(() { _items = GbaLayout.defaults(); _editing = false; });
        _persistLayout();
        break;
      case 'keymap':
        await showGameKeymapSheet(context, showLR: true);
        break;
      case 'macro':
        await showGameMacroSheet(context, system: 'gba', onAddToCanvas: _addMacroCtl);
        break;
      case 'nes':
        if (mounted) Navigator.pop(context);
        break;
      case 'pause':
        setState(() => _ctrl.togglePause());
        break;
      case 'reset':
        setState(() => _ctrl.reset());
        break;
      case 'save':
        _saveMenu();
        break;
      case 'alpha':
        _alphaMenu();
        break;
    }
  }

  void _switchMoveType() {
    setState(() {
      final hasJoystick = _items.any((i) => i.type == GbaCtlType.joystick);
      final idx = _items.indexWhere((i) => i.type == GbaCtlType.joystick || i.type == GbaCtlType.dpad);
      if (idx >= 0) {
        final old = _items[idx];
        _items[idx] = GbaCtlItem(
          type: hasJoystick ? GbaCtlType.dpad : GbaCtlType.joystick,
          x: old.x, y: old.y, w: old.w, h: old.h,
        );
      } else {
        _items.add(_defaultItemFor(hasJoystick ? GbaCtlType.dpad : GbaCtlType.joystick));
      }
    });
    _persistLayout();
  }

  Future<void> _addCtlMenu() async {
    final pick = await showModalBottomSheet<GbaCtlType>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('➕ 添加控件', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        for (final t in GbaCtlType.values)
          ListTile(dense: true,
            leading: const Icon(Icons.add, size: 18, color: Color(0xFF4ECDC4)),
            title: Text(t.label + (_items.any((i) => i.type == t) ? '（已存在，仍可再加）' : ''), style: const TextStyle(fontSize: 13)),
            onTap: () {
              Navigator.pop(ctx, t);
              if (t == GbaCtlType.macro) {
                showGameMacroSheet(context, system: 'gba', onAddToCanvas: _addMacroCtl);
              }
            }),
      ]))),
    );
    if (pick == null || !mounted || pick == GbaCtlType.macro) return;
    final it = _defaultItemFor(pick);
    final item = GbaCtlItem(
      type: pick,
      x: (it.x + 16).clamp(0.0, GbaLayout.baseW - it.w),
      y: (it.y - 8).clamp(0.0, GbaLayout.baseH - it.h),
      w: it.w, h: it.h,
    );
    setState(() {
      _items.add(item);
      _editing = true;
    });
    _persistLayout();
  }

  void _persistLayout() {
    unawaited(GbaLayout.save(_items));
  }

  void _onMacroChanged() {
    if (mounted) setState(() {});
  }

  void _addMacroCtl(MacroDef def) {
    final it = _defaultItemFor(GbaCtlType.macro);
    final n = _items.where((i) => i.type == GbaCtlType.macro).length;
    setState(() {
      _items.add(GbaCtlItem(
        type: GbaCtlType.macro,
        x: (it.x + 16 + (n % 3) * 92).clamp(0.0, GbaLayout.baseW - it.w),
        y: (it.y - 8 - (n ~/ 3) * 56).clamp(0.0, GbaLayout.baseH - it.h),
        w: it.w, h: it.h,
        macroId: def.id,
      ));
    });
    _persistLayout();
  }

  void _startDrag(PointerDownEvent e, GbaCtlItem item, double scale, bool resize) {
    _dragStart = e.position;
    _dragItem = item;
    _dragResize = resize;
    _dragX = item.x; _dragY = item.y; _dragW = item.w; _dragH = item.h;
  }

  void _moveDrag(PointerMoveEvent e, GbaCtlItem item, double scale, bool resize) {
    if (_dragStart == null || _dragItem != item || _dragResize != resize) return;
    final dx = (e.position.dx - _dragStart!.dx) / scale;
    final dy = (e.position.dy - _dragStart!.dy) / scale;
    setState(() {
      if (resize) {
        item.w = (_dragW! + dx).clamp(36.0, GbaLayout.baseW - item.x);
        item.h = (_dragH! + dy).clamp(26.0, GbaLayout.baseH - item.y);
      } else {
        item.x = (_dragX! + dx).clamp(0.0, GbaLayout.baseW - item.w);
        item.y = (_dragY! + dy).clamp(0.0, GbaLayout.baseH - item.h);
      }
    });
  }

  Future<void> _toggleSound() async {
    _ctrl.soundOn = !_ctrl.soundOn;
    try { await (await SharedPreferences.getInstance()).setBool(_soundKey, _ctrl.soundOn); } catch (_) {}
    if (mounted) setState(() {});
  }

  Future<void> _setBgOpacity(double v) async {
    BgSetting.opacity = v.clamp(0.15, 1.0);
    await BgSetting.save();
    UiAlpha.notifier.notifyListeners();
    if (mounted) setState(() => _alpha = BgSetting.opacity);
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
    if (mounted) setState(() => _alpha = BgSetting.opacity);
  }

  @override
  void dispose() {
    HardwareKeyboard.instance.removeHandler(_onKeyEvent);
    MacroRunner.I.cancel();
    MacroStore.instance.removeListener(_onMacroChanged);
    _releaseHeldKeys();
    _frameNotifier.dispose();
    _sramTimer?.cancel();
    _saveSram();
    // 恢复系统默认方向（不要锁成竖屏，否则返回 NES 页后横屏按钮会失效）
    SystemChrome.setPreferredOrientations(const []);
    _ctrl.removeFrameListener(_frameCb);
    _ctrl.dispose();
    if (_bgSoundBefore && !BgSetting.soundOn) {
      BgSetting.setSound(true).then((_) => UiAlpha.notifier.notifyListeners());
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.transparent, // 与 NES 一致：透出底层动画背景
      appBar: AppBar(
        backgroundColor: const Color(0x9916162C),
        elevation: 0,
        title: InkWell(
          onTap: () => switchEmulatorFromTitle(context, 'gba'),
          borderRadius: BorderRadius.circular(8),
          child: Padding(padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Flexible(child: Text('🕹 GBA · ${_ctrl.romName.isEmpty ? _status : _ctrl.romName}',
                style: const TextStyle(fontSize: 12.5, color: Color(0xFF7CFC9B)),
                maxLines: 1, overflow: TextOverflow.ellipsis)),
              const Icon(Icons.keyboard_arrow_down, size: 14, color: Color(0xFF7CFC9B)),
            ])),
        ),
        // 与 NES 页保持一致的顶部按钮顺序：游戏库 / 本地文件 / 声音 / 更多设置
        actions: [
          IconButton(tooltip: '游戏库', icon: const Icon(Icons.sports_esports, size: 20, color: Color(0xFF4ECDC4)),
            onPressed: _coreReady ? _romMenu : null),
          IconButton(tooltip: '选择本地游戏文件', icon: const Icon(Icons.folder_open, size: 20, color: Color(0xFF4ECDC4)),
            onPressed: _coreReady ? _pickLocalRom : null),
          IconButton(tooltip: '存档（3 个卡槽）', icon: const Icon(Icons.save, size: 20, color: Color(0xFFFFD24A)),
            onPressed: _coreReady ? _saveMenu : null),
          IconButton(tooltip: '声音开关', icon: Icon(_ctrl.soundOn ? Icons.volume_up : Icons.volume_off, size: 20),
            onPressed: _toggleSound),
          IconButton(tooltip: '更多设置（布局/摇杆/键盘/进度）', icon: const Icon(Icons.more_vert, size: 20),
            onPressed: _moreMenu),
        ],
      ),
      body: SafeArea(
        child: LayoutBuilder(builder: (context, con) {
          // 与 NES 完全一致的 360x620 画布：屏幕在上、摇杆左下、ABXY 右下
          final scale = math.min(con.maxWidth / GbaLayout.baseW, con.maxHeight / GbaLayout.baseH);
          final canvasW = GbaLayout.baseW * scale;
          final canvasH = GbaLayout.baseH * scale;
          final offX = (con.maxWidth - canvasW) / 2;
          final offY = (con.maxHeight - canvasH) / 2;
          return Stack(children: [
            if (_coreReady)
              Positioned(
                left: offX, top: offY, width: canvasW, height: canvasH,
                child: Stack(children: [
                  for (final item in _items)
                    Positioned(
                      left: item.x * scale, top: item.y * scale,
                      width: item.w * scale, height: item.h * scale,
                      child: _itemFrame(item, scale),
                    ),
                ]),
              ),
            if (_editing)
              Positioned(
                left: 10, top: 8,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                  decoration: BoxDecoration(color: const Color(0xDD1A1A34), borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: const Color(0xAA7CFC9B))),
                  child: const Text('布局编辑中：拖动移动 · 右下角缩放 · 右上角 ✕ 删除 · 点右上角 ⋮ 可加控件/切摇杆',
                    style: TextStyle(fontSize: 10.5, color: Color(0xFF7CFC9B))),
                ),
              ),
          ]);
        }),
      ),
    );
  }

  Widget _itemFrame(GbaCtlItem item, double scale) {
    final child = _buildCtl(item, scale);
    if (!_editing) return child;
    return Stack(children: [
      Positioned.fill(child: child),
      Positioned.fill(
        child: Listener(
          onPointerDown: (e) => _startDrag(e, item, scale, false),
          onPointerMove: (e) => _moveDrag(e, item, scale, false),
          onPointerUp: (_) => _persistLayout(),
          child: Container(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFF7CFC9B), width: 1.4),
              color: const Color(0x227CFC9B),
            ),
            alignment: Alignment.center,
            child: Text(item.type.label,
                style: const TextStyle(fontSize: 9, color: Color(0xFF07231F), backgroundColor: Color(0xCC7CFC9B))),
          ),
        ),
      ),
      Positioned(
        right: 0, top: 0,
        child: GestureDetector(
          onTap: () {
            setState(() => _items.remove(item));
            _persistLayout();
          },
          child: Container(width: 22, height: 22,
            decoration: const BoxDecoration(color: Color(0xFFFF6B6B), shape: BoxShape.circle),
            child: const Icon(Icons.close, size: 14, color: Colors.white)),
        ),
      ),
      Positioned(
        right: 0, bottom: 0,
        child: Listener(
          onPointerDown: (e) => _startDrag(e, item, scale, true),
          onPointerMove: (e) => _moveDrag(e, item, scale, true),
          onPointerUp: (_) => _persistLayout(),
          child: Container(width: 18, height: 18, color: const Color(0xFF7CFC9B),
            child: const Icon(Icons.drag_handle, size: 12, color: Color(0xFF07231F))),
        ),
      ),
    ]);
  }

  Widget _buildCtl(GbaCtlItem item, double scale) {
    switch (item.type) {
      case GbaCtlType.screen:
        return Container(
          decoration: BoxDecoration(color: Colors.transparent, borderRadius: BorderRadius.circular(4),
            border: Border.all(color: const Color(0x44FFFFFF))),
          child: ValueListenableBuilder<ui.Image?>(
            valueListenable: _frameNotifier,
            builder: (_, img, __) => _screen(img),
          ),
        );
      case GbaCtlType.joystick:
        return _GbaJoystick(ctrl: _ctrl, enabled: !_editing);
      case GbaCtlType.dpad:
        return _GbaDpad(ctrl: _ctrl, enabled: !_editing);
      case GbaCtlType.a:
        return _GbaButton(label: 'A', bit: GbaBtn.a, color: const Color(0xFF7CFC9B), ctrl: _ctrl, enabled: !_editing, small: false);
      case GbaCtlType.b:
        return _GbaButton(label: 'B', bit: GbaBtn.b, color: const Color(0xFFFF8A80), ctrl: _ctrl, enabled: !_editing, small: false);
      case GbaCtlType.l:
        return _GbaButton(label: 'L', bit: GbaBtn.l, color: const Color(0xFF64B5F6), ctrl: _ctrl, enabled: !_editing, small: true);
      case GbaCtlType.r:
        return _GbaButton(label: 'R', bit: GbaBtn.r, color: const Color(0xFF64B5F6), ctrl: _ctrl, enabled: !_editing, small: true);
      case GbaCtlType.start:
        return _GbaButton(label: 'START', bit: GbaBtn.start, color: const Color(0xFFB0BEC5), ctrl: _ctrl, enabled: !_editing, small: true);
      case GbaCtlType.select:
        return _GbaButton(label: 'SELECT', bit: GbaBtn.select, color: const Color(0xFFB0BEC5), ctrl: _ctrl, enabled: !_editing, small: true);
      case GbaCtlType.c_ab:
        return _GbaButton(label: 'C', bit: GbaBtn.a, secondBit: GbaBtn.b, color: const Color(0xFFFFD24A), ctrl: _ctrl, enabled: !_editing, small: true);
      case GbaCtlType.macro:
        final def = MacroStore.instance.get('gba', item.macroId ?? '');
        if (def == null) return const SizedBox.shrink();
        return MacroKeyButton(def: def, sink: _GbaMacroSink(_ctrl), enabled: !_editing, small: true);
      case GbaCtlType.turboX:
        return _GbaButton(label: 'X 连跳', bit: GbaBtn.a, color: const Color(0xFFCE93D8),
            ctrl: _ctrl, enabled: !_editing, small: true, turbo: true);
      case GbaCtlType.turboY:
        return _GbaButton(label: 'Y 连发', bit: GbaBtn.b, color: const Color(0xFFCE93D8),
            ctrl: _ctrl, enabled: !_editing, small: true, turbo: true);
    }
  }

  Widget _screen(ui.Image? frame) {
    if (!_coreChecked) return const CircularProgressIndicator(strokeWidth: 2);
    if (!_coreReady) {
      return Padding(padding: const EdgeInsets.all(20),
        child: Text(_status, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFF8A80), fontSize: 13)));
    }
    if (frame == null) {
      final loadFailed = _status.startsWith('加载失败') || _status.startsWith('下载失败');
      return Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        if (loadFailed) const Icon(Icons.error_outline, size: 42, color: Color(0xFFFF8A80))
        else if (_ctrl.romName.isEmpty) const Icon(Icons.videogame_asset, size: 42, color: Color(0xFF445577))
        else const CircularProgressIndicator(strokeWidth: 2),
        const SizedBox(height: 10),
        Text(loadFailed
            ? _status
            : (_ctrl.romName.isEmpty ? '点右上角 🎮 游戏库选择/下载 GBA 游戏\n（本地 .gba 或云端）\n键盘可自定义：左上角 ⋮ → 键盘按键设置' : _status),
          textAlign: TextAlign.center,
          style: TextStyle(color: loadFailed ? const Color(0xFFFF8A80) : const Color(0xFF9AA4B8), fontSize: 12, height: 1.6)),
      ]);
    }
    return RawImage(image: frame, fit: BoxFit.contain);
  }
}

/// 矩形胶囊按键（A/B/L/R/START/SELECT 通用，自由画布内自适应尺寸）
class _GbaButton extends StatefulWidget {
  const _GbaButton({
    required this.label,
    required this.bit,
    required this.color,
    required this.ctrl,
    required this.enabled,
    required this.small,
    this.secondBit,
    this.turbo = false,
  });
  final String label;
  final int bit;
  final int? secondBit;
  final Color color;
  final GbaController ctrl;
  final bool enabled;
  final bool small;
  final bool turbo;

  @override
  State<_GbaButton> createState() => _GbaButtonState();
}

class _GbaButtonState extends State<_GbaButton> {
  bool _down = false;

  void _press() {
    if (!widget.enabled || _down) return;
    setState(() => _down = true);
    if (widget.turbo) {
      widget.ctrl.startTurbo(widget.bit);
    } else {
      widget.ctrl.pressButton(widget.bit);
      if (widget.secondBit != null) widget.ctrl.pressButton(widget.secondBit!);
    }
  }

  void _release() {
    if (!_down) return;
    setState(() => _down = false);
    if (widget.turbo) {
      widget.ctrl.stopTurbo(widget.bit);
    } else {
      widget.ctrl.releaseButton(widget.bit);
      if (widget.secondBit != null) widget.ctrl.releaseButton(widget.secondBit!);
    }
  }

  @override
  void dispose() {
    if (_down && widget.enabled) {
      if (widget.turbo) widget.ctrl.stopTurbo(widget.bit);
      else {
        widget.ctrl.releaseButton(widget.bit);
        if (widget.secondBit != null) widget.ctrl.releaseButton(widget.secondBit!);
      }
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: (_) => _press(),
      onPointerUp: (_) => _release(),
      onPointerCancel: (_) => _release(),
      child: Container(
        decoration: BoxDecoration(
          color: _down ? widget.color : widget.color.withOpacity(0.88),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: Colors.white.withOpacity(0.5), width: 1.5),
          boxShadow: _down ? const [] : [BoxShadow(color: Colors.black.withOpacity(0.35), blurRadius: 4, offset: const Offset(0, 2))],
        ),
        alignment: Alignment.center,
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: Text(widget.label,
                style: TextStyle(fontSize: widget.small ? 12 : 18, fontWeight: FontWeight.bold, color: const Color(0xFF0A0A18))),
          ),
        ),
      ),
    );
  }
}

/// 方向键（支持斜方向，同时按两个方向）
class _GbaDpad extends StatefulWidget {
  const _GbaDpad({required this.ctrl, required this.enabled});
  final GbaController ctrl;
  final bool enabled;

  @override
  State<_GbaDpad> createState() => _GbaDpadState();
}

class _GbaDpadState extends State<_GbaDpad> {
  int _mask = 0;

  static const _dirs = [GbaBtn.up, GbaBtn.down, GbaBtn.left, GbaBtn.right];

  void _apply(Offset local, Size size) {
    if (!widget.enabled || size.width <= 0 || size.height <= 0) return;
    final cx = size.width / 2, cy = size.height / 2;
    final nx = (local.dx - cx) / cx;
    final ny = (local.dy - cy) / cy;
    int m = 0;
    const t = 0.30;
    if (nx > t) m |= 1 << GbaBtn.right;
    if (nx < -t) m |= 1 << GbaBtn.left;
    if (ny > t) m |= 1 << GbaBtn.down;
    if (ny < -t) m |= 1 << GbaBtn.up;
    if (m == _mask) return;
    final diff = m ^ _mask;
    for (final b in _dirs) {
      if (diff & (1 << b) != 0) {
        if (m & (1 << b) != 0) {
          widget.ctrl.pressButton(b);
        } else {
          widget.ctrl.releaseButton(b);
        }
      }
    }
    setState(() => _mask = m);
  }

  void _release() {
    if (_mask == 0) return;
    for (final b in _dirs) {
      if (_mask & (1 << b) != 0) widget.ctrl.releaseButton(b);
    }
    if (mounted) setState(() => _mask = 0);
    _mask = 0;
  }

  @override
  void dispose() {
    _release();
    super.dispose();
  }

  Widget _arrow(IconData icon, Alignment align, int bit) {
    final on = _mask & (1 << bit) != 0;
    return Align(
      alignment: align,
      child: Padding(
        padding: const EdgeInsets.all(5),
        child: Icon(icon, size: 20, color: on ? const Color(0xFF7CFC9B) : const Color(0xCCB0B8D0)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (_, con) {
      return Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (e) => _apply(e.localPosition, con.biggest),
        onPointerMove: (e) {
          if (e.buttons != 0) _apply(e.localPosition, con.biggest);
        },
        onPointerUp: (_) => _release(),
        onPointerCancel: (_) => _release(),
        child: Container(
          decoration: BoxDecoration(
            color: const Color(0xCC242440),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: Colors.white.withOpacity(0.35), width: 1.4),
          ),
          child: Stack(children: [
            Center(child: Container(width: con.maxWidth * 0.32, height: con.maxHeight * 0.86, color: const Color(0x552F2F52))),
            Center(child: Container(width: con.maxWidth * 0.86, height: con.maxHeight * 0.32, color: const Color(0x552F2F52))),
            _arrow(Icons.keyboard_arrow_up, Alignment.topCenter, GbaBtn.up),
            _arrow(Icons.keyboard_arrow_down, Alignment.bottomCenter, GbaBtn.down),
            _arrow(Icons.keyboard_arrow_left, Alignment.centerLeft, GbaBtn.left),
            _arrow(Icons.keyboard_arrow_right, Alignment.centerRight, GbaBtn.right),
          ]),
        ),
      );
    });
  }
}

/// 摇杆（八方向，支持斜方向）
class _GbaJoystick extends StatefulWidget {
  const _GbaJoystick({required this.ctrl, required this.enabled});
  final GbaController ctrl;
  final bool enabled;

  @override
  State<_GbaJoystick> createState() => _GbaJoystickState();
}

class _GbaJoystickState extends State<_GbaJoystick> {
  int _mask = 0;
  Offset _knob = Offset.zero;
  static const _dirs = [GbaBtn.up, GbaBtn.down, GbaBtn.left, GbaBtn.right];

  void _apply(Offset local, Size size) {
    if (!widget.enabled || size.width <= 0 || size.height <= 0) return;
    final cx = size.width / 2, cy = size.height / 2;
    final radius = math.min(size.width, size.height) / 2;
    var dx = (local.dx - cx) / radius;
    var dy = (local.dy - cy) / radius;
    final len = math.sqrt(dx * dx + dy * dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    int m = 0;
    const t = 0.32;
    if (dx > t) m |= 1 << GbaBtn.right;
    if (dx < -t) m |= 1 << GbaBtn.left;
    if (dy > t) m |= 1 << GbaBtn.down;
    if (dy < -t) m |= 1 << GbaBtn.up;
    if (m != _mask) {
      final diff = m ^ _mask;
      for (final b in _dirs) {
        if (diff & (1 << b) != 0) {
          if (m & (1 << b) != 0) {
            widget.ctrl.pressButton(b);
          } else {
            widget.ctrl.releaseButton(b);
          }
        }
      }
      _mask = m;
    }
    setState(() => _knob = Offset(dx, dy));
  }

  void _release() {
    if (_mask != 0) {
      for (final b in _dirs) {
        if (_mask & (1 << b) != 0) widget.ctrl.releaseButton(b);
      }
      _mask = 0;
    }
    if (mounted) setState(() => _knob = Offset.zero);
  }

  @override
  void dispose() {
    _release();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (_, con) {
      final mn = math.min(con.maxWidth, con.maxHeight);
      final knob = mn * 0.42;
      return Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (e) => _apply(e.localPosition, con.biggest),
        onPointerMove: (e) {
          if (e.buttons != 0) _apply(e.localPosition, con.biggest);
        },
        onPointerUp: (_) => _release(),
        onPointerCancel: (_) => _release(),
        child: Center(
          child: SizedBox(
            width: mn, height: mn,
            child: Stack(alignment: Alignment.center, children: [
              Container(
                width: mn, height: mn,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: const Color(0x99242440),
                  border: Border.all(color: Colors.white.withOpacity(0.4), width: 1.6),
                ),
              ),
              // 四向小箭头提示
              const Align(alignment: Alignment(0, -0.78), child: Icon(Icons.keyboard_arrow_up, size: 14, color: Color(0x99B0B8D0))),
              const Align(alignment: Alignment(0, 0.78), child: Icon(Icons.keyboard_arrow_down, size: 14, color: Color(0x99B0B8D0))),
              const Align(alignment: Alignment(-0.78, 0), child: Icon(Icons.keyboard_arrow_left, size: 14, color: Color(0x99B0B8D0))),
              const Align(alignment: Alignment(0.78, 0), child: Icon(Icons.keyboard_arrow_right, size: 14, color: Color(0x99B0B8D0))),
              Transform.translate(
                offset: Offset(_knob.dx * mn * 0.27, _knob.dy * mn * 0.27),
                child: Container(
                  width: knob, height: knob,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: const Color(0xCC7CFC9B),
                    border: Border.all(color: Colors.white.withOpacity(0.75), width: 1.6),
                    boxShadow: const [BoxShadow(color: Color(0x66000000), blurRadius: 4)],
                  ),
                ),
              ),
            ]),
          ),
        ),
      );
    });
  }
}

/// GBA 宏执行适配
class _GbaMacroSink implements MacroSink {
  _GbaMacroSink(this.ctrl);
  final GbaController ctrl;
  static const _map = <String, int>{
    'a': GbaBtn.a, 'b': GbaBtn.b, 'x': GbaBtn.x, 'y': GbaBtn.y,
    'l': GbaBtn.l, 'r': GbaBtn.r, 'start': GbaBtn.start, 'select': GbaBtn.select,
    'up': GbaBtn.up, 'down': GbaBtn.down, 'left': GbaBtn.left, 'right': GbaBtn.right,
  };
  @override
  bool supports(String button) => _map.containsKey(button);
  @override
  void down(String button) => ctrl.pressButton(_map[button]!);
  @override
  void up(String button) => ctrl.releaseButton(_map[button]!);
  @override
  void turboOn(String button, int hz) => ctrl.startTurbo(_map[button]!, hz: hz);
  @override
  void turboOff(String button) => ctrl.stopTurbo(_map[button]!);
}
