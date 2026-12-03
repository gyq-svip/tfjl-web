import 'package:flutter/material.dart';
import 'activity_calc.dart';
import 'boss_red_sheet.dart';

/// 活动计算器面板（手机端只读：商品从管理后台读取，按规则算最优购买）
/// 商品支持多选、每个可选数量（买2个3个都行）
class CalcSheet extends StatefulWidget {
  final ActivityCalc calc;
  const CalcSheet({super.key, required this.calc});
  @override
  State<CalcSheet> createState() => _CalcSheetState();
}

class _CalcSheetState extends State<CalcSheet> {
  int tabIdx = 0;
  bool showBossRed = false;   // 🔴 2026-12-03 Boss减伤视图开关（云端只读）
  final _ownedCtrl = TextEditingController(text: '0');
  final _daysCtrl = TextEditingController(text: '21');
  bool buyZhanLing = false;
  Map<String, dynamic>? _result;
  // 选中道具 → 数量
  final Map<String, int> _selected = {};
  // 手动输入的目标材料（没选道具时用）
  final _manualTargetCtrl = TextEditingController();
  // 火麒麟许愿：当前难度
  String wishDiff = '噩梦';

  List<Map<String, dynamic>> get tabs => widget.calc.tabs;
  Map<String, dynamic> get cur => tabs[tabIdx.clamp(0, tabs.length - 1)];
  bool get isWish => (cur['id'] as String?) == 'wish';

  int get selectedTotal {
    var sum = 0;
    for (final e in _selected.entries) {
      final cost = _itemCost(e.key);
      sum += cost * e.value;
    }
    return sum;
  }

  int _itemCost(String name) {
    final items = (cur['items'] as List?) ?? [];
    for (final it in items) {
      if ((it as Map)['name']?.toString() == name) return int.tryParse(it['cost']?.toString() ?? '') ?? 0;
    }
    return 0;
  }

  void _calc() {
    final fromItems = selectedTotal;
    final manual = int.tryParse(_manualTargetCtrl.text) ?? 0;
    final target = fromItems > 0 ? fromItems : manual;
    final owned = int.tryParse(_ownedCtrl.text) ?? 0;
    final days = int.tryParse(_daysCtrl.text) ?? (cur['days'] as int? ?? 21);
    if (target <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('请先选道具（可多选/改数量）或输入目标材料数')));
      return;
    }
    if (isWish) {
      final params = (cur['params'] is Map)
          ? Map<String, dynamic>.from(cur['params'] as Map)
          : <String, dynamic>{};
      final r = ActivityCalc.wishCalc(target: target, owned: owned, days: days,
          diffName: wishDiff, buyPass: buyZhanLing, params: params);
      setState(() => _result = r);
      return;
    }
    final need = ActivityCalc.calcNeed(target: target, owned: owned, days: days, daily: 32, buyZhanLing: buyZhanLing);
    final plan = ActivityCalc.optimalPurchase(need['need']!, days);
    setState(() => _result = {...need, ...plan, 'target': target});
  }

  void _switchTab(int i) {
    setState(() {
      tabIdx = i;
      _daysCtrl.text = '${tabs[i]['days'] ?? 21}';
      _selected.clear();
      _result = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    // 🔴 2026-12-03 Boss减伤视图（云端只读，PC 计算器同款移植）
    if (showBossRed) return BossRedSheet(onBack: () => setState(() => showBossRed = false));
    final items = (cur['items'] as List?) ?? [];
    return Column(children: [
      // 活动 tab
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: SingleChildScrollView(scrollDirection: Axis.horizontal, child: Row(children: [
          for (var i = 0; i < tabs.length; i++)
            GestureDetector(onTap: () => _switchTab(i),
              child: Container(margin: EdgeInsets.only(left: i > 0 ? 4 : 0),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(color: tabIdx == i ? const Color(0xFF4CAF50) : Colors.white.withAlpha(35),
                    borderRadius: BorderRadius.circular(6)),
                child: Text('${tabs[i]['icon'] ?? ''} ${tabs[i]['name'] ?? ''}',
                    style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.bold,
                        color: tabIdx == i ? Colors.white : Colors.white60)))),
          // 🔴 2026-12-03 Boss减伤入口（云端 Gist 只读，与 PC 计算器同款）
          GestureDetector(onTap: () => setState(() => showBossRed = true),
            child: Container(margin: const EdgeInsets.only(left: 4),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(color: const Color(0xFF2E7D32), borderRadius: BorderRadius.circular(6)),
              child: const Text('🛡️ Boss减伤',
                  style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.bold, color: Colors.white)))),
        ])),
      ),
      // 商品列表（多选：点一下选中+1，再点右侧 +/- 改数量）
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8),
        child: Row(children: [
          Text('🛒 商品（后台配置，点选可多选）：', style: TextStyle(fontSize: 10, color: Color(0xFFFFD24A))),
          const Spacer(),
          if (_selected.isNotEmpty)
            GestureDetector(onTap: () => setState(() { _selected.clear(); _result = null; }),
              child: const Text('清空选择', style: TextStyle(fontSize: 9.5, color: Color(0xFFFF8A80)))),
        ])),
      SizedBox(height: 130, child: ListView.builder(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        itemCount: items.length,
        itemBuilder: (_, i) {
          final it = items[i] as Map;
          final name = (it['name'] ?? '').toString();
          final cost = int.tryParse(it['cost']?.toString() ?? '') ?? 0;
          final qty = _selected[name] ?? 0;
          return Padding(padding: const EdgeInsets.symmetric(vertical: 2),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
              decoration: BoxDecoration(
                color: qty > 0 ? const Color(0x224CAF50) : Colors.transparent,
                borderRadius: BorderRadius.circular(6),
                border: qty > 0 ? Border.all(color: const Color(0x664CAF50)) : null,
              ),
              child: Row(children: [
                GestureDetector(
                  onTap: () => setState(() {
                    if (qty > 0) _selected.remove(name); else _selected[name] = 1;
                    _result = null;
                  }),
                  child: Icon(qty > 0 ? Icons.check_circle : Icons.radio_button_unchecked,
                      size: 15, color: qty > 0 ? const Color(0xFF4CAF50) : Colors.white38),
                ),
                const SizedBox(width: 5),
                Expanded(child: GestureDetector(
                  onTap: () => setState(() { _selected[name] = qty > 0 ? qty : 1; _result = null; }),
                  child: Text(name, style: TextStyle(fontSize: 10.5, color: qty > 0 ? Colors.white : Colors.white70),
                      overflow: TextOverflow.ellipsis))),
                Text('$cost', style: const TextStyle(fontSize: 10, color: Color(0xFF4ECDC4))),
                if (qty > 0) ...[
                  const SizedBox(width: 4),
                  GestureDetector(onTap: () => setState(() {
                    if (qty <= 1) _selected.remove(name); else _selected[name] = qty - 1;
                    _result = null;
                  }), child: const Icon(Icons.remove_circle_outline, size: 17, color: Color(0xFFFF8A80))),
                  Container(width: 20, alignment: Alignment.center,
                    child: Text('$qty', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A)))),
                  GestureDetector(onTap: () => setState(() {
                    if (qty >= 99) return;
                    _selected[name] = qty + 1;
                    _result = null;
                  }), child: const Icon(Icons.add_circle_outline, size: 17, color: Color(0xFF7CFC9B))),
                ],
              ]),
            ),
          );
        },
      )),
      // 已选合计 + 手动输入 + 已有/天数
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: Row(children: [
        Text('已选合计：$selectedTotal', style: const TextStyle(fontSize: 10.5, color: Color(0xFF4ECDC4), fontWeight: FontWeight.bold)),
        const Spacer(),
        SizedBox(width: 90, height: 32, child: TextField(controller: _manualTargetCtrl,
          keyboardType: TextInputType.number, style: const TextStyle(fontSize: 10.5, color: Colors.white),
          decoration: const InputDecoration(labelText: '或手动目标', labelStyle: TextStyle(fontSize: 8.5, color: Colors.white54),
            isDense: true, border: OutlineInputBorder()),
          onChanged: (_) => setState(() {}))),
      ])),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), child: Row(children: [
        Expanded(child: SizedBox(height: 32, child: TextField(controller: _ownedCtrl,
          keyboardType: TextInputType.number, style: const TextStyle(fontSize: 10.5, color: Colors.white),
          decoration: InputDecoration(labelText: isWish ? '已有道具(个)' : '已有材料', labelStyle: const TextStyle(fontSize: 8.5, color: Colors.white54),
            isDense: true, border: const OutlineInputBorder())))),
        const SizedBox(width: 4),
        Expanded(child: SizedBox(height: 32, child: TextField(controller: _daysCtrl,
          keyboardType: TextInputType.number, style: const TextStyle(fontSize: 10.5, color: Colors.white),
          decoration: const InputDecoration(labelText: '剩余天数', labelStyle: TextStyle(fontSize: 8.5, color: Colors.white54),
            isDense: true, border: OutlineInputBorder())))),
      ])),
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3), child: Row(children: [
        if (isWish) ...[
          Expanded(child: SingleChildScrollView(scrollDirection: Axis.horizontal, child: Row(children: [
            for (final d in const ['简单', '普通', '困难', '噩梦'])
              GestureDetector(onTap: () => setState(() { wishDiff = d; _result = null; }),
                child: Container(margin: const EdgeInsets.only(right: 4),
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                  decoration: BoxDecoration(color: wishDiff == d ? const Color(0xFF4CAF50) : Colors.white.withAlpha(30),
                      borderRadius: BorderRadius.circular(5)),
                  child: Text(d, style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.bold,
                      color: wishDiff == d ? Colors.white : Colors.white60)))),
          ]))),
          Row(children: [
            Checkbox(value: buyZhanLing, onChanged: (v) => setState(() => buyZhanLing = v ?? false),
                activeColor: const Color(0xFF4CAF50), materialTapTargetSize: MaterialTapTargetSize.shrinkWrap),
            const Text('通行证', style: TextStyle(fontSize: 9, color: Colors.white70)),
          ]),
        ] else ...[
          Row(children: [
            Checkbox(value: buyZhanLing, onChanged: (v) => setState(() => buyZhanLing = v ?? false), activeColor: const Color(0xFF4CAF50)),
            const Text('买战令(98元/200材料)', style: TextStyle(fontSize: 9.5, color: Colors.white70)),
          ]),
        ],
        GestureDetector(onTap: _calc, child: Container(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
          decoration: BoxDecoration(color: const Color(0xFF4CAF50), borderRadius: BorderRadius.circular(8)),
          child: const Text('🧮 计算', style: TextStyle(fontSize: 11, fontWeight: FontWeight.bold, color: Colors.white)))),
      ])),
      // 结果
      Expanded(child: Container(
        margin: const EdgeInsets.fromLTRB(8, 0, 8, 8), padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: Colors.black.withAlpha(50), borderRadius: BorderRadius.circular(8)),
        child: _result == null
            ? const Center(child: Text('点选商品（可多选/改数量）后点「计算」', style: TextStyle(fontSize: 10, color: Colors.white38)))
            : SingleChildScrollView(child: _resultView()),
      )),
    ]);
  }

  Widget _wishResultView(Map<String, dynamic> r) {
    final plan = (r['plan'] as Map?) ?? {};
    final needDraws = r['needDraws'] ?? 0;
    final freeDraws = r['freeDraws'] ?? 0;
    final passDraw = r['passDraw'] ?? 0;
    final ownedDraws = r['ownedDraws'] ?? 0;
    final left = r['left'] ?? 0;
    final cost = r['cost'] ?? 0;
    final perDay = r['perDayDraw'] ?? 0;
    final diffName = r['diffName'] ?? '';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('🎯 目标道具：${r['target']} 个 · 理论最少 $needDraws 抽',
          style: const TextStyle(fontSize: 11, color: Color(0xFF4ECDC4), fontWeight: FontWeight.bold)),
      const SizedBox(height: 3),
      Text('⚔️ 难度「$diffName」：每天 $perDay 抽；免费 $freeDraws 抽'
          '${passDraw > 0 ? " + 通行证 $passDraw" : ""}${ownedDraws > 0 ? " + 已有 $ownedDraws" : ""}',
          style: const TextStyle(fontSize: 10, color: Colors.white70)),
      const SizedBox(height: 3),
      Text('还差 $left 抽', style: const TextStyle(fontSize: 10.5, color: Color(0xFFFF8A80))),
      const SizedBox(height: 6),
      Text('💰 最低花费：¥$cost 起', style: const TextStyle(fontSize: 12, color: Color(0xFFFFD24A), fontWeight: FontWeight.bold)),
      const SizedBox(height: 4),
      for (final e in plan.entries)
        if ((e.value as int) > 0)
          Padding(padding: const EdgeInsets.symmetric(vertical: 1),
            child: Text('  · ${e.key} × ${e.value}', style: const TextStyle(fontSize: 11, color: Colors.white))),
      const SizedBox(height: 8),
      const Text('⚠️ 不是保底：抽到其他皮肤/战车会清零兑换进度，实际可能更高；运气好一次抽中最省。',
          style: TextStyle(fontSize: 9.5, color: Color(0xFFFFB3B3), height: 1.5)),
    ]);
  }

  Widget _resultView() {
    final r = _result!;
    if (r['isWish'] == true) return _wishResultView(r);
    final plan = (r['plan'] as Map?) ?? {};
    final cost = r['cost'] ?? 0;
    final need = r['need'] ?? 0;
    final totalMat = r['totalMat'] ?? 0;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('🎯 目标材料：${r['target']} · 还需：$need（免费 ${r['totalFree']}）',
          style: const TextStyle(fontSize: 11, color: Color(0xFF4ECDC4), fontWeight: FontWeight.bold)),
      const SizedBox(height: 6),
      Text('💰 最优购买（总 ¥$cost）：', style: const TextStyle(fontSize: 11, color: Color(0xFFFFD24A), fontWeight: FontWeight.bold)),
      const SizedBox(height: 4),
      for (final e in plan.entries)
        if ((e.value as int) > 0)
          Padding(padding: const EdgeInsets.symmetric(vertical: 2),
            child: Text('  · ${e.key} × ${e.value}', style: const TextStyle(fontSize: 11.5, color: Colors.white))),
      const SizedBox(height: 8),
      Text('共获得 $totalMat 材料（${totalMat >= need ? '目标已达成 ✓' : '未达标 ✗'}）',
          style: TextStyle(fontSize: 10.5, color: totalMat >= need ? Colors.greenAccent : Colors.orangeAccent)),
      if ((r['zhanLingCost'] ?? 0) > 0)
        Text('另：战令 ¥${r['zhanLingCost']}', style: const TextStyle(fontSize: 10, color: Colors.white54)),
    ]);
  }
}
