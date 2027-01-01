import 'package:flutter/material.dart';

import 'game_macro.dart';

/// ⚡ 一键连招宏管理弹层（NES / GBA / 街机各自一套，可添加任意多个宏）
/// [onAddToCanvas] 不为空时，每个宏行会显示「放到画布」按钮，直接添加一个宏键控件。
Future<MacroDef?> showGameMacroSheet(
  BuildContext context, {
  required String system,
  void Function(MacroDef def)? onAddToCanvas,
}) async {
  await MacroStore.instance.ensureLoaded(system);
  if (!context.mounted) return null;
  return showModalBottomSheet<MacroDef?>(
    context: context,
    backgroundColor: const Color(0xFF1A1A34),
    isScrollControlled: true,
    builder: (ctx) => SafeArea(
      child: _MacroManager(system: system, onAddToCanvas: onAddToCanvas),
    ),
  );
}

class _MacroManager extends StatefulWidget {
  const _MacroManager({required this.system, this.onAddToCanvas});
  final String system;
  final void Function(MacroDef def)? onAddToCanvas;

  @override
  State<_MacroManager> createState() => _MacroManagerState();
}

class _MacroManagerState extends State<_MacroManager> {
  List<MacroDef> get _items => MacroStore.instance.list(widget.system);

  String _label(String b) => macroButtonLabel(widget.system, b);

  Future<void> _edit([MacroDef? existing]) async {
    final def = existing?.copy() ?? MacroDef(
          id: MacroStore.instance.newId(),
          name: '宏${_items.length + 1}',
          steps: [MacroStep(op: MacroOp.down, button: 'a', delayMs: 0)],
        );
    final saved = await showModalBottomSheet<MacroDef>(
      context: context,
      backgroundColor: const Color(0xFF1A1A34),
      isScrollControlled: true,
      builder: (_) => _MacroEditor(system: widget.system, def: def),
    );
    if (saved != null && mounted) {
      await MacroStore.instance.save(widget.system, saved);
      setState(() {});
    }
  }

  @override
  Widget build(BuildContext context) {
    final title = {'nes': 'NES', 'gba': 'GBA', 'arcade': '街机'}[widget.system] ?? widget.system;
    return SizedBox(
      height: MediaQuery.of(context).size.height * 0.78,
      child: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 12, 10, 4),
          child: Row(children: [
            Text('⚡ 一键连招宏 · $title',
                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A))),
            const Spacer(),
            TextButton.icon(
              onPressed: () => _edit(),
              icon: const Icon(Icons.add, size: 16, color: Color(0xFF7CFC9B)),
              label: const Text('新建宏', style: TextStyle(fontSize: 12, color: Color(0xFF7CFC9B))),
            ),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 0, 14, 8),
          child: Text(
            '每个宏键可按设定顺序自动连招：先按什么 → 等几毫秒 → 再按什么。'
            '可添加任意多个宏键，分别绑定到不同连招；原有 C / Z 键行为不变。',
            style: const TextStyle(fontSize: 10.5, color: Color(0xFF9AA4B8), height: 1.4),
          ),
        ),
        Expanded(
          child: _items.isEmpty
              ? const Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text('还没有自定义宏\n点右上「新建宏」创建，再点「放到画布」添加宏键',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Color(0xFF9AA4B8), fontSize: 12, height: 1.6)),
                  ),
                )
              : ListView.separated(
                  itemCount: _items.length,
                  separatorBuilder: (_, __) => const Divider(height: 1, color: Colors.white12),
                  itemBuilder: (_, i) {
                    final d = _items[i];
                    return Padding(
                      padding: const EdgeInsets.fromLTRB(12, 6, 12, 6),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFFD24A),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(d.name, style: const TextStyle(
                                fontSize: 11.5, fontWeight: FontWeight.bold, color: Color(0xFF162033))),
                          ),
                          const SizedBox(width: 6),
                          Text('${d.steps.length} 步 · ${d.autoRelease ? '自动松开' : '按住保持'}',
                              style: const TextStyle(fontSize: 10, color: Color(0xFF9AA4B8))),
                          const Spacer(),
                          TextButton(
                            onPressed: () => _edit(d),
                            child: const Text('编辑', style: TextStyle(fontSize: 11.5, color: Color(0xFF4ECDC4))),
                          ),
                          TextButton(
                            onPressed: () async {
                              await MacroStore.instance.remove(widget.system, d.id);
                              if (mounted) setState(() {});
                            },
                            child: const Text('删除', style: TextStyle(fontSize: 11.5, color: Color(0xFFFF8A80))),
                          ),
                        ]),
                        const SizedBox(height: 3),
                        Text(d.summary(_label),
                            style: const TextStyle(fontSize: 10.5, color: Color(0xFFCFD6E6), height: 1.4)),
                        if (widget.onAddToCanvas != null)
                          Align(
                            alignment: Alignment.centerRight,
                            child: TextButton.icon(
                              onPressed: () {
                                Navigator.pop(context);
                                widget.onAddToCanvas?.call(d);
                              },
                              icon: const Icon(Icons.add_circle_outline, size: 15, color: Color(0xFF7CFC9B)),
                              label: const Text('放到画布',
                                  style: TextStyle(fontSize: 11.5, color: Color(0xFF7CFC9B))),
                            ),
                          ),
                      ]),
                    );
                  },
                ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 14, 10),
          child: SizedBox(
            width: double.infinity,
            child: TextButton(
              onPressed: () => Navigator.pop(context),
              style: TextButton.styleFrom(backgroundColor: const Color(0xFF2F80ED)),
              child: const Text('完成', style: TextStyle(color: Colors.white, fontSize: 13)),
            ),
          ),
        ),
      ]),
    );
  }
}

class _MacroEditor extends StatefulWidget {
  const _MacroEditor({required this.system, required this.def});
  final String system;
  final MacroDef def;

  @override
  State<_MacroEditor> createState() => _MacroEditorState();
}

class _MacroEditorState extends State<_MacroEditor> {
  late final TextEditingController _name = TextEditingController(text: widget.def.name);
  List<String> get _buttons => macroButtonsFor(widget.system);

  String _label(String b) => macroButtonLabel(widget.system, b);

  void _applyTemplate(String kind) {
    final s = widget.def.steps;
    s.clear();
    if (kind == 'ab') {
      s.add(MacroStep(op: MacroOp.down, button: 'a', delayMs: 0));
      s.add(MacroStep(op: MacroOp.down, button: 'b', delayMs: 0));
    } else if (kind == 'seq') {
      s.add(MacroStep(op: MacroOp.down, button: 'a', delayMs: 0));
      s.add(MacroStep(op: MacroOp.up, button: 'a', delayMs: 30));
      s.add(MacroStep(op: MacroOp.down, button: 'b', delayMs: 30));
      s.add(MacroStep(op: MacroOp.up, button: 'b', delayMs: 50));
    } else if (kind == 'triple') {
      for (int i = 0; i < 3; i++) {
        s.add(MacroStep(op: MacroOp.down, button: 'a', delayMs: i == 0 ? 0 : 60));
        s.add(MacroStep(op: MacroOp.up, button: 'a', delayMs: 30));
      }
    } else if (kind == 'turbo') {
      s.add(MacroStep(op: MacroOp.turboOn, button: 'a', delayMs: 0));
      s.add(MacroStep(op: MacroOp.turboOff, button: 'a', delayMs: 300));
    } else if (kind == 'jump_fire') {
      // 按住宏键：A 跳一下 + B 一直连发；松开宏键全部停止，再按住重新触发
      s.add(MacroStep(op: MacroOp.tap, button: 'a', delayMs: 0));
      s.add(MacroStep(op: MacroOp.turboOn, button: 'b', delayMs: 0));
      widget.def.autoRelease = false;
    }
    setState(() {});
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
      children: [
        Row(children: [
          const Text('⚡ 编辑连招宏', style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFFFFD24A))),
          const Spacer(),
          TextButton(onPressed: () => Navigator.pop(context),
              child: const Text('取消', style: TextStyle(fontSize: 12, color: Color(0xFF9AA4B8)))),
        ]),
        const SizedBox(height: 8),
        TextField(
          controller: _name,
          maxLength: 8,
          decoration: const InputDecoration(
            labelText: '宏键名称（显示在按钮上）',
            labelStyle: TextStyle(color: Color(0xFF9AA4B8), fontSize: 12),
            enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: Colors.white24)),
          ),
          style: const TextStyle(color: Colors.white, fontSize: 14),
        ),
        const SizedBox(height: 8),
        Row(children: [
          const Expanded(
            child: Text('执行完自动松开按键（关：按住宏键期间保持，松开时释放）',
                style: TextStyle(fontSize: 10.5, color: Color(0xFF9AA4B8))),
          ),
          Switch(
            value: widget.def.autoRelease,
            onChanged: (v) => setState(() => widget.def.autoRelease = v),
            activeColor: const Color(0xFF4ECDC4),
          ),
        ]),
        const SizedBox(height: 4),
        const Text('快捷模板', style: TextStyle(fontSize: 11.5, color: Color(0xFF7CFC9B))),
        const SizedBox(height: 6),
        Wrap(spacing: 6, runSpacing: 6, children: [
          _tpl('A+B 同按', 'ab'),
          _tpl('A→30ms→B', 'seq'),
          _tpl('连打 A×3', 'triple'),
          _tpl('A 连发 300ms', 'turbo'),
          _tpl('跳一下+一直连发（按住）', 'jump_fire'),
        ]),
        const SizedBox(height: 10),
        Row(children: [
          const Text('执行步骤（按顺序，delay 是这一步之前的等待毫秒）',
              style: TextStyle(fontSize: 11.5, color: Color(0xFFCFD6E6))),
          const Spacer(),
          TextButton.icon(
            onPressed: () => setState(() => widget.def.steps
                .add(MacroStep(op: MacroOp.down, button: _buttons.first, delayMs: 0))),
            icon: const Icon(Icons.add, size: 15, color: Color(0xFF7CFC9B)),
            label: const Text('加一步', style: TextStyle(fontSize: 11.5, color: Color(0xFF7CFC9B))),
          ),
        ]),
        ...List.generate(widget.def.steps.length, (i) {
          final s = widget.def.steps[i];
          return Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.fromLTRB(8, 6, 6, 6),
            decoration: BoxDecoration(
              color: const Color(0xFF242642),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Row(children: [
              Text('${i + 1}', style: const TextStyle(fontSize: 11, color: Color(0xFFFFD24A))),
              const SizedBox(width: 4),
              SizedBox(
                width: 68,
                child: TextField(
                  keyboardType: TextInputType.number,
                  controller: TextEditingController(text: '${s.delayMs}'),
                  onChanged: (v) => s.delayMs = (int.tryParse(v) ?? 0).clamp(0, 3000),
                  decoration: const InputDecoration(
                    isDense: true,
                    contentPadding: EdgeInsets.symmetric(horizontal: 5, vertical: 4),
                    border: OutlineInputBorder(),
                    labelText: 'ms',
                    labelStyle: TextStyle(fontSize: 9),
                  ),
                  style: const TextStyle(fontSize: 11, color: Colors.white),
                ),
              ),
              const SizedBox(width: 4),
              DropdownButton<MacroOp>(
                value: s.op,
                dropdownColor: const Color(0xFF242642),
                style: const TextStyle(fontSize: 10.5, color: Colors.white),
                underline: const SizedBox(),
                onChanged: (v) => setState(() => s.op = v!),
                items: MacroOp.values.map((o) => DropdownMenuItem(
                  value: o,
                  child: Text(o.label.replaceAll('（按下后 40ms 松开）', '')
                      .replaceAll('（按住连打）', '')),
                )).toList(),
              ),
              const SizedBox(width: 4),
              DropdownButton<String>(
                value: _buttons.contains(s.button) ? s.button : _buttons.first,
                dropdownColor: const Color(0xFF242642),
                style: const TextStyle(fontSize: 10.5, color: Color(0xFF4ECDC4)),
                underline: const SizedBox(),
                onChanged: (v) => setState(() => s.button = v!),
                items: _buttons.map((b) => DropdownMenuItem(
                  value: b,
                  child: Text(_label(b)),
                )).toList(),
              ),
              const Spacer(),
              IconButton(
                icon: const Icon(Icons.arrow_upward, size: 14, color: Colors.white54),
                onPressed: i == 0 ? null : () => setState(() {
                  final t = widget.def.steps.removeAt(i);
                  widget.def.steps.insert(i - 1, t);
                }),
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(),
              ),
              const SizedBox(width: 4),
              IconButton(
                icon: const Icon(Icons.close, size: 15, color: Color(0xFFFF8A80)),
                onPressed: () => setState(() => widget.def.steps.removeAt(i)),
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(),
              ),
            ]),
          );
        }),
        const SizedBox(height: 8),
        SizedBox(
          width: double.infinity,
          child: TextButton(
            onPressed: () {
              widget.def.name = _name.text.trim().isEmpty ? '自定义宏' : _name.text.trim();
              Navigator.pop(context, widget.def);
            },
            style: TextButton.styleFrom(backgroundColor: const Color(0xFF2F80ED)),
            child: const Text('保存宏', style: TextStyle(color: Colors.white, fontSize: 13)),
          ),
        ),
      ],
    );
  }

  Widget _tpl(String label, String kind) => ActionChip(
        label: Text(label, style: const TextStyle(fontSize: 10.5, color: Color(0xFFFFD24A))),
        backgroundColor: const Color(0xFF2A2A4A),
        onPressed: () => _applyTemplate(kind),
      );
}
