// ============================================================
// 🔐 个人加密阵容同步（Web / PC 端）v1  2026-12-06
//   数据：全量 localStorage 快照（排除 token / 图片 / 临时缓存）
//   加密：PBKDF2-HMAC-SHA256 派生密钥 + HMAC 流加密 + HMAC 校验（两端同算法）
//   存储：专用 Secret Gist，文件名由密码 SHA-256 派生（昵称不参与匹配）
// ============================================================
(function () {
    'use strict';
    const SYNC_GIST = 'c2f94e81f3077b63f6fd386fd2040133';
    const PRE = 'tfjl_priv_';
    const META_FILE = 'sync_index.json';
    // 清理策略：上传后 15 分钟内没被手机绑定 = 死数据（可清理）；180天无任何活动 = 长期不用
    const STALE_UNBOUND_MS = 15 * 60 * 1000;
    const STALE_INACTIVE_DAYS = 180;
    const enc = new TextEncoder(), dec = new TextDecoder();

    // 不参与同步：凭证、缓存、图片、纯临时状态
    const SKIP_RE = /^(gistToken|tfjl_admin|TFJL_Admin_SavedPwd|TFJL_LoggedIn|TFJL_Device_ID|tfjl_device_id|TFJL_HasSetNick|tfjl_gist_backup_last_ts|tfjl_copy_log|TFJL_Sync|TFJL_Pending_Sync|TDJL_.*cache|.*_cache|.*Cache|TFJL_LoginLog|TFJL_ApiUsageHistory|DIAG_HEARTBEAT_KEY|tdjl_diag_log|TFJL_ShareBgData|TFJL_ShareHomeQr)$/i;
    const SKIP_IMAGE = /^(data:image|\.png|\.jpg|\.jpeg|\.webp|\.gif|\.svg|blob:|file:)/i;

    // 密码强度校验（Web/App 两端必须一致）
    const WEAK_PWDS = /^(12345678|123456789|password|qwerty|abc12345|11111111|00000000|admin123|iloveyou|66666666|88888888)$/i;
    function checkPwd(p) {
        if (!p || p.length < 8) return { ok: false, msg: '密码至少 8 位' };
        if (!/[a-zA-Z]/.test(p) || !/[0-9]/.test(p)) return { ok: false, msg: '必须同时包含字母和数字' };
        if (WEAK_PWDS.test(p)) return { ok: false, msg: '这个密码太常见，换一个' };
        let score = 0;
        if (p.length >= 12) score += 1;
        if (/[^a-zA-Z0-9]/.test(p)) score += 1;
        if (/[a-z]/.test(p) && /[A-Z]/.test(p)) score += 1;
        if (/(.)\1{2,}/.test(p)) score -= 1;   // 连续重复字符
        return { ok: true, score: Math.max(0, Math.min(3, score)), label: ['合格', '较好', '很强'][Math.max(0, Math.min(2, score))] };
    }
    function b64u(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
    function unb64u(s) { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }
    function xor(a, b) { const o = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] ^ b[i]; return o; }

    async function importKey(raw, usage) { return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, usage); }
    async function hmac(keyBytes, data) {
        const k = await importKey(keyBytes, ['sign']);
        return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
    }
    async function derive(pwd, salt) {
        const base = await crypto.subtle.importKey('raw', enc.encode(pwd), 'PBKDF2', false, ['deriveBits']);
        const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt, iterations: 120000, hash: 'SHA-256' }, base, 256);
        const root = new Uint8Array(bits);
        return { enc: await hmac(root, enc.encode('tfjl-enc-v1')), mac: await hmac(root, enc.encode('tfjl-mac-v1')) };
    }
    async function fileName(pwd) {
        const d = await crypto.subtle.digest('SHA-256', enc.encode('tfjl-file-' + pwd));
        return PRE + Array.from(new Uint8Array(d)).slice(0, 12).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('') + '.json';
    }

    async function gzipBytes(bytes) {
        if (typeof CompressionStream === 'undefined') return null;
        try {
            const cs = new CompressionStream('gzip');
            const stream = new Blob([bytes]).stream().pipeThrough(cs);
            return new Uint8Array(await new Response(stream).arrayBuffer());
        } catch (e) { return null; }
    }
    async function gunzipBytes(bytes) {
        const ds = new DecompressionStream('gzip');
        const stream = new Blob([bytes]).stream().pipeThrough(ds);
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    async function encrypt(plainObj, pwd) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const keys = await derive(pwd, salt);
        let data = enc.encode(JSON.stringify(plainObj));
        let zipped = false;
        const gz = await gzipBytes(data);
        if (gz && gz.length < data.length) { data = gz; zipped = true; }
        const blocks = Math.ceil(data.length / 32);
        const out = new Uint8Array(data.length);
        for (let b = 0; b < blocks; b++) {
            const ctr = new Uint8Array(4); const v = b; ctr[0] = v >>> 24; ctr[1] = v >>> 16 & 255; ctr[2] = v >>> 8 & 255; ctr[3] = v & 255;
            const ks = await hmac(keys.enc, new Uint8Array([...salt, ...ctr]));
            const from = b * 32, to = Math.min(from + 32, data.length);
            const part = xor(data.slice(from, to), ks.slice(0, to - from));
            out.set(part, from);
        }
        const tag = (await hmac(keys.mac, new Uint8Array([...salt, ...out]))).slice(0, 16);
        return { v: 1, alg: 'hmac-stream-v1', zip: zipped ? 1 : 0, salt: b64u(salt), ct: b64u(out), tag: b64u(tag) };
    }

    async function decrypt(env, pwd) {
        if (!env || env.v !== 1 || env.alg !== 'hmac-stream-v1') throw new Error('不支持的加密格式');
        const salt = unb64u(env.salt), ct = unb64u(env.ct), tag = unb64u(env.tag);
        const keys = await derive(pwd, salt);
        const tag2 = (await hmac(keys.mac, new Uint8Array([...salt, ...ct]))).slice(0, 16);
        if (tag.length !== tag2.length || tag.some(function (b, i) { return b !== tag2[i]; })) throw new Error('密码错误或数据被篡改');
        const blocks = Math.ceil(ct.length / 32); const out = new Uint8Array(ct.length);
        for (let b = 0; b < blocks; b++) {
            const ctr = new Uint8Array(4); const v = b; ctr[0] = v >>> 24; ctr[1] = v >>> 16 & 255; ctr[2] = v >>> 8 & 255; ctr[3] = v & 255;
            const ks = await hmac(keys.enc, new Uint8Array([...salt, ...ctr]));
            const from = b * 32, to = Math.min(from + 32, ct.length);
            out.set(xor(ct.slice(from, to), ks.slice(0, to - from)), from);
        }
        const plain = env.zip === 1 ? await gunzipBytes(out) : out;
        return JSON.parse(dec.decode(plain));
    }

    // 供弹窗预览：只同步主页项目本体，图库设置一律不打包
    function preview() {
        return { total: 0, rows: [] };
    }

    // IndexedDB：只同步主页项目（TFJLProjectsDB）
    // 🔴 2026-12-06 用户明确：精选阵容是管理员云端共享的，不进个人同步
    function idbAll(dbName, store) {
        return new Promise(function (res) {
            try {
                // 🔴 不指定版本！TFJLProjectsDB 实际是 v2，写死 1 会 VersionError 直接读不到项目
                const r = indexedDB.open(dbName);
                r.onupgradeneeded = function (e) {
                    try { if (!e.target.result.objectStoreNames.contains(store)) e.target.result.createObjectStore(store); } catch (x) {}
                };
                r.onsuccess = function () {
                    const db = r.result;
                    try {
                        if (!db.objectStoreNames.contains(store)) { res([]); return; }
                        const tx = db.transaction([store], 'readonly');
                        const q = tx.objectStore(store).getAll();
                        q.onsuccess = function () { res(q.result || []); };
                        q.onerror = function () { res([]); };
                    } catch (e) { res([]); }
                };
                r.onerror = function () { res([]); };
            } catch (e) { res([]); }
        });
    }
    // 🔴 把云端项目写回 IndexedDB（keyPath=name）。保留本地同名项目的参考图——云端是剔图备份，不能冲掉本地图片。
    function idbReplaceProjects(projects) {
        return new Promise(function (resolve) {
            try {
                const r = indexedDB.open('TFJLProjectsDB');
                r.onupgradeneeded = function (e) {
                    try { if (!e.target.result.objectStoreNames.contains('projects')) e.target.result.createObjectStore('projects', { keyPath: 'name' }); } catch (x) {}
                };
                r.onsuccess = function () {
                    const db = r.result;
                    try {
                        if (!db.objectStoreNames.contains('projects')) { resolve(false); return; }
                        const tx = db.transaction(['projects'], 'readwrite');
                        const store = tx.objectStore('projects');
                        // 先读本地已有项目，提取参考图字段（按 name 索引）
                        const all = store.getAll();
                        all.onsuccess = function () {
                            const oldByName = {};
                            (all.result || []).forEach(function (p) {
                                if (p && p.name) oldByName[p.name] = p;
                            });
                            const hasImages = function (p) {
                                if (!p) return false;
                                if (p.referenceImages && Object.keys(p.referenceImages).length) return true;
                                return (p.txtFiles || []).some(function (f) { return f && /data:image|base64/i.test(f.content || ''); });
                            };
                            // 清空后写入云端项目；同名且本地有参考图的，把图片字段并回去
                            // 🔴 2026-12-08：手机端项目只有 myHandCards[].placed，PC上阵靠 myPlacedCards[].slot。
                            //    若缺 myPlacedCards，从手牌 placed 生成，否则上阵槽全空。
                            function ensurePlaced(p) {
                                if (!p) return;
                                [['myHandCards','myPlacedCards'],['teammateHandCards','teammatePlacedCards']].forEach(function (pair) {
                                    const hand = p[pair[0]];
                                    if (!Array.isArray(hand)) return;
                                    // 🔴 手牌的 placed 是权威(手机改上阵就是改它)。只要手牌里有带 placed 的卡，
                                    //    就从手牌重建 placedCards——不能只看 placedCards 空不空(可能残缺但非空)。
                                    const onField = hand.filter(function (c) { return c && c.placed && c.placed !== 'null' && c.placed !== 'undefined'; });
                                    if (onField.length === 0) return;
                                    const oldPlaced = Array.isArray(p[pair[1]]) ? p[pair[1]] : [];
                                    const rebuilt = onField.map(function (c) {
                                        // 保留旧 placedCards 里的额外字段(如 fused/skin 等)，按 id 匹配
                                        const oldc = oldPlaced.find(function (o) { return o && String(o.id) === String(c.id); }) || {};
                                        return Object.assign({}, oldc, { id: c.id, name: c.name, slot: c.placed,
                                            isEngineering: !!c.isEngineering, profession: c.profession || oldc.profession || '' });
                                    });
                                    p[pair[1]] = rebuilt;
                                });
                            }
                            store.clear();
                            projects.forEach(function (p) {
                                if (!p || !p.name) return;
                                const old = oldByName[p.name];
                                if (hasImages(old)) {
                                    if (old.referenceImages) p.referenceImages = old.referenceImages;
                                    if (old.txtFiles) {
                                        const oldTxt = {};
                                        old.txtFiles.forEach(function (f) { oldTxt[f.name] = f; });
                                        p.txtFiles = (p.txtFiles || []).map(function (f) {
                                            const o = oldTxt[f.name];
                                            return (o && /data:image|base64/i.test(o.content || '')) ? Object.assign({}, f, { content: o.content }) : f;
                                        });
                                    }
                                }
                                ensurePlaced(p);
                                store.put(p);
                            });
                        };
                        tx.oncomplete = function () { resolve(true); };
                        tx.onerror = function () { resolve(false); };
                    } catch (e) { resolve(false); }
                };
                r.onerror = function () { resolve(false); };
            } catch (e) { resolve(false); }
        });
    }
    function stripImages(obj) {
        if (Array.isArray(obj)) return obj.map(stripImages);
        if (obj && typeof obj === 'object') {
            const o = {};
            Object.keys(obj).forEach(function (k) {
                if (/referenceImages|img|image|base64|dataUrl/i.test(k)) return;
                // 🔴 txtFiles[].content 是一段JSON文本：项目导出会把参考图base64塞进去，必须先解析清洗再写回
                if (k === 'content' && typeof obj[k] === 'string' && obj[k].trim().startsWith('{')) {
                    try {
                        const inner = JSON.parse(obj[k]);
                        o[k] = JSON.stringify(stripImages(inner));
                        return;
                    } catch (e) { /* 非合法JSON，走下面的字符串兜底 */ }
                }
                o[k] = stripImages(obj[k]);
            });
            return o;
        }
        if (typeof obj === 'string') {
            // 兜底：字符串里嵌的 data:image base64（哪怕整体是文本也剔除）
            if (/^data:image|^blob:|^file:/i.test(obj.slice(0, 40))) return '';
            if (obj.indexOf('data:image') >= 0) {
                return obj.replace(/data:(?:image|application)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi, '');
            }
        }
        return obj;
    }
    // 🔴 体积防护：单个脚本(txtFiles[].content)上限，超限跳过该脚本（不截断，避免破坏正常数据）
    const MAX_SCRIPT_CHARS = 200 * 1024;   // 200KB 字符，正常脚本几KB，足够
    const oversizedScripts = [];           // 被跳过的脚本，上传完提示用户
    function clampProjectSize(p) {
        if (!p || !Array.isArray(p.txtFiles)) return p;
        p.txtFiles = p.txtFiles.filter(function (f) {
            if (!f || typeof f.content !== 'string') return true;
            // 二次兜底：任何残留的 data:image base64 全部清掉（清完可能就正常了）
            if (f.content.indexOf('data:') >= 0) {
                f.content = f.content.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi, '');
            }
            if (f.content.length > MAX_SCRIPT_CHARS) {
                oversizedScripts.push((p.name || '未命名项目') + ' / ' + (f.name || '脚本'));
                return false;   // 整个脚本跳过：宁可不传，也不传坏数据
            }
            return true;
        });
        return p;
    }
    async function lineupSnapshot() {
        const out = { projects: [] };
        oversizedScripts.length = 0;
        try {
            const ps = await idbAll('TFJLProjectsDB', 'projects');
            out.projects = ps.map(function (p) { return clampProjectSize(stripImages(p)); });   // 🔴 剔图+体积钳制
        } catch (e) {}
        return out;
    }

    // 🔍 体积明细：找出到底是哪些字段把快照撑大（用户可自己核对）
    async function previewSizes() {
        const rows = [];
        try {
            const ps = await idbAll('TFJLProjectsDB', 'projects');
            const clean = ps.map(stripImages);   // 与上传一致：先剔除参考图再统计
            rows.push({ name: '主页本地项目(' + ps.length + '个,已排除参考图)', size: JSON.stringify(clean).length });
            let txtBytes = 0, txtCount = 0, noteBytes = 0;
            clean.forEach(function (p) {
                if (!p || typeof p !== 'object') return;
                const fs = p.txtFiles || [];
                fs.forEach(function (f) { txtCount++; txtBytes += ((f && f.content) || '').length; });
                noteBytes += ((p.notepad || '') + (p.myDeckInfo || '') + (p.teammateDeckInfo || '')).length;
            });
            if (txtBytes) rows.push({ name: '项目内脚本附件(' + txtCount + '个,仅项目自带)', size: txtBytes });
            if (noteBytes) rows.push({ name: '项目内记事本/卡组文字', size: noteBytes });
        } catch (e) {}
        rows.sort(function (a, b) { return b.size - a.size; });
        return rows.slice(0, 10);
    }

    // 主页本地项目按分类统计（精选不进个人同步）
    async function projectCategories() {
        const m = {};
        try {
            const ps = await idbAll('TFJLProjectsDB', 'projects');
            ps.forEach(function (p) {
                if (!p || typeof p !== 'object') return;
                const c = (p.category || '未分类').toString();
                m[c] = (m[c] || 0) + 1;
            });
        } catch (e) {}
        return m;
    }

    // 🔴 2026-12-07 最终定稿：主页本地信息 1:1 备份，但不含参考图（太大拉不动）
    function snapshot() {
        const out = {}; let n = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i) || '';
            if (!k || SKIP_RE.test(k) || SKIP_IMAGE.test(k)) continue;
            const v = localStorage.getItem(k) || '';
            if (v.length > 300000 || SKIP_IMAGE.test(v.slice(0, 80))) continue;
            out[k] = v; n++;
        }
        return { v: 1, ts: Date.now(), app: 'tfjl-web', keys: n, data: out };
    }

    async function gistHeaders() {
        const tok = (typeof getGistToken === 'function') ? getGistToken() : '';
        if (!tok) throw new Error('请先在设置里配置 Gist Token');
        return { 'Accept': 'application/vnd.github+json', 'Authorization': 'token ' + tok, 'Content-Type': 'application/json' };
    }
    async function gistGet(name) {
        // 🔴 只读 raw 直链：GitHub API 会返回整个 gist（含 3MB 加密文件），国内常被截断到一半
        const urls = [
            'https://gist.githubusercontent.com/gyq-svip/' + SYNC_GIST + '/raw/' + name,
            'https://gist.githubusercontent.com/raw/' + SYNC_GIST + '/' + name
        ];
        for (var i = 0; i < urls.length; i++) {
            try {
                const r = await fetch(urls[i] + '?x=' + Date.now(), { cache: 'no-store', headers: { 'User-Agent': 'TFJL-Sync' } });
                if (r.ok) { const t = await r.text(); if (t && t.length) return t; }
            } catch (e) {}
        }
        return null;
    }
    async function gistPut(name, content, prog, idx, total) {
        const files = {}; files[name] = { content: content };
        const headers = await gistHeaders();
        // 🔴 403 多为 GitHub 限流（rate limit），等待后重试；不是文件大小问题（1MB只是API读取返回上限）
        for (var attempt = 0; attempt < 3; attempt++) {
            const r = await fetch('https://api.github.com/gists/' + SYNC_GIST, { method: 'PATCH', headers: headers, body: JSON.stringify({ files: files }) });
            if (r.ok) return true;
            if (r.status === 403 && attempt < 2) {
                try { prog && prog('GitHub 请求较频繁，稍等自动重试（配额未用完）…', total ? idx / total : 0); } catch (e) {}
                await new Promise(function (res) { setTimeout(res, 3000 * (attempt + 1)); });
                continue;
            }
            let detail = '';
            try { const j = await r.json(); detail = j.message || ''; } catch (e) {}
            throw new Error('上传云端失败 HTTP ' + r.status + (detail ? '：' + detail : ''));
        }
        return false;
    }
    async function gistPatch(files) {
        const r = await fetch('https://api.github.com/gists/' + SYNC_GIST, { method: 'PATCH', headers: await gistHeaders(), body: JSON.stringify({ files: files }) });
        if (!r.ok) throw new Error('写入云端索引失败 HTTP ' + r.status);
        // 不解析响应体：PATCH 返回整个 gist（含 3MB 文件），国内常被截断
        return true;
    }
    // 🔴 批量写 + 403/429 次要限流退避重试（限流是"请求太频繁"，非配额耗尽）
    async function gistPatchRetry(files, prog, pct) {
        const headers = await gistHeaders();
        for (var attempt = 0; attempt < 5; attempt++) {
            const r = await fetch('https://api.github.com/gists/' + SYNC_GIST, { method: 'PATCH', headers: headers, body: JSON.stringify({ files: files }) });
            if (r.ok) return true;
            if ((r.status === 403 || r.status === 429) && attempt < 4) {
                const wait = 2000 * (attempt + 1);
                try { prog && prog('GitHub 请求较频繁，' + (wait / 1000) + ' 秒后自动继续（配额未用完，稍等即可）…', pct); } catch (e) {}
                await new Promise(function (res) { setTimeout(res, wait); });
                continue;
            }
            let detail = '';
            try { const j = await r.json(); detail = j.message || ''; } catch (e) {}
            throw new Error('写入云端失败 HTTP ' + r.status + (detail ? '：' + detail : ''));
        }
        return false;
    }
    async function metaLoad() {
        try {
            const t = await gistGet(META_FILE);
            const j = t ? JSON.parse(t) : null;
            return (j && typeof j === 'object') ? j : { v: 1, items: {} };
        } catch (e) { return { v: 1, items: {} }; }
    }
    async function metaTouch(name, action, size) {
        try {
            const m = await metaLoad(); m.items = m.items || {};
            const it = m.items[name] || { first: Date.now(), bound: false };
            it.lastSeen = Date.now();
            if (action === 'upload') { it.lastUpload = it.lastSeen; it.size = size || 0; }
            if (action === 'pull') { it.lastPull = it.lastSeen; it.bound = true; }
            m.items[name] = it;
            const files = {}; files[META_FILE] = { content: JSON.stringify(m, null, 2) };
            await gistPatch(files);
        } catch (e) { console.warn('[TFJL_SYNC] metaTouch failed:', e); }
    }

    window.TFJL_SYNC = {
        preview: preview,
        previewSizes: previewSizes,
        previewProjects: projectCategories,
        checkPwd: checkPwd,
        bind(pwd) { try { localStorage.setItem('TFJL_Sync_Pwd', pwd); return true; } catch (e) { return false; } },
        boundPwd() { try { return localStorage.getItem('TFJL_Sync_Pwd') || ''; } catch (e) { return ''; } },
        async autoPull() {
            const pwd = this.boundPwd();
            if (!pwd) return null;
            try { return await this.apply(pwd, true); } catch (e) { console.warn('[TFJL_SYNC] autoPull failed:', e); return null; }
        },
        async upload(pwd, opts, onProgress) {
            const chk = checkPwd(pwd); if (!chk.ok) throw new Error(chk.msg);
            const prog = onProgress || function () {};
            const snap = snapshot();
            const line = await lineupSnapshot();   // 🔴 只同步主页项目（精选是云端共享，不进个人同步）
            if ((opts && opts.images) && window.__tfjlChariot) snap.chariot = window.__tfjlChariot;
            const base = await fileName(pwd);          // tfjl_priv_<hash>.json
            const stem = base.replace(/\.json$/, '');  // tfjl_priv_<hash>
            snap.syncFile = stem;   // 🔴 让界面显示本次用的密码指纹，避免密码记混传错份
            const projects = (line.projects || []).map(stripImages);
            const total = projects.length;
            let bytes = 0;

            // 🔴 2026-12-08 增量上传：读云端现有manifest，保留已有file名(尤其手机时间戳编号)，
            //    只传新增/改动项目；首次(无manifest)才全量顺序编号。避免每次全量把手机追加的冲掉。
            let oldManifest = null;
            try {
                const oldTxt = await gistGet(base);
                if (oldTxt) {
                    const oe = JSON.parse(oldTxt);
                    const od = await decrypt(oe, pwd);
                    if (od && od.v === 2 && Array.isArray(od.projects)) oldManifest = od;
                }
            } catch (e) { console.warn('[TFJL_SYNC] 读旧manifest失败，按首次全量处理:', e); }

            // 简单内容hash（项目JSON），用于判断改动
            function _hash(s) {
                let h = 5381;
                for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
                return (h >>> 0).toString(16);
            }
            // 云端 name -> 旧条目（保留file名）
            const oldByName = {};
            if (oldManifest) oldManifest.projects.forEach(function (x) { if (x && x.name) oldByName[x.name] = x; });

            const manifest = { v: 2, ts: Date.now(), settings: snap, projects: [] };
            const BATCH = 20;
            const pending = {};
            let pendingCount = 0, changed = 0, kept = 0;
            const usedFiles = {};
            for (var i = 0; i < total; i++) {
                const p = projects[i];
                const pname = (p && p.name) || '';
                const content = JSON.stringify(p);
                const h = _hash(content);
                const old = oldByName[pname];
                let pnameFile;
                // 云端已有同名项目：保留它的file名（关键——手机时间戳编号不被冲掉）
                if (old && old.file && !usedFiles[old.file]) {
                    pnameFile = old.file;
                    usedFiles[old.file] = 1;
                    if (old.hash === h) {
                        kept++;  // 内容没变，跳过上传
                        manifest.projects.push({ i: manifest.projects.length, file: pnameFile, size: old.size || content.length,
                            hash: h, name: pname, category: (p && p.category) || '' });
                        continue;
                    }
                } else {
                    // 新增项目：首次用顺序编号，之后用时间戳避免与手机端冲突
                    pnameFile = (oldManifest ? stem + '_p' + Date.now() + '_' + i : stem + '_p' + String(i).padStart(4, '0')) + '.json';
                }
                const penc = await encrypt({ v: 1, project: p }, pwd);
                const pcontent = JSON.stringify(penc);
                pending[pnameFile] = { content: pcontent };
                pendingCount++;
                bytes += pcontent.length;
                changed++;
                manifest.projects.push({ i: manifest.projects.length, file: pnameFile, size: pcontent.length,
                    hash: h, name: pname, category: (p && p.category) || '' });
                if (pendingCount >= BATCH) {
                    prog('正在上传 ' + (changed) + ' 个改动项目（共 ' + total + '）…', changed / Math.max(total, 1));
                    await gistPatchRetry(pending, prog, changed / Math.max(total, 1));
                    Object.keys(pending).forEach(function (k) { delete pending[k]; });
                    pendingCount = 0;
                }
            }
            if (pendingCount > 0) await gistPatchRetry(pending, prog, 1);
            prog('增量上传完成：改动 ' + changed + ' 个 · 未变 ' + kept + ' 个', 1);
            // manifest（小）：设置 + 项目清单，API 一次拿到不截断
            const menv = await encrypt(manifest, pwd);
            const mcontent = JSON.stringify(menv);
            const mf = {}; mf[base] = { content: mcontent };
            await gistPatchRetry(mf, prog, 1);
            bytes += mcontent.length;

            // 🔴 清理云端残留的项目文件：删掉的项目/旧备份不会永远占空间拖慢同步
            try {
                const keep = new Set(manifest.projects.map(function (x) { return x.file; }));
                const gistInfo = await fetch('https://api.github.com/gists/' + SYNC_GIST, { headers: await gistHeaders() });
                if (gistInfo.ok) {
                    const gj = await gistInfo.json();
                    const stale = Object.keys(gj.files || {}).filter(function (n) {
                        // 🔴 匹配所有 _p 项目文件（顺序编号_p0000 / 时间戳_p1796... / 时间戳+序号_p1796..._3）
                        return /^tfjl_priv_[0-9a-f]{24}_p[\d_]+\.json$/.test(n) && n.indexOf(stem) === 0 && !keep.has(n);
                    });
                    // 分批删（每批20个，GitHub PATCH 限制），清掉所有本项目前缀的残留
                    for (var d = 0; d < stale.length; d += 20) {
                        const del = {};
                        stale.slice(d, d + 20).forEach(function (n) { del[n] = null; });
                        await gistPatchRetry(del, prog, 1);
                    }
                    if (stale.length) console.log('[TFJL_SYNC] 已清理云端残留项目文件 ' + stale.length + ' 个');
                }
            } catch (e) { console.warn('[TFJL_SYNC] 清理残留失败（不影响本次上传）:', e); }
            await metaTouch(base, 'upload', bytes);
            snap.lineups = { projects: projects };
            snap.bytes = bytes;
            snap.skippedScripts = oversizedScripts.slice();   // 🔴 超额跳过的脚本，供界面提示
            prog(oversizedScripts.length
                ? '上传完成：' + total + ' 个项目（跳过 ' + oversizedScripts.length + ' 个超大脚本）'
                : '上传完成：' + total + ' 个项目', 1);
            return snap;
        },
        async download(pwd, onProgress) {
            const chk = checkPwd(pwd); if (!chk.ok) throw new Error(chk.msg);
            const prog = onProgress || function () {};
            const name = await fileName(pwd);
            const txt = await gistGet(name);
            if (!txt) throw new Error('没有找到该密码对应的云端数据');
            const head = JSON.parse(txt);
            // 🔴 新格式 v2：manifest + 每项目一文件
            if (head && head.alg === 'hmac-stream-v1') {
                const m = await decrypt(head, pwd);
                if (m && m.v === 2 && Array.isArray(m.projects)) {
                    const out = m.settings || { v: 1, data: {} };
                    const projects = [];
                    const total = m.projects.length;
                    // 🔴 2026-12-08 并发下载：原串行逐个拉101个太慢；并发6个提速数倍，保序
                    const CONC = 6;
                    for (var s = 0; s < total; s += CONC) {
                        const batch = m.projects.slice(s, s + CONC);
                        const got = await Promise.all(batch.map(async function (mp) {
                            try {
                                const pt = await gistGet(mp.file);
                                if (pt) {
                                    const pe = await decrypt(JSON.parse(pt), pwd);
                                    if (pe && pe.project) return pe.project;
                                }
                            } catch (e) {}
                            return null;
                        }));
                        got.forEach(function (p) { if (p) projects.push(p); });
                        const doneN = Math.min(s + CONC, total);
                        prog('正在下载 ' + doneN + '/' + total + ' 个项目（' + Math.round(doneN * 100 / total) + '%）…', doneN / total);
                    }
                    out.lineups = { projects: projects };
                    await metaTouch(name, 'pull', txt.length);
                    return out;
                }
                // 旧格式 v1：单文件快照
                const snap = await decrypt(head, pwd);
                if (!snap || snap.v !== 1 || !snap.data) throw new Error('云端数据格式不正确');
                await metaTouch(name, 'pull', txt.length);
                return snap;
            }
            throw new Error('云端数据格式不正确');
        },
        async apply(pwd, replace, onProgress) {
            const snap = await this.download(pwd, onProgress);
            let n = 0;
            Object.keys(snap.data).forEach(function (k) {
                if (SKIP_RE.test(k) || SKIP_IMAGE.test(k)) return;
                localStorage.setItem(k, snap.data[k]); n++;
            });
            // 🔴 2026-12-08 修复「下载覆盖没成功」：项目在IndexedDB，之前只写localStorage没写项目库
            let projN = 0;
            const lineups = snap.lineups;
            const projs = lineups && Array.isArray(lineups.projects) ? lineups.projects : [];
            if (projs.length) {
                try {
                    const ok = await idbReplaceProjects(projs);
                    if (ok) projN = projs.length;
                } catch (e) { console.warn('[同步] 写回项目库失败:', e); }
            }
            return { snap: snap, applied: n, projects: projN };
        }
    };

    window.tfjlOpenPrivateSync = function () {
        let box = document.getElementById('tfjlPrivSyncBox');
        if (box) { box.style.display = 'flex'; return; }
        box = document.createElement('div');
        box.id = 'tfjlPrivSyncBox';
        box.style.cssText = 'position:fixed;inset:0;z-index:100060;background:rgba(4,6,14,.92);display:flex;align-items:center;justify-content:center;padding:18px;';
        box.innerHTML = '<div style="background:#161a2c;border:1px solid rgba(124,252,155,.4);border-radius:14px;padding:18px;width:100%;max-width:460px;color:#e8eaf2;">'
            + '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;"><b style="color:#7cfc9b;">🔐 个人加密同步</b><span onclick="document.getElementById(\'tfjlPrivSyncBox\').style.display=\'none\'" style="cursor:pointer;color:#ff8a80;font-size:1.3rem;">×</span></div>'
            + '<div style="font-size:.76rem;color:#8a96ac;line-height:1.7;margin-bottom:10px;"><b style="color:#ffd54f;">上传=主页「本地项目栏」全部项目 1:1 备份</b>（卡组/皮肤/融合/战车/记事本/脚本附件 + 主页本地设置）。<b>不含参考图</b>（太大拉不动）、图库设置、精选（云端共享）。手机端工具页输同一密码同步后，主页选「🔐云端」查看；昵称不同不影响。</div>'
            + '<div style="background:rgba(255,138,128,.14);border:2px solid #ff5252;border-radius:10px;padding:11px 12px;margin:8px 0 12px;color:#ffd6d6;font-size:.82rem;line-height:1.7;">'
            + '<b style="color:#ff5252;font-size:.92rem;">🚨 密码即唯一钥匙 · 端到端加密 · 无法找回</b><br>'
            + '密码不会被上传，连开发者也无法找回。<br>'
            + '<b style="color:#fff;">忘记密码 = 云端数据永久无法解密，任何人（包括我们自己）都救不回来！</b><br>'
            + '请先把密码记在安全的地方（密码管理器/纸质备份），再点上传。'
            + '</div>'
            + '<details id="tfjlPrivPreviewBox" style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:8px 10px;margin-bottom:10px;">'
            + '<summary style="cursor:pointer;color:#ffd54f;font-size:.78rem;font-weight:700;">📋 本次上传的分类（点击展开/收起）</summary>'
            + '<div id="tfjlPrivPreview" style="font-size:.72rem;color:#cfd6e6;line-height:1.7;margin-top:7px;"></div>'
            + '<button onclick="document.getElementById(\'tfjlPrivPreviewBox\').open=false" style="margin-top:6px;padding:3px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#8a96ac;cursor:pointer;font-size:.7rem;">收起</button>'
            + '</details>'
            + '<div style="display:flex;align-items:center;gap:6px;">'
            + '<input id="tfjlPrivPwd" type="password" autocomplete="off" placeholder="设置同步密码（至少8位，字母+数字）" oninput="tfjlPrivPwdCheck()" style="flex:1;min-width:0;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.35);color:#fff;font-size:.9rem;">'
            + '<button id="tfjlPrivEye" type="button" title="显示/隐藏密码" onclick="(function(){var e=document.getElementById(\'tfjlPrivPwd\');var b=document.getElementById(\'tfjlPrivEye\');var show=e.type===\'password\';e.type=show?\'text\':\'password\';b.textContent=show?\'🙈\':\'👁\';})()" style="flex:0 0 auto;width:38px;height:38px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;font-size:1.05rem;cursor:pointer;">👁</button>'
            + '</div>'
            + '<div id="tfjlPrivStrength" style="font-size:.72rem;margin:5px 0 2px;min-height:16px;"></div>'
            + '<div style="font-size:.7rem;color:#8a96ac;">要求：至少 8 位 · 同时含字母和数字 · 不要用 12345678 之类常见密码。建议 12 位以上 + 大小写 + 符号。</div>'
            + '<div id="tfjlPrivMsg" style="font-size:.78rem;color:#ffb74d;margin:9px 0;min-height:20px;"></div>'
            + '<div style="display:flex;gap:8px;"><button id="tfjlPrivUp" style="flex:1;padding:10px;border:none;border-radius:8px;background:linear-gradient(135deg,#7cfc9b,#2f80ed);color:#07231f;font-weight:700;cursor:pointer;">上传</button>'
            + '<button id="tfjlPrivDown" style="flex:1;padding:10px;border:none;border-radius:8px;border:1px solid rgba(79,195,247,.5);background:rgba(79,195,247,.12);color:#4fc3f7;font-weight:700;cursor:pointer;">下载并覆盖</button></div>'
            + '<div style="font-size:.72rem;color:#ff8a80;margin-top:10px;">⚠️ 上传后 <b>15 分钟内</b>必须在手机端输入同一密码绑定，超时未绑定会被管理员当死数据清理。下载会覆盖本机同名字段，建议先备份。</div>'
            + '<div title="手机 App（安卓 APK / 苹果 IPA）在 QQ 群文件里下载，安装后即可用这里设的密码同步" style="margin-top:8px;padding:7px 9px;border-radius:8px;border:1px solid rgba(79,195,247,.4);background:rgba(79,195,247,.1);color:#4fc3f7;font-size:.74rem;cursor:help;">📱 手机 App 在<b>群文件</b>下载（安卓 APK / 苹果 IPA）· 鼠标悬浮看说明</div>'
            + '</div>';
        document.body.appendChild(box);
        box.addEventListener('click', function (e) { if (e.target === box) box.style.display = 'none'; });
        // 支持 <br> 换行，但对纯文本做转义，避免密码/错误内容注入 HTML
        const msg = function (s) {
            const el = document.getElementById('tfjlPrivMsg');
            if (!el) return;
            el.innerHTML = String(s).replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
                .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
                // 🔴 2026-12-08 放行白名单标签(密码指纹高亮用)，其余仍转义保安全
                .replace(/&lt;b style="color:#ffd54f;"&gt;/gi, '<b style="color:#ffd54f;">')
                .replace(/&lt;b&gt;/gi, '<b>').replace(/&lt;\/b&gt;/gi, '</b>')
                .replace(/&lt;i&gt;/gi, '<i>').replace(/&lt;\/i&gt;/gi, '</i>');
        };
        const setBusy = function (b, label) {
            ['tfjlPrivUp', 'tfjlPrivDown'].forEach(function (id) {
                const el = document.getElementById(id);
                if (!el) return;
                el.disabled = !!b;
                el.style.opacity = b ? '0.55' : '1';
                el.style.cursor = b ? 'wait' : 'pointer';
            });
            const up = document.getElementById('tfjlPrivUp');
            if (up) up.textContent = b ? (label || '处理中…') : '上传';
            const dn = document.getElementById('tfjlPrivDown');
            if (dn) dn.textContent = b ? '请稍候…' : '下载并覆盖';
        };
        window.tfjlPrivPwdCheck = function () {
            const el = document.getElementById('tfjlPrivStrength');
            if (!el) return null;
            const r = window.TFJL_SYNC.checkPwd(document.getElementById('tfjlPrivPwd').value.trim());
            el.innerHTML = !r.ok ? '<span style="color:#ff8a80;">✗ ' + escHtml(r.msg) + '</span>'
                : '<span style="color:' + ['#ffb74d','#7cfc9b','#4fc3f7'][r.score] + ';">强度：' + r.label + ' ' + '●'.repeat(r.score + 1) + '○'.repeat(2 - r.score) + '</span>';
            return r;
        };
        function escHtml(s) { return String(s).replace(/[&<>]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]; }); }
        const pwd = function () { return document.getElementById('tfjlPrivPwd').value.trim(); };
        try {
            const pv = window.TFJL_SYNC.preview();
            const pvEl = document.getElementById('tfjlPrivPreview');
            pvEl.innerHTML = '<b style="color:#7cfc9b;">范围：主页本地项目 1:1 备份</b>（卡组/皮肤/融合/战车/记事本/脚本附件 + 主页本地设置）。'
                + '<div style="margin-top:5px;color:#ff8a80;">不上传参考图（太大）/精选/图库设置/token/登录/缓存/诊断/聊天数据。</div>';
        } catch (e) {}
        // 异步补上「主页项目各分类数量」；只读本机 IndexedDB，不联网
        window.TFJL_SYNC.previewSizes().then(function (rows) {
            try {
                const el = document.getElementById('tfjlPrivPreview');
                if (!el || !rows.length) return;
                const fmt = function (n) { return n > 1048576 ? (n / 1048576).toFixed(2) + 'MB' : Math.round(n / 1024) + 'KB'; };
                el.innerHTML += '<div style="margin-top:6px;border-top:1px solid rgba(255,255,255,.1);padding-top:5px;color:#4fc3f7;">📊 体积明细（已排除参考图，与实际上传一致）：'
                    + rows.map(function (r) { return r.name + ' ' + fmt(r.size); }).join(' · ')
                    + '<div style="color:#8a96ac;margin-top:3px;">脚本附件只统计项目内自带的 txtFiles（你主动导入到项目里的）；脚本管理里「可导入文件」是老马文件夹扫描结果，不进项目、不上传。</div></div>';
            } catch (e) {}
        }).catch(function () {});
        window.TFJL_SYNC.previewProjects().then(function (m) {
            try {
                const el = document.getElementById('tfjlPrivPreview');
                if (!el) return;
                const keys = Object.keys(m).sort();
                el.innerHTML += '<div style="margin-top:6px;border-top:1px solid rgba(255,255,255,.1);padding-top:5px;color:#ffd54f;">📁 主页本地项目：'
                    + (keys.length ? keys.map(function (k) { return k + ' <b>' + m[k] + '</b>'; }).join(' · ') : '（无）')
                    + '</div>';
            } catch (e) {}
        }).catch(function () {});
        // 🔴 浏览器会自动填充密码(type=password)，延迟覆盖回我们记住的密码，避免用到错的hash
        const pwEl = document.getElementById('tfjlPrivPwd');
        try { pwEl.setAttribute('autocomplete', 'off'); } catch (e) {}
        const remembered = window.TFJL_SYNC.boundPwd();
        try { pwEl.value = remembered; } catch (e) {}
        // 只在前300ms内防自动填充，之后不再动输入框（避免打断用户手动输入）
        setTimeout(function () { try { if (pwEl.value !== remembered) pwEl.value = remembered; } catch (e) {} }, 300);
        document.getElementById('tfjlPrivUp').onclick = async function () {
            const chk = window.TFJL_SYNC.checkPwd(pwd());
            if (!chk.ok) { msg('❌ ' + chk.msg); return; }
            // 🔴 2026-12-08 上传冷却：两次上传间隔至少3分钟，避免短时间反复上传触发GitHub限流
            const COOLDOWN = 3 * 60 * 1000, LAST_KEY = 'tfjl_priv_last_upload_at';
            let lastAt = 0;
            try { lastAt = Number(localStorage.getItem(LAST_KEY) || 0); } catch (e) {}
            const elapsed = Date.now() - lastAt;
            if (lastAt && elapsed < COOLDOWN) {
                const left = Math.ceil((COOLDOWN - elapsed) / 1000);
                const mm = Math.floor(left / 60), ss = left % 60;
                msg('⏳ 上传太频繁：距上次上传不足 3 分钟，请再等 <b>' + mm + ' 分 ' + ss + ' 秒</b>。<br>短时间反复上传会触发云端限流，间隔 3 分钟可保稳定。');
                return;
            }
            window.TFJL_SYNC.bind(pwd());   // 🔴 记住本次密码（之前漏调用，导致浏览器自动填充乱入）
            setBusy(true, '⏳ 读取中…');
            msg('⏳ 正在读取本机设置 + 主页本地项目并加密，请稍候（约 5~30 秒）…');
            try {
                const t0 = Date.now();
                const s = await window.TFJL_SYNC.upload(pwd(), null, function (text, pct) {
                    msg('⏳ ' + text + (typeof pct === 'number' && pct >= 0 ? '（' + Math.round(pct * 100) + '%）' : ''));
                });
                setBusy(false);
                // 🔴 上传成功才记冷却起点(失败不计时，避免失败后还要等3分钟)
                try { localStorage.setItem('tfjl_priv_last_upload_at', String(Date.now())); } catch (e) {}
                const nPro = (s.lineups && s.lineups.projects) ? s.lineups.projects.length : 0;
                const kb = Math.round((s.bytes || 0) / 1024);
                const usedPwd = pwd();
                const fpShort = ((s.syncFile || '').match(/priv_([0-9a-f]{8})/) || [])[1] || '??';
            msg('✅ 备份完成：主页本地项目 ' + nPro + ' 个（1:1 文字与设置，不含参考图）· 压缩后 ' + kb + ' KB · 耗时 ' + Math.round((Date.now() - t0) / 1000) + ' 秒。'
                + '<br>🔑 本次密码指纹：<b style="color:#ffd54f;">' + fpShort + '</b>（' + usedPwd.length + ' 位）· 手机必须用<b>同一个密码</b>绑定才能看到！'
                + '<br>手机端：工具 → 🔐个人同步 → 绑定并同步 → 主页选「🔐云端」查看。<br>⚠️ 请 15 分钟内在手机绑定。');
            } catch (e) {
                setBusy(false);
                const em = String(e.message || e);
                // 🔴 主配额耗尽：给友好提示+恢复时间，不甩英文长报错
                const rm = /timestamp\s+(\d{4}-\d{2}-\d{2}T[\d:]+Z)/.exec(em);
                if (/rate limit exceeded/i.test(em)) {
                    let when = '';
                    if (rm) { try { when = new Date(rm[1]).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }); } catch (_) {} }
                    msg('❌ 云端请求太频繁，暂时上传不了（约 1 小时内自动恢复' + (when ? '，预计 ' + when + ' 后' : '') + '）。<br>你的本地数据没丢，稍等几分钟再点上传即可，不影响其他人。');
                } else {
                    msg('❌ ' + em);
                }
            }
        };
        document.getElementById('tfjlPrivDown').onclick = async function () {
            if (!confirm('确定用云端数据覆盖本机同名字段？')) return;
            setBusy(true);
            msg('⏳ 正在从云端下载并解密，请稍候…');
            try {
                const r = await window.TFJL_SYNC.apply(pwd(), true, function (text, pct) {
                    msg('⏳ ' + text + (typeof pct === 'number' && pct >= 0 ? '（' + Math.round(pct * 100) + '%）' : ''));
                });
                setBusy(false);
                msg('✅ 已下载并覆盖 ' + r.applied + ' 项设置 · ' + (r.projects || 0) + ' 个本地项目 · 云端时间 ' + new Date(r.snap.ts).toLocaleString());
                setTimeout(function () { try { location.reload(); } catch (e) {} }, 900);
            } catch (e) { setBusy(false); msg('❌ ' + (e.message || e)); }
        };
    };
})();
