// ============================================================
// 📝 升级文案管理（独立文件，不碰 app-core.js 以免主脚本哈希变化导致无加速电脑黑屏）
//   菜单入口：index.html inline onclick="adminVersionNoteShow()"
// ============================================================
(function () {
    'use strict';
    const REPO = 'gyq-svip/tfjl-web';
    const FILE = 'app-version.json';
    const API = 'https://api.github.com/repos/' + REPO + '/contents/' + FILE;

    function status(msg, color) {
        const el = document.getElementById('verNoteStatus');
        if (el) { el.textContent = msg; el.style.color = color || '#8a96ac'; }
    }
    function token() {
        return (typeof window.getGistToken === 'function') ? window.getGistToken() : '';
    }

    // 打开页面：隐藏其它管理员页 + 菜单，显示本页，加载文案
    window.adminVersionNoteShow = function () {
        // 隐藏所有管理员页（不依赖 app-core.js 的 adminHideAllPages，独立版更稳）
        try { document.querySelectorAll('[id^="adminPage"]').forEach(function (p) { p.style.display = 'none'; }); } catch (e) {}
        try { const m = document.getElementById('adminMenuSection'); if (m) m.style.display = 'none'; } catch (e) {}
        const el = document.getElementById('adminPageVersionNote');
        if (el) el.style.display = 'block';
        window.adminVersionNoteLoad();
    };

    // 读取（优先 Pages 实时，失败退 API）
    window.adminVersionNoteLoad = async function () {
        status('⏳ 读取中…', '#ffb74d');
        try {
            const pub = await fetch('./app-version.json?x=' + Date.now(), { cache: 'no-store' });
            if (pub.ok) {
                const d = await pub.json();
                const v = document.getElementById('verNoteVersion');
                const b = document.getElementById('verNoteBody');
                if (v) v.textContent = d.version || '—';
                if (b) b.value = d.body || '';
                status('✅ 已读取（线上版本，CDN 可能有几分钟延迟）', '#7cfc9b');
                return;
            }
            throw new Error('线上读取失败');
        } catch (e) {
            try {
                const headers = { 'Accept': 'application/vnd.github.v3+json' };
                const t = token(); if (t) headers['Authorization'] = 'token ' + t;
                const r = await fetch(API, { headers });
                if (!r.ok) throw new Error('HTTP ' + r.status);
                const f = await r.json();
                const txt = decodeURIComponent(escape(atob((f.content || '').replace(/\s/g, ''))));
                const d = JSON.parse(txt);
                const v = document.getElementById('verNoteVersion');
                const b = document.getElementById('verNoteBody');
                if (v) v.textContent = d.version || '—';
                if (b) b.value = d.body || '';
                status('✅ 已从仓库读取（最新）', '#7cfc9b');
            } catch (e2) { status('❌ 读取失败：' + (e2.message || e2), '#ff8a80'); }
        }
    };

    // 保存（GitHub contents API，带 sha 防冲突）
    window.adminVersionNoteSave = async function () {
        const b = document.getElementById('verNoteBody');
        const body = (b ? b.value : '').trim();
        if (!body) { status('❌ 更新说明不能为空', '#ff8a80'); return; }
        const t = token();
        if (!t) { status('❌ 未配置 Gist Token，无法保存', '#ff8a80'); return; }
        status('⏳ 保存中…', '#ffb74d');
        try {
            const headers = { 'Authorization': 'token ' + t, 'Accept': 'application/vnd.github.v3+json' };
            const gr = await fetch(API, { headers });
            if (!gr.ok) throw new Error('读取失败 HTTP ' + gr.status);
            const f = await gr.json();
            const txt = decodeURIComponent(escape(atob((f.content || '').replace(/\s/g, ''))));
            const d = JSON.parse(txt);
            d.body = body;
            const content = btoa(unescape(encodeURIComponent(JSON.stringify(d, null, 2) + '\n')));
            const pr = await fetch(API, {
                method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'chore: update app version note', content: content, sha: f.sha })
            });
            if (!pr.ok) {
                const j = await pr.json().catch(() => ({}));
                throw new Error('保存失败 HTTP ' + pr.status + (j.message ? '：' + j.message : ''));
            }
            status('✅ 已保存！等几分钟 CDN 生效后 App 检查更新即可看到新文案', '#7cfc9b');
        } catch (e) { status('❌ ' + (e.message || e), '#ff8a80'); }
    };
})();
