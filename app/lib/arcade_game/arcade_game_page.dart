import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../bg_setting.dart';
import '../game_control_add_sheet.dart';
import '../game_keymap.dart';
import '../game_macro.dart';
import '../game_macro_sheet.dart';
import '../emu_hub_page.dart';
import '../local_rom_picker.dart';
import '../mini_game/mini_game_page.dart';
import '../nes_game/nes_game_page.dart';
import '../gba_game/gba_game_page.dart';
import '../telemetry.dart';
import '../ui_alpha.dart';
import 'arcade_controller.dart';
import 'arcade_core.dart';
import 'arcade_layout.dart';

/// 🕹 街机游戏页（FBNeo PGM 核心，本地导入 pgm.zip BIOS + 游戏 zip）
/// 布局、按键、存档卡槽、顶部按钮与 NES / GBA 保持统一；App 不内置、不分发任何 ROM/BIOS。
class ArcadeGamePage extends StatefulWidget {
  const ArcadeGamePage({super.key});

  @override
  State<ArcadeGamePage> createState() => _ArcadeGamePageState();
}

class _ArcadeGamePageState extends State<ArcadeGamePage> {
  final _ctrl = ArcadeController();
  static const _soundKey = 'tfjl_arcade_sound_on_v1';
  static const _lastKey = 'tfjl_arcade_last_game_v1';
  static const _biosName = 'pgm.zip';

  bool _coreReady = false;
  bool _coreChecked = false;
  String _status = '加载中…';
  String _romKey = '';
  String _saveDir = '';
  String _sysDir = '';
  String _romDir = '';
  List<File> _games = [];
  bool _biosReady = false;
  bool _bgSoundBefore = true;
  double _alpha = 1.0;
  final Map<PhysicalKeyboardKey, int> _heldKeys = {};

  // 触屏控件自由布局（与 NES/GBA 一致）
  List<ArcadeCtlItem> _items = ArcadeLayout.defaults();
  bool _editing = false;
  bool _landscape = false;
  static const _orientKey = 'tfjl_arcade_orient_v1';
  Offset? _dragStart;
  double? _dragX, _dragY, _dragW, _dragH;
  bool _dragResize = false;
  ArcadeCtlItem? _dragItem;

  final ValueNotifier<ui.Image?> _frameNotifier = ValueNotifier<ui.Image?>(null);
  late final VoidCallback _frameCb = () {
    _frameNotifier.value = _ctrl.frame;
  };

  @override
  void initState() {
    super.initState();
    HardwareKeyboard.instance.addHandler(_onKeyEvent);
    GameKeymap.instance.ensureLoaded();
    MacroStore.instance.ensureLoaded('arcade');
    MacroStore.instance.addListener(_onMacroChanged);
    Telemetry.I.enterPage('arcade_game');
    _init();
  }

  int _actionToArcade(GameAction a) {
    switch (a) {
      case GameAction.up:
        return ArcadeBtn.up;
      case GameAction.down:
        return ArcadeBtn.down;
      case GameAction.left:
        return ArcadeBtn.left;
      case GameAction.right:
        return ArcadeBtn.right;
      case GameAction.a:
        return ArcadeBtn.a;
      case GameAction.b:
        return ArcadeBtn.b;
      case GameAction.start:
        return ArcadeBtn.start;
      case GameAction.select:
        return ArcadeBtn.select;
      case GameAction.l:
        return ArcadeBtn.l;
      case GameAction.r:
        return ArcadeBtn.r;
    }
  }

  bool _onKeyEvent(KeyEvent e) {
    if (GameKeymap.instance.capturing) {
      GameKeymap.instance.handleCaptureEvent(e);
      return true;
    }
    if (_editing) return false;
    if (!_coreReady || _ctrl.gameName.isEmpty) return false;
    if (e is KeyDownEvent) {
      final act = GameKeymap.instance.actionFor(e.logicalKey, includeLR: true, arrowsAsDirections: true);
      if (act == null) return false;
      final bit = _actionToArcade(act);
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
    _saveDir = '${docs.path}/games/arcade/saves';
    _sysDir = '${docs.path}/games/arcade/system';
    _romDir = '${docs.path}/games/arcade/roms';
    for (final d in [_saveDir, _sysDir, _romDir]) {
      try { await Directory(d).create(recursive: true); } catch (_) {}
    }
    try { _items = await ArcadeLayout.load(); } catch (_) {}
    _coreReady = _ctrl.init(_sysDir);
    _coreChecked = true;
    bool sound = true;
    try { sound = (await SharedPreferences.getInstance()).getBool(_soundKey) ?? true; } catch (_) {}
    await _ctrl.initAudio(enable: sound);
    _ctrl.addFrameListener(_frameCb);
    if (!mounted) return;
    await _refreshGames();
    if (!_coreReady) {
      setState(() => _status = '街机核心暂不可用（当前仅支持 Android arm64 / x86_64）');
      return;
    }
    String? last;
    try { last = (await SharedPreferences.getInstance()).getString(_lastKey); } catch (_) {}
    if (last != null) {
      for (final g in _games) {
        if (g.uri.pathSegments.last == last && mounted) {
          await _startGame(g);
          break;
        }
      }
    }
  }

  Future<void> _refreshGames() async {
    try {
      final dir = Directory(_romDir);
      final list = dir.existsSync()
          ? dir.listSync().whereType<File>()
              .where((f) => f.path.toLowerCase().endsWith('.zip'))
              .toList()
            : <File>[];
      list.sort((a, b) => a.path.compareTo(b.path));
      _biosReady = File('$_sysDir/$_biosName').existsSync();
      if (mounted) setState(() => _games = list);
    } catch (_) {}
  }

  Future<void> _rememberLast(String name) async {
    try { await (await SharedPreferences.getInstance()).setString(_lastKey, name); } catch (_) {}
  }

  Future<void> _startGame(File f) async {
    final name = f.uri.pathSegments.isNotEmpty ? f.uri.pathSegments.last : f.path.split(RegExp(r'[\\/]')).last;
    if (!_biosReady) {
      _toast('⚠ 尚未导入核心文件 pgm.zip，请先点 🎮 游戏库导入');
      return;
    }
    final ok = _ctrl.loadGameFile(f.path, name);
    if (!ok) {
      if (mounted) setState(() => _status = '加载失败：$name（请确认 pgm.zip 与游戏 zip 匹配）');
      _toast('❌ 加载失败：$name');
      return;
    }
    _romKey = name;
    _ctrl.start();
    Telemetry.I.action('emu_play', {'system': 'arcade', 'game': name});
    await _rememberLast(name);
    if (mounted) setState(() => _status = name);
  }

  // ==================== 本地导入核心文件 / 游戏 ROM ====================
  Future<void> _importBios() async {
    try {
      final res = await FilePicker.platform.pickFiles(type: FileType.any, withData: false);
      if (res == null || res.files.isEmpty) return;
      final src = File(res.files.first.path!);
      if (!src.existsSync()) return;
      final dst = File('$_sysDir/$_biosName');
      await src.copy(dst.path);
      _biosReady = true;
      await _refreshGames();
      _toast('✅ 核心文件已导入：$nameOf(src.path)');
      if (_ctrl.gameName.isNotEmpty) {
        // 重新加载当前游戏以应用新 BIOS
        for (final g in _games) {
          if (g.uri.pathSegments.last == _romKey) {
            await _startGame(g);
            break;
          }
        }
      }
    } catch (e) {
      _toast('❌ 导入核心文件失败：$e');
    }
  }

  Future<void> _importGames({bool multiple = true}) async {
    try {
      final res = await FilePicker.platform.pickFiles(
        type: FileType.any,
        allowMultiple: multiple,
        withData: false,
      );
      if (res == null || res.files.isEmpty) return;
      var ok = 0, skip = 0;
      String? first;
      for (final pf in res.files) {
        final p = pf.path;
        if (p == null) continue;
        final name = p.split(RegExp(r'[\\/]')).last;
        if (!name.toLowerCase().endsWith('.zip')) { skip++; continue; }
        if (name.toLowerCase() == _biosName) {
          // 用户把 pgm.zip 一起选中时，自动当作核心文件导入
          await File(p).copy('$_sysDir/$_biosName');
          _biosReady = true;
          continue;
        }
        final dst = File('$_romDir/$name');
        await File(p).copy(dst.path);
        ok++;
        first ??= name;
      }
      await _refreshGames();
      if (ok > 0) {
        _toast('✅ 已导入 $ok 款游戏${skip > 0 ? "，跳过 $skip 个非 zip" : ""}');
        if (!_biosReady) {
          _toast('⚠ 还需要导入核心文件 pgm.zip 才能开始游戏');
        } else if (_ctrl.gameName.isEmpty && first != null && mounted) {
          for (final g in _games) {
            if (g.uri.pathSegments.last == first) { await _startGame(g); break; }
          }
        }
      } else if (!_biosReady) {
        _toast('请导入 pgm.zip 核心文件与游戏 zip');
      } else {
        _toast('没有导入新的游戏 zip');
      }
    } catch (e) {
      _toast('❌ 导入失败：$e');
    }
  }

  String nameOf(String path) => path.split(RegExp(r'[\\/]')).last;

  Future<void> _pickLocalRom() async {
    try {
      final path = await pickLocalRomPath(context, 'arcade');
      if (path == null) return;
      final name = nameOf(path);
      if (!name.toLowerCase().endsWith('.zip')) {
        _toast('❌ 请选择 .zip 游戏文件');
        return;
      }
      if (name.toLowerCase() == _biosName) {
        await File(path).copy('$_sysDir/$_biosName');
        _biosReady = true;
        await _refreshGames();
        _toast('✅ 核心文件已导入');
        return;
      }
      await File(path).copy('$_romDir/$name');
      await _refreshGames();
      for (final g in _games) {
        if (g.uri.pathSegments.last == name) { await _startGame(g); break; }
      }
    } catch (e) {
      _toast('❌ 读取失败：$e');
    }
  }

  // ==================== 存档（3 个卡槽 + 日期） ====================
  String get _stateFileKey => md5.convert(utf8.encode(_romKey)).toString();

  File _stateFile(int slot) => File('$_saveDir/${_stateFileKey}_slot$slot.state');

  String _slotInfo(File f) {
    if (!f.existsSync()) return '暂无存档';
    final st = f.statSync();
    final t = st.modified;
    final d = '${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')} '
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return '$d · ${(st.size / 1024).toStringAsFixed(1)} KB';
  }

  Future<void> _saveMenu() async {
    if (_ctrl.gameName.isEmpty) { _toast('请先导入并开始游戏'); return; }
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

  // ==================== 游戏库（本地核心/BIOS 导入） ====================
  Future<void> _builtinSheet() async {
    final pick = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      builder: (ctx) => SafeArea(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: Text('🎲 内置街机游戏（原创 · 点开即玩）',
            style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFFFFB74D)))),
        ListTile(dense: true,
          leading: const Icon(Icons.casino, color: Color(0xFFFF8A80)),
          title: const Text('🧱 打砖块', style: TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
          subtitle: const Text('自动发球 · ← → 移动挡板 · 3 存档卡槽',
            style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
          onTap: () => Navigator.pop(ctx, 'breakout')),
        ListTile(dense: true,
          leading: const Icon(Icons.grid_on, color: Color(0xFF64B5F6)),
          title: const Text('🟦 俄罗斯方块', style: TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
          subtitle: const Text('← → 移动 · A 旋转 · C 速降 · 3 存档卡槽',
            style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
          onTap: () => Navigator.pop(ctx, 'tetris')),
        const SizedBox(height: 8),
      ])),
    );
    if (pick != null && mounted) _openBuiltin(pick);
  }

  Future<void> _openBuiltin(String kind) async {
    // MaterialPageRoute：iOS 自带交互式左滑返回，且 opaque 不透出 FBNeo 报错帧
    // 返回 'nes'/'gba'/'arcade' 表示用户点了内置游戏顶栏标题要切换模拟器
    final target = await Navigator.push<String>(context, MaterialPageRoute(
      builder: (_) => MiniGamePage(initialKind: kind),
    ));
    if (target == null || !mounted) return;
    final Widget? page = switch (target) {
      'nes' => const NesGamePage(),
      'gba' => const GbaGamePage(),
      _ => null,
    };
    if (page == null) return;
    await Navigator.pushReplacement(context, PageRouteBuilder(
      opaque: false,
      pageBuilder: (_, __, ___) => page,
      transitionsBuilder: (_, a, __, child) =>
          FadeTransition(opacity: a, child: child),
    ));
  }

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
            const Text('🕹 街机游戏库', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
            const Spacer(),
            TextButton.icon(onPressed: () { Navigator.pop(ctx); _refreshGames(); },
              icon: const Icon(Icons.refresh, size: 15, color: Color(0xFF4ECDC4)),
              label: const Text('刷新', style: TextStyle(fontSize: 11, color: Color(0xFF4ECDC4)))),
          ])),
        const Padding(padding: EdgeInsets.fromLTRB(12, 6, 12, 2),
          child: Text('内置街机游戏（原创 · 点开即玩）',
            style: TextStyle(fontSize: 11, color: Color(0xFFFF8A80)))),
        for (final mini in const <Map<String, String>>[
          {'label': '🧱 打砖块', 'desc': '6 种关卡图形 · 金砖分裂多球 · 3 存档卡槽', 'kind': 'breakout'},
          {'label': '🟦 俄罗斯方块', 'desc': '落点投影 · 左右按一下只走一格 · 按 A 重开', 'kind': 'tetris'},
          {'label': '🐍 贪吃蛇', 'desc': '十字键转向 · 吃食物变长 · 3 存档卡槽', 'kind': 'snake'},
          {'label': '🔢 2048', 'desc': '十字键滑动合并 · 合成 2048', 'kind': '2048'},
        ])
          ListTile(dense: true,
            leading: const Icon(Icons.casino, size: 18, color: Color(0xFFFF8A80)),
            title: Text(mini['label']!, style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            subtitle: Text(mini['desc']!, style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
            onTap: () => Navigator.pop(ctx, 'mini:${mini['kind']}')),
        const Padding(padding: EdgeInsets.fromLTRB(12, 8, 12, 2),
          child: Text('本地导入 PGM 游戏（需 pgm.zip 核心）',
            style: TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        Container(
          margin: const EdgeInsets.fromLTRB(12, 4, 12, 6),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: const Color(0xAA242440), borderRadius: BorderRadius.circular(8)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('核心文件（BIOS）：${_biosReady ? "✅ 已导入 pgm.zip" : "❌ 未导入，请先导入 pgm.zip"}',
              style: const TextStyle(fontSize: 11.5, color: Color(0xFFFFD24A))),
            const SizedBox(height: 4),
            const Text('本模拟器不内置、不提供任何游戏 ROM 与 BIOS；请从您自己的本地文件导入 pgm.zip 与游戏 zip（如 orlegend.zip）。',
              style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8), height: 1.4)),
          ]),
        ),
        ListTile(dense: true,
          leading: const Icon(Icons.key, size: 18, color: Color(0xFFFFD24A)),
          title: const Text('🔑 导入核心文件 pgm.zip（BIOS）', style: TextStyle(fontSize: 13, color: Color(0xFFFFD24A))),
          onTap: () { Navigator.pop(ctx); _importBios(); }),
        ListTile(dense: true,
          leading: const Icon(Icons.library_add, size: 18, color: Color(0xFF4ECDC4)),
          title: const Text('📥 导入游戏 ROM（可多选 .zip，如 orlegend.zip）', style: TextStyle(fontSize: 13, color: Color(0xFF4ECDC4))),
          onTap: () { Navigator.pop(ctx); _importGames(); }),
        Padding(padding: const EdgeInsets.fromLTRB(12, 8, 12, 2),
          child: Text('已导入游戏（${_games.length} 款 · 仅保存在本机）',
            style: const TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
        for (final g in _games) ...[
          ListTile(dense: true,
            leading: const Icon(Icons.sports_esports, size: 18, color: Color(0xFF7CFC9B)),
            title: Text(nameOf(g.path), style: const TextStyle(fontSize: 13, color: Color(0xFFE8EAF2))),
            trailing: Row(mainAxisSize: MainAxisSize.min, children: [
              if (_romKey == nameOf(g.path)) const Icon(Icons.check, color: Color(0xFF7CFC9B), size: 16),
              IconButton(icon: const Icon(Icons.delete_outline, size: 17, color: Color(0xFFFF8A80)),
                onPressed: () async {
                  try { await g.delete(); } catch (_) {}
                  await _refreshGames();
                  if (mounted) Navigator.pop(ctx);
                }),
            ]),
            onTap: () => Navigator.pop(ctx, 'game:${nameOf(g.path)}')),
        ],
        if (_games.isEmpty)
          const ListTile(dense: true, title: Text('还没有导入游戏，点上方「导入游戏 ROM」',
            style: TextStyle(fontSize: 11, color: Color(0xFF9AA4B8)))),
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
    if (pick == 'mini' || pick.startsWith('mini:')) {
      final kind = pick.startsWith('mini:') ? pick.substring(5) : 'breakout';
      await _openBuiltin(kind);
      return;
    }
    if (pick.startsWith('game:')) {
      final name = pick.substring(5);
      for (final g in _games) {
        if (nameOf(g.path) == name) { await _startGame(g); break; }
      }
    }
  }

  // ==================== 设置 / 自定义控件 ====================
  ArcadeCtlItem _defaultItemFor(ArcadeCtlType t) {
    switch (t) {
      case ArcadeCtlType.screen:
        return ArcadeCtlItem(type: t, x: 20, y: 8, w: 320, h: 214);
      case ArcadeCtlType.joystick:
      case ArcadeCtlType.dpad:
        return ArcadeCtlItem(type: t, x: 14, y: 430, w: 136, h: 136);
      case ArcadeCtlType.a:
        return ArcadeCtlItem(type: t, x: 254, y: 434, w: 72, h: 72);
      case ArcadeCtlType.b:
        return ArcadeCtlItem(type: t, x: 176, y: 466, w: 72, h: 72);
      case ArcadeCtlType.x:
        return ArcadeCtlItem(type: t, x: 176, y: 538, w: 64, h: 64);
      case ArcadeCtlType.y:
        return ArcadeCtlItem(type: t, x: 254, y: 506, w: 64, h: 64);
      case ArcadeCtlType.l:
        return ArcadeCtlItem(type: t, x: 14, y: 330, w: 76, h: 42);
      case ArcadeCtlType.r:
        return ArcadeCtlItem(type: t, x: 270, y: 330, w: 76, h: 42);
      case ArcadeCtlType.select:
        return ArcadeCtlItem(type: t, x: 112, y: 352, w: 64, h: 36);
      case ArcadeCtlType.start:
        return ArcadeCtlItem(type: t, x: 184, y: 352, w: 64, h: 36);
      case ArcadeCtlType.c_ab:
        return ArcadeCtlItem(type: t, x: 254, y: 516, w: 72, h: 48);
      case ArcadeCtlType.macro:
        return ArcadeCtlItem(type: t, x: 140, y: 516, w: 84, h: 48);
      case ArcadeCtlType.turboX:
        return ArcadeCtlItem(type: t, x: 176, y: 566, w: 54, h: 48);
      case ArcadeCtlType.turboY:
        return ArcadeCtlItem(type: t, x: 254, y: 568, w: 54, h: 48);
    }
  }

  Future<void> _moreMenu() async {
    final hasJoystick = _items.any((i) => i.type == ArcadeCtlType.joystick);
    final act = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (ctx) => SafeArea(child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
        const Padding(padding: EdgeInsets.all(12),
          child: Text('⚙ 街机设置', style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
        ListTile(leading: Icon(_editing ? Icons.lock : Icons.lock_open, color: const Color(0xFF7CFC9B)),
          title: Text(_editing ? '🔒 锁定布局（开始游戏）' : '✏️ 编辑布局（拖动/缩放/删除控件）', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'edit')),
        ListTile(leading: const Icon(Icons.screen_rotation, color: Color(0xFF4ECDC4)),
          title: Text(_landscape ? '📱 切换竖屏' : '🔄 切换横屏', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'orient')),
        ListTile(leading: const Icon(Icons.gamepad, color: Color(0xFFFFD24A)),
          title: Text('🕹 移动控制：切换为${hasJoystick ? "方向键" : "摇杆"}', style: const TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'switchMove')),
        ListTile(leading: const Icon(Icons.add_circle_outline, color: Color(0xFF4ECDC4)),
          title: const Text('➕ 添加控件（摇杆/方向键/A·B·X·Y…）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'add')),
        ListTile(leading: const Icon(Icons.restore, color: Color(0xFFFFD24A)),
          title: const Text('♻️ 恢复默认布局', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'restore')),
        ListTile(leading: const Icon(Icons.keyboard, color: Color(0xFF4ECDC4)),
          title: const Text('⌨️ 键盘按键设置（NES / GBA / 街机通用）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'keymap')),
        ListTile(leading: const Icon(Icons.bolt, color: Color(0xFFFFD24A)),
          title: const Text('⚡ 一键连招宏（添加多个自定义宏键）', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'macro')),
        ListTile(leading: const Icon(Icons.videogame_asset, color: Color(0xFF7CFC9B)),
          title: const Text('🎮 返回 NES / GBA 游戏', style: TextStyle(fontSize: 13)),
          onTap: () => Navigator.pop(ctx, 'back')),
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
        setState(() => _editing = true);
        await _addCtlMenu();
        break;
      case 'restore':
        setState(() { _items = ArcadeLayout.defaults(); _editing = false; });
        _persistLayout();
        break;
      case 'keymap':
        await showGameKeymapSheet(context, showLR: true);
        break;
      case 'macro':
        await showGameMacroSheet(context, system: 'arcade', onAddToCanvas: _addMacroCtl);
        break;
      case 'back':
        if (mounted) Navigator.pop(context);
        break;
      case 'pause':
        setState(() => _ctrl.togglePause());
        break;
      case 'reset':
        setState(() => _ctrl.reset());
        break;
      case 'alpha':
        _alphaMenu();
        break;
    }
  }

  void _switchMoveType() {
    setState(() {
      final hasJoystick = _items.any((i) => i.type == ArcadeCtlType.joystick);
      final idx = _items.indexWhere((i) => i.type == ArcadeCtlType.joystick || i.type == ArcadeCtlType.dpad);
      if (idx >= 0) {
        final old = _items[idx];
        _items[idx] = ArcadeCtlItem(
          type: hasJoystick ? ArcadeCtlType.dpad : ArcadeCtlType.joystick,
          x: old.x, y: old.y, w: old.w, h: old.h,
        );
      } else {
        _items.add(_defaultItemFor(hasJoystick ? ArcadeCtlType.dpad : ArcadeCtlType.joystick));
      }
    });
    _persistLayout();
  }

  Future<void> _addCtlMenu() async {
    final key = await GameControlAdd.show(context);
    if (key == null || !mounted) return;
    if (key == GameControlAdd.macro) {
      await showGameMacroSheet(context, system: 'arcade', onAddToCanvas: _addMacroCtl);
      return;
    }
    final pick = switch (key) {
      GameControlAdd.joystick => ArcadeCtlType.joystick,
      GameControlAdd.dpad => ArcadeCtlType.dpad,
      GameControlAdd.a => ArcadeCtlType.a,
      GameControlAdd.b => ArcadeCtlType.b,
      GameControlAdd.x => ArcadeCtlType.x,
      GameControlAdd.y => ArcadeCtlType.y,
      GameControlAdd.cAb => ArcadeCtlType.c_ab,
      GameControlAdd.turboX => ArcadeCtlType.turboX,
      GameControlAdd.turboY => ArcadeCtlType.turboY,
      GameControlAdd.l => ArcadeCtlType.l,
      GameControlAdd.r => ArcadeCtlType.r,
      GameControlAdd.start => ArcadeCtlType.start,
      GameControlAdd.select => ArcadeCtlType.select,
      _ => ArcadeCtlType.screen,
    };
    final it = _defaultItemFor(pick);
    final cnt = _items.where((e) => e.type == pick).length;
    final item = ArcadeCtlItem(
      type: pick,
      x: (it.x + 26.0 * cnt).clamp(0.0, ArcadeLayout.baseW - it.w),
      y: (it.y + 18.0 * cnt).clamp(0.0, ArcadeLayout.baseH - it.h),
      w: it.w, h: it.h,
    );
    setState(() {
      _items.add(item);
      _editing = true;
    });
    _persistLayout();
  }

  void _persistLayout() {
    unawaited(ArcadeLayout.save(_items));
  }

  void _onMacroChanged() {
    if (mounted) setState(() {});
  }

  void _addMacroCtl(MacroDef def) {
    final it = _defaultItemFor(ArcadeCtlType.macro);
    final n = _items.where((i) => i.type == ArcadeCtlType.macro).length;
    setState(() {
      _items.add(ArcadeCtlItem(
        type: ArcadeCtlType.macro,
        x: (it.x + 16 + (n % 3) * 92).clamp(0.0, ArcadeLayout.baseW - it.w),
        y: (it.y - 8 - (n ~/ 3) * 56).clamp(0.0, ArcadeLayout.baseH - it.h),
        w: it.w, h: it.h,
        macroId: def.id,
      ));
    });
    _persistLayout();
  }

  void _startDrag(PointerDownEvent e, ArcadeCtlItem item, double scale, bool resize) {
    _dragStart = e.position;
    _dragItem = item;
    _dragResize = resize;
    _dragX = item.x; _dragY = item.y; _dragW = item.w; _dragH = item.h;
  }

  void _moveDrag(PointerMoveEvent e, ArcadeCtlItem item, double scale, bool resize) {
    if (_dragStart == null || _dragItem != item || _dragResize != resize) return;
    final dx = (e.position.dx - _dragStart!.dx) / scale;
    final dy = (e.position.dy - _dragStart!.dy) / scale;
    setState(() {
      if (resize) {
        item.w = (_dragW! + dx).clamp(36.0, ArcadeLayout.baseW - item.x);
        item.h = (_dragH! + dy).clamp(26.0, ArcadeLayout.baseH - item.y);
      } else {
        item.x = (_dragX! + dx).clamp(0.0, ArcadeLayout.baseW - item.w);
        item.y = (_dragY! + dy).clamp(0.0, ArcadeLayout.baseH - item.h);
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
      backgroundColor: Colors.transparent,
      appBar: AppBar(
        backgroundColor: const Color(0x9916162C),
        elevation: 0,
        title: InkWell(
          onTap: () => switchEmulatorFromTitle(context, 'arcade'),
          borderRadius: BorderRadius.circular(8),
          child: Padding(padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Flexible(child: Text('🕹 街机 · ${_ctrl.gameName.isEmpty ? '模拟器' : _ctrl.gameName}',
                style: const TextStyle(fontSize: 12.5, color: Color(0xFF7CFC9B)),
                maxLines: 1, overflow: TextOverflow.ellipsis)),
              const Icon(Icons.keyboard_arrow_down, size: 14, color: Color(0xFF7CFC9B)),
            ])),
        ),
        // 与 NES / GBA 保持一致的顶部按钮顺序；内置游戏常驻，ROM 报错时也能进
        actions: [
          IconButton(tooltip: '内置街机游戏（打砖块 / 俄罗斯方块）', icon: const Icon(Icons.casino, size: 20, color: Color(0xFFFFB74D)),
            onPressed: _builtinSheet),
          IconButton(tooltip: '游戏库 / 导入核心文件', icon: const Icon(Icons.sports_esports, size: 20, color: Color(0xFF4ECDC4)),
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
          final scale = math.min(con.maxWidth / ArcadeLayout.baseW, con.maxHeight / ArcadeLayout.baseH);
          final canvasW = ArcadeLayout.baseW * scale;
          final canvasH = ArcadeLayout.baseH * scale;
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

  Widget _itemFrame(ArcadeCtlItem item, double scale) {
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

  Widget _buildCtl(ArcadeCtlItem item, double scale) {
    switch (item.type) {
      case ArcadeCtlType.screen:
        return Container(
          decoration: BoxDecoration(color: Colors.transparent, borderRadius: BorderRadius.circular(4),
            border: Border.all(color: const Color(0x44FFFFFF))),
          child: ValueListenableBuilder<ui.Image?>(
            valueListenable: _frameNotifier,
            builder: (_, img, __) => _screen(img),
          ),
        );
      case ArcadeCtlType.joystick:
        return _ArcadeJoystick(ctrl: _ctrl, enabled: !_editing);
      case ArcadeCtlType.dpad:
        return _ArcadeDpad(ctrl: _ctrl, enabled: !_editing);
      case ArcadeCtlType.a:
        return _ArcadeButton(label: 'A', bit: ArcadeBtn.a, color: const Color(0xFF7CFC9B), ctrl: _ctrl, enabled: !_editing, small: false);
      case ArcadeCtlType.b:
        return _ArcadeButton(label: 'B', bit: ArcadeBtn.b, color: const Color(0xFFFF8A80), ctrl: _ctrl, enabled: !_editing, small: false);
      case ArcadeCtlType.x:
        return _ArcadeButton(label: 'X', bit: ArcadeBtn.x, color: const Color(0xFFB39DDB), ctrl: _ctrl, enabled: !_editing, small: false);
      case ArcadeCtlType.y:
        return _ArcadeButton(label: 'Y', bit: ArcadeBtn.y, color: const Color(0xFF64B5F6), ctrl: _ctrl, enabled: !_editing, small: false);
      case ArcadeCtlType.l:
        return _ArcadeButton(label: 'L', bit: ArcadeBtn.l, color: const Color(0xFF64B5F6), ctrl: _ctrl, enabled: !_editing, small: true);
      case ArcadeCtlType.r:
        return _ArcadeButton(label: 'R', bit: ArcadeBtn.r, color: const Color(0xFF64B5F6), ctrl: _ctrl, enabled: !_editing, small: true);
      case ArcadeCtlType.start:
        return _ArcadeButton(label: 'START', bit: ArcadeBtn.start, color: const Color(0xFFB0BEC5), ctrl: _ctrl, enabled: !_editing, small: true);
      case ArcadeCtlType.select:
        return _ArcadeButton(label: 'SELECT', bit: ArcadeBtn.select, color: const Color(0xFFB0BEC5), ctrl: _ctrl, enabled: !_editing, small: true);
      case ArcadeCtlType.c_ab:
        return _ArcadeButton(label: 'C', bit: ArcadeBtn.a, secondBit: ArcadeBtn.b, color: const Color(0xFFFFD24A), ctrl: _ctrl, enabled: !_editing, small: true);
      case ArcadeCtlType.macro:
        final def = MacroStore.instance.get('arcade', item.macroId ?? '');
        if (def == null) return const SizedBox.shrink();
        return MacroKeyButton(def: def, sink: _ArcadeMacroSink(_ctrl), enabled: !_editing, small: true);
      case ArcadeCtlType.turboX:
        return _ArcadeButton(label: 'X 连跳', bit: ArcadeBtn.a, color: const Color(0xFFCE93D8),
            ctrl: _ctrl, enabled: !_editing, small: true, turbo: true);
      case ArcadeCtlType.turboY:
        return _ArcadeButton(label: 'Y 连发', bit: ArcadeBtn.b, color: const Color(0xFFCE93D8),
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
      final loadFailed = _status.startsWith('加载失败');
      return Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        if (loadFailed) const Icon(Icons.error_outline, size: 42, color: Color(0xFFFF8A80))
        else const Icon(Icons.sports_esports, size: 42, color: Color(0xFF445577)),
        const SizedBox(height: 10),
        Text(loadFailed
            ? _status
            : (!_biosReady
                ? '👾 街机模拟器\n\n下方先玩内置原创街机游戏；\n想玩 PGM 商业 ROM 请点右上角 🎮 游戏库：\n1️⃣ 导入核心文件 pgm.zip\n2️⃣ 导入游戏 zip（如 orlegend.zip）\n\nApp 不内置/不分发任何 ROM 与 BIOS'
                : (_games.isEmpty
                    ? '核心文件已就绪 ✅\n下方先玩内置原创街机游戏，或点右上角 🎮 游戏库导入游戏 zip（如 orlegend.zip）'
                    : _status)),
          textAlign: TextAlign.center,
          style: TextStyle(color: loadFailed ? const Color(0xFFFF8A80) : const Color(0xFF9AA4B8), fontSize: 11.5, height: 1.5)),
        if (!loadFailed) ...[
          const SizedBox(height: 18),
          const Text('👇 内置街机游戏（点开即玩）',
            style: TextStyle(fontSize: 11, color: Color(0xFFFFB74D))),
          const SizedBox(height: 8),
          Wrap(spacing: 10, runSpacing: 8, alignment: WrapAlignment.center, children: [
            for (final mini in const <Map<String, dynamic>>[
              {'label': '🧱 打砖块', 'kind': 'breakout', 'bg': 0xDDFF8A80, 'fg': 0xFF231622},
              {'label': '🟦 俄罗斯方块', 'kind': 'tetris', 'bg': 0xDD64B5F6, 'fg': 0xFF141B2B},
              {'label': '🐍 贪吃蛇', 'kind': 'snake', 'bg': 0xDD7CFC9B, 'fg': 0xFF0E2418},
              {'label': '🔢 2048', 'kind': '2048', 'bg': 0xDDFFD24A, 'fg': 0xFF2B2108},
            ])
              ElevatedButton.icon(
                onPressed: () => _openBuiltin(mini['kind'] as String),
                style: ElevatedButton.styleFrom(
                  backgroundColor: Color(mini['bg'] as int),
                  foregroundColor: Color(mini['fg'] as int),
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                ),
                icon: const Icon(Icons.casino, size: 15),
                label: Text(mini['label'] as String,
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold)),
              ),
          ]),
        ],
      ]);
    }
    return RawImage(image: frame, fit: BoxFit.contain);
  }
}

/// 矩形胶囊按键
class _ArcadeButton extends StatefulWidget {
  const _ArcadeButton({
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
  final ArcadeController ctrl;
  final bool enabled;
  final bool small;
  final bool turbo;

  @override
  State<_ArcadeButton> createState() => _ArcadeButtonState();
}

class _ArcadeButtonState extends State<_ArcadeButton> {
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

/// 方向键
class _ArcadeDpad extends StatefulWidget {
  const _ArcadeDpad({required this.ctrl, required this.enabled});
  final ArcadeController ctrl;
  final bool enabled;

  @override
  State<_ArcadeDpad> createState() => _ArcadeDpadState();
}

class _ArcadeDpadState extends State<_ArcadeDpad> {
  int _mask = 0;
  static const _dirs = [ArcadeBtn.up, ArcadeBtn.down, ArcadeBtn.left, ArcadeBtn.right];

  void _apply(Offset local, Size size) {
    if (!widget.enabled || size.width <= 0 || size.height <= 0) return;
    final cx = size.width / 2, cy = size.height / 2;
    final nx = (local.dx - cx) / cx;
    final ny = (local.dy - cy) / cy;
    int m = 0;
    const t = 0.30;
    if (nx > t) m |= 1 << ArcadeBtn.right;
    if (nx < -t) m |= 1 << ArcadeBtn.left;
    if (ny > t) m |= 1 << ArcadeBtn.down;
    if (ny < -t) m |= 1 << ArcadeBtn.up;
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
            _arrow(Icons.keyboard_arrow_up, Alignment.topCenter, ArcadeBtn.up),
            _arrow(Icons.keyboard_arrow_down, Alignment.bottomCenter, ArcadeBtn.down),
            _arrow(Icons.keyboard_arrow_left, Alignment.centerLeft, ArcadeBtn.left),
            _arrow(Icons.keyboard_arrow_right, Alignment.centerRight, ArcadeBtn.right),
          ]),
        ),
      );
    });
  }
}

/// 摇杆
class _ArcadeJoystick extends StatefulWidget {
  const _ArcadeJoystick({required this.ctrl, required this.enabled});
  final ArcadeController ctrl;
  final bool enabled;

  @override
  State<_ArcadeJoystick> createState() => _ArcadeJoystickState();
}

class _ArcadeJoystickState extends State<_ArcadeJoystick> {
  int _mask = 0;
  Offset _knob = Offset.zero;
  static const _dirs = [ArcadeBtn.up, ArcadeBtn.down, ArcadeBtn.left, ArcadeBtn.right];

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
    if (dx > t) m |= 1 << ArcadeBtn.right;
    if (dx < -t) m |= 1 << ArcadeBtn.left;
    if (dy > t) m |= 1 << ArcadeBtn.down;
    if (dy < -t) m |= 1 << ArcadeBtn.up;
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

/// 街机宏执行适配（按钮名按街机习惯：a=A轻拳 b=B重拳 x=C脚 y=D）
class _ArcadeMacroSink implements MacroSink {
  _ArcadeMacroSink(this.ctrl);
  final ArcadeController ctrl;
  static const _map = <String, int>{
    'a': ArcadeBtn.a, 'b': ArcadeBtn.b, 'x': ArcadeBtn.x, 'y': ArcadeBtn.y,
    'l': ArcadeBtn.l, 'r': ArcadeBtn.r, 'start': ArcadeBtn.start, 'select': ArcadeBtn.select,
    'up': ArcadeBtn.up, 'down': ArcadeBtn.down, 'left': ArcadeBtn.left, 'right': ArcadeBtn.right,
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
