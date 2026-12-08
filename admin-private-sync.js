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
        // 🔴 2026-12-09：PATCH删除的返回体是整个gist(260文件/1MB+)，国内常被截断→r.json()解析失败→误判删除失败。
        //    opts.noParse=true 时只判断 r.ok 不解析响应体（删除/写入用）。
        const noParse = !!(opts && opts.noParse);
        // 🔴 403/429 是 GitHub 次要限流（请求太频繁），退避重试，不中断删除
        for (var attempt = 0; attempt < 5; attempt++) {
            const r = await fetch('https://api.github.com' + path, Object.assign({
                headers: { 'Accept': 'application/vnd.github+json', 'Authorization': 'token ' + t, 'Content-Type': 'application/json' }
            }, opts || {}));
            if (r.ok) {
                if (noParse || r.status === 204) return null;
                return await r.json();
            }
            if ((r.status === 403 || r.status === 429) && attempt < 4) {
                // 🔴 2026-12-09：区分「主配额耗尽」和「次要限流」。两者都是403 rate limit，
                //    主配额要等1小时(退避没用)，次要限流要等几分钟。读 x-ratelimit-reset 算恢复时间，
                //    给明确提示，别让用户以为代码坏了狂点删除(越点越限流)。
                const resetH = r.headers.get('x-ratelimit-reset');
                const msg = (await r.clone().text()).slice(0, 200);
                const isRate = /rate limit/i.test(msg);
                if (isRate && attempt >= 2) {
                    let waitMin = '';
                    if (resetH) {
                        const sec = Math.max(0, Number(resetH) - Date.now() / 1000);
                        if (sec > 0 && sec < 7200) waitMin = '约 ' + Math.ceil(sec / 60) + ' 分钟后';
                    }
                    const e = new Error(waitMin ? ('⏳ GitHub 请求限流，' + waitMin + '自动恢复。请稍后再删，连续点击会延长限流。') : '⏳ GitHub 请求限流，请等 5~10 分钟后再删（连续点击会延长限流）。');
                    e.rateLimit = true;
                    throw e;
                }
                // 次要限流/偶发403：退避重试（等待逐级加大）
                const wait = (isRate ? 8000 : 2000) * (attempt + 1);
                await new Promise(function (res) { setTimeout(res, wait); });
                continue;
            }
            throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 120));
        }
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
    // 🔴 用 API 读真实文件列表（只读文件名/size，不读 content，快且不受 raw 缓存影响）
    async function listFiles() {
        try {
            const g = await api('/gists/' + GID);
            return Object.keys(g.files || {}).map(function (n) {
                return { name: n, size: (g.files[n] && g.files[n].size) || 0 };
            });
        } catch (e) { return []; }
    }
    async function load() {
        let mi = {};
        try { mi = (JSON.parse(await rawMeta()).items) || {}; } catch (e) {}
        const real = await listFiles();
        // 🔴 按 tfjl_priv_<hash> 前缀分组：manifest + 它的所有 _p项目文件 = 一组
        const groups = {};
        real.forEach(function (f) {
            if (f.name.indexOf(PRE) !== 0 || !/\.json$/i.test(f.name)) return;
            const m = /^tfjl_priv_([0-9a-f]{24})/.exec(f.name);
            if (!m) return;
            const key = m[1];
            const g = groups[key] || (groups[key] = { name: PRE + key + '.json', key: key, size: 0, count: 0, files: [] });
            g.size += f.size; g.count++; g.files.push(f.name);
        });
        const files = [];
        Object.keys(groups).forEach(function (key) {
            const g = groups[key];
            const meta = mi[g.name] || {};
            const last = Math.max(meta.lastSeen || 0, meta.lastPull || 0, meta.lastUpload || 0);
            const d = days(last);
            const ageMs = last ? Date.now() - last : null;
            const staleUnbound = !meta.bound && ageMs != null && ageMs >= STALE_UNBOUND_MS;
            const staleInactive = d != null && d >= STALE_INACTIVE_DAYS;
            files.push({ name: g.name, key: key, files: g.files, count: g.count, size: g.size,
                first: meta.first || 0, last: last, bound: !!meta.bound,
                days: d, stale: staleUnbound || staleInactive,
                reason: staleInactive ? '长期无活动 ' + STALE_INACTIVE_DAYS + '天' : (staleUnbound ? '上传后 15 分钟未绑定' : '') });
        });
        files.sort(function (a, b) { return b.last - a.last; });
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
                + '<td style="padding:6px;word-break:break-all;color:#cfd6e6;">' + esc(f.name.replace(PRE, '')) + '<br><span style="font-size:.65rem;color:#8a96ac;">' + (f.count || 1) + ' 个文件</span></td>'
                + '<td style="text-align:center;color:' + (f.stale ? '#ff8a80' : '#7cfc9b') + ';">' + (f.stale ? '可清理' : (f.bound ? '已绑定' : '未绑定')) + (f.reason ? '<br><span style="font-size:.66rem;color:#8a96ac;">' + esc(f.reason) + '</span>' : '') + '</td>'
                + '<td style="text-align:center;color:#cfd6e6;">' + (f.days == null ? '—' : f.days + ' 天前') + '<br><span style="font-size:.63rem;color:#8a96ac;">' + fmt(f.last) + '</span></td>'
                + '<td style="text-align:center;color:#cfd6e6;">' + Math.round(f.size / 1024) + ' KB</td>'
                + '<td style="text-align:center;"><button onclick="privSyncAdminDelete(\'' + esc(f.key || f.name.replace(PRE, '').replace(/\.json$/, '')) + '\')" style="padding:3px 8px;border-radius:6px;border:1px solid rgba(255,138,128,.5);background:rgba(255,138,128,.12);color:#ff8a80;cursor:pointer;">删除整组</button></td>'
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

    window.privSyncAdminDelete = async function (key) {
        if (!confirm('确定删除这位用户的全部加密数据（索引 + 所有项目文件）？删除后无法恢复！')) return;
        const st = document.getElementById('privSyncAdminStatus');
        st.textContent = '⏳ 正在删除…';
        try {
            // ① 用 API 列出该用户的所有真实文件（manifest + _p项目文件）
            const g = await api('/gists/' + GID);
            // ② 先删项目文件(_p)，最后删 manifest：中途失败也不会留下"有索引但项目缺失"的坏状态
            //    🔴 403 限流已在 api() 内退避重试；单个失败不中断整组删除
            const all = Object.keys(g.files || {});
            const r = await deleteGroupFiles(key, all, st);
            const done = r.done;
            if (r.failed) { st.textContent = '⚠️ 有 ' + r.failed + ' 个文件删除失败（限流），请稍后重试本操作'; return; }
            // ③ 清掉 meta 里的记录
            let mi = {};
            try { mi = JSON.parse(await rawMeta()); } catch (e) { mi = { v: 1, items: {} }; }
            mi.items = mi.items || {};
            delete mi.items[PRE + key + '.json'];
            const patch = {}; patch[META] = { content: JSON.stringify(mi, null, 2) };
            try { await api('/gists/' + GID, { method: 'PATCH', noParse: true, body: JSON.stringify({ files: patch }) }); }
            catch (e) { if (!/422/.test(e.message || '')) throw e; }
            st.textContent = '✅ 已删除 ' + done + ' 个文件（' + key + '）';
            await window.privSyncAdminRefresh();
        } catch (e) { st.textContent = (e.rateLimit ? '⏳ ' : '❌ ') + (e.message || e); }
    };

    // 🔴 2026-12-09 修复「删除整组删不掉」：改为一次 PATCH 删整组。
    //   旧逻辑逐个文件 PATCH：一组最多104个文件=104次请求，必然撞GitHub次要限流→退避几十秒×N→卡住/失败。
    //   现一次 PATCH 把整组文件名都设 null（files:{name:null,...}），1次请求删完（与上传一次PATCH同理）。
    //   仍按「先项目文件、manifest最后」排序兜底（虽然一次PATCH内顺序无保证，但即便部分成功也不会留下坏状态）。
    async function deleteGroupFiles(key, all, st) {
        const manifestName = PRE + key + '.json';
        const names = all.filter(function (n) { return n.indexOf(PRE + key) === 0; });
        if (!names.length) return { done: 0, failed: 0 };
        if (st) st.textContent = '⏳ 正在删除 ' + names.length + ' 个文件（一次请求）…';
        const files = {};
        names.forEach(function (n) { files[n] = null; });
        try {
            await api('/gists/' + GID, { method: 'PATCH', noParse: true, body: JSON.stringify({ files: files }) });
            return { done: names.length, failed: 0 };
        } catch (e) {
            // 🔴 限流时绝不逐个重试（会追加几十次请求、越删越锁）；直接抛出让用户等恢复
            if (e.rateLimit) throw e;
            // 一次删失败(非限流，可能部分成功)：逐个重试兜底，仍按 manifest 最后
            if (st) st.textContent = '⚠️ 批量删除失败，逐个重试…';
            const ordered = names.filter(function (n) { return n !== manifestName; }).concat(names.indexOf(manifestName) >= 0 ? [manifestName] : []);
            let done = 0, failed = 0;
            for (const n of ordered) {
                const one = {}; one[n] = null;
                try { await api('/gists/' + GID, { method: 'PATCH', noParse: true, body: JSON.stringify({ files: one }) }); done++; }
                catch (e2) { if (!/404|409|422/.test(e2.message || '')) failed++; }
            }
            return { done: done, failed: failed };
        }
    }

    window.privSyncAdminDeleteUnbound = async function () {
        if (!confirm('确定删除全部「未绑定」的加密数据？\n这些人从没在手机上输入密码绑定过，基本是测试或废弃数据。\n（上传超过 15 分钟未绑定同样算死数据）\n删除不可恢复！')) return;
        const st = document.getElementById('privSyncAdminStatus');
        try {
            const list = (await load()).filter(function (f) { return !f.bound; });
            if (!list.length) { st.textContent = '没有未绑定的数据'; return; }
            const g = await api('/gists/' + GID);
            const all = Object.keys(g.files || {});
            let done = 0, failed = 0;
            for (const f of list) {
                const r = await deleteGroupFiles(f.key, all, st);
                done += r.done; failed += r.failed;
            }
            st.textContent = (failed ? '⚠️ ' + failed + ' 个失败（限流），请稍后重试：' : '✅ ') + '已删除 ' + list.length + ' 份数据（' + done + ' 个文件）';
            await window.privSyncAdminRefresh();
        } catch (e) { st.textContent = (e.rateLimit ? '⏳ ' : '❌ ') + (e.message || e); }
    };

    window.privSyncAdminClean = async function () {
        if (!confirm('确定清理所有“上传后 15 分钟未绑定手机 / 无活动超过 ' + STALE_INACTIVE_DAYS + ' 天”的加密数据？此操作不可恢复！')) return;
        const st = document.getElementById('privSyncAdminStatus');
        try {
            const list = (await load()).filter(function (f) { return f.stale; });
            if (!list.length) { st.textContent = '没有需要清理的数据'; return; }
            const g = await api('/gists/' + GID);
            const all = Object.keys(g.files || {});
            let done = 0, failed = 0;
            for (const f of list) {
                const r = await deleteGroupFiles(f.key, all, st);
                done += r.done; failed += r.failed;
            }
            st.textContent = (failed ? '⚠️ ' + failed + ' 个失败（限流），请稍后重试：' : '✅ ') + '已清理 ' + list.length + ' 份数据（' + done + ' 个文件）';
            await window.privSyncAdminRefresh();
        } catch (e) { st.textContent = (e.rateLimit ? '⏳ ' : '❌ ') + (e.message || e); }
    };
})();
