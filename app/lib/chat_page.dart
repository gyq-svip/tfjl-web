import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Clipboard, ClipboardData;
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'data_store.dart';
import 'import_util.dart';
import 'ui_alpha.dart';
import 'telemetry.dart';

/// 需求墙移植版——底部导航「聊天」页。
///
/// 数据与网页需求墙同源：room_index.json.messages 指向消息 Gist，
/// 文件 messages.json = {"messages":[...]}。帖子字段与网页一致：
///   {id, content, author, time, scriptUrl, shareType, category, isEncrypted,
///    likes, dislikes, copyCount, comments:[{author,text,time}]}
/// 第一版功能：看消息/分类筛选、发帖、点赞/踩、评论、复制、脚本/阵容链接识别与导入提示。
/// 密码加密分享、贡献榜、拍卖快讯留后续（依赖网页的 PBKDF2/AES 实现，非对称逻辑重）。
class ChatPage extends StatefulWidget {
  const ChatPage({super.key});
  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  static const masterGist = 'a32a0628bd9275f3a4922cd12cf298c9';
  static const fallbackMsgGist = 'b02794a8d5c43874b76286185f7b1f7f';
  static const _cacheKey = 'chat_wall_cache_v1';
  static const _readKey = 'chat_wall_read_keys';

  List<Map<String, dynamic>> _msgs = [];
  Set<String> _read = {};
  bool _loading = true;
  String? _err;
  String _filter = '全部';
  final _input = TextEditingController();
  String _nick = '';
  String? _wallGid;
  String? _wallFile;
  final ScrollController _scroll = ScrollController();
  bool _emojiOpen = false;

  @override
  void initState() {
    super.initState();
    Telemetry.I.enterPage('chat');
    _init();
  }

  Future<void> _init() async {
    final prefs = await SharedPreferences.getInstance();
    _nick = prefs.getString('TFJL_UserName') ?? '';
    _read = (jsonDecode(prefs.getString(_readKey) ?? '[]') as List).map((e) => e.toString()).toSet();
    final cached = prefs.getString(_cacheKey);
    if (cached != null && cached.isNotEmpty) {
      try { _msgs = (jsonDecode(cached) as List).cast<Map<String, dynamic>>(); } catch (_) {}
    }
    if (mounted) setState(() => _loading = _msgs.isEmpty);
    await _refresh();
  }

  Future<void> _saveCache() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_cacheKey, jsonEncode(_msgs));
  }

  /// 当前活跃需求墙消息 Gist（room_index.messages 常是死链，靠自动备份撑）。
  /// 返回 {gid, fileName}：主 Gist 用 messages.json；备份 Gist 用 content_messages_*.json。
  Future<Map<String, String>?> _resolveWallGist() async {
    String? gid;
    final idxTxt = await GistClient.readFileApiFirst(masterGist, 'room_index.json');
    if (idxTxt != null) {
      try { gid = (jsonDecode(idxTxt) as Map<String, dynamic>)['messages']?.toString(); } catch (_) {}
    }
    // 主 Gist 优先试 messages.json
    if (gid != null && gid.isNotEmpty) {
      final t = await GistClient.readFileApiFirst(gid, 'messages.json');
      if (t != null && t.isNotEmpty) return {'gid': gid, 'file': 'messages.json'};
    }
    // 死链/无文件：退回最近的自动备份 Gist（列表第一个 = 最新）
    try {
      final tok = await GistClient.fetchToken();
      final r = await http.get(
        Uri.parse('https://api.github.com/gists?per_page=30'),
        headers: {'User-Agent': 'TFJL-App', 'Accept': 'application/vnd.github+json',
          if (tok.isNotEmpty) 'Authorization': 'token $tok'}).timeout(const Duration(seconds: 20));
      if (r.statusCode == 200) {
        final list = jsonDecode(r.body) as List;
        for (final g in list) {
          final gm = g as Map<String, dynamic>;
          final files = (gm['files'] as Map?)?.keys.map((k) => k.toString()).toList() ?? [];
          final msgFile = files.firstWhere(
            (f) => f.startsWith('content_messages_') && f.endsWith('.json'),
            orElse: () => files.contains('messages.json') ? 'messages.json' : '');
          if (msgFile.isNotEmpty) return {'gid': gm['id'].toString(), 'file': msgFile};
        }
      }
    } catch (_) {}
    return null;
  }

  /// 读消息：主 Gist → 自动备份 Gist → 本地缓存。
  Future<void> _refresh() async {
    try {
      final resolved = await _resolveWallGist();
      if (resolved == null) throw '未找到可用的需求墙数据源';
      _wallGid = resolved['gid'];
      _wallFile = resolved['file'];
      final txt = await GistClient.readFileApiFirst(_wallGid!, _wallFile!);
      if (txt == null || txt.isEmpty) throw '消息数据源暂不可读';
      final obj = jsonDecode(txt);
      final list = (obj is Map ? obj['messages'] : obj) as List? ?? [];
      setState(() {
        _msgs = list.whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();
        _loading = false;
        _err = null;
      });
      _scrollToBottom();
      await _saveCache();
    } catch (e) {
      setState(() {
        _loading = false;
        _err = e.toString();
        if (_msgs.isEmpty) _msgs = [];
      });
    }
  }

  List<Map<String, dynamic>> get _visible {
    List<Map<String, dynamic>> list;
    if (_filter == '全部') list = _msgs;
    else if (_filter == '我发的') list = _msgs.where((m) => (m['author'] ?? '') == _nick).toList();
    else if (_filter == '脚本/阵容') list = _msgs.where((m) => (m['scriptUrl'] != null) || (m['shareType'] != null)).toList();
    else list = _msgs;
    // 聊天习惯：时间正序——最早的在上面，最新的在最下面
    final sorted = List<Map<String, dynamic>>.from(list)
      ..sort((a, b) => ((a['time'] as num?) ?? 0).compareTo((b['time'] as num?) ?? 0));
    return sorted;
  }

  /// 进页面/刷新后滚到底部看最新消息
  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.jumpTo(_scroll.position.maxScrollExtent);
    });
  }

  String _keyOf(Map<String, dynamic> m) =>
      '${m['time'] ?? 0}_${m['author'] ?? ''}_${(m['content'] ?? '').toString().substring(0, (m['content'] ?? '').toString().length.clamp(0, 30))}';

  Future<void> _post() async {
    final text = _input.text.trim();
    if (text.isEmpty) return;
    if (_nick.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('请先在设置页注册昵称')));
      return;
    }
    final msg = <String, dynamic>{
      'id': '${DateTime.now().millisecondsSinceEpoch}_${_nick}',
      'content': text,
      'author': _nick,
      'time': DateTime.now().millisecondsSinceEpoch,
      'scriptUrl': null,
      'likes': 0,
      'dislikes': 0,
      'copyCount': 0,
      'comments': [],
    };
    // 合并写回：读最新 → 头部插入 → PATCH（与网页 doPostMessage 同思路）
    try {
      final resolved = await _resolveWallGist();
      final gid = resolved?['gid'] ?? _wallGid ?? fallbackMsgGist;
      final file = resolved?['file'] ?? _wallFile ?? 'messages.json';
      final arr = List<Map<String, dynamic>>.from(_msgs);
      arr.insert(0, msg);
      while (arr.length > 5000) arr.removeLast();
      final ok = await GistClient.writeFile(gid, file, jsonEncode({'messages': arr}));
      if (!ok) throw '写入失败（token 或网络）';
      setState(() { _msgs = arr; _input.clear(); });
      await _saveCache();
      Telemetry.I.action('chat_post');
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已发布到需求墙')));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('发布失败：$e')));
    }
  }

  Future<void> _react(Map<String, dynamic> msg, String field) async {
    msg[field] = ((msg[field] as num?) ?? 0) + 1;
    setState(() {});
    await _saveCache();
    // 在线同步（失败只影响远端计数，本地仍生效）
    try {
      final resolved = await _resolveWallGist();
      final gid = resolved?['gid'] ?? _wallGid ?? fallbackMsgGist;
      final file = resolved?['file'] ?? _wallFile ?? 'messages.json';
      await GistClient.writeFile(gid, file, jsonEncode({'messages': _msgs}));
    } catch (_) {}
  }

  void _comment(Map<String, dynamic> msg) {
    final c = TextEditingController();
    showDialog(context: context, builder: (ctx) => AlertDialog(
      backgroundColor: const Color(0xFF1A1A2E),
      title: const Text('评论', style: TextStyle(color: Color(0xFFFFD24A), fontSize: 14)),
      content: TextField(controller: c, maxLines: 3, style: const TextStyle(color: Colors.white, fontSize: 13),
        decoration: const InputDecoration(hintText: '说点什么…', hintStyle: TextStyle(color: Colors.white38))),
      actions: [
        TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('取消')),
        TextButton(onPressed: () async {
          final t = c.text.trim();
          if (t.isEmpty) return;
          final comments = (msg['comments'] as List?) ?? [];
          comments.add({'author': _nick.isEmpty ? '手机用户' : _nick, 'text': t, 'time': DateTime.now().millisecondsSinceEpoch});
          msg['comments'] = comments;
          Navigator.pop(ctx);
          setState(() {});
          await _saveCache();
          final resolved = await _resolveWallGist();
          final gid = resolved?['gid'] ?? _wallGid ?? fallbackMsgGist;
          final file = resolved?['file'] ?? _wallFile ?? 'messages.json';
          await GistClient.writeFile(gid, file, jsonEncode({'messages': _msgs}));
        }, child: const Text('发送')),
      ],
    ));
  }

  Future<void> _copy(String text) async {
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已复制')));
  }

  /// 智能导入：统一走 ImportUtil（本地备份/系统分享/需求墙共用一套）
  Future<void> _smartImport(Map<String, dynamic> m) async {
    final url = m['scriptUrl']?.toString() ?? '';
    if (m['isEncrypted'] == true) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('加密分享需密码，暂不支持')));
      return;
    }
    showDialog(context: context, barrierDismissible: false,
      builder: (_) => const Center(child: CircularProgressIndicator(color: Color(0xFF2BB3A3))));
    final result = await ImportUtil.fromGistUrl(url, defaultCategory: '需求墙导入');
    if (Navigator.of(context).canPop()) Navigator.of(context).pop();
    Telemetry.I.action('chat_import', {'projects': result.projects, 'scripts': result.scripts});
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(result.message)));
  }

  /// 照网页 stripAllUrls：展示时去掉 gist/raw/github 链接，避免 %E5%A1%94... 编码看起来像乱码。
  String _cleanContent(String text) {
    return text
        .replaceAll(RegExp(r'https?://(raw\.)?githubusercontent\.com\S+', caseSensitive: false), '')
        .replaceAll(RegExp(r'https?://gist\.github\.com\S+', caseSensitive: false), '')
        .replaceAll(RegExp(r'https?://github\.com\S+', caseSensitive: false), '')
        .replaceAll(RegExp(r'https?://\S+', caseSensitive: false), '') // 兜底：任何 http(s) 链接
        .replaceAll(RegExp(r'[ \t]*\n[ \t]*'), '\n')
        .replaceAll(RegExp(r'\n{2,}'), '\n')
        .trim();
  }

  String _fmtTime(dynamic t) {
    final ms = (t as num?)?.toInt() ?? 0;
    if (ms <= 0) return '';
    final d = DateTime.fromMillisecondsSinceEpoch(ms);
    return '${d.month}/${d.day} ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Padding(padding: const EdgeInsets.fromLTRB(8, 6, 8, 4), child: Row(children: [
        const Icon(Icons.forum, color: Color(0xFFFFD24A), size: 16),
        const SizedBox(width: 4),
        const Text('需求墙', style: TextStyle(color: Color(0xFFFFD24A), fontSize: 14, fontWeight: FontWeight.bold)),
        const Spacer(),
        _filterChip('全部'), _filterChip('脚本/阵容'), _filterChip('我发的'),
        IconButton(icon: const Icon(Icons.refresh, size: 16, color: Colors.white60), onPressed: _refresh, tooltip: '刷新'),
      ])),
      if (_err != null)
        Padding(padding: const EdgeInsets.symmetric(horizontal: 10), child: Text('⚠ $_err（显示缓存）', style: const TextStyle(color: Color(0xFFFF8A80), fontSize: 10))),
      Expanded(
        child: _loading
            ? const Center(child: CircularProgressIndicator(color: Color(0xFF2BB3A3)))
            : ListView.builder(
                controller: _scroll,
                padding: const EdgeInsets.symmetric(horizontal: 8),
                itemCount: _visible.length,
                itemBuilder: (ctx, i) => _msgCard(_visible[i])),
      ),
      if (_emojiOpen) _emojiPanel(),
      Container(
        padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
        decoration: BoxDecoration(color: UiAlpha.bg(const Color(0xFF12122A))),
        child: Row(children: [
          IconButton(icon: Icon(Icons.emoji_emotions, size: 22, color: _emojiOpen ? const Color(0xFFFFD24A) : Colors.white60),
            onPressed: () => setState(() => _emojiOpen = !_emojiOpen), tooltip: '表情'),
          Expanded(child: TextField(controller: _input, style: const TextStyle(color: Colors.white, fontSize: 12),
            decoration: const InputDecoration(hintText: '发个需求…（回车发布）', hintStyle: TextStyle(color: Colors.white30),
              border: OutlineInputBorder(), contentPadding: EdgeInsets.symmetric(horizontal: 8, vertical: 4)),
            onSubmitted: (_) => _post())),
          const SizedBox(width: 6),
          ElevatedButton(onPressed: _post, style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF2BB3A3)),
            child: const Text('发布', style: TextStyle(fontSize: 12))),
        ]),
      ),
    ]);
  }

  /// 微信常用表情面板：点击追加到输入框（纯 Unicode，跨端/网页都能显示）
  Widget _emojiPanel() {
    final groups = <String, List<String>>{
      '笑脸': ['😀','😃','😄','😁','😆','😅','😂','🤣','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚','😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🥳','😏','😒','😞','😔','😟','😕','🙁','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🤗','🤔','🤭','🤫','🤥','😶','😐','😑','😬','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕'],
      '手势': ['👍','👎','👌','🤝','🙏','💪','👏','🙌','✌','🤞','🤟','🤘','👊','✊','🖐','🖕','☝','👆','👇','👉','👈','🫰','🤙'],
      '爱心': ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','💕','💞','💓','💗','💖','💘','💝','💟','❣️','💔','💯','💢','💥','💫','💦','💨'],
      '其它': ['🎉','🎊','🔥','✨','🌟','⭐','🌈','☀️','🌙','🍀','🌹','🌸','🍎','🍺','☕','🎁','🏆','⚔️','🛡️','🚀','🎮','💰','📌','✅','❌','❓','❗','⏰','📱','💬'],
    };
    final tabKeys = groups.keys.toList();
    return Container(
      height: 168,
      color: UiAlpha.bg(const Color(0xFF1E1E38)),
      child: DefaultTabController(
        length: tabKeys.length,
        child: Column(children: [
          TabBar(
            indicatorColor: const Color(0xFF2BB3A3),
            labelColor: const Color(0xFFFFD24A),
            unselectedLabelColor: Colors.white54,
            labelStyle: const TextStyle(fontSize: 11),
            tabs: [for (final k in tabKeys) Tab(text: k)],
          ),
          Expanded(child: TabBarView(children: [
            for (final k in tabKeys)
              GridView.count(
                crossAxisCount: 8, padding: const EdgeInsets.all(6),
                children: [for (final e in groups[k]!) GestureDetector(
                  onTap: () {
                    _input.text += e;
                    _input.selection = TextSelection.collapsed(offset: _input.text.length);
                  },
                  child: Center(child: Text(e, style: const TextStyle(fontSize: 20))),
                )],
              ),
          ])),
        ]),
      ),
    );
  }

  Widget _filterChip(String f) => GestureDetector(
        onTap: () => setState(() => _filter = f),
        child: Container(
          margin: const EdgeInsets.only(right: 4),
          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
          decoration: BoxDecoration(color: _filter == f ? const Color(0xFF2BB3A3) : Colors.white.withAlpha(30),
            borderRadius: BorderRadius.circular(10)),
          child: Text(f, style: TextStyle(fontSize: 10, color: _filter == f ? Colors.white : Colors.white60)),
        ),
      );

  Widget _msgCard(Map<String, dynamic> m) {
    final key = _keyOf(m);
    final isShare = m['scriptUrl'] != null || m['shareType'] != null;
    final comments = (m['comments'] as List?) ?? [];
    return Card(
      color: UiAlpha.bg(const Color(0xFF1E1E38)),
      margin: const EdgeInsets.only(bottom: 6),
      child: Padding(padding: const EdgeInsets.all(8), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text(m['author']?.toString() ?? '匿名', style: const TextStyle(color: Color(0xFF4ECDC4), fontSize: 12, fontWeight: FontWeight.bold)),
          if (isShare) const Text(' 📎分享', style: TextStyle(color: Color(0xFFFFD24A), fontSize: 9)),
          const Spacer(),
          Text(_fmtTime(m['time']), style: const TextStyle(color: Colors.white38, fontSize: 9)),
        ]),
        const SizedBox(height: 4),
        GestureDetector(
          onTap: isShare ? () => _smartImport(m) : null,
          child: Text(_cleanContent(m['content']?.toString() ?? ''),
              style: const TextStyle(color: Colors.white, fontSize: 12, height: 1.4)),
        ),
        const SizedBox(height: 5),
        Row(children: [
          IconButton(icon: Icon(Icons.thumb_up, size: 14, color: _read.contains(key + '_like') ? const Color(0xFF2BB3A3) : Colors.white54),
            onPressed: () { _read.add(key + '_like'); _react(m, 'likes'); }, tooltip: '赞 ${m['likes'] ?? 0}'),
          Text('${m['likes'] ?? 0}', style: const TextStyle(color: Colors.white60, fontSize: 10)),
          const SizedBox(width: 6),
          IconButton(icon: const Icon(Icons.thumb_down, size: 14, color: Colors.white54), onPressed: () => _react(m, 'dislikes'), tooltip: '踩 ${m['dislikes'] ?? 0}'),
          Text('${m['dislikes'] ?? 0}', style: const TextStyle(color: Colors.white60, fontSize: 10)),
          const Spacer(),
          if (m['scriptUrl'] != null)
            TextButton(onPressed: () => _smartImport(m),
              child: const Text('📥 智能导入', style: TextStyle(fontSize: 10, color: Color(0xFF4CAF50)))),
          if (!isShare)
            TextButton(onPressed: () => _copy(m['content']?.toString() ?? ''), child: const Text('复制', style: TextStyle(fontSize: 10))),
          TextButton(onPressed: () => _comment(m), child: Text('评论 ${comments.length}', style: const TextStyle(fontSize: 10))),
        ]),
        if (comments.isNotEmpty) ...comments.map((c) => Padding(
          padding: const EdgeInsets.only(left: 8, top: 2),
          child: Text('${c['author'] ?? ''}: ${c['text'] ?? ''}', style: const TextStyle(color: Colors.white54, fontSize: 10)),
        )),
      ])),
    );
  }

  @override
  void dispose() { _input.dispose(); super.dispose(); }
}
