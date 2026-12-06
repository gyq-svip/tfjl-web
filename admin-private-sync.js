// ============================================================
// 🧹 管理员：个人加密同步 Gist 数据管理（2026-12-06）
//   只显示哈希文件名 / 活跃时间 / 体积，不存密码、不存昵称
// ============================================================
(function () {
    'use strict';
    const GID = 'c2f94e81f3077b63f6fd386fd2040133';
    const META = 'sync_index.json';
    const PRE = 'tfjl_priv_';
    const STALE_UNBOUND_MS = 15 * 60 * 1000;   // 上传后 15 分钟未绑定手机 = 死数据
    const STALE_INACTIVE_DAYS = 180;

    function tok() { return (typeof getGistToken === 'function') ? getGistToken() : ''; }
    async function api(path, opts) {
        const t = tok();
        if (!t) throw new Error('请先在设置里配置管理员 Gist Token');
        const r = await fetch('https://api.github.com' + path, Object.assign({
            headers: { 'Accept': 'application/vnd.github+json', 'Authorization': 'token ' + t, 'Content-Type': 'application/json' }
        }, opts || {}));
        if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120));
        return r.status === 204 ? null : await r.json();
    }
    function days(ms) { return ms ? Math.floor((Date.now() - ms) / 86400000) : null; }
    function fmt(ms) { return ms ? new Date(ms).toLocaleString('zh-CN') : '—'; }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

    async function rawMeta() {
        // 🔴 只读 raw：API 会返回整个 gist（含 3MB 文件），国内常被截断
        for (const u of [
            'https://gist.githubusercontent.com/gyq-svip/' + GID + '/raw/' + META,
            'https://gist.githubusercontent.com/raw/' + GID + '/' + META
        ]) {
            try { const r = await fetch(u + '?x=' + Date.now(), { cache: 'no-store' }); if (r.ok) return await r.text(); } catch (e) {}
        }
        return '';
    }
    async function load() {
        let mi = {};
        try { mi = (JSON.parse(await rawMeta()).items) || {}; } catch (e) {}
        const files = [];
        Object.keys(mi).forEach(function (name) {
            if (name.indexOf(PRE) !== 0) return;
            const m = mi[name] || {};
            const last = Math.max(m.lastSeen || 0, m.lastPull || 0, m.lastUpload || 0);
            const d = days(last);
            const ageMs = last ? Date.now() - last : null;
            const staleUnbound = !m.bound && ageMs != null && ageMs >= STALE_UNBOUND_MS;
            const staleInactive = d != null && d >= STALE_INACTIVE_DAYS;
            files.push({ name: name, size: m.size || 0, first: m.first || 0, last: last, bound: !!m.bound,
                days: d, stale: staleUnbound || staleInactive, reason: staleInactive ? '长期无活动 ' + STALE_INACTIVE_DAYS + '天' : (staleUnbound ? '上传后 15 分钟未绑定' : '') });
        });
        files.sort(function (a, b) { return a.last - b.last; });
        return files;
    }

    function render(files) {
        const box = document.getElementById('privSyncAdminList');
        if (!box) return;
        if (!files.length) { box.innerHTML = '<div style="color:#8a96ac;font-size:.8rem;padding:20px;text-align:center;">暂无个人同步数据</div>'; return; }
        const stale = files.filter(function (f) { return f.stale; });
        let h = '<div style="color:#ffb74d;font-size:.76rem;margin-bottom:10px;">共 <b>' + files.length + '</b> 份 · 可清理 <b style="color:#ff8a80;">' + stale.length + '</b> 份（上传后 15 分钟未绑定 / 无活动超过 ' + STALE_INACTIVE_DAYS + ' 天）</div>';
        h += '<table style="width:100%;border-collapse:collapse;font-size:.74rem;"><tr style="color:#4fc3f7;"><th style="text-align:left;padding:6px;border-bottom:1px solid rgba(255,255,255,.15);">哈希文件名</th><th>状态</th><th>最后活跃</th><th>体积</th><th>操作</th></tr>';
        files.forEach(function (f) {
            h += '<tr style="border-bottom:1px solid rgba(255,255,255,.07);">'
                + '<td style="padding:6px;word-break:break-all;color:#cfd6e6;">' + esc(f.name.replace(PRE, '')) + '</td>'
                + '<td style="text-align:center;color:' + (f.stale ? '#ff8a80' : '#7cfc9b') + ';">' + (f.stale ? '可清理' : (f.bound ? '已绑定' : '未绑定')) + (f.reason ? '<br><span style="font-size:.66rem;color:#8a96ac;">' + esc(f.reason) + '</span>' : '') + '</td>'
                + '<td style="text-align:center;color:#cfd6e6;">' + (f.days == null ? '—' : f.days + ' 天前') + '<br><span style="font-size:.63rem;color:#8a96ac;">' + fmt(f.last) + '</span></td>'
                + '<td style="text-align:center;color:#cfd6e6;">' + Math.round(f.size / 1024) + ' KB</td>'
                + '<td style="text-align:center;"><button onclick="privSyncAdminDelete(\'' + esc(f.name) + '\')" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(255,138,128,.5);background:rgba(255,138,128,.12);color:#ff8a80;cursor:pointer;">删除</button></td>'
                + '</tr>';
        });
        h += '</table>';
        box.innerHTML = h;
    }

    // 不依赖 app-core.js 的 adminShowPage（避免改主脚本哈希）：独立显示自己的页面
    window.privSyncAdminShow = function () {
        try { if (typeof window.adminHideAllPages === 'function') window.adminHideAllPages(); } catch (e) {}
        try { const m = document.getElementById('adminMenuSection'); if (m) m.style.display = 'none'; } catch (e) {}
        const el = document.getElementById('adminPagePrivateSyncManage');
        if (el) el.style.display = 'block';
        window.privSyncAdminRefresh();
    };

    window.privSyncAdminRefresh = async function () {
        const st = document.getElementById('privSyncAdminStatus');
        try { st.textContent = '加载中…'; render(await load()); st.textContent = ''; }
        catch (e) { st.textContent = '❌ ' + (e.message || e); }
    };

    window.privSyncAdminDelete = async function (name) {
        if (!confirm('确定删除这份加密数据？删除后该密码用户的数据将永久丢失，无法恢复！')) return;
        const st = document.getElementById('privSyncAdminStatus');
        st.textContent = '⏳ 正在删除…';
        try {
            // ① 先删文件（单独一次 PATCH；GitHub 校验失败时可能是文件已不存在，按成功处理）
            const files = {}; files[name] = null;
            try { await api('/gists/' + GID, { method: 'PATCH', body: JSON.stringify({ files: files }) }); }
            catch (e) { if (!/404|422/.test(e.message || '')) throw e; }
            // ② 再单独写索引（与删文件分开，避免 422 missing_field）
            let mi = {};
            try { mi = JSON.parse(await rawMeta()); } catch (e) { mi = { v: 1, items: {} }; }
            mi.items = mi.items || {};
            delete mi.items[name];
            const patch = {}; patch[META] = { content: JSON.stringify(mi, null, 2) };
            try { await api('/gists/' + GID, { method: 'PATCH', body: JSON.stringify({ files: patch }) }); }
            catch (e) { if (!/422/.test(e.message || '')) throw e; }
            st.textContent = '✅ 已删除 ' + name;
            await window.privSyncAdminRefresh();
        } catch (e) { st.textContent = '❌ ' + (e.message || e); }
    };

    window.privSyncAdminDeleteUnbound = async function () {
        if (!confirm('确定删除全部「未绑定」的加密数据？\n这些人从没在手机上输入密码绑定过，基本是测试或废弃数据。\n（上传超过 15 分钟未绑定同样算死数据）\n删除不可恢复！')) return;
        const st = document.getElementById('privSyncAdminStatus');
        try {
            const list = (await load()).filter(function (f) { return !f.bound; });
            if (!list.length) { st.textContent = '没有未绑定的数据'; return; }
            const files = {}; list.forEach(function (f) { files[f.name] = null; });
            try { await api('/gists/' + GID, { method: 'PATCH', body: JSON.stringify({ files: files }) }); }
            catch (e) { if (!/404|422/.test(e.message || '')) throw e; }
            let mi = {};
            try { mi = JSON.parse(await rawMeta()); } catch (e) { mi = { v: 1, items: {} }; }
            mi.items = mi.items || {};
            list.forEach(function (x) { if (mi.items) delete mi.items[x.name]; });
            const patch = {}; patch[META] = { content: JSON.stringify(mi, null, 2) };
            try { await api('/gists/' + GID, { method: 'PATCH', body: JSON.stringify({ files: patch }) }); }
            catch (e) { if (!/422/.test(e.message || '')) throw e; }
            st.textContent = '✅ 已删除 ' + list.length + ' 份未绑定数据';
            await window.privSyncAdminRefresh();
        } catch (e) { st.textContent = '❌ ' + (e.message || e); }
    };

    window.privSyncAdminClean = async function () {
        if (!confirm('确定清理所有“上传后 15 分钟未绑定手机 / 无活动超过 ' + STALE_INACTIVE_DAYS + ' 天”的加密数据？此操作不可恢复！')) return;
        const st = document.getElementById('privSyncAdminStatus');
        try {
            const list = (await load()).filter(function (f) { return f.stale; });
            if (!list.length) { st.textContent = '没有需要清理的数据'; return; }
            const files = {}; list.forEach(function (f) { files[f.name] = null; });
            try { await api('/gists/' + GID, { method: 'PATCH', body: JSON.stringify({ files: files }) }); }
            catch (e) { if (!/404|422/.test(e.message || '')) throw e; }
            let mi = {};
            try { mi = JSON.parse(await rawMeta()); } catch (e) { mi = { v: 1, items: {} }; }
            mi.items = mi.items || {};
            list.forEach(function (x) { if (mi.items) delete mi.items[x.name]; });
            const patch = {}; patch[META] = { content: JSON.stringify(mi, null, 2) };
            try { await api('/gists/' + GID, { method: 'PATCH', body: JSON.stringify({ files: patch }) }); }
            catch (e) { if (!/422/.test(e.message || '')) throw e; }
            st.textContent = '✅ 已清理 ' + list.length + ' 份';
            await window.privSyncAdminRefresh();
        } catch (e) { st.textContent = '❌ ' + (e.message || e); }
    };
})();
