// ============================================================
// Service Worker v5 - 塔防助手 PWA 缓存策略
// 2026-08-27 test bump: trigger CI auto-bump s1.0.376 -> s1.0.377
// 2026-08-27 test bump 378: verify force-reload switch + X/- silent sw refresh
// 2026-08-27 test bump 379: verify both X and - auto silent refresh to s1.0.379
// 2026-08-27 test bump 380: verify switch OFF disables silent refresh (stays 379)
// 2026-08-27 test bump 384: verify switch OFF stays, switch ON + manual refresh triggers bubble (s1.0.384)
// 2026-08-27 test bump 386: verify switch OFF shows bubble but NO auto-upgrade (must click to go 385 -> 386)
// 2026-08-27 test bump 389: verify switch ON + tray/hidden -> auto silent upgrade to s1.0.389
// 测试触发 bump: 331 -> 332 (验证被全屏遮挡时前台不自动升级)
// 霸道强制升级: 332 -> 333 (SW 无条件 navigate 强推老顽固客户端, 不依赖功能开关)
// 策略：StaleWhileRevalidate（先用缓存秒开，后台静默更新）
// v34: 再次强制刷新缓存——修复"分享加密密码框不显示"（旧 SW 用 cacheFirst 缓存旧 index.html 不更新）；
//      提升 CACHE_VERSION 触发 activate 清空所有 tfjl- 缓存，确保拿到最新前端（含分享密码框）
// v35: 升版本配合 app-core.js 水人首屏渲染修复（commit 5c4338c，把云端卡渲染移出 scanSkins 分支，
//      网页端此前因无 scanSkins 整段被跳过，导致水人「直接没有」）。强制刷新后浮动控制台 SW_VERSION 应为 s1.0.226。
// v36: 升版本配合「API监控→部署日志+定时任务」克隆自拍卖行管理员（index.html/api-core.js 新增 loadActionsLogs/loadRunLog、
//      refreshApiMonitor 补部署日志区块、index.html 增加部署日志+触发方式面板）。强制刷新后 SW_VERSION 应为 s1.0.227。
// v37: 修「双击右下角版本号强制刷新无效」——原绑定 onVersionTagForceRefresh 只弹 confirm + 用废弃的 location.reload(true)
//      （现代浏览器不强制跳缓存）导致刷不到最新。改为直接调 forceRefreshLatest()（清SW缓存+skipWaiting+带时间戳replace）。
//      强制刷新后 SW_VERSION 应为 s1.0.228。
// v38: forceRefreshLatest 改为【无条件 unregister 所有 SW】+ 清空 cache（之前仅"无 waiting 时"才 unregister，
//      导致旧 SW(225) 一直 controlling、新 SW(228) 处于 waiting 时 skipWaiting 异步未生效 → 强刷后仍被旧 SW 接管，
//      页面永远显示 HTML 写死的 fallback "s1.0.225" 拿不到 228）。另：index.html 版本号标签 opacity 0.1→0.6 调亮；
//      APP 端 initAppLocal 用 getAppVersion 回填真实版本（Tauri 无 SW，否则永远显示 225）。
//      强制刷新后 SW_VERSION 应为 s1.0.229。
// v39: 修「点彩气泡(发现新版本)后还是 225」——①彩气泡点击原只发 SKIP_WAITING + 废弃的 location.reload(true)，
//      旧SW仍 controlling → 仍拿旧版；改为直接调 forceRefreshLatest()。②sw.js install 改为【无条件回报 SW_VERSION】
//      （原仅"有 active 旧SW时"才发，forceRefreshLatest unregister 全部SW后 reload，新SW重新register时 active 为 null，
//      不发 → 页面回退 HTML 写死 fallback 225）。强制刷新后 SW_VERSION 应为 s1.0.230。
// v40: 强制更新总开关从诊断面板迁移到「功能开关」面板（FEATURE_TOGGLES 的 forceReload 项，权威来源改为索引 Gist room_index.json.forceReloadEnabled），
//      删除诊断面板独立按钮 + adminToggleForceReload 函数；运行时读 window.__diagForceReload（由 initForceReloadFromIndex 启动 + apply 时设置）。
//      强制刷新后 SW_VERSION 应为 s1.0.306。
// v41: 强制更新开关下沉到 SW 层（_maybeForceReload）：SW install 时读索引 Gist 的 forceReloadEnabled，开关开则主动 skipWaiting()
//      让新 SW 立即接管 + 发 FORCE_RELOAD 消息（app-core.js 复用 notifyNewVersion，仍在隐藏/闲置时才静默强刷，不打断用户）。
//      解决老设备（app-core.js 不认识 window.__diagForceReload）也能被推着自动升级。默认关，风险可控。SW_VERSION 应为 s1.0.307。
// v42: 纯版本号升级 s1.0.308（无功能改动），用于端到端验证「强制更新总开关开 + 最小化托盘 → 自动静默升 308」链路。SW_VERSION 应为 s1.0.308。
// v43: 修 P3 卡旧 SW 的根因——app-picker.js 的 sw.js cachebust 之前写死 b20260823230841，每次部署浏览器都认成同一个文件，根本不拉新 sw.js。
//      改为跟随 #versionTag 文本 base（部署脚本必改字段），保证每次部署都被认作新 SW 文件，触发 install + _maybeForceReload。
//      同时移除兜底 window.__DEPLOY_TAG（index.html 没注入这个变量，留着误导）。SW_VERSION 应为 s1.0.309。
// v44: 纯版本号升级 s1.0.311（无功能改动）。CI 部署会自动 +1 → 实际线上为 s1.0.312。用于验证「已升 310 的客户端 + 功能开关开 → 发 312 时自动静默升」。
//      deploy.yml 中已废弃的 SW register ?v= sed 已注释（app-picker.js 自己跟随 #versionTag）。
// v45: 诊断面板「🟥真实写 Gist」与「⚪功能使用」改中文标签。把 32 位 Gist ID 用 _gistLabel() 翻译成 emoji+中文用途（消息墙/计数器/索引/房间等），
//      短哈希前 8 位用蓝色下划线链接包裹，点击直达 Gist。截图里那种 `51e7030023fa…` 乱码已消失。SW_VERSION 应为 s1.0.313。
// v46: 🔴 SW 主动轮询自动升级——弥补「页面一直开着不 reload 就不自动升」的缺口（P3/最小化托盘场景）。
//      新增 _pollLatestVersion()：activate 后每 5 分钟 fetch 线上 sw.js 提取 CACHE_VERSION，发现更新且功能开关 forceReloadEnabled 开，
//      则 skipWaiting() + 发 FORCE_RELOAD（页面在隐藏态静默强刷）。开关关则退化为等用户手动点。NEVER_CACHE 加 gyq-svip.github.io 放行轮询 fetch。
//      SW_VERSION 应为 s1.0.314（CI 部署 +1）。
// v47: 自动升级验证用空提交（轮询/静默强刷逻辑已在 v46 落地）。CACHE_VERSION 保持 s1.0.313 由 CI 自动 +1 → 线上 318。
// v48: 自动升级闭环验证（根目录部署源已含轮询，线上 319 验证通过）。本次 CI +1 → 线上 320。
// v49: 自动升级闭环最终验证（开关 404 修复 + 气泡 bug 修复已上）。本次 CI +1 → 线上 325。
// v50: 🔴 退回 SW 层 navigate 强推——之前霸道强推老顽固时把 `_pollLatestVersion`/install 兜底/`_maybeForceOnTraffic`
//      三处都加了无条件 `client.navigate()`，导致 APP 前台也被强刷（用户硬要求「前台坚决不升级，挂托盘才静默升」）。
//      三处 navigate 全删，只保留 `client.postMessage({type:'FORCE_RELOAD'})`。升级决策唯一交给 app-picker.js：
//      前台只弹气泡、挂托盘才静默强刷（前置落盘）。老顽固客户端要升，需他们主动 reload/重开一次拿新 app-picker.js，
//      之后才能进自动轨道。SW_VERSION 应为 s1.0.337（CI +1）。
// v51: 手动冲突解决——本地 v50 退回提交 vs 远程 CI 自动 bump 到 337 冲突。保留 v50 退回的 SW 代码，
//      版本号采用 CI 的 `s1.0.337` + `s20260826-1804`。线上立刻能看到「前台只弹气泡，挂托盘才静默升」正确行为。
// ============================================================

const CACHE_VERSION = 's1.2.060';
const DEPLOY_TAG = 's20261231-1735';  // 游戏库后台读走匿名API，规避 Gitee WAF 429 导致 Failed to fetch
const CACHE_RUNTIME = CACHE_VERSION + '-runtime';

// 不缓存的路径（Gist API、计数器等需要实时数据）
const NEVER_CACHE = [
    'api.github.com',
    'gist.githubusercontent.com',
    'raw.githubusercontent.com',
    'avatars.githubusercontent.com'
    // 🔴 2026-09-20 移除 'gyq-svip.github.io'：本站在 github.io 上，加这一条 = 【整域豁免】，
    //    站内所有资产（JS/CSS/图片，含"背景设置里的默认背景图"）全部绕过 SW 缓存 → 每次打开都从远端重下。
    //    真正要放行的只有「SW 主动轮询线上 sw.js」那一个请求，改由下方 pathname 精确判断（见 fetch 处理）。
];

// 🔴 2026-09-20 稳定静态资源专用缓存（不带版本号）：activate 只清 '-runtime' 结尾的缓存，
//    故本缓存跨版本保留 —— 内置背景图这类不变资源不再因每次部署 CACHE_VERSION +1 而全部重下。
const CACHE_ASSETS = 'tfjl-assets';

// 线上 sw.js 地址（与本站同源，仅主机不同）。SW 主动轮询它提取 CACHE_VERSION，
// 实现「页面一直开着不 reload 也能自动升级」（弥补 register.update() 只在 load 时触发、开着不动不升的缺口）。
const ONLINE_SW_URL = 'https://gyq-svip.github.io/tfjl-web/sw.js';

// 从 CACHE_VERSION（形如 's1.0.314'）解析数字尾部，便于比较大小
function _versionNum(v) {
    const m = /(\d+)\s*$/.exec(v || '');
    return m ? parseInt(m[1], 10) : -1;
}

// 读索引 Gist 的 forceReloadEnabled（用 api.github.com 读公开 gist，无需 token；raw gist.githubusercontent.com 路径易 404 导致误判开关关闭 → 永不升级）。
// 开关开则返回 true，读取失败（网络/限流/404）一律回退为「开」（宁可误升也不卡死，符合用户「自动升级」诉求）。
async function _isForceReloadEnabled() {
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 6000);
        const r = await fetch('https://api.github.com/gists/a32a0628bd9275f3a4922cd12cf298c9', { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
            const d = await r.json().catch(() => null);
            const c = d && d.files && d.files['room_index.json'] && d.files['room_index.json'].content;
            if (c) {
                const idx = JSON.parse(c);
                return !!idx.forceReloadEnabled;
            }
        }
    } catch (e) {}
    // 读取失败 → 默认「关」，避免开关读不到就误推升级（前台铁律：不主动升级，必须用户点/重开）
    return false;
}

// SW 主动轮询线上 sw.js 的最新版本号：发现比当前 CACHE_VERSION 新、且功能开关开，
// 则 skipWaiting() 让新 SW 接管 + 发 FORCE_RELOAD（页面在隐藏态静默强刷，不打断操作）。
// 这是「一直开着的标签页也能自动升级」的关键——不再依赖页面 reload 才触发 register.update()。
async function _pollLatestVersion() {
    if (!(self.registration && self.registration.active)) return; // 首次安装不强制
    let latest = '';
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        // 带时间戳 cachebust 确保每次都拿到最新线上 sw.js（不被 CDN/浏览器缓存坑）
        const r = await fetch(ONLINE_SW_URL + '?_=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
            const txt = await r.text();
            const m = /const CACHE_VERSION\s*=\s*'([^']+)'/.exec(txt);
            if (m) latest = m[1];
        }
    } catch (e) { return; }
    if (!latest) return;
    // 仅当线上版本号更新时才继续（避免每次轮询都打扰）
    // 🔴 修复版本号倒挂死锁：旧逻辑 `线上 <= 本地 就跳过`，当用户浏览器残留了比线上更高的 SW 版本（如本地 dev / 历史 617）时，
    // 轮询永远判定"无新版本" → 既不弹气泡也不拉新代码。改为仅「版本号完全相同」才跳过，其余（含线上 < 本地 的倒挂）一律触发接管更新，
    // 让高版本残留 SW 也能被线上权威版本接管，根治"刷新也拿不到更新"。
    if (_versionNum(latest) === _versionNum(CACHE_VERSION)) return;
    // 🔴 2026-08-27 改：开关「只管自动升级，不管气泡」。无论开关开/关都发 FORCE_RELOAD，
    //   页面侧自行判定：开关开→后台静默升、前台弹气泡；开关关→一律只弹气泡不自动升。
    const enabled = await _isForceReloadEnabled();
    if (!enabled) {
        console.log('[SW] 检测到线上新版本', latest, '强制更新开关关 → 仍发 FORCE_RELOAD 让页面弹气泡（不自动升）');
    }
    // 🔴 退回去：发现新版本只发 FORCE_RELOAD 消息，【不再 SW 层 navigate 强推】。
    // 原因：之前霸道强推被用户否决——APP 前台被强制刷新会打断编辑、丢数据。
    // 升级决策唯一交给 app-picker.js：前台只弹气泡、挂托盘才静默强刷。
    // 老顽固客户端要升，需等他们主动 reload/重开一次（拿新 app-picker.js），之后才能进自动轨道。
    console.log('[SW] 检测到线上新版本', latest, '当前', CACHE_VERSION, '→ 发 FORCE_RELOAD（auto=' + enabled + '），由页面侧按 auto 字段决定静默升或仅弹气泡');
    self.skipWaiting();
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach(client => {
        try {
            client.postMessage({ type: 'FORCE_RELOAD', latest: latest, silent: true, auto: enabled });
        } catch (e) {}
    });
}

// ============================================================
// 安装事件：不 skipWaiting（让新 SW 等待，直到用户刷新/旧页面关闭才接管）。
// 原因：skipWaiting + clients.claim 会在页面运行中强行接管并清空缓存，
// 在 WebView2 下易触发"缓存已删、新缓存未建好"的蓝屏卡死；且 app-picker.js 已改为纯点击更新。
// ============================================================
self.addEventListener('install', (event) => {
    // 🔴 2026-12-01 改为立即 skipWaiting：桌面端(exe)页面常驻托盘、从不导航，waiting SW 永远等不到激活时机，
    //    用户每次重开看到的都是上一版缓存（时间戳永远慢一拍）。立即接管 + activate 里 clients.claim()，
    //    配合页面侧「托盘/后台静默强刷、前台仅提示」的既有规则，前台不打断、下次打开必为新版。
    self.skipWaiting();
    // 故意保留通知逻辑：install 完成时即通知现有页面，
    // 且仅当存在已激活的旧 SW（self.registration.active）才提示，避免首次安装误弹。
    event.waitUntil(
        Promise.resolve().then(() => {
            return self.clients.matchAll({ includeUncontrolled: true }).then(clients => {
                clients.forEach(client => {
                    // 无条件回报缓存版本号（让页面在任意 register 后都能回填版本标签，
                    // 不被 "active 存在才发" 限制坑住——forceRefreshLatest unregister 全部 SW 后 reload，
                    // 新 SW 重新 register 时 active 为 null，若不发则页面回退到 HTML 写死的 fallback 225）
                    client.postMessage({ type: 'SW_VERSION', version: CACHE_VERSION, deployTag: DEPLOY_TAG });
                    // NEW_VERSION_READY 仅在有旧 SW 运行时提示（避免首次安装误弹气泡）
                    // 🔴 2026-08-30 修复：不再无条件发 NEW_VERSION_READY，否则每次 SW 更新检查（即使同版本）
                    //   都会弹气泡。页面侧 _verifyNewVersion 会核实远端版本号是否真比当前新。
                    if (self.registration && self.registration.active) {
                        client.postMessage({ type: 'NEW_VERSION_READY' });
                    }
                });
            });
        })
        // 🔴 强制更新总开关下沉到 SW 层（功能开关面板 forceReloadEnabled）：
        // 老设备 app-core.js 不认识 window.__diagForceReload，但仍能被 SW 推着升级。
        // 开关开 → 主动 skipWaiting() 让新 SW 立即接管，并通知页面强刷（页面 notifyNewVersion 仍只在
        // 隐藏/闲置时才真正 reload，不打断正在改项目的用户）。开关关 → 退化为原行为（等用户手动点）。
        .then(() => _maybeForceReload())
        // 🔴 老顽固兜底接管：当注册时已有旧 SW 在跑（registration.active 存在），说明页面被老版本 SW 控制。
        // 老 SW 的 _isForceReloadEnabled 走已 404 的 raw URL，开关永远 false → 永远不升级 → 卡死在旧版本（如 s1.0.301）。
        // 这种情况跳过开关判断，无条件 skipWaiting() + clients.claim() 接管老顽固页面并推 FORCE_RELOAD，
        // 接管后由新 SW 的轮询/强刷逻辑把它们带上。挂托盘 WebView 暂停渲染时接管瞬用户无感，可接受。
        .then(() => {
            if (self.registration && self.registration.active) {
                // 🔴 修复：老顽固兜底接管也必须受「强制更新总开关」控制，否则开关关了仍被强制刷（2026-08-27 实测：关开关推 380 仍升）。
                // 仅开关开时才无条件接管老顽固；关则退化为等用户手动点。
                return _isForceReloadEnabled().then(enabled => {
                    if (!enabled) return; // 开关关 → 不强制接管，尊重用户关闭意图
                    self.skipWaiting();
                    return self.clients.claim().then(() =>
                        self.clients.matchAll({ includeUncontrolled: true }).then(cls => {
                            // 接管老顽固页面：仅发 FORCE_RELOAD 消息，升级决策交页面侧
                            // （前台弹气泡由用户确认、挂托盘才静默强刷，前置落盘不丢数据）。
                            cls.forEach(c => {
                                try {
                                    c.postMessage({ type: 'FORCE_RELOAD', silent: true, auto: true });
                                } catch (e) {}
                            });
                        })
                    );
                });
            }
        })
        // 兜底逻辑已在上方"registration.active 存在"分支完成（对有旧 SW 的客户端强推 navigate）。
        // 注意："CACHE_VERSION < 基线" 这种判断在 SW 侧无意义——新 SW 文件里的 CACHE_VERSION 就是最新的，
        // 老顽固加载新 SW 后本地 CACHE_VERSION 永远 >= 基线。真正的"基线强推"靠上方旧 SW 接管分支。
        .catch(() => {})
    );
});

// 读索引 Gist 的 forceReloadEnabled（公开 raw，无需 token），开关开则主动激活新 SW + 发 FORCE_RELOAD
async function _maybeForceReload() {
    if (!(self.registration && self.registration.active)) return; // 首次安装不强制
    const enabled = await _isForceReloadEnabled();
    // 🔴 2026-08-27 修复：开关关时也要让新 SW 接管（skipWaiting），否则新 SW 一直 waiting 不 activate，
    //   → 轮询 _pollLatestVersion 不跑 → 开关关时永远不自动弹气泡（需手动刷新才行）。
    //   接管页面本身安全（升级决策在页面侧且升级前落盘）；开关只控制"是否自动升"，不影响"是否接管+轮询"。
    //   开关关 → 接管但不发 FORCE_RELOAD（发消息交给轮询，带正确的 auto=false 让页面仅弹气泡不升）。
    //   开关开 → 接管并立即发 FORCE_RELOAD（auto=true，页面侧按静默规则升）。
    self.skipWaiting();
    if (!enabled) return;
    // 开关开：立即通知所有页面（页面侧按静默规则升级，绝不弹气泡）
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach(client => client.postMessage({ type: 'FORCE_RELOAD', silent: true }));
}

// 🔴 读写即强推：新 SW 已接管后，利用老顽固高频读写（每次 GET 请求过 SW）触发节流版版本检查，
// 发现线上版本 > 本地立即 navigate 强拽所有页面升级（无需旧 app-core 配合、不依赖功能开关）。
// 节流 30s：老顽固读写风暴下不会每请求都 fetch 线上 sw.js。
let __lastTrafficCheck = 0;
async function _maybeForceOnTraffic() {
    const now = Date.now();
    if (now - __lastTrafficCheck < 30000) return; // 30s 内只查一次
    __lastTrafficCheck = now;
    if (!(self.registration && self.registration.active)) return;
    let latest = '';
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        const r = await fetch(ONLINE_SW_URL + '?_=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
            const txt = await r.text();
            const m = /const CACHE_VERSION\s*=\s*'([^']+)'/.exec(txt);
            if (m) latest = m[1];
        }
    } catch (e) { return; }
    if (!latest) return;
    // 🔴 修复版本号倒挂死锁：旧逻辑 `线上 <= 本地 就跳过`，当用户浏览器残留了比线上更高的 SW 版本（如本地 dev / 历史 617）时，
    // 轮询永远判定"无新版本" → 既不弹气泡也不拉新代码。改为仅「版本号完全相同」才跳过，其余（含线上 < 本地 的倒挂）一律触发接管更新，
    // 让高版本残留 SW 也能被线上权威版本接管，根治"刷新也拿不到更新"。
    if (_versionNum(latest) === _versionNum(CACHE_VERSION)) return; // 无新版本不骚扰
    // 🔴 修复：读写流量触发的强刷也要受「强制更新总开关」控制（开关关则不强制，尊重用户关闭意图）。
    const enabled = await _isForceReloadEnabled();
    if (!enabled) return;
    console.log('[SW] 读写流量触发：检测到线上新版本', latest, '当前', CACHE_VERSION, '→ 发 FORCE_RELOAD（auto=' + enabled + '），由页面侧判定');
    self.skipWaiting();
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach(client => {
        try { client.postMessage({ type: 'FORCE_RELOAD', silent: true, auto: enabled }); } catch (e) {}
    });
}

// ============================================================
// 激活事件：只删除"旧版本"运行时缓存，保留当前版本缓存（避免 reload 时空窗蓝屏）
// 🔴 2026-09-22 新增：删除前先把【当前 index.html 引用的内容哈希版文件】从旧缓存搬进新缓存 ——
//    这些 URL 带内容指纹、内容必然没变，搬过来 = 更新后没变的文件不用重下（小更新秒开的关键）。
//    搬运失败/拿不到 index.html 就跳过（等同旧行为：首开重下），绝不引入坏缓存。
// ============================================================

// 从旧 runtime 缓存里搬运当前版本引用的哈希版文件（URL 相同才搬，保证内容一致）
async function _preserveCurrentHashedAssets() {
    try {
        const idxUrl = new URL('index.html', self.registration.scope);
        const r = await fetch(idxUrl.href + '?_=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        let html = await r.text();
        // 🔴 2026-12-06：CDN 部署期会返回截断 index.html（320KB vs 正常 ~397KB），
        //    若据此复制缓存，只会保留前几个哈希资源 → 启动变 3/20 全量重下。
        //    兜底：线上 HTML 引用哈希资源 <15 个时，改用旧缓存里完整的 index.html 提取列表。
        const countRefs = function (t) { const mm = t.match(/(?:src|href)="[^"?]+\.(?:js|css)\?v=h[0-9a-f]{8}"/g) || []; return mm.length; };
        if (countRefs(html) < 15) {
            const oldNames = (await caches.keys()).filter((n) => n.endsWith('-runtime') && n !== CACHE_RUNTIME);
            for (const n of oldNames) {
                const oldHtml = await (await caches.open(n)).match(idxUrl.href);
                if (oldHtml && countRefs(await oldHtml.clone().text()) > countRefs(html)) {
                    html = await oldHtml.text();
                    break;
                }
            }
        }
        const dst = await caches.open(CACHE_RUNTIME);
        // 🔴 2026-09-22 断网兜底②：把 index.html 本体也存进新缓存 —— 导航请求在线时因目录 URL 重定向，
        //    响应无法按原键写入缓存（重定向响应不可存）→ 缓存里从来没有 HTML → 断网打开直接 ERR_FAILED（用户实测）。
        //    这里用"干净合成 Response"存两种键（/index.html 与目录根），断网回退时任意一个都能打开。
        //    activate 一定发生在联网时（SW 更新本身就要联网下载）→ 每次升级都会刷新这份 HTML。
        try {
            const htmlKeys = new Set([idxUrl.href, new URL('./', self.registration.scope).href]);
            const durableHtml = await caches.open(CACHE_ASSETS);
            for (const k of htmlKeys) {
                try {
                    const htmlResp = new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
                    await dst.put(k, htmlResp.clone());
                    // 🔴 2026-12-12：HTML也镜像到持久缓存，导航走CACHE_ASSETS → 升级清runtime也不丢 → 永远秒开
                    await durableHtml.put(k, htmlResp.clone());
                } catch (e) {}
            }
        } catch (e) {}
        const urls = new Set();
        const re = /(?:src|href)="([^"?]+\.(?:js|css))\?v=h[0-9a-f]{8}"/g;
        let m;
        while ((m = re.exec(html))) urls.add(new URL(m[1], idxUrl).href);
        if (!urls.size) return;
        const oldNames = (await caches.keys()).filter((n) => n.endsWith('-runtime') && n !== CACHE_RUNTIME);
        let copied = 0;
        // 🔴 2026-12-12：hash文件已改走跨版本持久缓存 CACHE_ASSETS，activate时顺手把当前版本引用
        //    的hash文件镜像进去(优先新runtime，其次旧runtime)，避免改版后首次打开还要全量重下。
        const durable = await caches.open(CACHE_ASSETS);
        for (const u of urls) {
            let hit = await dst.match(u);                    // 新runtime(本次activate前已可能预置)
            if (!hit) {
                for (const n of oldNames) {
                    hit = await (await caches.open(n)).match(u);
                    if (hit) break;
                }
            }
            if (hit) {
                try { await dst.put(u, hit.clone()); copied++; } catch (e) {}
                try { await durable.put(u, hit.clone()); } catch (e) {}  // 镜像到持久缓存
            }
        }
        console.log('[SW] activate：从旧缓存保留当前版本引用的哈希文件 ' + copied + '/' + urls.size + ' + index.html（断网可开）');
    } catch (e) { /* 保留失败不影响升级，只是首次打开重下 */ }
}

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async function () {
            try {
                const durable = await caches.open(CACHE_ASSETS);
                const flag = '__chunkbug_cleaned_20261216';
                if (await durable.match(flag)) return;
                const keys = await durable.keys();
                const jsKeys = keys.filter(function (k) { return /\.js($|\?)/i.test(k.url); });
                await Promise.all(jsKeys.map(function (k) { return durable.delete(k); }).concat([durable.put(flag, new Response('1'))]));
                console.log('[SW] 已清理分块bug残缺JS缓存 ' + jsKeys.length + ' 条');
            } catch (e) {}
        })()
        .then(() => _preserveCurrentHashedAssets())
            .catch(() => {})
            .then(() => caches.keys())
            .then((cacheNames) => {
                return Promise.all(
                    cacheNames
                        // 🔴 P0（2026-08-27 白屏）：删除【所有】旧 runtime 缓存；
                        //    2026-09-22 起删除前已把当前版本引用的哈希文件搬进新缓存（见 _preserveCurrentHashedAssets）。
                        //    🔴 2026-09-22 修复（e2e 抓到）：原过滤把【当前版本】的新缓存也删了 → preserve 白搬、
                        //    每次更新后仍全量重下。必须排除 CACHE_RUNTIME 本身。
                        .filter((name) => name.endsWith('-runtime') && name !== CACHE_RUNTIME)
                        .map((name) => caches.delete(name))
                );
            }).then(() => {
                // 拿下所有页面控制权（NEW_VERSION_READY 已在 install 阶段发给现有页面，这里不再重复发，避免更新后重复弹气泡）
                return self.clients.claim();
            })
    );
    // 🔴 启动 SW 主动轮询：每 5 分钟探测线上 sw.js 最新版本，发现更新且功能开关开则推页面静默强刷。
    // 解决「页面一直开着不 reload 就不自动升级」的缺口（P3/最小化托盘场景）。仅激活后启动一次，避免重复定时器。
    if (!self.__versionPollStarted) {
        self.__versionPollStarted = true;
        _pollLatestVersion(); // 激活后立即查一次（不等 5 分钟）
        setInterval(_pollLatestVersion, 5 * 60 * 1000);
    }
});

// ============================================================
// 请求拦截
// ============================================================

// 🔴 2026-09-22 内容哈希版 URL（CI 把 ?v=CI_AUTO 换成 h<文件sha256前8位>）：
//    URL 不变 = 内容必然没变 → 可以放心 cacheFirst 秒回，缓存永远不可能是"过期的旧文件"，
//    也就不会复发 2026-08-27 那类「旧缓存缺新函数」白屏 —— 那次事故才被迫把 JS 全改成 networkFirst（每次打开都重下）。
const HASHED_URL_RE = /\.(?:js|css)\?v=h[0-9a-f]{8}$/;
function _isHashedAsset(url) { return HASHED_URL_RE.test(url.pathname + url.search); }

// CacheFirst：有缓存直接回（仅用于内容哈希版 URL）；没有再联网并写入缓存；断网时回退缓存。
async function cacheFirst(request, cacheName, offline) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    if (cached) return cached;

    // 🔴 2026-12-07「无加速电脑黑屏」兜底：新版hash文件缓存里没有 + 网络拿不到时，
    //    按文件名(去掉?v=hash)找缓存里任意旧版本返回。宁可用旧版脚本把界面渲染出来，也不让用户盯黑屏。
    async function _fallbackByFilename() {
        try {
            const u = new URL(request.url);
            const name = u.pathname.split('/').pop() || '';
            if (!name) return undefined;
            const keys = await cache.keys();
            for (const k of keys) {
                try {
                    const ku = new URL(k.url);
                    if (ku.origin === u.origin && ku.pathname === u.pathname && (ku.pathname.split('/').pop() || '') === name) {
                        const hit = await cache.match(k);
                        if (hit) { console.log('[SW] 用缓存旧版兜底 ' + name + '：' + (ku.search || '(无参)')); return hit; }
                    }
                } catch (e) {}
            }
        } catch (e) {}
        return undefined;
    }

    if (offline) {
        const fb = await _fallbackByFilename();
        if (fb) return fb;
        return undefined;   // 该文件从未被缓存过
    }
    try {
        const resp = await fetch(request);
        if (resp && (resp.ok || resp.type === 'opaque')) { try { await cache.put(request, resp.clone()); } catch (e) {} }
        return resp;
    } catch (e) {
        const fb = await cache.match(request);
        if (fb) return fb;
        const old = await _fallbackByFilename();
        if (old) return old;
        throw e;
    }
}

// 🔴 2026-12-08 管理员调试模式：开启后本机所有静态资源强制走网络(不读缓存)，普通用户不受影响。
//    标志存 CacheStorage，SW 重启也在；只存这台机器，不联网不影响别人。
const DEV_MODE_CACHE = 'tfjl-dev-mode';
const DEV_MODE_KEY = '/__tfjl_dev_network_first';
let _devMode = false;
function _readDevMode() {
    return caches.open(DEV_MODE_CACHE).then((c) => c.match(DEV_MODE_KEY))
        .then((r) => { _devMode = !!(r && r.ok); return _devMode; })
        .catch(() => false);
}
_readDevMode();

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    // 🔴 调试模式：同源静态资源(js/css/html)强制 networkFirst，不读缓存。网络失败才回退缓存。
    try {
        const u = new URL(request.url);
        const _isDocReq = request.mode === 'navigate' || request.destination === 'document';
        if (_devMode && u.origin === self.location.origin && (/\.(js|css|html?)$/i.test(u.pathname) || _isDocReq)) {
            // 加时间戳绕开 Pages CDN 缓存，确保拿到刚推的最新内容
            u.searchParams.set('_dev', String(Date.now()));
            const freshReq = new Request(u.toString(), { cache: 'no-store', headers: request.headers });
            event.respondWith(
                _timeoutFetch(freshReq).then((resp) => {
                    if (resp && resp.ok) return resp; // 不写缓存，避免污染
                    return caches.match(request).then((hit) => hit || resp);
                }).catch(() => caches.match(request))
            );
            return;
        }
    } catch (e) {}

    // 🔴 读写即强推：老顽固客户端（如"与时俱进"）一直后台挂机、读写量极大但不 reload 页面，
    // 永远不会主动加载新 SW。利用它「每次心跳/读写都过 SW fetch 拦截」的特点——
    // 新 SW 一旦接管（哪怕靠浏览器周期检查碰巧加载），之后它每一次 GET 请求经过 SW 都会触发
    // 一次节流的版本检查，发现线上更新立即 navigate 强拽升级。这样「被周期检查加载新 SW 后，
    // 下一次读写请求就立刻升」，而非再等一个 24h 周期。节流 30s 防止读写风暴刷爆请求。
    _maybeForceOnTraffic();

    const url = new URL(request.url);

    // 🔴 2026-09-22 离线快速通道：系统明确离线（navigator.onLine === false）时，后面所有策略直接走缓存，
    //    不再等网络超时（真禁网 fetch 虽快失败，但"假连接"会吃满 8 秒 NET_TIMEOUT）。在线状态由 online 事件与真实请求自行纠正。
    let _offline = false;
    try { _offline = (self.navigator && self.navigator.onLine === false); } catch (e) {}

    // 放行「SW 主动轮询线上 sw.js」这一个请求（SW 自己发的 fetch 本不会过自己的 fetch 事件，这里再精确兜一层，
    // 避免以后又写成整域豁免）。其余同源资产照常走缓存。
    if (url.hostname.includes('gyq-svip.github.io') && url.pathname.endsWith('/sw.js')) return;

    // 不缓存 API 请求
    if (NEVER_CACHE.some(pattern => url.hostname.includes(pattern))) {
        return;
    }

    // 🔴 2026-12-12「仅一次走网络」：forceRefreshLatest发来FORCE_NETWORK_ONCE后，本次加载所有同源静态资源
    //    强制回源(networkFirst)+把新版写进CACHE_ASSETS。不清缓存→皮肤/未变文件保留→不开VPN也不会全量重下。
    //    只对本站资源生效；30秒后标记自动失效(消息监听里设的定时器)。
    if (self.__forceNetOnce && url.origin === self.location.origin && request.method === 'GET') {
        event.respondWith(networkFirst(request, CACHE_ASSETS, false));
        return;
    }

    // 🔴 内置背景图（bg/…）：走"跨版本保留"的 CACHE_ASSETS —— 首拉后无论多少次部署/升级都不再重下。
    if (url.pathname.indexOf('/bg/') >= 0) {
        event.respondWith(staleWhileRevalidate(request, CACHE_ASSETS, _offline));
        return;
    }

    // 🔴 2026-10-29 背景主题视频/封面（Gitee bg-themes 发行版）：跨版本专用缓存 tfjl-bgmedia。
    //    Gitee 下载链路全程 Cache-Control:no-cache（302→302→200 每一跳都带）→ 浏览器 HTTP 缓存完全失效，
    //    导致网页版每次播放都重拉几十 MB。视频/封面是内容不变文件（下架重传必换 id），整包缓存安全；
    //    缓存名不带 -runtime 后缀 → activate 清理时不误删。
    //    注意：Gitee 无 CORS 头 → 只能 no-cors opaque 响应（Cache API 可存可用，JS 读不了 body）；
    //    视频元素的 Range 请求一律忽略 Range 取全量 200 应答（浏览器接受 200 应答 Range 请求），保证播放/循环/seek 可用。
    if (url.hostname === 'gitee.com' && url.pathname.indexOf('/releases/download/bg-themes/') >= 0) {
        event.respondWith((async () => {
            try {
                const cache = await caches.open('tfjl-bgmedia');
                const cached = await cache.match(request.url, { ignoreVary: true });
                if (cached) return cached;
                const resp = await fetch(request.url, { method: 'GET', mode: 'no-cors', cache: 'no-store' });
                if (resp && (resp.type === 'opaque' || resp.ok)) {
                    try { await cache.put(request.url, resp.clone()); } catch (e) {}
                }
                return resp;
            } catch (e) {
                return fetch(request);
            }
        })());
        return;
    }

    // 皮肤元数据 JSON（cards/fusions/skin-attributes/registry 等）随时随版本变动，
    // 且 github.io 偶发不可达时 networkFirst 会回退到旧缓存 → 导致「英雄卡消失」（如 水人）。
    // 故这些 JSON 永远直连拿最新，不走 SW 缓存；图片 .skin/.png 仍走 SWR 离线可用。
    if (url.hostname.includes('github.io') && url.pathname.includes('/skins/') && url.pathname.endsWith('.json')) {
        return;
    }

    // 🔴 2026-09-22 内容哈希版 JS/CSS：cacheFirst（URL 即内容指纹 → 缓存不可能过期）。
    //    这是"打开秒开 + 小更新只下变化文件"的关键；其余 JS/CSS 维持 networkFirst（旧行为）。
    // 🔴 2026-12-12 根治「不开VPN时EXE卡在16/22文件」：带内容hash的JS/CSS改用跨版本持久缓存 CACHE_ASSETS。
    //    URL带内容指纹(?v=h<8位>)，内容变hash必变→缓存里的旧文件永不过期；新版用新URL自动拉新，
    //    hash没变的旧文件直接命中缓存→版本更新不再全量重下22个文件→不开VPN也不卡。
    //    activate只删*-runtime缓存，CACHE_ASSETS永久保留(22个文件约5.9MB，可控)。
    //    历史：2026-08-27白屏事故的根因是"旧缓存JS缺新函数"，内容hash机制正是为解决它而生，故cacheFirst安全。
    if (_isHashedAsset(url)) {
        event.respondWith(cacheFirst(request, CACHE_ASSETS, _offline));
        return;
    }

    // 🔴 2026-12-11 修复「不开VPN时主页右下角阵容识别入口消失」：
    //    recognize.js/app-deepsea.js/app-skinmaker.js 由 loader.js 空闲懒加载，URL是?v=8(非内容hash)，
    //    旧逻辑落进 networkFirst 8秒超时→不开VPN加载失败→recognize.js没执行→它创建的📷浮窗按钮就没了。
    //    这三个是独立功能模块(不参与首屏渲染)，缓存旧的顶多功能略旧、不会白屏 → 用 cacheFirst 秒回。
    //    注意：用 CACHE_RUNTIME(会随版本清)，避免真更新后永久卡旧版；无缓存时照常联网拉新的。
    if (/\/(recognize|app-deepsea|app-skinmaker)\.js(\?|$)/.test(url.pathname)) {
        event.respondWith(cacheFirst(request, CACHE_RUNTIME, _offline));
        return;
    }

    // 🔴 英雄 Spine 动画资源（data/hero-spine/ skeleton.json/atlas.txt/p*.png）：
    // 内容随版本稳定，但 request.destination 为空会被下方「其他 GET」归入 networkFirst，
    // 导致每次打开详情都重新联网拉（github.io 国内慢 → 几秒延迟）。资产走 cacheFirst + 持久 assets 缓存
    // （跨部署保留，不再因每次 CACHE_VERSION+1 清空而全部重下）。
    //
    // 🔴 2026-11-04 修复「网页版正常、桌面 APP 的模型仍然错/飞起」：
    //   index.json 之前也走 cacheFirst —— 而 cacheFirst 会**无视请求里的 cache:'no-store'**
    //   （cache.match 命中就直接 return）。桌面端启动时 `_idxPromise` 与「本地补配置」的
    //   `fetch(..., {cache:'no-store'})` 都读这份清单，于是**永远拿到首次缓存下来的旧清单**：
    //     ① 旧清单缺 modelHideSlots → 死神 fashi 的 shen01/shen02 特效槽不隐藏 → 模型飞起；
    //     ② 旧清单缺 modelNoDedupe → 光精灵 玉玺/令牌/金饭碗 的本体被 dedupe 当重复槽删掉 → 面板不显示。
    //   清单只有 ~90KB 且是「配置真源」，必须每次回源 → 改为 networkFirst。
    //   骨骼/图集/贴图仍走 cacheFirst（文件名不变但内容由整包版本决定，跨部署保留省流量）。
    if (url.pathname.indexOf('/data/hero-spine/') >= 0) {
        const _isSpineIndex = url.pathname.endsWith('/data/hero-spine/index.json')
        if (_isSpineIndex) {
            // 🔴 缓存键归一化：页面侧为绕开旧 SW 的 cacheFirst，会给清单加 `?t=<时间戳>`。
            //   若直接按带参 URL 写缓存，每打开一次就多存一条 90KB 清单（CACHE_RUNTIME 无限膨胀）。
            //   这里统一用「去掉查询串 + cache:'no-store'」的请求去回源：
            //   缓存键恒定、且一定走网络（Pages 的 HTTP 缓存也绕开）。
            const _cleanReq = new Request(url.origin + url.pathname, { cache: 'no-store' })
            event.respondWith(networkFirst(_cleanReq, CACHE_RUNTIME, _offline))
        } else {
            event.respondWith(cacheFirst(request, CACHE_ASSETS, _offline))
        }
        return;
    }

    // 🔴 2026-12-12 改为真正的"缓存优先秒开 + 后台更新"（用户明确要求）：
    //    HTML/JS/CSS 全部 staleWhileRevalidate —— 先返回缓存立即显示，后台静默拉新。
    //    为什么现在安全(2026-08-27白屏事故不再复发)：① 所有JS/CSS都带内容hash(?v=h<8位>)，
    //    旧HTML引用的旧hash JS整套都在CACHE_ASSETS永久缓存里，是一套完整配套版本，缺函数的错配不可能发生；
    //    ② 新版HTML引用新hash→缓存没有→后台拉新存好→下次打开即新版。
    //    管理员调试模式(上面_devMode)仍强制走网络不读缓存，便于测试。
    // 🔴 HTML本体也放CACHE_ASSETS持久缓存(与它引用的hash JS同一份永久缓存)——activate清runtime时HTML不被清，
    //    保证升级后首次打开仍命中旧HTML秒开(旧HTML配旧hash JS是完整配套版本，不会白屏)。
    if (request.mode === 'navigate' || request.destination === 'document') {
        event.respondWith(staleWhileRevalidate(request, CACHE_ASSETS, _offline));
        return;
    }
    if (['script', 'style'].includes(request.destination)) {
        event.respondWith(staleWhileRevalidate(request, CACHE_RUNTIME, _offline));
        return;
    }
    // 图片/字体等静态资源：StaleWhileRevalidate（缓存秒开 + 后台更新）
    if (['image', 'font', 'manifest'].includes(request.destination)) {
        event.respondWith(staleWhileRevalidate(request, CACHE_RUNTIME, _offline));
        return;
    }

    // 其他 GET：NetworkFirst
    event.respondWith(networkFirst(request, CACHE_RUNTIME, _offline));
});

// ============================================================
// StaleWhileRevalidate：先返回缓存（秒开），后台拉新
// ============================================================
// 网络请求超时保护：超过 TIMEOUT 毫秒放弃线上，避免 SW 被慢网络卡死（之前无超时 → 缓存清空后无限等线上 → 白屏/卡死）
const NET_TIMEOUT = 8000;
// 🔴 2026-12-11 导航HTML专用短超时3秒：不开VPN时GitHub Pages连接要卡满8秒才回退缓存→EXE打开费劲。
//    JS/CSS都是内容哈希版(cacheFirst秒开)，HTML缓存旧一点无妨(它只是壳，真正内容由hash JS决定)。
const NAV_TIMEOUT = 3000;
function _timeoutFetch(request, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || NET_TIMEOUT);
    return fetch(request, { cache: 'no-store', signal: ctrl.signal })
        .finally(() => clearTimeout(timer));
}

// 🔴 2026-12-16 断点续传：国内丢包严重时，2.6MB 的 app-core.js 单次完整请求几乎必然超时
//    （实测 30 秒仍失败），导致 SW 回退旧缓存 → 用户永远拿不到新功能（如圣化）。
//    解法：HTTP Range 分块下载（GitHub Pages 支持 206 + Accept-Ranges: bytes），
//    每块 256KB、失败重试 3 次，只重传失败块，最后拼成完整 Response。
const CHUNK_SIZE = 128 * 1024; // 实测 256KB 在 50% 丢包下仍有块必失败，降到 128KB
async function _fetchChunked(url, timeoutMs) {
    const headers = {};
    // 先 HEAD 拿总大小（轻量，丢包下也能过）
    let total = 0;
    try {
        const hr = await fetch(url, { method: 'HEAD', cache: 'no-store' });
        if (hr.ok) {
            const len = Number(hr.headers.get('Content-Length') || 0);
            const ar = hr.headers.get('Accept-Ranges') || '';
            if (len > CHUNK_SIZE && ar.indexOf('bytes') >= 0) total = len;
        }
    } catch (e) {}
    if (!total) return null; // 不支持 Range 或文件小 → 交给普通逻辑
    const parts = [];
    // 构造所有块任务，但串行分批执行（并发 2）——并发过高在丢包网络上互相抢带宽反而全失败
    const tasks = [];
    for (let start = 0; start < total; start += CHUNK_SIZE) {
        const end = Math.min(start + CHUNK_SIZE, total) - 1;
        tasks.push({ start: start, end: end });
    }
    const _downloadOne = async function (task) {
        let lastErr = null;
        for (let attempt = 0; attempt < 5; attempt++) {
            const ctrl = new AbortController();
            const timer = setTimeout(function () { ctrl.abort(); }, 15000);
            try {
                const rr = await fetch(url, { headers: { Range: 'bytes=' + task.start + '-' + task.end }, cache: 'no-store', signal: ctrl.signal });
                if (!rr.ok && rr.status !== 206) throw new Error('HTTP ' + rr.status);
                const ab = await rr.arrayBuffer();
                if (ab.byteLength !== task.end - task.start + 1) throw new Error('块大小不符 ' + ab.byteLength);
                clearTimeout(timer);
                return { start: task.start, buf: ab };
            } catch (e) {
                clearTimeout(timer);
                lastErr = e;
            }
        }
        throw lastErr || new Error('块下载失败');
    };
    try {
        const results = [];
        for (let i = 0; i < tasks.length; i += 2) {
            const batch = tasks.slice(i, i + 2);
            const batchRes = await Promise.all(batch.map(_downloadOne));
            batchRes.forEach(function (r) { results.push(r); });
        }
        results.sort(function (a, b) { return a.start - b.start; });
        results.forEach(function (r) { parts.push(new Uint8Array(r.buf)); });
        let out = new Uint8Array(total), off = 0;
        parts.forEach(function (part) { out.set(part, off); off += part.length; });
        // 🔴 2026-12-16：通知页面记录「本次大JS走的是断点续传」→ 连接状态面板可见（判断运气还是修复生效）
        try {
            self.clients.matchAll({ type: "window", includeUncontrolled: false }).then(function (cls) {
                cls.forEach(function (c) { c.postMessage({ type: "CHUNKED_OK", name: (url.split("/").pop() || "").split("?")[0], kb: Math.round(total / 1024), at: Date.now() }); });
            }).catch(function () {});
        } catch (e) {}
        return new Response(out, { status: 200, headers: { 'Content-Type': 'application/javascript; charset=utf-8' } });
    } catch (e) {
        console.warn('[SW] 分块下载失败，回退普通请求:', url, e && e.message);
        return null;
    }
}

// 🔴 2026-12-12：后台拉到新HTML后，把新HTML引用的hash资源也预取进CACHE_ASSETS。
//    否则下次打开命中新HTML→引用新hash JS→缓存没有→又要联网→不开VPN又卡。
//    静默预取、失败不影响使用（资源访问时cacheFirst会再拉一次）。
async function _prefetchHashedAssets(htmlText, baseUrl) {
    try {
        const re = /(?:src|href)="([^"?]+\.(?:js|css))\?v=h[0-9a-f]{8}"/g;
        const urls = new Set();
        let m;
        while ((m = re.exec(htmlText))) urls.add(new URL(m[1], baseUrl).href);
        if (!urls.size) return;
        const durable = await caches.open(CACHE_ASSETS);
        await Promise.all([...urls].map(async function (u) {
            try {
                if (await durable.match(u)) return;              // 已有缓存跳过
                const r = await _timeoutFetch(new Request(u, { cache: 'no-store' }));
                if (r && r.ok) await durable.put(u, r.clone());  // 静默存好，下次秒开
            } catch (e) {}
        }));
        console.log('[SW] 后台预取新版本hash资源 ' + urls.size + ' 个完成');
    } catch (e) {}
}

function staleWhileRevalidate(request, cacheName, offline) {
    return caches.open(cacheName).then((cache) => {
        // 🔴 导航请求带查询串(?t=强刷)时精确匹配会落空 → ignoreSearch兜底，保证秒开不失效
        const isDoc = request.mode === 'navigate' || request.destination === 'document';
        const doMatch = function () {
            return cache.match(request).then(function (hit) {
                return hit || (isDoc ? cache.match(request.url.split('?')[0], { ignoreSearch: true }) : undefined);
            });
        };
        return doMatch().then((cachedResponse) => {
            // 🔴 2026-09-22 离线快速通道：有缓存直接回；没有也不空耗网络（undefined → 浏览器报 404/失败，属正常）
            if (offline) return cachedResponse;
            // 有缓存：立即返回秒开，后台静默更新（不阻塞页面）
            if (cachedResponse) {
                _timeoutFetch(request).then(async (networkResponse) => {
                    if (networkResponse && networkResponse.status === 200) {
                        const cachedClone = cachedResponse.clone();
                        const cachedText = await cachedClone.text();
                        const networkClone = networkResponse.clone();
                        const networkText = await networkClone.text();
                        if (cachedText !== networkText) {
                            cache.put(request, new Response(networkText, {
                                status: networkResponse.status,
                                statusText: networkResponse.statusText,
                                headers: networkResponse.headers
                            }));
                            // 🔴 2026-12-12 新HTML后台预取其引用的新hash资源，保证下次打开真正秒开
                            if (request.mode === 'navigate' || request.destination === 'document' || /\.html?$/i.test(new URL(request.url).pathname)) {
                                _prefetchHashedAssets(networkText, request.url);
                            }
                            // 🔴 2026-08-30 修复：图片/字体更新不再发 NEW_VERSION_READY，
                            //   避免皮肤图片更新触发版本气泡反复弹出。只有 HTML/JS/CSS（networkFirst）
                            //   的变化才需要提示用户刷新，图片静默更新即可。
                        }
                    }
                }).catch(() => { /* 超时/失败：保留旧缓存，不影响页面 */ });
                return cachedResponse;
            }
            // 无缓存：带超时拉线上，超时则回退（不无限等待）
            return _timeoutFetch(request).then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200) {
                    cache.put(request, networkResponse.clone());
                }
                return networkResponse;
            }).catch(() => cache.match(request));
        });
    });
}

// ============================================================
// NetworkFirst：优先网络（保证永远拿到最新脚本），失败/超时回退缓存
// 注意：此处【不再】因「缓存文本 ≠ 网络文本」发 NEW_VERSION_READY 气泡——
// 该比对在 SW 安装初期缓存尚未预热时必然不一致，导致每次升级后重复弹气泡（bug）。
// 「发现新版本」气泡统一由 install 阶段（有旧 SW 时）与 _pollLatestVersion 轮询（受功能开关控制）负责。
// ============================================================
// 断网/超时时的回退匹配：精确键 → （导航请求）index.html 多键位（忽略查询参数）
async function _matchNavFallback(cache, request) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate' || request.destination === 'document') {
        const cands = [];
        try { cands.push(new URL('index.html', request.url).href); } catch (e) {}
        try { cands.push(new URL('./', request.url).href); } catch (e) {}
        try { cands.push(new URL('index.html', self.registration.scope).href); } catch (e) {}
        try { cands.push(new URL('./', self.registration.scope).href); } catch (e) {}
        for (const u of cands) {
            try { const hit = await cache.match(u, { ignoreSearch: true }); if (hit) return hit; } catch (e) {}
        }
    }
    return undefined;
}

function networkFirst(request, cacheName, offline, timeoutMs) {
    return caches.open(cacheName).then((cache) => {
        // 🔴 2026-09-22 离线快速通道：系统明确离线时跳过必然失败的网络尝试，直接回退缓存（0 秒）
        if (offline) return _matchNavFallback(cache, request);
        const isNav = (request.mode === 'navigate' || request.destination === 'document');
        // 🔴 2026-12-16 紧急撤销分块：GitHub Pages 对 JS 做 gzip，HEAD 的 Content-Length 是压缩后大小，
        //    Range 返回的是解压后数据 → 按压缩大小分块拼出来的 JS 是残缺的 → 执行报错 → 全站卡死。
        //    实测：正常 app-core.js 2.3M 字符，HEAD 报 636KB(压缩)，分块拼出 557KB 且尾部断在半个中文字符。
        //    恢复普通请求（有超时兜底回退缓存），不再写坏缓存。
        return _timeoutFetch(request, timeoutMs).then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
                // 仅更新缓存，不比较文本、不弹气泡
                cache.put(request, networkResponse.clone()).catch(() => {});
                // 🔴 2026-09-22 断网兜底③：导航 HTML（如目录 URL → GitHub Pages 30x 重定向）的响应
                //    无法按原始键写入缓存（重定向响应不可存）→ 缓存里从来没有 HTML → 断网打开直接 ERR_FAILED。
                //    这里合成一份"干净"Response 存为 index.html 键，保证断网回退永远有 HTML 可用。
                if (isNav) {
                    networkResponse.clone().text().then((txt) => {
                        return cache.put(new URL('index.html', request.url).href,
                            new Response(txt, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
                    }).catch(() => {});
                }
            }
            return networkResponse;
        }).catch(async () => {
            // 超时/网络失败：立即回退缓存，不让页面白屏干等
            const hit = await _matchNavFallback(cache, request);
            return hit;   // 命中返回缓存；未命中返回 undefined（维持原行为）
        });
    });
}

// ============================================================
// 消息通信
// ============================================================
self.addEventListener('message', (event) => {
    // 🔴 2026-12-12「仅一次走网络」：双击右下角/升级时发此消息，本次加载所有资源强制回源+更新缓存，
    //    不清缓存/不注销SW；30秒自动失效(防止标记卡住)，也可由FORCE_NETWORK_DONE提前清。
    if (event.data === 'FORCE_NETWORK_ONCE') {
        self.__forceNetOnce = true;
        try { clearTimeout(self.__forceNetTimer); } catch (e) {}
        self.__forceNetTimer = setTimeout(function () { self.__forceNetOnce = false; }, 60000);
        // 🔴 2026-12-16 ACK：回执给页面，确认标记已置位——页面收到后才 reload（消除 postMessage→reload 竞态）
        try { event.source && event.source.postMessage({ type: 'FORCE_NETWORK_ACK', ok: true }); } catch (e) {}
    }
    if (event.data === 'FORCE_NETWORK_DONE') {
        self.__forceNetOnce = false;
        try { clearTimeout(self.__forceNetTimer); } catch (e) {}
    }
    if (event.data === 'SKIP_WAITING') {
        self.skipWaiting();
    }
    if (event.data === 'CLEAR_CACHE') {
        caches.keys().then((names) => {
            return Promise.all(names.map((n) => caches.delete(n)));
        }).then(() => {
            if (event.source) event.source.postMessage('CACHE_CLEARED');
        });
    }
    // 页面主动询问当前 SW 缓存版本号（页面加载/controllerchange 时调用）
    if (event.data && event.data.type === 'GET_SW_VERSION') {
        if (event.source) event.source.postMessage({ type: 'SW_VERSION', version: CACHE_VERSION, deployTag: DEPLOY_TAG });
    }
    // 🔴 管理员调试模式开关（只影响本机 SW）
    if (event.data && event.data.type === 'SET_DEV_MODE') {
        const on = !!event.data.on;
        caches.open(DEV_MODE_CACHE).then((c) => {
            return on ? c.put(DEV_MODE_KEY, new Response('1')) : c.delete(DEV_MODE_KEY);
        }).then(() => {
            _devMode = on;
            if (event.source) event.source.postMessage({ type: 'DEV_MODE_SET', on: on });
        }).catch(() => { if (event.source) event.source.postMessage({ type: 'DEV_MODE_SET', on: false }); });
    }
    if (event.data && event.data.type === 'GET_DEV_MODE') {
        _readDevMode().then(() => {
            if (event.source) event.source.postMessage({ type: 'DEV_MODE_STATE', on: _devMode });
        });
    }
});
