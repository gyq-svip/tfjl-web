// ============================================================
// 📚 阵容图库 v2（2026-09-22）
//   悬浮窗：可拖动 + 可缩放（resize:both）。左卡组（主页同款卡槽渲染管线，右键换肤/等级/融合）右笔记。
//   🚢 大航海：单人 10 卡 ×223 套，战车 + 219/229/230/其他 波备注
//   🏆 活动阵容：双人 A/B 轮转（天数自适应）
//   数据共享：lineup-data.js；个人设置（等级/皮肤/融合/战车/笔记）localStorage tfjl_lineup_local_v1
// ============================================================
(function () {
    const LS_KEY = 'tfjl_lineup_local_v1';
    const state = { tab: 'act', q: '', page: 1, open: {}, menuFor: null, sailFavOnly: false };   // 🔴 2026-12-22 用户要求：默认打开「🏆活动阵容」tab（原为精选）

    function _load() { let o; try { o = JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch (e) { o = {}; } _migrateScripts(o); return o; }
    // 🔴 2026-12-02 exe(桌面)磁盘兜底：WebView localStorage 关掉软件可能丢 → 同时写一份 D 盘 JSON
    const _LL_DISK_FILE = 'D:\\withfriends\\塔防精灵助手数据\\lineupLocal.json';
    let _llDiskBusy = false, _llDiskPending = null;
    function _save(o) {
        try { localStorage.setItem(LS_KEY, JSON.stringify(o)); window.__llRev = (window.__llRev || 0) + 1; } catch (e) {}
        // Tauri 环境：立即写盘（笔记/绿点等关键设置关软件不能丢）；写盘是异步的，串行化避免乱序
        if (typeof window.writeTextFile === 'function') {
            const snapshot = JSON.stringify(o);
            if (_llDiskBusy) { _llDiskPending = snapshot; return; }
            _llDiskBusy = true;
            try {
                Promise.resolve(window.writeTextFile(_LL_DISK_FILE, snapshot)).catch(function () {}).then(function () {
                    _llDiskBusy = false;
                    if (_llDiskPending) { const p = _llDiskPending; _llDiskPending = null; _saveRawDisk(p); }
                });
            } catch (e) { _llDiskBusy = false; }
        }
    }
    function _saveRawDisk(snapshot) {
        _llDiskBusy = true;
        try {
            Promise.resolve(window.writeTextFile(_LL_DISK_FILE, snapshot)).catch(function () {}).then(function () {
                _llDiskBusy = false;
                if (_llDiskPending) { const p = _llDiskPending; _llDiskPending = null; _saveRawDisk(p); }
            });
        } catch (e) { _llDiskBusy = false; }
    }
    // 启动时从磁盘恢复（仅当 localStorage 为空时，避免覆盖本机已有数据）
    async function _restoreFromDisk() {
        if (typeof window.readTextFile !== 'function') return;
        try {
            const txt = await window.readTextFile(_LL_DISK_FILE);
            if (!txt) return;
            const d = JSON.parse(txt);
            if (d && typeof d === 'object' && Object.keys(d).length) {
                // 磁盘是每次 _save 时的完整快照（最新）→ 直接覆盖 localStorage，确保关软件后不丢
                localStorage.setItem(LS_KEY, JSON.stringify(d));
                window.__llRev = (window.__llRev || 0) + 1;
                try { if (typeof showToast === 'function') showToast('已从磁盘恢复图库设置（笔记/绿点/等级）', 'info'); } catch (e2) {}
                if (typeof _renderList === 'function') _renderList();
            }
        } catch (e) {}
    }
    setTimeout(function () { try { _restoreFromDisk(); } catch (e) {} }, 300);
    // 🔴 2026-12-02 大航海波次笔记：全局事件委托兜底（不依赖内联 oninput，exe WebView 更稳）
    document.addEventListener('input', function (e) {
        try {
            const t = e.target;
            if (!t || !t.getAttribute) return;
            const key = t.getAttribute('data-notekey');
            if (!key) return;
            const lid = t.getAttribute('data-notelid') || '';
            window._llSet('sailing', lid, 'notes', key, t.value);
        } catch (e2) {}
    }, false);
    // 🔴 2026-09-23 单脚本 → 多脚本迁移：旧字段 script/scriptUrl/scriptName 合并成 scripts 数组（兼容老数据）
    function _migrateScripts(o) {
        let changed = false;
        const act = o.activity || {};
        Object.keys(act).forEach(function (d) {
            const s = act[d];
            if (s && !Array.isArray(s.scripts) && (s.script !== undefined || s.scriptUrl !== undefined)) {
                const arr = [];
                if (s.script !== undefined || s.scriptUrl !== undefined) {
                    arr.push({ id: 's' + Date.now() + Math.random().toString(36).slice(2, 5), name: s.scriptName || '阵容脚本', content: s.script || '', url: s.scriptUrl || '', shared: !!s.scriptUrl });
                }
                s.scripts = arr; delete s.script; delete s.scriptUrl; delete s.scriptName; changed = true;
            }
        });
        if (changed) _save(o);
    }
    function _newSid() { return 's' + Date.now() + Math.random().toString(36).slice(2, 6); }
    function _dayScripts(id) { const L = _slot('activity', id); return Array.isArray(L.scripts) ? L.scripts : []; }
    function _upsertScript(id, scr) {
        const o = _load(); o.activity = o.activity || {}; o.activity[id] = o.activity[id] || {};
        const arr = Array.isArray(o.activity[id].scripts) ? o.activity[id].scripts : [];
        const i = arr.findIndex(function (x) { return x.id === scr.id; });
        if (i >= 0) arr[i] = scr; else arr.push(scr);
        o.activity[id].scripts = arr; _save(o); if (window._llRenderScripts) window._llRenderScripts(id);
    }
    function _delScript(id, sid) {
        const o = _load(); const arr = (o.activity[id] && o.activity[id].scripts) || [];
        const left = arr.filter(function (x) { return x.id !== sid; });
        if (left.length) o.activity[id].scripts = left; else delete o.activity[id].scripts;
        _save(o); if (window._llRenderScripts) window._llRenderScripts(id);
    }
    // ---------- 🔴 2026-09-23 云端共享索引（与需求墙同用一个主 Gist；只存元数据，正文在各自脚本 Gist） ----------
    // 目的：上传分享后所有人（含网页端）在该天下都能看到，而不是只存本机
    const _LL_IDX_GIST = (typeof window.TFJL_MASTER_GIST_ID === 'string' && window.TFJL_MASTER_GIST_ID) || 'a32a0628bd9275f3a4922cd12cf298c9';
    const _LL_IDX_FILE = 'lineup_scripts.json';
    let _llCloudCache = null;      // { data, ts } 内存缓存 5 分钟
    function _llTok() { try { return (typeof window.getGistToken === 'function') ? (window.getGistToken() || '') : ''; } catch (e) { return ''; } }
    function _llAuthor() { try { return localStorage.getItem('TFJL_UserName') || '匿名'; } catch (e) { return '匿名'; } }
    async function _llIdxLoad() {
        const tok = _llTok(); if (!tok) return null;
        try {
            const r = await fetch('https://api.github.com/gists/' + _LL_IDX_GIST, { headers: { 'Accept': 'application/vnd.github.v3+json', 'Authorization': 'token ' + tok } });
            if (!r.ok) return null;
            const d = await r.json();
            const f = d.files && d.files[_LL_IDX_FILE];
            if (!f) return {};
            let txt = f.content;
            if (f.truncated) txt = await fetch(f.raw_url).then(function (x) { return x.text(); });
            try { return JSON.parse(txt) || {}; } catch (e) { return {}; }
        } catch (e) { return null; }
    }
    async function _llIdxSave(data) {
        const tok = _llTok(); if (!tok) return false;
        try {
            const r = await fetch('https://api.github.com/gists/' + _LL_IDX_GIST, {
                method: 'PATCH',
                headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': 'token ' + tok },
                body: JSON.stringify({ files: { [_LL_IDX_FILE]: { content: JSON.stringify(data) } } })
            });
            return r.ok;
        } catch (e) { return false; }
    }
    // 读-改-写 + 重试（Gist 无锁，并发 PATCH 会互相覆盖 → 每次先读最新再写回）
    async function _llIdxMutate(fn) {
        for (let i = 0; i < 3; i++) {
            const d = await _llIdxLoad();
            if (!d) return false;
            try { fn(d); } catch (e) { return false; }
            if (await _llIdxSave(d)) { _llCloudCache = { data: d, ts: Date.now() }; return true; }
            await new Promise(function (r) { setTimeout(r, 400 * (i + 1)); });
        }
        return false;
    }
    // 某天的云端脚本（带缓存）
    async function _llCloudOf(id) {
        if (_llCloudCache && Date.now() - _llCloudCache.ts < 300000) return (_llCloudCache.data && _llCloudCache.data[id]) || [];
        const d = await _llIdxLoad();
        if (d) _llCloudCache = { data: d, ts: Date.now() };
        return (d && d[id]) || [];
    }
    // 本机 + 云端合并（按 url 去重：本机已有的不再重复显示）
    async function _llDayScriptsAll(id) {
        const local = _dayScripts(id);
        let cloud = [];
        try { cloud = await _llCloudOf(id); } catch (e) { cloud = []; }
        const seen = {};
        local.forEach(function (s) { if (s && s.url) seen[s.url] = 1; });
        const extra = (cloud || []).filter(function (c) { return c && c.url && !seen[c.url]; }).map(function (c) {
            return { id: c.id || ('c' + String(c.url).slice(-10)), name: c.name || '云端脚本', url: c.url, content: '', shared: true, cloud: true, author: c.author || '' };
        });
        return local.concat(extra);
    }
    // 按 sid 查找（本机 + 云端都能找到）
    async function _llFindScript(id, sid) {
        const arr = await _llDayScriptsAll(id);
        return arr.find(function (x) { return x.id === sid; }) || null;
    }
    // 后台预热云端索引 + 刷新所有可见列表
    async function _llRefreshCloud() {
        try { await _llCloudOf('__warm__'); } catch (e) {}
        const els = document.querySelectorAll('[id^="llScripts-"]');
        for (let i = 0; i < els.length; i++) { const id = els[i].id.replace('llScripts-', ''); if (typeof _llRenderScripts === 'function') await _llRenderScripts(id); }
        const dlg = document.getElementById('llScriptDlg');
        if (dlg && dlg.dataset.day && typeof _llScriptDlg === 'function') _llScriptDlg(dlg.dataset.day);
    }
    function _slot(tab, id) {
        const o = _load();
        o[tab] = o[tab] || {};
        o[tab][id] = o[tab][id] || {};
        return o[tab][id];
    }
    function _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    // 🔴 2026-10-13 A/B 独立存储：融合/皮肤按「英雄#阵营(my/teammate)」键，使同一天 A、B 两组的同名英雄互不干扰。
    //    读取带旧数据兼容：优先「英雄#阵营」新键，回退旧「英雄」键（升级前的数据仍可命中）。
    function _fusOf(L, hero, side) {
        side = side || 'my';
        if (L && L.fus) {
            if (L.fus[hero + '#' + side] != null) return L.fus[hero + '#' + side];
            if (L.fus[hero] != null) return L.fus[hero];
        }
        return '';
    }
    function _skinOf(L, hero, side) {
        side = side || 'my';
        if (L && L.skin) {
            if (L.skin[hero + '#' + side] != null) return L.skin[hero + '#' + side];
            if (L.skin[hero] != null) return L.skin[hero];
        }
        return '';
    }
    // 暴露给主页设置弹窗（showLevelDropdown）读取图库个人皮肤，使 A/B 高亮正确
    window._llGetSlotSkin = function (tab, lid, hero, side) {
        const o = _load(); const L = (o[tab] && o[tab][lid]) || {};
        return _skinOf(L, hero, side);
    };
    // 🟢 2026-11-06 英雄名统一：图库一律归一到官方名（邪能火炮/地精宝库/侏儒射线/微型潜艇）。
    //    历史阵容数据里仍是老马短名（火炮/宝库/射线/潜艇）→ 由 toOfficialHeroName 兜底转换。
    const _ALIASES = { '火炮': '邪能火炮', '宝库': '地精宝库', '射线': '侏儒射线', '潜艇': '微型潜艇' };
    function _norm(h) {
      if (typeof toOfficialHeroName === 'function') { try { return toOfficialHeroName(h); } catch (e) {} }
      return _ALIASES[h] || h;
    }
    // 🔴 2026-09-23 功能埋点（与主页 __recordFeatureUse 同一 buffer，管理员可在「按 Gist×功能 TOP」看到使用情况）
    function _llTrack(fn) { try { if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse(fn); } catch (e) {} }
    function _escJs(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); }
    // 🔴 2026-10-13 活动阵容支持云端下发：管理员在「🏆 活动阵容」页保存到 Gist（activity_lineup.json），
    //    这里优先用云端数据覆盖本地 lineup-data.js（联网即更新，不用改代码/重新部署）
    function _data() {
        const L = (window.LINEUP_LIBRARY && window.LINEUP_LIBRARY.sailing) ? window.LINEUP_LIBRARY : { sailing: [], activity: [] };
        const ov = window.__ACT_LINEUP_REMOTE;
        if (ov && Array.isArray(ov.list) && ov.list.length) {
            return { sailing: L.sailing, activity: ov.list, v: L.v, title: ov.title || '', updated: ov.ts || 0 };
        }
        return L;
    }
    function _parseNames(txt) { return String(txt || '').split(/[,，、\n\r]+/).map(s => s.trim()).filter(Boolean); }
    // 🟢 2026-11-03 活动名称由管理员维护（activity_lineup.json 的 title）→ 标签直接显示活动名，留空才用「活动阵容」
    function _actTabName(D) {
        const t = String((D && D.title) || '').trim();
        if (!t) return '活动阵容';
        return t.length > 12 ? (t.slice(0, 12) + '…') : t;
    }
    // ---------- 悬浮窗（拖动 + 缩放） ----------
    window.openLineupLibraryPanel = function () {
        let ov = document.getElementById('lineupLibWin');
        if (ov) { ov.style.display = 'block'; return; }
        _llTrack('阵容图库');
        ov = document.createElement('div');
        ov.id = 'lineupLibWin';
        // 🔴 2026-10-20 用户要求：打开固定 1072×726，并显示在窗口正中间（可拖动/缩放，但不记忆，每次打开都重置到此尺寸+居中）
        const _llWinW = Math.min(1072, window.innerWidth - 16);
        const _llWinH = Math.min(726, window.innerHeight - 16);
        const _llLeft = Math.max(8, Math.round((window.innerWidth - _llWinW) / 2));
        const _llTop = Math.max(8, Math.round((window.innerHeight - _llWinH) / 2));
        ov.style.cssText = 'position:fixed;left:' + _llLeft + 'px;top:' + _llTop + 'px;width:' + _llWinW + 'px;height:' + _llWinH + 'px;min-width:min(620px,90vw);min-height:280px;z-index:99996;display:flex;flex-direction:column;background:linear-gradient(160deg,#141a33,#0d1b2a);border:1px solid rgba(78,205,196,0.4);border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,0.6);overflow:auto;resize:both;';
        ov.innerHTML =
            '<div id="llDrag" style="display:flex;align-items:center;gap:10px;padding:10px 14px;background:linear-gradient(135deg,#0f3d3a,#123c5c);border-radius:12px 12px 0 0;cursor:move;user-select:none;">'
            + '<span style="font-size:1.05rem;font-weight:800;color:#4ecdc4;">📚 阵容图库</span>'
            + '<span style="color:rgba(255,255,255,0.45);font-size:0.72rem;">卡组共享 · 等级/皮肤/融合/战车/笔记 只存本机</span>'
            + '<span style="flex:1;"></span>'
            + '<span id="llSiteUrl" style="color:rgba(255,255,255,0.4);font-size:0.7rem;margin-right:6px;white-space:nowrap;font-family:Consolas,monospace;">' + _esc((window.__tfjlSiteUrlText || 'gyq-svip.github.io/tfjl-web')) + '</span>' + '<button onclick="closeLineupLibraryPanel()" title="关闭" style="background:transparent;border:none;color:#fff;font-size:1.5rem;cursor:pointer;line-height:1;padding:2px 12px;border-radius:8px;">×</button>'
            + '</div>'
            + '<div id="llHead" style="padding:10px 14px 6px;"></div>'
            + '<div id="llList" style="padding:0 14px 14px;"></div>';
        document.body.appendChild(ov);
        // 卡槽点击：🔴 2026-09-29 用户要求：去掉左键融合循环/右键皮肤循环（与设置弹窗冲突且连环重渲染卡顿），
        //   左键/右键统一 = 打开主页同款设置弹窗（皮肤/等级/魔化/副卡 + 图库专属融合切换区）
        ov.addEventListener('click', function (e) {
            if (e.target.closest('.card-level-badge')) return;   // 等级/魔化角标 → 全局委托开设置（不动上阵）
            const sl = e.target.closest('.ll-slot');
            if (sl) { window._llToggleOn(sl); }   // 🔴 2026-10-13 点卡片 = 上阵/不上阵 切换
        });
        ov.addEventListener('contextmenu', function (e) {
            const sl = e.target.closest('.ll-slot');
            if (sl) { e.preventDefault(); _llOpenSettings(sl, e); }
        });
        // 拖动（标题栏按住移动窗口；窗口用 left/top 定位后 resize 仍可用）
        const win = ov, bar = ov.querySelector('#llDrag');
        bar.addEventListener('pointerdown', function (e) {
            if (e.target.tagName === 'BUTTON') return;
            const r = win.getBoundingClientRect();
            const dx = e.clientX - r.left, dy = e.clientY - r.top;
            win.style.left = r.left + 'px'; win.style.top = r.top + 'px'; win.style.right = 'auto';
            const mv = function (e2) { win.style.left = Math.max(0, e2.clientX - dx) + 'px'; win.style.top = Math.max(0, e2.clientY - dy) + 'px'; };
            const up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); };
            document.addEventListener('pointermove', mv);
            document.addEventListener('pointerup', up);
        });
        _renderHead();
        _renderList();
        // 🔴 2026-09-23 记住用户拉伸后的窗口尺寸（防抖 500ms 存 localStorage，刷新后沿用；窗口被限制在视口内）
        if (window.ResizeObserver) {
            let _llSizeT = null;
            new ResizeObserver(function () {
                clearTimeout(_llSizeT);
                _llSizeT = setTimeout(function () {
                    try { localStorage.setItem('tdjl_llWinSize', JSON.stringify({ w: ov.offsetWidth, h: ov.offsetHeight })); } catch (e) {}
                }, 500);
            }).observe(ov);
        }
        // 🔴 后台拉取云端共享脚本并刷新各天列表（不阻塞首屏：先渲染本机，云端到了再补）
        setTimeout(function () { try { _llRefreshCloud(); } catch (e) {} }, 400);
    };
    window.closeLineupLibraryPanel = function () {
        const ov = document.getElementById('lineupLibWin');
        if (ov) ov.style.display = 'none';
    };
    window._llTab = function (t) { state.tab = t; state.page = 1; _renderHead(); _renderList(); };
    // 🔴 搜索框放在 llHead（静态），输入只刷新 llList —— 否则每次按键重建输入框，字打不进去（v1 事故）
    window._llSearch = function (v) {
        state.q = String(v == null ? '' : v).trim(); state.page = 1;
        const el = document.getElementById('llSearch');
        if (el && el.value !== state.q && document.activeElement !== el) el.value = state.q;
        _renderList();
    };
    // 搜索无结果时的一键恢复：清空搜索词并同步输入框（APP WebView 的清空按钮不一定触发 input）
    window._llClearSearch = function () {
        state.q = ''; state.page = 1; state.sailFavOnly = false;
        const el = document.getElementById('llSearch'); if (el) el.value = '';
        try { _renderHead(); } catch (e) {}
        _renderList();
    };
    window._llPage = function (d) { state.page = Math.max(1, state.page + d); _renderList(); };
    window._llToggle = function (key) { state.open[key] = !state.open[key]; _renderList(); };
    // 供外部（管理员云端下发活动阵容后）触发整页重绘
    window._llRenderAll = function () { try { _renderHead(); _renderList(); } catch (e) {} };
    // ---------- 头部（静态：tab + 搜索框）与列表 ----------
    function _renderHead() {
        const h = document.getElementById('llHead');
        if (!h) return;
        const D = _data();
        const isSail = state.tab === 'sail';
        h.innerHTML =
            '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between;">'
            // 左侧：tab 标签
            + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'
            + '<button onclick="_llTab(&quot;featured&quot;)" style="padding:6px 14px;border-radius:8px;border:1px solid ' + (state.tab === 'featured' ? 'rgba(156,39,176,0.6)' : 'rgba(255,255,255,0.2)') + ';background:' + (state.tab === 'featured' ? 'rgba(156,39,176,0.18)' : 'transparent') + ';color:' + (state.tab === 'featured' ? '#ce93d8' : 'rgba(255,255,255,0.7)') + ';cursor:pointer;font-size:0.85rem;font-weight:700;">精选</button>'
            + '<button onclick="_llTab(\'sail\')" style="padding:6px 14px;border-radius:8px;border:1px solid ' + (isSail ? 'rgba(78,205,196,0.6)' : 'rgba(255,255,255,0.2)') + ';background:' + (isSail ? 'rgba(78,205,196,0.18)' : 'transparent') + ';color:' + (isSail ? '#4ecdc4' : 'rgba(255,255,255,0.7)') + ';cursor:pointer;font-size:0.85rem;font-weight:700;">🚢 大航海(' + D.sailing.length + ')</button>'
            + '<button onclick="_llTab(\'act\')" title="' + _esc(D.title || '活动阵容') + '" style="padding:6px 14px;border-radius:8px;border:1px solid ' + (state.tab === 'act' ? 'rgba(255,215,0,0.6)' : 'rgba(255,255,255,0.2)') + ';background:' + (state.tab === 'act' ? 'rgba(255,215,0,0.15)' : 'transparent') + ';color:' + (state.tab === 'act' ? '#ffd700' : 'rgba(255,255,255,0.7)') + ';cursor:pointer;font-size:0.85rem;font-weight:700;">🏆 ' + _esc(_actTabName(D)) + '(' + D.activity.length + '天)</button>'
            + '</div>'
            // 右侧：当前 tab 的其他功能（精选=添加按钮；大航海/活动=搜索框）
            + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'
            + (state.tab === 'featured' ? '<button onclick="_featLocalAddDlg()" style="padding:6px 12px;border-radius:8px;border:1px solid rgba(78,205,196,0.6);background:rgba(78,205,196,0.18);color:#4ecdc4;cursor:pointer;font-size:0.8rem;font-weight:700;">添加本地阵容</button>' + (_isAdmin() ? '<button onclick="_featuredAddDlg()" style="padding:6px 12px;border-radius:8px;border:1px solid rgba(240,147,43,0.6);background:rgba(240,147,43,0.18);color:#f0932b;cursor:pointer;font-size:0.8rem;font-weight:700;">添加精选</button>' : '') : '')
            + (isSail || state.tab === 'act' ? '<input id="llSearch" value="' + _esc(state.q) + '" oninput="_llSearch(this.value)" onkeyup="_llSearch(this.value)" placeholder="🔍 空格分隔多个英雄" title="多个英雄用空格/逗号分隔（同时含才显示）：如 电法 炎魔 悟空" style="flex:0 0 170px;width:170px;min-width:0;padding:6px 9px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.3);color:#fff;font-size:0.8rem;">' : '')
            // 🔴 2026-10-09 阵容图库新增「模拟器」入口：脚本推演（导入主副卡脚本，按波束显示卡槽变化）
            + '<button onclick="_llOpenScriptSim()" style="padding:6px 12px;border-radius:8px;border:1px solid rgba(255,107,107,0.6);background:rgba(255,107,107,0.18);color:#ff6b6b;cursor:pointer;font-size:0.8rem;font-weight:700;">🎮 模拟器</button>'
            + '</div>'
            + '</div>'
            + (isSail ? (function () {
                const favs = __llSailFavs(), t = __llSailToday(), qs = __llSailQuick();
                const todayOk = t && t.date === __llTodayStr();
                let b = '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;">';
                b += '<button onclick="_llSailFavOnly()" title="只看本机收藏的航海阵容" style="padding:3px 10px;border-radius:6px;border:1px solid ' + (state.sailFavOnly ? 'rgba(255,215,0,.7)' : 'rgba(255,215,0,.3)') + ';background:' + (state.sailFavOnly ? 'rgba(255,215,0,.22)' : 'rgba(255,215,0,.06)') + ';color:#ffd700;cursor:pointer;font-size:.72rem;font-weight:700;">⭐ 收藏(' + favs.length + ')</button>';
                b += '<button onclick="_llSailGotoToday()" title="跳到今天标记的每日统一阵容" style="padding:3px 10px;border-radius:6px;border:1px solid ' + (todayOk ? 'rgba(124,252,155,.7)' : 'rgba(255,255,255,.2)') + ';background:' + (todayOk ? 'rgba(124,252,155,.16)' : 'transparent') + ';color:' + (todayOk ? '#7cfc9b' : 'rgba(255,255,255,.65)') + ';cursor:pointer;font-size:.72rem;font-weight:700;">📅 ' + (todayOk ? '今日 #' + String(t.lid).replace(/\D/g, '') : '标记今日') + '</button>';
                qs.forEach(function (q, i) {
                    b += '<button onclick="_llSailQuickApply(' + i + ')" title="按关键词筛选：' + _esc(q.q) + '" style="padding:3px 9px;border-radius:6px;border:1px solid ' + (state.q === q.q ? 'rgba(78,205,196,.75)' : 'rgba(78,205,196,.35)') + ';background:' + (state.q === q.q ? 'rgba(78,205,196,.22)' : 'rgba(78,205,196,.08)') + ';color:#4ecdc4;cursor:pointer;font-size:.72rem;font-weight:700;">' + _esc(q.name) + '</button>';
                });
                b += '<button onclick="_llSailQuickDlg()" title="添加/管理自定义快捷筛选按钮" style="padding:3px 9px;border-radius:6px;border:1px dashed rgba(78,205,196,.5);background:transparent;color:#4ecdc4;cursor:pointer;font-size:.72rem;">⚡ ＋快捷' + (qs.length ? '' : '筛选') + '</button>';
                b += '</div>';
                return b;
            })() : '')
            + '<div style="color:rgba(255,255,255,0.45);font-size:0.7rem;margin-top:4px;">左卡组右笔记 · <b style="color:#4caf50;">左键点卡=上阵↔不上阵</b>（右上角绿点=已上阵，<b>主战最多 6 张 + 工程卡最多 1 张</b>；精灵球不能上阵）；<b style="color:#ce93d8;">右键/点等级角标=设置</b> · 🚂点战车=设主副车/等级/融合 · <b style="color:#ff8a80;">🛡️减伤只算绿点卡+战车</b>（每组可下拉选减伤表，drsum 显示套用哪张；悬浮看明细） · 活动脚本改在底部「📦 7 天脚本包」一次性导入 ·（个人设置只存本机）· 拖标题栏移动窗口，右下角拉伸大小</div>';
        _ensureAdmin();
    }
    // 🔴 2026-09-23 多关键词搜索：空格/逗号/顿号分隔，必须【同时包含】（AND）——搜"电法 炎魔 悟空"才精准
    function _qTerms() {
        return String(state.q || '').split(/[,，、\s]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    function _filteredSailing() {
        let list = _data().sailing;
        const ts = _qTerms();
        if (ts.length) {
            list = list.filter(function (s) {
                return ts.every(function (t) { return s.heroes.some(function (h) { return h.indexOf(t) >= 0; }); });
            });
        }
        if (state.sailFavOnly) {
            const favs = __llSailFavs();
            list = list.filter(function (s) { return favs.indexOf(s.id) >= 0; });
        }
        // 今日阵容置顶（默认全服统一那套标记一次后，每次打开都排第一）
        const t = __llSailToday();
        if (!ts.length && !state.sailFavOnly && t && t.date === __llTodayStr()) {
            const idx = list.findIndex(function (s) { return s.id === t.lid; });
            if (idx > 0) { const row = list.splice(idx, 1)[0]; list.unshift(row); }
        }
        return list;
    }
    function _filteredActivity() {
        const ts = _qTerms();
        if (!ts.length) return _data().activity;
        return _data().activity.filter(function (d) {
            const all = (d.A || []).concat(d.B || []);
            return ts.every(function (t) { return all.some(function (h) { return h.indexOf(t) >= 0; }); });
        });
    }
    const PAGE = 10;
    // 🔴 2026-12-01 渲染缓存：重启后首次打开图库不用全量重建。
    //    key = TAB/页码/搜索 + 数据版本 + 个人设置 hash + 战车指纹；
    //    命中 → 直接还原上次渲染好的 HTML（皮肤底图/角标都已烤进 HTML），再后台补一遍槽位刷新兜底。
    //    4 槽 LRU：大航海/活动 两个视图来回切不互相冲掉。
    let _llRCMap = new Map();
    // 🔴 启动时恢复上次会话的渲染缓存（重启 exe / 刷新页面后首次打开图库也能秒开）
    try {
        const _ck = localStorage.getItem('tfjl_ll_render_cache_key');
        const _ch = localStorage.getItem('tfjl_ll_render_cache');
        if (_ck && _ch) _llRCMap.set(_ck, _ch);
    } catch (e2) {}
    function _llOvHash() { let s = ''; try { s = localStorage.getItem(LS_KEY) || ''; } catch (e0) { return 0; } let h = 5381; for (let i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) | 0; } return h; }
    function _llRenderCacheKey(isSail) {
        let fp = '';
        try { fp = String(localStorage.getItem('tfjl_chariot_last') || ''); } catch (e0) {}
        let ovh = 0; try { ovh = _llOvHash(); } catch (e1) {}
        // 注意：不含云端活动 ts——云端活动到了会显式调 _llRenderAll 重渲，届时 key 变化自然重新建缓存
        return [state.tab, state.page, state.q, isSail ? 's' : 'a',
            (window.LINEUP_LIBRARY && window.LINEUP_LIBRARY.v) || '',
            ovh, fp.length, fp, isSail ? __llSailFavSig() : ''].join('|');
    }
    // 缓存内容是否属于指定 tab（活动/大航海卡片都带 data-tab 标记；精选卡片是 data-tab="featured"）
    function _llCKSane(html, tab) {
        try {
            if (!html) return false;
            const s = String(html);
            // 🔴 2026-12-29：大航海 state.tab='sail' 但卡槽 data-tab='sailing'，活动 'act'→'activity'
            const dbTab = (tab === 'sail') ? 'sailing' : (tab === 'act' ? 'activity' : tab);
            if (s.indexOf('data-tab="' + dbTab + '"') >= 0) return true;
            // 空列表（没有匹配阵容）时不含任何卡槽，允许缓存
            if (s.indexOf('data-tab=') < 0 && s.length < 2000) return true;
            return false;
        } catch (e) { return true; }
    }
    function _renderList() {
        const p = document.getElementById('llList');
        if (!p) return;
        const D = _data();
        const isSail = state.tab === 'sail';
        // 🔴 缓存命中：直接还原（ featured 有自己的 IndexedDB 流程，不参与）
        if (state.tab !== 'featured') {
            const key = _llRenderCacheKey(isSail);
            const tabAtRender = state.tab;
            // 🔴 2026-12-04 缓存串 TAB 防护（用户反馈「活动 tab 经常显示精选的卡组」）
            //   ① 命中缓存时先验证内容里有没有本 tab 的 data-tab 标记，脏缓存直接丢弃重渲
            const cached = _llRCMap.get(key);
            if (cached && _llCKSane(cached, tabAtRender)) {
                p.innerHTML = cached;
                _refreshDrSums(p);
                if (!isSail) setTimeout(function () { try { _llRefreshCloud(); } catch (e0) {} }, 300);
                if (state.tab === 'act') { _actPackRender('llPackArea', { upload: false, del: false }); _ensureAdmin().then(function () { try { _actPackRender('llPackArea', { upload: false, del: false }); } catch (e1) {} }); }
                setTimeout(function () { const p2 = document.getElementById('llList'); if (p2 && p2.innerHTML === cached) _applySlots(p2); }, 800);
                return;
            }
            if (cached) {
                _llRCMap.delete(key);
                try { localStorage.removeItem('tfjl_ll_render_cache'); localStorage.removeItem('tfjl_ll_render_cache_key'); } catch (eX) {}
            }
            // 渲染完成后写入缓存（延迟 2s：等皮肤底图异步铺完再序列化，画面才完整）
            // 🔴 2026-12-04 ② key 与 TAB 必须在「渲染那一刻」定格：原来 2s 后才读 state.tab，
            //    中途切 TAB 会把 A 的画面存进 B 的缓存键 → 之后每次切到 B 都还原 A（活动看到精选的根因）。
            setTimeout(function () {
                const p2 = document.getElementById('llList');
                if (!p2 || !p2.innerHTML) return;
                if (state.tab !== tabAtRender) return;
                if (_llRCMap.has(key)) return;
                const html = p2.innerHTML;
                if (!_llCKSane(html, tabAtRender)) return;
                _llRCMap.set(key, html);
                if (_llRCMap.size > 4) { const fk = _llRCMap.keys().next().value; _llRCMap.delete(fk); }
                try { localStorage.setItem('tfjl_ll_render_cache', html.slice(0, 900000)); localStorage.setItem('tfjl_ll_render_cache_key', key); } catch (e2) {}
            }, 2000);
        }
        const list = isSail ? _filteredSailing() : _filteredActivity();
        const pages = Math.max(1, Math.ceil(list.length / PAGE));
        if (state.page > pages) state.page = pages;
        const pageList = isSail ? list.slice((state.page - 1) * PAGE, state.page * PAGE) : list;
        let h = '';
        if (isSail) {
            if (pages > 1) {
                h += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">';
                h += '<button onclick="_llPage(-1)" ' + (state.page <= 1 ? 'disabled' : '') + ' style="padding:4px 12px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.06);color:#fff;cursor:pointer;">◀</button>';
                h += '<span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">第 ' + state.page + ' / ' + pages + ' 页（共 ' + list.length + ' 套）</span>';
                h += '<button onclick="_llPage(1)" ' + (state.page >= pages ? 'disabled' : '') + ' style="padding:4px 12px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.06);color:#fff;cursor:pointer;">▶</button>';
                h += '</div>';
            }
            // 🔴 一排两套（每套 5×2）。minmax(0,1fr)：1fr 默认最小宽度是内容宽，
            //    备注行 150px 输入框会把列撑爆退化成一列（用户实测右边空一大块）→ 钉死两等分。
            if (!list.length) {
                h += '<div style="padding:24px;text-align:center;color:rgba(255,255,255,.55);font-size:.82rem;">'
                    + '没有匹配的航海阵容'
                    + '<button onclick="_llClearSearch()" style="margin-left:10px;padding:4px 12px;border-radius:6px;border:1px solid #4ecdc4;background:rgba(78,205,196,.18);color:#4ecdc4;cursor:pointer;font-size:.74rem;font-weight:700;">清空搜索 · 恢复全部</button></div>';
            }
            h += '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;">';
            pageList.forEach(function (s) { h += _sailCard(s); });
            h += '</div>';
        } else if (state.tab === 'featured') {
            _renderFeatured();
        } else {
            if (D.title) {
                h += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;padding:5px 10px;border-radius:8px;background:rgba(255,215,0,0.08);border:1px solid rgba(255,215,0,0.25);">'
                    + '<b style="color:#ffd700;font-size:0.82rem;">🏆 ' + _esc(D.title) + '</b>'
                    + (D.updated ? '<span style="color:rgba(255,255,255,0.45);font-size:0.66rem;">云端更新：' + _esc(new Date(D.updated).toLocaleString('zh-CN')) + '</span>' : '')
                    + '<span style="margin-left:auto;color:#7cfc9b;font-size:0.68rem;">💡 点卡片设好绿点上阵 → 点每组「📜生成脚本」</span>'
                    + '</div>';
            }
            pageList.forEach(function (a) { h += _actCard(a); });
            if (!pageList.length) h += '<div style="color:rgba(255,255,255,0.4);padding:20px;text-align:center;">没有匹配的阵容</div>';
            // 🔴 2026-10-13 底部「7 天阵容脚本包」：管理员上传压缩包 / 所有人下载
            h += _actPackHtml();
        }
        p.innerHTML = h;
        // 🔴 2026-12-01 先把 HTML 画出来（首帧），皮肤底图/减伤合计放到下一帧，避免打开图库先卡一下才出画面。
        requestAnimationFrame(function () {
            _applySlots(p);
            _refreshDrSums(p);
        });
        // 每次重绘活动卡片后，异步合并云端共享脚本刷新（切 tab/搜索/分页后，上传的云端脚本不会从卡片消失）
        if (!isSail) setTimeout(function () { try { _llRefreshCloud(); } catch (e) {} }, 300);
        if (state.tab === 'act') { _actPackRender('llPackArea', { upload: false, del: false }); _ensureAdmin().then(function () { try { _actPackRender('llPackArea', { upload: false, del: false }); } catch (e) {} }); }
    }
    // 🔴 2026-10-13 战车设置（主页 openChariotPicker）变更后，刷新阵容库（chip + 减伤）；库关闭时 _renderList 自动 no-op
    window.__onChariotChange = function () { try { _renderList(); } catch (e) {} };
    // ---------- 主页同款卡槽 ----------
    // battle-slot 结构 + 主页渲染管线 applySkinBgToSlot(slot, hero, hero, 'my', forceSkin)
    // forceSkin = 本阵容个人皮肤；徽标（Lv/魔/减伤）在渲染后叠加
    // 🔴 2026-10-13 工程卡识别：活动阵容里有「侏儒射线 / 地精宝库 / 邪能火炮」这类变体名，
    //    它们的主卡名（侏儒/地精/邪能）是战士等普通职业，但本质是工程卡（游戏里只能上工程位）。
    //    只按 profession 判会漏 → 再按工程卡名（火炮/宝库/射线/咬人娃娃/潜艇）做子串匹配。
    const _ENG_HEROES = ['火炮', '宝库', '射线', '咬人娃娃', '潜艇'];
    function _isEngHero(name) {
        const n = String(name || '').trim();
        if (!n) return false;
        let parts = null;
        try { parts = (typeof window.getFusionParts === 'function') ? window.getFusionParts(n) : null; } catch (e) {}
        const list = (parts && parts.length ? parts : [n]);
        return list.some(function (p) {
            return _ENG_HEROES.some(function (e) { return String(p).indexOf(e) >= 0; });
        });
    }
    function _slotHtml(which, idx, hero, tab, id, sz, side, onArr) {
        const s = sz || 50;
        const engOrig = _isEngHero(hero);   // 用原始名判（后面可能被归一化成主卡名）
        // 🔴 2026-09-29 备份/项目导入的卡可能已是「融合名」（A·B 形态）：图库此前把它当普通单卡渲染，
        //    getFusionVariantsForBase(融合名) 查不到变体 → 融合选项"消失"、看起来像写死。
        //    这里统一拆回主卡 + 初始化本阵容融合状态（保留导入时的融合形态），之后切融合/设置弹窗全部正常。
        try {
            hero = _norm(hero);
            const parts = (window.getFusionParts ? window.getFusionParts(hero) : null);
            if (parts && parts.length >= 2) {
                const base = parts[0];
                const L = _slot(tab, id);
                L.fus = L.fus || {};
                if (!L.fus[base + '#' + side]) L.fus[base + '#' + side] = hero;   // 按阵营存（A/B 独立）；保留导入时的融合形态
                hero = base;
            }
        } catch (e) {}
        // 🔴 2026-09-22 全局 .battle-slot 写死 min/max-width:72px、min-height:72px（styles.css:545），
        //    min-width 会压过内联 width → 图库小格子里实际渲染 72px → 相邻卡槽互相重叠（用户实测）。
        //    内联把 min/max 全部钉死 + overflow:hidden，保证槽位永远等于格子尺寸。
        // 🔴 2026-10-13 工程卡：橙色描边 + 🔧 角标（一眼看出这张要上工程位，不能当普通卡站位）
        // 🔴 2026-10-13 上阵绿点：右上角小圆，绿色=已上阵、灰圈=未上阵；点卡片本身切换上阵/不上阵
        const eng = engOrig || _isEngHero(hero);
        const isOn = !!(onArr && onArr[idx]);
        const spirit = _isSpirit(hero);
        const box = 'width:' + s + 'px;height:' + s + 'px;min-width:' + s + 'px;max-width:' + s + 'px;min-height:' + s + 'px;max-height:' + s + 'px;padding:0;border-radius:6px;cursor:pointer;position:relative;overflow:hidden;'
            + (eng ? 'border:1.5px solid rgba(240,147,43,0.95);box-shadow:0 0 6px rgba(240,147,43,0.35);' : '');
        const dotTitle = spirit ? '精灵球不参与减伤、不能上阵' : (isOn ? '已上阵（点卡片切换为不上阵）' : '未上阵（点卡片切换为上阵）');
        const dot = '<span class="ll-ondot" style="position:absolute;top:1px;right:1px;width:11px;height:11px;border-radius:50%;pointer-events:none;z-index:2;'
            + (isOn ? 'background:#4caf50;box-shadow:0 0 5px rgba(76,175,80,0.85);border:1px solid rgba(0,0,0,0.45);' : 'background:rgba(255,255,255,0.12);border:1px solid rgba(255,255,255,0.35);')
            + '" title="' + dotTitle + '"></span>';
        return '<div class="battle-slot filled ll-slot" data-slot="ll-' + tab + '-' + id + '-' + which + idx + '" data-hero="' + _esc(hero) + '" data-tab="' + tab + '" data-lid="' + _esc(id) + '" data-w="' + which + '" data-side="' + _esc(side || 'my') + '" data-eng="' + (eng ? '1' : '0') + '" title="' + _esc(hero) + (eng ? '（🔧 工程卡：只能上工程位）' : '') + '（点卡片：上阵/不上阵切换；右键或点等级角标：设置）" style="' + box + '">'
            + dot
            + '<span class="card-item"><span class="card-name">' + _esc(hero) + '</span></span>'
            + (eng ? '<span style="position:absolute;bottom:0;right:2px;font-size:0.6rem;line-height:1;text-shadow:0 1px 2px #000;pointer-events:none;">🔧</span>' : '')
            + '</div>';
    }
    // 🔴 2026-10-13 上阵（on-battle）状态：每个阵容每方（A=我的 / B=队友）一个布尔数组，存本机 localStorage，
    //    默认前 7 张上阵（每方最多 7 张）。减伤只算已上阵的卡。
    function _onKey(side) { return (side === 'teammate') ? 'B' : 'A'; }
    // 🔴 2026-10-13 精灵球（名含「精灵」/幻球/冰球）不参与减伤、也不能上阵 → 永远不上阵、默认跳过
    function _isSpirit(name) { const n = String(name || ''); return n.indexOf('精灵') >= 0 || n === '幻球' || n === '冰球'; }
    // 工程卡识别复用 _isEngHero（含「侏儒射线/地精宝库」等变体）——工程卡单独占 1 位，不计入 6 张主战位
    // 默认上阵：前 6 张「非精灵非工程」主战卡 + 第 1 张工程卡；精灵永远 false
    // 🔴 2026-12-02：arg 可传卡槽元素数组（优先用 data-eng 判工程卡，避免名字被融合拆名后误判）
    function _defaultOn(arg, slotEls) {
        const names = Array.isArray(arg) ? arg : null;
        const n = names ? names.length : (arg || 0);
        const a = new Array(n).fill(false);
        if (!names) { for (let i = 0; i < n && i < 6; i++) a[i] = true; return a; }
        let main = 0, eng = 0;
        for (let i = 0; i < n; i++) {
            const nm = names[i];
            // 工程卡判定：优先用卡槽的 data-eng（渲染时算好，不受拆名影响），兜底用名字
            const slotEl = slotEls && slotEls[i];
            const isE = slotEl ? (slotEl.getAttribute('data-eng') === '1' || _isEngHero(nm)) : _isEngHero(nm);
            if (_isSpirit(nm)) continue;
            if (isE) { if (eng < 1) { a[i] = true; eng++; } continue; }
            if (main < 6) { a[i] = true; main++; }
        }
        return a;
    }
    function _getOn(tab, lid, side, heroes) {
        const o = _load(); o[tab] = o[tab] || {}; o[tab][lid] = o[tab][lid] || {}; const L = o[tab][lid];
        L.on = L.on || {};
        const k = _onKey(side);
        const count = (heroes || []).length;
        if (!L.on[k] || L.on[k].length !== count) { L.on[k] = _defaultOn(heroes); _save(o); }
        // 🔴 2026-12-02 自愈：旧存档里精灵可能被上了阵（占了主战名额 → 点咕咕误报"最多6张"），
        //   或工程卡被当主战。检测到「精灵上阵 / 主战>6 / 工程>1」任一非法状态 → 按规则重建并写回。
        //   关键：以前这里只清内存不写盘，exe 每次打开又从 lineupLocal.json 读回脏数据 → 反复出错。
        {
            let m = 0, e = 0, badSpirit = false;
            for (let i = 0; i < count; i++) {
                const nm2 = (heroes || [])[i];
                if (!L.on[k][i]) continue;
                if (_isSpirit(nm2)) { badSpirit = true; continue; }
                if (_isEngHero(nm2)) e++; else m++;
            }
            if (badSpirit || m > 6 || e > 1) {
                L.on[k] = _defaultOn(heroes);
                // 精灵再强制清一次（_defaultOn 已跳过，双保险）
                for (let i = 0; i < count; i++) if (_isSpirit((heroes || [])[i])) L.on[k][i] = false;
                _save(o);
            }
        }
        return L.on[k];
    }
    // 点卡片：上阵 ↔ 不上阵 切换（每方最多 7 张；绿点实时更新；减伤随后重算）
    window._llToggleOn = function (sl) {
        try {
            const tab = sl.getAttribute('data-tab'), lid = sl.getAttribute('data-lid'), side = sl.getAttribute('data-side') || 'my';
            const m = String(sl.dataset.slot || '').match(/([abud])(\d+)$/);
            const idx = m ? parseInt(m[2], 10) : -1;
            if (idx < 0) return;
            const hero = sl.getAttribute('data-hero');
            if (_isSpirit(hero)) { try { if (typeof showToast === 'function') showToast('精灵球不参与减伤、不能上阵', 'warn'); } catch (e2) {} return; }
            // 🔴 2026-12-02 工程卡判定优先用渲染时算好的 data-eng（data-hero 经融合拆分后可能变成主卡名，
            //    如「地精宝库」被拆成 data-hero="地精" → _isEngHero 判不出，宝库被误当主战卡 → 点不了绿点）
            const slotIsEng = sl.getAttribute('data-eng') === '1';
            const o = _load(); o[tab] = o[tab] || {}; o[tab][lid] = o[tab][lid] || {}; const L = o[tab][lid];
            L.on = L.on || {}; const k = _onKey(side);
            if (!L.on[k]) {
                const grp = Array.prototype.slice.call(document.querySelectorAll('.ll-slot[data-lid="' + _esc(lid) + '"][data-side="' + _esc(side) + '"]'));
                grp.sort(function (x, y) { const a = (x.dataset.slot || '').match(/(\d+)$/); const b = (y.dataset.slot || '').match(/(\d+)$/); return (a ? parseInt(a[1], 10) : 0) - (b ? parseInt(b[1], 10) : 0); });
                L.on[k] = _defaultOn(grp.map(function (s) { return s.getAttribute('data-hero'); }), grp);
                _save(o);
            }
            const arr = L.on[k];
            const turningOn = !arr[idx];
            if (turningOn) {
                // 主战最多 6 张（不含工程/精灵），工程卡最多 1 张
                // 🔴 2026-12-02 修复 exe 上不了咕咕：不再用「排序后的 groupCards[i]」对应 arr[i]
                //    （A/B 组或同名 lid 混在 DOM 时会错位 → 宝库被误算成主战 → 误报"最多6张"）。
                //    改为按每张卡自己的 data-slot 数字索引直接对应 arr 下标，并读它自己的 data-eng。
                let main = 0, eng = 0;
                const allSlots = Array.prototype.slice.call(document.querySelectorAll('.ll-slot[data-lid="' + _esc(lid) + '"][data-side="' + _esc(side) + '"][data-tab="' + _esc(tab) + '"]'));
                allSlots.forEach(function (gc) {
                    const sm = String(gc.dataset.slot || '').match(/([abud])(\d+)$/);
                    if (!sm) return;
                    const gi = parseInt(sm[2], 10);
                    if (!arr[gi]) return;   // 这张没上阵，不计数
                    const gname = gc.getAttribute('data-hero');
                    if (_isSpirit(gname)) return;
                    const isE = gc.getAttribute('data-eng') === '1' || _isEngHero(gname);
                    if (isE) eng++; else main++;
                });
                const isEng = slotIsEng || _isEngHero(hero);
                if (isEng && eng >= 1) { try { if (typeof showToast === 'function') showToast('工程卡只能上 1 张（主战' + main + '/工程' + eng + '）', 'warn'); } catch (e2) {} return; }
                if (!isEng && main >= 6) { try { if (typeof showToast === 'function') showToast('主战卡最多 6 张（工程卡另算）· 当前主战' + main + '/工程' + eng, 'warn'); } catch (e2) {} return; }
            }
            arr[idx] = turningOn; _save(o);
            const dot = sl.querySelector('.ll-ondot');
            if (dot) {
                if (turningOn) { dot.style.background = '#4caf50'; dot.style.boxShadow = '0 0 5px rgba(76,175,80,0.85)'; dot.style.border = '1px solid rgba(0,0,0,0.45)'; dot.title = '已上阵（点卡片切换为不上阵）'; }
                else { dot.style.background = 'rgba(255,255,255,0.12)'; dot.style.boxShadow = 'none'; dot.style.border = '1px solid rgba(255,255,255,0.35)'; dot.title = '未上阵（点卡片切换为上阵）'; }
            }
            _refreshDrSums(document.getElementById('llList'));
        } catch (e) {}
    };

    // ==================== 📜 一键生成脚本（用已上阵绿点卡，套云端模板）====================
    const _JINGLING = ['冰精灵','光精灵','魔精灵','木精灵','土精灵','雷精灵','暗精灵','幻精灵','魂精灵','彩精灵'];
    const _GONGCHENG = ['火炮','咬人娃娃','潜艇','宝库','射线','地精宝库','侏儒射线','邪能火炮'];
    function _isJl(n) { return _JINGLING.some(function (j) { return String(n || '').indexOf(j) >= 0; }); }
    function _isGc(n) { return _GONGCHENG.some(function (g) { return String(n || '').indexOf(g) >= 0; }); }
    function _baseName(n) { return (typeof getMainCardName === 'function') ? getMainCardName(n) : n; }

    // ===== 新打法引擎已抽离到独立文件 script-style-engine.js（window.ScriptStyleEngine）=====
    //   兼容别名 __llNewRender / __llNewRefresh / __llNewRuleAdd… 由引擎自动挂载

    // 保存当前生成的脚本：直接复用 app-core.js 已暴露的「保存脚本」弹窗（选目录/自定义文件夹）
    window.__llGenSaveMa = async function () {
        const ta = document.getElementById('llGenScriptText');
        const content = ta ? ta.value : '';
        if (!content) { alert('没有可保存的脚本内容'); return; }
        if (typeof window._downloadScriptTauri !== 'function') {
            alert('此功能仅在桌面应用中可用\n\n需要先配置老马目录（左上角「APP本地设置」）');
            return;
        }
        const d = new Date();
        const stamp = d.getFullYear() + String(d.getMonth()+1).padStart(2,'0') + String(d.getDate()).padStart(2,'0');
        const hhmm = String(d.getHours()).padStart(2,'0') + String(d.getMinutes()).padStart(2,'0');
        const g = window.__llCurGroup || {};
        const day = parseInt(String(g.lid || '').replace(/\D/g, ''), 10) || 1;
        const grp = g.side === 'teammate' ? 'B组' : 'A组';
        const fileName = g.tab === 'sailing'
            ? '航海第' + day + '套_' + stamp + '_' + hhmm + '.txt'
            : '第' + day + '天' + grp + '_' + stamp + '_' + hhmm + '.txt';
        const btn = document.getElementById('llGenSaveMaBtn');
        const ok = await window._downloadScriptTauri(fileName, content);
        if (ok && btn) {
            const old = btn.textContent;
            btn.textContent = '✅ 已保存';
            setTimeout(function () { btn.textContent = old; }, 2000);
        }
    };
    // ===== 大航海固定阵容脚本：只存本机 localStorage，绝不上传云端 =====
    const SAIL_SCRIPTS_KEY = 'TFJL_SailScripts';
    function __llSailSavedAll() {
        try { return JSON.parse(localStorage.getItem(SAIL_SCRIPTS_KEY) || '{}') || {}; } catch (e) { return {}; }
    }
    function __llSailGetSaved(lid) { return __llSailSavedAll()[lid] || null; }
    // 每套航海阵容的设置自动缓存（勾选/规则/打磨等，只存本机，不写云端）
    const SAIL_SETTINGS_KEY = 'TFJL_SailSettings';
    function __llSailSettingsAll() {
        try { return JSON.parse(localStorage.getItem(SAIL_SETTINGS_KEY) || '{}') || {}; } catch (e) { return {}; }
    }
    function __llSailGetSettings(lid) { return __llSailSettingsAll()[lid] || null; }
    function __llSailSaveSettings(lid, c) {
        if (!lid || !c) return;
        try {
            const all = __llSailSettingsAll();
            all[lid] = {
                ts: Date.now(),
                bossTail: c.bossTail,
                mojiu: c.mojiu ? JSON.parse(JSON.stringify(c.mojiu)) : null,
                guang: !!c.guang,
                smartEquipOn: !!c.smartEquipOn,
                smartEquips: c.smartEquips ? JSON.parse(JSON.stringify(c.smartEquips)) : [],
                rules: c.rules ? JSON.parse(JSON.stringify(c.rules)) : []
            };
            localStorage.setItem(SAIL_SETTINGS_KEY, JSON.stringify(all));
        } catch (e) {}
    }
    function __llSailApplySettings(c, lid) {
        const d = __llSailGetSettings(lid); if (!d || !c) return false;
        if (d.bossTail) c.bossTail = d.bossTail;
        if (d.mojiu) c.mojiu = Object.assign(window.ScriptStyleEngine.DEFAULTS.mojiuDefaults(), d.mojiu);
        c.guang = !!d.guang;
        c.smartEquipOn = !!d.smartEquipOn;
        if (Array.isArray(d.smartEquips) && d.smartEquips.length) c.smartEquips = d.smartEquips;
        c.rules = Array.isArray(d.rules) ? d.rules : [];
        return true;
    }
    // ===== 大航海快速定位：收藏 / 今日阵容 / 自定义快捷筛选（全存本机 localStorage，不写云端） =====
    const SAIL_FAV_KEY = 'TFJL_SailFavs', SAIL_TODAY_KEY = 'TFJL_SailToday', SAIL_QUICK_KEY = 'TFJL_SailQuick';
    function __llSailFavs() { try { const a = JSON.parse(localStorage.getItem(SAIL_FAV_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function __llSailToday() { try { return JSON.parse(localStorage.getItem(SAIL_TODAY_KEY) || 'null') || null; } catch (e) { return null; } }
    function __llSailQuick() { try { const a = JSON.parse(localStorage.getItem(SAIL_QUICK_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function __llTodayStr() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
    function __llSailFavSig() {
        const t = __llSailToday();
        return [state.sailFavOnly ? 'F' : '', __llSailFavs().join(','), (t && t.date === __llTodayStr() ? t.lid : ''),
            __llSailQuick().map(function (q) { return q.name + ':' + q.q; }).join('|')].join(';');
    }
    window._llSailFavToggle = function (lid) {
        const a = __llSailFavs(); const i = a.indexOf(lid);
        if (i >= 0) a.splice(i, 1); else a.push(lid);
        try { localStorage.setItem(SAIL_FAV_KEY, JSON.stringify(a)); } catch (e) {}
        _renderHead(); _renderList();
    };
    window._llSailFavOnly = function () {
        state.sailFavOnly = !state.sailFavOnly; state.page = 1;
        _renderHead(); _renderList();
    };
    window._llSailSetToday = function (lid) {
        try { localStorage.setItem(SAIL_TODAY_KEY, JSON.stringify({ date: __llTodayStr(), lid: lid, ts: Date.now() })); } catch (e) {}
        _renderHead(); _renderList();
    };
    window._llSailGotoToday = function () {
        const t = __llSailToday();
        if (!t || t.date !== __llTodayStr()) {
            alert('今天还没标记「今日阵容」：在航海里看到当天卡组后，点卡片上的 📅 设为今日即可，以后一键直达。');
            return;
        }
        state.q = ''; state.sailFavOnly = false; state.page = 1;
        const el = document.getElementById('llSearch'); if (el) el.value = '';
        _renderHead(); _renderList();
        const card = document.querySelector('#llList [data-todaylid="' + t.lid + '"]');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    window._llSailQuickApply = function (i) {
        const q = __llSailQuick()[i]; if (!q) return;
        state.q = String(q.q || ''); state.sailFavOnly = false; state.page = 1;
        const el = document.getElementById('llSearch'); if (el) el.value = state.q;
        _renderHead(); _renderList();
    };
    window._llSailQuickDlg = function () {
        let d = document.getElementById('llSailQuickDlg');
        if (!d) {
            d = document.createElement('div'); d.id = 'llSailQuickDlg';
            document.body.appendChild(d);
        }
        const list = __llSailQuick();
        d.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,92vw);z-index:100060;display:block;padding:14px;border-radius:12px;background:#1a1a2e;border:2px solid rgba(78,205,196,.5);box-shadow:0 8px 32px rgba(0,0,0,.7);color:#fff;font-size:.82rem;';
        let h = '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;"><b style="color:#4ecdc4;font-size:.95rem;">⚡ 自定义快捷筛选</b><span style="flex:1;"></span><span onclick="document.getElementById(\'llSailQuickDlg\').style.display=\'none\'" style="cursor:pointer;color:#ff8a80;font-size:1.3rem;">×</span></div>';
        h += '<div style="color:rgba(255,255,255,.55);font-size:.72rem;line-height:1.5;margin-bottom:10px;">输入几个英雄名（逗号/空格分隔，同时包含才显示），存成一键按钮，例如「战将,亡将,女王」。</div>';
        if (list.length) {
            h += '<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;max-height:220px;overflow:auto;">';
            list.forEach(function (q, i) {
                h += '<div style="display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:7px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);">'
                    + '<b style="color:#4ecdc4;flex:0 0 auto;">' + _esc(q.name) + '</b>'
                    + '<span style="color:rgba(255,255,255,.5);font-size:.7rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">' + _esc(q.q) + '</span>'
                    + '<button onclick="_llSailQuickApply(' + i + ');document.getElementById(\'llSailQuickDlg\').style.display=\'none\'" style="padding:2px 8px;border:1px solid #4ecdc4;background:rgba(78,205,196,.18);color:#4ecdc4;border-radius:5px;cursor:pointer;font-size:.7rem;">筛选</button>'
                    + '<button onclick="_llSailQuickDel(' + i + ')" style="padding:2px 6px;border:1px solid rgba(255,107,107,.4);background:rgba(255,107,107,.12);color:#ff6b6b;border-radius:5px;cursor:pointer;font-size:.7rem;">✕</button></div>';
            });
            h += '</div>';
        }
        h += '<div style="display:flex;flex-direction:column;gap:6px;border-top:1px dashed rgba(255,255,255,.18);padding-top:10px;">'
            + '<input id="llSailQuickName" placeholder="按钮名（如：战将亡将女王）" style="padding:6px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;font-size:.8rem;">'
            + '<input id="llSailQuickWords" value="' + _esc(state.q || '') + '" placeholder="英雄关键词，逗号分隔（默认带当前搜索词）" style="padding:6px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.35);color:#fff;font-size:.8rem;">'
            + '<button onclick="_llSailQuickAdd()" style="padding:7px;border:none;border-radius:7px;background:linear-gradient(135deg,#4ecdc4,#2f80ed);color:#07231f;font-weight:700;cursor:pointer;">＋ 保存快捷按钮</button></div>';
        d.innerHTML = h;
    };
    window._llSailQuickAdd = function () {
        const n = (document.getElementById('llSailQuickName') || {}).value || '';
        const q = (document.getElementById('llSailQuickWords') || {}).value || '';
        if (!String(q).trim()) { alert('请填写英雄关键词'); return; }
        const a = __llSailQuick();
        a.push({ name: String(n).trim() || String(q).trim().slice(0, 10), q: String(q).trim() });
        try { localStorage.setItem(SAIL_QUICK_KEY, JSON.stringify(a)); } catch (e) {}
        _renderHead(); _renderList(); _llSailQuickDlg();
    };
    window._llSailQuickDel = function (i) {
        const a = __llSailQuick(); a.splice(i, 1);
        try { localStorage.setItem(SAIL_QUICK_KEY, JSON.stringify(a)); } catch (e) {}
        _renderHead(); _renderList(); _llSailQuickDlg();
    };
    // Hook 一次 __llNewRefresh：航海每次改设置自动写本机缓存（无需手动点保存）
    if (!window.__llSailRefreshHooked) {
        const _origRefresh = window.__llNewRefresh;
        window.__llNewRefresh = function () {
            const r = _origRefresh ? _origRefresh.apply(this, arguments) : undefined;
            try {
                const g = window.__llCurGroup;
                if (g && g.tab === 'sailing' && window.__llNewCtx) __llSailSaveSettings(g.lid, window.__llNewCtx);
            } catch (e) {}
            return r;
        };
        window.__llSailRefreshHooked = true;
    }
    window.__llSailSaveLocal = function () {
        const ta = document.getElementById('llGenScriptText');
        const content = ta ? ta.value.trim() : '';
        const lid = (window.__llCurGroup && window.__llCurGroup.lid) || '';
        if (!content || !lid) { alert('没有可保存的脚本内容'); return; }
        const all = __llSailSavedAll();
        all[lid] = { content: content, ts: Date.now() };
        try { localStorage.setItem(SAIL_SCRIPTS_KEY, JSON.stringify(all)); }
        catch (e) { alert('本机保存失败（浏览器存储空间不足）'); return; }
        const btn = document.getElementById('llGenSaveLocalBtn');
        if (btn) { const old = btn.textContent; btn.textContent = '✅ 已存本机'; setTimeout(function () { btn.textContent = old; }, 1800); }
        const tip = document.getElementById('llGenSailTip');
        if (tip) tip.textContent = '✅ 配置已保存（仅存本机，不上传云端），下次点「📜生成脚本」可直接下载使用';
        document.querySelectorAll('[data-sailsaved="' + lid + '"]').forEach(function (el) { el.style.display = 'inline'; });
    };
    window.__llSailDownloadLocal = function () {
        const lid = (window.__llCurGroup && window.__llCurGroup.lid) || '';
        const saved = __llSailGetSaved(lid);
        if (!saved) { alert('本机还没有保存这套航海脚本'); return; }
        const ta = document.getElementById('llGenScriptText');
        if (ta) ta.value = saved.content; // 直接填入可复制使用
        const n = String(lid).replace(/\D/g, '');
        try {
            const blob = new Blob(['\ufeff' + saved.content], { type: 'text/plain;charset=utf-8' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = '航海第' + n + '套脚本.txt';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
        } catch (e) {}
        const btn = document.getElementById('llGenDownloadLocalBtn');
        if (btn) { const old = btn.textContent; btn.textContent = '✅ 已下载/填入'; setTimeout(function () { btn.textContent = old; }, 1800); }
    };
    window._llGenScript = async function (tab, lid, side) {
        try {
            // 记住用户当前点击的天/组，供「保存到老马合作」生成文件名用
            window.__llCurGroup = { tab: tab, lid: lid, side: side };
            // 🔴 2026-12-23 秒开：打法配置已从本地缓存同步载入，点击不再 await 远程 Gist；
            //    后台节流刷新（5分钟一次）保证管理员切换后仍能同步，但不阻塞弹窗
            try { if (window.__scheduleActStyleRefresh) window.__scheduleActStyleRefresh(); } catch (e0) {}
            const _isSail = tab === 'sailing';
            // 大航海固定套用新打法引擎（按波数+绿点选卡），不受活动打法切换影响；航海不拉活动云端规则
            const _styleNow = _isSail ? 'new' : (window.__ACT_SCRIPT_STYLE || 'old');
            if (!_isSail && _styleNow === 'new' && window.ActivityScriptCloud) {
                try { await window.ActivityScriptCloud.refresh(); } catch (e) {}
            }
            const o = _load(); const L = o[tab] && o[tab][lid] ? o[tab][lid] : {};
            // 收集该阵容的英雄名（大航海=单人10卡固定阵容；活动=每日A/B）
            let heroes = [];
            try {
                if (_isSail) {
                    const sail = (window.LINEUP_LIBRARY && window.LINEUP_LIBRARY.sailing) || [];
                    const num = parseInt(String(lid).replace(/\D/g, ''), 10);
                    const row = sail.filter(function (x) { return x.id === lid || Number(x.n) === num; })[0];
                    if (row) heroes = (row.heroes || []).slice();
                } else {
                    const act = (window.LINEUP_LIBRARY && window.LINEUP_LIBRARY.activity) || [];
                    const day = parseInt(String(lid).replace(/\D/g, ''), 10);
                    const row = act.filter(function (x) { return parseInt(x.day, 10) === day; })[0];
                    if (row) heroes = (side === 'teammate' ? row.B : row.A) || [];
                }
            } catch (e) {}
            if (!heroes.length) {
                // 兜底：从 DOM 卡槽读
                heroes = Array.prototype.slice.call(document.querySelectorAll('.ll-slot[data-lid="' + lid + '"][data-side="' + side + '"]'))
                    .map(function (s) { return s.getAttribute('data-hero'); }).filter(Boolean);
            }
            if (!heroes.length) { alert('未找到该组阵容卡'); return; }

            const on = _getOn(tab, lid, side, heroes);
            const chosen = heroes.filter(function (h, i) { return on[i] && !_isJl(h); }); // 已上阵（精灵永远不上阵）
            if (!chosen.length) { alert('该组还没有上阵卡（先点卡片的绿点标记上阵）'); return; }
            const base = chosen.map(_baseName);
            const gc = base.filter(_isGc);                 // 工程卡（单独满上）
            const main = base.filter(function (n) { return !_isGc(n); }); // 主战卡

            // 检测上阵行10张卡里有没有光/魔精灵（精灵卡本身不占绿点上阵位，但会出现在上阵行/手牌里）
            //   光精灵 → 每张上阵卡加「光葫芦」（时间 00:00→00:01）；魔精灵 → 01:28起每5秒一魔
            const allBase = heroes.map(_baseName);
            // 候选卡去重（同名卡只列一次）
            const _dedup = function (arr) { const seen = {}; return arr.filter(function (n) { if (seen[n]) return false; seen[n] = 1; return true; }); };
            const hasGuang = allBase.some(function (n) { return n.indexOf('光精灵') >= 0; });
            const hasMo = allBase.some(function (n) { return n.indexOf('魔精灵') >= 0; });
            // 🔴 2026-12-09 冰精灵检测：有冰精灵才输出燃烧值89%/96%两行，没有就整行删掉
            const hasBing = allBase.some(function (n) { return n.indexOf('冰精灵') >= 0; });
            // 🔴 2026-12-04 按用户指定规则重写（此前移植错了表、也把工程卡放错了位置）：
            //   ① 加速优先级：火灵 > 虎弓 > 风灵 > 冰鸟 > 后羿 > 天使 > 水灵
            //      —— 小野/凤凰是「无敌链替代卡」，**不参与加速优先级**，永远垫后（与脚本管理器 app-features.js 一致）
            //   ② 工程卡永远不占 1-6 位（它不吃加速/顺序），**一律排最后**
            //   ③ 上卡序列：主战前3(含其余优先级卡) → 加速前2(第4、5位) → 蛇女(第6) → 其余主战 → 工程卡(最后)
            //      这样蛇女前一格就是加速卡，蛇女必定吃满加速
            const _shePriority = ['火灵','虎弓','风灵','冰鸟','后羿','天使','水灵'];
            const isShe = function (n) { return String(n).indexOf('蛇女') >= 0; };
            const hasShe = main.some(isShe);
            // 组里有蛇女但没打绿点 → 加速规则不会触发，明确提示，避免"为什么没加速"的困惑
            if (!hasShe && allBase.some(isShe)) {
                try { if (typeof showToast === 'function') showToast('该组有蛇女但未上阵（绿点未点），蛇女加速不会生效', 'warn'); } catch (e0) {}
            }
            let ordered;
            if (hasShe) {
                const sheCards = main.filter(isShe);
                const nonShe = main.filter(function (n) { return !isShe(n); });
                // 加速卡 = 命中优先级表的卡，按表内顺序排
                const accel = nonShe.filter(function (n) { return _shePriority.some(function (p) { return n.indexOf(p) >= 0; }); })
                    .sort(function (a, b) {
                        return _shePriority.findIndex(function (p) { return a.indexOf(p) >= 0; })
                             - _shePriority.findIndex(function (p) { return b.indexOf(p) >= 0; });
                    });
                const accelTop2 = accel.slice(0, 2);              // 第4、5位（蛇女正前方）
                const restPriority = accel.slice(2);              // 其余加速卡（优先级低，退到前3位）
                const plain = nonShe.filter(function (n) { return accel.indexOf(n) < 0; });  // 普通主战（含小野/凤凰）
                const first3 = restPriority.concat(plain).slice(0, 3);   // 前3位
                const leftover = nonShe.filter(function (n) { return first3.indexOf(n) < 0 && accelTop2.indexOf(n) < 0; });
                // 工程卡最后：它不参与 1-6 位顺序，放在第7位之后也不会挤掉蛇女的第6位
                ordered = first3.concat(accelTop2, sheCards, leftover, gc);
            } else {
                ordered = main.concat(gc);
            }

            // 拼上阵串：ordered 已按（可能的）蛇女加速规则排好
            //   有光精灵：光葫芦X,光葫芦Y,...,上X满,上Y满,...（与用户模板一致）
            //   无光精灵：上X满,上Y满,...
            // 🔴 2026-12-04 补「强制顺序上卡」：蛇女加速只有在服务端强制按顺序上卡时才生效
            //    （与脚本管理器 app-features.js 的 qiangZhiStr 一致；此前图库只重排顺序、漏了这个前缀，
            //      导致生成的脚本里蛇女吃不到加速）
            const qiangZhi = hasShe ? '强制顺序上卡,' : '';
            const shangStr = qiangZhi + (hasGuang
                ? ordered.map(function (n) { return '光葫芦' + n; }).join(',') + ',' + ordered.map(function (n) { return '上' + n + '满'; }).join(',')
                : ordered.map(function (n) { return '上' + n + '满'; }).join(','));

            // 模板（仅旧打法需要；新打法完全不拉远程模板，避免点击等待）
            let tpl = null;
            if (_styleNow !== 'new') {
                try { if (window.__loadScriptTpl) tpl = await window.__loadScriptTpl(); } catch (e) {}
            }
            if (!tpl) tpl = window.__SCRIPT_TPL_DEFAULT || { name: '默认', lines: ['00:00，{上阵}'] };

            // 魔化行：按每张卡的实际魔化开关写（没开魔化的卡不写，省得手动删）
            //   getCardMoHua 用图库同一套 cardId 解析（_llCardInfo），保证与卡面角标一致
            const moHua = allBase.filter(function (n) {
                if (_isJl(n)) return false;
                if (typeof getCardMoHua !== 'function') return false;
                try {
                    const pc = _llCardInfo(n, n);
                    return !!getCardMoHua(pc.id, 'my');
                } catch (e) { return false; }
            });
            // 战车行：用全称（chariotName），不带序号、不写简称（chariotShort 是显示用的简称，脚本里会出错）
            //   例：主战车：皇家宝藏号 / 副战车：地精飞艇号（副车即被融合的车）
            function _chariotFullName(idx) {
                if (!idx) return '未设置';
                return (typeof chariotName === 'function') ? (chariotName(idx) || '未设置') : '未设置';
            }
            const cst = (window.__tfjlChariot && window.__tfjlChariot[side]) || { main: 0, sub: 0 };
            // 🔴 2026-12-02 上阵行：精灵卡（光/魔/冰/木/雷/暗/幻/魂/彩精灵）一律排到最后，其余卡保持原顺序
            const shangArr = allBase.filter(function (n) { return !_isJl(n); }).concat(allBase.filter(_isJl));
            let out = '上阵：' + shangArr.join(',') + '\n'
                    + '皮肤：\n'
                    + '魔化：' + moHua.join(',') + '\n'
                    + '主战车：' + _chariotFullName(cst.main) + '\n'
                    + '副战车：' + _chariotFullName(cst.sub) + '\n\n';

            // ========== 🔴 新打法（2026-12-22）：首波按加速优先级上满 + 用户在弹窗里加的规则行 ==========
            if (_styleNow === 'new') {
                // 把生成上下文存到全局，供弹窗里"加/改规则"时实时重算脚本
                // 基于独立引擎创建上下文（其余默认参数 equipOpts/lvOpts/laoma/huanEquips 由引擎提供）
                window.__llNewCtx = window.ScriptStyleEngine.createContext({
                    // 🔴 2026-12-24：本组云端规则key(如 activity_d1_A)，rules编辑时自动同步云端供手机APP共用
                    cloudKey: (!_isSail && window.ActivityScriptCloud ? window.ActivityScriptCloud.groupKey(tab, lid, side) : ''), // 大航海只存本机，不写云端
                    header: out,                       // 上阵/皮肤/魔化/战车 固定头
                    firstCards: ordered.slice(),       // 首波上的卡（按加速优先级，含工程卡），光精灵勾选时逐张加光葫芦
                    hasShe: hasShe,                    // 上阵卡里有蛇女 → 首波加「强制顺序上卡,」（蛇女加速需要，搬自旧版）
                    firstAct: ordered.map(function (n) { return '上' + n + '满'; }).join(',') + ',',  // 首波动作（无光精灵）
                    cardOpts: _dedup(allBase.filter(function (n) { return !_isJl(n); })),  // 当前组全部非精灵卡（含没上第一波的，换卡/上卡/下卡候选）
                    ballOpts: _dedup(allBase.filter(_isJl)),                              // 当前组全部精灵卡（扔球候选）
                    // 🔴 2026-12-29 大航海有幻精灵时固定装备：41换龙心、211换烟斗；手动换装备规则仍最高优先
                    huanEquips: _isSail ? { 41: '龙心', 211: '烟斗' } : undefined,
                    maxWave: _isSail ? 230 : 200,
                    // 天下会固定三行尾注仅活动阵容用；大航海不带这些特殊指令
                    tailLines: _isSail ? [] : [
                        '天下会49关泥菩萨',
                        '天下会99自动解密',
                        '天下会149触发聂风在断浪攻击后秒数,15'
                    ]
                });
                // 🔴 必须在首次__llNewRender前应用云端规则，否则默认参数会把云端规则覆盖掉
                if (window.ActivityScriptCloud && window.__llNewCtx.cloudKey) {
                    const _cr = window.ActivityScriptCloud.get(window.__llNewCtx.cloudKey);
                    if (_cr) window.ActivityScriptCloud.applyRules(window.__llNewCtx, _cr);
                    else window.ScriptStyleEngine.applyPrefs(window.__llNewCtx);
                }
                out += window.__llNewRender();
            } else {
            // ========== 旧打法（火麒麟模板 + 占位符）—— 原样保留，永久存档可切回 ==========
            // 时间轴：模板行，占位符替换
            //   {上阵}    → 上阵串（有光精灵时光葫芦+上满）
            //   {魔精灵}  → 有魔精灵=「01:26,每5秒共5000次魔精灵,预备手牌魔精灵,」，无=整行跳过
            //   {冰精灵89}→ 有冰精灵=「燃烧值到达89%，预备手牌冰精灵」，无=整行跳过
            //   {冰精灵96}→ 有冰精灵=「燃烧值到达96%，每1秒共1次冰精灵」，无=整行跳过
            //   {时间}    → 01:26（火麒麟脚本固定时间）
            (tpl.lines || []).forEach(function (ln) {
                let line = String(ln);
                // 光精灵行：无光精灵则跳过；有则 00:55 每0.1秒共20次光精灵+关闭验光
                if (line.indexOf('{光精灵}') >= 0) {
                    if (!hasGuang) return;
                    line = line.replace(/\{光精灵\}/g, '00:55,每0.1秒共6次光精灵,关闭验光');
                }
                // 魔精灵行：无魔精灵则跳过整行；有则 01:26 起每5秒共5000次 + 预备手牌魔精灵
                if (line.indexOf('{魔精灵}') >= 0) {
                    if (!hasMo) return;
                    line = line.replace(/\{魔精灵\}/g, '01:26,每5秒共5000次魔精灵,预备手牌魔精灵,');
                }
                // 🔴 冰精灵89%行：有冰精灵才输出「燃烧值到达89%，预备手牌冰精灵」，无则整行删
                if (line.indexOf('{冰精灵89}') >= 0) {
                    if (!hasBing) return;
                    line = line.replace(/\{冰精灵89\}/g, '燃烧值到达89%，预备手牌冰精灵');
                }
                // 🔴 冰精灵96%行：有冰精灵才输出「燃烧值到达96%，每1秒共1次冰精灵」，无则整行删
                if (line.indexOf('{冰精灵96}') >= 0) {
                    if (!hasBing) return;
                    line = line.replace(/\{冰精灵96\}/g, '燃烧值到达96%，每1秒共1次冰精灵');
                }
                // 时间占位符（🔴 2026-12-09 火麒麟脚本固定 01:26）
                line = line.replace(/\{时间\}/g, '01:26');
                // 旧模板写死时间的兼容：火麒麟脚本统一 01:26（不再区分光精灵）
                if (line.indexOf('{上阵}') >= 0) line = line.replace(/00:00|00:01|01:28/, '01:26');
                line = line.replace(/\{上阵\}/g, shangStr);
                // 🔴 兜底：旧模板写死冰精灵文本(非占位符)时，没冰精灵也要删掉这两行，避免误输出
                if (!hasBing && (/燃烧值到达89%/.test(line) || /燃烧值到达96%/.test(line))) return;
                out += line + '\n';
            });
            } // end of else (旧打法)

            // 弹窗展示 + 复制
            let ov = document.getElementById('llGenScriptOverlay');
            if (!ov) {
                ov = document.createElement('div');
                ov.id = 'llGenScriptOverlay';
                // 悬浮窗：拖标题栏移动 + 右下角 resize:both 缩放（复用阵容图库的成熟模式）
                const _gw = Math.min(760, window.innerWidth - 16);
                const _gh = Math.max(420, Math.min(Math.round(window.innerHeight * 0.88), window.innerHeight - 16));
                const _gl = Math.max(8, Math.round((window.innerWidth - _gw) / 2));
                const _gt = Math.max(8, Math.round((window.innerHeight - _gh) / 2));
                ov.style.cssText = 'position:fixed;left:' + _gl + 'px;top:' + _gt + 'px;width:' + _gw + 'px;height:' + _gh + 'px;min-width:min(420px,90vw);min-height:280px;z-index:100050;display:flex;flex-direction:column;background:linear-gradient(160deg,#1a1a2e,#16213e);border:2px solid rgba(124,252,155,.4);border-radius:14px;box-shadow:0 8px 32px rgba(0,0,0,.6);resize:both;overflow:hidden;';
                ov.innerHTML = ''
                    + '<div id="llGenDrag" style="display:flex;align-items:center;gap:8px;padding:7px 12px;background:linear-gradient(135deg,#0f3d3a,#123c5c);border-radius:12px 12px 0 0;cursor:move;user-select:none;flex:0 0 auto;">'
                    + '<h3 style="color:#7cfc9b;margin:0;font-size:.92rem;">📜 阵容脚本 <span id="llGenTplName" style="color:rgba(255,255,255,.4);font-size:.7rem;font-weight:400;"></span></h3>'
                    + '<span style="flex:1;"></span>'
                    + '<span style="color:rgba(255,255,255,.35);font-size:.62rem;">拖标题栏移动 · 右下角可缩放</span>'
                    + '<span onclick="document.getElementById(\'llGenScriptOverlay\').style.display=\'none\'" style="cursor:pointer;color:#ff8a80;font-size:1.4rem;line-height:1;padding:0 4px;">×</span></div>'
                    + '<div style="flex:1 1 auto;overflow:auto;padding:10px;display:flex;flex-direction:column;">'
                    + '<div id="llNewRuleArea" style="display:none;margin-bottom:8px;padding:7px 8px;border:1px solid rgba(124,252,155,.3);border-radius:9px;background:rgba(124,252,155,.04);">'
                    + '<div id="llNewTip" style="color:rgba(255,255,255,.5);font-size:.65rem;line-height:1.35;margin-bottom:5px;background:rgba(255,193,7,.08);border-radius:5px;padding:3px 7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="第一波（1,上XX满…）来自你在阵容里点绿点选中要上的卡，按加速优先级排好自动上满。想改第一波，先关掉本窗口在阵容卡上重新点绿点，再点「📜生成脚本」。">💡 首波来自点绿点选中的卡，按加速优先级排好；要改首波请关窗重选后再生成</div>'
                    + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;flex-wrap:wrap;">'
                    + '<b style="color:#7cfc9b;font-size:.78rem;">＋ 加规则</b>'
                    + '<span style="color:rgba(255,255,255,.4);font-size:.64rem;" title="波数1-200 · 换卡/上卡/下卡/换装备/扔球 · 相同波数合并成一行 · 精灵动作排同波最后">波数1-200 · 同波合并</span>'
                    + '<button onclick="window.__llNewRuleAdd()" style="margin-left:auto;padding:3px 9px;background:rgba(124,252,155,.18);border:1px solid rgba(124,252,155,.4);color:#7cfc9b;border-radius:6px;cursor:pointer;font-size:.72rem;">＋ 添加</button></div>'
                    + '<div id="llNewRuleList"></div>'
                    + '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:5px;padding-top:5px;border-top:1px dashed rgba(255,255,255,.15);">'
                    + '<label style="display:inline-flex;align-items:center;gap:4px;color:#ff8a80;font-size:.74rem;cursor:pointer;font-weight:700;"><input type="checkbox" id="llNewMoju" onchange="window.__llNewSetMojiu(\'on\',this.checked)" style="cursor:pointer;">🔮 逢<input type="number" min="2" max="9" id="llNewBossTail" value="9" onclick="event.stopPropagation()" onchange="window.__llNewSetBossTail(this.value)" style="width:30px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#ffd700;border-radius:5px;padding:1px 2px;font-size:.74rem;text-align:center;" title="BOSS 所在波数尾数，默认9=逢9魔，可改8=逢8魔；同时同步智能换装 BOSS 尾数"><select id="llNewMojuSprite" onclick="event.stopPropagation()" onchange="window.__llNewSetMojiu(\'sprite\',this.value)" style="background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#ffd700;border-radius:5px;padding:1px 3px;font-size:.72rem;" title="选择自动打磨的精灵，前提是卡组里有对应精灵"><option value="魔精灵">魔精灵</option><option value="魂精灵">魂精灵</option></select>（自动打磨）</label>'
                    + '<label style="display:inline-flex;align-items:center;gap:3px;color:#ce93d8;font-size:.7rem;cursor:pointer;font-weight:700;" title="同时打魔精灵和魂精灵（需卡组里两者都有）"><input type="checkbox" id="llNewMojuBoth" onchange="window.__llNewSetMojiu(\'both\',this.checked)" style="cursor:pointer;">两者都要</label>'
                    + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;">从</span>'
                    + '<input type="number" min="1" max="200" id="llNewMojuFrom" value="49" onchange="window.__llNewSetMojiu(\'from\',this.value)" style="width:48px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#fff;border-radius:5px;padding:2px 4px;font-size:.72rem;">'
                    + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;">到</span>'
                    + '<input type="number" min="1" max="200" id="llNewMojuTo" value="199" onchange="window.__llNewSetMojiu(\'to\',this.value)" style="width:48px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#fff;border-radius:5px;padding:2px 4px;font-size:.72rem;">'
                    + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;">波，</span>'
                    + '<span id="llNewMojuMoParams" style="display:inline-flex;align-items:center;gap:4px;">每<input type="number" min="0.01" step="0.1" id="llNewMojuGap" value="5" onchange="window.__llNewSetMojiu(\'gap\',this.value)" style="width:42px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#fff;border-radius:5px;padding:2px 4px;font-size:.72rem;" title="间隔秒数，支持小数如0.1">秒共<input type="number" min="1" id="llNewMojuTimes" value="100" onchange="window.__llNewSetMojiu(\'times\',this.value)" style="width:46px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#fff;border-radius:5px;padding:2px 4px;font-size:.72rem;">次魔，</span>'
                    + '<span id="llNewMojuSoulParams" style="display:none;align-items:center;gap:4px;">每<input type="number" min="0.01" step="0.1" id="llNewMojuGapSoul" value="3" onchange="window.__llNewSetMojiu(\'gapSoul\',this.value)" style="width:42px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#fff;border-radius:5px;padding:2px 4px;font-size:.72rem;" title="魂精灵间隔秒数，支持小数如0.1">秒共<input type="number" min="1" id="llNewMojuTimesSoul" value="100" onchange="window.__llNewSetMojiu(\'timesSoul\',this.value)" style="width:46px;background:rgba(0,0,0,.4);border:1px solid rgba(255,138,128,.35);color:#fff;border-radius:5px;padding:2px 4px;font-size:.72rem;">次魂，</span>'
                    + '<span style="color:rgba(255,255,255,.45);font-size:.66rem;" title="魔打磨后带预备手牌魔精灵；魂不带预备手牌；BOSS打死后整十波停球（如56/59打磨都是60停球）">（整十波停球）</span>'
                    + '<button onclick="window.__llNewSetMojuSeg(\'add\')" style="margin-left:auto;padding:2px 8px;background:rgba(255,138,128,.14);border:1px solid rgba(255,138,128,.35);color:#ff8a80;border-radius:5px;cursor:pointer;font-size:.7rem;" title="像智能换装一样加多段打磨，每段独立设起止波/逢几波/魔或魂/间隔次数">＋ 加一段</button></div>'
                    + '<div id="llNewMojuSegs"></div>'
                    + '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:5px;padding-top:5px;border-top:1px dashed rgba(255,255,255,.15);">'
                    + '<label style="display:inline-flex;align-items:center;gap:4px;color:#ce93d8;font-size:.74rem;cursor:pointer;font-weight:700;"><input type="checkbox" id="llNewGuang" onchange="window.__llNewSetGuang(this.checked)" style="cursor:pointer;">✨ 第一波全部加光葫芦</label>'
                    + '<span id="llNewHint" style="color:#ff8a80;font-size:.68rem;"></span></div>'
                    + '<div id="llNewSmartRow" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:5px;padding-top:5px;border-top:1px dashed rgba(255,255,255,.15);" title="每10波一个抗性块，尾数1~8避开逢9 BOSS · 190~199定死龙心 · 后段覆盖前段 · 手动换装备优先">'
                    + '<label style="display:inline-flex;align-items:center;gap:4px;color:#ffd700;font-size:.74rem;cursor:pointer;font-weight:700;"><input type="checkbox" id="llNewSmartEquip" onchange="window.__llNewSetSmartEquip(\'on\',\'\',this.checked)" style="cursor:pointer;">🔧 智能换装（每10波块交替 · 可分段）</label>'
                    + '<button onclick="window.__llNewSetSmartEquip(\'add\')" style="margin-left:auto;padding:2px 8px;background:rgba(255,215,0,.14);border:1px solid rgba(255,215,0,.35);color:#ffd700;border-radius:5px;cursor:pointer;font-size:.7rem;">＋ 加一段</button>'
                    + '<span style="display:none;"><span id="llNewSmartTailRange">1~8</span>避开逢<span id="llNewSmartBossLabel">9</span> BOSS</span></div>'
                    + '<div id="llNewSmartSegs"></div></div>'
                    + '<div id="llGenSailTip" style="display:none;color:#7cfc9b;font-size:.7rem;margin-bottom:6px;background:rgba(124,252,155,.08);border-radius:6px;padding:4px 8px;"></div>'
                    + '<textarea id="llGenScriptText" readonly style="width:100%;flex:1 1 auto;min-height:120px;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.18);border-radius:9px;color:#e8eaf2;padding:9px;font-size:.75rem;line-height:1.42;resize:none;font-family:monospace;box-sizing:border-box;"></textarea>'
                    + '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">'
                    + '<button id="llGenCopyBtn" style="flex:1;min-width:120px;padding:8px;border:none;border-radius:9px;background:linear-gradient(135deg,#7cfc9b,#2f80ed);color:#07231f;font-weight:700;cursor:pointer;">📋 复制脚本</button>'
                    + '<button id="llGenSaveMaBtn" onclick="window.__llGenSaveMa()" style="display:none;flex:1;min-width:140px;padding:8px;border:none;border-radius:9px;background:linear-gradient(135deg,#e65100,#bf360c);color:#fff;font-weight:700;cursor:pointer;" title="保存到老马合作脚本目录">💾 保存到老马合作</button>'
                    + '<button id="llGenSaveLocalBtn" onclick="window.__llSailSaveLocal()" style="display:none;flex:1;min-width:130px;padding:8px;border:none;border-radius:9px;background:linear-gradient(135deg,#4ecdc4,#1f8a82);color:#062722;font-weight:700;cursor:pointer;" title="保存当前生成的脚本配置到本机浏览器，下次点开可直接下载使用，不上传云端">💾 保存配置</button>'
                    + '<button id="llGenDownloadLocalBtn" onclick="window.__llSailDownloadLocal()" style="display:none;flex:1;min-width:130px;padding:8px;border:none;border-radius:9px;background:linear-gradient(135deg,#ffd54f,#e6a817);color:#3a2500;font-weight:700;cursor:pointer;" title="读取本机已保存的这套脚本并下载/填入">⬇ 下载使用</button>'
                    + '<button onclick="document.getElementById(\'llGenScriptOverlay\').style.display=\'none\'" style="padding:8px 18px;border-radius:9px;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.06);color:#fff;cursor:pointer;">关闭</button></div>'
                    + '</div>';
                document.body.appendChild(ov);
                // 标题栏拖动（复用阵容图库模式）
                const _gBar = ov.querySelector('#llGenDrag');
                if (_gBar) _gBar.addEventListener('pointerdown', function (e) {
                    if (e.target.tagName === 'SPAN' && e.target.getAttribute('onclick')) return; // 点关闭不拖
                    const r = ov.getBoundingClientRect();
                    const dx = e.clientX - r.left, dy = e.clientY - r.top;
                    ov.style.left = r.left + 'px'; ov.style.top = r.top + 'px'; ov.style.right = 'auto';
                    const mv = function (e2) { ov.style.left = Math.max(0, e2.clientX - dx) + 'px'; ov.style.top = Math.max(0, e2.clientY - dy) + 'px'; };
                    const up = function () { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); };
                    document.addEventListener('pointermove', mv);
                    document.addEventListener('pointerup', up);
                });
                document.getElementById('llGenCopyBtn').addEventListener('click', function () {
                    const ta = document.getElementById('llGenScriptText');
                    let ok = false;
                    try { ta.select(); ok = document.execCommand('copy'); } catch (e) {}
                    if (!ok && navigator.clipboard) { try { navigator.clipboard.writeText(ta.value); ok = true; } catch (e) {} }
                    const b = document.getElementById('llGenCopyBtn');
                    b.textContent = ok ? '✅ 已复制' : '请手动全选复制';
                    setTimeout(function () { b.textContent = '📋 复制脚本'; }, 1800);
                });
            }
            // 🔴 老马脚本兼容：官方4字工程卡名 → 老马短名（上阵行/魔化行/时间轴全部转换，脚本里不能出现全称）
            //    不依赖 app-core.js 的 toLamaHeroName（部署时序可能滞后），这里直接替换，保证一定有
            const LAOMA_MAP = [
                [/邪能火炮/g, '火炮'], [/地精宝库/g, '宝库'], [/侏儒射线/g, '射线'], [/微型潜艇/g, '潜艇']
            ];
            let finalOut = out;
            LAOMA_MAP.forEach(function (pair) { finalOut = finalOut.replace(pair[0], pair[1]); });
            document.getElementById('llGenScriptText').value = finalOut;
            const tn = document.getElementById('llGenTplName');
            const ruleArea = document.getElementById('llNewRuleArea');
            const saveMaBtn = document.getElementById('llGenSaveMaBtn');
            const saveLocalBtn = document.getElementById('llGenSaveLocalBtn');
            const downloadLocalBtn = document.getElementById('llGenDownloadLocalBtn');
            const sailTip = document.getElementById('llGenSailTip');
            const sailSaved = _isSail ? __llSailGetSaved(lid) : null;
            const sailCfg = _isSail ? __llSailGetSettings(lid) : null;
            if (saveLocalBtn) saveLocalBtn.style.display = _isSail ? 'block' : 'none';
            if (downloadLocalBtn) downloadLocalBtn.style.display = (sailSaved ? 'block' : 'none');
            if (sailTip) {
                const showTip = _isSail && (sailSaved || sailCfg);
                sailTip.style.display = showTip ? 'block' : 'none';
                if (showTip) {
                    const dt = new Date((sailSaved && sailSaved.ts) || (sailCfg && sailCfg.ts) || Date.now());
                    sailTip.textContent = (sailSaved
                        ? '✅ 本机已有此套脚本（' + dt.toLocaleString('zh-CN') + '），已直接载入，点「⬇ 下载使用」即可'
                        : '✅ 已自动恢复上次设置（' + dt.toLocaleString('zh-CN') + '）')
                        + ' · 改设置自动缓存本机，不上传云端';
                }
            }
            if (_styleNow === 'new') {
                // 新打法：恢复本地偏好（用户改过的数字/选择/规则），按当前卡组精灵校验后秒开渲染
                if (ruleArea) ruleArea.style.display = 'block';
                if (saveMaBtn) saveMaBtn.style.display = 'block'; // 大航海同样支持「保存到老马合作」
                const E = window.ScriptStyleEngine;
                const c = window.__llNewCtx;
                if (_isSail) __llSailApplySettings(c, lid); // 大航海按套恢复上次设置（勾选/规则/打磨等）
                // 🔴 2026-12-24 规则已在创建ctx时应用(云端优先)，此处仅同步UI与校验精灵
                const mj = c.mojiu;
                const hasMo = (c.ballOpts || []).some(function (n) { return String(n).indexOf('魔精灵') >= 0; });
                const hasHun = (c.ballOpts || []).some(function (n) { return String(n).indexOf('魂精灵') >= 0; });
                if (mj.sprite === '魂精灵' && !hasHun) mj.sprite = '魔精灵';
                if (mj.both && (!hasMo || !hasHun)) mj.both = false;
                if (mj.on) {
                    const needMo = mj.sprite !== '魂精灵' || mj.both;
                    const needHun = mj.sprite === '魂精灵' || mj.both;
                    if ((needMo && !hasMo) || (needHun && !hasHun)) mj.on = false;
                }
                try { window.__llNewRenderSmartSegs(); window.__llNewSyncPrefsUI(); } catch (e) {}
                const styles = (typeof window.__getActScriptStyles === 'function') ? window.__getActScriptStyles() : null;
                if (tn) tn.textContent = _isSail
                    ? '（🚢 大航海 #' + (String(lid).replace(/\D/g, '') || lid) + ' · 仅存本机）'
                    : '（打法：' + ((styles && styles.new && styles.new.name) || '新打法·天下会）');
                try {
                    const full = E.buildFull(c);
                    document.getElementById('llGenScriptText').value = sailSaved ? sailSaved.content : full;
                } catch (e) {}
            } else {
                if (ruleArea) ruleArea.style.display = 'none';
                if (saveMaBtn) saveMaBtn.style.display = 'none';
                if (tn) tn.textContent = '（模板：' + (tpl.name || '默认') + '）';
            }
            ov.style.display = 'flex';
        } catch (e) { alert('生成脚本失败：' + ((e && e.message) || e)); }
    };

    // 🔴 2026-09-22 减伤计算全部改用主页现成的 getDamageReductionBreakdown（洗炼+小野/酋长/宝库特殊技能+战车，
    //    与主页完全一致）——旧的 _cardDr/_sumDr 只读洗炼、漏了特殊卡表级值和战车（用户实测 260% 只算出部分）。
    //    卡上不再画减伤角标（被名字挡住）；组头 🛡️ 悬浮显示主页同款拆分明细。
    function _drCards(tab, lid, heroes, side) {
        const L = _slot(tab, lid);
        return (heroes || []).map(function (n) {
            const f = _fusOf(L, n, side);
            if (f) { const p = (window.getFusionParts ? window.getFusionParts(f) : null); if (p && p.length >= 2) return p.map(_norm).join('+'); return _norm(f); }
            return _norm(n);
        }).map(function (n) { return { name: n }; });   // breakdown 的 cardList 元素格式 = {name}
    }
    function _refreshDrSums(root) {
        const els = (root || document.getElementById('llList') || document).querySelectorAll('.ll-drsum');
        // 🔴 2026-12-01 分片异步：每帧只算 2 个，切换 TAB 秒开（减伤数字几十毫秒内渐入，不再一次性阻塞 300-400ms）
        const arr = Array.prototype.slice.call(els);
        let i = 0;
        (function step() {
            if (i >= arr.length) return;
            for (let n = 0; n < 2 && i < arr.length; n++, i++) {
                const el = arr[i];
                try {
                    const heroes = JSON.parse(el.getAttribute('data-heroes') || '[]');
                    const tab = el.getAttribute('data-tab'), lid = el.getAttribute('data-lid'), side = el.getAttribute('data-side') || 'my';
                    const on = _getOn(tab, lid, side, heroes);
                    const chosen = heroes.filter(function (h, i2) { return on[i2]; });   // 🔴 2026-10-13 只算已上阵的卡
                    const cards = _drCards(tab, lid, chosen, side);
                    const table = el.getAttribute('data-table') || '我的';
                    const calc = window.calculateDamageReductionForCards, bd = window.getDamageReductionBreakdown;
                    if (!calc || !bd) { el.textContent = '🛡️—'; continue; }
                    const all = bd(cards, side, table);
                    el.textContent = '🛡️' + table + ' ' + all.total + '%';
                    // 🔴 2026-09-23 逐卡明细（用户要求）：10 张只能上 7 张，悬浮看到每张卡的减伤才能核算去掉哪 3 张。
                    //    单卡计算 skipChariot=true（战车不摊到卡上，主页「单卡明细」同款），战车单列一行。
                    // 🔴 2026-09-23 用户要求：明细里 0% 减伤的卡直接过滤不显示（只列真正有减伤的卡）
                    const lines = [];
                    cards.forEach(function (c) {
                        const v = calc([c.name], side, table, true);
                        if (v > 0) lines.push(c.name.replace(/\+/g, '·') + ' ' + v + '%');
                    });
                    if (all.chariot > 0) lines.push('战车 ' + all.chariot + '%');
                    const tip = '[' + table + '] ' + (lines.length ? lines.join('｜') + ' ｜ ' : '') + '合计 ' + all.total + '%';
                    el.title = tip;
                    el.setAttribute('data-tip', tip);
                } catch (e) {}
            }
            setTimeout(step, 0);
        })();
    }
    function _applySlots(root, done) {
        if (!window.applySkinBgToSlot) { try { if (done) done(); } catch (e0) {} return; }
        const slots = root.querySelectorAll('.ll-slot[data-hero]');
        const poolMap = (window.createLevelBadgeHTML && window.collectPoolCards) ? _poolTypeMap() : {};   // 每轮渲染只查一次卡池
        let i = 0;
        // 🔴 2026-12-01 打开图库卡顿：原来每个槽位同步递归、一次把 100 个槽处理完（实测 50-60ms），
        //    改成每 8 个让出一帧：首屏先出来，剩余槽位的角标/卡面在后续帧补齐。
        (function step() {
            if (i >= slots.length) { try { if (done) done(); } catch (e1) {} return; }
            const _end = Math.min(slots.length, i + 8);
            for (; i < _end; i++) _applyOneSlot(slots[i], poolMap);
            setTimeout(step, 0);
        })();
    }
    function _applyOneSlot(el, poolMap) {
        {
            const hero = el.getAttribute('data-hero');
            const side = el.getAttribute('data-side') || 'my';
            const tab = el.getAttribute('data-tab'), lid = el.getAttribute('data-lid');
            const L = _slot(tab, lid);
            // 🔴 2026-10-13 A/B 独立：融合/皮肤按「英雄#阵营」读（A组my / B组teammate 互不干扰）。
            //    皮肤：非融合态传 forceMainSkin=本阵容个人皮；融合态交给融合分支（保持原行为）。
            const fus = _fusOf(L, hero, side);
            const cur = fus || hero;
            const skin = _skinOf(L, hero, side);
            const pc = poolMap[cur];
            // 角标（融合/等级）同步先渲染，避免被皮肤异步加载阻塞；皮肤底图异步铺（失败不影响角标）
            _fusBadge(el, fus); _lvBadge(el, hero, fus, poolMap);
            if (window.applySkinBgToSlot) { try { window.applySkinBgToSlot(el, cur, pc ? pc.id : undefined, 'my', fus ? undefined : (skin || undefined), fus ? (skin || undefined) : undefined).catch(function () {}); } catch (e) {} }
        }
    }
    // 🔴 2026-09-22 快捷操作（与主页融合一致，用户要求）：
    //   左键 = 循环切换融合卡：原卡 → 融合变体1 → … → 原卡（列表 = getFusionVariantsForBase 主页现成数据）
    function _fusBadge(el, v) {
        const old = el.querySelector('.ll-fus'); if (old) old.remove();
        if (!v) return;
        let label = '融';
        try { const p = window.getFusionParts ? window.getFusionParts(v) : null; if (p && p.length >= 2) label = '融·' + p[1]; else label = '融·' + v; } catch (e) { label = '融·' + v; }
        const b = document.createElement('div');
        b.className = 'll-fus';
        b.style.cssText = 'position:absolute;left:1px;top:1px;pointer-events:none;';
        b.innerHTML = '<span style="background:rgba(156,39,176,0.85);color:#fff;font-size:0.56rem;padding:0 3px;border-radius:3px;">' + _esc(label) + '</span>';
        el.appendChild(b);
    }
    // 🔴 2026-09-29 主卡等级/魔化角标：与卡池同步 —— collectPoolCards 按英雄名反查卡池 id/type，
    //    createLevelBadgeHTML 读的就是卡池那套等级/魔化存储（my_<池id>），改卡池=全局生效，图库只做显示。
    //    副卡等级/魔化不用这里管：applySkinBgToSlot 的融合分支会按全局 fusionLevels/fusionMoHua 自动挂副卡角标（同为卡池数据源）。
    function _poolTypeMap() {
        // 🔴 2026-10-14 性能：旧实现调 collectPoolCards()（遍历整个卡池 + 每张查手牌 some + 算拼音 + 全列表排序），
        //    而图库每次重铺槽位竟跑 3 遍（_poolTypeMap×2 + _lvBadge 内 1 次）→「图库设置卡、主页却丝滑」的根因（主页不碰它）。
        //    这里只按需读 dataset 的 name/id/type 建 name→{id,type} 映射，不做任何重活。
        const m = {};
        try {
            document.querySelectorAll('.collapsible-section .card-item, #favoriteCardsGrid .card-item').forEach(function (el) {
                const name = el.dataset && el.dataset.name;
                if (name && !m[name]) m[name] = { id: el.dataset.id, type: el.dataset.type || 'gold' };
            });
        } catch (e) {}
        return m;
    }
    var _llIdMemo = {};
    // 🔴 2026-10-14 统一图库 cardId 解析：开魔化(setCardMoHua)与画卡面角标(createLevelBadgeHTML→getCardMoHua)必须用同一个 key，
    //    否则出现「设置弹窗显示魔化已开启、卡面无图标」。带记忆防「云卡/融合卡异步灌入卡池导致 base id↔fusion id 时序翻转」，
    //    卡池暂时查不到时用确定性兜底 hero_<名>，保证存/读 key 永远一致（等级+魔化角标至少能画出、不再时好时坏）。
    function _llCardInfo(hero, cur, poolMap) {
        const pm = poolMap || _poolTypeMap();
        const pc = pm[hero] || pm[cur];
        if (pc) { _llIdMemo[hero] = pc; return pc; }
        if (_llIdMemo[hero]) return _llIdMemo[hero];
        return { id: 'hero_' + hero, type: 'gold' };
    }
    function _lvBadge(el, hero, fus, poolMap) {
        if (!window.createLevelBadgeHTML) return;
        el.querySelectorAll('.card-level-badge').forEach(function (b) { b.remove(); });   // 只清主卡角标（等级+魔化图标）；副卡角标归主页融合管线管
        try {
            // 🔴 2026-10-13 已融合的卡：等级/魔化按基础英雄(hero)取 id（融合名不在卡池）；_llCardInfo 统一 id + 兜底，保证与设置弹窗存 key 一致
            const cur = fus || hero;
            const pc = _llCardInfo(hero, cur, poolMap);
            el.insertAdjacentHTML('afterbegin', window.createLevelBadgeHTML(pc.id, pc.type, 'my', hero));
        } catch (e) {}
    }
    // 🔴 2026-09-29 供主页设置弹窗（点图库角标弹出）回调：图库槽位按「阵容个人覆盖 + 卡池等级/魔化」整体重铺
    //    —— 弹窗改等级/魔化（全局存储）后 _reapplyCard 走这里，主卡角标立即刷新；皮肤改的是全局默认，
    //    若该槽有阵容个人皮肤覆盖则覆盖优先（与原逻辑一致）。
    window._llReapplySlot = function (el) {
        const hero = el.getAttribute('data-hero');
        const side = el.getAttribute('data-side') || 'my';
        const tab = el.getAttribute('data-tab'), lid = el.getAttribute('data-lid');
        const L = _slot(tab, lid);
        const fus = _fusOf(L, hero, side);
        const cur = fus || hero;
        const skin = _skinOf(L, hero, side);
        const pm = _poolTypeMap();               // 🔴 2026-10-14 只建一次映射，复用给下方与 _lvBadge，避免 2+1 次重复查询
        const pc = pm[hero] || pm[cur];
        // 🔴 2026-10-07 角标（等级/融合）先同步刷新做到瞬时反馈，皮肤底图异步铺不阻塞
        _fusBadge(el, fus); _lvBadge(el, hero, fus, pm);
        return Promise.resolve().then(function () { return window.applySkinBgToSlot(el, cur, pc ? pc.id : undefined, 'my', fus ? undefined : (skin || undefined), fus ? (skin || undefined) : undefined); })
            .catch(function () {});
    };
    // 🔴 2026-10-07 图库融合变体发现（修复「第1天有融合、第4天同主卡却无融合选项」）：
    //   主页 getAllFusionNames() 只枚举 window.cloudFusions 的键，管理员没录入的融合（如 电法炎魔）
    //   → getFusionVariantsForBase('电法') 返回 []，弹窗里就没有「融合变体」可点。
    //   但 getFusionParts('电法炎魔') 能拆出 ['电法','炎魔']，所以这里额外扫描「所有阵容数据里出现过的
    //   卡名」，把能拆成融合的建成 主卡 → [融合名] 索引，补齐云端表缺失的融合。
    function _llFusionIndex() {
        const map = {};
        const add = function (name) {
            const nm = (typeof name === 'string') ? name.trim() : '';
            if (!nm) return;
            try {
                const parts = (window.getFusionParts ? window.getFusionParts(nm) : null);
                if (parts && parts.length >= 2) {
                    const base = _norm(parts[0]);
                    (map[base] = map[base] || []);
                    if (map[base].indexOf(nm) < 0) map[base].push(nm);
                }
            } catch (e) {}
        };
        try { if (window.getAllFusionNames) (window.getAllFusionNames() || []).forEach(add); } catch (e) {}
        try {
            const D = _data();
            (D.sailing || []).forEach(function (s) { (s.heroes || []).forEach(add); });
            (D.activity || []).forEach(function (a) { ['A', 'B'].forEach(function (ab) { ((a && a[ab]) || []).forEach(add); }); });
        } catch (e) {}
        try {
            [((_featData && _featData.projs) || []), ((_featLocal && _featLocal.projs) || [])].forEach(function (arr) {
                (arr || []).forEach(function (o) {
                    if (!o || !o.pj) return;
                    ['myHandCards', 'teammateHandCards'].forEach(function (k) {
                        ((o.pj && o.pj[k]) || []).forEach(function (c) { add(c && c.name); });
                    });
                });
            });
        } catch (e) {}
        // 已存储的各阵容融合设置值（L.fus[主卡]=融合名）——覆盖「第1天手动融合过、第4天同主卡」的 discover 场景
        try {
            const o = _load();
            Object.keys(o || {}).forEach(function (tab) {
                const slots = o[tab] || {};
                Object.keys(slots).forEach(function (id) {
                    const fus = slots[id] && slots[id].fus;
                    if (fus && typeof fus === 'object') Object.keys(fus).forEach(function (k) { add(fus[k]); });
                });
            });
        } catch (e) {}
        return map;
    }
    // 主卡 → 可选融合名（云端表 + 图库数据里出现过的融合，取并集）
    function _llFusionVariantsFor(base) {
        const out = [];
        const push = function (n) { if (n && out.indexOf(n) < 0) out.push(n); };
        const b = _norm(base);
        try { if (window.getFusionVariantsForBase) (window.getFusionVariantsForBase(b) || []).forEach(push); } catch (e) {}
        try { ((_llFusionIndex() || {})[b] || []).forEach(push); } catch (e) {}
        return out;
    }
    // 🔴 2026-10-09 打开「模拟器」弹窗（脚本推演）：懒加载 app-scriptsim.js，避免影响首屏。
    window._llOpenScriptSim = function () {
        if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('打开模拟器');
        if (typeof window.loadModule === 'function') {
            window.loadModule('scriptsim').then(function () {
                if (typeof window.openScriptSimulator === 'function') window.openScriptSimulator();
                else alert('模拟器模块加载失败，请刷新重试');
            }).catch(function (e) {
                console.warn('[模拟器] 加载失败', e);
                alert('模拟器加载失败：' + (e && e.message || e));
            });
        } else {
            alert('模块加载器未就绪，请刷新后重试');
        }
    };
    // 🔴 2026-09-29 图库设置弹窗入口：与主页同款 showLevelDropdown（图库=全局/卡池作用域）+ 图库专属「融合切换」区
    //    （替代原左键循环）。切换完成自动重开弹窗，反映新的当前卡（等级/魔化/皮肤区全部按新卡刷新）。
    window._llOpenSettings = function (sl, e) {
        // 记录当前图库槽位：供换肤弹窗「应用到本 TAB 全部同名英雄」兜底读取（event.target 可能不在 .ll-slot 内）
        window.__llActiveSlot = sl;
        const hero = sl.getAttribute('data-hero');
        const side = sl.getAttribute('data-side') || 'my';
        const tab = sl.getAttribute('data-tab'), lid = sl.getAttribute('data-lid');
        const L = _slot(tab, lid);
        const fus = _fusOf(L, hero, side);
        const cur = fus || hero;
        // 🔴 2026-10-13 修复：已融合的卡 cur 是融合名（如 小野酋长），而 _poolTypeMap 只认基础英雄名 → 查不到 → 弹窗打不开，
        //    导致融合一次后无法再打开设置来切换/取消融合（"只能选一个、不能切换"）。改用基础英雄 hero 查池（兜底 cur）。
        //    同时：融合只取决于 cloudFusions（按英雄名），不强依赖卡在已渲染卡池里；若 _poolTypeMap 没有该卡（如小野未纳入主页面卡池渲染），
        //    用兜底 id=hero / type='gold' 让设置弹窗照常打开，否则单卡右键会直接打不开、看不到任何融合选项。
        // 🔴 2026-10-14 用 _llCardInfo 统一 cardId（与 _lvBadge 画卡面角标同一解析 + 记忆 + 兜底），
        //    保证「设置里开魔化存的 key」与「卡面 getCardMoHua 读的 key」永远一致，杜绝"设置已开启、卡面无图标/时好时坏"。
        const _ci = _llCardInfo(hero, cur);
        const pcId = _ci.id;
        const pcType = _ci.type;
        // 🔴 2026-10-20 统一用官方版式「英雄详情」面板（与主页同一套：等级进度条/属性详情/升级预览/皮肤/魔化/融合）。
        //    面板内部已识别 .ll-slot（写本槽个人皮肤/融合覆盖并重铺该槽），故图库与主页交互完全一致。
        if (window.showHeroDetailModal) {
            window.showHeroDetailModal(e, pcId, pcType, 'my', cur);
            return;
        }
        if (!window.showLevelDropdown) return;
        window.showLevelDropdown(e, pcId, pcType, 'my', cur);
        try {
            const base = fus ? hero : cur;
            const variants = _llFusionVariantsFor(base);
            if (variants.length) {
                const root = document.querySelector('.card-settings-popup-root');
                let box = root ? root.firstElementChild : null;
                if (!box && root) box = root;   // 兜底：弹窗结构变化时挂到 root 本身，保证融合变体区一定能显示
                if (box) {
                    // 🔴 2026-10-07 与主页完全一致：用「🔗 融合变体（选副卡）」按钮组（不融合 + 各融合变体），
                    //    取代原「🔄 循环切换融合」按钮——图库此前交互与主页不一致，且只能循环、不能像主页那样直接选副卡。
                    const sec = document.createElement('div');
                    sec.style.cssText = 'margin:14px 0 6px;border-top:1px solid rgba(255,255,255,0.1);padding-top:10px;';
                    const t = document.createElement('div');
                    t.style.cssText = 'color:#60a5fa;margin-bottom:6px;';
                    t.textContent = '🔗 融合变体（选副卡）';
                    const row = document.createElement('div');
                    row.id = 'csFusionVariantRow';
                    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;';
                    const opts = [hero].concat(variants);
                    opts.forEach(function (opt) {
                        const parts = (window.getFusionParts ? window.getFusionParts(opt) : null) || [];
                        const label = (opt === hero) ? '不融合' : ((parts.length >= 2) ? parts[1] : opt);
                        const selected = (opt === cur);
                        const b = document.createElement('button');
                        b.textContent = label;
                        b.dataset.value = opt;
                        b.style.cssText = 'padding:4px 8px;border-radius:7px;border:1px solid ' + (selected ? '#60a5fa' : 'rgba(255,255,255,0.2)') + ';background:' + (selected ? '#60a5fa' : 'transparent') + ';color:' + (selected ? '#1a1a2e' : '#fff') + ';cursor:pointer;font-size:0.76rem;font-weight:' + (selected ? '600' : '400') + ';';
                        b.onclick = function () {
                            _llTrack('阵容图库选融合');
                            const pick = opt;
                            const newFus = (pick === hero) ? '' : pick;
                            const shown = newFus || hero;
                            const pparts = (window.getFusionParts ? window.getFusionParts(pick) : null) || [];
                            const sub = (newFus && pparts.length >= 2) ? pparts[1] : '';
                            window._llSet(tab, lid, 'fus', hero + '#' + side, newFus);
                            if (sub) { try { window.fusionSkins = window.fusionSkins || {}; window.fusionSkins[sub] = ''; } catch (e2) {} }
                            const pm = _poolTypeMap();
                            const pc2 = pm[shown];
                            // 🔴 2026-10-14 不重开整个弹窗：避免重复创建所有缩略图/DOM 导致选副卡卡顿；改为只更新必要部分
                            Promise.resolve()
                                .then(function () { var _sk = _skinOf(_slot(tab, lid), hero, side); return window.applySkinBgToSlot(sl, shown, pc2 ? pc2.id : undefined, 'my', newFus ? undefined : (_sk || undefined), newFus ? (_sk || undefined) : undefined); })
                                .catch(function () {})
                                .then(function () {
                                    _fusBadge(sl, newFus); _lvBadge(sl, hero, newFus, pm);
                                    // 减伤重算放到空闲时执行，不阻塞即时反馈
                                    (typeof requestIdleCallback === 'function' ? requestIdleCallback : function (fn) { setTimeout(fn, 150); })(function () {
                                        try { _refreshDrSums(document.getElementById('llList')); } catch (e2) {}
                                    });
                                    try {
                                        var rbox = document.querySelector('.card-settings-popup-root');
                                        var vr = rbox && rbox.querySelector('#csFusionVariantRow');
                                        if (vr) vr.querySelectorAll('button').forEach(function (x) {
                                            var sel = (x.dataset.value === pick);
                                            x.style.borderColor = sel ? '#60a5fa' : 'rgba(255,255,255,0.2)';
                                            x.style.background = sel ? '#60a5fa' : 'transparent';
                                            x.style.color = sel ? '#1a1a2e' : '#fff';
                                            x.style.fontWeight = sel ? '600' : '400';
                                        });
                                        // 只重建副卡设置区（删旧建新），不重建整个弹窗
                                        if (typeof window.__rerenderFusionSubSection === 'function') window.__rerenderFusionSubSection(shown);
                                    } catch (e3) {}
                                })
                                .catch(function () {});
                        };
                        row.appendChild(b);
                    });
                    sec.appendChild(t);
                    sec.appendChild(row);
                    // 🔴 2026-10-14 插入到「魔化（主卡）」之下（#csMhEnd 锚点，由 showLevelDropdown 提供），而非弹窗最底部
                    var _anchor = box.querySelector('#csMhEnd');
                    if (_anchor && _anchor.parentNode) _anchor.parentNode.insertBefore(sec, _anchor);
                    else box.appendChild(sec);
                }
            }
        } catch (e2) {}
    };
    window._llFuseCycle = function (el) {
        const hero = el.getAttribute('data-hero'), tab = el.getAttribute('data-tab'), lid = el.getAttribute('data-lid');
        const side = el.getAttribute('data-side') || 'my';
        const L = _slot(tab, lid);
        const variants = (window.getFusionVariantsForBase ? window.getFusionVariantsForBase(_norm(hero)) : []);
        _llTrack('阵容图库切融合');
        if (!variants.length) { try { if (typeof showToast === 'function') showToast(hero + ' 没有可融合的卡', 'info'); } catch (e2) {} return; }
        // 🔴 2026-09-22 主页同款循环（用户要求）：关闭 → 变体1(副卡默认皮) → 变体1(副卡皮2) → … → 变体N(…) → 关闭
        //    融合卡与副卡皮肤一次循环搞定；右键仍独立切主卡皮肤，互不影响。
        const _nm = function (s) { return (typeof s === 'string') ? s : (s && s.name) || ''; };
        const steps = [{ v: '', sub: '', skin: '' }];
        variants.forEach(function (v) {
            const parts = (window.getFusionParts ? window.getFusionParts(v) : null) || [];
            const sub = _norm(parts[1] || '');
            const subSkins = ((sub && window.getHeroSkins) ? window.getHeroSkins(sub) : []).map(_nm).filter(Boolean);
            // 🔴 2026-09-24 用户要求：卡池里给副卡设的那张皮排第一 —— 切一下就是它，不用点十几下（默认皮仍在末尾可循环到）
            const poolSkin = (sub && window.getPoolOnlySkin) ? (window.getPoolOnlySkin(null, sub) || '') : '';
            const ordered = [];
            const hasPool = !!(poolSkin && poolSkin !== '默认' && subSkins.indexOf(poolSkin) >= 0);
            if (hasPool) ordered.push(poolSkin);
            subSkins.forEach(function (sk) { if (ordered.indexOf(sk) < 0) ordered.push(sk); });
            const skins = hasPool ? ordered.concat(['']) : [''].concat(ordered);
            skins.forEach(function (sk) { steps.push({ v: v, sub: sub, skin: sk }); });
        });
        const curFuse = _fusOf(L, hero, side);
        const curParts = curFuse ? ((window.getFusionParts ? window.getFusionParts(curFuse) : null) || []) : [];
        const curSub = curParts[1] || '';
        const curSkin = curSub && window.fusionSkins && window.fusionSkins[curSub] !== undefined ? (window.fusionSkins[curSub] || '') : '';
        let idx = steps.findIndex(function (s) { return s.v === curFuse && s.sub === curSub && s.skin === curSkin; });
        if (idx < 0) idx = steps.findIndex(function (s) { return s.v === curFuse; });   // 变体在但副卡皮对不上 → 从该变体段继续
        if (idx < 0) idx = 0;
        const next = steps[(idx + 1) % steps.length];
        window._llSet(tab, lid, 'fus', hero + '#' + side, next.v);
        if (next.sub) { try { window.fusionSkins = window.fusionSkins || {}; window.fusionSkins[next.sub] = next.skin; } catch (e2) {} }
        const shown = next.v || hero;
        const pm = _poolTypeMap();
        const pc2 = pm[shown];
        return Promise.resolve().then(function () { var _sk = _skinOf(L, hero, side); return window.applySkinBgToSlot(el, shown, pc2 ? pc2.id : undefined, 'my', next.v ? undefined : (_sk || undefined), next.v ? (_sk || undefined) : undefined); }).catch(function () {}).then(function () { _fusBadge(el, next.v); _lvBadge(el, hero, next.v, pm); _refreshDrSums(document.getElementById('llList')); });
        try { if (typeof showToast === 'function') showToast(next.v ? (next.v + (next.skin ? ' · 副卡皮:' + next.skin : ' · 副卡默认皮')) : '已关闭融合（' + hero + '）', 'info'); } catch (e2) {}
    };
    //   右键 = 循环【主卡】皮肤（🔴 2026-09-22 修复：融合后也一直可切，与左键融合循环互不影响；列表=主页卡池 getHeroSkins）
    window._llSkinCycle = function (el) {
        const hero = el.getAttribute('data-hero'), tab = el.getAttribute('data-tab'), lid = el.getAttribute('data-lid');
        const side = el.getAttribute('data-side') || 'my';
        const L = _slot(tab, lid);
        const _nm = function (s) { return (typeof s === 'string') ? s : (s && s.name) || ''; };
        _llTrack('阵容图库切皮肤');
        const cur = _skinOf(L, hero, side);
        let list = [];
        if (window.getHeroSkins) list = (window.getHeroSkins(_norm(hero)) || []).map(_nm).filter(Boolean);
        else list = ((window.skinRegistry && window.skinRegistry[_norm(hero)]) || []).map(_nm).filter(Boolean);
        const names = [''].concat(list);
        let i = names.indexOf(cur); if (i < 0) i = 0;
        const next = names[(i + 1) % names.length];
        window._llSet(tab, lid, 'skin', hero + '#' + side, next);
        const fus = (L.fus && L.fus[hero]) || '';
        const shown = fus || hero;
        // 🔴 融合态必须传第6参 forceMainSkin（融合分支只认它，第5参被忽略）——修复"显示切了但皮肤没换"
        Promise.resolve().then(function () { return window.applySkinBgToSlot(el, shown, shown, 'my', next || undefined, fus ? (next || undefined) : undefined); })
            .catch(function () {}).then(function () { _lvBadge(el, hero, fus); _refreshDrSums(document.getElementById('llList')); });
        try { if (typeof showToast === 'function') showToast(hero + ' 主卡皮肤 → ' + (next || '默认'), 'info'); } catch (e2) {}
    };
    // ---------- 活动脚本（🔴 2026-09-22 用户要求：活动可以用脚本去打，每天一个脚本，可上传到脚本分享供大家使用） ----------
    // 🔴 2026-09-23 抽出的上传函数（多脚本复用）：把脚本内容传到 Gist 脚本分享，返回 raw_url
    window._doScriptUpload = async function (content, fname) {
        if (typeof window.uploadScriptToGist === 'function') return await window.uploadScriptToGist({ name: fname }, content);
        const token = (typeof window.getGistToken === 'function') ? window.getGistToken() : '';
        if (!token) throw new Error('无 Gist Token（请在主页设置里配置）');
        const resp = await fetch('https://api.github.com/gists', { method: 'POST', headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': 'token ' + token }, body: JSON.stringify({ description: '脚本分享: ' + fname, public: true, files: { [fname]: { content: content } } }) });
        if (!resp.ok) { const er = await resp.json().catch(function () { return {}; }); throw new Error(er.message || ('HTTP ' + resp.status)); }
        const data = await resp.json();
        const fd = data.files && data.files[fname];
        return (fd && fd.raw_url) || data.html_url || '';
    };
    // 多脚本管理弹窗（🔴 2026-09-23 重做：粘贴 TXT / 选 .txt 文件 → 直接上传云端分享；预览统一走 openScriptNotebook）
    window._llScriptDlg = function (id) {
        const old = document.getElementById('llScriptDlg'); if (old) old.remove();
        const day = String(id).replace(/^d/, '');
        const m = document.createElement('div'); m.id = 'llScriptDlg';
        m.style.cssText = 'position:fixed;inset:0;z-index:100001;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;';
        const box = document.createElement('div');
        box.dataset.day = id;   // 🔴 供云端刷新时定位是哪一天
        box.style.cssText = 'width:min(600px,94vw);max-height:88vh;overflow:auto;background:linear-gradient(160deg,#141a33,#0d1b2a);border:1px solid rgba(240,147,43,0.5);border-radius:12px;padding:14px;box-shadow:0 8px 32px rgba(0,0,0,0.6);';
        box.innerHTML =
            '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;"><b style="color:#f0932b;font-size:0.95rem;">📜 活动·第' + _esc(day) + '天 · 阵容脚本（可多个）</b><span style="flex:1;"></span><button id="llScriptClose" style="background:transparent;border:none;color:#fff;font-size:1.2rem;cursor:pointer;">×</button></div>'
            + '<div style="color:rgba(255,255,255,0.45);font-size:0.68rem;margin-bottom:6px;">粘贴 TXT 文本或选 .txt 文件 → 点「☁ 上传分享」即上传到云端公开分享（与需求墙同一套）。点脚本名用<b style="color:rgba(255,255,255,0.7);">脚本记事本</b>打开：可改颜色、看减伤、📊对比、查找替换、📥下载、📁导入老马。</div>'
            + '<textarea id="llScriptText" placeholder="把 TXT 脚本内容粘贴到这里…" style="width:100%;box-sizing:border-box;height:150px;resize:vertical;padding:8px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.35);color:rgba(255,255,255,0.92);font-size:0.78rem;font-family:Consolas,monospace;"></textarea>'
            + '<input type="file" id="llScriptFile" accept=".txt,text/plain" style="display:none">'
            + '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">'
            + '<button id="llScriptUp" style="padding:6px 14px;border-radius:8px;border:1px solid rgba(240,147,43,0.55);background:rgba(240,147,43,0.15);color:#f0932b;cursor:pointer;font-size:0.78rem;font-weight:700;">☁ 上传分享（TXT）</button>'
            + '<button id="llScriptPick" style="padding:6px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.25);background:transparent;color:rgba(255,255,255,0.75);cursor:pointer;font-size:0.78rem;">📁 选择 .txt 文件</button>'
            + '<button id="llScriptSave" style="padding:6px 14px;border-radius:8px;border:1px solid rgba(78,205,196,0.5);background:rgba(78,205,196,0.15);color:#4ecdc4;cursor:pointer;font-size:0.78rem;">💾 只存本机</button>'
            + '<button id="llScriptCopy" style="padding:6px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.25);background:transparent;color:rgba(255,255,255,0.75);cursor:pointer;font-size:0.78rem;">📋 复制</button>'
            + '</div>'
            + '<div id="llScriptList" style="margin-top:12px;"></div>';
        m.appendChild(box); document.body.appendChild(m);
        const ta = box.querySelector('#llScriptText');
        const listEl = box.querySelector('#llScriptList');
        function _copy(txt, tip) { try { (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { try { if (typeof showToast === 'function') showToast(tip, 'info'); } catch (e) {} }).catch(function () {}); } catch (e) {} }
        async function _renderList() {
            const arr = await _llDayScriptsAll(id);
            if (!arr.length) { listEl.innerHTML = '<div style="color:rgba(255,255,255,0.4);font-size:0.72rem;padding:8px;border:1px dashed rgba(255,255,255,0.15);border-radius:8px;">（暂无脚本：粘贴 TXT 文本或选 .txt 文件 → 点「☁ 上传分享」）</div>'; return; }
            listEl.innerHTML = '<div style="color:rgba(255,255,255,0.6);font-size:0.7rem;margin-bottom:6px;">该天共 ' + arr.length + ' 个脚本：</div>' + arr.map(function (s) {
                const cloud = !!s.url;
                return '<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;margin-bottom:6px;background:rgba(0,0,0,0.25);border-radius:8px;border:1px solid ' + (cloud ? 'rgba(78,205,196,0.3)' : 'rgba(240,147,43,0.3)') + ';">'
                    + '<span onclick="_llOpenScript(\'' + id + '\',\'' + s.id + '\')" style="cursor:pointer;flex:1;color:' + (cloud ? '#4ecdc4' : '#f0932b') + ';font-size:0.78rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + _esc(s.name) + (s.author ? ' · 分享者：' + _esc(s.author) : '') + '">' + _esc(s.name) + (cloud ? ' ☁' : ' 💾') + (s.author ? ' <span style="opacity:0.6;font-size:0.66rem;">by ' + _esc(s.author) + '</span>' : '') + '</span>'
                    + '<button onclick="_llOpenScript(\'' + id + '\',\'' + s.id + '\')" title="用脚本记事本打开（改颜色/减伤/对比）" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:rgba(255,255,255,0.8);cursor:pointer;font-size:0.72rem;">👁</button>'
                    + '<button onclick="_llImportToLaoMa(\'' + id + '\',\'' + s.id + '\')" title="一键导入到老马" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(255,152,0,0.4);background:rgba(255,152,0,0.12);color:#ff9800;cursor:pointer;font-size:0.72rem;">📁老马</button>'
                    + (s.cloud ? '' : '<button onclick="_llRenameScript(\'' + id + '\',\'' + s.id + '\')" title="改名" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:rgba(255,255,255,0.7);cursor:pointer;font-size:0.72rem;">✏</button>')
                    + (cloud ? '<button onclick="_llImportLocal(\'' + id + '\',\'' + s.id + '\')" title="存一份本机副本" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(78,205,196,0.4);background:rgba(78,205,196,0.12);color:#4ecdc4;cursor:pointer;font-size:0.72rem;">📥副本</button>' : '')
                    + '<button onclick="_llScriptDel(\'' + id + '\',\'' + s.id + '\')" title="删除脚本" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(255,107,107,0.4);background:rgba(255,107,107,0.12);color:#ff6b6b;cursor:pointer;font-size:0.72rem;">🗑</button>'
                    + '</div>';
            }).join('');
        }
        box.querySelector('#llScriptClose').addEventListener('click', function () { m.remove(); });
        m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
        const fileInput = box.querySelector('#llScriptFile');
        let pendingAuto = false;
        fileInput.addEventListener('change', function () { const f = this.files && this.files[0]; if (!f) return; const reader = new FileReader(); reader.onload = function () { ta.value = String(reader.result || ''); if (pendingAuto) { pendingAuto = false; _upload(ta.value.trim(), f.name); } }; reader.onerror = function () { try { if (typeof showToast === 'function') showToast('读文件失败', 'error'); } catch (e) {} }; reader.readAsText(f); });
        // 🔴 选 .txt 文件后自动上传（一键完成）；点「选择文件」即 pendingAuto
        box.querySelector('#llScriptPick').addEventListener('click', function () { pendingAuto = true; fileInput.click(); });
        // 统一产出 .txt 文件名（选文件时沿用原文件名，粘贴时自动生成）
        function _fname(hint) {
            let n = String(hint || '').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').trim();
            if (!n) n = '活动第' + day + '天_阵容_' + String(Date.now()).slice(-6);
            if (!/\.txt$/i.test(n)) n += '.txt';
            return n;
        }
        // 上传分享：走需求墙同一套 uploadScriptToGist（默认公开分享，返回 raw_url）
        async function _upload(content, hint) {
            if (!content) { try { if (typeof showToast === 'function') showToast('先粘贴 TXT 文本，或点「📁 选择 .txt 文件」', 'warn'); } catch (e) {} return; }
            const fname = _fname(hint);
            const up = box.querySelector('#llScriptUp'); up.disabled = true; up.textContent = '⏳ 上传中…';
            try {
                const url = await window._doScriptUpload(content, fname);
                const sid = _newSid();
                _upsertScript(id, { id: sid, name: fname, content: content, url: url, shared: true });
                _llTrack('阵容图库脚本上传');
                try { if (typeof showToast === 'function') showToast('已上传分享：' + fname, 'success'); } catch (e) {}
                ta.value = ''; _renderList(); if (typeof _llRenderScripts === 'function') _llRenderScripts(id);
                // 🔴 写云端共享索引：写成功=所有人（含网页端）在该天都能看到；失败不回滚（脚本 Gist 已建、raw_url 已拿到）
                let okIdx = false;
                try { okIdx = await _llIdxMutate(function (d) { (d[id] = d[id] || []).unshift({ id: sid, name: fname, url: url, author: _llAuthor(), ts: Date.now() }); }); } catch (e) {}
                try { if (typeof showToast === 'function') showToast(okIdx ? '已加入云端分享列表（所有人可见）' : '注意：云端分享列表写入失败，当前仅本机可见（可稍后重传）', okIdx ? 'success' : 'warn'); } catch (e) {}
            } catch (e) { try { if (typeof showToast === 'function') showToast('上传失败：' + (e && e.message || e) + '（需要已配置 Gist Token）', 'error'); } catch (e2) {} }
            up.disabled = false; up.textContent = '☁ 上传分享（TXT）';
        }
        box.querySelector('#llScriptUp').addEventListener('click', function () { const c = ta.value.trim(); if (!c) { pendingAuto = true; fileInput.click(); return; } _upload(c); });
        box.querySelector('#llScriptSave').addEventListener('click', function () {
            const content = ta.value.trim();
            if (!content) { try { if (typeof showToast === 'function') showToast('先粘贴 TXT 文本或选择 .txt 文件', 'warn'); } catch (e) {} return; }
            _upsertScript(id, { id: _newSid(), name: _fname(), content: content, url: '', shared: false });
            _llTrack('阵容图库保存脚本');
            try { if (typeof showToast === 'function') showToast('已存本机（第' + day + '天）', 'info'); } catch (e) {}
            ta.value = ''; _renderList(); if (typeof _llRenderScripts === 'function') _llRenderScripts(id);
        });
        box.querySelector('#llScriptCopy').addEventListener('click', function () { _copy(ta.value, '脚本内容已复制'); });
        _renderList();
        setTimeout(function () { ta.focus(); }, 0);
    };
    // 🔴 2026-09-23 重做：预览/编辑统一调用项目现成的「脚本记事本」openScriptNotebook
    // （自带改颜色、减伤栏、📊对比、查找替换、📥下载、📁另存/导入项目；与需求墙看 TXT 完全是同一套）
    // 🔴 zAboveSettings:true → 记事本走 100000+ 层级，盖过阵容图库面板(99996)/脚本弹窗(100001)，不会再被挡在后面
    window._llOpenScript = async function (id, sid) {
        const s = await _llFindScript(id, sid); if (!s) return;
        if (typeof window.openScriptNotebook !== 'function') { try { if (typeof showToast === 'function') showToast('脚本记事本未加载，请刷新页面后重试', 'error'); } catch (e) {} return; }
        if (s.content) { window.openScriptNotebook({ name: s.name, content: s.content, fileIndex: -1, zAboveSettings: true }); return; }
        // 云端脚本（本机只有链接没有正文）→ 内联 fetch raw 再交给记事本
        // 注：previewScriptFile 是 app-core 的私有函数（从未挂到 window），不能依赖
        if (s.url) {
            try { if (typeof showToast === 'function') showToast('正在拉取云端脚本…', 'info'); } catch (e) {}
            try {
                const txt = await fetch(s.url).then(function (r) { return r.text(); });
                window.openScriptNotebook({ name: s.name, content: txt || '', fileIndex: -1, zAboveSettings: true });
            } catch (e) { try { if (typeof showToast === 'function') showToast('云端脚本拉取失败', 'error'); } catch (e2) {} }
            return;
        }
        window.openScriptNotebook({ name: s.name, content: '', fileIndex: -1, zAboveSettings: true });
    };
    // 删除脚本：本机直接删；云端先删 Gist 再移除引用
    window._llScriptDel = async function (id, sid) {
        const s = await _llFindScript(id, sid); if (!s) return;
        const isCloud = !!s.url;
        if (!confirm('确定删除该' + (isCloud ? '云端' : '本机') + '脚本？' + (isCloud ? '（云端 Gist 也会一并删除，不可恢复）' : ''))) return;
        if (isCloud) {
            try { await window._deleteGist(s.url); }
            catch (e) { try { if (typeof showToast === 'function') showToast('删除云端失败：' + (e && e.message || e) + '，仅移除引用', 'error'); } catch (e2) {} }
            // 从云端共享索引剔除（失败只提示，不回滚本机）
            try { await _llIdxMutate(function (d) { if (d[id]) d[id] = d[id].filter(function (x) { return x.url !== s.url; }); }); } catch (e) {}
            _llCloudCache = null;
        }
        _delScript(id, sid);   // 纯云端条目本机无记录，此步为空操作
        try { if (typeof showToast === 'function') showToast('已删除脚本', 'info'); } catch (e) {}
        _llRefresh(id);
    };
    // 🔴 列表刷新：旧弹窗列表（已停用）+ 底部脚本包区块，保证两处一致
    function _llRefresh(id) {
        if (typeof _llRenderScripts === 'function') _llRenderScripts(id);
        if (document.getElementById('llScriptDlg') && typeof _llScriptDlg === 'function') _llScriptDlg(id);
        if (state.tab === 'act') _actPackRender('llPackArea', { upload: false, del: false });
    }
    // 一键导入到老马：复用项目现成的 importToLaoMaFromWall（桌面端 Tauri 写老马目录）
    window._llImportToLaoMa = async function (id, sid) {
        const s = await _llFindScript(id, sid); if (!s) return;
        let url = s.url;
        if (!url) {
            try { if (typeof showToast === 'function') showToast('未分享，先上传到脚本分享再导入老马…', 'info'); } catch (e) {}
            url = await window._doScriptUpload(s.content, s.name);
            _upsertScript(id, { id: sid, name: s.name, content: s.content, url: url, shared: true });
            _llTrack('阵容图库脚本上传');
            _llRefresh(id);
        }
        if (typeof window.importToLaoMaFromWall === 'function') {
            window.importToLaoMaFromWall(url, s.name);
        } else {
            alert('导入到老马功能仅限桌面版 App 使用（网页版请点「📥 下载」后手动导入老马）');
        }
    };
    // 改名（自定义弹窗，避免 Tauri 桌面端 prompt 返回 null 失效）
    window._llRenameScript = async function (id, sid) {
        const s = await _llFindScript(id, sid); if (!s) return;
        const m = document.createElement('div'); m.id = 'llRenameModal';
        m.style.cssText = 'position:fixed;inset:0;z-index:100003;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;';
        m.innerHTML = '<div style="background:#1a1a2e;border:2px solid rgba(240,147,43,0.5);border-radius:14px;padding:22px;width:min(420px,92vw);"><h3 style="margin:0 0 12px;color:#f0932b;text-align:center;font-size:0.95rem;">✏ 脚本改名</h3>'
            + '<input id="llRenameInput" value="' + _esc(s.name) + '" style="width:100%;padding:9px;border-radius:8px;border:1px solid rgba(240,147,43,0.3);background:#2a2a4a;color:#fff;box-sizing:border-box;font-size:0.9rem;">'
            + '<div style="display:flex;gap:10px;margin-top:16px;"><button id="llRenameOk" style="flex:1;padding:10px;border:none;border-radius:8px;background:linear-gradient(135deg,#4caf50,#2e7d32);color:#fff;cursor:pointer;font-size:0.9rem;">确认</button><button id="llRenameCancel" style="flex:1;padding:10px;border:none;border-radius:8px;background:#666;color:#fff;cursor:pointer;font-size:0.9rem;">取消</button></div></div>';
        document.body.appendChild(m);
        const inp = m.querySelector('#llRenameInput'); inp.focus(); inp.select();
        function _do() { const v = (inp.value || '').trim(); if (!v) { alert('名称不能为空'); return; } m.remove(); _upsertScript(id, { id: sid, name: v, content: s.content, url: s.url, shared: s.shared }); _llTrack('阵容图库脚本改名'); try { if (typeof showToast === 'function') showToast('已改名：' + v, 'info'); } catch (e) {} _llRefresh(id); }
        m.querySelector('#llRenameOk').addEventListener('click', _do);
        m.querySelector('#llRenameCancel').addEventListener('click', function () { m.remove(); });
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') _do(); });
    };
    // 删除 Gist（从 raw_url 解析 gist id）
    window._deleteGist = async function (url) {
        const m1 = (url || '').match(/gist(?:usercontent)?\.com\/(?:[^/]+\/)?([a-f0-9]{20,})\//);
        const gid = (m1 && m1[1]) || (url || '').match(/gists\/([a-f0-9]{20,})/);
        const id = gid && gid[1] ? gid[1] : gid;
        if (!id) throw new Error('无法从链接解析 Gist ID');
        const token = (typeof window.getGistToken === 'function') ? window.getGistToken() : '';
        if (!token) throw new Error('无 Gist Token（请在主页设置里配置）');
        const r = await fetch('https://api.github.com/gists/' + id, { method: 'DELETE', headers: { 'Authorization': 'token ' + token } });
        if (!r.ok && r.status !== 404) throw new Error('HTTP ' + r.status);
        return true;
    };
    // 存一份本机副本（云端脚本本机没有正文 → 先 fetch，否则副本是空的）
    window._llImportLocal = async function (id, sid) {
        const s = await _llFindScript(id, sid); if (!s) return;
        let content = s.content || '';
        if (!content && s.url) { try { content = await fetch(s.url).then(function (r) { return r.text(); }); } catch (e) { content = ''; } }
        _upsertScript(id, { id: _newSid(), name: s.name + '（本地副本）', content: content, url: '', shared: false });
        _llTrack('阵容图库导入脚本本地');
        try { if (typeof showToast === 'function') showToast(content ? '已存一份本机副本' : '副本为空（云端内容拉取失败）', content ? 'success' : 'warn'); } catch (e) {}
        _llRefresh(id);
    };
    // ---------- 大航海（一排一套：#N + 10卡槽 + 主副车；第二行小字波次备注） ----------
    // 🔴 2026-10-13 战车设置放进阵容库：复用主页面 openChariotPicker（含主/副车+等级+融合），
    //    点 chip 打开与主页面相同的战车设置弹窗；减伤本来就吃全局战车配置，设置后即时生效。
    function _chariotChip(side) {
        const st = (window.__tfjlChariot && window.__tfjlChariot[side]) || { main: 1, sub: 0, mainLv: 1, subLv: 1, subFusion: 0 };
        const short = (typeof window.chariotShort === 'function') ? window.chariotShort(st.main, st.sub) : '战车';
        const tip = (typeof window.chariotTip === 'function') ? window.chariotTip(side) : '点击设置战车（主/副/等级/融合）';
        return '<span onclick="window.openChariotPicker(' + (side === 'teammate' ? '\'teammate\'' : '\'my\'') + ',this)" title="' + _esc(tip) + '" style="cursor:pointer;color:#ffd700;font-size:0.66rem;padding:2px 6px;border:1px solid rgba(255,215,0,0.4);border-radius:6px;background:rgba(255,215,0,0.08);white-space:nowrap;">🚂 ' + _esc(short) + '</span>';
    }
    // 🔴 2026-10-13 每方一个减伤表套用：A/B 两组各一个；航海单组只有一个。默认我方→'我的'、队友→'队友'。
    function _drTableName(side) { return (side === 'teammate') ? '队友' : '我的'; }
    function _getDrTable(tab, lid, side) {
        const o = _load(); o[tab] = o[tab] || {}; o[tab][lid] = o[tab][lid] || {}; const L = o[tab][lid];
        L.drTable = L.drTable || {};
        const k = _onKey(side);
        if (!L.drTable[k]) L.drTable[k] = _drTableName(side);
        return L.drTable[k];
    }
    window._llSetDrTable = function (tab, lid, side, name) {
        try {
            const o = _load(); o[tab] = o[tab] || {}; o[tab][lid] = o[tab][lid] || {}; const L = o[tab][lid];
            L.drTable = L.drTable || {}; L.drTable[_onKey(side)] = name; _save(o);
        } catch (e) {}
        _renderList();
    };
    function _drTableSel(tab, lid, side) {
        const cur = _getDrTable(tab, lid, side);
        const order = (window.drTableOrder && window.drTableOrder.length) ? window.drTableOrder : ['我的', '队友'];
        const opts = order.map(function (n) { return '<option value="' + _esc(n) + '"' + (n === cur ? ' selected' : '') + '>' + _esc(n) + '</option>'; }).join('');
        return '<select onchange="_llSetDrTable(\'' + tab + '\',\'' + lid + '\',\'' + side + '\',this.value)" title="该方套用的减伤表" style="padding:2px 4px;border-radius:6px;border:1px solid rgba(255,215,0,0.35);background:#2a2a4a;color:#ffd700;font-size:0.66rem;max-width:120px;">' + opts + '</select>';
    }
    function _sailCard(s) {
        const L = _slot('sailing', s.id);
        const _fav = __llSailFavs().indexOf(s.id) >= 0;
        const _td = __llSailToday(), _isToday = !!(_td && _td.date === __llTodayStr() && _td.lid === s.id);
        let h = '<div class="ll-card" data-todaylid="' + _esc(s.id) + '" style="border:1px solid ' + (_isToday ? 'rgba(124,252,155,.75)' : 'rgba(255,255,255,0.12)') + ';border-radius:10px;padding:6px 9px;margin-bottom:10px;background:' + (_isToday ? 'rgba(124,252,155,.08)' : 'rgba(0,0,0,0.22)') + ';">';
        // 组头：#N + 收藏/今日 + 主车 + 副车 + 减伤（小字，在卡组上方）
        h += '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:4px;">';
        h += '<b style="color:#4ecdc4;font-size:0.85rem;">#' + s.n + '</b>';
        h += '<button onclick="_llSailFavToggle(\'' + s.id + '\')" title="收藏/取消收藏这套阵容（仅存本机）" style="padding:1px 4px;border:none;background:transparent;cursor:pointer;font-size:.8rem;line-height:1;">' + (_fav ? '⭐' : '☆') + '</button>';
        h += '<button onclick="_llSailSetToday(\'' + s.id + '\')" title="标记为今日全服统一阵容，下次打开自动置顶（仅存本机）" style="padding:1px 5px;border-radius:5px;border:1px solid ' + (_isToday ? 'rgba(124,252,155,.6)' : 'rgba(255,255,255,.2)') + ';background:' + (_isToday ? 'rgba(124,252,155,.16)' : 'transparent') + ';color:' + (_isToday ? '#7cfc9b' : 'rgba(255,255,255,.5)') + ';cursor:pointer;font-size:.64rem;white-space:nowrap;">' + (_isToday ? '📅今日' : '📅') + '</button>';
        h += _chariotChip('my');
        h += '<span style="color:rgba(255,255,255,0.5);font-size:0.62rem;margin-left:2px;">减伤表</span>' + _drTableSel('sailing', s.id, 'my');
        h += '<span class="ll-drsum" data-tab="sailing" data-lid="' + _esc(s.id) + '" data-side="my" data-table="' + _getDrTable('sailing', s.id, 'my') + '" data-heroes="' + _esc(JSON.stringify(s.heroes)) + '" title="减伤明细" style="color:#ff8a80;font-size:0.66rem;font-weight:700;cursor:help;">🛡️…</span>';
        // 🔴 2026-12-29 大航海套用生成脚本引擎（默认点绿点上卡，脚本只存本机）
        h += '<button onclick="_llGenScript(\'sailing\',\'' + s.id + '\',\'my\')" title="用本套已点绿点选中的卡生成脚本，可保存到本机" style="margin-left:auto;padding:3px 9px;border-radius:6px;border:1px solid #4ecdc4;background:rgba(78,205,196,0.18);color:#4ecdc4;cursor:pointer;font-size:0.72rem;font-weight:700;white-space:nowrap;">📜生成脚本</button>';
        h += '<span data-sailsaved="' + _esc(s.id) + '" style="display:' + (__llSailGetSaved(s.id) ? 'inline' : 'none') + ';color:#7cfc9b;font-size:.66rem;" title="本机已保存此套脚本">💾</span>';
        h += '</div>';
        // 卡组（5×2）+ 右侧波次备注列（🔴 2026-09-22 用户要求：备注放卡组右边，正好填补空白）
        h += '<div style="display:flex;align-items:flex-start;gap:10px;">';
        h += '<div style="display:grid;grid-template-columns:repeat(5,72px);gap:6px;">';
        const _sailOn = _getOn('sailing', s.id, 'my', s.heroes);
        // 🔴 2026-12-29 修复：idx 必须是全局下标 0..9（不能用 i%5，否则下排复用上排绿点、点下排误改上排）
        s.heroes.forEach(function (n, i) { h += _slotHtml(i < 5 ? 'u' : 'd', i, n, 'sailing', s.id, 72, 'my', _sailOn); });
        h += '</div>';
        h += '<div style="flex:1;min-width:150px;display:flex;flex-direction:column;gap:3px;padding-top:2px;">';
        [['n219', '219波'], ['n229', '229波'], ['n230', '230波'], ['other', '其他']].forEach(function (p2) {
            const val = (L.notes && L.notes[p2[0]]) || '';
            h += '<div style="display:flex;align-items:center;gap:4px;">';
            h += '<span style="color:#f0932b;font-size:0.66rem;font-weight:700;flex:0 0 auto;">' + p2[1] + '</span>';
            h += '<input value="' + _esc(val) + '" data-notelid="' + _esc(s.id) + '" data-notekey="' + p2[0] + '" placeholder="上什么卡…" style="flex:1;min-width:0;padding:2px 5px;border-radius:5px;border:1px solid rgba(240,147,43,0.3);background:rgba(0,0,0,0.3);color:rgba(255,255,255,0.85);font-size:0.68rem;">';
            h += '</div>';
        });
        // 🔴 2026-12-29 卡片直接显示上次配置脚本状态（本机缓存/存档），点此打开查看或下载
        const _sailScript = __llSailGetSaved(s.id), _sailCfg = __llSailGetSettings(s.id);
        if (_sailScript || _sailCfg) {
            const _ts = (_sailScript && _sailScript.ts) || (_sailCfg && _sailCfg.ts) || 0;
            const _tm = _ts ? new Date(_ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
            h += '<div onclick="_llGenScript(\'sailing\',\'' + s.id + '\',\'my\')" title="点此打开上次配置的脚本' + (_sailScript ? '并下载使用' : '') + '" style="cursor:pointer;padding:4px 6px;border-radius:6px;border:1px solid rgba(124,252,155,.45);background:rgba(124,252,155,.1);color:#7cfc9b;font-size:.66rem;line-height:1.4;">'
                + '📜 上次配置脚本<br><span style="color:rgba(255,255,255,.55);">' + _tm + ' · 点此' + (_sailScript ? '查看/下载' : '恢复') + '</span></div>';
        }
        h += '<button onclick="_llReset(\'sailing\',\'' + s.id + '\')" style="align-self:flex-end;padding:1px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:rgba(255,255,255,0.5);font-size:0.66rem;cursor:pointer;">↺ 重置</button>';
        h += '</div>';
        h += '</div>';
        h += '</div>';   // 🔴 收卡片本体（v6 误删导致所有卡嵌进第一张 → 网格只剩 1 个子项 → 两列失效）
        return h;
    }
    // ---------- 活动阵容卡片（左 A/B 卡组 右战车） ----------
    function _actCard(a) {
        let h = '<div class="ll-card" style="border:1px solid rgba(255,215,0,0.2);border-radius:10px;padding:6px 9px;margin-bottom:10px;background:rgba(0,0,0,0.22);">';
        h += '<div style="display:flex;align-items:flex-start;gap:14px;">';
        // 🔴 2026-09-24 用户反馈：A/B 两组间距太小不好区分 → 两组间距 10→14px，并给每组加淡色描边+底色（A 青 / B 橙）
        // 🔴 2026-09-23 用户要求：删掉左侧「第N天 + ↺重置」竖列，两者都塞进第一行（A 组组头行）
        //    行内顺序：第N天 → A组 → 主车 → 副车 → 🛡️减伤 → ↺重置（重置放在减伤后面）
        //    竖列腾出的宽度留给战车下拉，车名能多显示几个字
        // A/B 两组并排：组头（A/B + 主车 + 副车 + 减伤）在上，5×2 网格在下
        ['A', 'B'].forEach(function (ab) {
            const st = (ab === 'A') ? { side: 'my' } : { side: 'teammate' };
            // 🔴 2026-09-24 A 组淡青框 / B 组淡橙框：两块一眼分得开（颜色与「A组/B组」文字色一致）
            h += '<div style="border-radius:9px;padding:4px 7px 7px;background:' + (ab === 'A' ? 'rgba(78,205,196,0.07)' : 'rgba(240,147,43,0.07)') + ';border:1px solid ' + (ab === 'A' ? 'rgba(78,205,196,0.32)' : 'rgba(240,147,43,0.32)') + ';">';
            h += '<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:4px;">';
            if (ab === 'A') h += '<b style="color:#ffd700;font-size:0.8rem;margin-right:2px;white-space:nowrap;">第' + a.day + '天</b>';
            h += '<span style="font-weight:800;color:' + (ab === 'A' ? '#4ecdc4' : '#f0932b') + ';font-size:0.76rem;">' + ab + '组</span>';
            h += _chariotChip(st.side);
            h += '<span style="color:rgba(255,255,255,0.45);font-size:0.62rem;margin-left:2px;">减伤表</span>' + _drTableSel('activity', 'd' + a.day, st.side);
            h += '<span class="ll-drsum" data-tab="activity" data-lid="d' + a.day + '" data-side="' + st.side + '" data-table="' + _getDrTable('activity', 'd' + a.day, st.side) + '" data-heroes="' + _esc(JSON.stringify(a[ab] || [])) + '" title="减伤明细" style="color:#ff8a80;font-size:0.64rem;font-weight:700;cursor:help;">🛡️…</span>';
            h += '<button onclick="_llGenScript(\'activity\',\'d' + a.day + '\',\'' + st.side + '\')" title="用本组已上阵（绿点）的卡一键生成脚本" style="padding:3px 9px;border-radius:6px;border:1px solid #7cfc9b;background:rgba(124,252,155,0.18);color:#7cfc9b;cursor:pointer;font-size:0.72rem;font-weight:700;white-space:nowrap;">📜生成脚本</button>';
            if (ab === 'A') h += '<button onclick="_llReset(\'activity\',\'d' + a.day + '\')" title="重置该天个人设置（英雄/融合/皮肤/脚本）" style="padding:2px 6px;border-radius:6px;border:1px solid rgba(255,107,107,0.45);background:rgba(255,107,107,0.14);color:#ff6b6b;cursor:pointer;font-size:0.62rem;font-weight:700;white-space:nowrap;">↺ 重置</button>';
            h += '</div>';
            h += '<div style="display:grid;grid-template-columns:repeat(5,94px);gap:6px;">';
            const _actOn = _getOn('activity', 'd' + a.day, st.side, (a[ab] || []));
            (a[ab] || []).forEach(function (n, i) { h += _slotHtml(ab.toLowerCase(), i, n, 'activity', 'd' + a.day, 94, st.side, _actOn); });
            h += '</div></div>';
        });
        h += '</div></div>';
        return h;
    }

    /* ===== 精选阵容：管理员从本机项目 / projects 勾选添加，按 category 分区展示（复用活动阵容渲染） ===== */
let _adminVerified=false, _adminLastTok='', _featItems=[], _featData=null, _featCollapsed={}, _featCats=[], _featLocal=null;
    function _isAdmin(){ return _adminVerified; }
    async function _ensureAdmin(){
        const tok=_llTok();
        if(tok===_adminLastTok) return _adminVerified;
        _adminLastTok=tok; _adminVerified=false;
        if(!tok) return false;
        try{
            const r=await fetch('https://api.github.com/user',{headers:{'Accept':'application/vnd.github.v3+json','Authorization':'token '+tok}});
            if(r.ok){ const u=await r.json(); if(u.login==='gyq-svip') _adminVerified=true; }
        }catch(e){}
        if(_adminVerified){ _renderHead(); if(state.tab==='featured') _renderList(); }
        return _adminVerified;
    }
    async function _featuredGistId(){
        try{
            const cfg = (typeof window.getRoomIndexConfig === 'function') ? (await window.getRoomIndexConfig()) : null;
            const gid = (cfg && cfg.featuredLineupsGistId) || '';
            if (gid) return gid;
        }catch(e){}
        return _LL_IDX_GIST;
    }
    async function _featuredLoad(){ const gid=await _featuredGistId(); const tok=_llTok(); const tries=tok?[tok,'']:['']; for(let k=0;k<tries.length;k++){ const t=tries[k]; try{ const r=await fetch('https://api.github.com/gists/'+gid,{headers:t?{'Accept':'application/vnd.github.v3+json','Authorization':'token '+t}:{'Accept':'application/vnd.github.v3+json'}}); if(!r.ok) continue; const d=await r.json(); const f=d.files && d.files['featured_lineups.json']; if(!f) return {items:[]}; let txt=f.content; if(f.truncated) txt=await fetch(f.raw_url).then(x=>x.text()); try{ const j=JSON.parse(txt); return (j && Array.isArray(j.items))?j:{items:[]}; }catch(e){ return {items:[]}; } }catch(e){} } return {items:[]}; }
    // 🔴 2026-11-24 体积治理（二次收紧）：精选只保留「阵容本身」，按字段名白名单过滤。
    //    背景：旧版 _stripHeavyObj 只把超长字符串置 null，字段还在、且对已存数据无效；
    //         线上「南门公主」一条 referenceImages 就 1.35MB，把 gist 撑到 1.5MB > GitHub API 1MB 上限 →
    //         内容被截断、APP（Dart）读不到 → 精选为空。
    //    现在改为白名单：只留英雄/上阵/等级/皮肤/融合/魔化/战车 + 元信息；
    //         参考图(referenceImages)、记事本(notepad*)、脚本文本(txtFiles)、卡组备注(deckInfo) 一律不上传。
    //    减伤表是全局数据按英雄名现算、脚本在独立 gist，均不依赖这些字段，删了不影响功能。
    const _FEAT_DATA_KEEP = ['name','category','timestamp','myHandCards','teammateHandCards',
        'myPlacedCards','teammatePlacedCards','cardLevels','cardSkins','fusionSkins','cardMoHua',
        'myChariot','teammateChariot'];
    function _liteFeaturedItem(it) {
        const out = { id: it.id, name: it.name, category: it.category };
        if (it.file) out.file = it.file;
        const d = it.data || {};
        const nd = {};
        _FEAT_DATA_KEEP.forEach(function (k) { if (d[k] !== undefined) nd[k] = d[k]; });
        out.data = nd;
        return out;
    }
    async function _featuredSave(items){ if(!await _ensureAdmin()) return false; const tok=_llTok(); if(!tok) return false; try{
        const maxItems = 20;
        if (items.length > maxItems) { items = items.slice(items.length - maxItems); if(typeof showToast==='function') showToast('精选阵容超过 ' + maxItems + ' 条，已自动保留最新的','warn'); }
        const _liteItems = items.map(function (it) { return _liteFeaturedItem(it); });
        const content = JSON.stringify({ items: _liteItems });
        const body = JSON.stringify({ files: { 'featured_lineups.json': { content: content } } });
        if (body.length > 950000) { if(typeof showToast==='function') showToast('精选数据仍过大（' + Math.round(body.length / 1024) + 'KB），已拒绝保存','error'); return false; }
        const r=await fetch('https://api.github.com/gists/'+await _featuredGistId(),{method:'PATCH',headers:{'Accept':'application/vnd.github.v3+json','Content-Type':'application/json','Authorization':'token '+tok},body:body}); return r.ok; }catch(e){ return false; } }
    function _normPj(pj){ return (pj && pj.project) ? pj.project : (pj || {}); }
    function _featSlug(item){ return 'feat_' + String(item.id || item.name || 'x').replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g,'_'); }
    function _featuredSync(item,pj){ const slug=_featSlug(item); const o=_load(); ['A','B'].forEach(function(ab){ const id=slug+'_'+ab; o['featured']=o['featured']||{}; o['featured'][id]=o['featured'][id]||{}; const slot=o['featured'][id]; const prefix=(ab==='A')?'my_':'teammate_'; const cards=(ab==='A'?pj.myHandCards:pj.teammateHandCards)||[]; const rawSkins=pj.cardSkins||{}; if(!slot.skin || !Object.keys(slot.skin).length){ slot.skin=slot.skin||{}; cards.forEach(function(c){ if(!c||c.id==null) return; const sv=rawSkins[prefix+c.id]; if(c.name&&sv!=null) slot.skin[c.name]=sv; }); } if(!slot.fus || !Object.keys(slot.fus).length){ slot.fus=slot.fus||{}; cards.forEach(function(c){ const nm=(c&&c.name)||''; if(!nm) return; const parts=(window.getFusionParts?window.getFusionParts(nm):null); if(parts&&parts.length>=2) slot.fus[nm]=nm; }); } const ch=(ab==='A'?pj.myChariot:pj.teammateChariot); if(!slot.cart && ch && ch.main) slot.cart=String(ch.main); if(!slot.cart2 && ch && ch.sub) slot.cart2=String(ch.sub); }); const fs=pj.fusionSkins||{}; window.fusionSkins=window.fusionSkins||{}; Object.keys(fs).forEach(function(h){ if(fs[h]!==undefined) window.fusionSkins[h]=fs[h]; }); _save(o); }
    function _featuredCard(item,pj,idx,src){ const slug=_featSlug(item); const title=item.name || pj.name || '未命名'; const aH=(pj.myHandCards||[]).map(function(c){return c.name||c;}); const bH=(pj.teammateHandCards||[]).map(function(c){return c.name||c;}); let h='<div class="ll-card" style="border:1px solid rgba(255,215,0,0.2);border-radius:10px;padding:6px 9px;margin-bottom:10px;background:rgba(0,0,0,0.22);">'; h+='<div style="display:flex;align-items:flex-start;gap:14px;">'; ['A','B'].forEach(function(ab){ const id=slug+'_'+ab; const st=(ab==='A')?{side:'my'}:{side:'teammate'}; h+='<div style="border-radius:9px;padding:4px 7px 7px;background:'+(ab==='A'?'rgba(78,205,196,0.07)':'rgba(240,147,43,0.07)')+';border:1px solid '+(ab==='A'?'rgba(78,205,196,0.32)':'rgba(240,147,43,0.32)')+';">'; h+='<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-bottom:4px;">'; if(ab==='A') h+='<b style="color:#ffd700;font-size:0.82rem;margin-right:4px;white-space:nowrap;">'+_esc(title)+'</b>'; h+='<span style="font-weight:800;color:'+(ab==='A'?'#4ecdc4':'#f0932b')+';font-size:0.76rem;">'+ab+'组</span>'; h+=_chariotChip(st.side); h+='<span style="color:rgba(255,255,255,0.45);font-size:0.62rem;margin-left:2px;">减伤表</span>'+_drTableSel('featured',id,st.side); h+='<span class="ll-drsum" data-tab="featured" data-lid="'+id+'" data-side="'+st.side+'" data-table="'+_getDrTable('featured',id,st.side)+'" data-heroes="'+_esc(JSON.stringify(ab==='A'?aH:bH))+'" title="减伤明细" style="color:#ff8a80;font-size:0.64rem;font-weight:700;cursor:help;">减伤</span>'; if(ab==='A'){ h+='<button onclick="_llReset(&quot;featured&quot;,&quot;'+slug+'_A&quot;)" title="重置该阵容个人设置" style="padding:2px 6px;border-radius:6px;border:1px solid rgba(255,107,107,0.45);background:rgba(255,107,107,0.14);color:#ff6b6b;cursor:pointer;font-size:0.62rem;font-weight:700;white-space:nowrap;">重置</button>'; if(src==='local'){ h+='<button onclick="_featuredRemove('+idx+',\'local\')" title="删除该本地阵容（仅本机移除）" style="padding:2px 6px;border-radius:6px;border:1px solid rgba(255,107,107,0.45);background:rgba(255,107,107,0.14);color:#ff6b6b;cursor:pointer;font-size:0.62rem;font-weight:700;white-space:nowrap;">删除(本机)</button>'; } else if(_isAdmin()){ h+='<button onclick="_featuredRemove('+idx+',\'pub\')" title="删除该精选阵容（所有人都会看不到）" style="padding:2px 6px;border-radius:6px;border:1px solid rgba(255,107,107,0.45);background:rgba(255,107,107,0.14);color:#ff6b6b;cursor:pointer;font-size:0.62rem;font-weight:700;white-space:nowrap;">删除</button>'; } } h+='</div>'; h+='<div style="display:grid;grid-template-columns:repeat(5,94px);gap:6px;">'; const featList=(ab==='A'?aH:bH); const featOn=_getOn('featured',id,st.side,featList); featList.forEach(function(n,i){ h+=_slotHtml(ab.toLowerCase(),i,n,'featured',id,94,st.side,featOn); }); h+='</div></div>'; }); const sc=_dayScripts(slug); h+='<div style="align-self:flex-start;display:flex;flex-direction:column;gap:5px;min-width:108px;">'; h+='<button id="llScriptBtn-'+slug+'" onclick="_llScriptDlg(&quot;'+slug+'&quot;)" title="管理该阵容脚本" style="padding:5px 10px;border-radius:7px;border:1px solid rgba(240,147,43,0.45);background:rgba(240,147,43,0.12);color:#f0932b;font-size:0.74rem;font-weight:700;cursor:pointer;text-align:left;">阵容脚本（'+sc.length+'）</button>'; h+='<div id="llScripts-'+slug+'">'+(typeof _scriptsHtml==='function'?_scriptsHtml(sc,slug):'')+'</div>'; h+='</div>'; h+='</div></div>'; return h; }
    function _featHash(s){ let h=5381; for(let i=0;i<s.length;i++){ h=((h<<5)+h+s.charCodeAt(i))>>>0; } return h.toString(36); }
    function _featCacheKey(){ return 'tfjl_feat_cache_v1'; }
    function _idbOpen(){ return new Promise(function(res,rej){ try{ const r=indexedDB.open('tfjl_feat',1); r.onupgradeneeded=function(){ const db=r.result; if(!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); }; r.onsuccess=function(){ res(r.result); }; r.onerror=function(){ rej(r.error); }; }catch(e){ rej(e); } }); }
    async function _idbGet(k){ try{ const db=await _idbOpen(); return await new Promise(function(res){ const tx=db.transaction('kv','readonly'); const rq=tx.objectStore('kv').get(k); rq.onsuccess=function(){ res(rq.result); }; rq.onerror=function(){ res(null); }; }); }catch(e){ return null; } }
    async function _idbSet(k,v){ try{ const db=await _idbOpen(); return await new Promise(function(res){ const tx=db.transaction('kv','readwrite'); tx.objectStore('kv').put(v,k); tx.oncomplete=function(){ res(true); }; tx.onerror=function(){ res(false); }; }); }catch(e){ return false; } }
    async function _featLocalLoad(){ const v=await _idbGet('local'); return (v&&Array.isArray(v.items))?v:null; }
    async function _featLocalSave(items){ await _idbSet('local',{ts:Date.now(),items:items}); }
    async function _featResolve(items){
        items.forEach(function(it,i){ if(!it.id) it.id=_featSlug({name:(it.name||'x')+'_'+i}); });
        const projs=await Promise.all(items.map(async function(it,i){
            let pj=null; try{ if(it.data) pj=_normPj(it.data); else if(it.file){ const pr=await fetch('projects/'+it.file); if(pr.ok) pj=_normPj(await pr.json()); } }catch(e){}
            return {item:it,pj:pj,idx:i};
        }));
        projs.forEach(function(o){ try{ if(o.pj) _featuredSync(o.item,o.pj); }catch(e){} });
        return projs;
    }
    function _featApplyPub(items,projs){ _featData={items:items,projs:projs}; _featCacheHash=_featHash(JSON.stringify(items)); }
    async function _featuredLoadRaw(){
        try{ const gid=await _featuredGistId(); const r=await fetch('https://gist.githubusercontent.com/gyq-svip/'+gid+'/raw/featured_lineups.json',{cache:'no-store'}); if(!r.ok) return null; const txt=await r.text(); try{ const j=JSON.parse(txt); return (j&&Array.isArray(j.items))?j:{items:[]}; }catch(e){ return null; } }catch(e){ return null; }
    }
    async function _renderFeatured(force){
        const p=document.getElementById('llList'); if(!p) return;
        try{ const lc=await _featLocalLoad(); _featLocal=(lc&&lc.items&&lc.items.length)?{items:lc.items,projs:await _featResolve(lc.items)}:{items:[],projs:[]}; }catch(e){ _featLocal={items:[],projs:[]}; }
        const cache=await _idbGet('pub');
        if(!force && cache && cache.items && cache.items.length){
            _featApplyPub(cache.items, cache.projs);
        } else {
            p.innerHTML='<div style="color:rgba(255,255,255,0.5);padding:16px;">加载精选阵容中</div>';
            await _ensureAdmin();
            let list={items:[]}; try{ list=await _featuredLoad()||{items:[]}; }catch(e){}
            const items=list.items||[]; const projs=await _featResolve(items);
            _featApplyPub(items, projs);
            await _idbSet('pub',{hash:_featCacheHash,items:items,projs:projs});
        }
        // 🔴 2026-12-04 用户在 await 期间可能已经切到「活动/大航海」，此时不能再往 #llList 写精选内容
        //    （这是「活动 TAB 看到精选卡组」的另一条路径：精选异步加载完成后无条件覆盖列表）
        if(state.tab!=='featured') return;
        _renderFeaturedBody(p);
        if(!_adminVerified){ await _ensureAdmin(); if(state.tab==='featured') _renderFeaturedBody(p); }
        _featStartHeartbeat();
    }
    let _featHbTimer=null, _featCacheHash='';
    function _featHbIntervalMs(){
        // 与诊断心跳一致：基础间隔 + 抖动均来自「索引配置」(heartbeatMin / heartbeatJitterMin)，管理员可在功能开关面板实时调；默认 15±5 分钟
        let baseMin=15, jitterMin=5;
        try{ const d=_llCloudCache && _llCloudCache.data; if(d){ if(d.heartbeatMin){ const v=parseFloat(d.heartbeatMin); if(v>0) baseMin=v; } if(d.heartbeatJitterMin!=null){ const v=parseFloat(d.heartbeatJitterMin); if(v>=0) jitterMin=v; } } }catch(e){}
        return baseMin*60000 + Math.random()*jitterMin*60000;
    }
    function _featStartHeartbeat(){
        const _restart=function(){ if(_featHbTimer) clearInterval(_featHbTimer); _featHbTimer=setInterval(async function(){ try{ if(document.hidden || state.tab!=='featured') return; const list=await _featuredLoadRaw(); if(!list||!Array.isArray(list.items)) return; const h=_featHash(JSON.stringify(list.items)); if(h===_featCacheHash) return; const projs=await _featResolve(list.items); _featApplyPub(list.items, projs); await _idbSet('pub',{hash:h,items:list.items,projs:projs}); if(state.tab!=='featured') return; _renderFeaturedBody(document.getElementById('llList')); }catch(e){} }, _featHbIntervalMs()); };
        _restart();
        // 索引配置可能随后到位 / 被管理员调频：拿到后按最新间隔重启，使远程调频对精选检测也立即生效
        _llIdxLoad().then(function(){ try{ _restart(); }catch(e){} }).catch(function(){});
    }
    function _renderFeaturedBody(p){
        if(!p) return;
        const pubItems=(_featData&&_featData.items)||[]; const pubProjs=(_featData&&_featData.projs)||[];
        const locItems=(_featLocal&&_featLocal.items)||[]; const locProjs=(_featLocal&&_featLocal.projs)||[];
        let h='';
        if(locItems.length){
            h+='<div style="margin:10px 0 4px;color:#f0932b;font-weight:800;font-size:0.92rem;">我的本地阵容（仅本机显示）</div>';
            const _badLocalCard=function(li){ return '<div style="border:1px solid rgba(255,107,107,0.4);border-radius:10px;padding:8px;margin-bottom:10px;background:rgba(255,107,107,0.1);color:#ff6b6b;font-size:0.78rem;">该本地阵容数据异常。<button onclick="_featuredRemove('+li+',\'local\')" style="margin-left:8px;padding:2px 8px;border-radius:6px;border:1px solid rgba(255,107,107,0.5);background:rgba(255,107,107,0.15);color:#ff6b6b;cursor:pointer;">删除</button></div>'; };
            locProjs.forEach(function(o,li){ if(!o.pj){ h+=_badLocalCard(li); return; } try{ h+=_featuredCard(o.item,o.pj,li,'local'); }catch(e){ h+=_badLocalCard(li); } });
        }
        if(pubItems.length){
            const groups={}; pubProjs.forEach(function(o){ const cat=o.item.category || (o.pj&&o.pj.category) || '其他'; (groups[cat]=groups[cat]||[]).push(o); });
            // 🔴 2026-09-30 分类排序：固定「隐藏」第一（默认折叠）、「深海」第二（默认展开），其余保持数据原顺序
            const _catFirst=['隐藏','深海'];
            _featCats=Object.keys(groups);
            _featCats.sort(function(a,b){
                const ia=_catFirst.indexOf(a), ib=_catFirst.indexOf(b);
                if(ia>=0 && ib>=0) return ia-ib;
                if(ia>=0) return -1;
                if(ib>=0) return 1;
                return 0;
            });
            const _badCard=function(idx){ return '<div style="border:1px solid rgba(255,107,107,0.4);border-radius:10px;padding:8px;margin-bottom:10px;background:rgba(255,107,107,0.1);color:#ff6b6b;font-size:0.78rem;">该精选数据异常，无法渲染。<button onclick="_featuredRemove('+idx+',\'pub\')" style="margin-left:8px;padding:2px 8px;border-radius:6px;border:1px solid rgba(255,107,107,0.5);background:rgba(255,107,107,0.15);color:#ff6b6b;cursor:pointer;">删除</button></div>'; };
            _featCats.forEach(function(cat,ci){
                if(_featCollapsed[cat]===undefined) _featCollapsed[cat]=(cat!=='深海');
                const collapsed=_featCollapsed[cat];
                const cid=cat.replace(/[^A-Za-z0-9_\u4e00-\u9fa5]/g,'_');
                h+='<div style="margin:10px 0 4px;">';
                h+='<div onclick="_featToggleCat('+ci+')" style="cursor:pointer;display:flex;align-items:center;gap:6px;color:#4ecdc4;font-weight:800;font-size:0.92rem;user-select:none;"><span style="display:inline-block;transform:rotate('+(collapsed?-90:0)+'deg);transition:transform .15s;">\u25be</span><span>'+_esc(cat)+'</span><span style="color:rgba(255,255,255,0.4);font-size:0.7rem;font-weight:400;">('+groups[cat].length+')</span></div>';
                h+='<div id="featCat-'+cid+'" style="'+(collapsed?'display:none;':'')+'">';
                groups[cat].forEach(function(o){ if(!o.pj){ if(_isAdmin()) h+=_badCard(o.idx); return; } try{ h+=_featuredCard(o.item,o.pj,o.idx,'pub'); }catch(e){ if(_isAdmin()) h+=_badCard(o.idx); } });
                h+='</div></div>';
            });
        }
        if(!h){ p.innerHTML='<div style="color:rgba(255,255,255,0.4);padding:20px;text-align:center;">还没有阵容。'+(_isAdmin()?'点上方「添加精选」贡献，或「添加本地阵容」展示自己的。':'点上方「添加本地阵容」展示自己的阵容。')+'</div>'; return; }
        p.innerHTML=h; _applySlots(p); _refreshDrSums(p);
    }
    window._featToggleCat=function(ci){ const cat=_featCats[ci]; if(!cat) return; if(_featCollapsed[cat]===undefined) _featCollapsed[cat]=(cat!=='深海'); _featCollapsed[cat]=!_featCollapsed[cat]; _renderFeaturedBody(document.getElementById('llList')); };
    window._featuredAddDlg = async function(){
        const old=document.getElementById('featAddDlg'); if(old) old.remove();
        if(!await _ensureAdmin()){ try{ if(typeof showToast==='function') showToast('仅管理员可添加精选阵容','error'); }catch(e){} return; }
        let web=[]; try{ const r=await fetch('projects/index.json'); if(r.ok){ const j=await r.json(); if(Array.isArray(j)) web=j.map(function(x){return {source:'web',file:x.file,name:x.name||x.file,category:x.category||'其他'};}); } }catch(e){}
        let local=[]; try{ if(typeof window.__tfjlLoadProjectList==='function'){ const arr=await window.__tfjlLoadProjectList(); if(Array.isArray(arr)) local=arr.map(function(x){return {source:'local',proj:x,name:x.name||'未命名',category:x.category||'其他'};}); } }catch(e){}
        const cur=await _featuredLoad(); const curSet={}; (cur.items||[]).forEach(function(x){ curSet[x.name]=1; if(x.file) curSet[x.file]=1; });
        const opts=[];
        local.forEach(function(x){ if(!curSet[x.name]){ opts.push(x); curSet[x.name]=1; } });
        web.forEach(function(x){ if(!curSet[x.file]){ opts.push(x); curSet[x.file]=1; } });
        const cats={}; opts.forEach(function(x){ const c=x.category||'其他'; (cats[c]=cats[c]||[]).push(x); });
        let body=''; Object.keys(cats).forEach(function(c){ body+='<div style="color:#4ecdc4;font-weight:700;margin:6px 0 2px;">'+_esc(c)+'</div>'; cats[c].forEach(function(x){ body+='<label style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:0.82rem;color:rgba(255,255,255,0.85);cursor:pointer;"><input type="checkbox" data-source="'+_esc(x.source)+'" data-name="'+_esc(x.name)+'" data-category="'+_esc(x.category||'其他')+'" '+(x.file?'data-file="'+_esc(x.file)+'" ':'')+'style="accent-color:#9c27b0;cursor:pointer;"><span style="flex:1;">'+_esc(x.name)+'</span><span style="color:rgba(255,255,255,0.4);font-size:0.65rem;">'+_esc(x.source==='local'?'本机':'线上')+'</span></label>'; }); });
        if(!body) body='<div style="color:rgba(255,255,255,0.4);padding:10px;text-align:center;">没有可添加的项目</div>';
        const m=document.createElement('div'); m.id='featAddDlg'; m.style.cssText='position:fixed;inset:0;z-index:100004;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;';
        const box=document.createElement('div'); box.style.cssText='width:min(460px,92vw);max-height:86vh;overflow:auto;background:linear-gradient(160deg,#141a33,#0d1b2a);border:1px solid rgba(156,39,176,0.5);border-radius:12px;padding:14px;';
        box.innerHTML='<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;"><b style="color:#ce93d8;font-size:0.95rem;">添加精选阵容</b><span style="flex:1;"></span><button id="featAddClose" style="background:transparent;border:none;color:#fff;font-size:1.2rem;cursor:pointer;">x</button></div><div style="color:rgba(255,255,255,0.5);font-size:0.7rem;margin-bottom:8px;">勾选要展示的项目（支持本机项目 + projects 目录，按 category 分区显示，添加后全员可见）</div>'+body+'<div style="display:flex;gap:8px;margin-top:12px;"><button id="featAddSave" style="flex:1;padding:9px;border:none;border-radius:8px;background:linear-gradient(135deg,#9c27b0,#7b1fa2);color:#fff;cursor:pointer;font-size:0.85rem;font-weight:700;">保存</button><button id="featAddCancel" style="padding:9px 14px;border:none;border-radius:8px;background:#666;color:#fff;cursor:pointer;font-size:0.85rem;">取消</button></div>';
        m.appendChild(box); document.body.appendChild(m);
        m.querySelector('#featAddClose').addEventListener('click',function(){m.remove();});
        m.querySelector('#featAddCancel').addEventListener('click',function(){m.remove();});
        m.addEventListener('click',function(e){ if(e.target===m) m.remove(); });
        m.querySelector('#featAddSave').addEventListener('click',async function(){
            const checked=Array.from(box.querySelectorAll('input[data-source]')).filter(function(c){return c.checked;});
            const items=(cur.items||[]).slice();
            const seen={}; items.forEach(function(x){ if(x.name) seen[x.name]=1; if(x.file) seen[x.file]=1; });
            for(let i=0;i<checked.length;i++){
                const c=checked[i]; const source=c.getAttribute('data-source'); const name=c.getAttribute('data-name'); const category=c.getAttribute('data-category')||'其他';
                let data=null;
                try{
                    if(source==='local'){
                        const x=local.find(function(z){return z.name===name;});
                        if(x && x.proj) data=JSON.parse(JSON.stringify(x.proj));
                    }else{
                        const file=c.getAttribute('data-file');
                        if(file){ const r=await fetch('projects/'+file); if(r.ok) data=_normPj(await r.json()); }
                    }
                }catch(e){}
                if(data){ const kf=c.getAttribute('data-file'); if(!seen[name] && (!kf || !seen[kf])){ if(name) seen[name]=1; if(kf) seen[kf]=1; items.push({id:_featSlug({name:name+'_'+i}),name:name,category:category,data:data}); } }
            }
            const ok=await _featuredSave(items);
            if(ok){ try{ if(typeof showToast==='function') showToast('已保存精选阵容（全员可见）','success'); }catch(e){} m.remove(); try{ await _idbSet('pub',{items:[],projs:[]}); }catch(e){} _featData=null; _llTab('featured'); }
            else { try{ if(typeof showToast==='function') showToast('保存失败：需配置管理员 Gist Token','error'); }catch(e){} }
        });
    };
    window._featLocalAddDlg = async function(){
        const old=document.getElementById('featLocalAddDlg'); if(old) old.remove();
        let local=[]; try{ if(typeof window.__tfjlLoadProjectList==='function'){ const arr=await window.__tfjlLoadProjectList(); if(Array.isArray(arr)) local=arr.map(function(x){return {source:'local',proj:x,name:x.name||'未命名',category:x.category||'其他'};}); } }catch(e){}
        const loc=await _featLocalLoad(); const locSet={}; (loc&&loc.items||[]).forEach(function(x){ locSet[x.name]=1; });
        const opts=local.filter(function(x){ return !locSet[x.name]; });
        const cats={}; opts.forEach(function(x){ const c=x.category||'其他'; (cats[c]=cats[c]||[]).push(x); });
        let body=''; Object.keys(cats).forEach(function(c){ body+='<div style="color:#4ecdc4;font-weight:700;margin:6px 0 2px;">'+_esc(c)+'</div>'; cats[c].forEach(function(x){ body+='<label style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:0.82rem;color:rgba(255,255,255,0.85);cursor:pointer;"><input type="checkbox" data-name="'+_esc(x.name)+'" data-category="'+_esc(x.category||'其他')+'" style="accent-color:#4ecdc4;cursor:pointer;"><span style="flex:1;">'+_esc(x.name)+'</span><span style="color:rgba(255,255,255,0.4);font-size:0.65rem;">本机</span></label>'; }); });
        if(!body) body='<div style="color:rgba(255,255,255,0.4);padding:10px;text-align:center;">没有可添加的本机项目</div>';
        const m=document.createElement('div'); m.id='featLocalAddDlg'; m.style.cssText='position:fixed;inset:0;z-index:100004;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;';
        const box=document.createElement('div'); box.style.cssText='width:min(460px,92vw);max-height:86vh;overflow:auto;background:linear-gradient(160deg,#141a33,#0d1b2a);border:1px solid rgba(78,205,196,0.5);border-radius:12px;padding:14px;';
        box.innerHTML='<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;"><b style="color:#4ecdc4;font-size:0.95rem;">添加本地阵容</b><span style="flex:1;"></span><button id="featLocalClose" style="background:transparent;border:none;color:#fff;font-size:1.2rem;cursor:pointer;">x</button></div><div style="color:rgba(255,255,255,0.5);font-size:0.7rem;margin-bottom:8px;">勾选本机项目，添加到「我的本地阵容」（仅保存在你这台设备，别人看不到）</div>'+body+'<div style="display:flex;gap:8px;margin-top:12px;"><button id="featLocalSave" style="flex:1;padding:9px;border:none;border-radius:8px;background:linear-gradient(135deg,#4ecdc4,#16a085);color:#04221f;cursor:pointer;font-size:0.85rem;font-weight:700;">保存</button><button id="featLocalCancel" style="padding:9px 14px;border:none;border-radius:8px;background:#666;color:#fff;cursor:pointer;font-size:0.85rem;">取消</button></div>';
        m.appendChild(box); document.body.appendChild(m);
        m.querySelector('#featLocalClose').addEventListener('click',function(){m.remove();});
        m.querySelector('#featLocalCancel').addEventListener('click',function(){m.remove();});
        m.addEventListener('click',function(e){ if(e.target===m) m.remove(); });
        m.querySelector('#featLocalSave').addEventListener('click',async function(){
            const checked=Array.from(box.querySelectorAll('input[data-name]')).filter(function(c){return c.checked;});
            const loc0=await _featLocalLoad(); const items=((loc0&&loc0.items)||[]).slice();
            const seen={}; items.forEach(function(x){ if(x.name) seen[x.name]=1; });
            for(let i=0;i<checked.length;i++){
                const c=checked[i]; const name=c.getAttribute('data-name'); const category=c.getAttribute('data-category')||'其他';
                const x=local.find(function(z){return z.name===name;});
                if(x && x.proj && !seen[name]){ seen[name]=1; items.push({id:_featSlug({name:name+'_'+items.length}),name:name,category:category,data:JSON.parse(JSON.stringify(x.proj))}); }
            }
            await _featLocalSave(items);
            const projs=await _featResolve(items); _featLocal={items:items,projs:projs};
            _renderFeaturedBody(document.getElementById('llList'));
            try{ if(typeof showToast==='function') showToast('已添加本地阵容（仅本机）','success'); }catch(e){}
            m.remove();
        });
    };
    window._featuredRemove = async function(idx, src){
        if(src==='local'){
            if(!confirm('确定删除该本地阵容？（仅本机移除，不影响他人）')) return;
            if(!_featLocal) return;
            _featLocal.items.splice(idx,1);
            _featLocal.projs.splice(idx,1);
            await _featLocalSave(_featLocal.items);
            _renderFeaturedBody(document.getElementById('llList'));
            try{ if(typeof showToast==='function') showToast('已删除本地阵容','success'); }catch(e){}
            return;
        }
        if(!await _ensureAdmin()){ try{ if(typeof showToast==='function') showToast('仅管理员可删除','error'); }catch(e){} return; }
        if(!_featData || !_featData.items[idx]) return;
        if(!confirm('确定删除该精选阵容？（所有人都会看不到）')) return;
        const newItems=_featData.items.filter(function(x,i){ return i!==idx; });
        const ok=await _featuredSave(newItems);
        if(ok){ _featData.items=newItems; _featData.projs=_featData.projs.filter(function(o){ return o.idx!==idx; }).map(function(o,i){ o.idx=i; return o; }); const h=_featHash(JSON.stringify(newItems)); _featCacheHash=h; await _idbSet('pub',{hash:h,items:newItems,projs:_featData.projs}); _renderFeaturedBody(document.getElementById('llList')); try{ if(typeof showToast==='function') showToast('已删除精选阵容','success'); }catch(e){} }
        else { try{ if(typeof showToast==='function') showToast('删除失败','error'); }catch(e){} }
    };

    window._llSet = function (tab, id, field, sub, val) {
        const o = _load();
        o[tab] = o[tab] || {};
        o[tab][id] = o[tab][id] || {};
        const slot = o[tab][id];
        if (sub === null) { slot[field] = val; }
        else { slot[field] = slot[field] || {}; if (val) slot[field][sub] = val; else delete slot[field][sub]; }
        const dirty = Object.keys(slot).some(function (k) { const v = slot[k]; return (v && typeof v === 'object') ? Object.keys(v).length > 0 : !!v; });
        if (!dirty) delete o[tab][id];
        _save(o);
    };
    // 🔴 2026-12-01 应用到本TAB：把某英雄的皮肤写到当前 TAB 下所有阵容（我方+队友侧同名卡全部生效）
    // 返回覆盖的阵容数；skin='默认' 表示清除个人覆盖回默认
    window._llApplySkinTab = function (tab, baseName, skin) {
        const o = _load();
        const t = o[tab];
        if (!t) return 0;
        let n = 0;
        Object.keys(t).forEach(function (id) {
            const slot = t[id];
            slot.skin = slot.skin || {};
            ['my', 'teammate'].forEach(function (sd) {
                const key = baseName + '#' + sd;
                if (skin && skin !== '默认') slot.skin[key] = skin; else delete slot.skin[key];
            });
            const dirty = Object.keys(slot).some(function (k) { const v = slot[k]; return (v && typeof v === 'object') ? Object.keys(v).length > 0 : !!v; });
            if (!dirty) delete t[id]; else n++;
        });
        _save(o);
        try { _renderList(); } catch (e0) {}
        return n;
    };
    window._llReset = function (tab, id) {
        const o = _load();
        if (o[tab]) delete o[tab][id];
        _save(o);
        _renderList();
        try { if (typeof showToast === 'function') showToast('已重置该阵容的个人设置', 'info'); } catch (e) {}
    };
    // 🔴 2026-09-23 当天脚本列表 HTML（右侧常驻 + 弹窗列表共用）
    function _scriptsHtml(arr, id) {
        if (!arr.length) return '<div style="color:rgba(255,255,255,0.35);font-size:0.66rem;padding:2px 4px;">（暂无脚本，点上方「📜 阵容脚本」添加）</div>';
        return arr.map(function (s) {
            const cloud = !!s.url;
            return '<div style="display:flex;align-items:center;gap:4px;padding:4px 6px;background:rgba(0,0,0,0.25);border-radius:6px;border:1px solid ' + (cloud ? 'rgba(78,205,196,0.3)' : 'rgba(240,147,43,0.3)') + ';">'
                + '<span onclick="_llOpenScript(\'' + id + '\',\'' + s.id + '\')" style="cursor:pointer;flex:1;color:' + (cloud ? '#4ecdc4' : '#f0932b') + ';font-size:0.72rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + _esc(s.name) + (s.author ? ' · 分享者：' + _esc(s.author) : '') + '">' + _esc(s.name) + (cloud ? ' ☁' : ' 💾') + (s.author ? ' <span style="opacity:0.6;font-size:0.6rem;">by ' + _esc(s.author) + '</span>' : '') + '</span>'
                + '<button onclick="_llOpenScript(\'' + id + '\',\'' + s.id + '\')" style="padding:1px 6px;border-radius:5px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:rgba(255,255,255,0.8);cursor:pointer;font-size:0.66rem;">👁</button>'
                + '<button onclick="_llImportToLaoMa(\'' + id + '\',\'' + s.id + '\')" title="一键导入到老马" style="padding:1px 6px;border-radius:5px;border:1px solid rgba(255,152,0,0.4);background:rgba(255,152,0,0.12);color:#ff9800;cursor:pointer;font-size:0.66rem;">📁</button>'
                + (s.cloud ? '' : '<button onclick="_llRenameScript(\'' + id + '\',\'' + s.id + '\')" title="改名" style="padding:1px 6px;border-radius:5px;border:1px solid rgba(255,255,255,0.2);background:transparent;color:rgba(255,255,255,0.7);cursor:pointer;font-size:0.66rem;">✏</button>')
                + (cloud ? '<button onclick="_llImportLocal(\'' + id + '\',\'' + s.id + '\')" title="下载到本机再编辑" style="padding:1px 6px;border-radius:5px;border:1px solid rgba(78,205,196,0.4);background:rgba(78,205,196,0.12);color:#4ecdc4;cursor:pointer;font-size:0.66rem;">📥</button>' : '')
                + '<button onclick="_llScriptDel(\'' + id + '\',\'' + s.id + '\')" title="删除脚本" style="padding:1px 6px;border-radius:5px;border:1px solid rgba(255,107,107,0.4);background:rgba(255,107,107,0.12);color:#ff6b6b;cursor:pointer;font-size:0.66rem;">🗑</button>'
                + '</div>';
        }).join('');
    }
    // 🔴 异步：本机 + 云端共享脚本合并渲染（这样别人分享的脚本在网页端也能看到）
    window._llRenderScripts = async function (id) {
        const el = document.getElementById('llScripts-' + id);
        if (!el) return;
        const arr = await _llDayScriptsAll(id);
        el.innerHTML = _scriptsHtml(arr, id);
        // 同步更新按钮上的计数（初始只显示本机数量，云端合并后修正）
        const btn = document.getElementById('llScriptBtn-' + id);
        if (btn) btn.innerHTML = btn.innerHTML.replace(/（\d+）/, '（' + arr.length + '）');
    };
    // 🔴 2026-10-13（二次调整）活动脚本改为「压缩包（zip/rar）由管理员在「活动阵容维护」页统一上传/删除，主界面所有人只下载」
    //    支持上传多个脚本包（不同大佬各一份），以数组 packs 存云端索引 lineup_scripts.json（并镜像本机），不解析、不按天拆。
    //    旧版单包字段 d.pack 在读写时自动并入 d.packs（兼容已部署数据）。
    function _actPackHtml() {
        return ''
            + '<div style="margin-top:14px;padding:12px 14px;border:1px solid rgba(78,205,196,0.4);border-radius:12px;background:rgba(78,205,196,0.06);">'
            + '<b style="color:#4ecdc4;font-size:0.92rem;">📦 7 天阵容脚本包</b>'
            + '<div style="color:rgba(255,255,255,0.5);font-size:0.68rem;margin:7px 0 2px;line-height:1.6;">下载管理员上传的 7 天阵容脚本包（支持多个大佬的包，.zip / .rar），解压后按天使用。普通用户只下载、管理员可上传/删除。</div>'
            + '<div id="llPackArea" style="margin-top:8px;"></div>'
            + '</div>';
    }
    function _fmtSize(n) { n = n || 0; if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'; return (n / 1048576).toFixed(2) + ' MB'; }
    function _b64ToBytes(b64) { const bin = atob(b64); const len = bin.length; const u = new Uint8Array(len); for (let i = 0; i < len; i++) u[i] = bin.charCodeAt(i); return u; }
    function _packLocalKey() { return 'll_act_pack'; }
    function _packLocalGet() {
        try { const s = localStorage.getItem(_packLocalKey()); if (!s) return []; const v = JSON.parse(s); return Array.isArray(v) ? v : (v ? [v] : []); } catch (e) { return []; }
    }
    function _packLocalSet(arr) { try { if (arr && arr.length) localStorage.setItem(_packLocalKey(), JSON.stringify(arr)); else localStorage.removeItem(_packLocalKey()); } catch (e) {} }
    // 云端 d.packs（新，数组）；兼容旧单包 d.pack 自动并入
    function _packsFromIdx(d) {
        if (!d) return [];
        if (Array.isArray(d.packs) && d.packs.length) return d.packs;
        if (d.pack) return [d.pack];
        return [];
    }
    // 读取脚本包列表：优先云端，回退本机
    window.__actPackList = async function () {
        try { const d = await _llIdxLoad(); const arr = _packsFromIdx(d); if (arr.length) return arr; } catch (e) {}
        return _packLocalGet();
    };
    // 兼容旧名（返回列表首项或 null）
    window.__actPackGet = async function () { const a = await window.__actPackList(); return a && a.length ? a[0] : null; };
    function _genPackId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
    // 管理员上传：追加一个新脚本包（不覆盖已有），存云端 + 本机镜像
    window.__actPackSet = async function (file, author) {
        if (!file) return false;
        const b64 = await new Promise(function (res, rej) {
            const r = new FileReader();
            r.onload = function () { const s = String(r.result || ''); const i = s.indexOf(','); res(i >= 0 ? s.slice(i + 1) : s); };
            r.onerror = function () { rej(new Error('读取文件失败')); };
            r.readAsDataURL(file);
        });
        const pack = { id: _genPackId(), name: file.name, author: (author && String(author).trim()) || _llAuthor(), mime: file.type || 'application/octet-stream', size: file.size, b64: b64, ts: Date.now() };
        const ok = await _llIdxMutate(function (d) {
            if (!Array.isArray(d.packs)) d.packs = d.pack ? [d.pack] : [];
            delete d.pack;                 // 旧单包字段并入 packs 后废弃
            d.packs.push(pack);
        });
        if (!ok) return false;
        try { const d = await _llIdxLoad(); _packLocalSet(_packsFromIdx(d)); } catch (e) {}
        return true;
    };
    // 管理员删除指定脚本包（按 id；不传 id 则清空全部，兼容旧「删除当前」语义）
    window.__actPackDel = async function (id) {
        const ok = await _llIdxMutate(function (d) {
            if (!Array.isArray(d.packs)) d.packs = d.pack ? [d.pack] : [];
            delete d.pack;
            if (id) d.packs = d.packs.filter(function (x) { return x.id !== id; });
            else d.packs = [];
        });
        if (!ok) return false;
        try { const d = await _llIdxLoad(); _packLocalSet(_packsFromIdx(d)); } catch (e) {}
        return ok;
    };
    // 所有人下载指定脚本包（idx 下标或 id）
    window._actPackDownload = async function (idx) {
        try {
            const list = await window.__actPackList();
            if (!list || !list.length) { try { if (typeof showToast === 'function') showToast('暂无脚本包，请联系管理员上传', 'warn'); } catch (e) {} return; }
            const p = (typeof idx === 'number') ? list[idx] : list.find(function (x) { return x.id === idx; });
            if (!p || !p.b64) { try { if (typeof showToast === 'function') showToast('该脚本包不存在', 'warn'); } catch (e) {} return; }
            const fname = p.name || '活动脚本包.zip';
            const sizeKB = p.size != null ? (p.size / 1024) : null;
            const isTauri = !!(window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke || window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
            if (isTauri && typeof window._downloadScriptTauri === 'function') {
                await window._downloadScriptTauri(fname, p.b64, { binary: true, sizeKB: sizeKB, title: '📥 下载活动阵容脚本包：' + (p.author || '') });
                return;
            }
            // 网页：二进制 blob 下载（弹浏览器下载框）
            const bytes = typeof window._b64ToBytes === 'function' ? window._b64ToBytes(p.b64) : _b64ToBytes(p.b64);
            if (typeof window._downloadBlobBytes === 'function') window._downloadBlobBytes(fname, bytes, p.mime);
            else {
                const blob = new Blob([bytes], { type: p.mime || 'application/octet-stream' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = fname; document.body.appendChild(a); a.click();
                setTimeout(function () { try { URL.revokeObjectURL(url); a.remove(); } catch (e) {} }, 4000);
                try { if (typeof showToast === 'function') showToast('已开始下载：' + fname, 'success'); } catch (e) {}
            }
        } catch (e) { try { if (typeof showToast === 'function') showToast('下载失败：' + (e && e.message || e), 'error'); } catch (e2) {} }
    };
    // 渲染脚本包区块到指定容器。opts: { upload: 是否显示上传控件, del: 是否显示删除按钮 }
    window._actPackRender = async function (areaId, opts) {
        opts = opts || {};
        const el = document.getElementById(areaId);
        if (!el) return;
        const list = await window.__actPackList();
        const upload = opts.upload !== false;
        const del = !!opts.del;
        let html = '';
        if (!list.length) {
            html += '<div style="color:rgba(255,255,255,0.4);font-size:0.72rem;">（' + (upload ? '尚未上传脚本包' : '管理员尚未上传脚本包') + '）</div>';
        } else {
            list.forEach(function (p, i) {
                const when = p.ts ? new Date(p.ts).toLocaleString('zh-CN') : '';
                html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;margin-bottom:6px;background:rgba(0,0,0,0.25);border-radius:8px;border:1px solid rgba(78,205,196,0.3);">'
                    + '<span style="color:#4ecdc4;font-size:0.78rem;flex:1;min-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + _esc(p.name || '') + '">📄 ' + _esc(p.name || '脚本包') + '（' + _fmtSize(p.size || 0) + '）' + (p.author ? ' · ✍️' + _esc(p.author) : '') + (when ? ' · ' + when : '') + '</span>'
                    + '<button onclick="_actPackDownload(' + i + ')" style="padding:4px 12px;border-radius:6px;border:1px solid rgba(78,205,196,0.5);background:rgba(78,205,196,0.12);color:#4ecdc4;cursor:pointer;font-size:0.74rem;">📥 下载</button>'
                    + (del ? '<button onclick="_actPackDelete(\'' + areaId + '\',\'' + _esc(p.id || '') + '\',{upload:true,del:true})" style="padding:4px 12px;border-radius:6px;border:1px solid rgba(255,107,107,0.4);background:rgba(255,107,107,0.12);color:#ff6b6b;cursor:pointer;font-size:0.74rem;">🗑 删除</button>' : '')
                    + '</div>';
            });
        }
        if (upload) {
            html += '<div style="display:flex;align-items:center;gap:8px;margin-top:8px;flex-wrap:wrap;">'
                + '<input type="text" id="actPackAuthor" placeholder="作者/大佬名（如：bi锋）" value="' + _esc(_llAuthor()) + '" style="width:150px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,215,0,0.3);border-radius:6px;color:#ffd700;font-size:0.74rem;padding:5px 8px;outline:none;">'
                + '<input type="file" id="actPackFile" accept=".zip,.rar,.txt,application/zip,application/x-rar-compressed" style="max-width:240px;padding:5px 8px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.3);color:#fff;font-size:0.76rem;">'
                + '<button onclick="_actPackUploadFrom(\'actPackFile\',\'actPackAuthor\',\'' + areaId + '\',{upload:true,del:true})" style="padding:6px 14px;border-radius:8px;border:1px solid rgba(78,205,196,0.6);background:rgba(78,205,196,0.18);color:#4ecdc4;cursor:pointer;font-size:0.8rem;font-weight:700;">☁ 上传新脚本包</button>'
                + '</div>';
        }
        el.innerHTML = html;
    };
    // 从指定文件框读取并上传（带管理员校验，追加而非覆盖）
    window._actPackUploadFrom = async function (inputId, authorId, areaId, opts) {
        if (!_isAdmin()) { try { if (typeof showToast === 'function') showToast('仅管理员可上传脚本包', 'error'); } catch (e) {} return; }
        const inp = document.getElementById(inputId);
        const f = inp && inp.files && inp.files[0];
        if (!f) { try { if (typeof showToast === 'function') showToast('请先选择 .zip / .rar / .txt 文件', 'warn'); } catch (e) {} return; }
        const aInp = document.getElementById(authorId);
        const author = aInp ? aInp.value : '';
        const el = document.getElementById(areaId);
        if (el) el.innerHTML = '<div style="color:rgba(255,255,255,0.6);font-size:0.74rem;">⏳ 正在上传 ' + _esc(f.name) + ' …</div>';
        try {
            const ok = await window.__actPackSet(f, author);
            if (!ok) throw new Error('写入云端失败');
            try { if (typeof showToast === 'function') showToast('✅ 已上传脚本包：' + f.name + (author ? '（' + author + '）' : ''), 'success'); } catch (e) {}
        } catch (e) {
            try { if (typeof showToast === 'function') showToast('上传失败：' + (e && e.message || e), 'error'); } catch (e2) {}
        }
        await window._actPackRender(areaId, opts || { upload: true, del: true });
    };
    // 管理员删除指定脚本包（带确认 + 管理员校验）
    window._actPackDelete = async function (areaId, id, opts) {
        if (!_isAdmin()) { try { if (typeof showToast === 'function') showToast('仅管理员可删除', 'error'); } catch (e) {} return; }
        const list = await window.__actPackList();
        const target = list.find(function (x) { return x.id === id; });
        const label = target ? (target.name + (target.author ? '（' + target.author + '）' : '')) : '该脚本包';
        if (typeof confirm === 'function' && !confirm('确定删除脚本包「' + label + '」？其他人将不再能下载它。')) return;
        try {
            const ok = await window.__actPackDel(id);
            try { if (typeof showToast === 'function') showToast(ok ? '已删除：' + label : '删除失败', ok ? 'info' : 'error'); } catch (e) {}
        } catch (e) {}
        await window._actPackRender(areaId, opts || { upload: true, del: true });
    };
})();