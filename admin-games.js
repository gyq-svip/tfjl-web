// ============================================================
// 🎮 管理员：模拟器游戏库（Gitee tfjl-app-store / games/<system>/）
//   • 上传/删除/改名走 Gitee Contents API（POST 创建 / PUT 更新 / DELETE 删除）
//   • 令牌复用 Gitee 空间管理页保存的 localStorage.TFJL_Gitee_Token，不进代码仓库
//   • 操作后自动重建 games/<system>/index.json，手机端走 Gitee 主域 API 秒读缓存
// ============================================================
(function () {
    'use strict';
    const API = 'https://gitee.com/api/v5';
    const OWNER = 'dragon-soars-across-the-world_0';
    const REPO = 'tfjl-app-store';
    const BRANCH = 'master';
    const MAX_MB = 32;

    const PLATFORMS = [
        { id: 'nes', label: 'NES / FC', ext: '.nes', enabled: true },
        { id: 'gba', label: 'GBA', ext: '.gba', enabled: true }
    ];
    let _platform = 'nes';

    function cur() { return PLATFORMS.find(p => p.id === _platform) || PLATFORMS[0]; }
    function dirPath() { return 'games/' + _platform; }
    function tok() {
        try {
            const el = document.getElementById('giteeToken');
            return (el && el.value.trim())
                || localStorage.getItem('TFJL_Gitee_Token')
                || (typeof window.__tfjlGiteeToken === 'function' ? window.__tfjlGiteeToken() : '');
        } catch (e) { return ''; }
    }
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
            + '" onclick="adminGamesSetPlatform(\'' + p.id + '\')">' + esc(p.label) + '</button>'
        ).join('');
    }

    async function api(pathAndQuery, opts) {
        const o = Object.assign({ method: 'GET' }, opts || {});
        const isRead = String(o.method || 'GET').toUpperCase() === 'GET';
        const t = tok();
        if (!isRead && !t) throw new Error('请先在「🗄 Gitee空间管理」页填写 Gitee 私人令牌（只需填一次）');
        const sep = pathAndQuery.indexOf('?') >= 0 ? '&' : '?';
        const urlOf = withTok => API + pathAndQuery + (withTok && t ? sep + 'access_token=' + encodeURIComponent(t) : '');
        // Gitee 有两种限流：匿名按 IP 403（Rate Limit Exceeded），带令牌高频请求触发 WAF 429。
        // 读操作走双通道自动切换：先带令牌（5000 次/小时），失败再试匿名；写操作必须带令牌。
        const channels = isRead ? [!!t, false] : [true];
        let lastErr = null;
        for (const withTok of channels) {
            const url = urlOf(withTok);
            for (let attempt = 0; attempt < 2; attempt++) {
                let r;
                try {
                    r = await fetch(url, o);
                } catch (e) {
                    const err = new Error('Gitee 暂时拒绝连接（访问频率限制），请稍等 1~2 分钟再试，不要连续点上传');
                    err.isRateLimit = true;
                    lastErr = err;
                    if (attempt < 1) { await new Promise(res => setTimeout(res, 1500)); continue; }
                    break;
                }
                const txt = await r.text();
                let data = null;
                try { data = JSON.parse(txt); } catch (e) { data = txt; }
                if (r.ok) return data;
                const msg = (data && (data.message || (data.messages && data.messages.join('; '))))
                    ? (data.message || data.messages.join('; ')) : ('HTTP ' + r.status + ' ' + txt.slice(0, 120));
                const err = new Error(String(msg).slice(0, 220));
                err.status = r.status;
                if (r.status === 403 || r.status === 429) err.isRateLimit = true;
                lastErr = err;
                if ((r.status === 403 || r.status === 429 || r.status === 500) && attempt < 1) {
                    await new Promise(res => setTimeout(res, r.status === 429 ? 3000 : 800));
                    continue;
                }
                break;
            }
        }
        throw lastErr || new Error('请求失败，请稍后重试');
    }

    function contentsUrl(p) {
        return '/repos/' + OWNER + '/' + REPO + '/contents/' + p.split('/').map(encodeURIComponent).join('/');
    }
    async function listDir() {
        const data = await api(contentsUrl(dirPath()));
        return Array.isArray(data) ? data : [];
    }
    async function getFile(p) { return await api(contentsUrl(p)); }
    async function createFile(p, b64, msg) {
        return await api(contentsUrl(p), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg, content: b64, branch: BRANCH })
        });
    }
    async function updateFile(p, b64, sha, msg) {
        return await api(contentsUrl(p), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg, content: b64, sha: sha, branch: BRANCH })
        });
    }
    async function deleteFile(p, sha, msg) {
        return await api(contentsUrl(p), {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: msg, sha: sha, branch: BRANCH })
        });
    }
    async function putFile(p, b64, msg) {
        // 先直接 POST 创建（省掉每次上传前的 GET，减少一半写令牌请求）；
        // 只有文件已存在（400/409）时才取 sha 走 PUT 更新。
        try { return await createFile(p, b64, msg); }
        catch (e) {
            if (e.status !== 400 && e.status !== 409) throw e;
            const old = await getFile(p);
            if (!old || !old.sha) throw e;
            return updateFile(p, b64, old.sha, msg);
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
    function utf8ToBase64(str) {
        return bytesToBase64(new TextEncoder().encode(str));
    }

    // 操作后重建手机端读取的轻量索引（走 Gitee 主域 API，国内快）
    async function rebuildIndex(items) {
        const ext = cur().ext;
        const roms = items
            .filter(f => f.type === 'file' && f.name.toLowerCase().endsWith(ext))
            .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
            .map(f => ({
                name: f.name.replace(/\.nes$/i, '').replace(/\.gba$/i, ''),
                file: f.name,
                size: Number(f.size) || 0,
                sha: f.sha || '',
                system: _platform
            }));
        const txt = JSON.stringify({ version: 1, system: _platform, updatedAt: Date.now(), items: roms });
        await putFile(dirPath() + '/index.json', utf8ToBase64(txt), 'chore(games): update ' + _platform + ' index');
        return roms;
    }

    let _renderSeq = 0;
    async function render() {
        const box = document.getElementById('gamesList');
        if (!box) return;
        const p = cur();
        const seq = ++_renderSeq;
        box.innerHTML = '<div style="color:#8a96ac;font-size:.78rem;padding:18px;text-align:center;">加载中…</div>';
        try {
            const items = await listDir();
            if (seq !== _renderSeq) return;
            const roms = items.filter(f => f.type === 'file' && f.name.toLowerCase().endsWith(p.ext));
            if (!roms.length) {
                box.innerHTML = '<div style="color:#8a96ac;font-size:.78rem;padding:18px;text-align:center;">云端暂无游戏，上传一个 ' + esc(p.ext) + ' 试试</div>';
                return;
            }
            let h = '<div style="color:#7cfc9b;font-size:.76rem;margin-bottom:8px;">Gitee 云端共 <b>' + roms.length + '</b> 款 · 手机进入游戏页后自动缓存，离线也能玩</div>';
            h += '<table style="width:100%;border-collapse:collapse;font-size:.75rem;">'
                + '<tr style="color:#4ecdc4;"><th style="text-align:left;padding:6px;border-bottom:1px solid rgba(255,255,255,.15);">游戏名称</th><th>体积</th><th>操作</th></tr>';
            roms.forEach((f, idx) => {
                const display = f.name.replace(/\.nes$/i, '').replace(/\.gba$/i, '');
                h += '<tr style="border-bottom:1px solid rgba(255,255,255,.07);">'
                    + '<td style="padding:6px;color:#e8eaf2;">' + esc(display) + '</td>'
                    + '<td id="gamesSize_' + idx + '" style="text-align:center;color:#cfd6e6;">…</td>'
                    + '<td style="text-align:center;white-space:nowrap;">'
                    + '<button class="admin-btn admin-btn-secondary" style="padding:3px 8px;font-size:.72rem;background:#4ecdc4;color:#07231f;margin-right:4px;" onclick="adminGamesRename(' + JSON.stringify(f.name).replace(/"/g, '&quot;') + ')">✏️ 改名</button>'
                    + '<button class="admin-btn admin-btn-secondary" style="padding:3px 8px;font-size:.72rem;background:#ff6b6b;color:#fff;" onclick="adminGamesDelete(' + JSON.stringify(f.name).replace(/"/g, '&quot;') + ')">🗑 删除</button>'
                    + '</td>'
                    + '</tr>';
            });
            h += '</table>';
            box.innerHTML = h;
            // 体积是辅助信息：低频串行补齐（间隔 150ms，最多 25 个），失败留「—」，
            // 绝不因为逐文件 GET 触发限流而让整个游戏列表加载失败。
            (async () => {
                for (let i = 0; i < Math.min(roms.length, 25); i++) {
                    if (seq !== _renderSeq) return;
                    await new Promise(res => setTimeout(res, 150));
                    const cell = document.getElementById('gamesSize_' + i);
                    if (!cell) continue;
                    try {
                        const d = await getFile(dirPath() + '/' + roms[i].name);
                        if (seq === _renderSeq) cell.textContent = fmtSize(d.size || 0);
                    } catch (e) {
                        if (seq === _renderSeq) cell.textContent = '—';
                    }
                }
            })();
        } catch (e) {
            box.innerHTML = '<div style="color:#ff8a80;font-size:.76rem;padding:14px;">加载失败：' + esc(e.message) + '</div>';
            status('加载失败：' + e.message, true);
        }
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
        const fileEl = document.getElementById('gamesFile');
        const nameEl = document.getElementById('gamesName');
        const files = fileEl && fileEl.files ? Array.from(fileEl.files) : [];
        if (!files.length) { status('请先选择 ' + p.ext + ' 文件（支持多选批量上传）', true); return; }

        // 单文件且填写了名称才用自定义名；多选一律用各文件的默认文件名（后续可在列表里改名）
        const typed = nameEl && nameEl.value.trim();
        const useTyped = files.length === 1 && !!typed;
        const used = new Set();
        const queue = [];
        const errs = [];
        for (const f of files) {
            if (!f.name.toLowerCase().endsWith(p.ext)) { errs.push(f.name + '：只支持 ' + p.ext); continue; }
            if (f.size > MAX_MB * 1048576) { errs.push(f.name + '：超过 ' + MAX_MB + ' MB'); continue; }
            const base = (useTyped ? typed : f.name.replace(new RegExp('\\' + p.ext + '$', 'i'), ''))
                .replace(/[\\/:*?"<>|]/g, '_').trim() || 'game';
            let fileName = base + p.ext;
            let n = 2;
            while (used.has(fileName.toLowerCase())) fileName = base + '_' + (n++) + p.ext;
            used.add(fileName.toLowerCase());
            queue.push({ file: f, fileName });
        }
        if (!queue.length) { status('❌ 没有可上传的文件：' + errs.join('；'), true); return; }

        const ok = [];
        let hitRateLimit = false;
        for (let i = 0; i < queue.length; i++) {
            if (hitRateLimit) break;
            if (i > 0) await new Promise(res => setTimeout(res, 1200)); // 批内节流，避免打满 Gitee 频率限制
            const item = queue[i];
            const full = dirPath() + '/' + item.fileName;
            status('正在上传到 Gitee（' + (i + 1) + '/' + queue.length + '）：' + item.fileName + '（' + fmtSize(item.file.size) + '）…');
            try {
                const buf = await item.file.arrayBuffer();
                await putFile(full, bytesToBase64(new Uint8Array(buf)), 'feat(games): add ' + full);
                ok.push(item.fileName);
            } catch (e) {
                errs.push(item.fileName + '：' + e.message);
                if (e.isRateLimit) { hitRateLimit = true; break; } // 已被限流就停止整批，别越撞越久
            }
        }
        // 批量上传只在全部结束后重建一次索引，避免重复写 index.json
        if (ok.length) {
            try { await rebuildIndex(await listDir()); }
            catch (e) { errs.push('索引更新失败：' + e.message); }
        }
        const okText = ok.length > 5 ? ok.slice(0, 5).join('、') + ' 等 ' + ok.length + ' 个' : ok.join('、');
        const msg = (ok.length ? '✅ 已上传 ' + ok.length + ' 个游戏：' + okText : '❌ 上传失败')
            + (errs.length ? '｜⚠️ ' + errs.join('；') : '｜手机端下次进入游戏页自动缓存');
        status(msg, ok.length === 0);
        if (fileEl) fileEl.value = '';
        if (nameEl) nameEl.value = '';
        await render();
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
        const oldFull = dirPath() + '/' + oldName, newFull = dirPath() + '/' + newName;
        status('正在改名 ' + oldName + ' → ' + newName + ' …');
        try {
            const items = await listDir();
            if (items.some(x => x.name === newName)) throw new Error('已存在同名游戏「' + newName + '」，请换一个名字');
            const d = await getFile(oldFull);
            if (!d || !d.sha) throw new Error('读取原文件失败');
            let b64 = (d.content || '').replace(/\s/g, '');
            if (!b64 && d.download_url) {
                const resp = await fetch(d.download_url);
                if (!resp.ok) throw new Error('读取原文件二进制失败');
                const bb = new Uint8Array(await resp.arrayBuffer());
                let bin = '';
                for (let i = 0; i < bb.length; i += 0x8000) bin += String.fromCharCode.apply(null, bb.subarray(i, i + 0x8000));
                b64 = btoa(bin);
            }
            if (!b64) throw new Error('原文件内容为空');
            await createFile(newFull, b64, 'rename(games): ' + oldName + ' -> ' + newName);
            await deleteFile(oldFull, d.sha, 'rename(games): remove old ' + oldName);
            await rebuildIndex(await listDir());
            status('✅ 已改名为「' + typed + '」，手机端下次联网同步会更新名称');
            await render();
        } catch (e) {
            status('❌ 改名失败：' + e.message, true);
        }
    };

    window.adminGamesDelete = async function (fileName) {
        if (!confirm('确定删除 Gitee 云端游戏「' + String(fileName).replace(/\.nes$/i, '').replace(/\.gba$/i, '') + '」？\n手机端下次联网同步时会一并移除本地缓存。')) return;
        const full = dirPath() + '/' + fileName;
        status('正在删除 ' + fileName + ' …');
        try {
            const d = await getFile(full);
            if (!d || !d.sha) throw new Error('文件不存在（可能已被删除）');
            await deleteFile(full, d.sha, 'chore(games): remove ' + full);
            await rebuildIndex(await listDir());
            status('✅ 已删除 ' + fileName);
            await render();
        } catch (e) {
            status('❌ 删除失败：' + e.message, true);
        }
    };
})();
