/* ============================================================================
 * 阵容脚本生成引擎（独立模块，与 app-core.js / lineup-library.js 解耦）
 * ----------------------------------------------------------------------------
 * 用途：把「按波数生成脚本」这套规则做成可复用的纯引擎，供活动阵容（天下会）、
 *       以及后续寒冰 / 暗月 / 漩涡等其它脚本生成器套用。
 *
 * 两种用法：
 *   1) 纯生成（不依赖 DOM）：
 *        const lines = ScriptStyleEngine.render(ctx);          // 波数行文本
 *        const full  = ScriptStyleEngine.buildFull(ctx);       // 固定头 + 波数行 + 老马短名转换
 *   2) 带弹窗编辑器（复用默认 DOM id，或传自定义 dom 映射）：
 *        window.__llNewCtx = ScriptStyleEngine.createContext({ header, firstAct, ... });
 *        ScriptStyleEngine.bindUI();                           // 挂 __llNew* 兼容别名
 *
 * ctx 结构（所有业务参数都可通过 ctx 覆写， Defaults 见 DEFAULTS）：
 *   header        固定头（上阵/皮肤/魔化/战车…），不含波数行
 *   firstAct      首波动作串（如 '上巫医满,上天使满,'）
 *   firstCards    首波卡片数组（勾选光葫芦时逐张加光葫芦）
 *   hasShe        首波是否带「强制顺序上卡,」前缀
 *   guang         是否给首波全部卡加光葫芦
 *   bossTail      每10波块里 BOSS 所在尾数（默认9，可改8等；同时驱动逢N魔与智能换装）
 *   mojiu         { on, sprite, both, from, to, gap, times, gapSoul, timesSoul, tail }
 *                 逢N波打磨：sprite='魔精灵'|'魂精灵'，both=两者都要；tail 留空跟随 bossTail
 *   smartEquipOn  是否启用智能换装分段
 *   smartEquips   [{ from, to, tail, eqA, eqB }] 分段换装（tail 范围 1 ~ bossTail-1）
 *   huanEquips    { 41:'强袭', 141:'龙心', 191:'龙心' } 有指定精灵时的固定装备
 *   huanSprite    '幻精灵' 触发固定装备所需的精灵名
 *   rules         [{ w, type:'card'|'equip'|'ball'|'up'|'down', ... }] 手动规则（最高优先）
 *   cardOpts / ballOpts / equipOpts / lvOpts   编辑器下拉候选
 *   laoma         [[正则, 替换], ...] 老马短名转换表
 * ============================================================================ */
(function () {
    'use strict';

    // 默认业务参数（新活动可整体复用，也可按需覆写）
    const DEFAULTS = {
        maxWave: 200,
        bossTail: 9,                      // 每10波块的 BOSS 尾数（默认9=逢9魔，可自定义为8等）
        ballKind: 'ball',                 // 打精灵动作标记，用于同波排到最后
        jinglei: ['冰精灵','光精灵','魔精灵','木精灵','土精灵','雷精灵','暗精灵','幻精灵','魂精灵','彩精灵'],
        equipOpts: ['强袭','龙心','烟斗','圣剑'],
        lvOpts: ['满','1级','4级','不满'],
        huanSprite: '幻精灵',
        huanEquips: { 41: '强袭', 141: '龙心', 191: '龙心' },
        smartEquipDefaults: function () {
            return [{ from: 90, to: 189, tail: 1, eqA: '强袭', eqB: '烟斗' }];
        },
        mojiuDefaults: function () {
            return {
                on: false,
                sprite: '魔精灵',      // '魔精灵' | '魂精灵'
                both: false,           // 两者都要（需卡组同时有魔精灵和魂精灵）
                from: 49, to: 199,
                gap: 5, times: 100,    // 魔精灵打磨参数
                gapSoul: 3, timesSoul: 100, // 魂精灵打磨参数（默认每3秒100次）
                tail: null,            // 留空跟随 bossTail
                segs: []               // 额外打磨段（与段1同结构，各自独立 from/to/tail/精灵/参数）
            };
        },
        laoma: [[/邪能火炮/g,'火炮'],[/地精宝库/g,'宝库'],[/侏儒射线/g,'射线'],[/微型潜艇/g,'潜艇']]
    };

    const _SEL = 'background:rgba(0,0,0,.4);border:1px solid rgba(124,252,155,.3);color:#7cfc9b;border-radius:5px;padding:3px 5px;font-size:.74rem;';
    const _NUM = 'width:52px;background:rgba(0,0,0,.4);border:1px solid rgba(255,215,0,.3);color:#fff;border-radius:5px;padding:3px 5px;font-size:.74rem;';

    function _cfg(c) {
        const ctx = c || (typeof window !== 'undefined' && window.__llNewCtx) || {};
        return ctx;
    }
    function _hasSprite(c, key) {
        return ((c && c.ballOpts) || []).some(function (n) { return String(n).indexOf(key) >= 0; });
    }
    function _opts(arr, cur) {
        const list = (arr || []).slice();
        if (cur !== undefined && cur !== null && cur !== '' && list.indexOf(cur) < 0) list.push(cur); // 本地保存的规则跨组时仍回填原值
        return list.map(function (x) {
            return '<option value="'+x+'"'+(String(cur)===String(x)?' selected':'')+'>'+x+'</option>';
        }).join('');
    }
    function _clampWave(v, def, c) {
        const max = (c && c.maxWave) || DEFAULTS.maxWave;
        return Math.max(1, Math.min(max, parseInt(v, 10) || def));
    }
    // BOSS 尾数：限定 2~9（=1 时块内已无换装空间）
    function _clampBossTail(v, def) {
        return Math.max(2, Math.min(9, parseInt(v, 10) || def));
    }

    /* ---------- 纯生成：波数行 ---------- */
    function render(c0) {
        const c = _cfg(c0);
        if (!c) return '';
        const waveActs = {};
        const ballKind = c.ballKind || DEFAULTS.ballKind;
        function add(w, act, kind) { (waveActs[w] = waveActs[w] || []).push({ act: act, kind: kind || '' }); }

        // 首波：光葫芦勾选时所有卡先光葫芦再上满；有蛇女加「强制顺序上卡,」
        let firstAct = c.firstAct || '';
        if (c.guang) {
            const cards = (c.firstCards || []).slice();
            firstAct = cards.map(function (n) { return '光葫芦' + n; }).join(',') + ','
                     + cards.map(function (n) { return '上' + n + '满'; }).join(',') + ',';
        }
        if (c.hasShe) firstAct = '强制顺序上卡,' + firstAct;
        add(1, firstAct);

        // 逢N打磨（支持多段，后段覆盖前段同波）：可选魔精灵 / 魂精灵 / 两者都要；前提是当前卡组有对应精灵
        //   魔：每gap秒共times次魔精灵,预备手牌魔精灵,
        //   魂：每gapSoul秒共timesSoul次魂精灵,（不预备手牌魂）
        //   两者都要：魔 → 魂 → 预备手牌魔精灵（按用户示例顺序）
        //   停球 = 当前10波块打完后的整十波（如56/59打磨都60停球，BOSS打死后停，不是打磨+1波）
        const bossTail = _clampBossTail(c.bossTail, DEFAULTS.bossTail);
        const mj = c.mojiu;
        if (mj && mj.on) {
            const segs = [mj].concat(Array.isArray(mj.segs) ? mj.segs : []);
            const segByWave = {}; // 后段覆盖前段同波
            segs.forEach(function (sg) {
                if (!sg) return;
                const from = Math.max(1, parseInt(sg.from, 10) || 49);
                const to = Math.max(from, parseInt(sg.to, 10) || 199);
                const tail = (sg.tail !== undefined && sg.tail !== null && sg.tail !== '')
                    ? _clampBossTail(sg.tail, bossTail) : bossTail;
                const pickSoul = sg.sprite === '魂精灵';
                const wantMo = (!pickSoul || sg.both) && _hasSprite(c, '魔精灵');
                const wantHun = (pickSoul || sg.both) && _hasSprite(c, '魂精灵');
                if (!wantMo && !wantHun) return;
                for (let n = from; n <= to; n++) {
                    if (n % 10 === tail) segByWave[n] = { sg: sg, wantMo: wantMo, wantHun: wantHun };
                }
            });
            const stopDone = {};
            Object.keys(segByWave).map(Number).sort(function (a, b) { return a - b; }).forEach(function (n) {
                const x = segByWave[n], sg = x.sg;
                const gap = Math.max(0.01, parseFloat(sg.gap) || 5);
                const times = Math.max(1, parseInt(sg.times, 10) || 100);
                const gapSoul = Math.max(0.01, parseFloat(sg.gapSoul) || 3);
                const timesSoul = Math.max(1, parseInt(sg.timesSoul, 10) || 100);
                if (x.wantMo) add(n, '每' + gap + '秒共' + times + '次魔精灵,', ballKind);
                if (x.wantHun) add(n, '每' + gapSoul + '秒共' + timesSoul + '次魂精灵,', ballKind);
                if (x.wantMo) add(n, '预备手牌魔精灵,', ballKind);
                const stopW = Math.floor(n / 10) * 10 + 10;
                if (!stopDone[stopW]) { stopDone[stopW] = 1; add(stopW, '停球,'); }
            });
        }

        // 手动换装备的波数 → 手动最高优先，智能/默认同波跳过
        const manualEquipW = {};
        (c.rules || []).forEach(function (r) {
            if (r && r.type === 'equip' && r.w) manualEquipW[_clampWave(r.w, 1, c)] = 1;
        });

        // 智能换装分段：每10波一个抗性块，逢 bossTail 是BOSS，每块只在块内固定尾数换一次装备
        const smartEqMap = {};
        if (c.smartEquipOn) {
            (c.smartEquips || []).forEach(function (se) {
                if (!se) return;
                const tail = Math.max(1, Math.min(bossTail - 1, parseInt(se.tail, 10) || 1));
                const from = _clampWave(se.from, 1, c);
                const to = Math.max(from, _clampWave(se.to, 199, c));
                for (let w = Math.max(2, from); w <= to; w++) {
                    if (w === 1 || w % 10 !== tail) continue;
                    const boss = w + (bossTail - tail);
                    if (boss >= 190 && boss <= 199) continue;
                    smartEqMap[w] = (boss >= 10 && boss <= 80) ? (se.eqA || '强袭')
                        : ((Math.floor(boss / 10) % 2 === 1) ? (se.eqA || '强袭') : (se.eqB || '烟斗'));
                }
            });
        }

        // 有指定精灵（默认幻精灵）的组固定装备：不依赖智能换装开关，覆盖同波智能结果，手动仍优先
        const huanSprite = c.huanSprite !== undefined ? c.huanSprite : DEFAULTS.huanSprite;
        const huanEquips = c.huanEquips !== undefined ? c.huanEquips : DEFAULTS.huanEquips;
        if (huanSprite && _hasSprite(c, huanSprite)) {
            Object.keys(huanEquips).forEach(function (w) { smartEqMap[w] = huanEquips[w]; });
        }
        Object.keys(smartEqMap).map(Number).sort(function (a, b) { return a - b; }).forEach(function (w) {
            if (!manualEquipW[w]) add(w, '换' + smartEqMap[w] + ',');
        });

        // 手动规则
        (c.rules || []).forEach(function (r) {
            if (!r || !r.w) return;
            const w = _clampWave(r.w, 1, c);
            let act, kind = '';
            if (r.type === 'equip') act = '换' + (r.eq || '') + ',';
            else if (r.type === 'ball') {
                act = '每' + (r.gap || 5) + '秒共' + (r.times || 8) + '次' + (r.ball || '魔精灵') + ',预备手牌' + (r.ball || '魔精灵') + ',';
                kind = ballKind;
            }
            else if (r.type === 'up') act = '上' + (r.on || '') + (r.lv || '满') + ',';
            else if (r.type === 'down') act = '下' + (r.off || '') + ',';
            else act = '下' + (r.off || '') + ',上' + (r.on || '') + '满,';
            add(w, act, kind);
        });

        // 波数升序输出，同波合并，精灵动作排同波最后
        let s = '';
        Object.keys(waveActs).map(Number).sort(function (a, b) { return a - b; }).forEach(function (w) {
            const acts = waveActs[w];
            const normal = acts.filter(function (x) { return x.kind !== ballKind; }).map(function (x) { return x.act; }).join('');
            const balls = acts.filter(function (x) { return x.kind === ballKind; }).map(function (x) { return x.act; }).join('');
            s += w + ',' + normal + balls + '\n';
        });
        return s;
    }

    function buildFull(c0) {
        const c = _cfg(c0);
        if (!c) return '';
        let body = (c.header || '') + render(c);
        const laoma = c.laoma !== undefined ? c.laoma : DEFAULTS.laoma;
        (laoma || []).forEach(function (p) { body = body.replace(p[0], p[1]); });
        // 固定尾行（如天下会三行指令）：与正文空一行
        if (Array.isArray(c.tailLines) && c.tailLines.length) {
            body = body.replace(/\n+$/, '') + '\n\n' + c.tailLines.join('\n') + '\n';
        }
        return body;
    }

    function createContext(opts) {
        const o = opts || {};
        return {
            header: o.header || '',
            firstCards: (o.firstCards || []).slice(),
            firstAct: o.firstAct || '',
            hasShe: !!o.hasShe,
            guang: false,
            mojiu: o.mojiu || DEFAULTS.mojiuDefaults(),
            smartEquipOn: false,
            smartEquips: o.smartEquips || DEFAULTS.smartEquipDefaults(),
            huanSprite: o.huanSprite !== undefined ? o.huanSprite : DEFAULTS.huanSprite,
            huanEquips: o.huanEquips !== undefined ? o.huanEquips : DEFAULTS.huanEquips,
            cardOpts: o.cardOpts || [],
            ballOpts: o.ballOpts || [],
            equipOpts: o.equipOpts || DEFAULTS.equipOpts,
            lvOpts: o.lvOpts || DEFAULTS.lvOpts,
            laoma: o.laoma || DEFAULTS.laoma,
            tailLines: o.tailLines || [],
            maxWave: o.maxWave || DEFAULTS.maxWave,
            bossTail: _clampBossTail(o.bossTail, DEFAULTS.bossTail),
            ballKind: o.ballKind || DEFAULTS.ballKind,
            rules: []
        };
    }

    /* ---------- 本地偏好持久化：只记数字参数，绝不跨卡组记住勾选/精灵/规则 ---------- */
    const PREFS_KEY = 'TFJL_ScriptStylePrefs';
    function _prefNum(v, def) {
        const n = parseFloat(v);
        return isFinite(n) ? n : def;
    }
    function savePrefs(c) {
        if (typeof localStorage === 'undefined' || !c) return;
        const mj = c.mojiu || {};
        const d = {
            bossTail: _prefNum(c.bossTail, DEFAULTS.bossTail),
            mojiu: {
                from: _prefNum(mj.from, 49), to: _prefNum(mj.to, 199),
                gap: _prefNum(mj.gap, 5), times: _prefNum(mj.times, 100),
                gapSoul: _prefNum(mj.gapSoul, 3), timesSoul: _prefNum(mj.timesSoul, 100),
                segs: (Array.isArray(mj.segs) ? mj.segs : []).map(function (sg) {
                    return {
                        from: _prefNum(sg.from, 159), to: _prefNum(sg.to, 200), tail: _prefNum(sg.tail, 9),
                        gap: _prefNum(sg.gap, 5), times: _prefNum(sg.times, 100),
                        gapSoul: _prefNum(sg.gapSoul, 3), timesSoul: _prefNum(sg.timesSoul, 100)
                    };
                })
            },
            // 装备名是固定下拉（不随卡组变），保留便于复用；勾选状态 smartEquipOn 不存
            smartEquips: (c.smartEquips || []).map(function (se) {
                return {
                    from: _prefNum(se.from, 90), to: _prefNum(se.to, 189), tail: _prefNum(se.tail, 1),
                    eqA: se.eqA || '强袭', eqB: se.eqB || '烟斗'
                };
            })
        };
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(d)); } catch (e) {}
    }
    function applyPrefs(c) {
        if (typeof localStorage === 'undefined' || !c) return c;
        // 所有勾选/开关/精灵选择/手动规则一律恢复默认，避免跨卡组串状态
        c.guang = false;
        c.smartEquipOn = false;
        c.rules = [];
        if (c.mojiu) {
            c.mojiu.on = false;
            c.mojiu.both = false;
            c.mojiu.sprite = '魔精灵';
        }
        try {
            const d = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
            if (!d) return c;
            if (d.bossTail) c.bossTail = _clampBossTail(d.bossTail, DEFAULTS.bossTail);
            if (c.mojiu) {
                c.mojiu.tail = c.bossTail;
                const m = d.mojiu || {};
                ['from', 'to', 'gap', 'times', 'gapSoul', 'timesSoul'].forEach(function (k) {
                    if (m[k] !== undefined) c.mojiu[k] = m[k];
                });
                c.mojiu.segs = (Array.isArray(m.segs) ? m.segs : []).map(function (sg) {
                    return Object.assign(DEFAULTS.mojiuDefaults(), sg, { on: false, both: false, sprite: '魔精灵' });
                });
            }
            if (Array.isArray(d.smartEquips) && d.smartEquips.length && Array.isArray(c.smartEquips)) {
                c.smartEquips = d.smartEquips.map(function (se, i) {
                    return Object.assign({}, c.smartEquips[i] || DEFAULTS.smartEquipDefaults()[0], se);
                });
            }
        } catch (e) {}
        return c;
    }

    /* ---------- UI 编辑器（可复用，DOM id 可自定义） ---------- */
    function hint(msg, dom) {
        const el = document.getElementById((dom && dom.hint) || 'llNewHint');
        if (el) { el.textContent = msg || ''; if (msg) setTimeout(function () { if (el.textContent === msg) el.textContent = ''; }, 3500); }
    }

    function _syncTailLabels(c, dom) {
        if (typeof document === 'undefined') return;
        const d = dom || {};
        const tail = _clampBossTail(c && c.bossTail, DEFAULTS.bossTail);
        const inp = document.getElementById(d.bossTail || 'llNewBossTail');
        if (inp) inp.value = tail;
        const map = {};
        map[d.mojuTailHint || 'llNewMojuTailHint'] = String(tail);
        map[d.smartTailRange || 'llNewSmartTailRange'] = '1~' + (tail - 1);
        map[d.smartBossLabel || 'llNewSmartBossLabel'] = String(tail);
        Object.keys(map).forEach(function (id) {
            const el = document.getElementById(id);
            if (el) el.textContent = map[id];
        });
        const row = document.getElementById(d.smartRow || 'llNewSmartRow');
        if (row) {
            const tip = '每10波一个抗性块，尾数1~' + (tail - 1) + '避开逢' + tail + ' BOSS · 190~199定死龙心 · 后段覆盖前段 · 手动换装备优先';
            row.setAttribute('data-tip', tip); // 全站 title→data-tip 迁移后必须写 data-tip 才更新
            row.title = tip;
        }
    }

    function _syncMojuUIVis(c, dom) {
        if (typeof document === 'undefined') return;
        const d = dom || {}, mj = c.mojiu || DEFAULTS.mojiuDefaults();
        const soul = mj.sprite === '魂精灵';
        const moBox = document.getElementById(d.mojuMoParams || 'llNewMojuMoParams');
        const soulBox = document.getElementById(d.mojuSoulParams || 'llNewMojuSoulParams');
        if (moBox) moBox.style.display = (soul && !mj.both) ? 'none' : '';
        if (soulBox) soulBox.style.display = (soul || mj.both) ? '' : 'none';
    }

    // 把 ctx 里的偏好回填到弹窗控件（打开弹窗时调一次）
    function syncPrefsUI(c0, dom) {
        const c = _cfg(c0); if (!c || typeof document === 'undefined') return;
        const d = dom || {}, mj = c.mojiu || DEFAULTS.mojiuDefaults();
        const set = function (id, val, prop) { const el = document.getElementById(id); if (el) el[prop || 'value'] = val; };
        set(d.moju || 'llNewMoju', !!mj.on, 'checked');
        set(d.bossTail || 'llNewBossTail', c.bossTail || DEFAULTS.bossTail);
        set(d.mojuSprite || 'llNewMojuSprite', mj.sprite || '魔精灵');
        set(d.mojuBoth || 'llNewMojuBoth', !!mj.both, 'checked');
        set(d.mojuFrom || 'llNewMojuFrom', mj.from);
        set(d.mojuTo || 'llNewMojuTo', mj.to);
        set(d.mojuGap || 'llNewMojuGap', mj.gap);
        set(d.mojuTimes || 'llNewMojuTimes', mj.times);
        set(d.mojuGapSoul || 'llNewMojuGapSoul', mj.gapSoul);
        set(d.mojuTimesSoul || 'llNewMojuTimesSoul', mj.timesSoul);
        set(d.guang || 'llNewGuang', !!c.guang, 'checked');
        set(d.smartEquip || 'llNewSmartEquip', !!c.smartEquipOn, 'checked');
        _syncTailLabels(c, d);
        _syncMojuUIVis(c, d);
        renderMojuSegs(c, d);
    }

    function refresh(c0, dom) {
        const c = _cfg(c0); if (!c) return;
        const d = dom || {};
        _syncTailLabels(c, d);
        _syncMojuUIVis(c, d);
        renderMojuSegs(c, d);
        savePrefs(c);
        // 🔴 2026-12-24 规则云端共享：本组有cloudKey时同步写云端，供手机APP读取同一份规则
        try {
            if (c.cloudKey && window.ActivityScriptCloud) {
                window.ActivityScriptCloud.save(c.cloudKey, window.ActivityScriptCloud.exportRules(c));
            }
        } catch (e) {}
        const body = buildFull(c);
        const ta = document.getElementById(d.text || 'llGenScriptText');
        if (ta) ta.value = body;
        const box = document.getElementById(d.ruleList || 'llNewRuleList');
        if (box) {
            const cardArr = c.cardOpts || [];
            const ballArr = (c.ballOpts && c.ballOpts.length) ? c.ballOpts : ['魔精灵'];
            const equipArr = c.equipOpts || DEFAULTS.equipOpts;
            const lvArr = c.lvOpts || DEFAULTS.lvOpts;
            const fn = d.editFn || '__llNewRuleEdit';
            const delFn = d.delFn || '__llNewRuleDel';
            let h = '';
            (c.rules || []).forEach(function (r, i) {
                let ctl;
                if (r.type === 'equip') ctl = '<select onchange="window.'+fn+'('+i+',\'eq\',this.value)" style="'+_SEL+'">'+_opts(equipArr, r.eq)+'</select>';
                else if (r.type === 'ball') ctl = '<select onchange="window.'+fn+'('+i+',\'ball\',this.value)" style="'+_SEL+'">'+_opts(ballArr, r.ball)+'</select>'
                    + ' 每<input type="number" min="0.01" step="0.1" value="'+(r.gap||5)+'" onchange="window.'+fn+'('+i+',\'gap\',this.value)" style="'+_NUM+'" title="间隔秒数，支持小数如0.1">秒共'
                    + '<input type="number" min="1" value="'+(r.times||8)+'" onchange="window.'+fn+'('+i+',\'times\',this.value)" style="'+_NUM+'">次';
                else if (r.type === 'up') ctl = '<select onchange="window.'+fn+'('+i+',\'on\',this.value)" style="'+_SEL+'">'+_opts(cardArr, r.on)+'</select>'
                    + '<select onchange="window.'+fn+'('+i+',\'lv\',this.value)" style="'+_SEL+'">'+_opts(lvArr, r.lv||'满')+'</select>';
                else if (r.type === 'down') ctl = '<select onchange="window.'+fn+'('+i+',\'off\',this.value)" style="'+_SEL+'">'+_opts(cardArr, r.off)+'</select>';
                else ctl = '<select onchange="window.'+fn+'('+i+',\'off\',this.value)" style="'+_SEL+'">'+_opts(cardArr, r.off)+'</select> → '
                    + '<select onchange="window.'+fn+'('+i+',\'on\',this.value)" style="'+_SEL+'">'+_opts(cardArr, r.on)+'</select>';
                let pv;
                if (r.type === 'equip') pv = r.w+',换'+(r.eq||'')+',';
                else if (r.type === 'ball') pv = r.w+',每'+(r.gap||5)+'秒共'+(r.times||8)+'次'+(r.ball||'魔精灵')+',预备手牌'+(r.ball||'魔精灵')+',';
                else if (r.type === 'up') pv = r.w+',上'+(r.on||'')+(r.lv||'满')+',';
                else if (r.type === 'down') pv = r.w+',下'+(r.off||'')+',';
                else pv = r.w+',下'+(r.off||'')+',上'+(r.on||'')+'满,';
                h += '<div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin-bottom:5px;padding:5px;background:rgba(0,0,0,.25);border-radius:6px;">'
                    + '<input type="number" min="1" max="'+(c.maxWave||DEFAULTS.maxWave)+'" value="'+(r.w||1)+'" onchange="window.'+fn+'('+i+',\'w\',this.value)" style="'+_NUM+'" title="波数">'
                    + '<select onchange="window.'+fn+'('+i+',\'type\',this.value)" style="'+_SEL+'">'
                    + '<option value="card"'+(r.type==='card'?' selected':'')+'>换卡</option>'
                    + '<option value="equip"'+(r.type==='equip'?' selected':'')+'>换装备</option>'
                    + '<option value="ball"'+(r.type==='ball'?' selected':'')+'>扔球</option>'
                    + '<option value="up"'+(r.type==='up'?' selected':'')+'>上卡</option>'
                    + '<option value="down"'+(r.type==='down'?' selected':'')+'>下卡</option></select>'
                    + ctl
                    + '<span style="color:#4ecdc4;font-size:.7rem;font-family:monospace;">'+pv+'</span>'
                    + '<button onclick="window.'+delFn+'('+i+')" style="margin-left:auto;background:rgba(255,107,107,.15);border:1px solid rgba(255,107,107,.3);color:#ff8a80;border-radius:5px;padding:2px 7px;cursor:pointer;">✕</button></div>';
            });
            if (!c.rules || !c.rules.length) h = ''; // 空态不占行，保持脚本区尽量大
            box.innerHTML = h;
        }
    }

    function renderSmartSegs(c0, dom) {
        const box = document.getElementById((dom && dom.smartSegs) || 'llNewSmartSegs');
        const c = _cfg(c0); if (!box || !c) return;
        const equipArr = c.equipOpts || DEFAULTS.equipOpts;
        const fn = (dom && dom.setSmartFn) || '__llNewSetSmartEquip';
        const bossTail = _clampBossTail(c.bossTail, DEFAULTS.bossTail);
        const eqAEx = [3, 5, 7].map(function (d) { return d * 10 + bossTail; }).join('/') + '…';
        const eqBEx = [4, 6, 8].map(function (d) { return d * 10 + bossTail; }).join('/') + '…';
        const eqOpts = function (cur) { return _opts(equipArr, cur); };
        const _in = function (idx, k, val, w) {
            return '<input type="number" min="1" max="'+(c.maxWave||DEFAULTS.maxWave)+'" value="'+val+'" onchange="window.'+fn+'('+idx+',\''+k+'\',this.value)" style="width:48px;background:rgba(0,0,0,.4);border:1px solid rgba(255,215,0,.3);color:#fff;border-radius:5px;padding:3px 5px;font-size:.74rem;" title="'+w+'">';
        };
        let h = '';
        (c.smartEquips || []).forEach(function (se, i) {
            h += '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:3px;padding:3px 6px;background:rgba(255,215,0,.05);border-radius:6px;">'
                + '<span style="color:#ffd700;font-size:.7rem;">段' + (i + 1) + '</span>'
                + '<span style="color:rgba(255,255,255,.45);font-size:.68rem;">从</span>' + _in(i, 'from', se.from, '起始波')
                + '<span style="color:rgba(255,255,255,.45);font-size:.68rem;">到</span>' + _in(i, 'to', se.to, '结束波')
                + '<span style="color:rgba(255,255,255,.45);font-size:.68rem;">波，每块第</span>' + _in(i, 'tail', se.tail, '1~' + (bossTail - 1) + '，避开逢' + bossTail + ' BOSS')
                + '<span style="color:rgba(255,255,255,.45);font-size:.68rem;">波换：' + eqAEx + '</span>'
                + '<select onchange="window.'+fn+'('+i+',\'eqA\',this.value)" style="background:rgba(0,0,0,.4);border:1px solid rgba(255,215,0,.35);color:#ffd700;border-radius:5px;padding:3px 5px;font-size:.74rem;">' + eqOpts(se.eqA) + '</select>'
                + '<span style="color:rgba(255,255,255,.45);font-size:.68rem;">，' + eqBEx + '</span>'
                + '<select onchange="window.'+fn+'('+i+',\'eqB\',this.value)" style="background:rgba(0,0,0,.4);border:1px solid rgba(255,215,0,.35);color:#ffd700;border-radius:5px;padding:3px 5px;font-size:.74rem;">' + eqOpts(se.eqB) + '</select>'
                + (c.smartEquips.length > 1 ? '<button onclick="window.'+fn+'(\'del\','+i+')" style="margin-left:auto;background:rgba(255,107,107,.15);border:1px solid rgba(255,107,107,.3);color:#ff8a80;border-radius:5px;padding:2px 7px;cursor:pointer;font-size:.7rem;">✕</button>' : '')
                + '</div>';
        });
        box.innerHTML = h;
    }

    // 额外打磨段（段2+，与段1同结构，各自独立波数/尾数/精灵/参数）
    function renderMojuSegs(c0, dom) {
        const box = document.getElementById((dom && dom.mojuSegs) || 'llNewMojuSegs');
        const c = _cfg(c0); if (!box || !c) return;
        const fn = (dom && dom.setMojuSegFn) || '__llNewSetMojuSeg';
        const mj = c.mojiu || DEFAULTS.mojiuDefaults();
        const segs = Array.isArray(mj.segs) ? mj.segs : [];
        const _num = function (i, k, val, w, min, max, step) {
            return '<input type="number" min="' + (min || 1) + '" max="' + (max || (c.maxWave || 200)) + '"'
                + (step ? ' step="' + step + '"' : '') + ' value="' + val + '"'
                + ' onchange="window.' + fn + '(' + i + ',\'' + k + '\',this.value)" style="' + _NUM + '" title="' + w + '">';
        };
        let h = '';
        segs.forEach(function (sg, i) {
            const soul = sg.sprite === '魂精灵';
            const spriteSel = '<select onchange="window.' + fn + '(' + i + ',\'sprite\',this.value)" style="' + _SEL + '">'
                + '<option value="魔精灵"' + (soul ? '' : ' selected') + '>魔精灵</option>'
                + '<option value="魂精灵"' + (soul ? ' selected' : '') + '>魂精灵</option></select>';
            const moPart = '<span' + ((soul && !sg.both) ? ' style="display:none"' : '') + '>每'
                + _num(i, 'gap', sg.gap, '魔间隔秒', 0.01, undefined, '0.1') + '秒共'
                + _num(i, 'times', sg.times, '魔次数', 1) + '次魔，</span>';
            const soulPart = '<span' + ((soul || sg.both) ? '' : ' style="display:none"') + '>每'
                + _num(i, 'gapSoul', sg.gapSoul, '魂间隔秒', 0.01, undefined, '0.1') + '秒共'
                + _num(i, 'timesSoul', sg.timesSoul, '魂次数', 1) + '次魂，</span>';
            h += '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:3px;padding:3px 6px;background:rgba(255,138,128,.05);border-radius:6px;">'
                + '<span style="color:#ff8a80;font-size:.7rem;">段' + (i + 2) + '</span>'
                + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;">从</span>' + _num(i, 'from', sg.from, '起始波', 1)
                + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;">到</span>' + _num(i, 'to', sg.to, '结束波', 1)
                + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;">波，逢</span>' + _num(i, 'tail', sg.tail, '打磨波尾数(2~9)', 2, 9)
                + spriteSel
                + '<label style="display:inline-flex;align-items:center;gap:2px;color:#ce93d8;font-size:.66rem;cursor:pointer;"><input type="checkbox"' + (sg.both ? ' checked' : '') + ' onchange="window.' + fn + '(' + i + ',\'both\',this.checked)" style="cursor:pointer;">两者都要</label>'
                + moPart + soulPart
                + '<button onclick="window.' + fn + '(\'del\',' + i + ')" style="margin-left:auto;background:rgba(255,107,107,.15);border:1px solid rgba(255,107,107,.3);color:#ff8a80;border-radius:5px;padding:2px 7px;cursor:pointer;font-size:.7rem;">✕</button></div>';
        });
        box.innerHTML = h;
    }

    /* 绑定原有 __llNew* 兼容别名（lineup-library.js 弹窗直接沿用） */
    function bindUI(dom) {
        const d = dom || {};
        window.__llNewRender = function () { return render(window.__llNewCtx); };
        window.__llNewRefresh = function () { refresh(window.__llNewCtx, d); };
        window.__llNewHint = function (msg) { hint(msg, d); };
        window.__llNewSetGuang = function (on) {
            const c = window.__llNewCtx; if (!c) return;
            if (on && !_hasSprite(c, '光精灵')) {
                const box = document.getElementById(d.guang || 'llNewGuang'); if (box) box.checked = false;
                hint('⚠ 当前阵容没有光精灵，光葫芦不可用', d); return;
            }
            c.guang = !!on; hint('', d); window.__llNewRefresh();
        };
        // 按当前选择算出需要的精灵，卡组缺哪个就拒绝并提示
        function _needSprites(c, sprite, both) {
            const need = [];
            if (sprite !== '魂精灵' || both) need.push('魔精灵');
            if (sprite === '魂精灵' || both) need.push('魂精灵');
            return need;
        }
        function _missingSprites(c, sprite, both) {
            return _needSprites(c, sprite, both).filter(function (n) { return !_hasSprite(c, n); });
        }
        window.__llNewSetMojiuSprite = function (v) {
            const c = window.__llNewCtx; if (!c) return;
            if (!c.mojiu) c.mojiu = DEFAULTS.mojiuDefaults();
            const miss = _missingSprites(c, v, c.mojiu.both);
            if (miss.length) {
                const sel = document.getElementById(d.mojuSprite || 'llNewMojuSprite');
                if (sel) sel.value = _hasSprite(c, '魔精灵') ? '魔精灵' : '魂精灵';
                hint('⚠ 当前卡组没有' + miss.join('和') + '，不可选', d); return;
            }
            c.mojiu.sprite = v; hint('', d); window.__llNewRefresh();
        };
        window.__llNewSetMojiuBoth = function (on) {
            const c = window.__llNewCtx; if (!c) return;
            if (!c.mojiu) c.mojiu = DEFAULTS.mojiuDefaults();
            if (on) {
                const miss = _missingSprites(c, c.mojiu.sprite, true);
                if (miss.length) {
                    const box = document.getElementById(d.mojuBoth || 'llNewMojuBoth');
                    if (box) box.checked = false;
                    hint('⚠ 当前卡组没有' + miss.join('和') + '，两者都要不可用', d); return;
                }
            }
            c.mojiu.both = !!on; hint('', d); window.__llNewRefresh();
        };
        window.__llNewSetMojiu = function (k, v) {
            const c = window.__llNewCtx; if (!c) return;
            if (!c.mojiu) c.mojiu = DEFAULTS.mojiuDefaults();
            if (k === 'on') {
                if (v) {
                    const miss = _missingSprites(c, c.mojiu.sprite, c.mojiu.both);
                    if (miss.length) {
                        const box = document.getElementById(d.moju || 'llNewMoju'); if (box) box.checked = false;
                        hint('⚠ 当前卡组没有' + miss.join('和') + '，自动打磨不可用', d); return;
                    }
                }
                c.mojiu.on = !!v; hint('', d);
            }
            else if (k === 'sprite') { window.__llNewSetMojiuSprite(v); return; }
            else if (k === 'both') { window.__llNewSetMojiuBoth(v); return; }
            else if (k === 'from') c.mojiu.from = Math.max(1, parseInt(v, 10) || 49);
            else if (k === 'to') c.mojiu.to = Math.max(1, parseInt(v, 10) || 199);
            else if (k === 'times') c.mojiu.times = Math.max(1, parseInt(v, 10) || 100);
            else if (k === 'gap') c.mojiu.gap = Math.max(0.01, parseFloat(v) || 5);
            else if (k === 'timesSoul') c.mojiu.timesSoul = Math.max(1, parseInt(v, 10) || 100);
            else if (k === 'gapSoul') c.mojiu.gapSoul = Math.max(0.01, parseFloat(v) || 3);
            else if (k === 'tail') { c.bossTail = _clampBossTail(v, DEFAULTS.bossTail); c.mojiu.tail = c.bossTail; window.__llNewSetBossTail(c.bossTail); return; }
            window.__llNewRefresh();
        };
        // 统一改「逢几波」（同时驱动逢N魔与智能换装 BOSS 尾数）
        window.__llNewSetBossTail = function (v) {
            const c = window.__llNewCtx; if (!c) return;
            const tail = _clampBossTail(v, DEFAULTS.bossTail);
            c.bossTail = tail;
            if (c.mojiu) c.mojiu.tail = tail;
            (c.smartEquips || []).forEach(function (se) { if (se) se.tail = Math.min(tail - 1, parseInt(se.tail, 10) || 1); });
            const inp = document.getElementById(d.bossTail || 'llNewBossTail');
            if (inp) inp.value = tail;
            window.__llNewRenderSmartSegs();
            window.__llNewRefresh();
        };
        window.__llNewSetSmartEquip = function (idx, k, v) {
            const c = window.__llNewCtx; if (!c) return;
            if (!c.smartEquips) c.smartEquips = DEFAULTS.smartEquipDefaults();
            if (idx === 'on') { c.smartEquipOn = (v === undefined) ? !!k : !!v; window.__llNewRefresh(); return; }
            if (idx === 'add') {
                const last = c.smartEquips[c.smartEquips.length - 1] || { to: 189, tail: 1, eqA: '强袭', eqB: '烟斗' };
                const maxTail = _clampBossTail(c.bossTail, DEFAULTS.bossTail) - 1;
                c.smartEquips.push({ from: Math.min(c.maxWave||200, parseInt(last.to, 10) || 189), to: 199, tail: Math.min(maxTail, parseInt(last.tail, 10) || 1), eqA: last.eqA || '强袭', eqB: last.eqB || '烟斗' });
                window.__llNewRenderSmartSegs(); window.__llNewRefresh(); return;
            }
            if (idx === 'del') {
                if (c.smartEquips.length <= 1) return;
                c.smartEquips.splice(parseInt(k, 10), 1);
                window.__llNewRenderSmartSegs(); window.__llNewRefresh(); return;
            }
            const i = parseInt(idx, 10), se = c.smartEquips[i]; if (!se) return;
            if (k === 'tail') se.tail = Math.max(1, Math.min(_clampBossTail(c.bossTail, DEFAULTS.bossTail) - 1, parseInt(v, 10) || 1));
            else if (k === 'from') se.from = _clampWave(v, 1, c);
            else if (k === 'to') se.to = _clampWave(v, 199, c);
            else if (k === 'eqA' || k === 'eqB') se[k] = v;
            window.__llNewRenderSmartSegs(); window.__llNewRefresh();
        };
        window.__llNewRenderSmartSegs = function () { renderSmartSegs(window.__llNewCtx, d); };
        window.__llNewRenderMojuSegs = function () { renderMojuSegs(window.__llNewCtx, d); };
        // 额外打磨段：与智能换装一样可「＋加一段 / ✕删段」，每段独立波数/尾数/精灵/参数
        window.__llNewSetMojuSeg = function (idx, k, v) {
            const c = window.__llNewCtx; if (!c) return;
            if (!c.mojiu) c.mojiu = DEFAULTS.mojiuDefaults();
            if (!Array.isArray(c.mojiu.segs)) c.mojiu.segs = [];
            const segs = c.mojiu.segs, mj = c.mojiu;
            if (idx === 'add') {
                const last = segs[segs.length - 1] || mj;
                const from = Math.min(159, Math.max(1, (parseInt(last.to, 10) || 99) + 1));
                segs.push({
                    from: from, to: c.maxWave || 200,
                    tail: (mj.tail !== undefined && mj.tail !== null) ? mj.tail : (c.bossTail || DEFAULTS.bossTail),
                    sprite: mj.sprite || '魔精灵', both: !!mj.both,
                    gap: mj.gap || 5, times: mj.times || 100,
                    gapSoul: mj.gapSoul || 3, timesSoul: mj.timesSoul || 100
                });
                window.__llNewRenderMojuSegs(); window.__llNewRefresh(); return;
            }
            if (idx === 'del') {
                segs.splice(parseInt(k, 10), 1);
                window.__llNewRenderMojuSegs(); window.__llNewRefresh(); return;
            }
            const i = parseInt(idx, 10), sg = segs[i]; if (!sg) return;
            if (k === 'sprite') {
                const miss = _missingSprites(c, v, sg.both);
                if (miss.length) { hint('⚠ 当前卡组没有' + miss.join('和') + '，不可选', d); window.__llNewRenderMojuSegs(); return; }
                sg.sprite = v;
            } else if (k === 'both') {
                if (v) {
                    const miss = _missingSprites(c, sg.sprite, true);
                    if (miss.length) { hint('⚠ 当前卡组没有' + miss.join('和') + '，两者都要不可用', d); window.__llNewRenderMojuSegs(); return; }
                }
                sg.both = !!v;
            } else if (k === 'from') sg.from = _clampWave(v, 1, c);
            else if (k === 'to') sg.to = _clampWave(v, c.maxWave || 200, c);
            else if (k === 'tail') sg.tail = _clampBossTail(v, c.bossTail || DEFAULTS.bossTail);
            else if (k === 'gap') sg.gap = Math.max(0.01, parseFloat(v) || 5);
            else if (k === 'times') sg.times = Math.max(1, parseInt(v, 10) || 100);
            else if (k === 'gapSoul') sg.gapSoul = Math.max(0.01, parseFloat(v) || 3);
            else if (k === 'timesSoul') sg.timesSoul = Math.max(1, parseInt(v, 10) || 100);
            hint('', d); window.__llNewRenderMojuSegs(); window.__llNewRefresh();
        };
        window.__llNewRuleAdd = function () {
            const c = window.__llNewCtx; if (!c) return;
            c.rules = c.rules || [];
            const cards = c.cardOpts || [];
            c.rules.push({ w: 199, type: 'card', off: cards[0] || '', on: cards[1] || cards[0] || '' });
            window.__llNewRefresh();
        };
        window.__llNewRuleDel = function (i) {
            const c = window.__llNewCtx; if (!c) return;
            c.rules.splice(i, 1); window.__llNewRefresh();
        };
        window.__llNewRuleEdit = function (i, k, v) {
            const c = window.__llNewCtx; if (!c || !c.rules[i]) return;
            if (k === 'w') c.rules[i].w = _clampWave(v, 1, c);
            else if (k === 'gap') c.rules[i].gap = Math.max(0.01, parseFloat(v)||5);
            else if (k === 'times') c.rules[i].times = Math.max(1, parseInt(v,10)||8);
            else c.rules[i][k] = v;
            window.__llNewRefresh();
        };
        window.__llNewSyncPrefsUI = function () { syncPrefsUI(window.__llNewCtx, d); };
    }

    window.ScriptStyleEngine = {
        DEFAULTS: DEFAULTS,
        render: render,
        buildFull: buildFull,
        createContext: createContext,
        savePrefs: savePrefs,
        applyPrefs: applyPrefs,
        syncPrefsUI: syncPrefsUI,
        refresh: refresh,
        renderSmartSegs: renderSmartSegs,
        renderMojuSegs: renderMojuSegs,
        hint: hint,
        bindUI: bindUI
    };
    // 默认绑定一次，确保 lineup-library.js 打开弹窗时兼容别名已就绪
    bindUI();
})();
