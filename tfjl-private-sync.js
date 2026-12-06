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

    // 供弹窗预览：把会同步的 localStorage key 按用户能听懂的分类列出来
    function preview() {
        const CATS = [
            ['📚 图库绿点/皮肤/融合/笔记/战车/脚本', /^tfjl_lineup_local_v1$|^tfjl_chariot_last$/],
            ['🎴 卡牌等级/魔化/皮肤/融合设置', /cardLevels|cardMoHua|cardSkins|fusion_|fusion_locked|fusion_skin_split|card_settings_mode|card_wash_extras|customCardSkins|customSkinAttributes|heroSkinSelections|spine_preload_skins/i],
            ['🗂 主页本地分类/收藏/排序', /tfjl_categories|professionOrder|cardOrder|favoriteCards|favorite_open|customCards/i],
            ['🛡️ 减伤表与计算器设置', /damageReduction|dr_tables|dr_favCards|specialDamageReduction/i],
            ['📝 记事本与解析器草稿', /notepad|ParserDraft/i],
            ['⚙️ 启动项目与个人档案', /startupProject|lastProject|tfjl_profile_/i]
        ];
        const map = {}; let total = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i) || '';
            const v = localStorage.getItem(k) || '';
            if (!k || SKIP_RE.test(k) || SKIP_IMAGE.test(k) || v.length > 300000 || SKIP_IMAGE.test(v.slice(0, 80))) continue;
            total++;
            const cat = CATS.find(function (c) { return c[1].test(k); });
            if (!cat) continue;
            const row = map[cat[0]] || (map[cat[0]] = { name: cat[0], count: 0, size: 0 });
            row.count++; row.size += v.length;
        }
        return { total: total, rows: Object.keys(map).map(function (k) { return map[k]; }) };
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
    function stripImages(obj) {
        if (Array.isArray(obj)) return obj.map(stripImages);
        if (obj && typeof obj === 'object') {
            const o = {};
            Object.keys(obj).forEach(function (k) {
                if (/referenceImages|img|image|base64|dataUrl/i.test(k)) return;
                o[k] = stripImages(obj[k]);
            });
            return o;
        }
        if (typeof obj === 'string' && /^data:image|^blob:|^file:/i.test(obj.slice(0, 40))) return '';
        return obj;
    }
    async function lineupSnapshot() {
        const out = { projects: [] };
        try {
            const ps = await idbAll('TFJLProjectsDB', 'projects');
            out.projects = ps.map(stripImages);
        } catch (e) {}
        return out;
    }

    // 🔍 体积明细：找出到底是哪些字段把快照撑大（用户可自己核对）
    async function previewSizes() {
        const rows = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i) || '';
            if (!k || SKIP_RE.test(k) || SKIP_IMAGE.test(k)) continue;
            const v = localStorage.getItem(k) || '';
            if (v.length > 300000 || SKIP_IMAGE.test(v.slice(0, 80))) continue;
            rows.push({ name: k, size: v.length });
        }
        try {
            const ps = await idbAll('TFJLProjectsDB', 'projects');
            rows.push({ name: '主页项目(' + ps.length + '个,含脚本附件)', size: JSON.stringify(ps).length });
            let txtBytes = 0, txtCount = 0, noteBytes = 0;
            ps.forEach(function (p) {
                if (!p || typeof p !== 'object') return;
                const fs = p.txtFiles || [];
                fs.forEach(function (f) { txtCount++; txtBytes += ((f && f.content) || '').length; });
                noteBytes += ((p.notepad || '') + (p.myDeckInfo || '') + (p.teammateDeckInfo || '')).length;
            });
            if (txtBytes) rows.push({ name: '脚本附件txt(' + txtCount + '个)', size: txtBytes });
            if (noteBytes) rows.push({ name: '记事本/卡组文字', size: noteBytes });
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

    function snapshot() {
        const out = {}; let n = 0;
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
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
    async function gistPut(name, content) {
        const files = {}; files[name] = { content: content };
        const r = await fetch('https://api.github.com/gists/' + SYNC_GIST, { method: 'PATCH', headers: await gistHeaders(), body: JSON.stringify({ files: files }) });
        if (!r.ok) throw new Error('上传云端失败 HTTP ' + r.status);
        return true;
    }
    async function gistPatch(files) {
        const r = await fetch('https://api.github.com/gists/' + SYNC_GIST, { method: 'PATCH', headers: await gistHeaders(), body: JSON.stringify({ files: files }) });
        if (!r.ok) throw new Error('写入云端索引失败 HTTP ' + r.status);
        // 不解析响应体：PATCH 返回整个 gist（含 3MB 文件），国内常被截断
        return true;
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
        async upload(pwd, opts) {
            const chk = checkPwd(pwd); if (!chk.ok) throw new Error(chk.msg);
            const snap = snapshot();
            snap.lineups = await lineupSnapshot();   // 🔴 只同步主页项目（精选是云端共享，不进个人同步）
            if ((opts && opts.images) && window.__tfjlChariot) snap.chariot = window.__tfjlChariot;
            const env = await encrypt(snap, pwd);
            const name = await fileName(pwd);
            const content = JSON.stringify(env);
            await gistPut(name, content);
            await metaTouch(name, 'upload', content.length);
            return snap;
        },
        async download(pwd) {
            const chk = checkPwd(pwd); if (!chk.ok) throw new Error(chk.msg);
            const name = await fileName(pwd);
            const txt = await gistGet(name);
            if (!txt) throw new Error('没有找到该密码对应的云端数据');
            const snap = await decrypt(JSON.parse(txt), pwd);
            if (!snap || snap.v !== 1 || !snap.data) throw new Error('云端数据格式不正确');
            await metaTouch(name, 'pull', txt.length);
            return snap;
        },
        async apply(pwd, replace) {
            const snap = await this.download(pwd);
            let n = 0;
            Object.keys(snap.data).forEach(function (k) {
                if (SKIP_RE.test(k) || SKIP_IMAGE.test(k)) return;
                localStorage.setItem(k, snap.data[k]); n++;
            });
            return { snap: snap, applied: n };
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
            + '<div style="font-size:.76rem;color:#8a96ac;line-height:1.7;margin-bottom:10px;"><b style="color:#ffd54f;">上传=当前浏览器/PC 上的全部本机设置</b>（所有图库阵容的绿点/皮肤/战车/笔记/融合/减伤表/脚本等），<b>不是只传你选中的某一套阵容</b>，本弹窗也不能挑选阵容。图片、凭证、缓存不会上传。手机端输入同一密码即可读取；昵称不同不影响。</div>'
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
            + '<input id="tfjlPrivPwd" type="password" placeholder="设置同步密码（至少8位，字母+数字）" oninput="tfjlPrivPwdCheck()" style="width:100%;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.35);color:#fff;font-size:.9rem;">'
            + '<div id="tfjlPrivStrength" style="font-size:.72rem;margin:5px 0 2px;min-height:16px;"></div>'
            + '<div style="font-size:.7rem;color:#8a96ac;">要求：至少 8 位 · 同时含字母和数字 · 不要用 12345678 之类常见密码。建议 12 位以上 + 大小写 + 符号。</div>'
            + '<div id="tfjlPrivMsg" style="font-size:.78rem;color:#ffb74d;margin:9px 0;min-height:20px;"></div>'
            + '<div style="display:flex;gap:8px;"><button id="tfjlPrivUp" style="flex:1;padding:10px;border:none;border-radius:8px;background:linear-gradient(135deg,#7cfc9b,#2f80ed);color:#07231f;font-weight:700;cursor:pointer;">上传</button>'
            + '<button id="tfjlPrivDown" style="flex:1;padding:10px;border:none;border-radius:8px;border:1px solid rgba(79,195,247,.5);background:rgba(79,195,247,.12);color:#4fc3f7;font-weight:700;cursor:pointer;">下载并覆盖</button></div>'
            + '<div style="font-size:.72rem;color:#ff8a80;margin-top:10px;">⚠️ 上传后 <b>15 分钟内</b>必须在手机端输入同一密码绑定，超时未绑定会被管理员当死数据清理。下载会覆盖本机同名字段，建议先备份。</div>'
            + '</div>';
        document.body.appendChild(box);
        box.addEventListener('click', function (e) { if (e.target === box) box.style.display = 'none'; });
        const msg = function (s) { document.getElementById('tfjlPrivMsg').textContent = s; };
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
            pvEl.innerHTML = '<b style="color:#7cfc9b;">共 ' + pv.total + ' 项</b>：'
                + pv.rows.map(function (r) { return r.name + ' <b>' + r.count + '</b> 项'; }).join(' · ')
                + '<div style="margin-top:5px;color:#ff8a80;">不上传图片/token/登录/缓存/诊断/聊天数据。</div>';
        } catch (e) {}
        // 异步补上「主页项目各分类数量」；只读本机 IndexedDB，不联网
        window.TFJL_SYNC.previewSizes().then(function (rows) {
            try {
                const el = document.getElementById('tfjlPrivPreview');
                if (!el || !rows.length) return;
                const fmt = function (n) { return n > 1048576 ? (n / 1048576).toFixed(2) + 'MB' : Math.round(n / 1024) + 'KB'; };
                el.innerHTML += '<div style="margin-top:6px;border-top:1px solid rgba(255,255,255,.1);padding-top:5px;color:#4fc3f7;">📊 体积最大的字段（前10）：'
                    + rows.map(function (r) { return r.name + ' ' + fmt(r.size); }).join(' · ') + '</div>';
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
        try { document.getElementById('tfjlPrivPwd').value = window.TFJL_SYNC.boundPwd(); } catch (e) {}
        document.getElementById('tfjlPrivUp').onclick = async function () {
            const chk = window.TFJL_SYNC.checkPwd(pwd());
            if (!chk.ok) { msg('❌ ' + chk.msg); return; }
            setBusy(true, '⏳ 读取中…');
            msg('⏳ 正在读取本机设置 + 主页本地项目并加密，请稍候（约 5~30 秒）…');
            try {
                const t0 = Date.now();
                const s = await window.TFJL_SYNC.upload(pwd());
                setBusy(false);
                const nPro = (s.lineups && s.lineups.projects) ? s.lineups.projects.length : 0;
                const kb = Math.round(content.length / 1024);
            msg('✅ 上传完成：' + s.keys + ' 项设置 · 主页项目 ' + nPro + ' 个 · 加密包 ' + kb + ' KB（gzip压缩）· 耗时 ' + Math.round((Date.now() - t0) / 1000) + ' 秒。<br>精选阵容是云端共享，不进个人同步。<br>⚠️ 请 15 分钟内在手机端绑定，否则会被当死数据清理。');
            } catch (e) { setBusy(false); msg('❌ ' + (e.message || e)); }
        };
        document.getElementById('tfjlPrivDown').onclick = async function () {
            if (!confirm('确定用云端数据覆盖本机同名字段？')) return;
            setBusy(true);
            msg('⏳ 正在从云端下载并解密，请稍候…');
            try {
                const r = await window.TFJL_SYNC.apply(pwd(), true);
                setBusy(false);
                msg('✅ 已下载并覆盖 ' + r.applied + ' 项 · 云端时间 ' + new Date(r.snap.ts).toLocaleString());
                setTimeout(function () { try { location.reload(); } catch (e) {} }, 900);
            } catch (e) { setBusy(false); msg('❌ ' + (e.message || e)); }
        };
    };
})();
