import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// 英雄图鉴：英雄 / 皮肤 / 魔化 / 融合 的技能与属性详情
/// 数据双通道：包内 assets/data/codex.json 兜底秒开 + 云端 codex/codex.json 在线更新
/// （管理员把新英雄/皮肤数据推到 GitHub Pages 后，App 打开图鉴自动拉到，无需重新打包）
/// 卡图：优先包内 assets/codex/，新图在线下载并缓存到本地 codex_img/
class CodexPage extends StatefulWidget {
  const CodexPage({super.key});
  @override
  State<CodexPage> createState() => _CodexPageState();
}

class _CodexPageState extends State<CodexPage> {
  /// 云端图鉴基址（GitHub Pages，与网页同仓库）
  static const cloudBase = 'https://gyq-svip.github.io/tfjl-web/codex';
  static const _cacheKey = 'codex_cloud_cache';

  List<Map<String, dynamic>> _all = [];
  String _q = '';
  String _prof = '全部';
  int _qual = 0; // 0=全部
  bool _loading = true;
  String _err = '';
  bool _cloudOk = false;

  static const _profs = [
    '全部',
    '战士',
    '猎人',
    '法师',
    '牧师',
    '召唤',
    '精灵',
    '熊猫',
    '工程',
    '术士'
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    // ① 包内数据秒开（离线兜底）
    try {
      final s = await rootBundle.loadString('assets/data/codex.json');
      _apply(jsonDecode(s) as Map<String, dynamic>);
    } catch (e) {
      setState(() {
        _loading = false;
        _err = '$e';
      });
    }
    // ② 本地缓存的云端数据（上次拉到的新版本，离线也能用）
    try {
      final prefs = await SharedPreferences.getInstance();
      final c = prefs.getString(_cacheKey);
      if (c != null && c.isNotEmpty) {
        final d = jsonDecode(c) as Map<String, dynamic>;
        final ts = (d['ts'] as num?)?.toInt() ?? 0;
        final bTs = await _bundledTs();
        if (ts >= bTs) _apply(d);
      }
    } catch (_) {}
    // ③ 拉云端最新（后台静默，成功则覆盖并写缓存）
    try {
      final r = await http.get(Uri.parse('$cloudBase/codex.json'), headers: {
        'User-Agent': 'TFJL-App'
      }).timeout(const Duration(seconds: 12));
      if (r.statusCode == 200 && r.body.isNotEmpty) {
        final d = jsonDecode(r.body) as Map<String, dynamic>;
        if ((d['heroes'] as List?)?.isNotEmpty == true) {
          _apply(d);
          final prefs = await SharedPreferences.getInstance();
          await prefs.setString(_cacheKey, r.body);
          setState(() {
            _cloudOk = true;
          });
        }
      }
    } catch (_) {}
  }

  /// 包内数据的时间戳（用于比较云端是否更新）
  Future<int> _bundledTs() async {
    try {
      final s = await rootBundle.loadString('assets/data/codex.json');
      return ((jsonDecode(s) as Map<String, dynamic>)['ts'] as num?)?.toInt() ??
          0;
    } catch (_) {
      return 0;
    }
  }

  void _apply(Map<String, dynamic> d) {
    final list = (d['heroes'] as List).cast<Map<String, dynamic>>();
    const profOrder = ['战士', '猎人', '法师', '牧师', '召唤', '精灵', '熊猫', '工程', '术士'];
    list.sort((a, b) {
      final qa = (a['q'] as num?)?.toInt() ?? 0;
      final qb = (b['q'] as num?)?.toInt() ?? 0;
      if (qa != qb) return qb.compareTo(qa); // 品质高→低
      final pa = profOrder.indexOf((a['pro'] ?? '').toString());
      final pb = profOrder.indexOf((b['pro'] ?? '').toString());
      if (pa != pb) return (pa < 0 ? 99 : pa).compareTo(pb < 0 ? 99 : pb);
      return (a['n'] ?? '').toString().compareTo((b['n'] ?? '').toString());
    });
    if (!mounted) return;
    setState(() {
      _all = list;
      _loading = false;
      _err = '';
    });
  }

  List<Map<String, dynamic>> get _filtered {
    var l = _all;
    if (_qual > 0)
      l = l.where((h) => (h['q'] as num?)?.toInt() == _qual).toList();
    if (_prof != '全部') l = l.where((h) => (h['pro'] ?? '') == _prof).toList();
    final q = _q.trim();
    if (q.isNotEmpty) {
      l = l.where((h) {
        if ((h['n'] ?? '').toString().contains(q)) return true;
        for (final s in (h['skins'] as List?) ?? []) {
          if ((s['n'] ?? '').toString().contains(q)) return true;
        }
        for (final w in (h['wk'] as List?) ?? []) {
          if ((w['n'] ?? '').toString().contains(q)) return true;
        }
        return false;
      }).toList();
    }
    return l;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF0B1220),
      appBar: AppBar(
        backgroundColor: const Color(0xFF132033),
        title: Text('英雄图鉴 · ${_filtered.length}/${_all.length}',
            style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.bold,
                color: Color(0xFFFFD24A))),
        iconTheme: const IconThemeData(color: Colors.white70),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _err.isNotEmpty
              ? Center(
                  child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Text('图鉴数据加载失败\n$_err',
                          style: const TextStyle(
                              color: Colors.white54, fontSize: 12))))
              : Column(children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(10, 8, 10, 2),
                    child: SizedBox(
                      height: 36,
                      child: TextField(
                        style:
                            const TextStyle(fontSize: 12, color: Colors.white),
                        decoration: InputDecoration(
                          hintText: '搜索英雄 / 皮肤 / 魔化名…',
                          hintStyle: const TextStyle(
                              fontSize: 12, color: Colors.white38),
                          prefixIcon: const Icon(Icons.search,
                              size: 18, color: Colors.white38),
                          isDense: true,
                          filled: true,
                          fillColor: Colors.white.withAlpha(12),
                          border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(8),
                              borderSide: BorderSide.none),
                        ),
                        onChanged: (v) => setState(() => _q = v),
                      ),
                    ),
                  ),
                  // 品质筛选
                  _chipRow(
                    isQual: true,
                    items: const [
                      ('全部', 0),
                      ('金', 4),
                      ('紫', 3),
                      ('蓝', 2),
                      ('绿', 1),
                    ],
                    selectedKey: '$_qual',
                    keyOf: (v) => '$v',
                    onTap: (v) => setState(() => _qual = v as int),
                  ),
                  // 职业筛选
                  _chipRow(
                    isQual: false,
                    items: [for (final p in _profs) (p, p == _prof ? 1 : 0)],
                    selectedKey: _prof,
                    keyOf: (v) => (v as (String, int)).$1,
                    onTap: (v) =>
                        setState(() => _prof = (v as (String, int)).$1),
                  ),
                  Expanded(
                    child: _filtered.isEmpty
                        ? const Center(
                            child: Text('没有符合条件的英雄',
                                style: TextStyle(
                                    fontSize: 12, color: Colors.white38)))
                        : GridView.builder(
                            padding: const EdgeInsets.all(8),
                            gridDelegate:
                                const SliverGridDelegateWithFixedCrossAxisCount(
                                    crossAxisCount: 3,
                                    mainAxisSpacing: 6,
                                    crossAxisSpacing: 6,
                                    childAspectRatio: 0.70),
                            itemCount: _filtered.length,
                            itemBuilder: (_, i) => _heroCell(_filtered[i]),
                          ),
                  ),
                ]),
    );
  }

  Widget _chipRow({
    required bool isQual,
    required List<(String, int)> items,
    required String selectedKey,
    required String Function(Object) keyOf,
    required void Function(Object) onTap,
  }) {
    return SizedBox(
      height: 32,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        children: [
          for (final it in items)
            Builder(builder: (_) {
              final isSel = (isQual ? '${it.$2}' : it.$1) == selectedKey;
              final bg = isSel
                  ? (isQual ? _qualityColor(it.$2) : const Color(0xFF4CAF50))
                  : Colors.white.withAlpha(16);
              return GestureDetector(
                onTap: () => onTap(isQual ? it.$2 : it),
                child: Container(
                  margin: const EdgeInsets.only(right: 6),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  decoration: BoxDecoration(
                      color: bg, borderRadius: BorderRadius.circular(6)),
                  child: Text(it.$1,
                      style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.bold,
                          color: isSel
                              ? const Color(0xFF101820)
                              : Colors.white60)),
                ),
              );
            }),
        ],
      ),
    );
  }

  Widget _heroCell(Map<String, dynamic> h) {
    final q = (h['q'] as num?)?.toInt() ?? 3;
    return GestureDetector(
      onTap: () => _openDetail(h),
      child: Container(
        decoration: BoxDecoration(
          color: const Color(0xFF16233A),
          borderRadius: BorderRadius.circular(8),
          border:
              Border.all(color: _qualityColor(q).withAlpha(150), width: 1.2),
        ),
        child: Column(children: [
          Expanded(
              child: ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(8)),
            child: _cardImg(h['img'], fit: BoxFit.cover),
          )),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 3, vertical: 3),
            child: Column(children: [
              Text((h['n'] ?? '').toString(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.bold,
                      color: Colors.white)),
              Text((h['pro'] ?? '').toString(),
                  maxLines: 1,
                  style: TextStyle(
                      fontSize: 8.5, color: _qualityColor(q).withAlpha(220))),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _cardImg(dynamic id, {BoxFit fit = BoxFit.contain}) {
    return _CodexImg(id: id, fit: fit, cloudBase: cloudBase);
  }

  Color _qualityColor(int q) {
    switch (q) {
      case 1:
        return const Color(0xFF8BC34A); // 绿
      case 2:
        return const Color(0xFF64B5F6); // 蓝
      case 3:
        return const Color(0xFFBA68C8); // 紫
      default:
        return const Color(0xFFFFD24A); // 金
    }
  }

  String _qualityName(int q) {
    switch (q) {
      case 1:
        return '绿';
      case 2:
        return '蓝';
      case 3:
        return '紫';
      default:
        return '金';
    }
  }

  void _openDetail(Map<String, dynamic> h) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF0F1A2B),
      shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(14))),
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.9,
        minChildSize: 0.4,
        maxChildSize: 0.96,
        builder: (ctx, controller) => ListView(
          controller: controller,
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 24),
          children: _detailChildren(h),
        ),
      ),
    );
  }

  List<Widget> _detailChildren(Map<String, dynamic> h) {
    final q = (h['q'] as num?)?.toInt() ?? 3;
    final out = <Widget>[];

    out.add(Row(children: [
      Container(
        width: 86,
        height: 86,
        decoration: BoxDecoration(
          color: const Color(0xFF16233A),
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: _qualityColor(q).withAlpha(170)),
        ),
        child: _cardImg(h['img']),
      ),
      const SizedBox(width: 12),
      Expanded(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text((h['n'] ?? '').toString(),
            style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.bold,
                color: Color(0xFFFFD24A))),
        const SizedBox(height: 4),
        Row(children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
            decoration: BoxDecoration(
                color: _qualityColor(q).withAlpha(50),
                borderRadius: BorderRadius.circular(3)),
            child: Text(_qualityName(q),
                style: TextStyle(
                    fontSize: 9.5,
                    fontWeight: FontWeight.bold,
                    color: _qualityColor(q))),
          ),
          const SizedBox(width: 5),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
            decoration: BoxDecoration(
                color: const Color(0xFF4CAF50).withAlpha(40),
                borderRadius: BorderRadius.circular(3)),
            child: Text((h['pro'] ?? '').toString(),
                style: const TextStyle(
                    fontSize: 9.5,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF81C784))),
          ),
        ]),
        const SizedBox(height: 4),
        if ((h['pos'] ?? '').toString().isNotEmpty)
          Text('定位：${h['pos']}',
              style: const TextStyle(fontSize: 11, color: Colors.white60)),
        const SizedBox(height: 4),
        Wrap(spacing: 6, children: [
          if ((h['skins'] as List?)?.isNotEmpty == true)
            _chip('皮肤 ${(h['skins'] as List).length}'),
          if ((h['wk'] as List?)?.isNotEmpty == true) _chip('魔化'),
          if ((h['fu'] as List?)?.isNotEmpty == true) _chip('融合'),
        ]),
      ])),
    ]));

    final sk = h['sk'] as Map<String, dynamic>?;
    if (sk != null) {
      out.add(_section('主动技能', [
        _line((sk['n'] ?? '').toString(),
            size: 13, bold: true, color: const Color(0xFF4ECDC4)),
        if ((sk['cd'] as num?) != null && (sk['cd'] as num) > 0)
          _line('冷却 ${sk['cd']} 秒', size: 10.5, color: Colors.white38),
        _line((sk['d'] ?? '').toString(),
            size: 11.5, color: Colors.white.withAlpha(210)),
      ]));
    }

    final ip = (h['ip'] ?? '').toString();
    final fp = (h['fp'] ?? '').toString();
    if (ip.isNotEmpty || fp.isNotEmpty) {
      out.add(_section('被动', [
        if (ip.isNotEmpty)
          _line('初始被动：$ip', size: 11.5, color: Colors.white.withAlpha(215)),
        if (fp.isNotEmpty)
          _line('满星被动：$fp', size: 11.5, color: Colors.white.withAlpha(215)),
      ]));
    }

    final tl = (h['t'] as List?) ?? [];
    if (tl.isNotEmpty) {
      out.add(_section('等级天赋', [
        for (final t in tl)
          Padding(
              padding: const EdgeInsets.only(bottom: 5),
              child:
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: 32,
                  padding: const EdgeInsets.symmetric(vertical: 1),
                  decoration: BoxDecoration(
                      color: const Color(0xFF4CAF50).withAlpha(40),
                      borderRadius: BorderRadius.circular(4)),
                  child: Text('Lv${t['lv']}',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.bold,
                          color: Color(0xFF81C784))),
                ),
                const SizedBox(width: 6),
                Expanded(
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                      Text((t['n'] ?? '').toString(),
                          style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: Colors.white)),
                      if ((t['d'] ?? '').toString().isNotEmpty)
                        Text((t['d'] ?? '').toString(),
                            style: const TextStyle(
                                fontSize: 10.5,
                                color: Colors.white54,
                                height: 1.35)),
                    ])),
              ])),
      ]));
    }

    final skinsList = (h['skins'] as List?) ?? [];
    if (skinsList.isNotEmpty) {
      out.add(_section('皮肤（${skinsList.length}）', [
        for (final s in skinsList)
          Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
                color: Colors.white.withAlpha(10),
                borderRadius: BorderRadius.circular(8)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 54, height: 54, child: _cardImg(s['img'])),
              const SizedBox(width: 8),
              Expanded(
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                    Text((s['n'] ?? '').toString(),
                        style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFFE0E0E0))),
                    if ((s['hp'] as num?) != null && (s['hp'] as num) > 0)
                      Text('加血 +${s['hp']}',
                          style: const TextStyle(
                              fontSize: 10, color: Color(0xFF81C784))),
                    if ((s['p'] ?? '').toString().isNotEmpty)
                      Text((s['p'] ?? '').toString(),
                          style: const TextStyle(
                              fontSize: 10.5,
                              color: Colors.white70,
                              height: 1.35)),
                    if ((s['from'] ?? '').toString().isNotEmpty)
                      Text('获取：${s['from']}',
                          style: const TextStyle(
                              fontSize: 9.5, color: Colors.white30)),
                  ])),
            ]),
          ),
      ]));
    }

    final wk = (h['wk'] as List?) ?? [];
    if (wk.isNotEmpty) {
      out.add(_section('魔化', [
        for (final w in wk)
          Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
                color: const Color(0xFF7B1FA2).withAlpha(30),
                borderRadius: BorderRadius.circular(8)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 48, height: 48, child: _cardImg(w['img'])),
              const SizedBox(width: 8),
              Expanded(
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                    Text((w['n'] ?? '').toString(),
                        style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFFCE93D8))),
                    if ((w['d'] ?? '').toString().isNotEmpty)
                      Text((w['d'] ?? '').toString(),
                          style: const TextStyle(
                              fontSize: 10.5,
                              color: Colors.white70,
                              height: 1.35)),
                  ])),
            ]),
          ),
      ]));
    }

    final fu = (h['fu'] as List?) ?? [];
    if (fu.isNotEmpty) {
      out.add(_section('融合', [
        for (final f in fu)
          Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
                color: const Color(0xFF00838F).withAlpha(30),
                borderRadius: BorderRadius.circular(8)),
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text((f['n'] ?? '').toString(),
                  style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.bold,
                      color: Color(0xFF4DD0E1))),
              Text('融合对象：${f['p']}',
                  style: const TextStyle(fontSize: 10, color: Colors.white38)),
              if ((f['d'] ?? '').toString().isNotEmpty)
                Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text((f['d'] ?? '').toString(),
                        style: const TextStyle(
                            fontSize: 10.5,
                            color: Colors.white70,
                            height: 1.35))),
            ]),
          ),
      ]));
    }

    return out;
  }

  Widget _chip(String t) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
            color: const Color(0xFF4ECDC4).withAlpha(30),
            borderRadius: BorderRadius.circular(4)),
        child: Text(t,
            style: const TextStyle(fontSize: 9.5, color: Color(0xFF80DEEA))),
      );

  Widget _section(String title, List<Widget> children) => Container(
        margin: const EdgeInsets.only(top: 12),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
            color: Colors.white.withAlpha(8),
            borderRadius: BorderRadius.circular(10)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title,
              style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFF4ECDC4))),
          const SizedBox(height: 6),
          ...children,
        ]),
      );

  Widget _line(String t,
          {double size = 11,
          bool bold = false,
          Color color = Colors.white70}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 3),
        child: Text(t,
            style: TextStyle(
                fontSize: size,
                fontWeight: bold ? FontWeight.bold : FontWeight.normal,
                color: color,
                height: 1.4)),
      );
}

/// 图鉴卡图：包内 asset 优先 → 没有（新英雄/皮肤）则在线下载并缓存到本地
/// 缓存目录 <appSupport>/codex_img/<id>.png，下次直接读缓存，不重复下载
class _CodexImg extends StatefulWidget {
  final dynamic id;
  final BoxFit fit;
  final String cloudBase;
  const _CodexImg(
      {required this.id, required this.cloudBase, this.fit = BoxFit.contain});
  @override
  State<_CodexImg> createState() => _CodexImgState();
}

class _CodexImgState extends State<_CodexImg> {
  File? _cached;
  bool _fetching = false;
  bool _failed = false;

  static const _gray = Color(0xFF1E2C44);

  String get _id => widget.id.toString();

  @override
  void initState() {
    super.initState();
    _checkCache();
  }

  Future<void> _checkCache() async {
    try {
      final dir = await getApplicationSupportDirectory();
      final f = File(
          '${dir.path}${Platform.pathSeparator}codex_img${Platform.pathSeparator}$_id.png');
      if (await f.exists())
        setState(() {
          _cached = f;
        });
    } catch (_) {}
  }

  Future<void> _fetch() async {
    if (_fetching || _failed) return;
    _fetching = true;
    try {
      final r = await http.get(Uri.parse('${widget.cloudBase}/img/$_id.png'),
          headers: {
            'User-Agent': 'TFJL-App'
          }).timeout(const Duration(seconds: 15));
      if (r.statusCode == 200 && r.bodyBytes.length > 100) {
        final dir = await getApplicationSupportDirectory();
        final d = Directory('${dir.path}${Platform.pathSeparator}codex_img');
        if (!await d.exists()) await d.create(recursive: true);
        final f = File('${d.path}${Platform.pathSeparator}$_id.png');
        await f.writeAsBytes(r.bodyBytes, flush: true);
        if (mounted)
          setState(() {
            _cached = f;
          });
      } else {
        _failed = true;
      }
    } catch (_) {
      _failed = true;
    }
    _fetching = false;
  }

  @override
  Widget build(BuildContext context) {
    if (_cached != null) {
      return Image.file(_cached!,
          fit: widget.fit, errorBuilder: (_, __, ___) => _placeholder());
    }
    return Image.asset(
      'assets/codex/$_id.png',
      fit: widget.fit,
      errorBuilder: (_, __, ___) {
        if (!_fetching && !_failed) _fetch(); // 包内没有 → 触发在线补图
        return _placeholder();
      },
    );
  }

  Widget _placeholder() => Container(
        color: _gray,
        child: Center(
          child: _failed
              ? const Icon(Icons.image_not_supported_outlined,
                  size: 18, color: Colors.white24)
              : const SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(
                      strokeWidth: 2, color: Colors.white24)),
        ),
      );
}
