import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../bg_setting.dart';
import '../nes_game/game_rom_cloud.dart';
import '../ui_alpha.dart';
import 'gba_controller.dart';

/// 🎮 GBA 游戏页面（mGBA 原生核心，横屏体验）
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
  Timer? _sramTimer;
  final Map<PhysicalKeyboardKey, int> _heldKeys = {}; // 硬件键盘映射（WASD 方向 + J/K 等）

  final ValueNotifier<ui.Image?> _frameNotifier = ValueNotifier<ui.Image?>(null);
  // 每帧只刷新游戏画面这一小块，不再整页 setState
  late final VoidCallback _frameCb = () {
    _frameNotifier.value = _ctrl.frame;
  };

  @override
  void initState() {
    super.initState();
    HardwareKeyboard.instance.addHandler(_onKeyEvent);
    _init();
  }

  /// 硬件键盘 → GBA 按键（模拟器/PC 键盘可玩）
  /// WASD 方向，J=A，K=B，Enter/Space=START，右Shift/Backspace=SELECT，Q/U=L，E/I=R
  int? _keyToGba(LogicalKeyboardKey k) {
    if (k == LogicalKeyboardKey.keyW) return GbaBtn.up;
    if (k == LogicalKeyboardKey.keyS) return GbaBtn.down;
    if (k == LogicalKeyboardKey.keyA) return GbaBtn.left;
    if (k == LogicalKeyboardKey.keyD) return GbaBtn.right;
    if (k == LogicalKeyboardKey.keyJ) return GbaBtn.a;
    if (k == LogicalKeyboardKey.keyK) return GbaBtn.b;
    if (k == LogicalKeyboardKey.enter || k == LogicalKeyboardKey.space) return GbaBtn.start;
    if (k == LogicalKeyboardKey.shiftRight || k == LogicalKeyboardKey.backspace) return GbaBtn.select;
    if (k == LogicalKeyboardKey.keyQ || k == LogicalKeyboardKey.keyU) return GbaBtn.l;
    if (k == LogicalKeyboardKey.keyE || k == LogicalKeyboardKey.keyI) return GbaBtn.r;
    return null;
  }

  bool _onKeyEvent(KeyEvent e) {
    if (!_coreReady || _ctrl.romName.isEmpty) return false;
    if (e is KeyDownEvent) {
      final bit = _keyToGba(e.logicalKey);
      if (bit == null) return false;
      if (_heldKeys[e.physicalKey] == null) {
        _heldKeys[e.physicalKey] = bit;
        _ctrl.pressButton(bit);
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

  Future<void> _init() async {
    // 强制横屏（GBA 原生横屏）
    await SystemChrome.setPreferredOrientations([DeviceOrientation.landscapeLeft, DeviceOrientation.landscapeRight]);
    _bgSoundBefore = BgSetting.soundOn;
    if (_bgSoundBefore) {
      await BgSetting.setSound(false);
      UiAlpha.notifier.notifyListeners();
    }
    final docs = await getApplicationDocumentsDirectory();
    _saveDir = '${docs.path}/games/gba/saves';
    try { await Directory(_saveDir).create(recursive: true); } catch (_) {}
    _coreReady = _ctrl.init('${docs.path}/games/gba');
    _coreChecked = true;
    bool sound = true;
    try { sound = (await SharedPreferences.getInstance()).getBool(_soundKey) ?? true; } catch (_) {}
    await _ctrl.initAudio(enable: sound);
    _ctrl.addFrameListener(_frameCb);
    if (!mounted) return;
    if (!_coreReady) {
      setState(() => _status = 'GBA 核心不可用（仅支持 Android arm64，iOS 下期接入）');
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
    if (mounted) setState(() => _status = name);
  }

  void _saveSram() {
    if (!_coreReady || _romKey.isEmpty) return;
    try { _ctrl.saveSramIf('$_saveDir/${md5.convert(utf8.encode(_romKey))}.sav'); } catch (_) {}
  }

  Future<void> _pickLocalRom() async {
    try {
      final res = await FilePicker.platform.pickFiles(type: FileType.any, withData: false);
      final path = res?.files.first.path;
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

  Future<void> _saveMenu() async {
    if (_ctrl.romName.isEmpty) { _toast('请先选择游戏'); return; }
    final f = File('$_saveDir/$_stateFileKey.state');
    final has = f.existsSync();
    final kb = has ? (f.lengthSync() / 1024).toStringAsFixed(1) : '0';
    final act = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('💾 游戏进度', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A)))),
        ListTile(leading: const Icon(Icons.save, color: Color(0xFF7CFC9B)),
          title: const Text('💾 保存当前进度', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'save')),
        ListTile(leading: const Icon(Icons.restore, color: Color(0xFF4ECDC4)),
          title: Text('📂 读取进度${has ? '（$kb KB）' : '（暂无存档）'}', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'load')),
        if (has)
          ListTile(leading: const Icon(Icons.delete, color: Color(0xFFFF8A80)),
            title: const Text('🗑 删除这份存档', style: TextStyle(fontSize: 13)),
            onTap: () => Navigator.pop(ctx, 'delete')),
      ])),
    );
    if (act == null || !mounted) return;
    if (act == 'save') {
      final data = _ctrl.saveState();
      if (data == null) { _toast('❌ 保存失败'); return; }
      f.writeAsBytesSync(data);
      _saveSram();
      _toast('✅ 进度已保存（${(data.length / 1024).toStringAsFixed(1)} KB）');
    } else if (act == 'load') {
      if (!f.existsSync()) { _toast('暂无存档，先点保存进度'); return; }
      final ok = _ctrl.loadState(f.readAsBytesSync());
      _toast(ok ? '✅ 已恢复保存的进度' : '❌ 存档读取失败');
    } else if (act == 'delete') {
      try { f.deleteSync(); } catch (_) {}
      _toast('🗑 存档已删除');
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
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(padding: const EdgeInsets.fromLTRB(12, 10, 8, 4),
          child: Row(children: [
            const Text('🎮 GBA 游戏库', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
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
          child: Text('☁ 云端 GBA（${_cloudStatus.isEmpty ? "加载中…" : _cloudStatus}）',
            style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        for (final r in _cloudRoms)
          ListTile(dense: true,
            leading: const Icon(Icons.cloud_download, size: 18, color: Color(0xFF4ECDC4)),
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

  Future<void> _toggleSound() async {
    _ctrl.soundOn = !_ctrl.soundOn;
    try { await (await SharedPreferences.getInstance()).setBool(_soundKey, _ctrl.soundOn); } catch (_) {}
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    HardwareKeyboard.instance.removeHandler(_onKeyEvent);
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
      backgroundColor: const Color(0xFF0B0F1A),
      appBar: AppBar(
        backgroundColor: const Color(0xDD141A2E),
        elevation: 0,
        title: Text('🕹 GBA · ${_ctrl.romName.isEmpty ? _status : _ctrl.romName}',
          style: const TextStyle(fontSize: 13, color: Color(0xFF7CFC9B)), maxLines: 1, overflow: TextOverflow.ellipsis),
        actions: [
          IconButton(tooltip: '保存/读取进度', icon: const Icon(Icons.save, size: 20, color: Color(0xFFFFD24A)), onPressed: _coreReady ? _saveMenu : null),
          IconButton(tooltip: '游戏库', icon: const Icon(Icons.sports_esports, size: 20, color: Color(0xFF4ECDC4)), onPressed: _coreReady ? _romMenu : null),
          IconButton(tooltip: '声音开关', icon: Icon(_ctrl.soundOn ? Icons.volume_up : Icons.volume_off, size: 20), onPressed: _toggleSound),
          IconButton(tooltip: '重开游戏', icon: const Icon(Icons.restart_alt, size: 20), onPressed: () => _ctrl.reset()),
        ],
      ),
      body: SafeArea(
        child: Column(children: [
          Expanded(child: Center(child: ValueListenableBuilder<ui.Image?>(
            valueListenable: _frameNotifier,
            builder: (_, img, __) => _screen(img),
          ))),
          if (_coreReady) _controls(),
        ]),
      ),
    );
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
            : (_ctrl.romName.isEmpty ? '点右上角 🎮 游戏库选择/下载 GBA 游戏\n（本地 .gba 或云端）\n键盘：WASD 方向 · J=A · K=B · Enter=START' : _status),
          textAlign: TextAlign.center,
          style: TextStyle(color: loadFailed ? const Color(0xFFFF8A80) : const Color(0xFF9AA4B8), fontSize: 12, height: 1.6)),
      ]);
    }
    return Padding(
      padding: const EdgeInsets.all(6),
      child: AspectRatio(aspectRatio: 3 / 2, child: RawImage(image: frame, fit: BoxFit.contain)),
    );
  }

  Widget _controls() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      color: const Color(0xCC0E1424),
      child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
        _Dpad(ctrl: _ctrl),
        const SizedBox(width: 18),
        Column(mainAxisSize: MainAxisSize.min, children: [
          Row(mainAxisSize: MainAxisSize.min, children: [
            _btn('L', GbaBtn.l, 58),
            const SizedBox(width: 10),
            _btn('R', GbaBtn.r, 58),
          ]),
          const SizedBox(height: 10),
          Row(mainAxisSize: MainAxisSize.min, children: [
            _btn('SELECT', GbaBtn.select, 64, small: true),
            const SizedBox(width: 8),
            _btn('START', GbaBtn.start, 64, small: true),
          ]),
        ]),
        const Spacer(),
        _btn('B', GbaBtn.b, 58, color: const Color(0xFFFF8A80)),
        const SizedBox(width: 14),
        _btn('A', GbaBtn.a, 58, color: const Color(0xFF7CFC9B)),
      ]),
    );
  }

  Widget _btn(String label, int bit, double size, {Color color = const Color(0xFF445577), bool small = false}) {
    return Listener(
      onPointerDown: (_) => _ctrl.pressButton(bit),
      onPointerUp: (_) => _ctrl.releaseButton(bit),
      onPointerCancel: (_) => _ctrl.releaseButton(bit),
      child: Container(
        width: small ? size * 1.15 : size,
        height: small ? 34 : size,
        decoration: BoxDecoration(color: color, shape: small ? BoxShape.rectangle : BoxShape.circle, borderRadius: small ? BorderRadius.circular(10) : null,
          border: Border.all(color: Colors.white.withOpacity(0.35), width: 1.2)),
        alignment: Alignment.center,
        child: Text(label, style: TextStyle(fontSize: small ? 10 : 16, fontWeight: FontWeight.bold, color: const Color(0xFF0A0A18))),
      ),
    );
  }
}

class _Dpad extends StatefulWidget {
  const _Dpad({required this.ctrl});
  final GbaController ctrl;
  @override
  State<_Dpad> createState() => _DpadState();
}

class _DpadState extends State<_Dpad> {
  int? _cur;
  static const double _size = 132;

  void _dir(Offset p) {
    const half = _size / 2;
    final dx = p.dx - half, dy = p.dy - half;
    int bit;
    if (dx.abs() > dy.abs()) {
      bit = dx > 0 ? GbaBtn.right : GbaBtn.left;
    } else {
      bit = dy > 0 ? GbaBtn.down : GbaBtn.up;
    }
    if (bit == _cur) return;
    if (_cur != null) widget.ctrl.releaseButton(_cur!);
    _cur = bit;
    widget.ctrl.pressButton(bit);
  }

  void _release() {
    if (_cur != null) widget.ctrl.releaseButton(_cur!);
    _cur = null;
  }

  @override
  void dispose() { _release(); super.dispose(); }

  @override
  Widget build(BuildContext context) => Listener(
    onPointerDown: (e) => _dir(e.localPosition),
    onPointerMove: (e) { if (e.buttons != 0) _dir(e.localPosition); },
    onPointerUp: (_) => _release(),
    onPointerCancel: (_) => _release(),
    child: SizedBox(width: _size, height: _size, child: Stack(children: [
      Center(child: Container(width: _size / 3, height: _size, color: const Color(0xCC2A2A44))),
      Center(child: Container(width: _size, height: _size / 3, color: const Color(0xCC2A2A44))),
      const Positioned(top: 4, left: 0, right: 0, child: Center(child: Text('▲', style: TextStyle(color: Color(0xFFB0B8D0), fontSize: 12)))),
      const Positioned(bottom: 4, left: 0, right: 0, child: Center(child: Text('▼', style: TextStyle(color: Color(0xFFB0B8D0), fontSize: 12)))),
      const Positioned(left: 4, top: 0, bottom: 0, child: Center(child: Text('◀', style: TextStyle(color: Color(0xFFB0B8D0), fontSize: 12)))),
      const Positioned(right: 4, top: 0, bottom: 0, child: Center(child: Text('▶', style: TextStyle(color: Color(0xFFB0B8D0), fontSize: 12)))),
    ])),
  );
}
