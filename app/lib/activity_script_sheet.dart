import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'activity_script_cloud.dart';
import 'script_style_engine.dart';
import 'ui_alpha.dart';

/// 🏆 活动阵容「天下会·按波数」脚本生成弹窗（与 web 同引擎、同云端规则）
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
  late Map<String, dynamic> _ctx;
  String _out = '';
  bool _loading = true;
  bool _saving = false;
  String _tip = '';
  Timer? _saveTimer;

  @override
  void dispose() {
    _saveTimer?.cancel();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _groupKey = ActivityScriptCloud.groupKey(widget.tab, widget.lid, widget.side);
    _init();
  }

  Future<void> _init() async {
    final all = await ActivityScriptCloud.refresh();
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
    final accel = prio.where((p) => nonJl.any((n) => n.contains(p))).map((p) => nonJl.firstWhere((n) => n.contains(p))).toList();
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
    final rules = ActivityScriptCloud.get(_groupKey, all);
    if (rules != null) ScriptStyleEngine.applyRules(ctx, rules);
    if (!mounted) return;
    setState(() {
      _ctx = ctx;
      _loading = false;
      _out = ScriptStyleEngine.buildFull(ctx);
    });
  }

  void _refresh([bool persist = true]) {
    _out = ScriptStyleEngine.buildFull(_ctx);
    setState(() {});
    if (!persist) return;
    // 1.2秒防抖写云端（与 web 一致，避免连续改参数撞GitHub限流）
    _saveTimer?.cancel();
    _saveTimer = Timer(const Duration(milliseconds: 1200), () {
      ActivityScriptCloud.save(_groupKey, ScriptStyleEngine.exportRules(_ctx)).then((ok) {
        if (mounted) setState(() => _saving = !ok);
      });
    });
  }

  String _fmtNum(double v) => v == v.truncateToDouble() ? v.toInt().toString() : v.toString();

  Widget _numBox(String label, dynamic value, void Function(String) onChanged,
      {double width = 54, bool decimal = false}) {
    final ctrl = TextEditingController(text: value == null ? '' : value.toString());
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Text(label, style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
      SizedBox(width: width,
        child: TextField(controller: ctrl, keyboardType: decimal ? TextInputType.numberWithOptions(decimal: true) : TextInputType.number,
          style: const TextStyle(fontSize: 11, color: Color(0xFFFFD24A)),
          decoration: const InputDecoration(isDense: true, contentPadding: EdgeInsets.symmetric(horizontal: 4, vertical: 4),
            enabledBorder: OutlineInputBorder(borderSide: BorderSide(color: Color(0x55FFD700))),
            focusedBorder: OutlineInputBorder(borderSide: BorderSide(color: Color(0xFFFFD700)))),
          onChanged: onChanged)),
    ]);
  }

  Widget _check(String label, bool value, void Function(bool) onChanged) =>
      InkWell(onTap: () => onChanged(!value), child: Row(mainAxisSize: MainAxisSize.min, children: [
        Checkbox(value: value, onChanged: (v) => onChanged(v == true), activeColor: const Color(0xFF7CFC9B),
          materialTapTargetSize: MaterialTapTargetSize.shrinkWrap),
        Text(label, style: const TextStyle(fontSize: 11, color: Color(0xFFE8EAF2))),
      ]));

  @override
  Widget build(BuildContext context) {
    final mj = (_ctx['mojiu'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final rules = (_ctx['rules'] as List?)?.cast<Map<String, dynamic>>() ?? [];
    final cardOpts = (_ctx['cardOpts'] as List?)?.cast<String>() ?? [];
    final ballOpts = (_ctx['ballOpts'] as List?)?.cast<String>() ?? [];
    return Dialog(
      backgroundColor: UiAlpha.bg(const Color(0xFF16162C)),
      insetPadding: const EdgeInsets.all(12),
      child: SizedBox(
        width: double.maxFinite,
        height: MediaQuery.of(context).size.height * 0.88,
        child: Column(children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(children: [
              const Expanded(child: Text('📜 活动脚本 · 天下会按波数',
                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF7CFC9B)))),
              if (_saving) const Text('☁ 已同步', style: TextStyle(fontSize: 10, color: Color(0xFF7CFC9B))),
              IconButton(icon: const Icon(Icons.close, color: Color(0xFFFF8A80)), onPressed: () => Navigator.pop(context)),
            ])),
          if (_tip.isNotEmpty) Padding(padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text(_tip, style: const TextStyle(fontSize: 10, color: Color(0xFFFFB74D)))),
          Expanded(child: _loading
              ? const Center(child: CircularProgressIndicator())
              : SingleChildScrollView(padding: const EdgeInsets.symmetric(horizontal: 12), child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start, children: [
                    // 基础开关
                    Wrap(spacing: 8, runSpacing: 2, children: [
                      _check('✨ 首波全加光葫芦', _ctx['guang'] == true, (v) { _ctx['guang'] = v; _refresh(); }),
                      _check('🔧 智能换装', _ctx['smartEquipOn'] == true, (v) { _ctx['smartEquipOn'] = v; _refresh(); }),
                      _numBox('逢', _ctx['bossTail'], (s) {
                        final n = int.tryParse(s);
                        if (n != null && n >= 2 && n <= 9) {
                          _ctx['bossTail'] = n;
                          mj['tail'] = n;
                          _refresh();
                        }
                      }, width: 38),
                      const Text('波 BOSS', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                    ]),
                    const Divider(height: 12, color: Color(0x33FFFFFF)),
                    // 逢N波打磨
                    _check('🔮 逢N波自动打磨', mj['on'] == true, (v) { mj['on'] = v; _refresh(); }),
                    if (mj['on'] == true) Padding(padding: const EdgeInsets.only(left: 10, top: 4), child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Wrap(spacing: 6, runSpacing: 4, children: [
                          _numBox('起', mj['from'], (s) { mj['from'] = int.tryParse(s) ?? 49; _refresh(); }, width: 46),
                          _numBox('止', mj['to'], (s) { mj['to'] = int.tryParse(s) ?? 199; _refresh(); }, width: 46),
                          _numBox('每', mj['gap'], (s) { mj['gap'] = double.tryParse(s) ?? 5; _refresh(); }, width: 44, decimal: true),
                          _numBox('秒共', mj['times'], (s) { mj['times'] = int.tryParse(s) ?? 100; _refresh(); }, width: 46),
                          const Text('次魔精灵', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                        ]),
                        Row(children: [
                          const Text('精灵：', style: TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                          ...['魔精灵', '魂精灵'].where((s) => ballOpts.any((b) => b.contains(s))).map((s) =>
                            ChoiceChip(label: Text(s, style: const TextStyle(fontSize: 10)), selected: mj['sprite'] == s,
                              onSelected: (_) { mj['sprite'] = s; _refresh(); })),
                          if (ballOpts.any((b) => b.contains('魔精灵')) && ballOpts.any((b) => b.contains('魂精灵')))
                            Padding(padding: const EdgeInsets.only(left: 6),
                              child: _check('两者都要', mj['both'] == true, (v) { mj['both'] = v; _refresh(); })),
                        ]),
                      ])),
                    const Divider(height: 12, color: Color(0x33FFFFFF)),
                    // 手动规则
                    Row(children: [
                      const Text('手动规则', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A))),
                      const Spacer(),
                      TextButton.icon(onPressed: () {
                        final r = <String, dynamic>{'w': 199, 'type': 'card', 'off': cardOpts.isNotEmpty ? cardOpts.first : '', 'on': cardOpts.length > 1 ? cardOpts[1] : ''};
                        (_ctx['rules'] as List).add(r); _refresh(false);
                      }, icon: const Icon(Icons.add, size: 14), label: const Text('添加', style: TextStyle(fontSize: 11))),
                    ]),
                    ...List.generate(rules.length, (i) => _ruleRow(rules[i], i, cardOpts, ballOpts)),
                    const Divider(height: 12, color: Color(0x33FFFFFF)),
                    const Text('生成结果（与电脑版逐字一致）', style: TextStyle(fontSize: 11, color: Color(0xFF7CFC9B))),
                    Container(width: double.maxFinite, height: 180,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(color: const Color(0x66000000), borderRadius: BorderRadius.circular(8)),
                      child: SingleChildScrollView(child: SelectableText(_out,
                        style: const TextStyle(fontSize: 10.5, fontFamily: 'monospace', color: Color(0xFFE8EAF2), height: 1.5)))),
                  ]))),
          Padding(padding: const EdgeInsets.all(10), child: Row(children: [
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

  Widget _ruleRow(Map<String, dynamic> r, int i, List<String> cardOpts, List<String> ballOpts) {
    void edit([bool persist = true]) {
      _refresh(persist);
    }
    return Padding(padding: const EdgeInsets.only(bottom: 6), child: Wrap(spacing: 4, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
      _numBox('波', r['w'], (s) { r['w'] = int.tryParse(s) ?? 199; edit(); }, width: 48),
      DropdownButton<String>(value: (r['type'] as String?) ?? 'card', dropdownColor: const Color(0xFF1E1E3A),
        style: const TextStyle(fontSize: 10, color: Color(0xFFFFD24A)),
        items: const [
          DropdownMenuItem(value: 'card', child: Text('换卡')),
          DropdownMenuItem(value: 'equip', child: Text('换装')),
          DropdownMenuItem(value: 'ball', child: Text('扔球')),
          DropdownMenuItem(value: 'up', child: Text('上卡')),
          DropdownMenuItem(value: 'down', child: Text('下卡')),
        ],
        onChanged: (v) { r['type'] = v; edit(); }),
      if (r['type'] == 'equip')
        SizedBox(width: 62, child: TextField(controller: TextEditingController(text: (r['eq'] ?? '').toString()),
          style: const TextStyle(fontSize: 10, color: Color(0xFFE8EAF2)),
          decoration: const InputDecoration(isDense: true, contentPadding: EdgeInsets.symmetric(horizontal: 4, vertical: 4)),
          onChanged: (s) { r['eq'] = s; edit(); }))
      else if (r['type'] == 'ball') ...[
        _numBox('秒', r['gap'], (s) { r['gap'] = double.tryParse(s) ?? 5; edit(); }, width: 40, decimal: true),
        _numBox('次', r['times'], (s) { r['times'] = int.tryParse(s) ?? 8; edit(); }, width: 40),
        DropdownButton<String>(value: (r['ball'] as String?) ?? (ballOpts.isNotEmpty ? ballOpts.first : '魔精灵'),
          dropdownColor: const Color(0xFF1E1E3A), style: const TextStyle(fontSize: 10, color: Color(0xFFE8EAF2)),
          items: ballOpts.map((b) => DropdownMenuItem(value: b, child: Text(b))).toList(),
          onChanged: (v) { r['ball'] = v; edit(); }),
      ] else ...[
        if (r['type'] != 'up') DropdownButton<String>(value: (r['off'] as String?) ?? (cardOpts.isNotEmpty ? cardOpts.first : null),
          dropdownColor: const Color(0xFF1E1E3A), style: const TextStyle(fontSize: 10, color: Color(0xFFE8EAF2)),
          items: cardOpts.map((b) => DropdownMenuItem(value: b, child: Text(b, overflow: TextOverflow.ellipsis))).toList(),
          onChanged: (v) { r['off'] = v; edit(); }),
        if (r['type'] != 'down') DropdownButton<String>(value: (r['on'] as String?) ?? (cardOpts.length > 1 ? cardOpts[1] : null),
          dropdownColor: const Color(0xFF1E1E3A), style: const TextStyle(fontSize: 10, color: Color(0xFF7CFC9B)),
          items: cardOpts.map((b) => DropdownMenuItem(value: b, child: Text(b, overflow: TextOverflow.ellipsis))).toList(),
          onChanged: (v) { r['on'] = v; edit(); }),
      ],
      IconButton(icon: const Icon(Icons.delete_outline, size: 15, color: Color(0xFFFF8A80)),
        onPressed: () { (_ctx['rules'] as List).removeAt(i); edit(); }),
    ]));
  }
}
