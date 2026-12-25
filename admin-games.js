// ============================================================
// 🎮 管理员：模拟器游戏库（games/<system>/）
//   • 复用 getGistToken()（已有 gist + repo 权限，无需另配 Token）
//   • 支持新增 / 删除 / 改名；操作后自动重建 games/<system>/index.json
//   • 手机端从 GitHub Pages 直链下载并缓存到本地，离线可玩
//   • NES / GBA 均已开放上传；GBA 内核接入前上传的游戏先存云端，接入后手机自动缓存
// ============================================================
(function () {
    'use strict';
    const OWNER = 'gyq-svip';
    const REPO = 'tfjl-web';
    const BRANCH = 'main';
    const API_ROOT = 'https://api.github.com/repos/' + OWNER + '/' + REPO + '/contents/games';
    const PAGES_ROOT = 'https://' + OWNER + '.github.io/' + REPO + '/games/';
    const MAX_MB = 32;

    const PLATFORMS = [
        { id: 'nes', label: 'NES / FC', ext: '.nes', enabled: true },
        { id: 'gba', label: 'GBA', ext: '.gba', enabled: true }
    ];
    let _platform = 'nes';

    function cur() { return PLATFORMS.find(p => p.id === _platform) || PLATFORMS[0]; }
    function apiDir() { return API_ROOT + '/' + _platform; }
    function pagesBase() { return PAGES_ROOT + _platform + '/'; }
    function tok() { return (typeof getGistToken === 'function') ? getGistToken() : ''; }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }
    function fmtSize(n) {
        n = Number(n) || 0;
        return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : (n / 1024).toFixed(1) + ' KB';
    }
    function status(msg, bad) {
        const el = document.getElementById('gamesStatus');
        if (el) { el.textContent = msg || ''; el.style.color = bad ? '#ff8a80' : '#7cfc9b'; }
    }
    function renderPlatformBar() {
        const bar = document.getElementById('gamesPlatformBar');
        if (!bar) return;
        bar.innerHTML = PLATFORMS.map(p =>
            '<button class="admin-btn admin-btn-secondary" style="padding:5px 14px;font-size:.78rem;'
            + (p.id === _platform ? 'background:#7cfc9b;color:#07231f;font-weight:700;' : '')
            + '" onclick="adminGamesSetPlatform(\'' + p.id + '\')">'
            + (p.enabled ? '' : '🔒 ') + esc(p.label) + (p.enabled ? '' : '（下期）') + '</button>'
        ).join('');
    }

    async function api(url, opts) {
        const t = tok();
        if (!t) throw new Error('未找到管理员 Token，请先配置');
        const o = Object.assign({
            method: 'GET',
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': 'token ' + t,
                'Content-Type': 'application/json'
            }
        }, opts || {});
        for (let attempt = 0; attempt < 5; attempt++) {
            const r = await fetch(url, o);
            if (r.ok) {
                if (r.status === 204) return null;
                const txt = await r.text();
                try { return JSON.parse(txt); } catch (e) { return txt; }
            }
            if ((r.status === 403 || r.status === 429) && attempt < 4) {
                const msg = (await r.clone().text()).slice(0, 200);
                const isRate = /rate limit/i.test(msg);
                const resetH = r.headers.get('x-ratelimit-reset');
                if (isRate && attempt >= 1) {
                    let wait = '';
                    if (resetH) {
                        const sec = Math.max(0, Number(resetH) - Date.now() / 1000);
                        if (sec > 0 && sec < 7200) wait = '约 ' + Math.ceil(sec / 60) + ' 分钟后';
                    }
                    throw new Error('⏳ GitHub 请求限流，' + (wait || '请等 5~10 分钟') + '自动恢复，连续点击会延长限流。');
                }
                await new Promise(res => setTimeout(res, (isRate ? 6000 : 1500) * (attempt + 1)));
                continue;
            }
            throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 160));
        }
        throw new Error('请求失败，请稍后重试');
    }

    async function listDir() {
        const data = await api(apiDir() + '?ref=' + BRANCH + '&t=' + Date.now());
        return Array.isArray(data) ? data : [];
    }

    // 上传/删除/改名后重建手机端读取的轻量索引（走 Pages CDN，无 GitHub API 限流）
    async function rebuildIndex(items) {
        const ext = cur().ext;
        let indexSha = null;
        for (const f of items) { if (f.name === 'index.json') { indexSha = f.sha; break; } }
        const roms = items
            .filter(f => f.type === 'file' && f.name.toLowerCase().endsWith(ext))
            .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
            .map(f => ({ name: f.name.replace(/\.nes$/i, '').replace(/\.gba$/i, ''), file: f.name, size: f.size || 0, sha: f.sha, system: _platform }));
        const body = {
            message: 'chore(games): update ' + _platform + ' index',
            content: btoa(unescape(encodeURIComponent(JSON.stringify({ version: 1, system: _platform, updatedAt: Date.now(), items: roms }))))
        };
        if (indexSha) body.sha = indexSha;
        await api(apiDir() + '/index.json', { method: 'PUT', body: JSON.stringify(body) });
        return roms;
    }

    async function render() {
        const box = document.getElementById('gamesList');
        if (!box) return;
        const p = cur();
        if (!p.enabled) {
            box.innerHTML = '<div style="color:#ffd24a;font-size:.78rem;padding:18px;text-align:center;line-height:1.8;">'
                + esc(p.label) + ' 内核下一期接入，接入后即可在此直接上传 / 删除 / 改名 .gba 游戏。<br>目前 GBA 游戏先内置在 App 里。</div>';
            return;
        }
        box.innerHTML = '<div style="color:#8a96ac;font-size:.78rem;padding:18px;text-align:center;">加载中…</div>';
        try {
            const items = await listDir();
            const roms = items.filter(f => f.type === 'file' && f.name.toLowerCase().endsWith(p.ext));
            if (!roms.length) {
                box.innerHTML = '<div style="color:#8a96ac;font-size:.78rem;padding:18px;text-align:center;">云端暂无游戏，上传一个 ' + esc(p.ext) + ' 试试</div>';
                return;
            }
            let h = '<div style="color:#7cfc9b;font-size:.76rem;margin-bottom:8px;">云端共 <b>' + roms.length + '</b> 款 · 手机进入游戏页后自动缓存，离线也能玩</div>';
            h += '<table style="width:100%;border-collapse:collapse;font-size:.75rem;">'
                + '<tr style="color:#4ecdc4;"><th style="text-align:left;padding:6px;border-bottom:1px solid rgba(255,255,255,.15);">游戏名称</th><th>体积</th><th>直链</th><th>操作</th></tr>';
            roms.forEach(f => {
                const display = f.name.replace(/\.nes$/i, '').replace(/\.gba$/i, '');
                h += '<tr style="border-bottom:1px solid rgba(255,255,255,.07);">'
                    + '<td style="padding:6px;color:#e8eaf2;">' + esc(display) + '</td>'
                    + '<td style="text-align:center;color:#cfd6e6;">' + fmtSize(f.size) + '</td>'
                    + '<td style="text-align:center;"><a href="' + esc(pagesBase() + encodeURIComponent(f.name)) + '" target="_blank" style="color:#4ecdc4;font-size:.7rem;text-decoration:none;">测试</a></td>'
                    + '<td style="text-align:center;white-space:nowrap;">'
                    + '<button class="admin-btn admin-btn-secondary" style="padding:3px 8px;font-size:.72rem;background:#4ecdc4;color:#07231f;margin-right:4px;" onclick="adminGamesRename(' + JSON.stringify(f.name).replace(/"/g, '&quot;') + ')">✏️ 改名</button>'
                    + '<button class="admin-btn admin-btn-secondary" style="padding:3px 8px;font-size:.72rem;background:#ff6b6b;color:#fff;" onclick="adminGamesDelete(' + JSON.stringify(f.name).replace(/"/g, '&quot;') + ')">🗑 删除</button>'
                    + '</td>'
                    + '</tr>';
            });
            h += '</table>';
            box.innerHTML = h;
        } catch (e) {
            box.innerHTML = '<div style="color:#ff8a80;font-size:.76rem;padding:14px;">加载失败：' + esc(e.message) + '</div>';
            status('加载失败：' + e.message, true);
        }
    }

    function bytesToBase64(bytes) {
        const CH = 0x8000;
        let bin = '';
        for (let i = 0; i < bytes.length; i += CH) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
        }
        return btoa(bin);
    }

    window.adminGamesShow = function () {
        if (typeof window.adminHideAllPages === 'function') window.adminHideAllPages();
        const menu = document.getElementById('adminMenuSection');
        if (menu) menu.style.display = 'none';
        const el = document.getElementById('adminPageGames');
        if (el) el.style.display = 'block';
        status('');
        renderPlatformBar();
        render();
    };

    window.adminGamesSetPlatform = function (id) {
        _platform = id;
        status('');
        renderPlatformBar();
        render();
    };

    window.adminGamesRefresh = function () { status(''); render(); };

    window.adminGamesUpload = async function () {
        const p = cur();
        if (!p.enabled) { status(p.label + ' 尚未开放', true); return; }
        const fileEl = document.getElementById('gamesFile');
        const nameEl = document.getElementById('gamesName');
        const f = fileEl && fileEl.files && fileEl.files[0];
        if (!f) { status('请先选择一个 ' + p.ext + ' 文件', true); return; }
        if (!f.name.toLowerCase().endsWith(p.ext)) { status('只支持 ' + p.ext + ' 文件', true); return; }
        if (f.size > MAX_MB * 1048576) { status('单文件不能超过 ' + MAX_MB + ' MB', true); return; }
        const typed = (nameEl && nameEl.value.trim()) || f.name.replace(new RegExp('\\' + p.ext + '$', 'i'), '');
        const fileName = (typed.replace(/[\\/:*?"<>|]/g, '_') || 'game') + p.ext;
        status('正在上传 ' + fileName + ' …');
        try {
            const buf = await f.arrayBuffer();
            const items = await listDir();
            const exist = items.find(x => x.name === fileName);
            const body = {
                message: 'feat(games): add ' + _platform + '/' + fileName,
                content: bytesToBase64(new Uint8Array(buf))
            };
            if (exist) {
                body.sha = exist.sha;
                body.message = 'chore(games): update ' + _platform + '/' + fileName;
            }
            await api(apiDir() + '/' + encodeURIComponent(fileName), { method: 'PUT', body: JSON.stringify(body) });
            await rebuildIndex(await listDir());
            status('✅ 已上传 ' + fileName + '（' + fmtSize(f.size) + '），手机端下次进入游戏页自动缓存');
            if (fileEl) fileEl.value = '';
            if (nameEl) nameEl.value = '';
            await render();
        } catch (e) {
            status('❌ 上传失败：' + e.message, true);
        }
    };

    window.adminGamesRename = async function (oldName) {
        const ext = cur().ext;
        const oldTitle = String(oldName).replace(/\.nes$/i, '').replace(/\.gba$/i, '');
        const input = prompt('给游戏「' + oldTitle + '」起新名字（不需要填 ' + ext + '）：', oldTitle);
        if (input == null) return;
        const typed = input.trim().replace(/[\\/:*?"<>|]/g, '_');
        if (!typed) { status('名称不能为空', true); return; }
        const newName = typed + ext;
        if (newName === oldName) return;
        status('正在改名 ' + oldName + ' → ' + newName + ' …');
        try {
            const items = await listDir();
            if (items.some(x => x.name === newName)) throw new Error('已存在同名游戏「' + newName + '」，请换一个名字');
            const data = await api(apiDir() + '/' + encodeURIComponent(oldName) + '?ref=' + BRANCH);
            if (!data || !data.sha) throw new Error('读取原文件失败');
            let content = (data.content || '').replace(/\s/g, '');
            if (!content && data.download_url) {
                const resp = await fetch(data.download_url);
                if (!resp.ok) throw new Error('读取原文件二进制失败');
                content = bytesToBase64(new Uint8Array(await resp.arrayBuffer()));
            }
            if (!content) throw new Error('原文件内容为空');
            // GitHub Contents API 无 MOVE：先写新文件，再删旧文件
            await api(apiDir() + '/' + encodeURIComponent(newName), {
                method: 'PUT',
                body: JSON.stringify({ message: 'rename(games): ' + oldName + ' -> ' + newName, content: content })
            });
            await api(apiDir() + '/' + encodeURIComponent(oldName), {
                method: 'DELETE',
                body: JSON.stringify({ message: 'rename(games): remove old ' + oldName, sha: data.sha })
            });
            await rebuildIndex(await listDir());
            status('✅ 已改名为「' + typed + '」，手机端下次联网同步会更新名称');
            await render();
        } catch (e) {
            status('❌ 改名失败：' + e.message, true);
        }
    };

    window.adminGamesDelete = async function (fileName) {
        if (!confirm('确定删除云端游戏「' + String(fileName).replace(/\.nes$/i, '').replace(/\.gba$/i, '') + '」？\n手机端下次联网同步时会一并移除本地缓存。')) return;
        status('正在删除 ' + fileName + ' …');
        try {
            const items = await listDir();
            const f = items.find(x => x.name === fileName);
            if (!f) throw new Error('文件不存在（可能已被删除）');
            await api(apiDir() + '/' + encodeURIComponent(fileName), {
                method: 'DELETE',
                body: JSON.stringify({ message: 'chore(games): remove ' + _platform + '/' + fileName, sha: f.sha })
            });
            await rebuildIndex(await listDir());
            status('✅ 已删除 ' + fileName);
            await render();
        } catch (e) {
            status('❌ 删除失败：' + e.message, true);
        }
    };
})();
