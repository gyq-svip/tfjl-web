import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// 📄 项目脚本文件：查看/编辑当前项目挂载的 txtFiles（对齐 PC 端脚本管理）
/// 只显示"项目内自带"的脚本，不含老马文件夹的可导入文件。
class ScriptFilesPage extends StatefulWidget {
  final Map<String, dynamic> proj;
  final bool readOnly;              // 共享/云端模式只读
  final Future<void> Function() onSaved;   // 编辑后持久化
  final bool embedded;              // 嵌入 FloatingPanel 时不带自己的 Scaffold/AppBar

  const ScriptFilesPage({
    super.key,
    required this.proj,
    required this.onSaved,
    this.readOnly = false,
    this.embedded = false,
  });

  @override
  State<ScriptFilesPage> createState() => _ScriptFilesPageState();
}

class _ScriptFilesPageState extends State<ScriptFilesPage> {
  late List<Map<String, dynamic>> _files;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  void _reload() {
    final raw = widget.proj['txtFiles'];
    _files = (raw is List)
        ? raw.whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList()
        : <Map<String, dynamic>>[];
  }

  String _contentOf(Map<String, dynamic> f) =>
      (f['content'] ?? '').toString();

  Future<void> _openEditor(int idx) async {
    final f = _files[idx];
    final name = (f['name'] ?? '脚本.txt').toString();
    final ctrl = TextEditingController(text: _contentOf(f));
    final result = await Navigator.push<Map<String, dynamic>>(
      context,
      MaterialPageRoute(
        builder: (_) => _ScriptEditor(name: name, initial: ctrl.text, readOnly: widget.readOnly),
      ),
    );
    ctrl.dispose();
    if (result == null) return;
    if (mounted) {
      setState(() {
        _files[idx]['content'] = result['content'];
        if (result['name'] != null) _files[idx]['name'] = result['name'];
        widget.proj['txtFiles'] = _files;
      });
      await widget.onSaved();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('已保存脚本到项目'), duration: Duration(seconds: 2)));
      }
    }
  }

  Future<void> _addNew() async {
    final ctrl = TextEditingController();
    final nameCtrl = TextEditingController(text: '新脚本.txt');
    final result = await Navigator.push<Map<String, dynamic>>(
      context,
      MaterialPageRoute(
        builder: (_) => _ScriptEditor(
          name: nameCtrl.text,
          initial: '',
          readOnly: false,
          nameEditable: true,
          nameController: nameCtrl,
        ),
      ),
    );
    ctrl.dispose();
    nameCtrl.dispose();
    if (result == null) return;
    if (mounted) {
      setState(() {
        _files.add({'name': result['name'] ?? '新脚本.txt', 'content': result['content'] ?? ''});
        widget.proj['txtFiles'] = _files;
      });
      await widget.onSaved();
    }
  }

  Future<void> _delete(int idx) async {
    final name = (_files[idx]['name'] ?? '脚本').toString();
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('删除脚本'),
        content: Text('确定删除「$name」？此操作不可恢复。'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('删除', style: TextStyle(color: Colors.red))),
        ],
      ),
    );
    if (ok == true && mounted) {
      setState(() {
        _files.removeAt(idx);
        widget.proj['txtFiles'] = _files;
      });
      await widget.onSaved();
    }
  }

  @override
  Widget build(BuildContext context) {
    final body = _buildBody();
    if (widget.embedded) return body;
    return Scaffold(
      appBar: AppBar(
        title: Text('📄 项目脚本 · ${widget.proj['name'] ?? '未命名'}'),
        backgroundColor: const Color(0xFF15152A),
        actions: [
          if (!widget.readOnly)
            IconButton(icon: const Icon(Icons.add), tooltip: '新增脚本', onPressed: _addNew),
        ],
      ),
      body: body,
    );
  }

  Widget _buildBody() {
    return Stack(children: [
      Container(
        color: const Color(0xFF0E0E1C),
        child: _files.isEmpty
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.all(32),
                  child: Text('当前项目没有脚本文件。\n\n在 PC 端把脚本导入到项目后，同步过来即可在此查看。',
                      textAlign: TextAlign.center, style: TextStyle(color: Colors.white54, fontSize: 13)),
                ),
              )
            : ListView.builder(
                padding: const EdgeInsets.all(10),
                itemCount: _files.length,
                itemBuilder: (c, i) {
                  final f = _files[i];
                  final name = (f['name'] ?? '脚本.txt').toString();
                  final content = _contentOf(f);
                  return Card(
                    color: const Color(0xFF1E1E36),
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      leading: const Icon(Icons.description, color: Color(0xFF4fc3f7)),
                      title: Text(name, style: const TextStyle(color: Colors.white, fontSize: 13)),
                      subtitle: Text('${content.length} 字 · ${(content.length / 1024).toStringAsFixed(1)} KB',
                          style: const TextStyle(color: Colors.white38, fontSize: 11)),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          IconButton(
                            icon: const Icon(Icons.visibility, color: Color(0xFF7cfc9b)),
                            tooltip: '查看/编辑',
                            onPressed: () => _openEditor(i),
                          ),
                          if (!widget.readOnly)
                            IconButton(
                              icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
                              tooltip: '删除',
                              onPressed: () => _delete(i),
                            ),
                        ],
                      ),
                      onTap: () => _openEditor(i),
                    ),
                  );
                },
              ),
      ),
      // 嵌入式(悬浮面板)时右上角加新增按钮，替代原来 AppBar 的 + 
      if (widget.embedded && !widget.readOnly)
        Positioned(
          top: 4, right: 4,
          child: Material(
            color: Colors.transparent,
            child: IconButton(
              icon: const Icon(Icons.add, color: Color(0xFF7cfc9b)),
              tooltip: '新增脚本',
              onPressed: _addNew,
            ),
          ),
        ),
    ]);
  }
}

/// 脚本编辑器：查看 + 编辑（只读模式禁用保存）
class _ScriptEditor extends StatefulWidget {
  final String name;
  final String initial;
  final bool readOnly;
  final bool nameEditable;
  final TextEditingController? nameController;
  const _ScriptEditor({
    required this.name,
    required this.initial,
    required this.readOnly,
    this.nameEditable = false,
    this.nameController,
  });

  @override
  State<_ScriptEditor> createState() => _ScriptEditorState();
}

class _ScriptEditorState extends State<_ScriptEditor> {
  late TextEditingController _ctrl;
  late TextEditingController _nameCtrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.initial);
    _nameCtrl = widget.nameController ?? TextEditingController(text: widget.name);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    if (widget.nameController == null) _nameCtrl.dispose();
    super.dispose();
  }

  void _save() {
    Navigator.pop(context, {
      'name': _nameCtrl.text.trim().isEmpty ? '脚本.txt' : _nameCtrl.text.trim(),
      'content': _ctrl.text,
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.readOnly ? '📄 ${widget.name}（只读）' : '📄 编辑脚本'),
        backgroundColor: const Color(0xFF15152A),
        actions: [
          if (!widget.readOnly)
            TextButton.icon(
              onPressed: _save,
              icon: const Icon(Icons.save, color: Color(0xFF7cfc9b)),
              label: const Text('保存', style: TextStyle(color: Color(0xFF7cfc9b))),
            ),
        ],
      ),
      body: Column(children: [
        if (widget.nameEditable)
          Padding(
            padding: const EdgeInsets.all(10),
            child: TextField(
              controller: _nameCtrl,
              style: const TextStyle(color: Colors.white, fontSize: 14),
              decoration: const InputDecoration(
                labelText: '脚本文件名',
                labelStyle: TextStyle(color: Colors.white54),
                enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: Colors.white24)),
              ),
            ),
          ),
        Expanded(
          child: TextField(
            controller: _ctrl,
            readOnly: widget.readOnly,
            maxLines: null,
            expands: true,
            textAlignVertical: TextAlignVertical.top,
            style: const TextStyle(color: Color(0xFFE0E0E0), fontFamily: 'monospace', fontSize: 12),
            decoration: const InputDecoration(
              contentPadding: EdgeInsets.all(10),
              hintText: '脚本内容…',
              hintStyle: TextStyle(color: Colors.white24),
              border: InputBorder.none,
            ),
          ),
        ),
      ]),
    );
  }
}
