import 'package:flutter/material.dart';
import 'boss_red.dart';

/// 🛡️ Boss 减伤参考视图（手机端只读）—— 移植自网页计算器的 Boss减伤 tab。
/// 数据来自云端共享 Gist（管理员在网页后台维护），点波次格子看详细减伤信息。
class BossRedSheet extends StatefulWidget {
  final VoidCallback onBack;
  const BossRedSheet({super.key, required this.onBack});
  @override
  State<BossRedSheet> createState() => _BossRedSheetState();
}

class _BossRedSheetState extends State<BossRedSheet> {
  final _boss = BossRedSystem();
  String _section = '寒冰';
  String? _deepBoss;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool force = false}) async {
    setState(() => _loading = true);
    await _boss.load(force: force);
    if (mounted) setState(() => _loading = false);
  }

  void _pickSection(String s) {
    setState(() {
      _section = s;
      if (s == '深海') _deepBoss ??= (_boss.deepBosses.isNotEmpty ? _boss.deepBosses.first : null);
    });
  }

  void _showWave(int wave) {
    final info = _boss.info(_section, wave, boss: _section == '深海' ? _deepBoss : null);
    final title = (_section == '深海' && _deepBoss != null ? '$_deepBoss · ' : '') + '$wave 波';
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1e293b),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        title: Text(title, style: const TextStyle(color: Color(0xFFFFD24A), fontSize: 15)),
        content: SingleChildScrollView(
          child: SelectableText(
            info.isEmpty ? '（暂无数据，管理员可在网页后台添加）' : info,
            style: const TextStyle(color: Colors.white, fontSize: 12.5, height: 1.6),
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('关闭'))],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDeep = _section == '深海';
    final wm = _boss.maxWave(_section, boss: isDeep ? _deepBoss : null);
    final waves = _boss.waves(_section, boss: isDeep ? _deepBoss : null);
    return Column(children: [
      // 顶部：返回 + 刷新
      Padding(padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: Row(children: [
          GestureDetector(onTap: widget.onBack,
            child: const Text('← 返回', style: TextStyle(color: Color(0xFF4FC3F7), fontSize: 11))),
          const SizedBox(width: 6),
          const Text('🛡️ Boss减伤', style: TextStyle(color: Color(0xFFFFD24A), fontSize: 12, fontWeight: FontWeight.bold)),
          const Spacer(),
          GestureDetector(onTap: () => _load(force: true),
            child: const Text('🔄 刷新', style: TextStyle(color: Color(0xFF4ECDC4), fontSize: 10.5))),
        ])),
      if (_loading)
        const Expanded(child: Center(child: CircularProgressIndicator(color: Color(0xFF4CAF50))))
      else if (_boss.error.isNotEmpty && !_boss.hasData)
        Expanded(child: Center(child: Text(_boss.error, style: const TextStyle(color: Colors.white54, fontSize: 12))))
      else ...[
        // 4 大区 tab
        Padding(padding: const EdgeInsets.symmetric(horizontal: 8),
          child: Row(children: [
            for (final s in BossRedSystem.sections)
              Expanded(child: GestureDetector(onTap: () => _pickSection(s),
                child: Container(margin: const EdgeInsets.only(right: 3),
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: _section == s ? const Color(0xFF4CAF50) : Colors.white.withAlpha(30),
                    borderRadius: BorderRadius.circular(6)),
                  child: Text(s, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.bold,
                      color: _section == s ? Colors.white : Colors.white60))))),
          ])),
        const SizedBox(height: 6),
        // 深海 Boss 选择
        if (isDeep && _boss.deepBosses.isNotEmpty)
          SingleChildScrollView(scrollDirection: Axis.horizontal,
            child: Row(children: [
              for (final b in _boss.deepBosses)
                GestureDetector(onTap: () => setState(() => _deepBoss = b),
                  child: Container(margin: const EdgeInsets.only(right: 4),
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                    decoration: BoxDecoration(
                      color: _deepBoss == b ? const Color(0xFF2BB3A3) : Colors.white.withAlpha(25),
                      borderRadius: BorderRadius.circular(10)),
                    child: Text(b, style: TextStyle(fontSize: 10,
                        color: _deepBoss == b ? const Color(0xFF07231F) : Colors.white70)))),
            ])),
        if (isDeep && _boss.deepBosses.isEmpty)
          const Padding(padding: EdgeInsets.all(16),
            child: Text('暂无 Boss，请在网页后台添加', style: TextStyle(color: Colors.white38, fontSize: 11))),
        // 波次格子
        Expanded(child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          child: Wrap(spacing: 5, runSpacing: 5, children: [
            for (int w = 10; w <= wm; w += 10)
              GestureDetector(
                onTap: () => _showWave(w),
                child: Container(
                  width: 52, padding: const EdgeInsets.symmetric(vertical: 7),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: (waves[w.toString()] != null) ? const Color(0x33FFD24A) : Colors.white.withAlpha(12),
                    borderRadius: BorderRadius.circular(6),
                    border: Border.all(color: (waves[w.toString()] != null)
                        ? const Color(0x88FFD24A) : Colors.white.withAlpha(20))),
                  child: Text('$w波', style: TextStyle(fontSize: 10,
                      fontWeight: (waves[w.toString()] != null) ? FontWeight.bold : FontWeight.normal,
                      color: (waves[w.toString()] != null) ? const Color(0xFFFFD24A) : Colors.white38)),
                ),
              ),
          ]),
        )),
      ],
    ]);
  }
}
