/* ============================================================================
 * 活动阵容脚本规则云端共享（2026-12-24）
 * ----------------------------------------------------------------------------
 * 用途：把「天下会·按波数」脚本编辑器的规则/参数按活动组存到云端 Gist，
 *       让 web 与手机 APP 打开同一组(如 activity_d1_A)时沿用同一份规则。
 *
 * 存储：主 Gist a32a0628… 的 activity_script_rules.json
 *   结构：{ v:1, ts, groups: { "activity_d1_A": { ...rules }, ... } }
 *   规则对象只含可序列化的编辑参数，不含 header/firstCards/cardOpts 等卡组现场数据。
 *
 * 策略：本地缓存秒开，后台静默读云端覆盖；编辑后写本地 + 防抖写云端。
 * ============================================================================ */
(function () {
    'use strict';
    const GID = 'a32a0628bd9275f3a4922cd12cf298c9';
    const FILE = 'activity_script_rules.json';
    const LOCAL_KEY = 'TFJL_ActivityScriptRules';
    const RAW_URLS = [
        'https://gist.githubusercontent.com/gyq-svip/' + GID + '/raw/' + FILE,
        'https://gist.githubusercontent.com/raw/' + GID + '/' + FILE
    ];
    let _cache = null;
    let _saveTimer = null;
    let _pending = null;

    function _tok() {
        try { return (typeof getGistToken === 'function') ? getGistToken() : ''; } catch (e) { return ''; }
    }
    function _num(v, def) { const n = parseFloat(v); return isFinite(n) ? n : def; }
    function _readLocal() {
        try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); } catch (e) { return null; }
    }
    function _writeLocal(d) {
        try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)); } catch (e) {}
    }
    function _norm(d) {
        if (!d || typeof d !== 'object') return { v: 1, ts: 0, groups: {} };
        if (!d.groups || typeof d.groups !== 'object') d.groups = {};
        return d;
    }
    async function _readCloud() {
        for (const u of RAW_URLS) {
            try {
                const r = await fetch(u + '?x=' + Date.now(), { cache: 'no-store' });
                if (r.ok) {
                    const txt = await r.text();
                    if (txt && txt.trim().startsWith('{')) return _norm(JSON.parse(txt));
                }
            } catch (e) {}
        }
        return null;
    }
    async function _writeCloud(d) {
        const token = _tok();
        if (!token) return false;
        try {
            const r = await fetch('https://api.github.com/gists/' + GID, {
                method: 'PATCH',
                headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': 'token ' + token },
                body: JSON.stringify({ files: { [FILE]: { content: JSON.stringify(d, null, 2) } } })
            });
            return r.ok;
        } catch (e) { return false; }
    }
    async function loadAll() {
        if (_cache) return _cache;
        const local = _norm(_readLocal());
        _cache = local;
        // 后台静默读云端覆盖（不阻塞调用方秒开）
        _readCloud().then(function (cloud) {
            if (cloud && cloud.ts >= (local.ts || 0)) {
                _cache = cloud;
                _writeLocal(cloud);
            }
        });
        return local;
    }
    async function refresh() {
        const cloud = await _readCloud();
        if (cloud) { _cache = cloud; _writeLocal(cloud); }
        return _cache || _norm(_readLocal());
    }
    function get(key) {
        const d = _cache || _norm(_readLocal());
        return d.groups[key] || null;
    }
    function save(key, rules) {
        if (!key || !rules) return;
        if (!_cache) _cache = _norm(_readLocal());
        _cache.groups[key] = rules;
        _cache.ts = Date.now();
        _writeLocal(_cache);
        // 防抖写云端（连续改参数只发一次，避免撞GitHub限流）
        clearTimeout(_saveTimer);
        _saveTimer = setTimeout(async function () {
            const snap = _pending || _cache;
            _pending = null;
            if (snap) await _writeCloud(snap);
        }, 1200);
        _pending = _cache;
    }
    function groupKey(tab, lid, side) {
        return [tab || 'activity', lid || '', side || 'A'].join('_');
    }
    // 从引擎 ctx 导出可序列化的规则对象
    function exportRules(c) {
        if (!c) return {};
        const mj = c.mojiu || {};
        return {
            bossTail: c.bossTail,
            guang: !!c.guang,
            smartEquipOn: !!c.smartEquipOn,
            mojiu: {
                on: !!mj.on, sprite: mj.sprite || '魔精灵', both: !!mj.both,
                from: _num(mj.from, 49), to: _num(mj.to, 199),
                gap: _num(mj.gap, 5), times: _num(mj.times, 100),
                gapSoul: _num(mj.gapSoul, 3), timesSoul: _num(mj.timesSoul, 100),
                segs: (Array.isArray(mj.segs) ? mj.segs : []).map(function (s) {
                    return {
                        from: _num(s.from, 159), to: _num(s.to, 200), tail: _num(s.tail, 9),
                        sprite: s.sprite || '魔精灵', both: !!s.both,
                        gap: _num(s.gap, 5), times: _num(s.times, 100),
                        gapSoul: _num(s.gapSoul, 3), timesSoul: _num(s.timesSoul, 100)
                    };
                })
            },
            smartEquips: (c.smartEquips || []).map(function (s) {
                return {
                    from: _num(s.from, 90), to: _num(s.to, 189), tail: _num(s.tail, 1),
                    eqA: s.eqA || '强袭', eqB: s.eqB || '烟斗'
                };
            }),
            rules: (c.rules || []).map(function (r) { return Object.assign({}, r); })
        };
    }
    // 把云端规则应用到 ctx（按当前卡组精灵校验，避免选了卡组没有的精灵）
    function applyRules(c, rules) {
        if (!c || !rules) return c;
        const mj = c.mojiu || (c.mojiu = {});
        if (rules.bossTail) c.bossTail = rules.bossTail;
        c.guang = !!rules.guang;
        c.smartEquipOn = !!rules.smartEquipOn;
        const rm = rules.mojiu || {};
        const hasMo = (c.ballOpts || []).some(function (n) { return String(n).indexOf('魔精灵') >= 0; });
        const hasHun = (c.ballOpts || []).some(function (n) { return String(n).indexOf('魂精灵') >= 0; });
        mj.on = !!rm.on; mj.both = !!rm.both;
        mj.sprite = rm.sprite || '魔精灵';
        if (mj.sprite === '魂精灵' && !hasHun) mj.sprite = '魔精灵';
        if (mj.both && (!hasMo || !hasHun)) mj.both = false;
        if (mj.on) {
            const needMo = mj.sprite !== '魂精灵' || mj.both;
            const needHun = mj.sprite === '魂精灵' || mj.both;
            if ((needMo && !hasMo) || (needHun && !hasHun)) mj.on = false;
        }
        ['from', 'to', 'gap', 'times', 'gapSoul', 'timesSoul'].forEach(function (k) {
            if (rm[k] !== undefined) mj[k] = rm[k];
        });
        mj.tail = c.bossTail;
        mj.segs = (Array.isArray(rm.segs) ? rm.segs : []).filter(function (s) {
            const sp = s.sprite || '魔精灵';
            return (sp !== '魂精灵' || hasHun) && (!s.both || (hasMo && hasHun));
        }).map(function (s) { return Object.assign({}, s); });
        if (Array.isArray(rules.smartEquips) && rules.smartEquips.length) {
            c.smartEquips = rules.smartEquips.map(function (s) { return Object.assign({}, s); });
        }
        c.rules = (Array.isArray(rules.rules) ? rules.rules : []).map(function (r) { return Object.assign({}, r); });
        return c;
    }
    window.ActivityScriptCloud = {
        loadAll: loadAll, refresh: refresh, get: get, save: save,
        groupKey: groupKey, exportRules: exportRules, applyRules: applyRules, FILE: FILE
    };
})();
