// ============================================================
// 🗄 管理员：Gitee 空间与文件管理
//   • 令牌按 app-core.js 同样方式 XOR+Base64 加密内置，打开后台自动带出，无需每次填写；
//     localStorage 可覆盖（若日后在 Gitee 重置令牌，改此处密文即可）
//   • 读取目录文件 + 逐个读实际大小 + 汇总当前目录占用 + 上传 / 删除文件
//   • 说明：Gitee API 不提供「仓库总容量(含 Git 历史)」与 Release 附件删除接口，
//     这两项需到 Gitee 网页「仓库管理 → 仓库总览 / Release」操作。
// ============================================================
(function () {
    'use strict';
    const API = 'https://gitee.com/api/v5';
    const OWNER = 'dragon-soars-across-the-world_0';
    const TOKEN_KEY = 'TFJL_Gitee_Token';
    // 🔐 与 app-core.js 的 ENC_TOKEN 同方案（XOR+Base64），仅后台使用，打开即自动带出
    const ENC_GITEE_TOKEN = 'MXd7ex5WUlcFFSIrZHcnNydzKU5QBwcHSXArMnB3N3I=';
    function _decGiteeTok() {
        try {
            const raw = atob(ENC_GITEE_TOKEN);
            const key = 'TFJL-2026-GITEE';
            let out = '';
            for (let i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length));
            return out;
        } catch (e) { return ''; }
    }
    window.__tfjlGiteeToken = _decGiteeTok;
    const REPO_CAP_MB = 500;   // Gitee 个人版单仓库上限
    const FILE_CAP_MB = 50;    // Gitee 个人版单文件上限

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }
    function fmtSize(n) {
        n = Number(n) || 0;
        return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB';
    }
    function status(msg, bad) {
        const el = document.getElementById('giteeStatus');
        if (el) { el.textContent = msg || ''; el.style.color = bad ? '#ff8a80' : '#7cfc9b'; }
    }
    function tok() {
        try {
            const v = (document.getElementById('giteeToken') || {}).value.trim();
            if (v) return v;
            return localStorage.getItem(TOKEN_KEY) || _decGiteeTok();
        } catch (e) { return _decGiteeTok(); }
    }
    function saveTok() {
        try {
            const v = (document.getElementById('giteeToken') || {}).value.trim();
            if (v) localStorage.setItem(TOKEN_KEY, v);
        } catch (e) {}
    }
    function repo() { return (document.getElementById('giteeRepo') || {}).value.trim() || 'tfjl-app-store'; }
    function path() { return (document.getElementById('giteePath') || {}).value.trim().replace(/^\/+|\/+$/g, ''); }

    async function api(pathAndQuery, opts) {
        const t = tok();
        if (!t) throw new Error('请先填写 Gitee 私人令牌（仅存本机浏览器）');
        const o = Object.assign({ method: 'GET' }, opts || {});
        const sep = pathAndQuery.indexOf('?') >= 0 ? '&' : '?';
        const url = API + pathAndQuery + sep + 'access_token=' + encodeURIComponent(t);
        const r = await fetch(url, o);
        const txt = await r.text();
        let data = null;
        try { data = JSON.parse(txt); } catch (e) { data = txt; }
        if (!r.ok) {
            const msg = (data && data.message) ? data.message : ('HTTP ' + r.status + ' ' + txt.slice(0, 120));
            throw new Error(String(msg).slice(0, 240));
        }
        return data;
    }

    function bytesToBase64(bytes) {
        const CH = 0x8000;
        let bin = '';
        for (let i = 0; i < bytes.length; i += CH) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
        }
        return btoa(bin);
    }

    async function render() {
        const box = document.getElementById('giteeList');
        const sum = document.getElementById('giteeSummary');
        if (!box) return;
        const rp = repo(), p = path();
        box.innerHTML = '<div style="color:#8a96ac;font-size:.78rem;padding:18px;text-align:center;">读取中…</div>';
        if (sum) sum.textContent = '';
        try {
            saveTok();
            const base = '/repos/' + OWNER + '/' + encodeURIComponent(rp) + '/contents' + (p ? '/' + p.split('/').map(encodeURIComponent).join('/') : '');
            let files = await api(base);
            if (!Array.isArray(files)) files = [files];
            if (!files.length) {
                box.innerHTML = '<div style="color:#8a96ac;font-size:.78rem;padding:18px;text-align:center;">该目录为空</div>';
                return;
            }
            // 目录 API 不返回 size，逐个读单文件拿 size（5 个一批，避免触发限流）
            const infos = [];
            for (let i = 0; i < files.length; i += 5) {
                const batch = files.slice(i, i + 5);
                const got = await Promise.all(batch.map(async f => {
                    if (f.type !== 'file') return { name: f.name, type: f.type, size: 0, sha: f.sha, path: f.path };
                    try {
                        const d = await api(base + '/' + encodeURIComponent(f.name));
                        return { name: f.name, type: f.type, size: d.size || 0, sha: d.sha || f.sha, path: f.path };
                    } catch (e) {
                        return { name: f.name, type: f.type, size: 0, sha: f.sha, path: f.path };
                    }
                }));
                infos.push(...got);
            }
            infos.sort((a, b) => (a.type === 'dir' ? -1 : 1) - (b.type === 'dir' ? -1 : 1) || a.name.localeCompare(b.name, 'zh-CN'));
            const fileInfos = infos.filter(x => x.type === 'file');
            const total = fileInfos.reduce((s, x) => s + x.size, 0);
            const pct = (total / 1048576 / REPO_CAP_MB * 100).toFixed(1);
            if (sum) {
                sum.innerHTML = '<b>' + esc(rp) + (p ? '/' + esc(p) : '') + '</b> · '
                    + fileInfos.length + ' 个文件 · 当前目录合计 <b style="color:#7cfc9b;">' + fmtSize(total) + '</b>'
                    + '（占单仓库 500MB 配额约 ' + pct + '%）';
            }
            let h = '<table style="width:100%;border-collapse:collapse;font-size:.75rem;">'
                + '<tr style="color:#4ecdc4;"><th style="text-align:left;padding:6px;border-bottom:1px solid rgba(255,255,255,.15);">名称</th><th>大小</th><th>操作</th></tr>';
            for (const f of infos) {
                const isDir = f.type === 'dir';
                h += '<tr style="border-bottom:1px solid rgba(255,255,255,.07);">'
                    + '<td style="padding:6px;color:#e8eaf2;">' + (isDir ? '📁 ' : '📄 ') + esc(f.name) + '</td>'
                    + '<td style="text-align:center;color:#cfd6e6;">' + (isDir ? '—' : fmtSize(f.size)) + '</td>'
                    + '<td style="text-align:center;white-space:nowrap;">'
                    + (isDir
                        ? '<button class="admin-btn admin-btn-secondary" style="padding:3px 9px;font-size:.72rem;" onclick="document.getElementById(\'giteePath\').value=' + JSON.stringify(f.path).replace(/"/g, '&quot;') + ';adminGiteeRefresh();">📂 进入</button>'
                        : '<button class="admin-btn admin-btn-secondary" style="padding:3px 9px;font-size:.72rem;background:#ff6b6b;color:#fff;" onclick="adminGiteeDelete(' + JSON.stringify(f.path).replace(/"/g, '&quot;') + ',' + JSON.stringify(f.sha).replace(/"/g, '&quot;') + ')">🗑 删除</button>')
                    + '</td></tr>';
            }
            h += '</table>';
            box.innerHTML = h;
        } catch (e) {
            box.innerHTML = '<div style="color:#ff8a80;font-size:.76rem;padding:14px;">读取失败：' + esc(e.message) + '</div>';
            status('读取失败：' + e.message, true);
        }
    }

    window.adminGiteeShow = function () {
        if (typeof window.adminHideAllPages === 'function') window.adminHideAllPages();
        const menu = document.getElementById('adminMenuSection');
        if (menu) menu.style.display = 'none';
        const el = document.getElementById('adminPageGiteeSpace');
        if (el) el.style.display = 'block';
        const inp = document.getElementById('giteeToken');
        if (inp) {
            if (!inp.value) inp.value = tok(); // 自动带出，无需每次填写
            inp.oninput = saveTok;             // 改动即存盘
        }
        status('');
        render();
    };
    window.adminGiteeRefresh = function () { status(''); render(); };

    window.adminGiteeUpload = async function () {
        const fileEl = document.getElementById('giteeFile');
        const f = fileEl && fileEl.files && fileEl.files[0];
        if (!f) { status('请先选择要上传的文件', true); return; }
        if (f.size > FILE_CAP_MB * 1048576) { status('Gitee 单文件上限 ' + FILE_CAP_MB + 'MB，此文件超限', true); return; }
        const rp = repo(), p = path();
        const full = (p ? p + '/' : '') + f.name;
        status('正在上传 ' + f.name + '（' + fmtSize(f.size) + '）…');
        try {
            saveTok();
            const buf = await f.arrayBuffer();
            const target = '/repos/' + OWNER + '/' + encodeURIComponent(rp) + '/contents/' + full.split('/').map(encodeURIComponent).join('/');
            let sha = null;
            try { const old = await api(target); if (old && old.sha) sha = old.sha; } catch (e) {}
            const body = { message: 'upload: ' + full, content: bytesToBase64(new Uint8Array(buf)), branch: 'master' };
            if (sha) body.sha = sha;
            await api(target, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            status('✅ 已上传到 ' + rp + '/' + full);
            if (fileEl) fileEl.value = '';
            await render();
        } catch (e) {
            status('❌ 上传失败：' + e.message, true);
        }
    };

    window.adminGiteeDelete = async function (fullPath, sha) {
        if (!confirm('确定删除 Gitee 文件「' + fullPath + '」？\n注意：删除后仍需到 Gitee 仓库执行 GC 才会真正回收历史占用。')) return;
        const rp = repo();
        status('正在删除 ' + fullPath + ' …');
        try {
            saveTok();
            const target = '/repos/' + OWNER + '/' + encodeURIComponent(rp) + '/contents/' + fullPath.split('/').map(encodeURIComponent).join('/');
            await api(target, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: 'delete: ' + fullPath, sha: sha, branch: 'master' })
            });
            status('✅ 已删除 ' + fullPath);
            await render();
        } catch (e) {
            status('❌ 删除失败：' + e.message, true);
        }
    };
})();
