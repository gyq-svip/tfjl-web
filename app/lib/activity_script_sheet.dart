import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'activity_script_cloud.dart';
import 'script_style_engine.dart';
import 'ui_alpha.dart';

/// 🏆 活动阵容「天下会·按波数」脚本生成弹窗
/// 1:1 复刻 web/lineup-library.js 的 llGenScriptOverlay + script-style-engine.js 全部功能：
/// 手动规则(换卡/换装备/扔球/上卡/下卡) · 逢N波打磨(段1+额外段) · 光葫芦 · 智能换装分段
/// 与 web 共用同一套规则 JSON（activity_script_rules.json），按组隔离、自动同步。
class ActivityScriptSheet extends StatefulWidget {
  final String tab;
  final String lid;
  final String side;
  final List<String> heroes;
  final String header; // 固定头：上阵/皮肤/魔化/战车 + 空行

  const ActivityScriptSheet({
    super.key,
    required this.tab,
    required this.lid,
    required this.side,
    required this.heroes,
    required this.header,
  });

  @override
  State<ActivityScriptSheet> createState() => _ActivityScriptSheetState();
}

class _ActivityScriptSheetState extends State<ActivityScriptSheet> {
  late final String _groupKey;
  Map<String, dynamic> _ctx = ScriptStyleEngine.defaultCtx();
  String _out = '';
  bool _loading = true;
  bool _saving = false;
  bool _dirty = false; // 用户已在本次弹窗编辑过，后台云端结果不覆盖
  String _tip = '';
  Timer? _saveTimer;
  Timer? _tipTimer;

  @override
  void dispose() {
    _saveTimer?.cancel();
    _tipTimer?.cancel();
    super.dispose();
  }

  void _hint(String s) {
    _tipTimer?.cancel();
    setState(() => _tip = s);
    if (s.isNotEmpty) {
      _tipTimer = Timer(const Duration(seconds: 4), () {
        if (mounted) setState(() => _tip = '');
      });
    }
  }

  @override
  void initState() {
    super.initState();
    _groupKey = ActivityScriptCloud.groupKey(widget.tab, widget.lid, widget.side);
    _init();
  }

  /// 套用规则 + 修正云端历史残留的「幻精灵扔球」
  void _applyRules(Map<String, dynamic> ctx, Map<String, dynamic>? rules) {
    if (rules == null) return;
    ScriptStyleEngine.applyRules(ctx, rules);
    final ballCands = ctx['ballOpts'].where((b) => !b.toString().contains('幻精灵')).toList();
    for (final r in (ctx['rules'] as List? ?? [])) {
      if (r is Map && r['type'] == 'ball' && (r['ball']?.toString().contains('幻精灵') ?? false)) {
        r['ball'] = ballCands.isNotEmpty ? ballCands.first : '魔精灵';
      }
    }
  }

  Future<void> _init() async {
    // 🔴 缓存优先秒开：直接读本地缓存(SharedPreferences)，不阻塞等云端；
    //    后台静默拉云端规则，有更新再无感刷新（不会覆盖用户正在编辑的内容）
    final all = await ActivityScriptCloud.loadAll(onCloud: (cloud) {
      if (!mounted || _dirty) return;
      final fresh = ActivityScriptCloud.get(_groupKey, cloud);
      if (fresh == null) return;
      if (jsonEncode(fresh) == jsonEncode(ScriptStyleEngine.exportRules(_ctx))) return;
      _applyRules(_ctx, fresh);
      _refresh(false); // 仅刷新显示，不回写云端
    });
    final cards = widget.heroes;
    final jingLing = [
      '冰精灵', '光精灵', '魔精灵', '木精灵', '土精灵',
      '雷精灵', '暗精灵', '幻精灵', '魂精灵', '彩精灵'
    ];
    final nonJl = cards.where((n) => !jingLing.any((j) => n.contains(j))).toList();
    final jl = cards.where((n) => jingLing.any((j) => n.contains(j))).toList();
    // 首波按蛇女加速优先级排序（与 web 一致）
    const prio = ['火灵', '虎弓', '风灵', '冰鸟', '后羿', '天使', '水灵'];
    final she = nonJl.where((n) => n.contains('蛇女')).toList();
    final accel = prio
        .where((p) => nonJl.any((n) => n.contains(p)))
        .map((p) => nonJl.firstWhere((n) => n.contains(p)))
        .toList();
    final rest = nonJl.where((n) => !accel.contains(n) && !n.contains('蛇女')).toList();
    final eng = rest.where((n) => ['火炮', '咬人娃娃', '潜艇', '宝库', '射线'].any((e) => n.contains(e))).toList();
    final plain = rest.where((n) => !eng.contains(n)).toList();
    final ordered = <String>[...plain, ...accel.take(2), ...she, ...accel.skip(2), ...eng];

    final ctx = ScriptStyleEngine.defaultCtx(
      header: widget.header,
      firstCards: ordered,
      firstAct: ordered.map((n) => '上${n}满').join(',') + ',',
      hasShe: she.isNotEmpty,
      cardOpts: nonJl,
      ballOpts: jl,
    );
    _applyRules(ctx, ActivityScriptCloud.get(_groupKey, all));
    if (!mounted) return;
    setState(() {
      _ctx = ctx;
      _loading = false;
      _out = ScriptStyleEngine.buildFull(ctx);
    });
  }

  // 与引擎同口径的小工具（引擎私有方法跨文件不可见）
  static int _i(dynamic v, [int def = 0]) {
    if (v is int) return v;
    if (v is num) return v.toInt();
    return int.tryParse(v?.toString() ?? '') ?? def;
  }
  static int _cw(dynamic v, int def, Map<String, dynamic> c) =>
      _i(v, def).clamp(1, _i(c['maxWave'], 200));
  static int _bt(dynamic v, int def) => _i(v, def).clamp(2, 9);
  static bool _hs(Map<String, dynamic> c, String key) =>
      (c['ballOpts'] as List? ?? []).any((n) => n.toString().contains(key));

  // ------------------------------------------------ 引擎同口径工具
  List<String> get _cardOpts => (_ctx['cardOpts'] as List?)?.cast<String>() ?? [];
  List<String> get _ballOpts => (_ctx['ballOpts'] as List?)?.cast<String>() ?? [];
  /// 扔球候选：只保留 光/魔/魂/冰精灵，排除幻精灵（幻精灵在引擎里是「换装备」用的 huanSprite）
  List<String> get _ruleBallOpts => _ballOpts.where((b) => !b.contains('幻精灵')).toList();
  List<String> get _equipOpts => (_ctx['equipOpts'] as List?)?.cast<String>() ??
      const ['强袭', '龙心', '烟斗', '圣剑'];
  List<String> get _lvOpts => (_ctx['lvOpts'] as List?)?.cast<String>() ??
      const ['满', '1级', '4级', '不满'];
  int get _maxWave => _i(_ctx['maxWave'], 200);
  int get _bossTail => _bt(_ctx['bossTail'], 9);
  Map<String, dynamic> get _mj => (_ctx['mojiu'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
  List<Map<String, dynamic>> get _rules =>
      (_ctx['rules'] as List?)?.cast<Map<String, dynamic>>() ?? <Map<String, dynamic>>[];
  List<Map<String, dynamic>> get _smartEquips =>
      (_ctx['smartEquips'] as List?)?.cast<Map<String, dynamic>>() ?? <Map<String, dynamic>>[];
  List<Map<String, dynamic>> get _mojuSegs =>
      (_mj['segs'] as List?)?.cast<Map<String, dynamic>>() ?? <Map<String, dynamic>>[];

  bool _hasSprite(String key) => _hs(_ctx, key);

  /// 与 web __llNewSetBossTail 一致：统一改逢几波，同步打磨尾数与智能换装尾数
  void _setBossTail(dynamic v) {
    final tail = _bt(v, 9);
    _ctx['bossTail'] = tail;
    _mj['tail'] = tail;
    for (final se in _smartEquips) {
      se['tail'] = (tail - 1 < 1)
          ? 1
          : (_i(se['tail'], 1) < tail - 1
              ? _i(se['tail'], 1)
              : tail - 1);
    }
    _refresh();
  }

  /// 与 web _missingSprites 一致：返回卡组里缺失的精灵
  List<String> _missingSprites(String sprite, bool both) {
    final need = <String>[];
    if (sprite != '魂精灵' || both) need.add('魔精灵');
    if (sprite == '魂精灵' || both) need.add('魂精灵');
    return need.where((n) => !_hasSprite(n)).toList();
  }

  void _refresh([bool persist = true]) {
    _out = ScriptStyleEngine.buildFull(_ctx);
    setState(() {});
    if (!persist) return;
    _dirty = true; // 用户已编辑，后台云端结果不再覆盖
    // 1.2秒防抖写云端（与 web 一致，避免连续改参数撞GitHub限流）
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(milliseconds: 1200), () {
      ActivityScriptCloud.save(_groupKey, ScriptStyleEngine.exportRules(_ctx)).then((ok) {
        if (mounted) setState(() => _saving = !ok);
      });
    });
  }

  /// 规则行预览（与 web refresh() 一致）
  String _rulePreview(Map<String, dynamic> r) {
    final w = _i(r['w'], 1);
    final t = (r['type'] as String?) ?? 'card';
    if (t == 'equip') return '$w,换${r['eq'] ?? ''},';
    if (t == 'ball') {
      final b = (r['ball'] as String?) ?? '魔精灵';
      return '$w,每${r['gap'] ?? 5}秒共${r['times'] ?? 8}次$b,预备手牌$b,';
    }
    if (t == 'up') return '$w,上${r['on'] ?? ''}${r['lv'] ?? '满'},';
    if (t == 'down') return '$w,下${r['off'] ?? ''},';
    return '$w,下${r['off'] ?? ''},上${r['on'] ?? ''}满,';
  }

  /// 下拉选项：当前值不在候选里时补上（与 web _opts 一致）
  List<String> _optsWith(List<String> opts, dynamic cur) {
    final list = List<String>.from(opts);
    final s = cur?.toString() ?? '';
    if (s.isNotEmpty && !list.contains(s)) list.add(s);
    return list;
  }

  // ------------------------------------------------ 控件
  /// 与 web 数字显示一致：整数不带 .0（5.0→'5'，0.1→'0.1'）
  static String _fmtVal(dynamic v) {
    if (v == null) return '';
    if (v is double) return v == v.truncateToDouble() ? v.toInt().toString() : v.toString();
    return v.toString();
  }

  Widget _numBox(String label, dynamic value, void Function(String) onChanged,
      {double width = 52, bool decimal = false, String? hint}) {
    return _NumField(
      label: label,
      value: _fmtVal(value),
      width: width,
      decimal: decimal,
      hint: hint,
      onChanged: onChanged,
    );
  }

  Widget _pick(String label, dynamic value, List<String> items, void Function(String?) onChanged,
      {double? width, Color color = const Color(0xFF7CFC9B)}) {
    final list = _optsWith(items, value);
    final cur = value?.toString();
    final selected = (cur != null && list.contains(cur)) ? cur : (list.isNotEmpty ? list.first : null);
    return Row(mainAxisSize: MainAxisSize.min, children: [
      if (label.isNotEmpty) ...[
        Text(label, style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
        const SizedBox(width: 3),
      ],
      SizedBox(
        width: width,
        child: DropdownButton<String>(
          value: selected,
          isDense: true,
          isExpanded: width != null,
          dropdownColor: const Color(0xFF1E1E3A),
          style: TextStyle(fontSize: 10.5, color: color),
          underline: Container(height: 1, color: color.withOpacity(0.35)),
          items: list.map((b) => DropdownMenuItem(
            value: b,
            child: Text(b, overflow: TextOverflow.ellipsis),
          )).toList(),
          onChanged: list.isEmpty ? null : onChanged,
        ),
      ),
    ]);
  }

  /// 规则类型下拉：与 web 一致显示中文（值仍是英文 key）
  Widget _pickType(String value, void Function(String?) onChanged) => SizedBox(
        width: 62,
        child: DropdownButton<String>(
          value: value,
          isDense: true,
          isExpanded: true,
          dropdownColor: const Color(0xFF1E1E3A),
          style: const TextStyle(fontSize: 10.5, color: Color(0xFF7CFC9B)),
          underline: Container(height: 1, color: const Color(0x557CFC9B)),
          items: const [
            DropdownMenuItem(value: 'card', child: Text('换卡')),
            DropdownMenuItem(value: 'equip', child: Text('换装备')),
            DropdownMenuItem(value: 'ball', child: Text('扔球')),
            DropdownMenuItem(value: 'up', child: Text('上卡')),
            DropdownMenuItem(value: 'down', child: Text('下卡')),
          ],
          onChanged: onChanged,
        ),
      );

  Widget _check(String label, bool value, void Function(bool) onChanged,
      {Color color = const Color(0xFF7CFC9B)}) =>
      InkWell(onTap: () => onChanged(!value), child: Row(mainAxisSize: MainAxisSize.min, children: [
        Checkbox(value: value, onChanged: (v) => onChanged(v == true), activeColor: color,
          materialTapTargetSize: MaterialTapTargetSize.shrinkWrap),
        Flexible(child: Text(label, style: const TextStyle(fontSize: 11, color: Color(0xFFE8EAF2)))),
      ]));

  Widget _divider() => const Divider(height: 14, color: Color(0x33FFFFFF));

  @override
  Widget build(BuildContext context) {
    final mj = _mj;
    final rules = _rules;
    final smartEquips = _smartEquips;
    final mojuSegs = _mojuSegs;
    final sprite = (mj['sprite'] as String?) ?? '魔精灵';
    final both = mj['both'] == true;
    final showMo = sprite != '魂精灵' || both;
    final showSoul = sprite == '魂精灵' || both;
    return Dialog(
      backgroundColor: UiAlpha.bg(const Color(0xFF16162C)),
      insetPadding: const EdgeInsets.all(10),
      child: SizedBox(
        width: double.maxFinite,
        height: MediaQuery.of(context).size.height * 0.9,
        child: Column(children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
            child: Row(children: [
              const Expanded(child: Text('📜 活动脚本 · 天下会按波数',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
              if (_saving) const Padding(padding: EdgeInsets.only(right: 6),
                child: Text('☁ 已同步', style: TextStyle(fontSize: 10, color: Color(0xFF7CFC9B)))),
              IconButton(icon: const Icon(Icons.close, color: Color(0xFFFF8A80)), onPressed: () => Navigator.pop(context)),
            ])),
          if (_tip.isNotEmpty) Padding(padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text(_tip, style: const TextStyle(fontSize: 10, color: Color(0xFFFFB74D)))),
          if (_loading)
            const Expanded(child: Center(child: CircularProgressIndicator()))
          else
            Expanded(child: Column(children: [
              // 规则区：可滚动，占上方 3/5
              Expanded(flex: 3, child: SingleChildScrollView(padding: const EdgeInsets.symmetric(horizontal: 10), child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start, children: [
                    // 💡 首波提示（与 web llNewTip 一致）
                    Container(width: double.maxFinite, padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5),
                      decoration: BoxDecoration(color: const Color(0x15FFC107), borderRadius: BorderRadius.circular(6)),
                      child: const Text('💡 首波来自点绿点选中的卡，按加速优先级排好；要改首波请关窗重选后再生成',
                          style: TextStyle(fontSize: 9.5, color: Color(0xFFB0B8C8)))),
                    const SizedBox(height: 6),
                    // ============ ＋ 加规则（与 web llNewRuleArea 一致）============
                    Container(width: double.maxFinite, padding: const EdgeInsets.all(7),
                      decoration: BoxDecoration(color: const Color(0x0A7CFC9B),
                        border: Border.all(color: const Color(0x447CFC9B)), borderRadius: BorderRadius.circular(9)),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          const Text('＋ 加规则', style: TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B))),
                          const SizedBox(width: 6),
                          const Expanded(child: Text('波数1-200 · 同波合并', style: TextStyle(fontSize: 9, color: Color(0xFF9AA4B8)))),
                          TextButton.icon(onPressed: () {
                            final r = <String, dynamic>{
                              'w': 199, 'type': 'card',
                              'off': _cardOpts.isNotEmpty ? _cardOpts.first : '',
                              'on': _cardOpts.length > 1 ? _cardOpts[1] : (_cardOpts.isNotEmpty ? _cardOpts.first : ''),
                            };
                            (_ctx['rules'] as List).add(r);
                            _refresh(false);
                          }, icon: const Icon(Icons.add, size: 14),
                            label: const Text('添加', style: TextStyle(fontSize: 11)),
                            style: TextButton.styleFrom(foregroundColor: const Color(0xFF7CFC9B),
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2))),
                        ]),
                        ...List.generate(rules.length, (i) => _ruleRow(rules[i], i)),
                        _divider(),
                        // ============ 🔮 逢N波自动打磨（段1）============
                        Wrap(spacing: 4, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                          _check('🔮 逢', mj['on'] == true, (v) {
                            if (v) {
                              final miss = _missingSprites(sprite, both);
                              if (miss.isNotEmpty) {
                                _hint('⚠ 当前卡组没有${miss.join('和')}，自动打磨不可用');
                                return;
                              }
                            }
                            mj['on'] = v;
                            _hint('');
                            _refresh();
                          }, color: const Color(0xFFFF8A80)),
                          _numBox('', _bossTail, (s) => _setBossTail(s), width: 34,
                            hint: 'BOSS 所在波数尾数，默认9=逢9魔'),
                          _pick('', sprite, ['魔精灵', '魂精灵'], (v) {
                            if (v == null) return;
                            final miss = _missingSprites(v, both);
                            if (miss.isNotEmpty) {
                              _hint('⚠ 当前卡组没有${miss.join('和')}，不可选');
                              return;
                            }
                            mj['sprite'] = v;
                            _hint('');
                            _refresh();
                          }, width: 82, color: const Color(0xFFFFD24A)),
                          const Text('（自动打磨）', style: TextStyle(fontSize: 10.5, color: Color(0xFFFF8A80))),
                          if (_hasSprite('魔精灵') && _hasSprite('魂精灵'))
                            _check('两者都要', both, (v) {
                              if (v) {
                                final miss = _missingSprites(sprite, true);
                                if (miss.isNotEmpty) {
                                  _hint('⚠ 当前卡组没有${miss.join('和')}，两者都要不可用');
                                  return;
                                }
                              }
                              mj['both'] = v;
                              _hint('');
                              _refresh();
                            }, color: const Color(0xFFCE93D8)),
                          _numBox('从', mj['from'], (s) { mj['from'] = _cw(s, 49, _ctx); _refresh(); }, width: 46),
                          _numBox('到', mj['to'], (s) { mj['to'] = _cw(s, 199, _ctx); _refresh(); }, width: 46),
                          const Text('波，', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                          if (showMo) ...[
                            _numBox('每', mj['gap'], (s) { mj['gap'] = double.tryParse(s) ?? 5; _refresh(); }, width: 42, decimal: true),
                            _numBox('秒共', mj['times'], (s) { mj['times'] = int.tryParse(s) ?? 100; _refresh(); }, width: 44),
                            const Text('次魔，', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                          ],
                          if (showSoul) ...[
                            _numBox('每', mj['gapSoul'], (s) { mj['gapSoul'] = double.tryParse(s) ?? 3; _refresh(); }, width: 42, decimal: true),
                            _numBox('秒共', mj['timesSoul'], (s) { mj['timesSoul'] = int.tryParse(s) ?? 100; _refresh(); }, width: 44),
                            const Text('次魂，', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                          ],
                          const Text('（整十波停球）', style: TextStyle(fontSize: 9.5, color: Color(0xFF9AA4B8))),
                          TextButton.icon(onPressed: () {
                            final segs = (_mj['segs'] as List?) ?? [];
                            final last = segs.isNotEmpty ? segs.last as Map<String, dynamic> : mj;
                            final from = (_i(last['to'], 99) + 1).clamp(1, 159);
                            (mj['segs'] as List).add(<String, dynamic>{
                              'from': from,
                              'to': _maxWave,
                              'tail': mj['tail'] ?? _bossTail,
                              'sprite': mj['sprite'] ?? '魔精灵',
                              'both': mj['both'] == true,
                              'gap': mj['gap'] ?? 5,
                              'times': mj['times'] ?? 100,
                              'gapSoul': mj['gapSoul'] ?? 3,
                              'timesSoul': mj['timesSoul'] ?? 100,
                            });
                            _refresh();
                          }, icon: const Icon(Icons.add, size: 13),
                            label: const Text('加一段', style: TextStyle(fontSize: 10)),
                            style: TextButton.styleFrom(foregroundColor: const Color(0xFFFF8A80),
                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1))),
                        ]),
                        // 额外打磨段 2+
                        ...List.generate(mojuSegs.length, (i) => _mojuSegRow(mojuSegs[i], i)),
                        _divider(),
                        // ============ ✨ 光葫芦 ============
                        Row(children: [
                          _check('✨ 第一波全部加光葫芦', _ctx['guang'] == true, (v) {
                            if (v && !_hasSprite('光精灵')) {
                              _hint('⚠ 当前阵容没有光精灵，光葫芦不可用');
                              return;
                            }
                            _ctx['guang'] = v;
                            _hint('');
                            _refresh();
                          }, color: const Color(0xFFCE93D8)),
                          const Spacer(),
                          if (_hasSprite('光精灵'))
                            const Text('（需光精灵）', style: TextStyle(fontSize: 9, color: Color(0xFF9AA4B8))),
                        ]),
                        _divider(),
                        // ============ 🔧 智能换装（每10波块交替 · 可分段）============
                        Row(children: [
                          Expanded(child: _check('🔧 智能换装（每10波块交替 · 可分段）', _ctx['smartEquipOn'] == true,
                            (v) { _ctx['smartEquipOn'] = v; _refresh(); }, color: const Color(0xFFFFD700))),
                          TextButton.icon(onPressed: () {
                            final last = smartEquips.isNotEmpty ? smartEquips.last : null;
                            final from = _cw(
                                last != null ? _i(last['to'], 189) : 189, 189, _ctx);
                            final maxTail = _bossTail - 1;
                            (_ctx['smartEquips'] as List).add(<String, dynamic>{
                              'from': from,
                              'to': 199,
                              'tail': maxTail < 1 ? 1 : (last != null
                                  ? _i(last['tail'], 1).clamp(1, maxTail)
                                  : maxTail),
                              'eqA': (last != null ? last['eqA'] : null) ?? '强袭',
                              'eqB': (last != null ? last['eqB'] : null) ?? '烟斗',
                            });
                            _refresh();
                          }, icon: const Icon(Icons.add, size: 13),
                            label: const Text('加一段', style: TextStyle(fontSize: 10)),
                            style: TextButton.styleFrom(foregroundColor: const Color(0xFFFFD700),
                              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1))),
                        ]),
                        if (_ctx['smartEquipOn'] == true) ...[
                          Padding(padding: const EdgeInsets.only(left: 4),
                            child: Text('每10波一个抗性块，尾数1~${_bossTail - 1}避开逢$_bossTail BOSS · 190~199定死龙心 · 后段覆盖前段 · 手动换装备优先',
                                style: const TextStyle(fontSize: 9, color: Color(0xFF9AA4B8)))),
                          ...List.generate(smartEquips.length, (i) => _smartEquipRow(smartEquips[i], i, smartEquips.length)),
                        ],
                      ])),
                  ]))),
              // 生成结果：延伸到「📋 复制脚本」按钮上方，占下方 2/5
              const Divider(height: 6, color: Color(0x44FFFFFF)),
              const Padding(padding: EdgeInsets.symmetric(horizontal: 10),
                child: Text('生成结果（与电脑版逐字一致）',
                    style: TextStyle(fontSize: 11, color: Color(0xFF7CFC9B)))),
              Expanded(flex: 2, child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                child: Container(width: double.maxFinite,
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(color: const Color(0x66000000), borderRadius: BorderRadius.circular(8)),
                  child: SingleChildScrollView(child: SelectableText(_out,
                    style: const TextStyle(fontSize: 10.5, fontFamily: 'monospace', color: Color(0xFFE8EAF2), height: 1.45)))))),
            ])),
          Padding(padding: const EdgeInsets.all(9), child: Row(children: [
            Expanded(child: ElevatedButton.icon(
              onPressed: () async {
                await Clipboard.setData(ClipboardData(text: _out));
                if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('✅ 脚本已复制')));
              },
              icon: const Icon(Icons.copy, size: 15), label: const Text('📋 复制脚本'))),
            const SizedBox(width: 8),
            OutlinedButton(onPressed: () => Navigator.pop(context), child: const Text('关闭')),
          ])),
        ]),
      ),
    );
  }

  /// 手动规则行：与 web refresh() 里的规则行 1:1
  Widget _ruleRow(Map<String, dynamic> r, int i) {
    void edit() => _refresh();
    final type = (r['type'] as String?) ?? 'card';
    void changeType(String? t) {
      if (t == null) return;
      r['type'] = t;
      // 切换类型时补齐对应默认字段（与 web 下拉保持同值域，避免换卡/换装为空）
      if (t == 'card') {
        r['off'] ??= _cardOpts.isNotEmpty ? _cardOpts.first : '';
        r['on'] ??= _cardOpts.length > 1 ? _cardOpts[1] : (_cardOpts.isNotEmpty ? _cardOpts.first : '');
      } else if (t == 'equip') {
        r['eq'] ??= _equipOpts.first;
      } else if (t == 'ball') {
        r['ball'] ??= _ruleBallOpts.isNotEmpty ? _ruleBallOpts.first : '魔精灵';
        if (r['ball'].toString().contains('幻精灵')) r['ball'] = _ruleBallOpts.isNotEmpty ? _ruleBallOpts.first : '魔精灵';
        r['gap'] ??= 5;
        r['times'] ??= 8;
      } else if (t == 'up') {
        r['on'] ??= _cardOpts.isNotEmpty ? _cardOpts.first : '';
        r['lv'] ??= '满';
      } else if (t == 'down') {
        r['off'] ??= _cardOpts.isNotEmpty ? _cardOpts.first : '';
      }
      edit();
    }
    return Container(
      margin: const EdgeInsets.only(bottom: 5),
      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 3),
      decoration: BoxDecoration(color: const Color(0x33000000), borderRadius: BorderRadius.circular(6)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Wrap(spacing: 4, runSpacing: 3, crossAxisAlignment: WrapCrossAlignment.center, children: [
          _numBox('波', r['w'], (s) { r['w'] = _cw(s, 1, _ctx); edit(); }, width: 44),
          _pickType(type, changeType),
          if (type == 'equip') _pick('', r['eq'], _equipOpts, (v) { r['eq'] = v; edit(); }, width: 62),
          if (type == 'ball') ...[
            _pick('', r['ball'], _ruleBallOpts, (v) { r['ball'] = v; edit(); }, width: 68),
            _numBox('每', r['gap'], (s) { r['gap'] = double.tryParse(s) ?? 5; edit(); }, width: 38, decimal: true),
            _numBox('秒共', r['times'], (s) { r['times'] = int.tryParse(s) ?? 8; edit(); }, width: 40),
            const Text('次', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
          ],
          if (type == 'up') ...[
            _pick('', r['on'], _cardOpts, (v) { r['on'] = v; edit(); }, width: 82),
            _pick('', r['lv'], _lvOpts, (v) { r['lv'] = v; edit(); }, width: 52, color: const Color(0xFFFFD24A)),
          ],
          if (type == 'down') _pick('', r['off'], _cardOpts, (v) { r['off'] = v; edit(); }, width: 96),
          if (type == 'card') ...[
            _pick('', r['off'], _cardOpts, (v) { r['off'] = v; edit(); }, width: 82),
            const Text('→', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
            _pick('', r['on'], _cardOpts, (v) { r['on'] = v; edit(); }, width: 82, color: const Color(0xFF7CFC9B)),
          ],
          IconButton(icon: const Icon(Icons.close, size: 15, color: Color(0xFFFF8A80)),
            padding: EdgeInsets.zero, constraints: const BoxConstraints(minWidth: 24, minHeight: 24),
            onPressed: () { (_ctx['rules'] as List).removeAt(i); edit(); }),
        ]),
        Padding(padding: const EdgeInsets.only(left: 2),
          child: Text(_rulePreview(r),
              style: const TextStyle(fontSize: 9.5, fontFamily: 'monospace', color: Color(0xFF4ECDC4)))),
      ]),
    );
  }

  /// 智能换装段：段N 从X到Y波，每块第tail波换 eqA / eqB
  Widget _smartEquipRow(Map<String, dynamic> se, int i, int total) {
    final bossTail = _bossTail;
    final aEx = [3, 5, 7].map((d) => d * 10 + bossTail).join('/') + '…';
    final bEx = [4, 6, 8].map((d) => d * 10 + bossTail).join('/') + '…';
    return Container(
      margin: const EdgeInsets.only(top: 4),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      decoration: BoxDecoration(color: const Color(0x0DFFD700), borderRadius: BorderRadius.circular(6)),
      child: Wrap(spacing: 4, runSpacing: 3, crossAxisAlignment: WrapCrossAlignment.center, children: [
        Text('段${i + 1}', style: const TextStyle(fontSize: 10, color: Color(0xFFFFD700))),
        _numBox('从', se['from'], (s) { se['from'] = _cw(s, 1, _ctx); _refresh(); }, width: 44),
        _numBox('到', se['to'], (s) { se['to'] = _cw(s, 199, _ctx); _refresh(); }, width: 44),
        const Text('波，每块第', style: TextStyle(fontSize: 9.5, color: Color(0xFF9AA4B8))),
        _numBox('', se['tail'], (s) {
          final maxT = bossTail - 1;
          se['tail'] = (int.tryParse(s) ?? 1).clamp(1, maxT < 1 ? 1 : maxT);
          _refresh();
        }, width: 32, hint: '1~${bossTail - 1}，避开逢$bossTail BOSS'),
        Text('波换：$aEx', style: const TextStyle(fontSize: 9, color: Color(0xFF9AA4B8))),
        _pick('', se['eqA'], _equipOpts, (v) { se['eqA'] = v; _refresh(); }, width: 58, color: const Color(0xFFFFD700)),
        Text('，$bEx', style: const TextStyle(fontSize: 9, color: Color(0xFF9AA4B8))),
        _pick('', se['eqB'], _equipOpts, (v) { se['eqB'] = v; _refresh(); }, width: 58, color: const Color(0xFFFFD700)),
        if (total > 1) IconButton(icon: const Icon(Icons.close, size: 14, color: Color(0xFFFF8A80)),
          padding: EdgeInsets.zero, constraints: const BoxConstraints(minWidth: 22, minHeight: 22),
          onPressed: () { (_ctx['smartEquips'] as List).removeAt(i); _refresh(); }),
      ]),
    );
  }

  /// 额外打磨段 2+：与 web renderMojuSegs 1:1
  Widget _mojuSegRow(Map<String, dynamic> sg, int i) {
    final sprite = (sg['sprite'] as String?) ?? '魔精灵';
    final both = sg['both'] == true;
    final showMo = sprite != '魂精灵' || both;
    final showSoul = sprite == '魂精灵' || both;
    return Container(
      margin: const EdgeInsets.only(top: 4),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
      decoration: BoxDecoration(color: const Color(0x0DFF8A80), borderRadius: BorderRadius.circular(6)),
      child: Wrap(spacing: 4, runSpacing: 3, crossAxisAlignment: WrapCrossAlignment.center, children: [
        Text('段${i + 2}', style: const TextStyle(fontSize: 10, color: Color(0xFFFF8A80))),
        _numBox('从', sg['from'], (s) { sg['from'] = _cw(s, 1, _ctx); _refresh(); }, width: 44),
        _numBox('到', sg['to'], (s) { sg['to'] = _cw(s, _maxWave, _ctx); _refresh(); }, width: 44),
        const Text('波，逢', style: TextStyle(fontSize: 9.5, color: Color(0xFF9AA4B8))),
        _numBox('', sg['tail'], (s) { sg['tail'] = _bt(s, _bossTail); _refresh(); },
            width: 32, hint: '打磨波尾数(2~9)'),
        _pick('', sprite, ['魔精灵', '魂精灵'], (v) {
          if (v == null) return;
          final miss = _missingSprites(v, both);
          if (miss.isNotEmpty) {
            _hint('⚠ 当前卡组没有${miss.join('和')}，不可选');
            return;
          }
          sg['sprite'] = v;
          _hint('');
          _refresh();
        }, width: 70, color: const Color(0xFFFFD24A)),
        _check('两者都要', both, (v) {
          if (v) {
            final miss = _missingSprites(sprite, true);
            if (miss.isNotEmpty) {
              _hint('⚠ 当前卡组没有${miss.join('和')}，两者都要不可用');
              return;
            }
          }
          sg['both'] = v;
          _hint('');
          _refresh();
        }, color: const Color(0xFFCE93D8)),
        if (showMo) ...[
          _numBox('每', sg['gap'], (s) { sg['gap'] = double.tryParse(s) ?? 5; _refresh(); }, width: 38, decimal: true),
          _numBox('秒共', sg['times'], (s) { sg['times'] = int.tryParse(s) ?? 100; _refresh(); }, width: 40),
          const Text('次魔，', style: TextStyle(fontSize: 9.5, color: Color(0xFF9AA4B8))),
        ],
        if (showSoul) ...[
          _numBox('每', sg['gapSoul'], (s) { sg['gapSoul'] = double.tryParse(s) ?? 3; _refresh(); }, width: 38, decimal: true),
          _numBox('秒共', sg['timesSoul'], (s) { sg['timesSoul'] = int.tryParse(s) ?? 100; _refresh(); }, width: 40),
          const Text('次魂，', style: TextStyle(fontSize: 9.5, color: Color(0xFF9AA4B8))),
        ],
        IconButton(icon: const Icon(Icons.close, size: 14, color: Color(0xFFFF8A80)),
          padding: EdgeInsets.zero, constraints: const BoxConstraints(minWidth: 22, minHeight: 22),
          onPressed: () { (_mj['segs'] as List).removeAt(i); _refresh(); }),
      ]),
    );
  }
}

/// 数字输入框：独立 State 保住 controller，输入时不丢光标
class _NumField extends StatefulWidget {
  final String label;
  final String value;
  final double width;
  final bool decimal;
  final String? hint;
  final ValueChanged<String> onChanged;

  const _NumField({
    required this.label,
    required this.value,
    required this.width,
    required this.decimal,
    this.hint,
    required this.onChanged,
  });

  @override
  State<_NumField> createState() => _NumFieldState();
}

class _NumFieldState extends State<_NumField> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.value);
  }

  @override
  void didUpdateWidget(_NumField old) {
    super.didUpdateWidget(old);
    // 外部值变化（如切组/改bossTail联动）时同步显示，但不打断正在输入的焦点
    if (widget.value != _ctrl.text && FocusScope.of(context).focusedChild?.runtimeType != EditableText) {
      _ctrl.text = widget.value;
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Row(mainAxisSize: MainAxisSize.min, children: [
      if (widget.label.isNotEmpty) ...[
        Text(widget.label, style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
        const SizedBox(width: 3),
      ],
      SizedBox(width: widget.width,
        child: Tooltip(message: widget.hint ?? '',
          child: TextField(controller: _ctrl,
            keyboardType: widget.decimal
                ? const TextInputType.numberWithOptions(decimal: true)
                : TextInputType.number,
            style: const TextStyle(fontSize: 11, color: Color(0xFFFFD24A)),
            decoration: const InputDecoration(isDense: true,
              contentPadding: EdgeInsets.symmetric(horizontal: 4, vertical: 4),
              enabledBorder: OutlineInputBorder(borderSide: BorderSide(color: Color(0x55FFD700))),
              focusedBorder: OutlineInputBorder(borderSide: BorderSide(color: Color(0xFFFFD700)))),
            onChanged: widget.onChanged))),
    ]);
  }
}
