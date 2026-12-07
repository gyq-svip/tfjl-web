// ============================================================
// 🧪 管理员调试模式开关（独立文件，不碰 app-core.js）
//   包装 renderFeatureToggles：原函数渲染完 → 追加一张「优先网络资源」开关卡片
//   开启后本机 SW 所有 js/css/html 强制走网络（失败才回缓存），只影响这台机器
// ============================================================
(function () {
    'use strict';
    let _orig = null;
    let _retry = 0;

    function postToSW(msg, cb) {
        let done = false;
        const finish = function (d) { if (!done) { done = true; cb && cb(d); } };
        // 超时兜底：SW 没注册/没响应时也要回调，避免卡片永远插不进去
        const timer = setTimeout(function () { finish(null); }, 1200);
        try {
            const sw = (navigator.serviceWorker && (navigator.serviceWorker.controller ||
                (window.__swReg && window.__swReg.active)));
            if (!sw) { clearTimeout(timer); finish(null); return; }
            const ch = new MessageChannel();
            ch.port1.onmessage = function (e) { clearTimeout(timer); finish(e.data); };
            sw.postMessage(msg, [ch.port2]);
        } catch (e) { clearTimeout(timer); finish(null); }
    }

    function cardHtml(on) {
        return '<div class="devmode-card" style="padding:12px;border:1px solid ' + (on ? 'rgba(124,252,155,.6)' : 'rgba(255,255,255,.1)') +
            ';border-radius:10px;background:' + (on ? 'rgba(124,252,155,.08)' : 'rgba(255,255,255,.03)') + ';">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">' +
            '<div style="font-size:.86rem;color:#fff;font-weight:600;line-height:1.3;">🧪 调试：优先网络资源</div>' +
            '<label style="position:relative;width:40px;height:22px;flex:0 0 auto;cursor:pointer;">' +
            '<input type="checkbox" id="devModeSwitch" ' + (on ? 'checked' : '') + ' style="opacity:0;width:0;height:0;">' +
            '<span id="devModeSlider" style="position:absolute;inset:0;background:' + (on ? '#4caf50' : '#555') +
            ';border-radius:22px;transition:.2s;"><span style="position:absolute;left:3px;top:3px;width:16px;height:16px;background:#fff;border-radius:50%;transition:.2s;' + (on ? 'transform:translateX(18px);' : '') + '"></span></span>' +
            '</label></div>' +
            '<div style="font-size:.72rem;color:rgba(255,255,255,.6);margin-top:8px;line-height:1.6;">' +
            '开启后<b style="color:#ffb74d;">仅这台机器</b>的网页资源优先从网络拉最新版（不走缓存），方便测试刚改的内容；断网时仍回退缓存不黑屏。<b style="color:#7cfc9b;">其他用户不受影响</b>。<br>' +
            '切换后自动刷新页面生效。</div>' +
            '<div id="devModeStatus" style="font-size:.7rem;color:#ffd700;min-height:14px;margin-top:6px;"></div>' +
            '</div>';
    }

    function appendCard() {
        const box = document.getElementById('featureTogglesContent');
        if (!box || !box.innerHTML || box.innerHTML.indexOf('正在加载') >= 0) return false;
        if (box.querySelector('.devmode-card')) return true; // 已有
        // 问 SW 当前状态
        postToSW({ type: 'GET_DEV_MODE' }, function (data) {
            const on = !!(data && data.type === 'DEV_MODE_STATE' && data.on);
            box.insertAdjacentHTML('beforeend', cardHtml(on));
            const sw = document.getElementById('devModeSwitch');
            if (sw) sw.onchange = function () {
                const val = sw.checked;
                const st = document.getElementById('devModeStatus');
                if (st) st.textContent = '⏳ 切换中…';
                postToSW({ type: 'SET_DEV_MODE', on: val }, function () {
                    setTimeout(function () { try { location.reload(); } catch (e) {} }, 300);
                });
            };
        });
        return true;
    }

    function wrap() {
        if (typeof window.renderFeatureToggles !== 'function') {
            if (_retry++ < 40) setTimeout(wrap, 250); // 等 app-core.js 加载完
            return;
        }
        _orig = window.renderFeatureToggles;
        window.renderFeatureToggles = function () {
            const r = _orig.apply(this, arguments);
            // 原函数是 async，渲染完后再追加
            Promise.resolve(r).then(function () {
                let n = 0;
                const t = setInterval(function () {
                    if (appendCard() || n++ > 20) clearInterval(t);
                }, 100);
            });
            return r;
        };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wrap);
    else wrap();
})();
