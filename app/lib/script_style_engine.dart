import 'dart:convert';

/// 🏆 天下会·按波数脚本生成引擎（逐行移植 web/script-style-engine.js）
/// 与 web 共用同一套规则 JSON（activity_script_rules.json），保证两端生成结果一致。
/// 纯逻辑，无 Flutter 依赖，可直接单测。
class ScriptStyleEngine {
  static const int defaultMaxWave = 200;
  static const int defaultBossTail = 9;
  static const String defaultBallKind = 'ball';
  static const String defaultHuanSprite = '幻精灵';
  static const Map<String, String> defaultHuanEquips = {
    '41': '强袭',
    '141': '龙心',
    '191': '龙心'
  };
  static const List<List<String>> laoma = [
    ['邪能火炮', '火炮'],
    ['地精宝库', '宝库'],
    ['侏儒射线', '射线'],
    ['微型潜艇', '潜艇']
  ];
  static const List<String> tailLines = [
    '天下会49关泥菩萨',
    '天下会99自动解密',
    '天下会149触发聂风在断浪攻击后秒数,15'
  ];

  static Map<String, dynamic> defaultMojiu() => <String, dynamic>{
        'on': false,
        'sprite': '魔精灵',
        'both': false,
        'from': 49,
        'to': 199,
        'gap': 5,
        'times': 100,
        'gapSoul': 3,
        'timesSoul': 100,
        'tail': null,
        'segs': <Map<String, dynamic>>[]
      };

  static List<Map<String, dynamic>> defaultSmartEquips() => [
        <String, dynamic>{
          'from': 90,
          'to': 189,
          'tail': 1,
          'eqA': '强袭',
          'eqB': '烟斗'
        }
      ];

  static Map<String, dynamic> defaultCtx({
    String header = '',
    List<String> firstCards = const [],
    String firstAct = '',
    bool hasShe = false,
    List<String> cardOpts = const [],
    List<String> ballOpts = const []
  }) =>
      <String, dynamic>{
        'header': header,
        'firstCards': List<String>.from(firstCards),
        'firstAct': firstAct,
        'hasShe': hasShe,
        'guang': false,
        'maxWave': defaultMaxWave,
        'bossTail': defaultBossTail,
        'ballKind': defaultBallKind,
        'mojiu': defaultMojiu(),
        'smartEquipOn': false,
        'smartEquips': defaultSmartEquips(),
        'huanSprite': defaultHuanSprite,
        'huanEquips': Map<String, String>.from(defaultHuanEquips),
        'rules': <Map<String, dynamic>>[],
        'cardOpts': List<String>.from(cardOpts),
        'ballOpts': List<String>.from(ballOpts),
        'equipOpts': ['强袭', '龙心', '烟斗', '圣剑'],
        'lvOpts': ['满', '1级', '4级', '不满'],
        'tailLines': List<String>.from(tailLines),
        'laoma': laoma
      };

  static int _int(dynamic v, [int def = 0]) {
    if (v is int) return v;
    if (v is num) return v.toInt();
    return int.tryParse(v?.toString() ?? '') ?? def;
  }

  static double _dbl(dynamic v, [double def = 0]) {
    if (v is num) return v.toDouble();
    return double.tryParse(v?.toString() ?? '') ?? def;
  }

  static String _str(dynamic v, [String def = '']) =>
      v == null ? def : v.toString();

  /// 与 JS 数字字符串一致：整数不带 .0（5.0→'5'，0.1→'0.1'）
  static String _fmtNum(double v) =>
      v == v.truncateToDouble() ? v.toInt().toString() : v.toString();

  static int _clampWave(dynamic v, int def, Map<String, dynamic> c) {
    final max = _int(c['maxWave'], defaultMaxWave);
    return _int(v, def).clamp(1, max);
  }

  static int _clampBossTail(dynamic v, int def) =>
      _int(v, def).clamp(2, 9);

  static bool _hasSprite(Map<String, dynamic> c, String key) {
    final opts = c['ballOpts'] as List? ?? [];
    return opts.any((n) => _str(n).contains(key));
  }

  /// 纯生成：波数行（逐行对照 web render()）
  static String render(Map<String, dynamic> ctx) {
    final c = ctx;
    final waveActs = <int, List<Map<String, String>>>{};
    final ballKind = _str(c['ballKind'], defaultBallKind);
    void add(int w, String act, [String kind = '']) {
      waveActs.putIfAbsent(w, () => []).add({'act': act, 'kind': kind});
    }

    // 首波：光葫芦勾选时所有卡先光葫芦再上满；有蛇女加「强制顺序上卡,」
    var firstAct = _str(c['firstAct']);
    if (c['guang'] == true) {
      final cards = (c['firstCards'] as List? ?? []).cast<String>();
      firstAct = cards.map((n) => '光葫芦$n').join(',') + ',' +
          cards.map((n) => '上${n}满').join(',') + ',';
    }
    if (c['hasShe'] == true) firstAct = '强制顺序上卡,' + firstAct;
    add(1, firstAct);

    // 逢N打磨（多段，后段覆盖前段同波）
    final bossTail = _clampBossTail(c['bossTail'], defaultBossTail);
    final mj = (c['mojiu'] as Map?)?.cast<String, dynamic>();
    if (mj != null && mj['on'] == true) {
      final segs = <Map<String, dynamic>>[mj];
      final extra = mj['segs'] as List?;
      if (extra != null) {
        for (final s in extra) {
          if (s is Map) segs.add(s.cast<String, dynamic>());
        }
      }
      final segByWave = <int, Map<String, dynamic>>{};
      for (final sg in segs) {
        final from = _int(sg['from'], 49).clamp(1, 9999);
        final to = _int(sg['to'], 199) < from ? from : _int(sg['to'], 199);
        final tail = (sg['tail'] != null && _str(sg['tail']).isNotEmpty)
            ? _clampBossTail(sg['tail'], bossTail)
            : bossTail;
        final pickSoul = _str(sg['sprite']) == '魂精灵';
        final wantMo = (!pickSoul || sg['both'] == true) && _hasSprite(c, '魔精灵');
        final wantHun = (pickSoul || sg['both'] == true) && _hasSprite(c, '魂精灵');
        if (!wantMo && !wantHun) continue;
        for (var n = from; n <= to; n++) {
          if (n % 10 == tail) {
            segByWave[n] = {'sg': sg, 'wantMo': wantMo, 'wantHun': wantHun};
          }
        }
      }
      final stopDone = <int, bool>{};
      final waves = segByWave.keys.toList()..sort();
      for (final n in waves) {
        final x = segByWave[n]!;
        final sg = x['sg'] as Map<String, dynamic>;
        final gap = _dbl(sg['gap'], 5) < 0.01 ? 0.01 : _dbl(sg['gap'], 5);
        final times = _int(sg['times'], 100) < 1 ? 1 : _int(sg['times'], 100);
        final gapSoul = _dbl(sg['gapSoul'], 3) < 0.01 ? 0.01 : _dbl(sg['gapSoul'], 3);
        final timesSoul = _int(sg['timesSoul'], 100) < 1 ? 1 : _int(sg['timesSoul'], 100);
        if (x['wantMo'] == true) add(n, '每${_fmtNum(gap)}秒共${times}次魔精灵,', ballKind);
        if (x['wantHun'] == true) add(n, '每${_fmtNum(gapSoul)}秒共${timesSoul}次魂精灵,', ballKind);
        if (x['wantMo'] == true) add(n, '预备手牌魔精灵,', ballKind);
        final stopW = (n ~/ 10) * 10 + 10;
        if (stopDone[stopW] != true) {
          stopDone[stopW] = true;
          add(stopW, '停球,');
        }
      }
    }

    // 手动换装备的波数 → 手动最高优先
    final manualEquipW = <int, bool>{};
    for (final r in (c['rules'] as List? ?? [])) {
      if (r is Map && _str(r['type']) == 'equip' && r['w'] != null) {
        manualEquipW[_clampWave(r['w'], 1, c)] = true;
      }
    }

    // 智能换装分段
    final smartEqMap = <int, String>{};
    if (c['smartEquipOn'] == true) {
      for (final se in (c['smartEquips'] as List? ?? [])) {
        if (se is! Map) continue;
        final tail = _int(se['tail'], 1).clamp(1, bossTail - 1);
        final from = _clampWave(se['from'], 1, c);
        final to = _clampWave(se['to'], 199, c) < from
            ? from
            : _clampWave(se['to'], 199, c);
        for (var w = from < 2 ? 2 : from; w <= to; w++) {
          if (w == 1 || w % 10 != tail) continue;
          final boss = w + (bossTail - tail);
          if (boss >= 190 && boss <= 199) continue;
          final eqA = _str(se['eqA'], '强袭');
          final eqB = _str(se['eqB'], '烟斗');
          smartEqMap[w] = (boss >= 10 && boss <= 80)
              ? eqA
              : ((boss ~/ 10) % 2 == 1 ? eqA : eqB);
        }
      }
    }

    // 有指定精灵(默认幻精灵)的组固定装备：不依赖智能换装开关，覆盖同波智能结果，手动仍优先
    final huanSprite = c.containsKey('huanSprite')
        ? _str(c['huanSprite'])
        : defaultHuanSprite;
    final huanEquips = (c['huanEquips'] as Map?) ?? defaultHuanEquips;
    if (huanSprite.isNotEmpty && _hasSprite(c, huanSprite)) {
      huanEquips.forEach((w, eq) {
        final wn = _int(w, 0);
        if (wn > 0) smartEqMap[wn] = _str(eq);
      });
    }
    final smartWaves = smartEqMap.keys.toList()..sort();
    for (final w in smartWaves) {
      if (manualEquipW[w] != true) add(w, '换${smartEqMap[w]},');
    }

    // 手动规则
    for (final r in (c['rules'] as List? ?? [])) {
      if (r is! Map || r['w'] == null) continue;
      final w = _clampWave(r['w'], 1, c);
      final type = _str(r['type']);
      String act;
      var kind = '';
      if (type == 'equip') {
        act = '换${_str(r['eq'])},';
      } else if (type == 'ball') {
        final ball = _str(r['ball'], '魔精灵');
        act = '每${_str(r['gap'], '5')}秒共${_str(r['times'], '8')}次$ball,预备手牌$ball,';
        kind = ballKind;
      } else if (type == 'up') {
        act = '上${_str(r['on'])}${_str(r['lv'], '满')},';
      } else if (type == 'down') {
        act = '下${_str(r['off'])},';
      } else {
        act = '下${_str(r['off'])},上${_str(r['on'])}满,';
      }
      add(w, act, kind);
    }

    // 波数升序输出，同波合并，精灵动作排同波最后
    final buf = StringBuffer();
    final allWaves = waveActs.keys.toList()..sort();
    for (final w in allWaves) {
      final acts = waveActs[w]!;
      final normal = acts.where((x) => x['kind'] != ballKind).map((x) => x['act']!).join('');
      final balls = acts.where((x) => x['kind'] == ballKind).map((x) => x['act']!).join('');
      buf.writeln('$w,$normal$balls');
    }
    return buf.toString();
  }

  /// 完整脚本：固定头 + 波数行 + 老马短名转换 + 空一行 + 固定尾行
  static String buildFull(Map<String, dynamic> c) {
    var body = _str(c['header']) + render(c);
    final laomaList = c['laoma'] as List? ?? laoma;
    for (final p in laomaList) {
      if (p is List && p.length >= 2) {
        body = body.replaceAll(_str(p[0]), _str(p[1]));
      }
    }
    final tails = c['tailLines'] as List? ?? tailLines;
    if (tails.isNotEmpty) {
      body = body.replaceAll(RegExp(r'\n+$'), '') +
          '\n\n' + tails.map((x) => _str(x)).join('\n') + '\n';
    }
    return body;
  }

  /// 导出可序列化规则（与 web ActivityScriptCloud.exportRules 同结构）
  static Map<String, dynamic> exportRules(Map<String, dynamic> c) {
    final mj = (c['mojiu'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final segs = ((mj['segs'] as List?) ?? []).whereType<Map>().map((s) => <String, dynamic>{
          'from': _int(s['from'], 159),
          'to': _int(s['to'], 200),
          'tail': _int(s['tail'], 9),
          'sprite': _str(s['sprite'], '魔精灵'),
          'both': s['both'] == true,
          'gap': _dbl(s['gap'], 5),
          'times': _int(s['times'], 100),
          'gapSoul': _dbl(s['gapSoul'], 3),
          'timesSoul': _int(s['timesSoul'], 100)
        }).toList();
    final smart = ((c['smartEquips'] as List?) ?? []).whereType<Map>().map((s) => <String, dynamic>{
          'from': _int(s['from'], 90),
          'to': _int(s['to'], 189),
          'tail': _int(s['tail'], 1),
          'eqA': _str(s['eqA'], '强袭'),
          'eqB': _str(s['eqB'], '烟斗')
        }).toList();
    final rules = ((c['rules'] as List?) ?? []).whereType<Map>().map((r) => Map<String, dynamic>.from(r)).toList();
    return <String, dynamic>{
      'bossTail': _int(c['bossTail'], defaultBossTail),
      'guang': c['guang'] == true,
      'smartEquipOn': c['smartEquipOn'] == true,
      'mojiu': <String, dynamic>{
        'on': mj['on'] == true,
        'sprite': _str(mj['sprite'], '魔精灵'),
        'both': mj['both'] == true,
        'from': _int(mj['from'], 49),
        'to': _int(mj['to'], 199),
        'gap': _dbl(mj['gap'], 5),
        'times': _int(mj['times'], 100),
        'gapSoul': _dbl(mj['gapSoul'], 3),
        'timesSoul': _int(mj['timesSoul'], 100),
        'segs': segs
      },
      'smartEquips': smart,
      'rules': rules
    };
  }

  /// 应用云端规则（按当前卡组精灵校验，与 web ActivityScriptCloud.applyRules 同逻辑）
  static Map<String, dynamic> applyRules(Map<String, dynamic> c, Map<String, dynamic> rules) {
    final mj = (c['mojiu'] as Map?)?.cast<String, dynamic>() ?? defaultMojiu();
    c['mojiu'] = mj;
    if (rules['bossTail'] != null) c['bossTail'] = _clampBossTail(rules['bossTail'], defaultBossTail);
    c['guang'] = rules['guang'] == true;
    c['smartEquipOn'] = rules['smartEquipOn'] == true;
    final rm = (rules['mojiu'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{};
    final hasMo = _hasSprite(c, '魔精灵');
    final hasHun = _hasSprite(c, '魂精灵');
    mj['on'] = rm['on'] == true;
    mj['both'] = rm['both'] == true;
    mj['sprite'] = _str(rm['sprite'], '魔精灵');
    if (mj['sprite'] == '魂精灵' && !hasHun) mj['sprite'] = '魔精灵';
    if (mj['both'] == true && (!hasMo || !hasHun)) mj['both'] = false;
    if (mj['on'] == true) {
      final needMo = mj['sprite'] != '魂精灵' || mj['both'] == true;
      final needHun = mj['sprite'] == '魂精灵' || mj['both'] == true;
      if ((needMo && !hasMo) || (needHun && !hasHun)) mj['on'] = false;
    }
    for (final k in ['from', 'to', 'gap', 'times', 'gapSoul', 'timesSoul']) {
      if (rm[k] != null) mj[k] = rm[k];
    }
    mj['tail'] = c['bossTail'];
    mj['segs'] = ((rm['segs'] as List?) ?? [])
        .whereType<Map>()
        .where((s) {
          final sp = _str(s['sprite'], '魔精灵');
          return (sp != '魂精灵' || hasHun) && (s['both'] != true || (hasMo && hasHun));
        })
        .map((s) => Map<String, dynamic>.from(s))
        .toList();
    final se = rules['smartEquips'] as List?;
    if (se != null && se.isNotEmpty) {
      c['smartEquips'] = se.whereType<Map>().map((s) => Map<String, dynamic>.from(s)).toList();
    }
    c['rules'] = ((rules['rules'] as List?) ?? [])
        .whereType<Map>()
        .map((r) => Map<String, dynamic>.from(r))
        .toList();
    return c;
  }

  /// 规则 JSON 序列化/反序列化
  static String encodeRules(Map<String, dynamic> all) => jsonEncode(all);
  static Map<String, dynamic> decodeRules(String txt) {
    try {
      final d = jsonDecode(txt);
      return (d is Map) ? d.cast<String, dynamic>() : <String, dynamic>{};
    } catch (_) {
      return <String, dynamic>{};
    }
  }
}
