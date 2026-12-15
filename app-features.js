
        let referenceImages = [];
        let isDraggingRef = false;
        let refDragOffset = {x: 0, y: 0};

        // ==================== 活动氪金计算器 ====================
        // 🔴 2026-09-06：以下只是「内置默认」。实际生效清单由管理员在「管理员面板 → 🎪 活动道具」维护，
        //    配置存在索引 Gist 的 old_activity_items.json（全员共享，无配置时退回这里）。
        //    档位 = 材料数（cost）：改数字即改档位，填不存在的数字就是新增档位（如 604 / 1600），
        //    计算只按档位数字累加，档位多少、内部有几个道具都不影响计算。
        const ACTIVITY_SKINS = [
            // 480材料档
            { name: '巨灵神·海妖', cost: 480, category: '480' },
            { name: '金银法王·恶匪', cost: 480, category: '480' },
            { name: '电容器', cost: 480, category: '480' },
            { name: '山河社稷号', cost: 480, category: '480' },
            { name: '寂静之月号', cost: 480, category: '480' },
            { name: '浴火凤凰号', cost: 480, category: '480' },
            { name: '神剑山庄号', cost: 480, category: '480' },
            // 640材料档
            { name: '衡山掌门·巫医', cost: 640, category: '640' },
            // 720材料档
            { name: '飞龙在天号', cost: 720, category: '720' },
            // 960材料档
            { name: '东方不败·虎弓', cost: 960, category: '960' },
            { name: '魔教教主·魇', cost: 960, category: '960' },
            { name: '风暴·圣骑', cost: 960, category: '960' },
            { name: '魔化·幽灵', cost: 960, category: '960' },
            // 1280材料档
            { name: '少林掌门·咕咕', cost: 1280, category: '1280' },
        ];
        // 内置默认（供管理员页「恢复内置」与云端无配置时兜底，暴露给 app-core.js 侧的管理界面）
        window.ACTIVITY_SKINS_DEFAULT = ACTIVITY_SKINS.map(function (s) { return { name: s.name, cost: s.cost, category: String(s.cost) }; });
        const OLD_ITEMS_FILE = 'old_activity_items.json';
        const OLD_ACTIVITY_NAME_DEFAULT = '旧活动·轮回';
        const OLD_ACTIVITY_DAYS_DEFAULT = 21;
        let _oldItemsCache = null;
        let _oldItemsFlat = [];
        let _oldActivityName = OLD_ACTIVITY_NAME_DEFAULT;   // 🟢 2026-11-03 旧活动名字也由管理端维护（old_activity_items.json 的 name）
        let _oldActivityDays = OLD_ACTIVITY_DAYS_DEFAULT;   // 🟢 2026-11-03 旧活动总天数（old_activity_items.json 的 days）
        // 读云端配置（管理员维护的清单），失败/无配置 → 内置默认
        async function loadOldActivityItems(force) {
            if (_oldItemsCache && !force) return _oldItemsCache;
            try {
                const token = (typeof getGistToken === 'function') ? getGistToken() : '';
                const gid = window.TFJL_MASTER_GIST_ID || 'a32a0628bd9275f3a4922cd12cf298c9';
                if (token && typeof wallReadGistFile === 'function') {
                    const c = await wallReadGistFile(gid, OLD_ITEMS_FILE, token);
                    if (c) {
                        const d = JSON.parse(c);
                        if (d && Array.isArray(d.items) && d.items.length) {
                            _oldActivityName = String(d.name || '').trim() || OLD_ACTIVITY_NAME_DEFAULT;
                            _oldActivityDays = Math.max(1, Number(d.days) || OLD_ACTIVITY_DAYS_DEFAULT);
                            _oldItemsCache = d.items.filter(function (x) { return x && x.name; })
                                .map(function (x) { const cost = Number(x.cost) || 0; return { name: String(x.name), cost: cost, category: String(cost) }; });
                            return _oldItemsCache;
                        }
                    }
                }
            } catch (e) {}
            _oldActivityName = OLD_ACTIVITY_NAME_DEFAULT;
            _oldActivityDays = OLD_ACTIVITY_DAYS_DEFAULT;
            _oldItemsCache = window.ACTIVITY_SKINS_DEFAULT.slice();
            return _oldItemsCache;
        }
        function getOldActivityItems() { return _oldItemsCache || window.ACTIVITY_SKINS_DEFAULT; }
        function getOldActivityName() { return _oldActivityName || OLD_ACTIVITY_NAME_DEFAULT; }
        function getOldActivityDays() { return Math.max(1, Number(_oldActivityDays) || OLD_ACTIVITY_DAYS_DEFAULT); }
        // 管理员保存后调用：清缓存 → 重拉 → 重渲染
        window.__reloadOldActivityItems = async function () {
            _oldItemsCache = null;
            await loadOldActivityItems(true);
            if (typeof renderCalcSkins === 'function') await renderCalcSkins();
            if (typeof applyActivityNames === 'function') await applyActivityNames();
        };

        // ==================== 🏪 可扩展「活动 Tabs」（状元商店等） ====================
        // 需求（用户 2026-09-21）：计算器里再加一个活动 tab（结构照旧活动：选目标 / 数据参考 / 氪金计算器），
        //   并且「管理员面板 → 🎪 活动道具」里能维护这个 tab 的道具**和该 tab 的参数**——这一期活动是
        //   "按波数产出"（波数 → 碎片），波数规则和以前不一样，所以要能改参数而不是写死。
        // 存储：活动数据在索引 Gist 的 activity_tabs.json：{ tabs: [{ id, name, items:[{name,cost}], params:{...} ] }
        //   旧活动（old_activity_items.json）**保持原样不动**，两边互不影响。
        // 参数里 packs / waveRef 用「一行文本」存（管理端一个输入框即可改，避免嵌套表格 UI）：
        //   packs   = 名称:金额:材料:金卡:限购:紫卡  用 | 分隔（限购 0 = 不限；紫卡可省略，默认 0）
        //   waveRef = 档位:每日波数           用 | 分隔（纯参考展示）
        const ACTIVITY_TABS_FILE = 'activity_tabs.json';
        // 🆕 2026-11-03 「活动对战杯」（原「新活动·封神杯」）道具默认清单 = 战旗商店（皮肤/战车）。
        //   以前写死在 renderBeixiangSkins / doBeixiangCalc 里，管理员改不了、也看不到；
        //   现在并入 activity_tabs.json 的 beixiang tab → 管理端「🎪 活动道具」可增删改，用户端实时读。
        const BEIXIANG_ITEMS_DEFAULT = [
            { name: '卷帘大将·斧客', cost: 480 },
            { name: '小白龙·剑客', cost: 480 },
            { name: '电容器', cost: 480 },
            { name: '富甲天下号', cost: 480 },
            { name: '银河之光', cost: 480 },
            { name: '走马江湖号', cost: 480 },
            { name: '泰山掌门·闪', cost: 640 },
            { name: '衡山掌门点骨弓', cost: 640 },
            { name: '一指名医·死神', cost: 640 },
            { name: '狮王争霸号', cost: 720 },
            { name: '花果神山号', cost: 720 },
            { name: '魔化·火灵', cost: 960 },
            { name: '风暴·小炮', cost: 1280 },
            { name: '风清扬·天使', cost: 1280 },
            { name: '随机龙珠', cost: 1600 }
        ];
        const ACTIVITY_TABS_DEFAULT = [
            // 🆕 活动对战杯：玩法固定（每日 5 局、赢6输2、礼包固定），所以 noParams=true 不显示波数参数编辑器；
            //   只需要能改「活动名字/标题」和「战旗商店道具清单」。
            {
                id: 'beixiang',
                name: '活动对战杯',
                title: '第四话·丐帮 · 活动对战杯',
                icon: '🆕',
                noParams: true,
                items: BEIXIANG_ITEMS_DEFAULT.map(function (x) { return { name: x.name, cost: x.cost }; }),
                params: { days: 23 }   // 🟢 2026-11-03 活动总天数（管理端「📅 活动总天数」可改，每期 21/23 天不一样）
            },
            {
                id: 'shop',
                name: '状元商店',
                title: '',
                icon: '🏪',
                items: [
                    { name: '巨灵神·海妖', cost: 480 }, { name: '金银法王·恶匪', cost: 480 },
                    { name: '电容器', cost: 480 }, { name: '山河社稷号', cost: 480 },
                    { name: '寂静之月号', cost: 480 }, { name: '浴火凤凰号', cost: 480 },
                    { name: '神剑山庄号', cost: 480 }, { name: '飞龙在天号', cost: 720 },
                    { name: '金卡x1', cost: 20 }, { name: '如霜·女王', cost: 960 },
                    { name: '博达尔多·后羿', cost: 960 }, { name: '风暴·战将', cost: 960 },
                    { name: '魔化·天使', cost: 960 }, { name: '夏大叔·龟相', cost: 1280 },
                    { name: '随机金色龙珠', cost: 1080 }, { name: '随机红色龙珠', cost: 1600 }
                ],
                params: {
                    days: 21,
                    waveStepWaves: 10, waveStepShards: 2,   // 每 10 波 = 2 碎片
                    maxWaves: 200,                          // 每天最多波数（提示用）
                    bonusWaves: 0, bonusShards: 0,        // 🔴 2026-09-25 去掉打满额外+2：200波=40材料、190波=38（每10波=2材料）
                    zhanlingCost: 98, zhanlingMat: 200,
                    packs: '30礼包:30:20:0:3:5|128礼包:128:60:2:3:0|328礼包:328:120:5:3:0|648礼包:648:240:9:0:90',
                    waveRef: '480:129|640:169|720:189|960:200|1280:200'
                }
            },
            // 🆕 2026-11-30 火麒麟·许愿：双人合作玩法，活动道具换皮肤/战车。
            //   产出按难度（挑战/助战）；礼包每日限购 30/128/328=3次、648=不限；抽奖=许愿金箱(100许愿值/次)。
            //   数据明天(12-01)活动正式下发后，管理员「🎪 活动道具」里改 items / packs / diffOut / poolProb 即可复用。
            {
                id: 'wish',
                name: '火麒麟·许愿',
                title: '火麒麟 · 许愿商店',
                icon: '🐉',
                noParams: false,
                items: [
                    { name: '步惊云·血魔', cost: 5 }, { name: '秦霜·冰鸟', cost: 5 },
                    { name: '楚楚·鲛女', cost: 4 }, { name: '深海典狱长·领主', cost: 4 },
                    { name: '太平乐·土灵', cost: 3 }, { name: '浴火凤凰号', cost: 4 },
                    { name: '天青', cost: 1 }
                ],
                params: {
                    days: 21,
                    packs: '30礼包:30:8:0:3:0|128礼包:128:24:0:3:0|328礼包:328:50:0:3:0|648礼包:648:100:0:0:0',
                    dailyChallenge: 2,
                    diffDraw: '简单:1|普通:2|困难:4|噩梦:6',
                    passPrice: 98, passDraw: 88, passLimit: 1,
                    pityDraw: 100, exchangeNeed: 5, drawCostItems: 1,
                    boxThreshold: 100, perVal: 1,
                    poolProb: '步惊云·血魔:2.5|秦霜·冰鸟:2.5|楚楚·鲛女:2.5|深海典狱长·领主:3|太平乐·土灵:5|浴火凤凰号:3|天青:5'
                }
            }
        ];
        // 内置默认要暴露到 window：管理端（app-core.js）「活动道具」维护页读它做"恢复内置默认"与兜底
        try { window.ACTIVITY_TABS_DEFAULT = JSON.parse(JSON.stringify(ACTIVITY_TABS_DEFAULT)); } catch (e) { window.ACTIVITY_TABS_DEFAULT = []; }
        let _actTabsCache = null;
        async function loadActivityTabs(force) {
            if (_actTabsCache && !force) return _actTabsCache;
            let tabs = null;
            try {
                const token = (typeof getGistToken === 'function') ? getGistToken() : '';
                if (token && typeof wallReadGistFile === 'function' && typeof GIST_ID !== 'undefined') {
                    const c = await wallReadGistFile(GIST_ID, ACTIVITY_TABS_FILE, token);
                    if (c) {
                        const d = JSON.parse(c);
                        if (d && Array.isArray(d.tabs) && d.tabs.length) tabs = d.tabs;
                    }
                }
            } catch (e) {}
            if (!tabs) {
                _actTabsCache = JSON.parse(JSON.stringify(ACTIVITY_TABS_DEFAULT));
                return _actTabsCache;
            }
            // 🔴 2026-09-21 用户反馈「活动·状元商店是空的」→ 云端 activity_tabs.json 可能"存在但缺字段/被写空过"。
            //    这里做**与内置默认合并**：items 为空就用内置默认的 items；params 缺失用默认补；
            //    云端缺的 tab 用默认补上 → 任何情况下都不会出现"空活动"。
            const merged = tabs.map(function (t) {
                const def = ACTIVITY_TABS_DEFAULT.find(function (d) { return d.id === t.id; }) || {};
                return {
                    id: t.id || def.id,
                    // 🟢 2026-11-03 名字/标题改为「云端优先、默认兜底」：管理员在「活动道具」里改完即生效
                    name: String(t.name || def.name || '未命名活动'),
                    title: String(t.title != null ? t.title : (def.title || '')),
                    icon: String(t.icon || def.icon || '🏪'),
                    noParams: t.noParams === true || def.noParams === true,
                    items: (Array.isArray(t.items) && t.items.length) ? t.items : (def.items || []),
                    params: Object.assign({}, def.params || {}, t.params || {})
                };
            });
            ACTIVITY_TABS_DEFAULT.forEach(function (d) {
                if (!merged.some(function (t) { return t.id === d.id; })) merged.push(JSON.parse(JSON.stringify(d)));
            });
            _actTabsCache = merged;
            return _actTabsCache;
        }
        function getActTab(id) {
            const list = _actTabsCache || ACTIVITY_TABS_DEFAULT;
            return list.find(function (t) { return t.id === id; }) || list[0] || null;
        }
        // 🟢 2026-11-03 活动名字不再写死：统一从管理端配置读
        //   旧活动名 = old_activity_items.json 的 name；其他活动名 = activity_tabs.json 的 name（页面内大标题用 title，可空）
        async function applyActivityNames() {
            let oldName = getOldActivityName();
            try { await loadOldActivityItems(); oldName = getOldActivityName(); } catch (e) {}
            try { await loadActivityTabs(); } catch (e) {}
            const bx = (function () { try { return getActTab('beixiang') || {}; } catch (e) { return {}; } })();
            const shop = (function () { try { return getActTab('shop') || {}; } catch (e) { return {}; } })();
            const setBtn = function (id, icon, name) {
                const b = document.getElementById(id);
                if (!b) return;
                b.textContent = (icon ? icon + ' ' : '') + String(name || '');
            };
            setBtn('calcTopNew', bx.icon || '🆕', bx.name || '活动对战杯');
            setBtn('calcTopOld', '📦', oldName || '旧活动·轮回');
            setBtn('calcTopShop', shop.icon || '🏪', shop.name || '状元商店');
            const tNew = document.getElementById('calcNewTitle');
            if (tNew) tNew.textContent = '🏆 ' + String(bx.title || bx.name || '活动对战杯');
            // 活动总天数（每个活动一个，管理端「📅 活动总天数」可改）
            try { await applyActivityDays(); } catch (e) {}
        }
        window.applyActivityNames = applyActivityNames;
        // 🟢 2026-11-03 每个活动的「活动总天数」由管理端配置，打开计算器时回填到各自输入框
        //   对战杯 calcBeixiangTotalDays / 旧活动 calcDaysInput / 状元商店 calcShopTotalDaysInput
        function _setInputVal(id, v) {
            const el = document.getElementById(id);
            if (!el) return false;
            if (String(el.value) !== String(v)) el.value = String(v);
            return true;
        }
        async function applyActivityDays() {
            let oldDays = getOldActivityDays();
            try { await loadOldActivityItems(); oldDays = getOldActivityDays(); } catch (e) {}
            try { await loadActivityTabs(); } catch (e) {}
            const bx = (function () { try { return getActTab('beixiang') || {}; } catch (e) { return {}; } })();
            const shop = (function () { try { return getActTab('shop') || {}; } catch (e) { return {}; } })();
            const bxDays = Math.max(1, Number((bx.params || {}).days) || 23);
            const shopDays = Math.max(1, Number((shop.params || {}).days) || 21);
            if (_setInputVal('calcBeixiangTotalDays', bxDays)) { try { updateBeixiangRemainDays(); } catch (e) {} }
            _setInputVal('calcDaysInput', oldDays);
            if (_setInputVal('calcShopTotalDaysInput', shopDays)) { try { updateShopRemainDays(); } catch (e) {} }
        }
        window.applyActivityDays = applyActivityDays;
        // 首屏也套一次（DOM 就绪后再跑，避免拿不到按钮节点）
        try {
            const _bootNames = function () { setTimeout(function () { try { applyActivityNames(); } catch (e) {} }, 1200); };
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _bootNames);
            else _bootNames();
        } catch (e) {}
        window.__reloadActivityTabs = async function () {
            _actTabsCache = null;
            await loadActivityTabs(true);
            if (typeof renderShopSkins === 'function') await renderShopSkins();
            if (typeof renderBeixiangSkins === 'function') await renderBeixiangSkins();
            if (typeof applyActivityNames === 'function') await applyActivityNames();
        };
        // 波数 → 碎片（含"打满额外奖励"）；碎片 → 需要的波数（反算，向上取整）
        function _actShardsFromWaves(waves, p) {
            p = p || {};
            const sw = Math.max(1, Number(p.waveStepWaves) || 10);
            const ss = Math.max(0, Number(p.waveStepShards) || 0);
            let sh = Math.floor(Math.max(0, waves) / sw) * ss;
            const bw = Number(p.bonusWaves) || 0, bs = Number(p.bonusShards) || 0;
            if (bw > 0 && waves >= bw) sh += bs;
            return sh;
        }
        function _actWavesForShards(shards, p) {
            p = p || {};
            const sw = Math.max(1, Number(p.waveStepWaves) || 10);
            const ss = Math.max(0.0001, Number(p.waveStepShards) || 1);
            const bw = Number(p.bonusWaves) || 0, bs = Number(p.bonusShards) || 0;
            let need = Math.max(0, Math.ceil(shards));
            if (bw > 0 && bs > 0 && need > 0) {
                // 先看"打满但不额外算奖励"够不够，不够再按含奖励算
            }
            let waves = Math.ceil(need / ss) * sw;
            if (bs > 0 && need + bs <= Math.ceil(need)) waves = bw; // 打完满波刚好够
            return waves;
        }
        function _actParsePacks(str) {
            return String(str || '').split('|').map(function (s) {
                const a = s.split(':');
                if (a.length < 3 || !a[0].trim()) return null;
                return { name: a[0].trim(), cost: Number(a[1]) || 0, mat: Number(a[2]) || 0, gold: Number(a[3]) || 0, max: a[4] === undefined ? 0 : (Number(a[4]) || 0), purple: a[5] === undefined ? 0 : (Number(a[5]) || 0) };
            }).filter(Boolean);
        }
        function _actParseWaveRef(str) {
            return String(str || '').split('|').map(function (s) {
                const a = s.split(':');
                if (a.length < 2) return null;
                const cost = Number(a[0]) || 0, waves = Number(a[1]) || 0;
                if (!cost) return null;
                return { cost: cost, waves: waves };
            }).filter(Boolean).sort(function (x, y) { return x.cost - y.cost; });
        }
        // 最优礼包组合：在「每日限购 x 天数」的全局上限内，求花钱最少、材料尽量不浪费的组合
        //   限购礼包全局上限 = 每日限购次数 x 天数（如 3x21=63）；max<=0 表示该礼包不限购。
        //   不限购礼包里只用性价比最高（cost/mat 最小）的那个来补差额，其余不限购更贵不会被选中。
        //   枚举所有限购礼包的数量组合（范围受 need 收敛，不会爆），在 材料>=need 中挑 花费最小、并列则材料最少（不浪费）。
        function _actOptimalPurchase(need, packs, days) {
            const list = (packs || []).filter(function (p) { return p.mat > 0 && p.cost > 0; });
            if (!list.length || need <= 0) return { cost: 0, plan: {}, totalMat: 0, gold: 0, purple: 0 };
            days = Math.max(1, Number(days) || 21);
            const items = list.map(function (p) {
                const lim = p.max > 0;
                const cap = lim ? p.max * days : Infinity;   // 每日限购 x 天数 = 全局上限；max=0 不限
                return { name: p.name, mat: p.mat, cost: p.cost, gold: p.gold || 0, purple: p.purple || 0, cap: cap, lim: lim };
            });
            const limList = items.filter(function (x) { return x.lim; });
            const unlimList = items.filter(function (x) { return !x.lim; });
            let filler = null;
            unlimList.forEach(function (x) { if (!filler || (x.cost / x.mat) < (filler.cost / filler.mat)) filler = x; });
            const capOf = function (x) {
                const byNeed = Math.ceil(need / x.mat) + (filler ? Math.ceil(filler.mat / x.mat) : 1) + 2;
                return Math.min(x.cap, byNeed);
            };
            let best = { cost: Infinity, plan: {}, totalMat: 0, gold: 0, purple: 0 };
            const n = limList.length;
            const planArr = new Array(n).fill(0);
            function rec(i, matSum, costSum) {
                if (i === n) {
                    let m = matSum, c = costSum, nf = 0;
                    if (m < need && filler) { nf = Math.ceil((need - m) / filler.mat); m += nf * filler.mat; c += nf * filler.cost; }
                    if (m >= need && (c < best.cost || (c === best.cost && m < best.totalMat))) {
                        const pl = {};
                        for (let k = 0; k < n; k++) if (planArr[k] > 0) pl[limList[k].name] = planArr[k];
                        if (nf > 0) pl[filler.name] = (pl[filler.name] || 0) + nf;
                        best = { cost: c, plan: pl, totalMat: m, gold: 0, purple: 0 };
                    }
                    return;
                }
                const x = limList[i], top = capOf(x);
                for (let cnt = 0; cnt <= top; cnt++) { planArr[i] = cnt; rec(i + 1, matSum + cnt * x.mat, costSum + cnt * x.cost); }
            }
            rec(0, 0, 0);
            if (best.cost === Infinity) return { cost: 0, plan: {}, totalMat: 0, gold: 0, purple: 0 };
            Object.keys(best.plan).forEach(function (nm) {
                const it = items.find(function (x) { return x.name === nm; });
                if (it) { best.gold += it.gold * best.plan[nm]; best.purple += it.purple * best.plan[nm]; }
            });
            return best;
        }

        // ---------- 活动 tab（状元商店）UI ----------
        let calcShopSelected = new Set();
        let _shopItemsFlat = [];
        async function renderShopSkins() {
            const box = document.getElementById('calcShopSkinsList');
            if (!box) return;
            await loadActivityTabs();
            const tab = getActTab('shop');
            let all = (tab && tab.items) || [];
            // 🔴 兜底（同 loadActivityTabs 的合并逻辑）：任何情况下都不显示"空活动"
            if (!all.length) {
                const def = ACTIVITY_TABS_DEFAULT.find(function (t) { return t.id === 'shop'; }) || {};
                all = def.items || [];
            }
            const cats = Array.from(new Set(all.map(function (s) { return Number(s.cost) || 0; }))).sort(function (a, b) { return a - b; });
            _shopItemsFlat = [];
            let html = '';
            cats.forEach(function (cat, ci) {
                const items = all.filter(function (s) { return (Number(s.cost) || 0) === cat; });
                if (!items.length) return;
                const color = OLD_CAT_COLORS[ci % OLD_CAT_COLORS.length];
                html += '<div style="margin-bottom:12px;">';
                html += '<div style="color:' + color + ';font-size:0.8rem;font-weight:600;margin-bottom:6px;">' + cat + ' 材料档</div>';
                html += '<div style="display:flex;flex-wrap:wrap;gap:6px;">';
                items.forEach(function (it) {
                    const idx = _shopItemsFlat.length;
                    _shopItemsFlat.push({ name: it.name, cost: it.cost });
                    const sel = calcShopSelected.has(it.name);
                    const bg = sel ? 'background:linear-gradient(135deg,' + color + ',#2e7d32);border-color:' + color + ';' : 'background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.1);';
                    html += '<div onclick="toggleShopSkinByIdx(' + idx + ')" style="' + bg + 'border:1px solid;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:0.8rem;color:' + (sel ? '#fff' : 'rgba(255,255,255,0.8)') + ';user-select:none;">' + (sel ? '<span style="margin-right:4px;">✓</span>' : '') + _oldNameEsc(it.name) + '<span style="opacity:0.7;margin-left:4px;font-size:0.7rem;">' + it.cost + '</span></div>';
                });
                html += '</div></div>';
            });
            box.innerHTML = html || '<div style="color:rgba(255,255,255,0.4);padding:10px;text-align:center;">该活动还没有道具，请在管理端「🎪 活动道具」里添加</div>';
            updateShopSummary();
        }
        window.toggleShopSkinByIdx = function (idx) {
            const it = _shopItemsFlat[idx];
            if (!it) return;
            if (calcShopSelected.has(it.name)) calcShopSelected.delete(it.name); else calcShopSelected.add(it.name);
            renderShopSkins();
        };
        window.clearShopSelection = function () { calcShopSelected.clear(); renderShopSkins(); };
        function updateShopSummary() {
            const tab = getActTab('shop');
            const all = (tab && tab.items) || [];
            let total = 0;
            calcShopSelected.forEach(function (n) { const it = all.find(function (x) { return x.name === n; }); if (it) total += Number(it.cost) || 0; });
            const t = document.getElementById('calcShopTargetTotal'); if (t) t.textContent = total;
            const c = document.getElementById('calcShopSelectedCount'); if (c) c.textContent = calcShopSelected.size;
            const inp = document.getElementById('calcShopTargetInput'); if (inp) inp.value = total;
        }
        window.switchShopCalcTab = function (which) {
            const map = { skins: 'calcShopSkinsPanel', data: 'calcShopDataPanel', calc: 'calcShopCalcPanel' };
            Object.keys(map).forEach(function (k) { const el = document.getElementById(map[k]); if (el) el.style.display = (k === which) ? 'block' : 'none'; });
            const btns = { skins: 'calcShopTabSkins', data: 'calcShopTabData', calc: 'calcShopTabCalc' };
            Object.keys(btns).forEach(function (k) {
                const b = document.getElementById(btns[k]); if (!b) return;
                if (k === which) { b.style.background = 'linear-gradient(135deg,#4caf50,#2e7d32)'; b.style.color = 'white'; }
                else { b.style.background = 'rgba(255,255,255,0.1)'; b.style.color = 'rgba(255,255,255,0.7)'; }
            });
            if (which === 'skins') renderShopSkins();
            if (which === 'data') renderShopDataPanel();
            if (which === 'calc') updateShopRemainDays();
        };
        async function renderShopDataPanel() {
            const box = document.getElementById('calcShopDataBody');
            if (!box) return;
            await loadActivityTabs();
            const tab = getActTab('shop');
            if (!tab) { box.innerHTML = ''; return; }
            const p = tab.params || {};
            const packs = _actParsePacks(p.packs);
            const ref = _actParseWaveRef(p.waveRef);
            let html = '<div style="color:#4ecdc4;font-weight:600;margin-bottom:8px;font-size:0.85rem;">📊 ' + _oldNameEsc(tab.name) + ' · 参数 </div>';
            html += '<div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;margin-bottom:12px;font-size:0.78rem;line-height:1.7;color:rgba(255,255,255,0.8);">'
                + '活动天数（默认）：<b style="color:#ffd700;">' + (p.days || 21) + ' 天</b><br>'
                + '产出换算：<b style="color:#ffd700;">每 ' + (p.waveStepWaves || 10) + ' 波 = ' + (p.waveStepShards || 2) + ' 碎片</b>'
                + (p.bonusWaves ? '，打满 <b style="color:#ffd700;">' + p.bonusWaves + ' 波</b>额外 +' + (p.bonusShards || 0) + ' 碎片' : '')
                + '<br>战令：<b style="color:#ffd700;">' + (p.zhanlingCost || 98) + ' 元 = ' + (p.zhanlingMat || 200) + ' 材料</b><br>'
                + '每天最多：<b style="color:#ffd700;">' + (p.maxWaves || 200) + ' 波</b></div>';
            html += '<div style="color:#4ecdc4;font-weight:600;margin-bottom:8px;font-size:0.85rem;">🎁 礼包（元 → 材料）</div>';
            html += '<div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;margin-bottom:12px;"><table style="width:100%;font-size:0.78rem;color:rgba(255,255,255,0.8);border-collapse:collapse;">'
                + '<tr style="border-bottom:1px solid rgba(255,255,255,0.1);"><th style="text-align:left;padding:4px;">礼包</th><th style="text-align:right;padding:4px;">金额</th><th style="text-align:right;padding:4px;">材料</th><th style="text-align:right;padding:4px;">金卡</th><th style="text-align:right;padding:4px;">紫卡</th><th style="text-align:right;padding:4px;">限购</th></tr>';
            packs.forEach(function (k) {
                html += '<tr><td style="padding:4px;">' + _oldNameEsc(k.name) + '</td><td style="text-align:right;padding:4px;">' + k.cost + '元</td><td style="text-align:right;padding:4px;">' + k.mat + '</td><td style="text-align:right;padding:4px;">' + (k.gold || 0) + '</td><td style="text-align:right;padding:4px;">' + (k.purple || 0) + '</td><td style="text-align:right;padding:4px;">' + (k.max ? k.max : '不限') + '</td></tr>';
            });
            html += '</table></div>';
            if (ref.length) {
                html += '<div style="color:#4ecdc4;font-weight:600;margin-bottom:8px;font-size:0.85rem;">🌊 参考：各档位每天需要的波数</div>';
                html += '<div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;"><table style="width:100%;font-size:0.78rem;color:rgba(255,255,255,0.8);border-collapse:collapse;">'
                    + '<tr style="border-bottom:1px solid rgba(255,255,255,0.1);"><th style="text-align:left;padding:4px;">目标档位</th><th style="text-align:right;padding:4px;">每天波数</th></tr>';
                ref.forEach(function (r) {
                    html += '<tr><td style="padding:4px;color:#ffd700;">' + r.cost + ' 材料</td><td style="text-align:right;padding:4px;color:#4ecdc4;font-weight:600;">' + r.waves + ' 波/天</td></tr>';
                });
                html += '</table></div>';
            }
            box.innerHTML = html;
        }
        // 🟢 2026-10-27 修复：道具礼包限购上限必须用「剩余天数」而非活动总天数。
        //   剩余天数 = 活动总天数 - 当前第几天 + 1（含今天），最小 1 天。
        function getShopRemainingDays() {
            const total = parseInt(document.getElementById('calcShopTotalDaysInput') && document.getElementById('calcShopTotalDaysInput').value) || 0;
            const cur = parseInt(document.getElementById('calcShopCurrentDayInput') && document.getElementById('calcShopCurrentDayInput').value) || 1;
            const rem = total - cur + 1;
            return rem > 0 ? rem : (total > 0 ? 1 : (Number(((getActTab('shop') || {}).params || {}).days) || 21));
        }
        window.updateShopRemainDays = function () {
            const el = document.getElementById('calcShopRemainDaysShow');
            if (el) el.textContent = getShopRemainingDays();
        };
        window.doShopCalc = async function () {
            await loadActivityTabs();
            const tab = getActTab('shop');
            const p = (tab && tab.params) || {};
            const g = function (id, d) { const el = document.getElementById(id); return el ? (parseInt(el.value, 10) || 0) : d; };
            const target = g('calcShopTargetInput', 0);
            const owned = g('calcShopOwnedInput', 0);
            const days = getShopRemainingDays() || (Number(p.days) || 21);
            const waves = g('calcShopWavesInput', Number(p.maxWaves) || 200);
            const buyZL = !!(document.getElementById('calcShopBuyZhanLing') && document.getElementById('calcShopBuyZhanLing').checked);
            const box = document.getElementById('calcShopResultContent'), area = document.getElementById('calcShopResultArea');
            if (!box || !area) return;
            if (target <= 0) { alert('请先选择目标或输入目标材料数！'); return; }
            const dailyShards = _actShardsFromWaves(waves, p);
            const freeShards = dailyShards * days + owned;
            const zlMat = buyZL ? (Number(p.zhanlingMat) || 0) : 0;
            const zlCost = buyZL ? (Number(p.zhanlingCost) || 0) : 0;
            const haveAll = freeShards + zlMat;
            const packs = _actParsePacks(p.packs);
            const needMat = Math.max(0, target - haveAll);
            // 🟢 2026-10-27：限购触顶提示。若即使把所有每日限购道具买满（每天限购×剩余天数）仍不足，
            //    说明已被上限封顶，缺口只能靠不限购礼包补齐——限购道具绝不会超过「每天限购×剩余天数」上限。
            let cappedNote = '';
            const limPacks = packs.filter(function (x) { return x.max > 0; });
            if (limPacks.length) {
                let limMaxMat = 0;
                limPacks.forEach(function (x) { limMaxMat += x.max * days * x.mat; });
                if (limMaxMat < needMat) {
                    cappedNote = '<div style="margin:8px 0 0 0;padding:8px;background:rgba(255,107,107,0.12);border-radius:6px;color:#ffb3b3;font-size:0.78rem;line-height:1.6;">'
                        + '⚠️ 限购道具已按「每天限购 × 剩余天数」封顶：即使全部买满也只够 <b>' + limMaxMat + '</b> 材料，'
                        + '仍差 <b>' + (needMat - limMaxMat) + '</b> 材料需靠不限购礼包补齐（限购道具不会超过上限）。</div>';
                }
            }
            const best = _actOptimalPurchase(needMat, packs, days);
            const totalCost = zlCost + (best.cost || 0);
            let html = '';
            html += '<div style="font-size:0.82rem;line-height:1.9;color:rgba(255,255,255,0.85);">';
            html += '🎯 目标材料：<b style="color:#ffd700;">' + target + '</b>；已有：<b>' + owned + '</b><br>';
            html += '🌊 每天打 <b style="color:#4ecdc4;">' + waves + ' 波</b> → 每天 <b style="color:#4ecdc4;">' + dailyShards + '</b> 碎片，' + days + ' 天共 <b style="color:#4ecdc4;">' + (dailyShards * days) + '</b>';
            if (buyZL) html += '，战令 +<b style="color:#ffd700;">' + zlMat + '</b>（' + zlCost + '元）';
            html += '<br>💰 白嫖合计：<b style="color:#4caf50;">' + haveAll + '</b>';
            if (freeShards + zlMat >= target) {
                html += ' → <b style="color:#4caf50;">够买目标了，不用额外氪金 ✅</b>';
                const needWaves = _actWavesForShards(Math.max(0, target - owned - zlMat) / days, p);
                html += '<br>💡 若想白嫖（不算礼包），每天约需 <b style="color:#4ecdc4;">' + needWaves + ' 波</b>';
            } else {
                html += '<br>❗ 还差 <b style="color:#ff6b6b;">' + (target - haveAll) + '</b> 材料 → 推荐买：';
                html += '<div style="margin:6px 0 0 0;padding:8px;background:rgba(255,215,0,0.08);border-radius:6px;">';
                Object.keys(best.plan || {}).forEach(function (k) { if (best.plan[k] > 0) html += '· ' + _oldNameEsc(k) + ' × <b>' + best.plan[k] + '</b><br>'; });
                if (!Object.keys(best.plan || {}).length) html += '（按当前礼包表算不出更省方案，请检查参数）<br>';
                html += '合计花费：<b style="color:#ffd700;">' + totalCost + ' 元</b>（含战令 ' + zlCost + ' 元），可得材料 <b>' + (haveAll + (best.totalMat || 0)) + '</b></div>' + cappedNote;
                if (best.gold || best.purple) html += '<div style="margin-top:4px;color:#ffd700;font-size:0.78rem;">🎴 可得：金卡 <b>' + (best.gold || 0) + '</b> / 紫卡 <b>' + (best.purple || 0) + '</b></div>';
            }
            html += '</div>';
            box.innerHTML = html;
            area.style.display = 'block';
        };
        // 🆕 2026-11-03 活动对战杯道具清单改为「管理端维护」（activity_tabs.json → tabs[beixiang].items），不再写死。
        //   管理端改完保存 → __reloadActivityTabs → 这里重读；云端读不到时回退内置默认 BEIXIANG_ITEMS_DEFAULT。
        function getBeixiangItems() {
            let all = [];
            try { const tab = getActTab('beixiang'); all = (tab && tab.items) || []; } catch (e) {}
            if (!all.length) all = BEIXIANG_ITEMS_DEFAULT;
            return all.filter(function (x) { return x && x.name; })
                .map(function (x) { return { name: String(x.name), cost: Number(x.cost) || 0 }; });
        }
        let calcBeixiangSelected = new Set();

        function toggleBeixiangSkin(name) {
            if (calcBeixiangSelected.has(name)) calcBeixiangSelected.delete(name);
            else calcBeixiangSelected.add(name);
            renderBeixiangSkins();
            updateBeixiangSummary();
        }

        function clearBeixiangSelection() {
            calcBeixiangSelected.clear();
            renderBeixiangSkins();
            updateBeixiangSummary();
        }

        function updateBeixiangSummary() {
            let total = 0;
            const items = getBeixiangItems();
            calcBeixiangSelected.forEach(name => {
                const s = items.find(x => x.name === name);
                if (s) total += Number(s.cost) || 0;
            });
            const el = document.getElementById('calcBeixiangTargetTotal');
            if (el) el.textContent = total;
        }

        async function renderBeixiangSkins() {
            const container = document.getElementById('calcBeixiangSkinsList');
            if (!container) return;
            try { await loadActivityTabs(); } catch (e) {}
            const items = getBeixiangItems();
            // 档位不再写死 480/640/720/960/1280/1600：按管理端实际清单的 cost 去重升序分组
            const cats = Array.from(new Set(items.map(s => Number(s.cost) || 0))).sort(function (a, b) { return a - b; });
            const palette = ['#4caf50', '#2196f3', '#9c27b0', '#ff9800', '#ef4444', '#ffd700', '#00bcd4', '#8bc34a'];
            const escApos = function (s) { return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"); };
            let html = '';
            cats.forEach(function (cat, ci) {
                const color = palette[ci % palette.length];
                const skins = items.filter(s => (Number(s.cost) || 0) === cat);
                if (!skins.length) return;
                html += `<div style="margin-bottom:8px;">`;
                html += `<div style="color:${color};font-size:0.75rem;font-weight:600;margin-bottom:4px;">${cat}战旗档</div>`;
                html += `<div style="display:flex;flex-wrap:wrap;gap:4px;">`;
                skins.forEach(skin => {
                    const isSelected = calcBeixiangSelected.has(skin.name);
                    const bg = isSelected ? `background:linear-gradient(135deg,${color},#2e7d32);border-color:${color};` : 'background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.1);';
                    const check = isSelected ? '<span style="margin-right:3px;">✓</span>' : '';
                    html += `<div onclick="toggleBeixiangSkin('${escApos(skin.name)}')" style="${bg}border:1px solid;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:0.75rem;color:${isSelected ? '#fff' : 'rgba(255,255,255,0.8)'};transition:all 0.2s;user-select:none;">${check}${skin.name}<span style="opacity:0.6;margin-left:3px;font-size:0.65rem;">${skin.cost}</span></div>`;
                });
                html += `</div></div>`;
            });
            container.innerHTML = html || '<div style="color:rgba(255,255,255,0.4);padding:10px;text-align:center;">该活动还没有道具，请在管理端「🎪 活动道具」里添加</div>';
        }

        // 剩余天数精确化：含今天算 (总天数−当前天+1) 整天，再减"今天已过比例"
        function fmtRemain(rem) {
            const totalMin = Math.max(0, Math.round(rem * 1440));
            const d = Math.floor(totalMin / 1440);
            const h = Math.floor((totalMin % 1440) / 60);
            const m = totalMin % 60;
            return d + '天' + h + '小时' + (m > 0 ? m + '分' : '');
        }
        function getBeixiangRemainingDays() {
            const cfgDays = Number(((getActTab('beixiang') || {}).params || {}).days) || 23;
            const total = parseInt(document.getElementById('calcBeixiangTotalDays')?.value) || cfgDays;
            const cur = parseInt(document.getElementById('calcBeixiangCurrentDay')?.value) || 1;
            const now = new Date();
            const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const elapsed = (now - dayStart) / 86400000; // 今天已过的天数(0~1)
            let rem = (total - cur + 1) - elapsed; // 含今天，扣掉今天已过
            return rem > 0 ? rem : 0;
        }
        // 对战按"整天"算：每天5局，今天没打完也仍算1整天；今天打完了则今天不计入
        function getBeixiangBattleDays() {
            const days = getBeixiangRemainingDays();
            const todayDone = document.getElementById('calcBeixiangTodayDone')?.checked;
            const floor = Math.floor(days);
            return todayDone ? floor : Math.ceil(days);
        }
        function updateBeixiangRemainDays() {
            const days = getBeixiangRemainingDays();
            const battleDays = getBeixiangBattleDays();
            const span = document.getElementById('calcBeixiangRemainDays');
            if (span) span.textContent = fmtRemain(days);
            const battleSpan = document.getElementById('calcBeixiangBattleDays');
            if (battleSpan) battleSpan.textContent = battleDays;
            // 推算结束日期 = 现在 + 精确剩余天数
            const end = new Date(Date.now() + days * 86400000);
            const show = document.getElementById('calcBeixiangEndDateShow');
            if (show) show.textContent = end.getFullYear() + '-' + String(end.getMonth() + 1).padStart(2, '0') + '-' + String(end.getDate()).padStart(2, '0');
            // 滑块=每天赢几局(0~5)，每日战旗 = 赢×6 + 输×2
            const wins = parseInt(document.getElementById('calcBeixiangWinRate')?.value) || 0;
            const dailyAvg = wins * 6 + (5 - wins) * 2;
            // 参考表按"赢N局·整天"维度刷新（对战按整天算，不用小数天）
            const th = document.getElementById('calcRefDaysTh');
            if (th) th.textContent = battleDays + '天·赢' + wins + '局';
            const dailies = [30, 26, 22, 18, 14]; // 赢5/4/3/2/1局
            for (let i = 0; i < 5; i++) {
                const t = document.getElementById('calcRefT' + i);
                const z = document.getElementById('calcRefZ' + i);
                if (t) t.textContent = dailies[i] * battleDays;
                if (z) z.textContent = dailies[i] * battleDays + 200;
            }
        }
        // 初始化剩余天数展示（默认活动23天·今天第2天 → 剩21天）
        (function initBeixiangRemain(){
            updateBeixiangRemainDays();
        })();

        function doBeixiangCalc() {
            let target = 0;
            const bxItems = getBeixiangItems();
            calcBeixiangSelected.forEach(name => {
                const s = bxItems.find(x => x.name === name);
                if (s) target += Number(s.cost) || 0;
            });
            const owned = parseInt(document.getElementById('calcBeixiangOwnedInput').value) || 0;
            const days = getBeixiangRemainingDays();
            const battleDays = getBeixiangBattleDays();
            const wins = parseInt(document.getElementById('calcBeixiangWinRate').value) || 0;
            const buyZhanLing = document.getElementById('calcBeixiangBuyZhanLing').checked;
            const zhanLingFlag = buyZhanLing ? 200 : 0;
            const zhanLingCost = buyZhanLing ? 98 : 0;

            if (target <= 0) {
                alert('请先选择目标皮肤！');
                return;
            }

            // 每日产出：赢×6 + 输×2 战旗（每天打5局，对战按整天算）
            const dailyAvg = wins * 6 + (5 - wins) * 2;
            const battleFree = dailyAvg * battleDays;
            const totalFree = battleFree + owned + zhanLingFlag;
            const need = Math.max(0, target - totalFree);

            let html = '';
            html += `<div style="margin-bottom:12px;">`;
            html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">目标战旗总数</span><span style="color:#ff6b6b;font-weight:bold;">${target}</span></div>`;
            html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">每日对战（5局·赢${wins}局）</span><span style="color:#4ecdc4;">${dailyAvg} 战旗/天</span></div>`;
            html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">⏳ 还能打 ${battleDays} 天白嫖（赢${wins}局/天×${battleDays}天）</span><span style="color:#4ecdc4;">${battleFree}</span></div>`;
            html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">已有战旗（已减去）</span><span style="color:#4ecdc4;">${owned}</span></div>`;
            if (buyZhanLing) {
                html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">战令（98元/200战旗）</span><span style="color:#4ecdc4;">200</span></div>`;
            }
            html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">免费合计（白嫖+已有${buyZhanLing ? '+战令' : ''}）</span><span style="color:#4ecdc4;">${totalFree}</span></div>`;

            if (need <= 0) {
                html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">还需氪金战旗</span><span style="color:#4caf50;font-weight:bold;">0（已足够）</span></div>`;
                html += `</div>`;
                html += `<div style="background:linear-gradient(135deg,#4caf50,#2e7d32);border-radius:8px;padding:12px;text-align:center;color:white;margin-top:10px;">`;
                html += `<div style="font-size:1.1rem;font-weight:bold;">🎉 无需额外氪金！</div>`;
                html += `<div style="font-size:0.85rem;margin-top:4px;opacity:0.9;">${buyZhanLing ? '战令已含200战旗，' : ''}按剩余 ${battleDays} 天赢${wins}局白嫖 + 已有已满足目标，溢出 ${totalFree - target} 战旗</div>`;
                html += `</div>`;
            } else {
                html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">还需氪金战旗（目标−白嫖−已有${buyZhanLing ? '−战令' : ''}）</span><span style="color:#ff6b6b;font-weight:bold;">${need}</span></div>`;
                html += `</div>`;

                // 复用现成的动态规划最优购买
                const opt = calcOptimalPurchase(need, days);
                const overflow = opt.totalMat - need;

                html += `<div style="color:#ff9800;font-weight:600;margin-bottom:8px;font-size:0.9rem;">💰 推荐购买方案</div>`;
                html += `<div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;margin-bottom:10px;">`;
                if (buyZhanLing) {
                    html += `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.05);"><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">战令</span><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">200战旗 <span style="color:#ff6b6b;">98元</span></span></div>`;
                }
                const giftNames = ['30礼包', '128礼包', '328礼包', '648礼包'];
                const giftMats = { '30礼包': 20, '128礼包': 60, '328礼包': 120, '648礼包': 240 };
                giftNames.forEach(name => {
                    const count = opt.plan[name] || 0;
                    if (count > 0) {
                        const mat = count * giftMats[name];
                        const cost = count * (name === '30礼包' ? 30 : name === '128礼包' ? 128 : name === '328礼包' ? 328 : 648);
                        html += `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.05);"><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">${name}</span><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">x${count} = ${mat}战旗 <span style="color:#ff6b6b;">${cost}元</span></span></div>`;
                    }
                });
                html += `</div>`;

                const totalCost = opt.cost + zhanLingCost;
                const totalMat = opt.totalMat + zhanLingFlag;
                html += `<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:1px solid rgba(255,215,0,0.3);border-radius:8px;padding:12px;">`;
                html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.7);font-size:0.85rem;">总花费</span><span style="color:#ff6b6b;font-weight:bold;font-size:1.2rem;">${totalCost}元</span></div>`;
                html += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.7);font-size:0.85rem;">获得战旗</span><span style="color:#4ecdc4;font-weight:bold;">${totalMat}</span></div>`;
                html += `<div style="display:flex;justify-content:space-between;"><span style="color:rgba(255,255,255,0.7);font-size:0.85rem;">溢出战旗</span><span style="color:${overflow > 0 ? '#ff9800' : '#4caf50'};font-weight:bold;">${overflow > 0 ? overflow : 0}</span></div>`;
                html += `</div>`;
            }

            if (!buyZhanLing) {
                html += `<div style="margin-top:10px;padding:8px 10px;background:rgba(255,215,0,0.08);border-radius:6px;color:#ffd700;font-size:0.78rem;line-height:1.5;">💡 还没买战令？勾选上方「购买战令」即可计入：花 <b>98元</b> 得 <b>200战旗</b>（自动算进免费合计与总花费）。战令性价比最高，想买就勾上。</div>`;
            }

            document.getElementById('calcBeixiangResultContent').innerHTML = html;
            document.getElementById('calcBeixiangResultArea').style.display = 'block';
        }

        let calcSelectedSkins = new Set();

        function toggleActivityCalcPanel() {
            const panel = document.getElementById('activityCalcPanel');
            // 面板为 flex 列布局（标题栏固定 + 内容区独立滚动），打开时用 flex 而非 block
            panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
            if (panel.style.display === 'flex') {
                if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('计算器');
                switchCalcTopTab('new');
                // 🟢 2026-11-03 每次打开计算器都刷一次活动名字（管理端改完名字后，用户重开面板即生效）
                try { applyActivityNames(); } catch (e) {}
            }
        }

        // 顶层 Tab：新活动 / 旧活动 / 🏪活动tab(状元商店) / Boss减伤 / 龙珠升星
        function switchCalcTopTab(tab) {
            const isNew = tab === 'new', isOld = tab === 'old', isBoss = tab === 'boss', isDragon = tab === 'dragon', isShop = tab === 'shop', isWish = tab === 'wish';
            const body = document.getElementById('calcPanelBody');
            // 始终显示 calcPanelBody（内含顶层 Tab 按钮栏），否则切到 Boss 后切换按钮也被隐藏，无法返回
            if (body) body.style.display = 'block';
            const boss = document.getElementById('calcBossContainer');
            if (boss) boss.style.display = isBoss ? 'block' : 'none';
            document.getElementById('calcNewContainer').style.display = isNew ? 'block' : 'none';
            document.getElementById('calcOldContainer').style.display = isOld ? 'block' : 'none';
            const shop = document.getElementById('calcShopContainer');
            if (shop) shop.style.display = isShop ? 'block' : 'none';
            const wish = document.getElementById('calcWishContainer');
            if (wish) wish.style.display = isWish ? 'block' : 'none';
            const dragon = document.getElementById('calcDragonContainer');
            if (dragon) dragon.style.display = isDragon ? 'block' : 'none';
            const defs = [['calcTopNew', isNew], ['calcTopOld', isOld], ['calcTopShop', isShop], ['calcTopWish', isWish], ['calcTopBoss', isBoss], ['calcTopDragon', isDragon]];
            defs.forEach(function (d) {
                const b = document.getElementById(d[0]); if (!b) return;
                if (d[1]) { b.style.background = 'linear-gradient(135deg,#4caf50,#2e7d32)'; b.style.color = 'white'; }
                else { b.style.background = 'rgba(255,255,255,0.1)'; b.style.color = 'rgba(255,255,255,0.7)'; }
            });
            if (isNew) { switchNewCalcTab('target'); }
            else if (isOld) { renderCalcSkins(); updateCalcSummary(); switchOldCalcTab('skins'); }
            else if (isShop) { switchShopCalcTab('skins'); }
            else if (isWish) { switchWishCalcTab('skins'); }
            else if (isBoss) { if (window.renderBossRed) renderBossRed(); }
            else if (isDragon) { renderDragonStarTable(); }
        }

        // ==================== 🐉 火麒麟·许愿 ====================
        let calcWishSelected = new Set();
        let _wishItemsFlat = [];
        function _wishParseDiffDraw(s) {
            const out = {};
            String(s || '').split('|').forEach(function (seg) {
                const p = seg.split(':');
                if (p.length >= 2) out[p[0].trim()] = Number(p[1]) || 0;
            });
            return out;
        }
        function _wishParsePoolProb(s) {
            const out = {};
            String(s || '').split('|').forEach(function (seg) {
                const p = seg.split(':');
                if (p.length >= 2) out[p[0].trim()] = Number(p[1]) || 0;
            });
            return out;
        }
        async function renderWishSkins() {
            const box = document.getElementById('calcWishSkinsList');
            if (!box) return;
            await loadActivityTabs();
            const tab = getActTab('wish');
            let all = (tab && tab.items) || [];
            if (!all.length) { const def = ACTIVITY_TABS_DEFAULT.find(function (t) { return t.id === 'wish'; }) || {}; all = def.items || []; }
            const cats = Array.from(new Set(all.map(function (s) { return Number(s.cost) || 0; }))).sort(function (a, b) { return a - b; });
            _wishItemsFlat = [];
            let html = '';
            cats.forEach(function (cat, ci) {
                const items = all.filter(function (s) { return (Number(s.cost) || 0) === cat; });
                if (!items.length) return;
                const color = OLD_CAT_COLORS[ci % OLD_CAT_COLORS.length];
                html += '<div style="margin-bottom:12px;"><div style="color:' + color + ';font-size:0.8rem;font-weight:600;margin-bottom:6px;">' + cat + ' 道具档</div><div style="display:flex;flex-wrap:wrap;gap:6px;">';
                items.forEach(function (it) {
                    const idx = _wishItemsFlat.length;
                    _wishItemsFlat.push({ name: it.name, cost: it.cost });
                    const sel = calcWishSelected.has(it.name);
                    const bg = sel ? 'background:linear-gradient(135deg,' + color + ',#2e7d32);border-color:' + color + ';' : 'background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.1);';
                    html += '<div onclick="toggleWishSkinByIdx(' + idx + ')" style="' + bg + 'border:1px solid;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:0.8rem;color:' + (sel ? '#fff' : 'rgba(255,255,255,0.8)') + ';user-select:none;">' + (sel ? '<span style="margin-right:4px;">✓</span>' : '') + _oldNameEsc(it.name) + '<span style="opacity:0.7;margin-left:4px;font-size:0.7rem;">' + it.cost + '</span></div>';
                });
                html += '</div></div>';
            });
            box.innerHTML = html || '<div style="color:rgba(255,255,255,0.4);padding:10px;text-align:center;">该活动还没有道具，请在管理端「🎪 活动道具」里添加</div>';
            updateWishSummary();
        }
        window.toggleWishSkinByIdx = function (idx) {
            const it = _wishItemsFlat[idx]; if (!it) return;
            if (calcWishSelected.has(it.name)) calcWishSelected.delete(it.name); else calcWishSelected.add(it.name);
            renderWishSkins();
        };
        window.clearWishSelection = function () { calcWishSelected.clear(); renderWishSkins(); };
        function updateWishSummary() {
            const tab = getActTab('wish'); const all = (tab && tab.items) || [];
            let total = 0;
            calcWishSelected.forEach(function (n) { const it = all.find(function (x) { return x.name === n; }); if (it) total += Number(it.cost) || 0; });
            const t = document.getElementById('calcWishTargetTotal'); if (t) t.textContent = total;
            const c = document.getElementById('calcWishSelectedCount'); if (c) c.textContent = calcWishSelected.size;
            const inp = document.getElementById('calcWishTargetInput'); if (inp) inp.value = total;
        }
        window.switchWishCalcTab = function (which) {
            const map = { skins: 'calcWishSkinsPanel', data: 'calcWishDataPanel', calc: 'calcWishCalcPanel' };
            Object.keys(map).forEach(function (k) { const el = document.getElementById(map[k]); if (el) el.style.display = (k === which) ? 'block' : 'none'; });
            const btns = { skins: 'calcWishTabSkins', data: 'calcWishTabData', calc: 'calcWishTabCalc' };
            Object.keys(btns).forEach(function (k) {
                const b = document.getElementById(btns[k]); if (!b) return;
                if (k === which) { b.style.background = 'linear-gradient(135deg,#4caf50,#2e7d32)'; b.style.color = 'white'; }
                else { b.style.background = 'rgba(255,255,255,0.1)'; b.style.color = 'rgba(255,255,255,0.7)'; }
            });
            if (which === 'skins') renderWishSkins();
            if (which === 'data') renderWishDataPanel();
            if (which === 'calc') updateWishRemainDays();
        };
        async function renderWishDataPanel() {
            const box = document.getElementById('calcWishDataBody'); if (!box) return;
            await loadActivityTabs();
            const tab = getActTab('wish'); if (!tab) { box.innerHTML = ''; return; }
            const p = tab.params || {};
            const packs = _actParsePacks(p.packs);
            const draws = _wishParseDiffDraw(p.diffDraw);
            const probs = _wishParsePoolProb(p.poolProb);
            let html = '<div style="color:#4ecdc4;font-weight:600;margin-bottom:8px;font-size:0.85rem;">📊 ' + _oldNameEsc(tab.name) + ' · 参数</div>';
            html += '<div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;margin-bottom:12px;font-size:0.78rem;line-height:1.7;color:rgba(255,255,255,0.8);">活动天数：<b style="color:#ffd700;">' + (p.days || 21) + ' 天</b><br>每天挑战/助战：<b style="color:#ffd700;">' + (p.dailyChallenge || 2) + ' / ' + (p.dailyHelp || 4) + '</b><br>许愿金箱：<b style="color:#ffd700;">' + (p.boxThreshold || 100) + ' 许愿值 / 次</b></div>';
            html += '<div style="color:#4ecdc4;font-weight:600;margin-bottom:8px;font-size:0.85rem;">🎁 礼包（元 → 抽奖次数，含每日限购）</div>';
            html += '<table style="width:100%;font-size:0.78rem;color:rgba(255,255,255,0.8);border-collapse:collapse;"><tr style="border-bottom:1px solid rgba(255,255,255,0.1);"><th style="text-align:left;padding:4px;">礼包</th><th style="text-align:right;padding:4px;">金额</th><th style="text-align:right;padding:4px;">抽数</th><th style="text-align:right;padding:4px;">每日限购</th></tr>';
            packs.forEach(function (k) { html += '<tr><td style="padding:4px;">' + _oldNameEsc(k.name) + '</td><td style="text-align:right;padding:4px;">' + k.cost + '元</td><td style="text-align:right;padding:4px;">' + k.mat + '</td><td style="text-align:right;padding:4px;">' + (k.max ? k.max + '/天' : '不限') + '</td></tr>'; });
            html += '</table>';
            html += '<div style="color:#4ecdc4;font-weight:600;margin:12px 0 8px;font-size:0.85rem;">🎰 每天抽奖次数（按难度，助战不给抽奖道具）</div><table style="width:100%;font-size:0.78rem;color:rgba(255,255,255,0.8);border-collapse:collapse;"><tr style="border-bottom:1px solid rgba(255,255,255,0.1);"><th style="text-align:left;padding:4px;">难度</th><th style="text-align:right;padding:4px;">每天抽奖次数</th></tr>';
            ['简单', '普通', '困难', '噩梦'].forEach(function (d) { html += '<tr><td style="padding:4px;">' + d + '</td><td style="text-align:right;padding:4px;color:#ffd700;">' + (draws[d] || 0) + ' 抽/天</td></tr>'; });
            html += '</table>';
            html += '<div style="color:#4ecdc4;font-weight:600;margin:12px 0 8px;font-size:0.85rem;">🎫 通行证 & 保底</div><div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;font-size:0.78rem;line-height:1.7;color:rgba(255,255,255,0.8);">'
                + '通行证：<b style="color:#ffd700;">' + (p.passPrice || 98) + ' 元 = ' + (p.passDraw || 88) + ' 抽</b>（每期限 ' + (p.passLimit || 1) + ' 次）<br>'
                + '保底：抽 <b style="color:#ffd700;">' + (p.pityDraw || 100) + '</b> 次给 1 个兑换道具；<b style="color:#ffd700;">' + (p.exchangeNeed || 5) + '</b> 个道具换 1 个皮肤</div>';
            html += '<div style="color:#4ecdc4;font-weight:600;margin:12px 0 8px;font-size:0.85rem;">🎰 许愿金箱出率（抽奖）</div><table style="width:100%;font-size:0.78rem;color:rgba(255,255,255,0.8);border-collapse:collapse;"><tr style="border-bottom:1px solid rgba(255,255,255,0.1);"><th style="text-align:left;padding:4px;">奖励</th><th style="text-align:right;padding:4px;">出率</th><th style="text-align:right;padding:4px;">期望抽数</th></tr>';
            Object.keys(probs).forEach(function (n) { const pr = probs[n]; if (!pr) return; html += '<tr><td style="padding:4px;">' + _oldNameEsc(n) + '</td><td style="text-align:right;padding:4px;color:#ffd700;">' + pr + '%</td><td style="text-align:right;padding:4px;">' + Math.ceil(100 / pr) + '</td></tr>'; });
            html += '</table>';
            html += '<div style="color:rgba(255,255,255,0.5);font-size:0.72rem;margin-top:10px;line-height:1.5;">难度产出/礼包限购/出率可在管理员「🎪 活动道具」维护，每期活动改数字即可复用。</div>';
            box.innerHTML = html;
        }
        function getWishRemainingDays() {
            const total = parseInt((document.getElementById('calcWishTotalDaysInput') || {}).value) || 0;
            const cur = parseInt((document.getElementById('calcWishCurrentDayInput') || {}).value) || 1;
            const rem = total - cur + 1;
            if (rem > 0) return rem;
            return total > 0 ? 1 : (Number(((getActTab('wish') || {}).params || {}).days) || 21);
        }
        window.updateWishRemainDays = function () {
            const el = document.getElementById('calcWishRemainDaysShow'); if (el) el.textContent = getWishRemainingDays();
        };
        window.doWishCalc = async function () {
            await loadActivityTabs();
            const tab = getActTab('wish');
            const p = (tab && tab.params) || {};
            const g = function (id, d) { const el = document.getElementById(id); return el ? (parseInt(el.value, 10) || 0) : d; };
            const target = g('calcWishTargetInput', 0);        // 兑换道具数（Σ选中皮肤价格）
            const owned = g('calcWishOwnedInput', 0);          // 已有兑换道具（个）
            const days = getWishRemainingDays() || (Number(p.days) || 21);
            const diffName = (document.getElementById('calcWishDiffSelect') || {}).value || '困难';
            const drawsPer = _wishParseDiffDraw(p.diffDraw);
            const perDraw = drawsPer[diffName] || 0;
            const chal = g('calcWishChallengeInput', Number(p.dailyChallenge) || 2);
            const perDayDraw = chal * perDraw;                  // 每天抽数 = 挑战次数 × 难度
            const freeDraws = perDayDraw * days;                // 活动期免费抽数
            const buyPass = !!(document.getElementById('calcWishBuyPass') && document.getElementById('calcWishBuyPass').checked);
            const passDraws = buyPass ? (Number(p.passDraw) || 88) : 0;
            const passCost = buyPass ? (Number(p.passPrice) || 98) : 0;
            const pity = Number(p.pityDraw) || 100;             // 100抽 = 1个兑换道具
            const exNeed = Number(p.exchangeNeed) || 5;         // 5个道具 = 1皮肤
            const packs = _actParsePacks(p.packs);              // 礼包 mat = 抽奖次数（不是皮肤道具！）

            const dsEl = document.getElementById('calcWishDrawShow');
            if (dsEl) dsEl.value = perDayDraw + ' 抽/天（' + chal + '×' + perDraw + '）';

            const box = document.getElementById('calcWishResultContent'), area = document.getElementById('calcWishResultArea');
            if (!box || !area) return;
            if (target <= 0) { alert('请先选择目标或输入目标道具数！'); return; }

            // 目标道具数 → 保底需要抽数
            const needDraws = target * pity;
            const ownedDraws = owned * pity;                    // 已有道具折抽
            const availDraws = freeDraws + passDraws + ownedDraws;
            const leftDraws = Math.max(0, needDraws - availDraws);
            const best = _actOptimalPurchase(leftDraws, packs, days);   // 差额抽数 → 买礼包
            const totalCost = passCost + (best.cost || 0);

            // 期望：直接抽出皮肤（每件 100/出率 抽）
            const probs = _wishParsePoolProb(p.poolProb);
            let expDraws = 0, probList = [];
            calcWishSelected.forEach(function (n) { const pr = probs[n]; if (pr > 0) { expDraws += Math.ceil(100 / pr); probList.push(n); } });
            const expLeft = Math.max(0, expDraws - availDraws);
            const expBest = _actOptimalPurchase(expLeft, packs, days);
            const expCost = passCost + (expBest.cost || 0);

            let html = '<div style="font-size:0.82rem;line-height:1.9;color:rgba(255,255,255,0.85);">';
            html += '🎯 目标：<b style="color:#ffd700;">' + target + '</b> 个兑换道具（' + exNeed + ' 个换 1 皮肤）→ 理论最少需 <b style="color:#4ecdc4;">' + needDraws + '</b> 抽<br>';
            html += '⚔️ 难度「' + diffName + '」：每天 ' + chal + ' 次 × ' + perDraw + ' = <b style="color:#4ecdc4;">' + perDayDraw + '</b> 抽，' + days + ' 天共 <b style="color:#4ecdc4;">' + freeDraws + '</b> 抽';
            if (buyPass) html += '<br>🎫 通行证 +<b style="color:#ffd700;">' + passDraws + '</b> 抽（' + passCost + ' 元，每期限 ' + (p.passLimit || 1) + ' 次）';
            if (owned > 0) html += '<br>📦 已有 ' + owned + ' 个道具 = ' + ownedDraws + ' 抽';
            html += '</div>';

            html += '<div style="margin:10px 0;padding:8px 10px;background:rgba(255,107,107,0.12);border:1px solid rgba(255,107,107,0.35);border-radius:8px;color:#ffb3b3;font-size:0.75rem;line-height:1.6;">'
                + '⚠️ 这不是保底：抽到<b>其他皮肤/战车</b>会把你攒的兑换进度清零（活跃度归零，就换不到那 1 个材料），所以下面的金额是<b>理论最低</b>，实际可能更高。'
                + '反过来，<b>运气好一次就抽中目标皮肤最省</b>。</div>';

            html += '<div style="margin:12px 0;padding:10px;background:rgba(255,152,0,0.12);border-radius:8px;border:1px solid rgba(255,152,0,0.3);">';
            html += '<div style="color:#ff9800;font-weight:bold;margin-bottom:6px;">🎰 抽奖（100抽=1道具，' + exNeed + '道具换1皮肤）· 理论最低花费</div>';
            html += '<div style="font-size:0.8rem;color:rgba(255,255,255,0.8);">可用抽数共 <b>' + Math.min(availDraws, needDraws) + '</b> / 需要 ' + needDraws + ' 抽，还差 <b style="color:#ff6b6b;">' + leftDraws + '</b> 抽</div>';
            html += '<div style="font-size:1.15rem;color:#ffd700;font-weight:bold;margin-top:6px;">最低花费：' + totalCost + ' 元起</div>';
            if (leftDraws > 0 && best.plan && Object.keys(best.plan).length) {
                html += '<div style="margin-top:4px;font-size:0.78rem;color:rgba(255,255,255,0.7);">补抽买礼包（元→抽数）：';
                Object.keys(best.plan).forEach(function (nm) { html += nm + ' ×' + best.plan[nm] + '　'; });
                html += '</div>';
            } else if (leftDraws <= 0) {
                html += '<div style="margin-top:4px;font-size:0.78rem;color:#4caf50;">免费抽数已够，不用额外买礼包</div>';
            }
            if (buyPass) html += '<div style="font-size:0.72rem;color:rgba(255,255,255,0.55);margin-top:2px;">含通行证 ' + passCost + ' 元</div>';
            if (probList.length) {
                html += '<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);font-size:0.78rem;color:rgba(255,255,255,0.75);">'
                    + '💡 若按出率直接抽出（' + probList.map(function (n) { return n + ' ' + probs[n] + '%'; }).join('、') + '）：期望 ' + expDraws + ' 抽 → 期望花费 <b style="color:#ffd700;">' + expCost + ' 元</b>（运气好更少）</div>';
            }
            html += '</div>';

            html += '<div style="margin-top:10px;color:rgba(255,255,255,0.5);font-size:0.72rem;">礼包给的是「抽奖次数」；限购按「每天限购 × 剩余天数」封顶；中途抽到其他皮肤/战车会清零兑换进度</div>';
            box.innerHTML = html;
            area.style.display = 'block';
        };

        // 新活动内部子 Tab：选择目标 / 数据参考 / 氪金计算器
        function switchNewCalcTab(tab) {
            document.getElementById('calcNewTargetPanel').style.display = tab === 'target' ? 'block' : 'none';
            document.getElementById('calcNewRefPanel').style.display = tab === 'ref' ? 'block' : 'none';
            document.getElementById('calcNewCalcPanel').style.display = tab === 'calc' ? 'block' : 'none';
            const map = { target: 'calcNewTabTarget', ref: 'calcNewTabRef', calc: 'calcNewTabCalc' };
            Object.keys(map).forEach(t => {
                const btn = document.getElementById(map[t]);
                if (t === tab) {
                    btn.style.background = 'linear-gradient(135deg,#4caf50,#2e7d32)';
                    btn.style.color = 'white';
                } else {
                    btn.style.background = 'rgba(255,255,255,0.1)';
                    btn.style.color = 'rgba(255,255,255,0.7)';
                }
            });
            if (tab === 'target') renderBeixiangSkins();
        }

        // 旧活动内部子 Tab：选择目标 / 数据参考 / 氪金计算器
        function switchOldCalcTab(tab) {
            document.getElementById('calcSkinsPanel').style.display = tab === 'skins' ? 'block' : 'none';
            document.getElementById('calcDataPanel').style.display = tab === 'data' ? 'block' : 'none';
            document.getElementById('calcCalcPanel').style.display = tab === 'calc' ? 'block' : 'none';
            const map = { skins: 'calcOldTabSkins', data: 'calcOldTabData', calc: 'calcOldTabCalc' };
            Object.keys(map).forEach(t => {
                const btn = document.getElementById(map[t]);
                if (t === tab) {
                    btn.style.background = 'linear-gradient(135deg,#4caf50,#2e7d32)';
                    btn.style.color = 'white';
                } else {
                    btn.style.background = 'rgba(255,255,255,0.1)';
                    btn.style.color = 'rgba(255,255,255,0.7)';
                }
            });
        }

        // 龙珠升星增幅表
        const DRAGON_STAR_DATA = [
            { name: '绿色', color: '#4caf50', values: [0.2, 0.4, 0.6, 0.8, 1], initCost: '—', fullCost: '—', topCalc: 5, attrRange: '6.8~14' },
            { name: '蓝色', color: '#2196f3', values: [0.3, 0.6, 0.9, 1.2, 1.5], initCost: '10~30 元', fullCost: '100~300 元', topCalc: 10, attrRange: '13~23.5' },
            { name: '紫色', color: '#9c27b0', values: [0.6, 1.2, 1.8, 2.4, 3], initCost: '50~200 元', fullCost: '500~2000 元', topCalc: 20, attrRange: '25.4~47' },
            { name: '金色', color: '#ffd700', values: [1.5, 3, 4.5, 6, 7.5], initCost: '300~1000 元', fullCost: '3000~10000 元', topCalc: 30, attrRange: '43.5~97.5' },
            { name: '红色', color: '#ef4444', values: [3, 6, 9, 12, 15], initCost: '800~5000 元', fullCost: '8000~15000 元', topCalc: 50, attrRange: '87~185' }
        ];
        // 5 档品质辅助色（普通→至臻）
        const DRAGON_TIER_COLORS = ['#9e9e9e', '#8bc34a', '#2196f3', '#9c27b0', '#ffd700'];

        function renderDragonStarTable() {
            const c = document.getElementById('calcDragonContainer');
            if (!c) return;
            let html = '';

            // 标题区
            html += `<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;padding:12px 14px;background:linear-gradient(135deg,rgba(255,107,107,0.15),rgba(255,215,0,0.15));border-radius:10px;border:1px solid rgba(255,215,0,0.25);box-shadow:0 2px 8px rgba(255,107,107,0.1);">
                <div style="font-size:2rem;line-height:1;">🐉</div>
                <div style="flex:1;">
                    <div style="color:#ffd700;font-weight:bold;font-size:1.05rem;line-height:1.3;">龙珠升星增幅表</div>
                    <div style="color:rgba(255,255,255,0.6);font-size:0.7rem;margin-top:4px;">不同品质龙珠的 5 档品质增幅 / 升星成本 / 属性区间</div>
                </div>
            </div>`;

            // 表格容器（横向滚动）
            html += `<div style="overflow-x:auto;background:rgba(0,0,0,0.3);border-radius:10px;padding:5px;border:1px solid rgba(255,255,255,0.08);">`;
            html += `<table style="width:100%;border-collapse:separate;border-spacing:0;font-size:0.78rem;min-width:620px;">`;

            // 表头第一行（colspan 分组）
            html += `<tr>`;
            html += `<th rowspan="2" style="background:linear-gradient(180deg,#ffd70040,#ffd70015);padding:10px 6px;color:#ffd700;font-weight:700;font-size:0.85rem;border-right:2px solid rgba(255,215,0,0.4);border-bottom:2px solid rgba(255,215,0,0.4);">品质</th>`;
            html += `<th colspan="5" style="background:linear-gradient(135deg,#ff6b6b30,#feca5730);padding:8px 4px;color:#fff;font-weight:700;font-size:0.82rem;border-bottom:2px solid rgba(255,107,107,0.4);border-right:1px solid rgba(255,255,255,0.1);">📈 增幅值</th>`;
            html += `<th colspan="2" style="background:linear-gradient(135deg,#4caf5030,#2196f330);padding:8px 4px;color:#fff;font-weight:700;font-size:0.82rem;border-bottom:2px solid rgba(76,175,80,0.4);border-right:1px solid rgba(255,255,255,0.1);">💰 初始成本</th>`;
            html += `<th colspan="2" style="background:linear-gradient(135deg,#9c27b030,#e91e6330);padding:8px 4px;color:#fff;font-weight:700;font-size:0.82rem;border-bottom:2px solid rgba(156,39,176,0.4);border-right:1px solid rgba(255,255,255,0.1);">💎 满星成本</th>`;
            html += `<th rowspan="2" style="background:linear-gradient(180deg,#2196f340,#9c27b040);padding:10px 6px;color:#fff;font-weight:700;font-size:0.72rem;border-bottom:2px solid rgba(33,150,243,0.4);border-right:1px solid rgba(255,255,255,0.1);line-height:1.3;">⚡ 按顶<br>1星级</th>`;
            html += `<th rowspan="2" style="background:linear-gradient(180deg,#ffd70040,#ef444440);padding:10px 6px;color:#fff;font-weight:700;font-size:0.72rem;border-bottom:2px solid rgba(255,215,0,0.4);line-height:1.3;">📊 区间<br>10星级</th>`;
            html += `</tr>`;

            // 表头第二行（子表头）
            html += `<tr>`;
            const tierNames = ['普通', '优良', '稀有', '完美', '至臻'];
            tierNames.forEach(function (name, i) {
                const bg = i === 4 ? 'background:rgba(255,215,0,0.18);' : 'background:rgba(255,255,255,0.05);';
                html += `<th style="${bg}padding:6px 4px;color:${DRAGON_TIER_COLORS[i]};font-weight:${i === 4 ? '700' : '600'};font-size:0.74rem;border-right:1px solid rgba(255,255,255,0.08);">${name}</th>`;
            });
            html += `<th style="background:rgba(76,175,80,0.12);padding:6px 4px;color:rgba(255,255,255,0.8);font-weight:600;font-size:0.72rem;">1星</th>`;
            html += `<th style="background:rgba(76,175,80,0.12);padding:6px 4px;color:rgba(255,255,255,0.8);font-weight:600;font-size:0.72rem;border-right:1px solid rgba(255,255,255,0.1);">5元</th>`;
            html += `<th style="background:rgba(156,39,176,0.12);padding:6px 4px;color:rgba(255,255,255,0.8);font-weight:600;font-size:0.72rem;">10星</th>`;
            html += `<th style="background:rgba(156,39,176,0.12);padding:6px 4px;color:rgba(255,255,255,0.8);font-weight:600;font-size:0.72rem;border-right:1px solid rgba(255,255,255,0.1);">50元</th>`;
            html += `</tr>`;

            // 数据行
            DRAGON_STAR_DATA.forEach(function (row, idx) {
                const rowBg = idx % 2 === 0 ? `${row.color}0d` : 'transparent';
                const hoverBg = `${row.color}26`;
                html += `<tr style="background:${rowBg};transition:background 0.2s;" onmouseover="this.style.background='${hoverBg}';" onmouseout="this.style.background='${rowBg}';">`;

                // 品质列
                html += `<td style="padding:8px 6px;text-align:center;border-right:2px solid ${row.color};border-bottom:1px solid rgba(255,255,255,0.05);background:${row.color}1a;">
                    <div style="display:inline-flex;align-items:center;gap:6px;font-weight:bold;color:${row.color};font-size:0.88rem;padding:3px 6px;border-radius:6px;">
                        <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${row.color};box-shadow:0 0 8px ${row.color};"></span>
                        ${row.name}
                    </div>
                </td>`;

                // 5 档品质数值
                row.values.forEach(function (v, i) {
                    const isMax = i === 4;
                    const cellBg = isMax ? `background:linear-gradient(135deg,${row.color}40,${row.color}80);` : '';
                    const border = isMax ? `border:1px solid ${row.color};border-radius:6px;` : '';
                    html += `<td style="padding:7px 4px;text-align:center;color:${isMax ? row.color : '#fff'};font-weight:${isMax ? 'bold' : '600'};font-size:${isMax ? '0.95' : '0.84'}rem;${cellBg}${border}border-right:1px solid rgba(255,255,255,0.05);border-bottom:1px solid rgba(255,255,255,0.05);">
                        ${v}
                    </td>`;
                });

                // 初始成本（合并 1星 + 5级）
                html += `<td colspan="2" style="padding:8px 4px;text-align:center;color:#ffd700;font-weight:600;font-size:0.8rem;border-right:1px solid rgba(255,255,255,0.1);border-bottom:1px solid rgba(255,255,255,0.05);background:rgba(255,215,0,0.06);">
                    ${row.initCost}
                </td>`;

                // 满星成本（合并 10星 + 50级）
                html += `<td colspan="2" style="padding:8px 4px;text-align:center;color:#ffd700;font-weight:600;font-size:0.8rem;border-right:1px solid rgba(255,255,255,0.1);border-bottom:1px solid rgba(255,255,255,0.05);background:rgba(255,215,0,0.09);">
                    ${row.fullCost}
                </td>`;

                // 1星级标识
                html += `<td style="padding:8px 4px;text-align:center;color:${row.color};font-weight:bold;font-size:1rem;border-right:1px solid rgba(255,255,255,0.05);border-bottom:1px solid rgba(255,255,255,0.05);background:rgba(255,255,255,0.04);">
                    ${row.topCalc}
                </td>`;

                // 10星级区间
                html += `<td style="padding:8px 4px;text-align:center;color:#fff;font-weight:600;font-size:0.8rem;border-bottom:1px solid rgba(255,255,255,0.05);background:rgba(255,255,255,0.04);">
                    ${row.attrRange}
                </td>`;

                html += `</tr>`;
            });

            html += `</table></div>`;

            // 底部说明卡片
            html += `<div style="margin-top:14px;padding:12px 14px;background:linear-gradient(135deg,rgba(255,215,0,0.08),rgba(255,107,107,0.08));border-left:3px solid #ffd700;border-radius:8px;color:rgba(255,255,255,0.7);font-size:0.72rem;line-height:1.85;">
                <div style="color:#ffd700;font-weight:bold;font-size:0.8rem;margin-bottom:6px;">📖 表格说明</div>
                · <b>增幅值</b>：5 档品质（普通→至臻）对应数值，<span style="color:#ffd700;">至臻为该品质顶档</span><br>
                · <b>初始成本</b>：升到 <span style="color:#4caf50;">1星 / 5元</span> 所需资源区间<br>
                · <b>满星成本</b>：升到 <span style="color:#9c27b0;">10星 / 50元</span> 所需资源区间<br>
                · <b>按顶计算</b>：1 星级状态下按顶档（至臻）计算的属性标识<br>
                · <b>属性区间</b>：10 星级标识下的属性浮动区间（升星随机性）<br>
                <span style="display:inline-block;margin-top:8px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);width:100%;">🧑‍🏫 数据由 <b style="color:#ffd700;">大佬：bi锋</b> 提供，仅供计算参考</span>
            </div>`;

            c.innerHTML = html;
        }

        // 档位配色按排序序号循环取（支持任意数量档位，不再写死 5 档）
        const OLD_CAT_COLORS = ['#4caf50', '#2196f3', '#9c27b0', '#ff9800', '#ef4444', '#00bcd4', '#e91e63', '#cddc39', '#ffd700', '#8bc34a'];
        function _oldNameEsc(s) {
            return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        }
        async function renderCalcSkins() {
            const container = document.getElementById('calcSkinsList');
            if (!container) return;
            await loadOldActivityItems();
            const all = getOldActivityItems();
            // 档位 = 材料数，从数据动态提取并升序排列 → 任意档位（480/604/720/1280/1600…）自动支持
            const cats = Array.from(new Set(all.map(s => Number(s.cost) || 0))).sort((a, b) => a - b);
            _oldItemsFlat = [];
            let html = '';
            cats.forEach((cat, ci) => {
                const skins = all.filter(s => (Number(s.cost) || 0) === cat);
                if (skins.length === 0) return;
                const color = OLD_CAT_COLORS[ci % OLD_CAT_COLORS.length];
                html += `<div style="margin-bottom:12px;">`;
                html += `<div style="color:${color};font-size:0.8rem;font-weight:600;margin-bottom:6px;">${cat}材料档</div>`;
                html += `<div style="display:flex;flex-wrap:wrap;gap:6px;">`;
                skins.forEach(skin => {
                    // 用索引而非道具名拼接 onclick（道具名由管理员自定义，可能含引号把 HTML 属性撑坏）
                    const idx = _oldItemsFlat.length;
                    _oldItemsFlat.push({ name: skin.name, cost: skin.cost });
                    const isSelected = calcSelectedSkins.has(skin.name);
                    const bg = isSelected ? `background:linear-gradient(135deg,${color},#2e7d32);border-color:${color};` : 'background:rgba(255,255,255,0.05);border-color:rgba(255,255,255,0.1);';
                    const check = isSelected ? '<span style="margin-right:4px;">✓</span>' : '';
                    html += `<div onclick="toggleCalcSkinByIdx(${idx})" style="${bg}border:1px solid;border-radius:8px;padding:6px 10px;cursor:pointer;font-size:0.8rem;color:${isSelected ? '#fff' : 'rgba(255,255,255,0.8)'};transition:all 0.2s;user-select:none;">${check}${_oldNameEsc(skin.name)}<span style="opacity:0.7;margin-left:4px;font-size:0.7rem;">${skin.cost}</span></div>`;
                });
                html += `</div></div>`;
            });
            container.innerHTML = html;
            if (typeof updateCalcSummary === 'function') updateCalcSummary();
        }
        function toggleCalcSkinByIdx(idx) {
            const it = _oldItemsFlat[idx];
            if (!it) return;
            toggleCalcSkin(it.name);
        }

        function toggleCalcSkin(name) {
            if (calcSelectedSkins.has(name)) {
                calcSelectedSkins.delete(name);
            } else {
                calcSelectedSkins.add(name);
            }
            renderCalcSkins();
            updateCalcSummary();
        }

        function clearCalcSelection() {
            calcSelectedSkins.clear();
            renderCalcSkins();
            updateCalcSummary();
        }

        function updateCalcSummary() {
            let total = 0;
            const all = getOldActivityItems();
            calcSelectedSkins.forEach(name => {
                const skin = all.find(s => s.name === name);
                if (skin) total += skin.cost;
            });
            document.getElementById('calcTargetTotal').textContent = total;
            document.getElementById('calcSelectedCount').textContent = calcSelectedSkins.size;
            // 同步到计算面板
            document.getElementById('calcTargetInput').value = total;
        }

        function updateCalcTargetFromInput() {
            const val = parseInt(document.getElementById('calcTargetInput').value) || 0;
            document.getElementById('calcTargetTotal').textContent = val;
        }

        function focusCalcInputs() {
            setTimeout(() => {
                document.getElementById('calcOwnedInput').focus();
            }, 100);
        }

        // 动态规划计算最优购买方案
        // 🟢 2026-10-28 限购上限改为「每日限购 × 剩余天数」。
        //    30/128/328 礼包每天最多买 3 次（648 不限购）；原实现把上限**写死成 63**
        //    （= 3 × 21 总天数），与用户实际剩余天数无关 → 剩 6 天仍敢推荐买 25 个 30 礼包
        //    （上限本应 3×6=18），正是用户反馈「还剩6天最多买18次，他却算20次」的成因。
        //    现由调用方把「剩余天数」传进来，上限 = 每日限购 × 剩余天数。
        function calcOptimalPurchase(need, days) {
            // 🔴 2026-11-02 修复：剩余天数若带小数（如 21.16 天），会让 cap=3×days 变小数，
            //   进而 for(c30=max30...) 的循环起点变小数 → bestPlan 里出现 62.49 这种「半个礼包」。
            //   礼包只能整买，天数向上取整为整天，保证 cap/循环/plan 全为整数。
            days = Math.max(1, Math.ceil(Number(days) || 21));
            const DAILY_LIMIT = 3;          // 30/128/328 每日限购次数（648 不限购）
            const cap30 = DAILY_LIMIT * days;
            const cap128 = DAILY_LIMIT * days;
            const cap328 = DAILY_LIMIT * days;
            // 礼包定义（考虑购买上限）
            const gifts = [
                { name: '30礼包', cost: 30, mat: 20, max: cap30 },
                { name: '128礼包', cost: 128, mat: 60, max: cap128 },
                { name: '328礼包', cost: 328, mat: 120, max: cap328 },
                { name: '648礼包', cost: 648, mat: 240, max: Infinity },
            ];

            let bestCost = Infinity;
            let bestPlan = null;
            let bestTotalMat = 0;

            // 枚举30/128/328的数量，648用来补余数（剪枝优化）
            const max30 = Math.min(cap30, Math.ceil(need / 20));
            for (let c30 = max30; c30 >= 0; c30--) {
                const mat30 = c30 * 20;
                const cost30 = c30 * 30;
                if (cost30 >= bestCost) continue;

                const max128 = Math.min(cap128, Math.ceil(Math.max(0, need - mat30) / 60));
                for (let c128 = max128; c128 >= 0; c128--) {
                    const mat128 = c128 * 60;
                    const cost128 = c128 * 128;
                    if (cost30 + cost128 >= bestCost) continue;

                    const max328 = Math.min(cap328, Math.ceil(Math.max(0, need - mat30 - mat128) / 120));
                    for (let c328 = max328; c328 >= 0; c328--) {
                        const mat328 = c328 * 120;
                        const cost328 = c328 * 328;
                        if (cost30 + cost128 + cost328 >= bestCost) continue;

                        const total = mat30 + mat128 + mat328;
                        let cost, c648, planTotal;
                        if (total >= need) {
                            cost = cost30 + cost128 + cost328;
                            c648 = 0;
                            planTotal = total;
                        } else {
                            const remain = need - total;
                            c648 = Math.ceil(remain / 240);
                            cost = cost30 + cost128 + cost328 + c648 * 648;
                            planTotal = total + c648 * 240;
                        }

                        if (cost < bestCost) {
                            bestCost = cost;
                            bestPlan = { '30礼包': c30, '128礼包': c128, '328礼包': c328, '648礼包': c648 };
                            bestTotalMat = planTotal;
                        }
                    }
                }
            }

            return { cost: bestCost, plan: bestPlan, totalMat: bestTotalMat };
        }

        function doActivityCalc() {
            const target = parseInt(document.getElementById('calcTargetInput').value) || 0;
            const owned = parseInt(document.getElementById('calcOwnedInput').value) || 0;
            const days = parseInt(document.getElementById('calcDaysInput').value) || 21;
            const daily = parseInt(document.getElementById('calcDifficultySelect').value) || 32;
            const buyZhanLing = document.getElementById('calcBuyZhanLing').checked;

            if (target <= 0) {
                alert('请先选择目标皮肤或输入目标材料数！');
                return;
            }

            // 计算免费产出
            const freeMat = daily * days + owned;
            const zhanLingMat = buyZhanLing ? 200 : 0;
            const zhanLingCost = buyZhanLing ? 98 : 0;
            const totalFree = freeMat + zhanLingMat;

            // 计算还需
            const need = Math.max(0, target - totalFree);

            let resultHtml = '';

            // 基本信息
            resultHtml += `<div style="margin-bottom:12px;">`;
            resultHtml += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">目标材料总数</span><span style="color:#ffd700;font-weight:bold;">${target}</span></div>`;
            resultHtml += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">免费获得（${daily}/天×${days}天${buyZhanLing ? '+战令200' : ''}${owned > 0 ? '+已有' + owned : ''}）</span><span style="color:#4ecdc4;">${totalFree}</span></div>`;
            if (need <= 0) {
                resultHtml += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">还需材料</span><span style="color:#4caf50;font-weight:bold;">0（已足够）</span></div>`;
                resultHtml += `</div>`;
                resultHtml += `<div style="background:linear-gradient(135deg,#4caf50,#2e7d32);border-radius:8px;padding:12px;text-align:center;color:white;margin-top:10px;">`;
                resultHtml += `<div style="font-size:1.1rem;font-weight:bold;">🎉 无需额外氪金！</div>`;
                resultHtml += `<div style="font-size:0.85rem;margin-top:4px;opacity:0.9;">免费产出已满足目标，溢出 ${totalFree - target} 材料</div>`;
                if (buyZhanLing) resultHtml += `<div style="font-size:0.8rem;margin-top:4px;opacity:0.8;">战令花费：98元</div>`;
                resultHtml += `</div>`;
            } else {
                resultHtml += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.6);font-size:0.8rem;">还需材料</span><span style="color:#ff6b6b;font-weight:bold;">${need}</span></div>`;
                resultHtml += `</div>`;

                // 计算最优方案
                const opt = calcOptimalPurchase(need, days);
                const totalCost = zhanLingCost + opt.cost;
                const overflow = opt.totalMat - need;

                // 推荐购买方案
                resultHtml += `<div style="color:#ff9800;font-weight:600;margin-bottom:8px;font-size:0.9rem;">💰 推荐购买方案</div>`;
                resultHtml += `<div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:10px;margin-bottom:10px;">`;
                if (buyZhanLing) {
                    resultHtml += `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.05);"><span style="color:#ffd700;font-size:0.85rem;">战令</span><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">x1 = 200材料 <span style="color:#ff6b6b;">98元</span></span></div>`;
                }
                const giftNames = ['30礼包', '128礼包', '328礼包', '648礼包'];
                const giftMats = { '30礼包': 20, '128礼包': 60, '328礼包': 120, '648礼包': 240 };
                giftNames.forEach(name => {
                    const count = opt.plan[name] || 0;
                    if (count > 0) {
                        const mat = count * giftMats[name];
                        const cost = count * (name === '30礼包' ? 30 : name === '128礼包' ? 128 : name === '328礼包' ? 328 : 648);
                        resultHtml += `<div style="display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.05);"><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">${name}</span><span style="color:rgba(255,255,255,0.8);font-size:0.85rem;">x${count} = ${mat}材料 <span style="color:#ff6b6b;">${cost}元</span></span></div>`;
                    }
                });
                resultHtml += `</div>`;

                // 汇总
                resultHtml += `<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:1px solid rgba(255,215,0,0.3);border-radius:8px;padding:12px;">`;
                resultHtml += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.7);font-size:0.85rem;">总花费</span><span style="color:#ff6b6b;font-weight:bold;font-size:1.2rem;">${totalCost}元</span></div>`;
                resultHtml += `<div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span style="color:rgba(255,255,255,0.7);font-size:0.85rem;">获得材料</span><span style="color:#4ecdc4;font-weight:bold;">${opt.totalMat + zhanLingMat}</span></div>`;
                resultHtml += `<div style="display:flex;justify-content:space-between;"><span style="color:rgba(255,255,255,0.7);font-size:0.85rem;">溢出材料</span><span style="color:${overflow > 0 ? '#ff9800' : '#4caf50'};font-weight:bold;">${overflow > 0 ? overflow : 0}</span></div>`;
                resultHtml += `</div>`;
            }

            document.getElementById('calcResultContent').innerHTML = resultHtml;
            document.getElementById('calcResultArea').style.display = 'block';
        }

        function toggleReferencePanel() {
            const panel = document.getElementById('referencePanel');
            panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
            if (panel.style.display === 'block') {
                if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('参考图片');
                loadReferenceImages();
            }
        }

        function loadReferenceImages() {
            // 不再从localStorage加载，referenceImages由loadReferenceImagesFromProject设置
            // 只渲染当前内存中的图片
            renderReferenceImages();
        }

        function renderReferenceImages() {
            const grid = document.getElementById('referenceImagesGrid');
            if (referenceImages.length === 0) {
                grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:rgba(255,255,255,0.5);padding:20px;">暂无参考图片<br><span style="font-size:0.8rem;">点击上方按钮上传</span></div>';
                return;
            }
            grid.innerHTML = referenceImages.map((img, i) => `
                <div style="position:relative;background:rgba(0,0,0,0.3);border-radius:8px;overflow:hidden;cursor:pointer;"
                     onclick="openRefViewer(${i})">
                    <img src="${img.data}" data-rvidx="${i}" style="width:100%;height:180px;object-fit:cover;object-position:center top;display:block;"
                         title="点击打开放大查看（支持缩放/平移，长图可完整查看）">
                    <button onclick="deleteRefImage(${i});event.stopPropagation();" style="position:absolute;top:5px;right:5px;background:rgba(244,67,54,0.9);border:none;color:white;border-radius:50%;width:24px;height:24px;cursor:pointer;font-size:0.8rem;">×</button>
                    <span class="ref-dim" style="position:absolute;left:5px;bottom:5px;background:rgba(0,0,0,0.65);color:#ffd700;font-size:0.62rem;padding:1px 5px;border-radius:4px;pointer-events:none;">…</span>
                </div>
            `).join('');
            // 异步补尺寸角标 + 长图标记（长图缩略图置顶显示，一眼认出是哪张）
            grid.querySelectorAll('img[data-rvidx]').forEach(im => {
                const probe = new Image();
                probe.onload = function () {
                    const card = im.parentElement;
                    const badge = card.querySelector('.ref-dim');
                    const tall = probe.naturalHeight >= probe.naturalWidth * 2;
                    if (badge) badge.textContent = probe.naturalWidth + '×' + probe.naturalHeight + (tall ? ' · 长图' : '');
                    if (tall) im.style.objectPosition = 'center top';
                };
                probe.src = im.src;
            });
        }

        // 🔴 2026-09-18 参考图查看器重做：全屏浮层 + 滚轮缩放(以鼠标为锚) + 拖拽平移 + 适应宽度/适应屏幕/1:1 + 前后翻页 + 键盘。
        //    痛点：旧查看器把图塞进 max-height:50vh 的 contain 框——长图完全没法看。
        //    新默认：长图（高≥2×宽）自动「适应宽度」宽度贴满、纵向滚/拖从上看到底；普通图「适应屏幕」。
        let _rvState = { idx: 0, zoom: 1, px: 0, py: 0 };
        const _rvBtnCss = 'background:rgba(255,255,255,0.1);color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:5px 10px;font-size:0.75rem;cursor:pointer;white-space:nowrap;';

        function _rvImgEl() { return document.getElementById('refViewFullImg'); }

        function _rvApply() {
            const img = _rvImgEl();
            if (!img) return;
            img.style.transform = 'translate(' + _rvState.px + 'px,' + _rvState.py + 'px) scale(' + _rvState.zoom + ')';
            const lab = document.getElementById('refViewFullZoom');
            if (lab) lab.textContent = Math.round(_rvState.zoom * 100) + '%';
        }

        function _rvSetMode(mode) {
            const img = _rvImgEl();
            if (!img || !img.naturalWidth) return;
            const vw = window.innerWidth, vh = window.innerHeight;
            if (mode === 'fitw') _rvState.zoom = vw / img.naturalWidth;
            else if (mode === 'fits') _rvState.zoom = Math.min(vw / img.naturalWidth, vh / img.naturalHeight);
            else if (mode === '100') _rvState.zoom = 1;
            else if (mode === 'in') _rvState.zoom = Math.min(10, _rvState.zoom * 1.25);
            else if (mode === 'out') _rvState.zoom = Math.max(0.1, _rvState.zoom / 1.25);
            _rvState.px = (vw - img.naturalWidth * _rvState.zoom) / 2;
            _rvState.py = (mode === 'fitw') ? 0 : (vh - img.naturalHeight * _rvState.zoom) / 2;
            _rvApply();
            const tip = document.getElementById('refViewFullModeTip');
            if (tip) tip.textContent = mode === 'fitw' ? '（适应宽度）' : mode === 'fits' ? '（适应屏幕）' : mode === '100' ? '（原始大小）' : '';
        }

        function _rvShow(idx) {
            if (!referenceImages.length) return;
            _rvState.idx = ((idx % referenceImages.length) + referenceImages.length) % referenceImages.length;
            const it = referenceImages[_rvState.idx];
            const img = _rvImgEl();
            img.onload = function () {
                _rvSetMode(img.naturalHeight >= img.naturalWidth * 2 ? 'fitw' : 'fits');
            };
            img.src = it.data;
            const t = document.getElementById('refViewFullTitle');
            if (t) t.textContent = (it.name || '') + '　' + (_rvState.idx + 1) + '/' + referenceImages.length;
        }

        function openRefViewer(index) {
            if (!referenceImages[index]) return;
            let overlay = document.getElementById('refViewFull');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'refViewFull';
                overlay.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(5,5,14,0.94);z-index:300000;display:none;overflow:hidden;';
                overlay.innerHTML =
                    '<div style="position:absolute;top:0;left:0;right:0;display:flex;align-items:center;gap:6px;padding:8px 12px;background:rgba(10,10,24,0.88);border-bottom:1px solid rgba(255,215,0,0.25);z-index:2;flex-wrap:wrap;">' +
                      '<span id="refViewFullTitle" style="color:#ffd700;font-size:0.8rem;font-weight:bold;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:32%;"></span>' +
                      '<button data-act="prev" style="' + _rvBtnCss + '">◀ 上一张</button>' +
                      '<button data-act="next" style="' + _rvBtnCss + '">下一张 ▶</button>' +
                      '<span style="width:1px;height:18px;background:rgba(255,255,255,0.2);"></span>' +
                      '<button data-act="fitw" style="' + _rvBtnCss + '">↔ 适应宽度</button>' +
                      '<button data-act="fits" style="' + _rvBtnCss + '">🔲 适应屏幕</button>' +
                      '<button data-act="100" style="' + _rvBtnCss + '">🔍 1:1</button>' +
                      '<button data-act="in" style="' + _rvBtnCss + '">＋</button>' +
                      '<button data-act="out" style="' + _rvBtnCss + '">－</button>' +
                      '<span id="refViewFullZoom" style="color:#9a9ab0;font-size:0.74rem;min-width:44px;text-align:right;"></span>' +
                      '<span id="refViewFullModeTip" style="color:rgba(255,255,255,0.4);font-size:0.72rem;"></span>' +
                      '<span style="flex:1;"></span>' +
                      '<button data-act="close" style="' + _rvBtnCss + 'background:rgba(244,67,54,0.75);border-color:rgba(244,67,54,0.5);">✕ 关闭 (Esc)</button>' +
                    '</div>' +
                    '<div id="refViewFullStage" style="position:absolute;top:44px;left:0;right:0;bottom:0;overflow:hidden;cursor:grab;">' +
                      '<img id="refViewFullImg" style="transform-origin:0 0;position:absolute;top:0;left:0;max-width:none;max-height:none;user-select:none;-webkit-user-drag:none;" alt="">' +
                    '</div>' +
                    '<div style="position:absolute;bottom:8px;left:0;right:0;text-align:center;color:rgba(255,255,255,0.35);font-size:0.7rem;pointer-events:none;">滚轮缩放 · 按住拖动 · ← → 翻页 · Esc 关闭</div>';
                document.body.appendChild(overlay);
                overlay.addEventListener('click', function (e) {
                    const b = e.target.closest('button[data-act]');
                    if (!b) return;
                    const act = b.getAttribute('data-act');
                    if (act === 'close') closeRefViewer();
                    else if (act === 'prev') _rvShow(_rvState.idx - 1);
                    else if (act === 'next') _rvShow(_rvState.idx + 1);
                    else _rvSetMode(act);
                });
                const stage = overlay.querySelector('#refViewFullStage');
                stage.addEventListener('wheel', function (e) {
                    e.preventDefault();
                    const img = _rvImgEl(); if (!img) return;
                    const rect = stage.getBoundingClientRect();
                    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
                    const oldZ = _rvState.zoom;
                    const nz = Math.max(0.1, Math.min(10, oldZ * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
                    if (nz === oldZ) return;
                    _rvState.px = mx - (mx - _rvState.px) * (nz / oldZ);
                    _rvState.py = my - (my - _rvState.py) * (nz / oldZ);
                    _rvState.zoom = nz;
                    _rvApply();
                }, { passive: false });
                let drag = null;
                stage.addEventListener('pointerdown', function (e) {
                    drag = { x: e.clientX, y: e.clientY, px: _rvState.px, py: _rvState.py };
                    stage.style.cursor = 'grabbing';
                    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
                });
                stage.addEventListener('pointermove', function (e) {
                    if (!drag) return;
                    _rvState.px = drag.px + (e.clientX - drag.x);
                    _rvState.py = drag.py + (e.clientY - drag.y);
                    _rvApply();
                });
                const _rvEnd = function () { drag = null; stage.style.cursor = 'grab'; };
                stage.addEventListener('pointerup', _rvEnd);
                stage.addEventListener('pointercancel', _rvEnd);
                document.addEventListener('keydown', function (e) {
                    const ov = document.getElementById('refViewFull');
                    if (!ov || ov.style.display === 'none') return;
                    if (e.key === 'Escape') closeRefViewer();
                    else if (e.key === 'ArrowLeft') _rvShow(_rvState.idx - 1);
                    else if (e.key === 'ArrowRight') _rvShow(_rvState.idx + 1);
                    else if (e.key === '+' || e.key === '=') _rvSetMode('in');
                    else if (e.key === '-') _rvSetMode('out');
                    else if (e.key === '0') _rvSetMode('fits');
                    else if (e.key === '1') _rvSetMode('fitw');
                    else if (e.key === '2') _rvSetMode('100');
                });
            }
            overlay.style.display = 'block';
            _rvShow(index);
            if (window.trackFeature) window.trackFeature('参考图查看器');
        }

        function closeRefViewer() {
            const ov = document.getElementById('refViewFull');
            if (ov) ov.style.display = 'none';
        }

        function handleRefImageUpload(input) {
            if (!input.files || input.files.length === 0) return;
            Array.from(input.files).forEach(file => {
                if (!file.type.startsWith('image/')) return;
                const reader = new FileReader();
                reader.onload = function(e) {
                    _addRefImage(file.name, e.target.result);
                };
                reader.readAsDataURL(file);
            });
            input.value = '';
        }

        // 🔴 2026-08-30 内存优化：参考图入项目前压缩（最大边 1920 + JPEG 0.85）。
        //    旧版整张 base64 原图进项目 → 单项目几十 MB → getAll/stringify/base64 全链路放大 4 倍，
        //    切项目加载 1G+ 的主要来源。压缩后单图 ~200-400KB（降 80%+），显示清晰度肉眼无差。
        const REF_IMG_MAX_EDGE = 1920;
        async function _compressRefImage(dataUrl) {
            try {
                if (typeof createImageBitmap !== 'function') return dataUrl;
                const blob = await (await fetch(dataUrl)).blob();
                const bmp = await createImageBitmap(blob);
                const w = bmp.width, h = bmp.height;
                const scale = Math.min(1, REF_IMG_MAX_EDGE / Math.max(w, h));
                // 尺寸不超限 且 已是 JPEG 或体积不大（<300KB）→ 原图直存，不值得重编码
                if (scale >= 1 && (blob.type === 'image/jpeg' || dataUrl.length < 300 * 1024)) {
                    bmp.close && bmp.close();
                    return dataUrl;
                }
                const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
                const canvas = document.createElement('canvas');
                canvas.width = tw; canvas.height = th;
                canvas.getContext('2d').drawImage(bmp, 0, 0, tw, th);
                bmp.close && bmp.close();
                const out = canvas.toDataURL('image/jpeg', 0.85);
                return out.length < dataUrl.length ? out : dataUrl; // 压完反而更大（极端：小色块 PNG）则用原图
            } catch (e) { return dataUrl; }
        }
        async function _addRefImage(name, dataUrl) {
            const compressed = await _compressRefImage(dataUrl);
            referenceImages.push({ name: name, data: compressed, projectName: currentProjectName });
            renderReferenceImages();
            autoSaveProject();
        }

        // 参考图片拖拽支持
        function handleRefImageDragOver(event) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            event.currentTarget.style.borderColor = '#9c27b0';
            event.currentTarget.style.background = 'rgba(156,39,176,0.15)';
        }

        function handleRefImageDragLeave(event) {
            event.currentTarget.style.borderColor = 'rgba(156,39,176,0.5)';
            event.currentTarget.style.background = 'rgba(30,30,60,0.95)';
        }

        function handleRefImageDrop(event) {
            event.preventDefault();
            handleRefImageDragLeave(event);

            const files = event.dataTransfer.files;
            if (!files || files.length === 0) return;

            let added = 0;
            Array.from(files).forEach(file => {
                if (!file.type.startsWith('image/')) return;
                const reader = new FileReader();
                reader.onload = function(e) {
                    _addRefImage(file.name, e.target.result);
                    added++;
                };
                reader.readAsDataURL(file);
            });
        }

        // 粘贴上传图片功能
        function handleRefImagePaste(event) {
            // 只在参考图片面板打开时生效
            const panel = document.getElementById('referencePanel');
            if (!panel || panel.style.display === 'none') return;
            // 如果焦点在输入框/文本域中且不是参考面板内的，不拦截
            const activeTag = document.activeElement?.tagName;
            if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
                // 允许参考面板内的输入框粘贴（这里没有输入框，所以直接return）
                return;
            }

            const items = event.clipboardData?.items;
            if (!items) return;

            let pasted = false;
            for (const item of items) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (!file) continue;

                    const reader = new FileReader();
                    reader.onload = async function(e) {
                        const now = new Date();
                        const ts = now.getFullYear() +
                            String(now.getMonth() + 1).padStart(2, '0') +
                            String(now.getDate()).padStart(2, '0') + '_' +
                            String(now.getHours()).padStart(2, '0') +
                            String(now.getMinutes()).padStart(2, '0') +
                            String(now.getSeconds()).padStart(2, '0');
                        await _addRefImage(`粘贴图片_${ts}.png`, e.target.result);
                    };
                    reader.readAsDataURL(file);
                    pasted = true;
                }
            }

            if (pasted) {
                event.preventDefault();
            }
        }

        // 注册全局粘贴监听（仅参考图片面板打开时生效）
        document.addEventListener('paste', handleRefImagePaste);

        function deleteRefImage(index) {
            if (confirm('确定删除这张参考图片？')) {
                // 只删除当前项目的图片
                referenceImages.splice(index, 1);
                renderReferenceImages();
                // 自动保存到IndexedDB
                autoSaveProject();
            }
        }

        // ==================== 聊天室+拍卖系统 ====================
        const CHAT_GIST_FILE = 'chatrooms.json';
        const IMAGES_GIST_FILE = 'images.json';
        let currentChatRoom = null;
        let currentChatNick = '';
        let chatRefreshInterval = null;
        let chatRoomData = null;
        let auctionCounterInterval = null;
        let imagesData = null;

        // 🔴 2026-09-07 拍卖行/聊天所有后台定时器集中清理（强制停止）
        // 用法：控制台/浮动控制台执行 __tfjlStopAuctionTimers() 立即停掉所有拍卖行轮询。
        // 仅主站（皮肤搭配）场景不需要这些定时任务，残留会持续 renderChatMessages/renderAuctionsList 并解码图片 → 内存缓慢涨。
        function __tfjlStopAuctionTimers() {
            try {
                if (chatRefreshInterval) { clearInterval(chatRefreshInterval); chatRefreshInterval = null; }
                if (auctionCounterInterval) { clearInterval(auctionCounterInterval); auctionCounterInterval = null; }
                currentChatRoom = null;
                if (typeof lastAuctionSnapshot === 'object' && lastAuctionSnapshot) lastAuctionSnapshot = {};
            } catch (e) {}
            return true;
        }
        window.__tfjlStopAuctionTimers = __tfjlStopAuctionTimers;

        // 拍卖播报队列（持久化到Gist，所有设备共享）
        let auctionBroadcastQueue = []; // { id, text, roomId, addedAt }

        // 添加拍卖播报消息（同时保存到Gist持久化）
        async function addAuctionBroadcast(text, roomId) {
            const broadcast = {
                id: 'ab_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
                text: text,
                roomId: roomId || '',
                addedAt: Date.now()
            };
            auctionBroadcastQueue.push(broadcast);
            updateMarqueeWithBroadcast();
            // 异步保存到Gist（不阻塞UI）
            saveAuctionBroadcastsToGist().catch(err => {
                console.warn('拍卖快讯保存到Gist失败:', err);
            });
        }

        // 从Gist加载拍卖快讯
        async function fetchAuctionBroadcastsFromGist() {
            try {
                const token = getGistToken();
                const response = await fetch(getMessagesGistUrl(), {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        ...(token && { 'Authorization': `token ${token}` })
                    }
                });
                if (!response.ok) return [];
                const data = await response.json();
                const content = data.files && data.files['auction_broadcasts.json'] && data.files['auction_broadcasts.json'].content;
                if (!content || content.trim() === '') return [];
                const broadcasts = JSON.parse(content);
                if (!Array.isArray(broadcasts)) return [];
                return broadcasts;
            } catch (e) {
                console.warn('从Gist加载拍卖快讯失败:', e);
                return [];
            }
        }

        // 保存拍卖快讯到Gist
        async function saveAuctionBroadcastsToGist() {
            const token = getGistToken();
            if (!token) {
                console.warn('未设置Gist Token，拍卖快讯仅保存在本地');
                return;
            }
            const content = JSON.stringify(auctionBroadcastQueue, null, 2);
            const response = await fetch(getMessagesGistUrl(), {
                method: 'PATCH',
                headers: {
                    'Accept': 'application/vnd.github.v3+json',
                    'Content-Type': 'application/json',
                    'Authorization': `token ${token}`
                },
                body: JSON.stringify({
                    files: {
                        'auction_broadcasts.json': {
                            content: content
                        }
                    }
                })
            });
            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.message || `保存拍卖快讯失败 HTTP ${response.status}`);
            }
        }

        // 管理员删除拍卖快讯
        async function adminDeleteAuctionBroadcast(broadcastId) {
            if (!confirm('确定要删除这条拍卖快讯吗？（不会影响拍卖行房间数据）')) return;
            try {
                // 从Gist重新读取最新数据
                const latestBroadcasts = await fetchAuctionBroadcastsFromGist();
                const index = latestBroadcasts.findIndex(b => b.id === broadcastId);
                if (index === -1) {
                    // 也尝试从内存队列删除
                    auctionBroadcastQueue = auctionBroadcastQueue.filter(b => b.id !== broadcastId);
                    updateMarqueeWithBroadcast();
                    renderAdminAuctionBroadcastList(auctionBroadcastQueue);
                    showAdminStatus('快讯已从本地删除', 'success');
                    return;
                }
                latestBroadcasts.splice(index, 1);
                // 更新内存队列
                auctionBroadcastQueue = latestBroadcasts;
                updateMarqueeWithBroadcast();
                // 保存到Gist
                const token = getGistToken();
                if (!token) throw new Error('未设置GitHub Token');
                const content = JSON.stringify(latestBroadcasts, null, 2);
                const response = await fetch(getMessagesGistUrl(), {
                    method: 'PATCH',
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'Authorization': `token ${token}`
                    },
                    body: JSON.stringify({
                        files: {
                            'auction_broadcasts.json': {
                                content: content
                            }
                        }
                    })
                });
                if (!response.ok) throw new Error('保存失败');
                showAdminStatus('拍卖快讯已删除', 'success');
                // 刷新管理列表和公告弹窗
                adminRefreshNews();
                renderAdminAuctionBroadcastList(latestBroadcasts);
            } catch (error) {
                console.error('删除拍卖快讯失败:', error);
                showAdminStatus('删除失败: ' + error.message, 'error');
            }
        }

        // 拍卖快讯公告开关（全局，存索引文件）
        let _globalBroadcastEnabled = false; // 默认关闭：只有管理员手动开启后才全网显示

        async function toggleAuctionBroadcastInMarquee() {
            const newVal = !_globalBroadcastEnabled;
            try {
                const token = getGistToken();
                if (!token) { alert('❌ 需要管理员Token才能修改全局设置'); return; }

                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                const response = await fetch(indexUrl, {
                    headers: { 'Accept': 'application/vnd.github.v3+json', 'Authorization': `token ${token}` }
                });
                if (!response.ok) throw new Error('获取索引失败');

                const data = await response.json();
                const index = JSON.parse(data.files['room_index.json'].content);
                index.broadcastEnabled = newVal;

                const patchResp = await fetch(indexUrl, {
                    method: 'PATCH',
                    headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': `token ${token}` },
                    body: JSON.stringify({ files: { 'room_index.json': { content: JSON.stringify(index, null, 2) } } })
                });
                if (!patchResp.ok) throw new Error('更新失败');

                _globalBroadcastEnabled = newVal;
                updateBroadcastToggleStatus();
                updateMarqueeWithBroadcast();
                alert(newVal ? '✅ 拍卖快讯公告已全局开启\n所有用户公告栏将显示拍卖快讯' : '❌ 拍卖快讯公告已全局关闭\n所有用户公告栏只显示普通公告');
            } catch (e) {
                alert('❌ 操作失败: ' + e.message);
            }
        }

        // 供功能开关面板调用：设置拍卖快讯全开关的具体值（而非 toggle）
        async function setAuctionBroadcastEnabled(v) {
            try {
                const token = getGistToken();
                if (!token) { alert('❌ 需要管理员Token才能修改全局设置'); return; }
                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                const response = await fetch(indexUrl, { headers: { 'Accept': 'application/vnd.github.v3+json', 'Authorization': `token ${token}` } });
                if (!response.ok) throw new Error('获取索引失败');
                const data = await response.json();
                const index = JSON.parse(data.files['room_index.json'].content);
                index.broadcastEnabled = !!v;
                const patchResp = await fetch(indexUrl, {
                    method: 'PATCH',
                    headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': `token ${token}` },
                    body: JSON.stringify({ files: { 'room_index.json': { content: JSON.stringify(index, null, 2) } } })
                });
                if (!patchResp.ok) throw new Error('更新失败');
                _globalBroadcastEnabled = !!v;
                updateBroadcastToggleStatus();
                updateMarqueeWithBroadcast();
            } catch (e) {
                alert('❌ 操作失败: ' + e.message);
            }
        }
        window.setAuctionBroadcastEnabled = setAuctionBroadcastEnabled;

        function updateBroadcastToggleStatus() {
            const btn = document.getElementById('broadcastToggleBtn');
            if (btn) {
                btn.textContent = _globalBroadcastEnabled ? '已开启' : '已关闭';
                btn.style.background = _globalBroadcastEnabled ? 'rgba(74,222,128,0.2)' : 'rgba(239,68,68,0.2)';
                btn.style.color = _globalBroadcastEnabled ? '#4ade80' : '#ef4444';
            }
        }

        // 从索引文件读取全局开关状态
        async function loadGlobalBroadcastStatus() {
            try {
                const token = getGistToken();
                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                const response = await fetch(indexUrl, {
                    headers: { 'Accept': 'application/vnd.github.v3+json', ...(token && { 'Authorization': `token ${token}` }) }
                });
                if (!response.ok) return;

                const data = await response.json();
                if (data.files && data.files['room_index.json'] && data.files['room_index.json'].content) {
                    const index = JSON.parse(data.files['room_index.json'].content);
                    _globalBroadcastEnabled = index.broadcastEnabled === true;
                }
            } catch (e) {
                console.warn('读取全局开关状态失败:', e);
            }
        }

        // 更新公告栏显示（拍卖播报优先）
        function updateMarqueeWithBroadcast() {
            const marqueeEl = document.getElementById('newsMarquee');
            if (!marqueeEl) return;

            // 检查全局拍卖快讯公告开关 + 全网拍卖快讯开关
            if (_globalBroadcastEnabled && currentConfig.auctionNews !== false && auctionBroadcastQueue.length > 0) {
                // 有拍卖播报，显示播报内容
                const broadcastTexts = auctionBroadcastQueue.map(item => item.text).join('　　◆　　');
                marqueeEl.textContent = '📢 拍卖快讯：' + broadcastTexts;
                marqueeEl.style.color = '#ff6b6b';
                marqueeEl.style.textShadow = '0 0 10px #ff6b6b, 0 0 20px #ff6b6b';
                marqueeEl.style.paddingLeft = '100%';
                restartMarquee(true); // 拍卖播报长度变化，重置动画并恒定速度
            } else {
                // 没有拍卖播报，恢复普通公告
                const normalText = getNewsMarqueeText();
                marqueeEl.textContent = normalText;
                marqueeEl.style.color = '#ffd700';
                marqueeEl.style.textShadow = '0 0 10px #ffd700, 0 0 20px #ffd700';
                marqueeEl.style.paddingLeft = '100%';
                restartMarquee(true); // 普通公告长度变化，重置动画并恒定速度
            }
        }

        function openChatRoomEntry() {
            const modal = document.getElementById('chatRoomEntryModal');
            modal.style.display = 'flex';
            const savedNick = localStorage.getItem('TFJL_UserName') || '';
            const hasSetNick = localStorage.getItem('TFJL_HasSetNick') === 'true';
            const nickInput = document.getElementById('chatRoomNickInput');
            const nickEditBtn = document.getElementById('nickEditBtn');
            nickInput.value = savedNick;
            
            if (hasSetNick && savedNick) {
                // 已设置昵称
                nickInput.readOnly = true;
                nickEditBtn.textContent = '已设置';
                nickEditBtn.disabled = true;
                nickEditBtn.style.opacity = '0.5';
            } else if (savedNick) {
                // 有昵称但未标记为已设置
                nickInput.readOnly = true;
                nickEditBtn.textContent = '设置';
            } else {
                // 没有昵称
                nickInput.readOnly = false;
                nickEditBtn.textContent = '保存';
            }
            
            const savedRoom = localStorage.getItem('TFJL_ChatRoom') || 'TF001';
            document.getElementById('chatRoomIdInput').value = savedRoom;
            document.getElementById('chatRoomIdInput').focus();
        }

        function toggleNickEdit() {
            const nickInput = document.getElementById('chatRoomNickInput');
            const nickEditBtn = document.getElementById('nickEditBtn');
            const hasSetNick = localStorage.getItem('TFJL_HasSetNick') === 'true';
            const currentNick = localStorage.getItem('TFJL_UserName');
            
            if (hasSetNick && currentNick) {
                // 已经设置过昵称，不能再修改
                alert('抱歉，昵称只能设置一次！\n如需修改请联系管理员。');
                return;
            }
            
            if (nickInput.readOnly) {
                // 进入编辑模式
                if (currentNick) {
                    const confirm = window.confirm('确定要设置昵称吗？设置后无法自行修改！');
                    if (!confirm) return;
                }
                nickInput.readOnly = false;
                nickEditBtn.textContent = '保存';
                nickInput.focus();
            } else {
                // 保存昵称
                const newNick = nickInput.value.trim();
                if (!newNick) {
                    alert('昵称不能为空！');
                    return;
                }
                localStorage.setItem('TFJL_UserName', newNick);
                localStorage.setItem('TFJL_HasSetNick', 'true'); // 标记已设置
                persistNicknameToDisk(); // 同步写入本地磁盘（重装不丢）
                nickInput.readOnly = true;
                nickEditBtn.textContent = '已设置';
                nickEditBtn.disabled = true;
                nickEditBtn.style.opacity = '0.5';
                alert('昵称已设置成功！以后无法自行修改。');
            }
        }

        function closeChatRoomEntry() {
            document.getElementById('chatRoomEntryModal').style.display = 'none';
        }

        // ========== 登录状态本地磁盘持久化（独立于 webview 存储，重启/更新/清缓存都不丢） ==========
        // 用户初衷：安装后登录一次，之后（重启 App / 自动更新 / webview 缓存被清）都不再弹密码门。
        // webview localStorage 在某些更新/重开场景下会被清空，所以把"已登录"标记落地到 D 盘文件。
        const AUTH_DISK_PATH = 'D:\\withfriends\\塔防精灵助手数据\\data\\auth_state.json';

        // 写登录状态到磁盘（仅桌面端；网页版无 Tauri 时忽略）
        function saveAuthToDisk(loggedIn) {
            const T = window.__TAURI__ || window.__TAURI_INTERNALS__;
            if (!T) return;
            try {
                _tauriInvokeSafe('write_text_file', {
                    filePath: AUTH_DISK_PATH,
                    content: JSON.stringify({ loggedIn: !!loggedIn, at: new Date().toISOString() })
                });
            } catch (e) {}
        }
        // 从磁盘读登录状态（异步；丢失/异常时回退 false 不阻塞）
        async function isLoggedInFromDisk() {
            const T = window.__TAURI__ || window.__TAURI_INTERNALS__;
            if (!T) return false;
            try {
                const txt = await _tauriInvokeSafe('read_text_file_auto', { filePath: AUTH_DISK_PATH });
                if (txt) { const o = JSON.parse(txt); return !!(o && o.loggedIn); }
            } catch (e) {}
            return false;
        }
        // 清磁盘登录标记（退出登录时调用）
        function clearAuthOnDisk() {
            const T = window.__TAURI__ || window.__TAURI_INTERNALS__;
            if (!T) return;
            try { _tauriInvokeSafe('delete_file', { filePath: AUTH_DISK_PATH }); } catch (e) {}
        }

        // ========== 昵称本地磁盘持久化（独立于安装目录，重启/更新/卸载重装都不丢） ==========
        const NICK_DISK_PATH = 'D:\\withfriends\\塔防精灵助手数据\\data\\nickname.json';

        async function _tauriInvokeSafe(name, args) {
            const fn = window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke;
            if (!fn) return null;
            try { return await fn(name, args); } catch (e) { return null; }
        }

        // 把当前昵称状态写入本地磁盘（网页版无 Tauri 时仅用 localStorage，不写盘）
        async function persistNicknameToDisk() {
            if (!(window.__TAURI__ || window.__TAURI_INTERNALS__)) return;
            const nick = localStorage.getItem('TFJL_UserName') || '';
            const hasSet = localStorage.getItem('TFJL_HasSetNick') === 'true';
            try {
                if (!nick) {
                    await _tauriInvokeSafe('delete_file', { filePath: NICK_DISK_PATH }); // 昵称被清空则一并删除磁盘记录
                    return;
                }
                await _tauriInvokeSafe('write_text_file', {
                    filePath: NICK_DISK_PATH,
                    content: JSON.stringify({ nick: nick, hasSet: hasSet, savedAt: new Date().toISOString() })
                });
            } catch (e) {}
        }

        // 加载时从本地磁盘读回昵称，同步进 localStorage（使所有读取逻辑默认加载到已保存昵称）
        async function restoreNicknameFromDisk() {
            if (!(window.__TAURI__ || window.__TAURI_INTERNALS__)) return;
            try {
                const txt = await _tauriInvokeSafe('read_text_file_auto', { filePath: NICK_DISK_PATH });
                if (txt) {
                    const obj = JSON.parse(txt);
                    if (obj && obj.nick) {
                        localStorage.setItem('TFJL_UserName', obj.nick);
                        localStorage.setItem('TFJL_HasSetNick', obj.hasSet ? 'true' : 'false');
                    }
                } else {
                    // 磁盘无记录：若 localStorage 已有昵称，迁移写入磁盘（兼容旧版仅存 localStorage 的用户）
                    if (localStorage.getItem('TFJL_UserName')) await persistNicknameToDisk();
                }
            } catch (e) {}
        }

        // ========== 昵称设置（全局唯一，仅用于发言/分享脚本展示） ==========
        async function getUsedNicks() {
            try {
                const token = getGistToken();
                const r = await fetch('https://api.github.com/gists/' + GIST_ID, {
                    headers: { 'Accept': 'application/vnd.github.v3+json', ...(token && { 'Authorization': 'token ' + token }) }
                });
                if (!r.ok) return [];
                const d = await r.json();
                const c = d.files && d.files['room_index.json'] && d.files['room_index.json'].content;
                if (!c) return [];
                const index = JSON.parse(c);
                return index.usedNicks || [];
            } catch (e) { return []; }
        }

        async function saveUsedNicks(usedNicks) {
            const token = getGistToken();
            if (!token) return false;
            try {
                const r = await fetch('https://api.github.com/gists/' + GIST_ID, {
                    headers: { 'Accept': 'application/vnd.github.v3+json', ...(token && { 'Authorization': 'token ' + token }) }
                });
                if (!r.ok) return false;
                const d = await r.json();
                const c = d.files && d.files['room_index.json'] && d.files['room_index.json'].content;
                const index = c ? JSON.parse(c) : {};
                index.usedNicks = usedNicks;
                const pr = await fetch('https://api.github.com/gists/' + GIST_ID, {
                    method: 'PATCH',
                    headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': 'token ' + token },
                    body: JSON.stringify({ files: { 'room_index.json': { content: JSON.stringify(index, null, 2) } } })
                });
                return pr.ok;
            } catch (e) { return false; }
        }

        // 确保已设置昵称：已设置直接返回；未设置弹窗强制设置（全局唯一）。取消返回 null。
        // force=true：真·必须（隐藏取消按钮，不设进不去），用于启动强制设置门槛。
        function ensureNickname(force) {
            return new Promise((resolve) => {
                const existing = localStorage.getItem('TFJL_UserName');
                const hasSet = localStorage.getItem('TFJL_HasSetNick') === 'true';
                // 视为"已设"的条件：hasSet 标记为真 且 昵称非空 且 不是兜底字面量「匿名用户」
                const reallySet = hasSet && existing && existing.trim() && existing.trim() !== '匿名用户';
                if (reallySet) { resolve(existing); return; }

                const modal = document.getElementById('nickSetupModal');
                const input = document.getElementById('nickSetupInput');
                const errEl = document.getElementById('nickSetupErr');
                const saveBtn = document.getElementById('nickSetupSave');
                const cancelBtn = document.getElementById('nickSetupCancel');
                input.value = '';
                errEl.textContent = '';
                modal.style.display = 'flex';
                setTimeout(() => input.focus(), 50);
                // force 模式：真·必须（隐藏取消、禁用遮罩关闭/ESC，不设进不去）
                if (force) {
                    cancelBtn.style.display = 'none';
                    modal.onclick = (e) => { if (e.target === modal) { /* 强制模式禁止点遮罩关闭 */ } };
                    document.addEventListener('keydown', forceEscBlocker, true);
                }
                function forceEscBlocker(e) { if (e.key === 'Escape') e.stopPropagation(); }

                const cleanup = () => {
                    modal.style.display = 'none';
                    modal.onclick = null;
                    document.removeEventListener('keydown', forceEscBlocker, true);
                    saveBtn.onclick = null;
                    cancelBtn.onclick = null;
                    input.onkeydown = null;
                };

                cancelBtn.onclick = force ? () => {} : () => { cleanup(); resolve(null); };
                input.onkeydown = (e) => { if (e.key === 'Enter') saveBtn.click(); };
                saveBtn.onclick = async () => {
                    const v = input.value.trim();
                    if (v.length < 2) { errEl.textContent = '昵称至少 2 个字'; return; }
                    const used = await getUsedNicks();
                    if (used.includes(v)) { errEl.textContent = '昵称 "' + v + '" 已被使用，请换一个'; return; }
                    localStorage.setItem('TFJL_UserName', v);
                    localStorage.setItem('TFJL_HasSetNick', 'true');
                    persistNicknameToDisk(); // 同步写入本地磁盘（重装不丢）
                    if (window.refreshProfileLabel) window.refreshProfileLabel(); // 同步右上角个人中心昵称
                    if (typeof recordLoginEvent === 'function') recordLoginEvent(); // 首设昵称即记一次登录打卡
                    if (window.refreshWallNickname) window.refreshWallNickname(); // 同步刷新需求墙昵称框
                    used.push(v);
                    await saveUsedNicks(used);
                    // 🔴 2026-11-19 邀请码追溯：新用户设完昵称后，把「使用人」回填到本次用的邀请码
                    try {
                        const pendingCode = sessionStorage.getItem('TFJL_PendingInvite');
                        if (pendingCode && window.__invite && typeof window.__invite.bindNick === 'function') {
                            window.__invite.bindNick(pendingCode, v).catch(() => {});
                            sessionStorage.removeItem('TFJL_PendingInvite');
                        }
                    } catch (e) {}
                    cleanup();
                    resolve(v);
                };
            });
        }

        function hideRefPreview() {
            document.getElementById('refImagePreview').classList.remove('show');
        }
        function showRefPreview(src, title) {
            const el = document.getElementById('refImagePreview');
            document.getElementById('refImagePreviewImg').src = src;
            document.getElementById('refImagePreviewTitle').textContent = title || '';
            el.classList.add('show');
        }

        async function joinChatRoom() {
            const roomId = document.getElementById('chatRoomIdInput').value.trim();
            const nick = document.getElementById('chatRoomNickInput').value.trim();
            if (!roomId) { alert('请输入拍卖会ID'); return; }
            if (!nick) { alert('请输入昵称'); return; }

            // 检查房间白名单和昵称唯一性
            try {
                const token = getGistToken();
                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                const indexResponse = await fetch(indexUrl, {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        ...(token && { 'Authorization': `token ${token}` })
                    }
                });
                
                if (indexResponse.ok) {
                    const indexData = await indexResponse.json();
                    if (indexData.files && indexData.files['room_index.json'] && indexData.files['room_index.json'].content) {
                        const index = JSON.parse(indexData.files['room_index.json'].content);
                        const allowedRooms = index.allowedRooms || [];
                        const blockedRooms = index.blockedRooms || [];
                        const usedNicks = index.usedNicks || [];

                        // 黑名单检查（优先级最高，无论白名单模式）
                        const isBlocked = blockedRooms.some(r => {
                            const existingId = typeof r === 'string' ? r : r.id;
                            return existingId === roomId;
                        });
                        if (isBlocked) {
                            const blockInfo = blockedRooms.find(r => (typeof r === 'string' ? r : r.id) === roomId);
                            const reason = typeof blockInfo === 'object' ? blockInfo.reason : '';
                            alert(`房间 "${roomId}" 已被封禁${reason ? '，原因：' + reason : ''}，无法进入`);
                            return;
                        }

                        // 如果白名单不为空，检查房间是否在白名单中
                        if (allowedRooms.length > 0) {
                            const isAllowed = allowedRooms.some(r => {
                                const existingId = typeof r === 'string' ? r : r.id;
                                return existingId === roomId;
                            });
                            if (!isAllowed) {
                                alert(`房间 "${roomId}" 未开放，请联系管理员开通`);
                                return;
                            }
                        }
                        
                        // 昵称统一用全局昵称（TFJL_UserName）判断是否已注册
                        const savedNick = localStorage.getItem('TFJL_UserName') || localStorage.getItem('TFJL_ChatNick');
                        if (nick !== savedNick && usedNicks.includes(nick)) {
                            alert(`昵称 "${nick}" 已被使用，请换一个昵称`);
                            return;
                        }
                        
                        // 如果是新昵称，注册到全局列表
                        if (nick !== savedNick && !usedNicks.includes(nick)) {
                            usedNicks.push(nick);
                            index.usedNicks = usedNicks;
                            
                            // 保存更新后的索引
                            await fetch(indexUrl, {
                                method: 'PATCH',
                                headers: {
                                    'Accept': 'application/vnd.github.v3+json',
                                    'Content-Type': 'application/json',
                                    'Authorization': `token ${token}`
                                },
                                body: JSON.stringify({
                                    files: {
                                        'room_index.json': {
                                            content: JSON.stringify(index, null, 2)
                                        }
                                    }
                                })
                            });
                        }
                    }
                }
            } catch (e) {
                console.warn('检查失败:', e);
            }

            currentChatRoom = roomId;
            currentChatNick = nick;
            localStorage.setItem('TFJL_ChatRoom', roomId);
            localStorage.setItem('TFJL_ChatNick', nick); // 冗余兼容旧逻辑
            // 昵称统一到全局昵称：首次进入聊天室且未设全局昵称时，把聊天昵称同步为全局昵称
            if (!localStorage.getItem('TFJL_UserName')) {
                localStorage.setItem('TFJL_UserName', nick);
                localStorage.setItem('TFJL_HasSetNick', 'true');
                persistNicknameToDisk(); // 同步写入本地磁盘（重装不丢）
            }

            closeChatRoomEntry();
            loadChatRoomSize(); // 加载保存的窗口尺寸
            document.getElementById('chatRoomPanel').style.display = 'flex';
            document.getElementById('chatRoomIdDisplay').textContent = '#' + roomId;

            // 首次进入拍卖行显示规则说明
            if (!localStorage.getItem('TFJL_AuctionRulesRead')) {
                showAuctionRules();
            }

            await fetchChatRoomData();
            renderChatMessages();
            renderAuctionsList();
            startChatRefresh();
            startAuctionCountdown();
        }

        // 拍卖行规则弹窗
        function showAuctionRules() {
            const rulesHtml = `
                <div id="auctionRulesModal" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:99999;display:flex;align-items:center;justify-content:center;">
                    <div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(78,205,196,0.6);border-radius:16px;padding:24px;max-width:420px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5);">
                        <div style="text-align:center;margin-bottom:12px;">
                            <span style="font-size:1.5rem;">🏪</span>
                            <span style="color:#4ecdc4;font-size:1.1rem;font-weight:bold;margin-left:8px;">拍卖行规则</span>
                        </div>
                        <div style="background:rgba(251,191,36,0.15);border:1px solid rgba(251,191,36,0.4);border-radius:8px;padding:8px 12px;margin-bottom:14px;text-align:center;">
                            <span style="color:#fbbf24;font-size:0.85rem;font-weight:bold;">⚠️ 首次进入，请仔细阅读！关闭后可在拍卖行内重新查看</span>
                        </div>
                        <div style="color:rgba(255,255,255,0.85);font-size:0.85rem;line-height:1.8;">
                            <div style="margin-bottom:10px;">
                                <span style="color:#4ade80;">🔨 浏览商品</span><br>
                                点击小锤子图标进入商品浏览页面
                            </div>
                            <div style="margin-bottom:10px;">
                                <span style="color:#fbbf24;">📢 上架商品</span><br>
                                点击「发布拍卖」即可上架商品
                            </div>
                            <div style="margin-bottom:10px;">
                                <span style="color:#60a5fa;">🔄 交换</span><br>
                                交换商品的价格统一填 <b style="color:#fbbf24;">8888</b>，想要物品填自己要的，时间填长一点，可自行找大佬担保，本平台不收费
                            </div>
                            <div style="margin-bottom:10px;">
                                <span style="color:#f472b6;">🛒 求购</span><br>
                                选中自己想要的，尽可能填入最高价钱，停止收购需联系管理员下架
                            </div>
                            <div style="margin-bottom:10px;">
                                <span style="color:#a78bfa;">👑 入驻</span><br>
                                欢迎大佬入驻，非欺诈量且不大者可私聊给房主，量太大网站承受不了，哈哈（查看该房间统计功能
                            </div>
                        </div>
                        <div style="text-align:center;margin-top:16px;">
                            <button onclick="closeAuctionRules()" style="padding:10px 40px;border-radius:8px;border:none;background:linear-gradient(135deg,#4ecdc4,#44a08d);color:white;cursor:pointer;font-size:0.9rem;font-weight:600;">我已阅读并了解规则</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.insertAdjacentHTML('beforeend', rulesHtml);
        }

        function closeAuctionRules() {
            localStorage.setItem('TFJL_AuctionRulesRead', 'true');
            const modal = document.getElementById('auctionRulesModal');
            if (modal) modal.remove();
        }

        // 网站功能说明弹窗（基于欢迎词内容指纹：文案一变即自动重弹；仅网页版，含下载桌面版引导）
        // 文案（标题/功能列表）由管理员后台编辑，经 window.getWelcomeGuideData() 从云端读取（含失败兜底）
        // 已读标记用「内容指纹」而非版本号：管理员重新发布（改文案）指纹即变，所有用户下次进入自动重看一次。

        // 欢迎词内容指纹：标题+正文任一变化即改变，用于「改了文案就让所有用户立即重看」
        function welcomeFingerprint(t, c) {
            const s = JSON.stringify([t || '', c || '']);
            let h = 5381;
            for (let i = 0; i < s.length; i++) h = (((h << 5) + h) + s.charCodeAt(i)) >>> 0;
            return 'fp' + h.toString(36);
        }
        let _welcomeFp = null; // 当前弹窗对应的指纹；关闭时写入已读标记

        async function showWelcomeGuide(force) {
            // 桌面版用户已在 APP 内，无需引导下载；仅网页版弹
            if (window.__TAURI__ || window.__TAURI_INTERNALS__) return;
            if (document.getElementById('welcomeGuideModal')) return; // 已开着不重复弹
            // 先取云端欢迎词（内容变化→指纹变化→自动判定未读）
            let data = null;
            try { if (typeof window.getWelcomeGuideData === 'function') data = await window.getWelcomeGuideData(); } catch (e) {}
            if (!data || !data.content || !data.content.trim()) return; // 无文案不弹
            const fp = welcomeFingerprint(data.title, data.content);
            const readKey = 'TFJL_WelcomeRead_fp';
            // force=true = 手动触发（菜单「📖 功能说明」），无视已读强制展示
            if (!force) { try { if (localStorage.getItem(readKey) === fp) return; } catch (e) {} }
            _welcomeFp = fp;
            if (window.trackFeature) window.trackFeature(force ? '功能说明手动打开' : '欢迎弹窗展示');
            const title = data.title || '欢迎来到塔防精灵助手';
            const items = data.content.split('\n').map(s => s.trim()).filter(Boolean);
            const itemsHtml = items.map(t => '<div style="margin-bottom:8px;">' + escapeHtml(t) + '</div>').join('');
            const guideHtml = `
                <div id="welcomeGuideModal" style="position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:99999;display:flex;align-items:center;justify-content:center;">
                    <div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.5);border-radius:16px;padding:24px;max-width:460px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5);">
                        <div style="text-align:center;margin-bottom:12px;">
                            <span style="font-size:1.5rem;">🎮</span>
                            <span style="color:#ffd700;font-size:1.1rem;font-weight:bold;margin-left:8px;">${escapeHtml(title)}</span>
                        </div>
                        <div style="background:rgba(251,191,36,0.15);border:1px solid rgba(251,191,36,0.4);border-radius:8px;padding:8px 12px;margin-bottom:14px;text-align:center;">
                            <span style="color:#fbbf24;font-size:0.85rem;font-weight:bold;">⚠️ 首次使用，请了解核心功能</span>
                        </div>
                        <div style="color:rgba(255,255,255,0.85);font-size:0.85rem;line-height:1.8;">
                            ${itemsHtml}
                        </div>
                        <div style="background:rgba(255,152,0,0.12);border:1px solid rgba(255,152,0,0.4);border-radius:8px;padding:8px 12px;margin-top:10px;text-align:center;">
                            <span style="color:#ffb74d;font-size:0.8rem;">📥 <b>下载桌面版</b>解锁：本地 OCR 识别、寒冰暗月连打、后台挂机自动操作</span>
                        </div>
                        <div style="display:flex;gap:10px;margin-top:16px;justify-content:center;flex-wrap:wrap;">
                            <button onclick="closeWelcomeGuide();openDownloadModal();" style="padding:10px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#ff9800,#e65100);color:white;cursor:pointer;font-size:0.85rem;font-weight:600;">📥 下载桌面版</button>
                            <button onclick="closeWelcomeGuide();openHelpPage();" style="padding:10px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#4fc3f7,#0288d1);color:white;cursor:pointer;font-size:0.85rem;font-weight:600;">📖 查看完整帮助</button>
                            <button onclick="closeWelcomeGuide()" style="padding:10px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#ffd700,#f59e0b);color:#1a1a2e;cursor:pointer;font-size:0.85rem;font-weight:600;">开始使用</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.insertAdjacentHTML('beforeend', guideHtml);
        }

        function closeWelcomeGuide() {
            try { if (_welcomeFp) localStorage.setItem('TFJL_WelcomeRead_fp', _welcomeFp); } catch (e) {}
            const modal = document.getElementById('welcomeGuideModal');
            if (modal) modal.remove();
        }

        // （已移除基于大版本的引导；现按欢迎词内容指纹自动重弹，见 welcomeFingerprint 与 TFJL_WelcomeRead_fp）
        // 主页加载后，仅网页版用户、按欢迎词内容指纹（文案变自动重弹）弹出欢迎/下载引导（桌面版已在 APP 内，不弹）
        (function _initWelcomeGuide() {
            // 🔴 2026-09-18 修复「欢迎弹窗无法触发」：getWelcomeGuideData 定义在 app-core.js，
            //    脚本/懒加载顺序不定——app-features 先执行时它还不存在，原一次性 fire 直接 return 且永不重试。
            //    现改为等待就绪（最多 30 次 × 1s）；并暴露到 window 供菜单手动触发。
            // 🟢 2026-11-03 顺序修正：密码门 → 昵称 → 欢迎。原版在 DOMContentLoaded 抢跑，会压在密码框/昵称框上
            //    （新用户刚输 tfjl 没输完就跳出欢迎）。现在必须等 app-core/app-effects 在昵称设完后广播的 app-ready。
            let tries = 0;
            const gateOpen = function () {
                const ov = document.getElementById('passwordOverlay');
                if (!ov) return false;
                const d = ov.style.display;
                return d !== 'none' && d !== '';
            };
            const fire = function () {
                if (window.__TAURI__ || window.__TAURI_INTERNALS__) return;
                if (document.getElementById('welcomeGuideModal')) return; // 已开着
                if (gateOpen() || !window.__appUnlocked) {
                    if (tries++ < 240) setTimeout(fire, 500);   // 最多等 2 分钟，等用户输密码 + 设昵称
                    return;
                }
                if (typeof window.getWelcomeGuideData !== 'function' && tries < 60) {
                    tries++;
                    setTimeout(fire, 1000);
                    return;
                }
                showWelcomeGuide();
            };
            window.showWelcomeGuide = showWelcomeGuide;   // force 参数：true=无视已读强制弹
            window.closeWelcomeGuide = closeWelcomeGuide; // 弹窗按钮 inline onclick 需要
            try { document.addEventListener('tfjl:app-ready', function () { setTimeout(fire, 350); }); } catch (e) {}
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(fire, 900); });
            else setTimeout(fire, 900);
        })();

        function closeChatRoom() {
            const panel = document.getElementById('chatRoomPanel');
            if (panel) panel.style.display = 'none';
            // 🔴 2026-09-07 关面板即彻底停掉所有拍卖行后台定时（之前只隐藏面板会残留 interval 持续后台跑）
            if (typeof __tfjlStopAuctionTimers === 'function') __tfjlStopAuctionTimers();
            else {
                if (chatRefreshInterval) clearInterval(chatRefreshInterval);
                if (auctionCounterInterval) clearInterval(auctionCounterInterval);
                currentChatRoom = null;
            }
        }

        function resizeChatRoom(deltaWidth, deltaHeight) {
            const panel = document.getElementById('chatRoomPanel');
            const currentHeight = panel.offsetHeight;
            
            // 只调整高度，宽度保持420px不变
            const newHeight = Math.max(400, Math.min(900, currentHeight + deltaHeight));
            
            panel.style.height = newHeight + 'px';
            
            // 保存到localStorage
            localStorage.setItem('TFJL_ChatRoomHeight', newHeight);
        }

        function resetChatRoomSize() {
            const panel = document.getElementById('chatRoomPanel');
            panel.style.height = '700px';
            
            // 清除本地存储的尺寸
            localStorage.removeItem('TFJL_ChatRoomHeight');
        }

        // ==================== 图片管理（每个图片一个文件） ====================
        
        // 保存图片到单独文件
        async function saveImage(auctionId, imageData) {
            const token = getGistToken();
            if (!token) throw new Error('未设置Token');
            
            // 去掉 base64 前缀，只保存纯 base64 数据
            const base64Data = imageData.replace(/^data:image\/\w+;base64,/, '');
            
            // 文件名加入房间号、时间戳和随机数，确保唯一
            const roomId = currentChatRoom || 'default';
            const timestamp = Date.now();
            const random = Math.random().toString(36).substr(2, 6);
            const filename = `auction_${auctionId}_${roomId}_${timestamp}_${random}.txt`;
            
            // 检查是否已经存在该图片的 GIST_ID
            const storageKey = `auction_img_gist_${roomId}_${auctionId}`;
            const existingGistId = localStorage.getItem(storageKey);
            
            if (existingGistId) {
                // 如果存在，使用 PATCH 更新现有 Gist
                const patchResponse = await fetch(`https://api.github.com/gists/${existingGistId}`, {
                    method: 'PATCH',
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'Authorization': `token ${token}`
                    },
                    body: JSON.stringify({
                        files: {
                            [filename]: {
                                content: base64Data
                            }
                        }
                    })
                });
                
                if (patchResponse.ok) {
                    const data = await patchResponse.json();
                    
                    // 更新 localStorage 缓存
                    const now = Date.now();
                    const cacheData = {
                        data: imageData,
                        timestamp: now,
                        gistId: existingGistId,
                        roomId: roomId
                    };
                    localStorage.setItem(`auction_img_${roomId}_${auctionId}`, JSON.stringify(cacheData));
                    
                    // 返回 Gist ID（用于保存到房间配置文件）
                    return existingGistId;
                }
                // 如果 PATCH 失败，继续创建新的
            }
            
            // 如果不存在或 PATCH 失败，创建新的 Gist
            const response = await fetch('https://api.github.com/gists', {
                method: 'POST',
                headers: {
                    'Accept': 'application/vnd.github.v3+json',
                    'Content-Type': 'application/json',
                    'Authorization': `token ${token}`
                },
                body: JSON.stringify({
                    description: `拍卖图片: ${auctionId} (房间: ${roomId})`,
                    public: false,
                    files: {
                        [filename]: {
                            content: base64Data
                        }
                    }
                })
            });
            
            if (!response.ok) throw new Error('保存图片失败');
            
            const data = await response.json();
            const fileData = data.files[filename];
            const gistUrl = fileData?.raw_url || data.html_url;
            
            // 保存 GIST_ID 到 localStorage（key 包含房间号）
            localStorage.setItem(storageKey, data.id);
            
            // 同时保存到 localStorage（缓存7天）
            const now = Date.now();
            const cacheData = {
                data: imageData,
                timestamp: now,
                gistId: data.id,
                roomId: roomId
            };
            localStorage.setItem(`auction_img_${roomId}_${auctionId}`, JSON.stringify(cacheData));
            
            // 清理7天前的缓存
            const allKeys = Object.keys(localStorage);
            allKeys.forEach(key => {
                if (key.startsWith('auction_img_')) {
                    try {
                        const item = JSON.parse(localStorage.getItem(key));
                        if (item.timestamp && now - item.timestamp > 7 * 24 * 60 * 60 * 1000) {
                            localStorage.removeItem(key);
                        }
                    } catch (e) {
                        localStorage.removeItem(key);
                    }
                }
            });
            
            // 返回 Gist ID（用于保存到房间配置文件）
            return data.id;
        }

        // 从Gist加载图片（返回base64格式）
        // 参数可以是 auctionId 或 imageGistId
        async function loadImage(auctionIdOrGistId) {
            // 获取当前房间号
            const roomId = currentChatRoom || 'default';
            
            // 判断传入的是 auctionId 还是 imageGistId
            // imageGistId 是完整的 Gist ID（32位），auctionId 是 4 位数字
            const isGistId = auctionIdOrGistId && auctionIdOrGistId.length > 10;
            
            let imgGistId = null;
            let auctionId = null;
            
            if (isGistId) {
                // 直接传入的是 Gist ID
                imgGistId = auctionIdOrGistId;
            } else {
                // 传入的是 auctionId，需要查找对应的 Gist ID
                auctionId = auctionIdOrGistId;
                
                // 优先从 localStorage 读取缓存
                const cached = localStorage.getItem(`auction_img_${roomId}_${auctionId}`);
                if (cached) {
                    try {
                        const cacheData = JSON.parse(cached);
                        return cacheData.data || cacheData;
                    } catch (e) {
                        return cached;
                    }
                }
                
                // 从 localStorage 获取图片的 GIST_ID
                imgGistId = localStorage.getItem(`auction_img_gist_${roomId}_${auctionId}`);
            }
            
            if (!imgGistId) return null;
            
            const token = getGistToken();
            
            try {
                const response = await fetch(`https://api.github.com/gists/${imgGistId}`, {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        ...(token && { 'Authorization': `token ${token}` })
                    }
                });
                if (!response.ok) return null;
                
                const data = await response.json();
                
                // 查找文件内容
                let content = null;
                for (const filename in data.files) {
                    if (filename.startsWith('auction_')) {
                        content = data.files[filename].content;
                        // 从文件名提取 auctionId
                        const match = filename.match(/auction_(\d+)_/);
                        if (match) auctionId = match[1];
                        break;
                    }
                }
                
                if (!content) return null;
                const base64Url = `data:image/jpeg;base64,${content}`;
                
                // 保存到 localStorage（缓存7天）
                if (auctionId) {
                    const now = Date.now();
                    const cacheData = {
                        data: base64Url,
                        timestamp: now,
                        gistId: imgGistId,
                        roomId: roomId
                    };
                    localStorage.setItem(`auction_img_${roomId}_${auctionId}`, JSON.stringify(cacheData));
                    
                    // 清理7天前的缓存
                    const allKeys = Object.keys(localStorage);
                    allKeys.forEach(key => {
                        if (key.startsWith('auction_img_')) {
                            try {
                                const item = JSON.parse(localStorage.getItem(key));
                                if (item.timestamp && now - item.timestamp > 7 * 24 * 60 * 60 * 1000) {
                                    localStorage.removeItem(key);
                                }
                            } catch (e) {
                                localStorage.removeItem(key);
                            }
                        }
                    });
                }
                
                return base64Url;
            } catch (error) {
                console.warn('加载图片失败:', error);
                return null;
            }
        }

        // 获取图片（从单独文件）
        async function getImage(auctionId) {
            return await loadImage(auctionId);
        }

        // 标记图片为已结束（不需要操作，因为每个图片是独立文件）
        async function markImageAsEnded(auctionId) {
            // 每个图片文件独立管理，不需要额外操作
            // 可以在拍卖结束的回调中调用
        }

        // 删除过期图片Gist（7天前）
        async function deleteExpiredImages() {
            const token = getGistToken();
            if (!token) {
                console.warn('未设置Token，跳过图片清理');
                return;
            }

            try {
                const now = Date.now();
                const sevenDaysAgo = now - (7 * 24 * 60 * 60 * 1000);
                let deletedCount = 0;
                
                // 遍历 localStorage 中所有图片 GIST_ID
                const allKeys = Object.keys(localStorage);
                for (const key of allKeys) {
                    if (key.startsWith('auction_img_gist_')) {
                        // 从 key 提取 roomId 和 auctionId
                        // key 格式: auction_img_gist_${roomId}_${auctionId}
                        const suffix = key.replace('auction_img_gist_', '');
                        const imgGistId = localStorage.getItem(key);
                        
                        // 对应的缓存 key: auction_img_${roomId}_${auctionId}
                        const cacheKey = `auction_img_${suffix}`;
                        const cacheData = localStorage.getItem(cacheKey);
                        let timestamp = 0;
                        try {
                            const cache = JSON.parse(cacheData);
                            timestamp = cache.timestamp || 0;
                        } catch (e) {
                            continue;
                        }
                        
                        // 如果超过7天，删除Gist
                        if (timestamp && timestamp < sevenDaysAgo) {
                            try {
                                const deleteResponse = await fetch(`https://api.github.com/gists/${imgGistId}`, {
                                    method: 'DELETE',
                                    headers: {
                                        'Accept': 'application/vnd.github.v3+json',
                                        'Authorization': `token ${token}`
                                    }
                                });
                                
                                if (deleteResponse.ok) {
                                    deletedCount++;
                                    localStorage.removeItem(key);
                                    localStorage.removeItem(cacheKey);
                                }
                            } catch (e) {
                                console.warn(`删除图片Gist失败: ${suffix}`, e);
                            }
                        }
                    }
                }
                
            } catch (error) {
                console.error('清理过期图片失败:', error);
            }
        }

        // 启动图片清理定时任务（每天执行一次）
        function startImageCleanup() {
            // 立即执行一次
            deleteExpiredImages();
            
            // 每天凌晨2点执行
            setInterval(() => {
                deleteExpiredImages();
            }, 24 * 60 * 60 * 1000);
        }

        function loadChatRoomSize() {
            const savedHeight = localStorage.getItem('TFJL_ChatRoomHeight');
            
            if (savedHeight) {
                const panel = document.getElementById('chatRoomPanel');
                panel.style.height = savedHeight + 'px';
            }
        }

        function switchChatRoom() {
            // 显示入口弹窗，预填充当前房间ID和昵称
            const roomIdInput = document.getElementById('chatRoomIdInput');
            const nickInput = document.getElementById('chatRoomNickInput');
            if (roomIdInput) roomIdInput.value = currentChatRoom || '';
            if (nickInput) nickInput.value = currentChatNick || '';
            document.getElementById('chatRoomEntryModal').style.display = 'flex';
        }

        function toggleChatRoomTab(tab) {
            const chatTab = document.getElementById('chatRoomTabChat');
            const auctionTab = document.getElementById('chatRoomTabAuctions');
            if (tab === 'auctions') {
                chatTab.style.display = 'none';
                auctionTab.style.display = 'flex';
            } else {
                chatTab.style.display = 'flex';
                auctionTab.style.display = 'none';
            }
        }

        // 更新房间索引文件（返回冲突信息供调用方处理）
        async function updateRoomIndex(roomId, gistId) {
            const token = getGistToken();
            if (!token) {
                console.warn('未设置Token，无法更新索引');
                return { warning: '未设置Token' };
            }
            
            try {
                // 使用固定的索引文件 URL
                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                
                // 先获取现有的索引文件
                let indexData = {};
                const response = await fetch(indexUrl, {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Authorization': `token ${token}`
                    }
                });
                
                if (response.ok) {
                    const data = await response.json();
                    if (data.files && data.files['room_index.json'] && data.files['room_index.json'].content) {
                        try {
                            indexData = JSON.parse(data.files['room_index.json'].content);
                        } catch (e) {
                            console.error('❌ 解析索引文件失败，中止更新以防数据丢失');
                            return { error: '解析索引文件失败' };
                        }
                    } else {
                        console.error('❌ 索引文件内容为空，中止更新以防数据丢失');
                        return { error: '索引文件内容为空' };
                    }
                } else {
                    console.error(`❌ 获取索引文件失败: ${response.status}`);
                    return { error: `获取索引失败: ${response.status}` };
                }
                
                // 检查是否已存在相同的 Gist ID
                if (indexData[roomId] === gistId) {
                    return null;
                }
                
                // 【冲突检测】如果索引中已有不同的Gist ID，说明其他设备已抢先创建
                if (indexData[roomId] && indexData[roomId] !== gistId) {
                    return { conflict: true, existingGistId: indexData[roomId] };
                }
                
                // 更新索引
                indexData[roomId] = gistId;
                
                // 保存索引文件（带重试机制）
                let patchSuccess = false;
                let retryCount = 0;
                const maxRetries = 3;
                
                while (!patchSuccess && retryCount < maxRetries) {
                    const patchResponse = await fetch(indexUrl, {
                        method: 'PATCH',
                        headers: {
                            'Accept': 'application/vnd.github.v3+json',
                            'Content-Type': 'application/json',
                            'Authorization': `token ${token}`
                        },
                        body: JSON.stringify({
                            files: {
                                'room_index.json': {
                                    content: JSON.stringify(indexData, null, 2)
                                }
                            }
                        })
                    });
                    
                    if (patchResponse.ok) {
                        patchSuccess = true;
                        // 更新 localStorage 缓存
                        localStorage.setItem(INDEX_GIST_ID_KEY, GIST_ID);
                    } else {
                        retryCount++;
                        if (retryCount < maxRetries) {
                            await new Promise(r => setTimeout(r, 500 * retryCount)); // 递增等待
                        }
                    }
                }
                
                if (!patchSuccess) {
                    console.error(`❌ 更新索引失败，已重试${maxRetries}次`);
                    return { error: '更新索引失败' };
                }
            } catch (error) {
                console.error('更新房间索引失败:', error);
                return { error: error.message };
            }
        }

        async function fetchChatRoomData() {
            try {
                const token = getGistToken();
                const roomId = currentChatRoom || 'default';
                const filename = `chatrooms_${roomId}.json`;
                
                // 优先从 localStorage 获取该房间的 GIST_ID
                let roomGistId = localStorage.getItem(`chatroom_gist_${roomId}`);
                
                // 如果 localStorage 没有，尝试从索引文件获取
                if (!roomGistId) {
                    try {
                        // 使用固定的索引文件 URL
                        const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                        const indexResponse = await fetch(indexUrl, {
                            headers: {
                                'Accept': 'application/vnd.github.v3+json',
                                ...(token && { 'Authorization': `token ${token}` })
                            }
                        });
                        
                        if (indexResponse.ok) {
                            const data = await indexResponse.json();
                            if (data.files && data.files['room_index.json'] && data.files['room_index.json'].content) {
                                try {
                                    const indexData = JSON.parse(data.files['room_index.json'].content);
                                    if (indexData[roomId]) {
                                        roomGistId = indexData[roomId];
                                        // 缓存到 localStorage
                                        localStorage.setItem(`chatroom_gist_${roomId}`, roomGistId);
                                    }
                                } catch (e) {
                                    console.warn('解析索引文件失败');
                                }
                            }
                        } else {
                            console.error(`❌ 获取索引文件失败: ${indexResponse.status}`);
                        }
                    } catch (e) {
                        console.warn('获取索引文件失败:', e);
                    }
                } else {
                }
                
                if (roomGistId) {
                    // 从独立 Gist 加载房间数据
                    const response = await fetch(`https://api.github.com/gists/${roomGistId}`, {
                        headers: {
                            'Accept': 'application/vnd.github.v3+json',
                            ...(token && { 'Authorization': `token ${token}` })
                        }
                    });
                    
                    if (response.ok) {
                        const data = await response.json();
                        if (data.files && data.files[filename]) {
                            const content = data.files[filename].content;
                            if (content) {
                                try {
                                    const parsed = JSON.parse(content);
                                    
                                    // 检查数据结构，兼容两种格式
                                    if (parsed.rooms && parsed.rooms[roomId]) {
                                        // 新格式: { rooms: { "789": { messages, auctions } } }
                                        chatRoomData = parsed;
                                    } else if (parsed.messages || parsed.auctions) {
                                        // 旧格式: { messages: [], auctions: [] }
                                        // 转换为新格式
                                        chatRoomData = { rooms: {} };
                                        chatRoomData.rooms[roomId] = parsed;
                                    } else {
                                        // 无效格式，使用默认
                                        chatRoomData = { rooms: {} };
                                        chatRoomData.rooms[roomId] = { messages: [], auctions: [], nextAuctionId: 1 };
                                    }
                                    
                                    // 自动清理过期消息（7天）
                                    const MESSAGE_EXPIRE = 7 * 24 * 60 * 60 * 1000; // 7天
                                    const now = Date.now();
                                    const currentRoom = chatRoomData.rooms[roomId];
                                    if (currentRoom && currentRoom.messages && currentRoom.messages.length > 0) {
                                        const originalLength = currentRoom.messages.length;
                                        currentRoom.messages = currentRoom.messages.filter(msg => {
                                            return msg.author === '系统' || (now - msg.time) < MESSAGE_EXPIRE;
                                        });
                                        if (currentRoom.messages.length < originalLength) {
                                            // 异步保存，不阻塞加载
                                            saveChatRoomData().catch(e => console.warn('清理后保存失败:', e));
                                        }
                                    }
                                    
                                    return;
                                } catch (e) {
                                    console.warn('解析房间数据失败，使用默认值');
                                }
                            }
                        }
                    } else if (response.status === 404 || response.status === 403) {
                        // Gist 不存在或无权限，清除缓存
                        localStorage.removeItem(`chatroom_gist_${roomId}`);
                        roomGistId = null;
                    }
                }
                
                // 如果没有找到房间数据，创建新的
                chatRoomData = { rooms: {} };
                if (token) {
                    try {
                        // saveChatRoomData 内部已包含双重检查、冲突检测和索引更新
                        const newGistId = await saveChatRoomData();
                    } catch (saveError) {
                        console.warn('自动创建房间配置文件失败:', saveError);
                    }
                }
            } catch (error) {
                console.warn('获取聊天室数据失败:', error);
                chatRoomData = { rooms: {} };
            }
        }

        async function saveChatRoomData() {
            const token = getGistToken();
            if (!token) throw new Error('未设置Token');

            // 获取当前房间号
            const roomId = currentChatRoom || 'default';
            const filename = `chatrooms_${roomId}.json`;

            // 确保数据格式正确
            if (!chatRoomData) {
                chatRoomData = { rooms: {} };
            }
            if (!chatRoomData.rooms) {
                chatRoomData.rooms = {};
            }
            if (!chatRoomData.rooms[roomId]) {
                chatRoomData.rooms[roomId] = { messages: [], auctions: [], nextAuctionId: 1 };
            }

            // 从 localStorage 获取该房间的 GIST_ID
            let chatroomGistId = localStorage.getItem(`chatroom_gist_${roomId}`);
            
            // 如果本地没有，先从索引文件获取（可能是其他设备创建的）
            if (!chatroomGistId) {
                try {
                    const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                    const indexResponse = await fetch(indexUrl, {
                        headers: {
                            'Accept': 'application/vnd.github.v3+json',
                            'Authorization': `token ${token}`
                        }
                    });
                    
                    if (indexResponse.ok) {
                        const data = await indexResponse.json();
                        if (data.files && data.files['room_index.json'] && data.files['room_index.json'].content) {
                            const indexData = JSON.parse(data.files['room_index.json'].content);
                            if (indexData[roomId]) {
                                chatroomGistId = indexData[roomId];
                                localStorage.setItem(`chatroom_gist_${roomId}`, chatroomGistId);
                            }
                        }
                    }
                } catch (e) {
                    console.warn('获取索引文件失败:', e);
                }
            }
            
            if (chatroomGistId) {
                try {
                    // 如果存在，使用 PATCH 更新现有 Gist
                    const patchResponse = await fetch(`https://api.github.com/gists/${chatroomGistId}`, {
                        method: 'PATCH',
                        headers: {
                            'Accept': 'application/vnd.github.v3+json',
                            'Content-Type': 'application/json',
                            'Authorization': `token ${token}`
                        },
                        body: JSON.stringify({
                            files: {
                                [filename]: {
                                    content: JSON.stringify(chatRoomData, null, 2)
                                }
                            }
                        })
                    });
                    
                    if (patchResponse.ok) {
                        return chatroomGistId;
                    }
                    // 如果 PATCH 失败（404 或 403），清除 localStorage，重新创建
                    if (patchResponse.status === 404 || patchResponse.status === 403) {
                        localStorage.removeItem(`chatroom_gist_${roomId}`);
                        chatroomGistId = null;
                    }
                } catch (e) {
                    console.warn('PATCH 失败，清除缓存重新创建');
                    localStorage.removeItem(`chatroom_gist_${roomId}`);
                    chatroomGistId = null;
                }
            }
            
            // 只有确实没有已存在的 Gist 时，才创建新的
            if (!chatroomGistId) {
                // 【双重检查】创建前再次从索引文件确认，防止并发导致重复创建
                try {
                    const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                    const checkResponse = await fetch(indexUrl, {
                        headers: {
                            'Accept': 'application/vnd.github.v3+json',
                            'Authorization': `token ${token}`
                        }
                    });
                    if (checkResponse.ok) {
                        const checkData = await checkResponse.json();
                        if (checkData.files && checkData.files['room_index.json'] && checkData.files['room_index.json'].content) {
                            const checkIndex = JSON.parse(checkData.files['room_index.json'].content);
                            if (checkIndex[roomId]) {
                                // 索引中已有其他设备创建的房间，使用已有的
                                chatroomGistId = checkIndex[roomId];
                                localStorage.setItem(`chatroom_gist_${roomId}`, chatroomGistId);
                                // 用已有的Gist ID去PATCH更新数据
                                const patchResp = await fetch(`https://api.github.com/gists/${chatroomGistId}`, {
                                    method: 'PATCH',
                                    headers: {
                                        'Accept': 'application/vnd.github.v3+json',
                                        'Content-Type': 'application/json',
                                        'Authorization': `token ${token}`
                                    },
                                    body: JSON.stringify({
                                        files: {
                                            [filename]: {
                                                content: JSON.stringify(chatRoomData, null, 2)
                                            }
                                        }
                                    })
                                });
                                if (patchResp.ok) {
                                    return chatroomGistId;
                                }
                            }
                        }
                    }
                } catch (e) {
                    console.warn('双重检查失败，继续创建:', e);
                }

                const response = await fetch('https://api.github.com/gists', {
                    method: 'POST',
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'Authorization': `token ${token}`
                    },
                    body: JSON.stringify({
                        description: `聊天室配置: ${roomId}`,
                        public: false,
                        files: {
                            [filename]: {
                                content: JSON.stringify(chatRoomData, null, 2)
                            }
                        }
                    })
                });
                
                if (!response.ok) {
                    const errData = await response.json().catch(() => ({}));
                    throw new Error(errData.message || '保存失败');
                }
                
                const data = await response.json();
                // 保存 GIST_ID 到 localStorage
                localStorage.setItem(`chatroom_gist_${roomId}`, data.id);
                
                // 【冲突检测】更新索引时检查是否有其他设备已抢先创建
                const conflictResult = await updateRoomIndex(roomId, data.id);
                if (conflictResult && conflictResult.conflict && conflictResult.existingGistId) {
                    // 删除刚创建的重复Gist
                    try {
                        await fetch(`https://api.github.com/gists/${data.id}`, {
                            method: 'DELETE',
                            headers: { 'Authorization': `token ${token}` }
                        });
                    } catch (delErr) {
                        console.warn('删除重复Gist失败:', delErr);
                    }
                    // 使用已有的Gist ID
                    chatroomGistId = conflictResult.existingGistId;
                    localStorage.setItem(`chatroom_gist_${roomId}`, chatroomGistId);
                    // 将数据PATCH到已有的Gist
                    const patchResp = await fetch(`https://api.github.com/gists/${chatroomGistId}`, {
                        method: 'PATCH',
                        headers: {
                            'Accept': 'application/vnd.github.v3+json',
                            'Content-Type': 'application/json',
                            'Authorization': `token ${token}`
                        },
                        body: JSON.stringify({
                            files: {
                                [filename]: {
                                    content: JSON.stringify(chatRoomData, null, 2)
                                }
                            }
                        })
                    });
                    return chatroomGistId;
                }
                
                // 检查索引更新是否失败
                if (conflictResult && conflictResult.error) {
                    console.warn(`⚠️ 索引更新失败: ${conflictResult.error}，但房间数据已保存`);
                    // 仍然返回成功，因为房间数据已保存，只是索引没更新
                    // 其他用户需要通过分享的房间ID来访问
                }
                
                return data.id;
            }
            
            throw new Error('保存失败');
        }

        function getRoomData() {
            if (!currentChatRoom) return null;
            if (!chatRoomData || !chatRoomData.rooms) return null;
            const room = chatRoomData.rooms[currentChatRoom];
            return room || null;
        }

        function ensureRoomData() {
            if (!currentChatRoom) return null;
            if (!chatRoomData) chatRoomData = { rooms: {} };
            if (!chatRoomData.rooms[currentChatRoom]) {
                chatRoomData.rooms[currentChatRoom] = { messages: [], auctions: [], buyRequests: [], nextAuctionId: 1 };
            }
            if (!chatRoomData.rooms[currentChatRoom].buyRequests) {
                chatRoomData.rooms[currentChatRoom].buyRequests = [];
            }
            return chatRoomData.rooms[currentChatRoom];
        }

        async function sendChatMessage() {
            const input = document.getElementById('chatMessageInput');
            const content = input.value.trim();
            if (!content || !currentChatRoom) return;

            try {
                await fetchChatRoomData();
                const room = ensureRoomData();
                room.messages.push({
                    id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                    author: currentChatNick,
                    content: content,
                    time: Date.now()
                });
                if (room.messages.length > 200) room.messages = room.messages.slice(-200);
                await saveChatRoomData();
                input.value = '';
                renderChatMessages();
            } catch (error) {
                alert('发送失败: ' + error.message);
            }
        }

        let messageManageMode = false; // 消息管理模式

        // 检查是否是管理员
        function checkIsAdmin() {
            const adminNicknames = ['gyq', 'GYQ', '龙行'];
            return adminNicknames.some(nick => currentChatNick.toLowerCase() === nick.toLowerCase());
        }

        // 检查是否是当前房间的房主
        async function checkIsRoomOwner() {
            try {
                const token = getGistToken();
                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                const response = await fetch(indexUrl, {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        ...(token && { 'Authorization': `token ${token}` })
                    }
                });
                
                if (!response.ok) return false;
                
                const data = await response.json();
                if (!data.files || !data.files['room_index.json'] || !data.files['room_index.json'].content) return false;
                
                const index = JSON.parse(data.files['room_index.json'].content);
                const allowedRooms = index.allowedRooms || [];
                
                const roomInfo = allowedRooms.find(r => {
                    const existingId = typeof r === 'string' ? r : r.id;
                    return existingId === currentChatRoom;
                });
                
                const owner = typeof roomInfo === 'object' ? (roomInfo.owner || '') : '';
                return owner && currentChatNick === owner;
            } catch (e) {
                return false;
            }
        }

        async function toggleMessageManageMode() {
            // 验证权限
            const isAdmin = checkIsAdmin();
            const isOwner = await checkIsRoomOwner();
            
            if (!isAdmin && !isOwner) {
                alert('❌ 权限不足\n\n只有管理员或房主才能管理消息');
                return;
            }
            
            messageManageMode = !messageManageMode;
            const btn = document.getElementById('msgManageBtn');
            if (btn) {
                btn.style.background = messageManageMode ? 'rgba(239,68,68,0.3)' : 'transparent';
                btn.textContent = messageManageMode ? '✓ 管理中' : '🛡️ 管理';
            }
            renderChatMessages();
        }

        function renderChatMessages() {
            const container = document.getElementById('chatMessagesContainer');
            const room = getRoomData();
            if (!room || !room.messages || room.messages.length === 0) {
                container.innerHTML = '<div style="color:rgba(255,255,255,0.3);text-align:center;padding:30px;">暂无消息</div>';
                return;
            }

            const now = Date.now();
            const RECALL_LIMIT = 2 * 60 * 1000; // 2分钟内可撤回

            container.innerHTML = room.messages.map(msg => {
                if (!msg.id) return '';
                const time = new Date(msg.time);
                const timeStr = String(time.getHours()).padStart(2, '0') + ':' + String(time.getMinutes()).padStart(2, '0');
                const isMe = msg.author === currentChatNick;
                const isSystem = msg.author === '系统';
                const isRecallable = isMe && !isSystem && (now - msg.time) < RECALL_LIMIT;
                const isDeletable = isMe && !isSystem;

                let actionBtn = '';
                if (messageManageMode && !isSystem) {
                    // 管理模式：所有消息都可以删除
                    actionBtn = `<span onclick="adminDeleteMessage('${msg.id}')" title="管理员删除" style="color:#ef4444;font-size:0.7rem;cursor:pointer;margin-left:6px;padding:2px 4px;border-radius:3px;background:rgba(239,68,68,0.25);">🗑️</span>`;
                } else if (isRecallable) {
                    actionBtn = `<span onclick="recallMessage('${msg.id}')" title="撤回" style="color:#fbbf24;font-size:0.7rem;cursor:pointer;margin-left:6px;padding:2px 4px;border-radius:3px;background:rgba(251,191,36,0.15);">撤回</span>`;
                } else if (isDeletable) {
                    actionBtn = `<span onclick="deleteChatMessage('${msg.id}')" title="删除" style="color:#ef4444;font-size:0.7rem;cursor:pointer;margin-left:6px;padding:2px 4px;border-radius:3px;background:rgba(239,68,68,0.15);">删除</span>`;
                }

                return `
                    <div style="margin-bottom:8px;${isMe ? 'text-align:right;' : ''}">
                        <span style="color:${isMe ? '#4ecdc4' : '#ffd700'};font-size:0.8rem;font-weight:500;">${msg.author}</span>
                        <span style="color:rgba(255,255,255,0.25);font-size:0.7rem;margin-left:5px;">${timeStr}</span>
                        ${actionBtn}
                        <div style="display:inline-block;background:${isMe ? 'rgba(78,205,196,0.15)' : 'rgba(255,255,255,0.08)'};padding:6px 12px;border-radius:10px;font-size:0.85rem;color:rgba(255,255,255,0.9);max-width:80%;word-break:break-all;margin-top:2px;">${escapeHtml(msg.content)}</div>
                    </div>
                `;
            }).join('');

            container.scrollTop = container.scrollHeight;
        }

        // 撤回消息（2分钟内）
        async function recallMessage(msgId) {
            if (!confirm('确定要撤回这条消息吗？')) return;
            
            try {
                const roomId = currentChatRoom || 'default';
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                await fetchChatRoomData();
                const room = getRoomData();
                if (!room || !room.messages) return;
                
                const msgIndex = room.messages.findIndex(m => m.id === msgId);
                if (msgIndex === -1) {
                    alert('消息不存在');
                    return;
                }
                
                const msg = room.messages[msgIndex];
                if (msg.author !== currentChatNick) {
                    alert('只能撤回自己的消息');
                    return;
                }
                
                const RECALL_LIMIT = 2 * 60 * 1000;
                if (Date.now() - msg.time > RECALL_LIMIT) {
                    alert('超过2分钟，无法撤回，请使用删除功能');
                    return;
                }
                
                // 撤回：替换为"已撤回"提示
                room.messages[msgIndex] = {
                    id: msg.id,
                    author: '系统',
                    content: `${currentChatNick} 撤回了一条消息`,
                    time: msg.time,
                    recalled: true
                };
                
                await saveChatRoomData();
                renderChatMessages();
                showBidToast('✅ 已撤回', true);
            } catch (e) {
                alert('撤回失败: ' + e.message);
            }
        }

        // 删除消息（自己）
        // 🔴 2026-09-12 改名 deleteMessage → deleteChatMessage：
        //    本项目顶层函数都是全局的，app-core.js 里另有同名 deleteMessage(index)（需求墙，按数组下标删），
        //    且 app-core 在 index.html 里**后加载**→ 全局 deleteMessage 最终是需求墙那版。
        //    结果：聊天室消息渲染出的 onclick="deleteMessage('<msgId>')" 实际调到需求墙版，
        //    wallMessages['<msgId>'] 取不到 → 静默 return → **点删除没任何反应**（真 bug）。
        //    改名后聊天室删除走自己的实现；需求墙那版名字不变、行为不变。
        async function deleteChatMessage(msgId) {
            if (!confirm('确定要删除这条消息吗？')) return;
            
            try {
                const roomId = currentChatRoom || 'default';
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                await fetchChatRoomData();
                const room = getRoomData();
                if (!room || !room.messages) return;
                
                const msgIndex = room.messages.findIndex(m => m.id === msgId);
                if (msgIndex === -1) {
                    alert('消息不存在');
                    return;
                }
                
                const msg = room.messages[msgIndex];
                if (msg.author !== currentChatNick) {
                    alert('只能删除自己的消息');
                    return;
                }
                
                room.messages.splice(msgIndex, 1);
                await saveChatRoomData();
                renderChatMessages();
                showBidToast('✅ 已删除', true);
            } catch (e) {
                alert('删除失败: ' + e.message);
            }
        }

        // 删除消息（管理员/房主）
        async function adminDeleteMessage(msgId) {
            // 验证权限
            const isAdmin = checkIsAdmin();
            const isOwner = await checkIsRoomOwner();
            
            if (!isAdmin && !isOwner) {
                alert('❌ 权限不足\n\n只有管理员或房主才能删除消息');
                return;
            }
            
            if (!confirm('确定要删除这条消息吗？')) return;
            
            try {
                const token = getGistToken();
                if (!token) throw new Error('未配置Token');
                
                // 从索引文件获取房间的 Gist ID
                const indexUrl = `https://api.github.com/gists/${GIST_ID}`;
                const indexResponse = await fetch(indexUrl, {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Authorization': `token ${token}`
                    }
                });
                
                if (!indexResponse.ok) throw new Error('获取索引文件失败');
                
                const indexData = await indexResponse.json();
                const indexContent = indexData.files['room_index.json']?.content;
                if (!indexContent) throw new Error('索引文件内容为空');
                
                const index = JSON.parse(indexContent);
                const roomGistId = index[currentChatRoom];
                if (!roomGistId) throw new Error('房间不存在');
                
                // 获取房间数据
                const roomResponse = await fetch(`https://api.github.com/gists/${roomGistId}`, {
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Authorization': `token ${token}`
                    }
                });
                
                if (!roomResponse.ok) throw new Error('获取房间数据失败');
                
                const roomData = await roomResponse.json();
                const filename = `chatrooms_${currentChatRoom}.json`;
                const content = roomData.files[filename]?.content;
                if (!content) throw new Error('房间数据为空');
                
                const allData = JSON.parse(content);
                let roomInfo = null;
                
                if (allData.rooms && allData.rooms[currentChatRoom]) {
                    roomInfo = allData.rooms[currentChatRoom];
                } else if (allData.messages) {
                    roomInfo = allData;
                }
                
                if (!roomInfo || !roomInfo.messages) throw new Error('房间数据格式错误');
                
                const msgIndex = roomInfo.messages.findIndex(m => m.id === msgId);
                if (msgIndex === -1) throw new Error('消息不存在');
                
                roomInfo.messages.splice(msgIndex, 1);
                
                // 保存
                const saveResponse = await fetch(`https://api.github.com/gists/${roomGistId}`, {
                    method: 'PATCH',
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'Authorization': `token ${token}`
                    },
                    body: JSON.stringify({
                        files: {
                            [filename]: {
                                content: JSON.stringify(allData, null, 2)
                            }
                        }
                    })
                });
                
                if (!saveResponse.ok) throw new Error('保存失败');
                
                alert('✅ 消息已删除');
                renderChatMessages();
                
            } catch (e) {
                alert('删除失败: ' + e.message);
            }
        }

        let auctionImageBase64 = '';

        function previewAuctionImage(input) {
            const preview = document.getElementById('auctionImagePreview');
            if (input.files && input.files[0]) {
                const file = input.files[0];
                if (file.size > 2 * 1024 * 1024) {
                    alert('图片不能超过2MB');
                    input.value = '';
                    return;
                }
                const reader = new FileReader();
                reader.onload = function(e) {
                    auctionImageBase64 = e.target.result;
                    preview.innerHTML = '<img src="' + e.target.result + '" style="width:100%;height:100%;object-fit:cover;border-radius:8px;">';
                };
                reader.readAsDataURL(file);
            }
        }

        function openAuctionPostModal() {
            if (!currentChatRoom) {
                alert('请先进入拍卖行房间！');
                return;
            }
            document.getElementById('auctionPostModal').style.display = 'flex';
            auctionImageBase64 = '';
            document.getElementById('auctionImageFile').value = '';
            document.getElementById('auctionImagePreview').innerHTML = '<span style="color:rgba(255,255,255,0.3);font-size:0.7rem;">点击上传</span>';
            document.getElementById('auctionQuality').value = '红色';
            document.getElementById('auctionProfession').value = '工程';
            document.getElementById('auctionBonusDmg').value = '';
            document.getElementById('auctionIgnoreIce').value = '';
            document.getElementById('auctionStartPrice').value = '';
            document.getElementById('auctionBidIncrement').value = '';
            document.getElementById('auctionDuration').value = '';
            document.getElementById('auctionIsExchange').checked = false;
            document.getElementById('exchangeModeHint').style.display = 'none';
            document.getElementById('exchangeWantInput').style.display = 'none';
            document.getElementById('auctionExchangeWant').value = '';
            document.getElementById('postAuctionBtn').textContent = '发布拍卖';
        }

        function toggleExchangeMode() {
            const isChecked = document.getElementById('auctionIsExchange').checked;
            if (isChecked) {
                document.getElementById('exchangeModeHint').style.display = 'block';
                document.getElementById('exchangeWantInput').style.display = 'block';
                document.getElementById('postAuctionBtn').textContent = '发布交换';
            } else {
                document.getElementById('exchangeModeHint').style.display = 'none';
                document.getElementById('exchangeWantInput').style.display = 'none';
                document.getElementById('postAuctionBtn').textContent = '发布拍卖';
            }
        }

        function closeAuctionPostModal() {
            document.getElementById('auctionPostModal').style.display = 'none';
            // 重置为拍卖模式
            switchPostMode('auction');
        }

        // 当前发布模式
        let currentPostMode = 'auction';

        // 切换发布模式（拍卖/求购）
        function switchPostMode(mode) {
            currentPostMode = mode;
            const auctionForm = document.getElementById('auctionModeForm');
            const buyRequestForm = document.getElementById('buyRequestModeForm');
            const auctionBtn = document.getElementById('modeAuctionBtn');
            const buyRequestBtn = document.getElementById('modeBuyRequestBtn');
            const postAuctionBtnEl = document.getElementById('postAuctionBtn');
            const postBuyRequestBtnEl = document.getElementById('postBuyRequestBtn');

            if (mode === 'buyRequest') {
                auctionForm.style.display = 'none';
                buyRequestForm.style.display = 'block';
                auctionBtn.style.background = 'rgba(255,255,255,0.05)';
                auctionBtn.style.color = 'rgba(255,255,255,0.6)';
                auctionBtn.style.borderColor = 'rgba(255,255,255,0.2)';
                buyRequestBtn.style.background = 'linear-gradient(135deg,#3b82f6,#1d4ed8)';
                buyRequestBtn.style.color = 'white';
                buyRequestBtn.style.borderColor = '#3b82f6';
                postAuctionBtnEl.style.display = 'none';
                postBuyRequestBtnEl.style.display = 'inline-block';
            } else {
                auctionForm.style.display = 'block';
                buyRequestForm.style.display = 'none';
                auctionBtn.style.background = 'linear-gradient(135deg,#ffd700,#ff6b6b)';
                auctionBtn.style.color = '#1a1a2e';
                auctionBtn.style.borderColor = '#ffd700';
                buyRequestBtn.style.background = 'rgba(255,255,255,0.05)';
                buyRequestBtn.style.color = 'rgba(255,255,255,0.6)';
                buyRequestBtn.style.borderColor = 'rgba(255,255,255,0.2)';
                postAuctionBtnEl.style.display = 'inline-block';
                postBuyRequestBtnEl.style.display = 'none';
            }
        }

        // 发布求购
        async function postBuyRequest() {
            if (!currentChatRoom) {
                alert('请先进入拍卖行房间！');
                return;
            }

            const btn = document.getElementById('postBuyRequestBtn');
            const originalText = btn.textContent;
            btn.disabled = true;
            btn.textContent = '⏳ 发布中...';

            try {
                // 获取多选品质
                const qualityCheckboxes = document.querySelectorAll('#buyRequestQualityGroup input[type="checkbox"]:checked');
                const quality = Array.from(qualityCheckboxes).map(cb => cb.value);
                // 获取多选职业
                const professionCheckboxes = document.querySelectorAll('#buyRequestProfessionGroup input[type="checkbox"]:checked');
                const profession = Array.from(professionCheckboxes).map(cb => cb.value);
                const minBonusDmg = parseFloat(document.getElementById('buyRequestMinBonusDmg').value) || 0;
                const minIgnoreIce = parseFloat(document.getElementById('buyRequestMinIgnoreIce').value) || 0;
                const budget = document.getElementById('buyRequestBudget').value.trim();
                const note = document.getElementById('buyRequestNote').value.trim();

                if (quality.length === 0 && profession.length === 0 && minBonusDmg === 0 && minIgnoreIce === 0 && !budget && !note) {
                    alert('请至少填写一项求购需求');
                    btn.disabled = false;
                    btn.textContent = originalText;
                    return;
                }

                const roomId = currentChatRoom || 'default';
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                await fetchChatRoomData();
                const room = ensureRoomData();

                // 确保 buyRequests 数组存在
                if (!room.buyRequests) room.buyRequests = [];

                const requestId = 'br_' + (Date.now() % 1000000).toString().padStart(6, '0') + '_' + Math.random().toString(36).substr(2, 3);

                const buyRequestData = {
                    id: requestId,
                    type: 'buyRequest',
                    creator: currentChatNick,
                    quality: quality,
                    profession: profession,
                    minBonusDmg: minBonusDmg,
                    minIgnoreIce: minIgnoreIce,
                    budget: budget,
                    note: note,
                    createTime: Date.now(),
                    expireTime: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7天过期
                    status: 'active'
                };

                room.buyRequests.push(buyRequestData);

                // 系统消息
                let desc = [];
                if (quality.length > 0) desc.push(quality.join('/'));
                if (profession.length > 0) desc.push(profession.join('/'));
                if (minBonusDmg > 0) desc.push('附加>=' + minBonusDmg);
                if (minIgnoreIce > 0) desc.push('无视>=' + minIgnoreIce);
                const descStr = desc.length > 0 ? desc.join('·') : '不限';
                room.messages.push({
                    id: 'msg_' + Date.now(),
                    author: '系统',
                    content: `🛒 ${currentChatNick} 发布了求购：${descStr}${budget ? ' 预算:' + budget : ''}${note ? ' 备注:' + note : ''}`,
                    time: Date.now()
                });

                await saveChatRoomData();
                closeAuctionPostModal();
                renderAuctionsList();
                renderChatMessages();

                // 公告播报求购信息
                addAuctionBroadcast(`【拍卖行◆${roomId}】${currentChatNick} 求购：${descStr}${budget ? ' 预算' + budget : ''}`, roomId);

                showAuctionToast('✅ 求购发布成功！', 'success');
            } catch (error) {
                console.error('求购发布失败:', error);
                alert('发布失败: ' + error.message);
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = originalText; }
            }
        }

        async function postAuction() {
            if (!currentChatRoom) {
                alert('请先进入拍卖行房间！');
                return;
            }
            
            // 显示加载状态
            const btn = document.getElementById('postAuctionBtn');
            const originalText = btn.textContent;
            btn.disabled = true;
            btn.textContent = '⏳ 发布中...';
            
            const quality = document.getElementById('auctionQuality').value;
            const profession = document.getElementById('auctionProfession').value;
            const bonusDmg = parseFloat(document.getElementById('auctionBonusDmg').value) || 0;
            const ignoreIce = parseFloat(document.getElementById('auctionIgnoreIce').value) || 0;
            const startPrice = parseFloat(document.getElementById('auctionStartPrice').value);
            const bidIncrement = parseFloat(document.getElementById('auctionBidIncrement').value) || 10;
            const durationMin = parseInt(document.getElementById('auctionDuration').value) || 60;
            const isExchange = document.getElementById('auctionIsExchange').checked;
            const exchangeWant = document.getElementById('auctionExchangeWant').value || '';

            if (isNaN(startPrice) || startPrice < 0) { 
                alert('请输入有效的起拍价');
                if (btn) { btn.disabled = false; btn.textContent = originalText; }
                return; 
            }

            // 使用短ID：时间戳后6位 + 随机3位字符，如 "123456_a1b"
            const shortTimestamp = (Date.now() % 1000000).toString().padStart(6, '0');
            const random = Math.random().toString(36).substr(2, 3);
            const auctionId = `${shortTimestamp}_${random}`;
            
            let imageGistId = null;

            try {
                // 先上传图片（如果有）
                if (auctionImageBase64) {
                    imageGistId = await saveImage(auctionId, auctionImageBase64);
                }
                
                // 获取最新数据
                const roomId = currentChatRoom || 'default';
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                await fetchChatRoomData();
                const room = ensureRoomData();
                
                // 检查ID是否已存在（极小概率，但以防万一）
                if (room.auctions.some(a => a.id === auctionId)) {
                    throw new Error('ID冲突，请重试');
                }

                const auctionData = {
                    id: auctionId,
                    creator: currentChatNick,
                    quality: quality,
                    profession: profession,
                    bonusDmg: bonusDmg,
                    ignoreIce: ignoreIce,
                    image: '',
                    imageGistId: imageGistId || '',
                    startPrice: startPrice,
                    bidIncrement: bidIncrement,
                    startTime: Date.now(),
                    endTime: Date.now() + durationMin * 60 * 1000,
                    bids: [],
                    status: 'active',
                    isExchange: isExchange,
                    exchangeWant: exchangeWant
                };

                room.auctions.push(auctionData);

                let msgContent = '';
                if (isExchange) {
                    msgContent = `🔄 ${currentChatNick} 发布了交换 #${auctionId}：${quality}·${profession}${bonusDmg > 0 ? ' 附加伤害+' + bonusDmg : ''}${ignoreIce > 0 ? ' 无视冰甲+' + ignoreIce : ''}${exchangeWant ? ' 想要：' + exchangeWant : ''}`;
                } else {
                    msgContent = `🔨 ${currentChatNick} 发布了拍卖 #${auctionId}：${quality}·${profession}${bonusDmg > 0 ? ' 附加伤害+' + bonusDmg : ''}${ignoreIce > 0 ? ' 无视冰甲+' + ignoreIce : ''}，起拍价 ${startPrice}`;
                }

                room.messages.push({
                    id: 'msg_' + Date.now(),
                    author: '系统',
                    content: msgContent,
                    time: Date.now()
                });

                const savedGistId = await saveChatRoomData();
                
                closeAuctionPostModal();
                renderAuctionsList();
                renderChatMessages();
                
                // 公告播报拍卖信息
                if (isExchange) {
                    addAuctionBroadcast(`【拍卖行◆${roomId}】${currentChatNick} 上架交换：${quality}·${profession}${bonusDmg > 0 ? ' 附加+' + bonusDmg : ''}${ignoreIce > 0 ? ' 无视+' + ignoreIce : ''}${exchangeWant ? ' 想要:' + exchangeWant : ''}`, roomId);
                } else {
                    addAuctionBroadcast(`【拍卖行◆${roomId}】${currentChatNick} 上架拍卖：${quality}·${profession}${bonusDmg > 0 ? ' 附加+' + bonusDmg : ''}${ignoreIce > 0 ? ' 无视+' + ignoreIce : ''} 起拍${startPrice}`, roomId);
                }
                
                // 显示成功提示
                showAuctionToast('✅ 发布成功！', 'success');
            } catch (error) {
                console.error('发布失败:', error);
                
                // 发布失败时删除已上传的图片
                if (imageGistId) {
                    try {
                        const token = getGistToken();
                        await fetch(`https://api.github.com/gists/${imageGistId}`, {
                            method: 'DELETE',
                            headers: {
                                'Authorization': `token ${token}`
                            }
                        });
                    } catch (e) {
                        console.warn('删除图片失败:', e);
                    }
                }
                
                alert('发布失败: ' + error.message);
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = originalText; }
            }
        }
        
        // 通用提示
        function showToast(message) {
            const toast = document.createElement('div');
            toast.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);padding:15px 30px;border-radius:10px;font-size:1rem;font-weight:500;z-index:99999;background:rgba(74,222,128,0.9);color:#1a1a2e;animation:fadeInOut 2s ease-in-out;';
            toast.textContent = message;
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 2000);
        }

        // ==================== 下载桌面版 & 版本检查 ====================
        // 注意：当前版本号不再硬编码（容易漏改导致反复弹更新），
        // 改为运行时从 Tauri 取真实版本（Cargo.toml/tauri.conf.json 每次打包都升，不会漏）。
        // 在线版（非 Tauri）没有本地版本，显示为「网页版」。
        let CURRENT_VERSION = '网页版';
        const GITHUB_RELEASES_PAGE = 'https://gyq-svip.github.io/tfjl-web/';
        const VERSION_JSON_URL = 'https://gyq-svip.github.io/tfjl-web/version.json';
        // 更新文件（含安装包下载地址，每次发布都会更新 → 下载地址动态解析，无需手工维护渠道）
        // 多源发现最新版本（按「Gitee 优先、GitHub 兜底」原则）：
        // 1) Gitee Open API：直接拉 latest release，最稳（不依赖分支/raw 路径，与 publish_update.ps1 上传同一处）
        // 2) GitHub Pages：updater.json 原生托管处（publish_update.ps1 的 git push origin 目标），WebView 拿不到时兜底
        // —— 注：项目实际没用 Gitee raw / Gitee Pages 托管 updater.json，那两条死链已移除
        const UPDATER_DISCOVERY_URLS = {
            giteeApi: 'https://gitee.com/api/v5/repos/dragon-soars-across-the-world_0/tfjl-web/releases/latest',
            github: 'https://gyq-svip.github.io/tfjl-web/updater.json'
        };
        // 兼容旧调用：保留单 URL 常量指向 GitHub Pages（不影响主流程）
        const UPDATER_JSON_URL = UPDATER_DISCOVERY_URLS.github;

        // ========== 更新预下载状态管理 ==========
        // 启动时后台自动下载新版本，用户点「检查更新」时秒装
        let _currentUpdate = null;      // Tauri Update 对象
        let _currentDownload = null;    // Promise（resolve = 下载完成，reject = 下载失败）
        let _downloadProgress = 0;      // 0-100
        let _downloadSucceeded = false; // 下载是否真的成功完成
        let _updateVersion = null;      // 检测到的新版本号
        const LAST_NOTIFIED_VERSION_KEY = 'tfjl_last_notified_version'; // 防止重复弹出同一版本通知
        const DOWNLOADED_VERSION_KEY = 'tfjl_downloaded_version'; // 已真正下载完成的版本（持久化，避免重复下载）

        function _resetUpdateState() {
            _currentUpdate = null;
            _currentDownload = null;
            _downloadProgress = 0;
            _downloadSucceeded = false;
        }

        function _markDownloadSuccess() {
            _currentDownload = null;
            _downloadSucceeded = true;
        }

        // 用系统默认浏览器打开 URL（APP 内 WebView 拦截 target=_blank）
        // 返回 true=已成功唤起系统浏览器，false=失败（调用方应兜底复制链接）
        async function openUrl(url) {
            if (!url) return false;
            const isTauri = !!(window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke);
            if (isTauri) {
                // Tauri 环境：只能走 Rust 的 open_url 命令（它调系统默认浏览器）。
                // 注意：绝不能回退 window.open —— Tauri 内 window.open 会开【应用内窗口】而非系统浏览器。
                try {
                    const invokeFn = window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke;
                    await invokeFn('open_url', { url: url });
                    return true;
                } catch (e) {
                    console.warn('[openUrl] open_url 命令失败（大概率未授权 allow-open-url），不回退 window.open:', e);
                    return false;
                }
            }
            // 纯网页版（非 Tauri）：直接用 window.open
            try {
                const w = window.open(url, '_blank');
                if (w === null) throw new Error('window.open 被拦截');
                return true;
            } catch (e) {
                console.warn('[openUrl] window.open 失败:', e);
                return false;
            }
        }

        // 运行时填充当前版本号（桌面版从 Tauri 取，在线版保持「网页版」）
        async function fillCurrentVersion() {
            let v = '';
            try {
                if (window.__TAURI__ && window.__TAURI__.app && window.__TAURI__.app.getVersion) {
                    v = await window.__TAURI__.app.getVersion();
                }
            } catch (e) {}
            // 🔴 2026-09-03 兼容老版本 Tauri：新 API 取不到时回退注入变量 / 旧命令
            if (!v) {
                try { if (typeof window.__APP_VERSION === 'string' && /^v?\d+\.\d+/.test(window.__APP_VERSION)) v = window.__APP_VERSION; } catch (e) {}
            }
            if (!v) {
                try { const gv = (typeof getAppVersion === 'function') ? await getAppVersion() : ''; if (gv && /^v?\d+\.\d+/.test(gv)) v = gv; } catch (e) {}
            }
            if (v) CURRENT_VERSION = v.replace(/^v/, '');
            const el = document.getElementById('currentVersionText');
            if (el) el.textContent = CURRENT_VERSION;
            const el2 = document.getElementById('dlCurrentVersion');
            if (el2) el2.textContent = CURRENT_VERSION;
            // 桌面版（Tauri）底部隐藏「下载桌面版」链接（更新统一走菜单），
            // 仅网页版在版本号旁保留该链接用于引导下载 APP
            const dl = document.getElementById('webDownloadLink');
            if (dl) dl.style.display = (window.__TAURI__ ? 'none' : 'inline-flex');
            // 桌面版（Tauri）菜单：隐藏「下载桌面版」、显示「检查更新」；网页版相反
            const dm = document.getElementById('menuDownloadDesktop');
            if (dm) dm.style.display = (window.__TAURI__ ? 'none' : 'flex');
            const cu = document.getElementById('menuCheckUpdateItem');
            if (cu) cu.style.display = (window.__TAURI__ ? 'flex' : 'none');
        }

        // ============ 强制升级门禁（低于 minVersion 必须升级） ============
        // 仅拦截桌面端（Tauri）；网页版跳过。断网 / manifest 缺字段 / 解析异常 → 放行（fail-open）。
        let _gateTimerStarted = false;
        async function checkVersionGate() {
            const isTauri = !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
            if (!isTauri) return false; // 网页版不拦截
            if (!_gateTimerStarted) {
                _gateTimerStarted = true;
                // 后台常开的旧版：每 5 分钟复查一次门禁，推送 manifest 后即被拦（仅启动门禁拦不到）
                setInterval(() => { checkVersionGate().catch(() => {}); }, 5 * 60 * 1000);
            }

            // 取真实安装版本（网页版 CURRENT_VERSION 为「网页版」，直接放行）
            await fillCurrentVersion();
            const cur = (typeof CURRENT_VERSION !== 'undefined' && CURRENT_VERSION && CURRENT_VERSION !== '网页版') ? CURRENT_VERSION : '';
            if (!cur) return false;

            // 读取门禁配置（复用 GitHub Pages 上的 version.json，与自动更新同源）
            let data = null;
            try {
                const ctrl = new AbortController();
                const tid = setTimeout(() => ctrl.abort(), 8000);
                try {
                    const resp = await fetch(VERSION_JSON_URL, { cache: 'no-cache', signal: ctrl.signal });
                    if (resp.ok) data = await resp.json();
                } finally { clearTimeout(tid); }
            } catch (e) {
                console.warn('[gate] 门禁配置拉取失败，放行:', e && e.message);
                return false;
            }
            if (!data || !data.minVersion || !data.forceUpdate) return false; // 无门禁配置 → 不拦

            // 当前版本 < minVersion → 命中，必须升级
            if (!isNewerVersion(data.minVersion, cur)) return false;

            showForceUpdateOverlay(data, cur);
            return true;
        }

        // 全屏不可关闭拦截页 + 下载按钮（复用安装包保存逻辑）
        function showForceUpdateOverlay(data, cur) {
            if (document.getElementById('forceUpdateOverlay')) return; // 已有拦截页，避免重复叠加
            // 先藏掉启动加载层，避免挡在拦截页前面
            try { if (window._hideLoadingScreen) window._hideLoadingScreen('版本门禁'); } catch (e) {}
            const ls = document.getElementById('appLoadingScreen');
            if (ls) ls.style.display = 'none';

            const overlay = document.createElement('div');
            overlay.id = 'forceUpdateOverlay';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:linear-gradient(135deg,#1a1a2e,#16213e);display:flex;align-items:center;justify-content:center;padding:20px;font-family:system-ui,-apple-system,"Microsoft YaHei",sans-serif;';
            const reason = (data.deprecatedMessage || '当前版本已无法继续使用，请更新到最新版。');
            overlay.innerHTML = `
                <div style="max-width:460px;width:100%;background:rgba(255,255,255,0.04);border:1px solid rgba(255,152,0,0.5);border-radius:16px;padding:28px 24px;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,0.5);">
                    <div style="font-size:2.2rem;margin-bottom:6px;">🔄</div>
                    <div style="color:#ff9800;font-size:1.15rem;font-weight:bold;margin-bottom:14px;">请更新到最新版</div>
                    <div style="color:rgba(255,255,255,0.80);font-size:0.9rem;line-height:1.7;margin-bottom:16px;">${reason}</div>
                    <div style="background:rgba(129,199,132,0.10);border:1px solid rgba(129,199,132,0.35);border-radius:10px;padding:12px 14px;text-align:left;margin-bottom:8px;">
                        <div style="color:rgba(255,255,255,0.78);font-size:0.82rem;line-height:1.7;">✅ <b style="color:#81c784;">直接覆盖安装，本地数据不会丢失</b>。</div>
                        <div style="color:rgba(255,255,255,0.78);font-size:0.82rem;line-height:1.7;">⚠️ 安装时会先弹出「卸载旧版」提示，<b style="color:#81c784;">只要不勾选「删除用户数据」</b>即可无缝升级。</div>
                    </div>
                    <div style="color:rgba(255,255,255,0.40);font-size:0.72rem;margin:14px 0 16px;">当前版本：v${cur} ｜ 最低要求：v${data.minVersion}</div>
                    <button id="_forceUpdBtn" style="width:100%;background:linear-gradient(135deg,#ff9800,#f57c00);color:#fff;border:none;padding:13px;border-radius:10px;cursor:pointer;font-size:0.98rem;font-weight:bold;">🚀 立即更新</button>
                    <div id="_forceUpdTip" style="color:rgba(255,255,255,0.55);font-size:0.72rem;text-align:center;margin-top:10px;min-height:1.1em;line-height:1.5;"></div>
                    <div id="_forceLinks" style="margin-top:14px;border-top:1px solid rgba(255,255,255,0.10);padding-top:12px;text-align:left;">
                        <div style="color:rgba(255,255,255,0.5);font-size:0.72rem;">⏳ 正在获取下载链接…</div>
                    </div>
                </div>`;
            document.body.appendChild(overlay);

            const GITEE_RELEASES_PAGE = 'https://gitee.com/dragon-soars-across-the-world_0/tfjl-web/releases';
            const tipEl = document.getElementById('_forceUpdTip');
            const linksBox = document.getElementById('_forceLinks');
            const setTip = (s, c) => { if (tipEl) { tipEl.textContent = s || ''; tipEl.style.color = c || 'rgba(255,255,255,0.55)'; } };
            const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
            let _forceUrlList = [];

            // 渲染「下载1 / 下载2」：每行 = 可复制的链接框 + 复制按钮 + 浏览器打开按钮。
            // 链接直接可见（不是纯按钮），确保任何情况下用户都能手动选中复制。
            const renderLinks = (list) => {
                _forceUrlList = (list || []).filter(x => x && x.url);
                if (!linksBox) return;
                if (!_forceUrlList.length) {
                    linksBox.innerHTML = '<div style="color:#ff9800;font-size:0.72rem;line-height:1.6;">⚠️ 未能自动获取下载链接，请手动访问 Gitee 发布页：<br><span style="color:#9fb3ff;font-family:Consolas,monospace;font-size:0.68rem;word-break:break-all;">' + esc(GITEE_RELEASES_PAGE) + '</span></div>';
                    return;
                }
                linksBox.innerHTML =
                    '<div style="color:rgba(255,255,255,0.5);font-size:0.7rem;margin-bottom:9px;line-height:1.6;">自动更新慢或没反应？直接用下面的链接（可复制粘贴到浏览器下载，也可点 🌐 自动打开）</div>' +
                    _forceUrlList.map((it, i) => (
                        '<div style="margin-bottom:10px;">' +
                            '<div style="color:rgba(255,255,255,0.62);font-size:0.74rem;margin-bottom:5px;">' + it.label + '</div>' +
                            '<div style="display:flex;gap:6px;align-items:stretch;">' +
                                '<input id="_forceLinkIn' + i + '" readonly value="' + esc(it.url) + '" onclick="this.select();" style="flex:1;min-width:0;background:rgba(0,0,0,0.35);color:#9fb3ff;border:1px solid rgba(255,255,255,0.15);border-radius:7px;padding:8px 9px;font-size:0.66rem;font-family:Consolas,monospace;">' +
                                '<button class="_forceCopyBtn" data-idx="' + i + '" title="复制链接" style="background:rgba(79,195,247,0.15);color:#4fc3f7;border:1px solid rgba(79,195,247,0.35);border-radius:7px;padding:0 10px;cursor:pointer;font-size:0.72rem;white-space:nowrap;">📋 复制</button>' +
                                '<button class="_forceOpenBtn" data-idx="' + i + '" title="用系统浏览器打开" style="background:rgba(76,175,80,0.15);color:#81c784;border:1px solid rgba(76,175,80,0.35);border-radius:7px;padding:0 10px;cursor:pointer;font-size:0.72rem;white-space:nowrap;">🌐 打开</button>' +
                            '</div>' +
                        '</div>'
                    )).join('');

                Array.prototype.forEach.call(linksBox.querySelectorAll('._forceCopyBtn'), (b) => {
                    b.onclick = () => {
                        const i = parseInt(b.getAttribute('data-idx'), 10);
                        const inp = document.getElementById('_forceLinkIn' + i);
                        const u = (_forceUrlList[i] && _forceUrlList[i].url) || '';
                        if (!u) return;
                        const done = () => setTip('📋 已复制下载链接，粘贴到浏览器地址栏回车即可下载', '#81c784');
                        try {
                            if (navigator.clipboard && navigator.clipboard.writeText) {
                                navigator.clipboard.writeText(u).then(done, () => { if (inp) { inp.select(); document.execCommand('copy'); } done(); });
                            } else { if (inp) { inp.select(); document.execCommand('copy'); } done(); }
                        } catch (e) { if (inp) inp.select(); done(); }
                    };
                });
                Array.prototype.forEach.call(linksBox.querySelectorAll('._forceOpenBtn'), (b) => {
                    b.onclick = async () => {
                        const i = parseInt(b.getAttribute('data-idx'), 10);
                        const u = (_forceUrlList[i] && _forceUrlList[i].url) || '';
                        if (!u) return;
                        setTip('⏳ 正在用系统浏览器打开…');
                        // APP 内 window.open 会被 WebView 吞掉，必须走 open_url（系统浏览器）
                        const ok = await openUrl(u);
                        setTip(ok ? '✅ 已在浏览器打开，下载后覆盖安装即可（数据不会丢失）' : '⚠️ 自动打开失败，请点「📋 复制」手动粘贴下载', ok ? '#81c784' : '#ff9800');
                    };
                });
            };

            // 解析下载链接（Gitee 优先）：Gitee 直连 → GitHub 直连 → Gitee 发布页
            (async () => {
                let info = null;
                try { info = await fetchInstallerInfo(); } catch (e) { console.warn('[gate] 解析安装包地址失败:', e && (e.message || e)); }
                const giteeUrl = (info && info.url) || data.downloadUrl || '';
                const list = [];
                // 🔴 只给「一个」APP 安装包下载地址（可复制 / 可浏览器打开），绝不给主站·网页版入口：
                //    被门禁拦的用户一旦看到网页版链接就会直接用 web 版，不再装 APP（桌面端用户流失）。
                //    仅当自动解析下载地址失败时，才由 renderLinks 兜底显示 Gitee 发布页（同样是下载页）。
                if (giteeUrl) list.push({ label: 'Gitee 安装包直连（可 📋 复制链接，或点 🌐 用浏览器打开）', url: giteeUrl });
                renderLinks(list.slice(0, 3));
            })();

            // 给耗时操作加外部超时上限，避免「一直后台下载、永远卡住」
            const withTimeout = (p, ms, tag) => Promise.race([
                Promise.resolve(p),
                new Promise((_, rej) => setTimeout(() => rej(new Error(tag || 'timeout')), ms))
            ]);

            const btn = document.getElementById('_forceUpdBtn');

            // 🔴 2026-09-10：低版本门禁「自动弹出 + 倒计时自动下载安装」
            //   默认 15 秒倒计时，到点自动触发「立即更新」（原生升级 → 免选目录自动下载安装）；
            //   用户可点「稍后提醒」取消自动更新（门禁页保留，仍可手动点按钮/复制链接）。
            (function () {
                if (!btn) return;
                let left = 15, timer = null, cancelled = false;
                const later = document.createElement('button');
                later.id = '_forceUpdLaterBtn';
                later.textContent = '⏸ 稍后提醒（' + left + 's）';
                later.style.cssText = 'width:100%;margin-top:8px;background:rgba(255,255,255,0.08);color:#fff;border:1px solid rgba(255,255,255,0.2);padding:10px;border-radius:10px;cursor:pointer;font-size:0.85rem;';
                btn.insertAdjacentElement('afterend', later);
                const tick = function () {
                    if (cancelled) return;
                    if (left <= 0) {
                        later.textContent = '⏳ 正在自动更新…';
                        later.disabled = true;
                        later.style.opacity = '0.7';
                        try { btn.click(); } catch (e) { console.warn('[gate] 自动更新触发失败', e); }
                        return;
                    }
                    later.textContent = '⏸ 稍后提醒（' + left + 's）';
                    if (tipEl) tipEl.textContent = '⏳ ' + left + ' 秒后自动开始下载安装更新包（无需操作）…';
                    left--;
                    timer = setTimeout(tick, 1000);
                };
                later.onclick = function () {
                    cancelled = true;
                    if (timer) clearTimeout(timer);
                    later.textContent = '✅ 已暂停自动更新（可点上方按钮或下方链接手动更新）';
                    later.disabled = true;
                    later.style.opacity = '0.7';
                    if (tipEl) tipEl.textContent = '';
                };
                timer = setTimeout(tick, 1000);
            })();

            if (btn) btn.onclick = async () => {
                const isTauri = !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
                btn.disabled = true; btn.style.opacity = '0.65'; btn.style.pointerEvents = 'none';
                const reset = (txt) => { btn.innerHTML = txt; btn.disabled = false; btn.style.opacity = ''; btn.style.pointerEvents = ''; };
                setTip('');
                if (!isTauri) {
                    const u = (_forceUrlList[0] && _forceUrlList[0].url) || GITEE_RELEASES_PAGE;
                    setTip('⏳ 正在用系统浏览器打开…');
                    const ok = await openUrl(u);
                    setTip(ok ? '✅ 已在浏览器打开，下载后覆盖安装即可' : '⚠️ 打开失败，请用下方「📋 复制」手动下载', ok ? '#81c784' : '#ff9800');
                    reset('🚀 立即更新');
                    return;
                }
                // ① 原生静默升级（最多等 30 秒，超时立刻把控制权交还给用户）
                try {
                    btn.innerHTML = '⏳ 正在尝试自动更新…（最多 30 秒）';
                    setTip('没动静就别等，直接用下方「📋 复制」在浏览器下载，更快', 'rgba(255,255,255,0.5)');
                    const natOk = await withTimeout(_tfjlTryNativeUpgrade(), 30000, 'native-timeout');
                    if (natOk) {
                        btn.innerHTML = '✅ 更新已启动，完成后自动重启';
                        setTip('安装器在后台运行，装完会自动重启本软件', '#81c784');
                        return;
                    }
                } catch (e) { console.warn('[gate] 原生更新超时/失败:', e && (e.message || e)); }

                // ② 免选目录自动升级（最多等 90 秒）
                try {
                    const info = await fetchInstallerInfo();
                    const url = (info && info.url) ? info.url : (data.downloadUrl || '');
                    if (url) {
                        btn.innerHTML = '⏳ 正在下载安装包…（最多 90 秒）';
                        setTip('Gitee 下载慢的话，直接用下方链接更快', 'rgba(255,255,255,0.5)');
                        const autoOk = await withTimeout(_tfjlAutoDownloadAndInstall({
                            url: url,
                            version: (info && info.version) ? info.version : '',
                            fileName: (info && info.fileName) ? info.fileName : 'tfjl-assistant-setup.exe'
                        }), 90000, 'auto-timeout');
                        if (autoOk) {
                            btn.innerHTML = '✅ 正在安装，完成后自动重启';
                            setTip('安装器在后台运行，装完会自动重启本软件', '#81c784');
                            return;
                        }
                    }
                } catch (e) { console.warn('[gate] 自动下载安装超时/失败:', e && (e.message || e)); }

                setTip('⚠️ 自动更新没成功，请用下方「📋 复制」把链接粘到浏览器下载安装', '#ff9800');
                reset('🚀 立即更新');
            };
        }

        // 初始化版本号显示（异步填充，不阻塞）
        function initVersionDisplay() {
            fillCurrentVersion();
        }

        // 打开下载弹窗（网页版用）；桌面版已在 APP 内，直接走 Tauri 自动更新器
        function openDownloadModal() {
            const isTauri = !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
            if (isTauri) {
                // 桌面版不需要「下载桌面版」弹窗，统一走自动更新
                menuCheckUpdate();
                return;
            }
            const modal = document.getElementById('downloadModal');
            if (modal) {
                modal.style.display = 'flex';
                // 自动检查最新版本
                checkLatestReleaseInfo();
            }
        }

        // 关闭下载弹窗
        function closeDownloadModal() {
            const modal = document.getElementById('downloadModal');
            if (modal) modal.style.display = 'none';
            const pop = document.getElementById('dlGroupQrPop');
            if (pop) pop.style.display = 'none';
        }

        // 🔴 下载弹窗：群二维码鼠标悬停显示（复用管理员设置的群二维码，全网同一张）
        (function setupDownloadGroupQr() {
            let loaded = false;
            const wrap = document.getElementById('dlGroupQrWrap');
            const btn = document.getElementById('dlGroupQrBtn');
            const pop = document.getElementById('dlGroupQrPop');
            const box = document.getElementById('dlGroupQrImg');
            if (!wrap || !btn || !pop || !box) return;
            async function load() {
                if (loaded) return;
                loaded = true;
                try {
                    const cfg = (typeof window.getFabQrConfig === 'function') ? await window.getFabQrConfig() : null;
                    const src = cfg && cfg.fabQrcode;
                    if (!src) { box.innerHTML = '<span style="color:#c33;font-size:.72rem;">群二维码暂未配置<br>可加微信 gyqsvip 进群</span>'; return; }
                    box.innerHTML = '<img src="' + String(src).replace(/"/g, '&quot;') + '" style="width:160px;height:160px;object-fit:contain;background:#fff;border-radius:6px;display:block;">'
                        + '<span style="display:block;color:#4fc3f7;font-size:.72rem;margin-top:6px;">' + String((cfg && cfg.fabQrcodeTip) || '扫码进群').replace(/</g, '&lt;') + '</span>'
                        + '<span style="display:block;color:#999;font-size:.66rem;margin-top:4px;">扫码无效？加微信 gyqsvip</span>';
                } catch (e) {
                    box.innerHTML = '<span style="color:#c33;font-size:.72rem;">加载失败<br>可加微信 gyqsvip 进群</span>';
                }
            }
            wrap.addEventListener('mouseenter', function () { pop.style.display = 'block'; load(); });
            wrap.addEventListener('mouseleave', function () { pop.style.display = 'none'; });
        })();

        // 获取最新版本信息（从 GitHub Pages 读取，国内可访问）
        async function fetchLatestRelease() {
            try {
                const resp = await fetch(VERSION_JSON_URL, { cache: 'no-cache' });
                if (resp.ok) {
                    const data = await resp.json();
                    if (data.version) {
                        return {
                            tag: 'v' + data.version,
                            version: data.version,
                            name: 'v' + data.version,
                            body: '',
                            htmlUrl: data.page || GITHUB_RELEASES_PAGE,
                            downloadUrl: data.downloadUrl || '',
                            size: typeof data.size === 'number' ? data.size : 0,
                            assets: []
                        };
                    }
                }
            } catch (e) {
                console.warn('获取版本信息失败:', e.message);
            }
            return null;
        }

        // 比较版本号（简单语义化比较）
        function isNewerVersion(latest, current) {
            const v1 = latest.split('.').map(Number);
            const v2 = current.split('.').map(Number);
            for (let i = 0; i < Math.max(v1.length, v2.length); i++) {
                const a = v1[i] || 0;
                const b = v2[i] || 0;
                if (a > b) return true;
                if (a < b) return false;
            }
            return false;
        }

        // 检查最新 Release 并在弹窗中显示
        async function checkLatestReleaseInfo() {
            await fillCurrentVersion();
            const statusEl = document.getElementById('dlUpdateStatus');
            const latestInfo = document.getElementById('dlLatestInfo');
            const githubLink = document.getElementById('dlGithubLink');
            if (statusEl) statusEl.textContent = '正在检查...';
            if (latestInfo) latestInfo.textContent = '';

            const release = await fetchLatestRelease();
            if (!release) {
                if (statusEl) statusEl.textContent = '⚠️ 无法获取最新版本信息，请访问 GitHub 页面下载';
                if (githubLink) githubLink.textContent = '前往 GitHub Releases';
                return;
            }

            if (githubLink) {
                // 优先使用直连下载地址（GitHub Pages 国内更快）
                githubLink.href = release.downloadUrl || release.htmlUrl;
                githubLink.textContent = release.downloadUrl ? '📥 直接下载' : 'GitHub Releases 下载';
            }
            if (latestInfo) {
                // 🔴 2026-08-30 用户要求：显示真实版本号（原先是「有新版本可更新」文案，不知道具体是哪个版本）
                latestInfo.innerHTML = '<span style="color:#888;">最新版本: </span><span style="color:#4fc3f7;font-weight:bold;">v' + release.version + '</span>';
            }

            // 动态填充软件大小（来自 version.json 的 size 字段，无则回退静态文案）
            const sizeEl = document.getElementById('dlSizeInfo');
            if (sizeEl) {
                if (release.size && release.size > 0) {
                    const mb = (release.size / (1024 * 1024));
                    const sizeTxt = mb >= 1 ? mb.toFixed(1) + ' MB' : Math.round(release.size / 1024) + ' KB';
                    sizeEl.innerHTML = '💾 软件大小：约 <b>' + sizeTxt + '</b>（轻量安装包，下载秒完成）';
                }
                // 无 size 字段时保持 HTML 默认静态文案（约 4.5 MB）
            }

            if (isNewerVersion(release.version, CURRENT_VERSION)) {
                if (statusEl) statusEl.innerHTML = '<span style="color:#81c784;">🔄 发现新版本！点击下方按钮直接下载</span>';
                // 在下载弹窗中高亮
                const versionBox = document.getElementById('downloadVersionInfo');
                if (versionBox) versionBox.style.borderColor = 'rgba(76,175,80,0.6)';
                // 显示页脚更新提示
                const badge = document.getElementById('updateBadgeFooter');
                if (badge) badge.style.display = 'inline-block';
            } else if (release.version === CURRENT_VERSION) {
                if (statusEl) statusEl.innerHTML = '<span style="color:#888;">✅ 已是最新版本</span>';
            } else {
                if (statusEl) statusEl.innerHTML = '<span style="color:#ffc107;">ℹ️ 当前版本比 Release 更新（开发版）</span>';
            }
        }

        // 手动检查更新（按钮点击，带加载反馈）
        async function manualCheckUpdate() {
            const btn = document.getElementById('dlCheckUpdateBtn');
            if (!btn) return;
            const originalHTML = btn.innerHTML;
            btn.innerHTML = '⏳ 检查中...';
            btn.style.pointerEvents = 'none';
            btn.style.opacity = '0.7';

            try {
                await checkLatestReleaseInfo();
            } catch (e) {
                const statusEl = document.getElementById('dlUpdateStatus');
                if (statusEl) statusEl.textContent = '⚠️ 检查失败，请稍后重试';
            } finally {
                btn.innerHTML = originalHTML || '🔄 检查更新';
                btn.style.pointerEvents = 'auto';
                btn.style.opacity = '1';
            }
        }

        // 可持续显示的加载提示（带旋转动画，返回控制对象）
        function showLoadingToast(message) {
            if (!document.getElementById('tfjlSpinStyle')) {
                const s = document.createElement('style');
                s.id = 'tfjlSpinStyle';
                s.textContent = '@keyframes tfjlSpin{to{transform:rotate(360deg)}}';
                document.head.appendChild(s);
            }
            const toast = document.createElement('div');
            toast.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);padding:16px 28px;border-radius:12px;font-size:1rem;font-weight:500;z-index:100000;background:rgba(42,42,74,0.96);color:#fff;box-shadow:0 8px 30px rgba(0,0,0,0.45);display:flex;align-items:center;gap:12px;border:1px solid rgba(255,215,0,0.3);';
            const spinner = document.createElement('div');
            spinner.style.cssText = 'width:18px;height:18px;border:3px solid rgba(255,255,255,0.25);border-top-color:#ffd54f;border-radius:50%;animation:tfjlSpin 0.7s linear infinite;flex-shrink:0;';
            const text = document.createElement('span');
            text.textContent = message;
            toast.appendChild(spinner);
            toast.appendChild(text);
            toast.style.cursor = 'pointer';
            toast.title = '点击可关闭';
            toast.onclick = () => { if (toast.parentNode) toast.remove(); };
            document.body.appendChild(toast);
            return {
                update(msg) { text.textContent = msg; },
                success(msg) { spinner.style.display = 'none'; text.textContent = msg; toast.style.borderColor = 'rgba(76,175,80,0.6)'; },
                error(msg) { spinner.style.display = 'none'; text.textContent = msg; toast.style.borderColor = 'rgba(244,67,54,0.6)'; },
                remove(delay) { setTimeout(() => { if (toast.parentNode) toast.remove(); }, delay || 0); }
            };
        }

        // 🔴 2026-08-29 新增：调 Rust 原生升级命令 install_app_update（updater 插件 download_and_install + restart）。
        //   成功 → 后台静默装完自动重启（返回 true）；不可用/失败 → 返回 false 让调用方回退老流程。
        //   注意：Rust 侧对网络失败是"返回 Err 而非弹原生窗"，所以这里不会弹出用户反感的原生更新窗。
        async function _tfjlTryNativeUpgrade() {
            try {
                const inv = (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke)
                    || (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke)
                    || (window.__TAURI__ && window.__TAURI__.invoke);
                if (!inv) return false;
                // 🔴 第一步：先 check。老包（2.0.16/2.0.17）的 check_app_update 在
                //   网络失败/Gitee 403 时返回 false（不抛错），据此即可判定原生通道不可用 → 回退。
                let hasUpdate = false;
                try { hasUpdate = await inv('check_app_update'); } catch (e) { hasUpdate = false; }
                if (!hasUpdate) {
                    console.warn('[updater] 原生通道 check 无更新或不可用，回退手动下载');
                    return false;
                }
                // 🔴 第二步：真的有更新才 install，并加超时兜底——
                //   老包的 install_app_update 失败是「静默 Ok」，页面不会重启，
                //   若时限内进程没重启（本页还活着），判定失败并回退，避免"点了没反应"卡死。
                //   🔴 2026-08-31 25s→150s：原生链是 check→下载 4.8MB→静默安装→重启，
                //   网络稍慢就超 25s，会误判失败触发回退双下载（甚至弹安装向导）。150s 覆盖慢网络。
                const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('no-restart-timeout')), 150000));
                await Promise.race([inv('install_app_update'), timeout]);
                return true;
            } catch (e) {
                console.warn('[updater] 原生静默升级失败，回退手动下载:', e && (e.message || e));
                return false;
            }
        }

        // 🔴 2026-08-29 新增：免选目录的自动升级（不依赖 tauri.conf.json 的 updater 配置，老包也能用）。
        //   这就是 updater.json 的标准用法：索引地址固定不变、内容始终是最新版，
        //   客户端拉到后比对版本（调用方已比对），再用索引里的下载链接取安装包。
        //   流程：下载 exe 到固定目录 → 用已有命令 start_umi_ocr 启动安装程序 →
        //   安装程序接管（关闭本程序 → 安装 → 自动重启），全程不用用户找文件。
        async function _tfjlAutoDownloadAndInstall(info) {
            try {
                const inv = (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke)
                    || (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke)
                    || (window.__TAURI__ && window.__TAURI__.invoke);
                if (!inv || !info || !info.url) return false;

                const safeName = info.fileName || 'tfjl-assistant-setup.exe';
                // 🔴 2026-08-31 目录收编：更新包目录从独立的「塔防精灵助手更新」移到软件数据目录下（update 子目录）。
                //    这里只负责预建目录；实际保存路径以 Rust download_installer 的返回值为准（老包 Rust
                //    仍写旧目录，返回的旧路径照样能启动安装，互不影响；新包写入新目录）。
                const dir = 'D:\\withfriends\\塔防精灵助手数据\\update';
                try { await inv('create_dir', { dirPath: dir }); } catch (e) { /* 目录可能已存在 */ }
                const savePath = dir + '\\' + safeName;

                const t = showLoadingToast('⏳ 正在下载更新包…');
                let finalPath = savePath;
                // 🔴 下载必须由 Rust 侧完成：网页里 fetch Gitee 发行版直链会被 CORS/重定向拦掉
                //    （实测报 "Failed to fetch"），Rust 用 reqwest 无此限制。
                try {
                    finalPath = await inv('download_installer', { url: info.url, fileName: safeName });
                } catch (e) {
                    if (t && t.error) { t.error('⚠️ 更新包下载失败'); t.remove(2600); }
                    throw e;
                }
                if (t && t.update) t.update('💾 正在保存数据…');
                // 安装器启动后 NSIS 会强杀本进程，先把编辑中的项目落盘（用户要求：自动升级绝不丢数据）
                try {
                    if (typeof window.__tfjlSaveAllProjects === 'function') {
                        const list = (typeof window.__tfjlLoadProjectList === 'function')
                            ? await window.__tfjlLoadProjectList() : null;
                        if (list) await window.__tfjlSaveAllProjects(list);
                    }
                } catch (e) { console.warn('[升级前落盘] 失败（不阻塞升级）:', e); }
                if (t && t.update) t.update('🚀 正在后台静默安装…');
                // 🔴 2026-08-31 修复弹安装向导：改用专用静默命令（NSIS /S /R：无窗安装+装完自动重启）。
                //   之前借用 start_umi_ocr 启动不带 /S，NSIS 直接弹安装向导界面。
                //   老包（Rust 无此命令）兼容回退链：先写 .bat 带 /S /R → open_url 执行（ShellExecute 级，
                //   能正确跑 .bat），再降级 start_umi_ocr（老包最终兜底，会弹窗但至少能装）。
                try {
                    await inv('start_installer_silent', { exePath: finalPath });
                } catch (e) {
                    console.warn('[updater] start_installer_silent 不可用（老包），尝试 .bat + open_url 静默安装:', e && (e.message || e));
                    try {
                        const batPath = finalPath.replace(/\.exe$/i, '_silent.bat');
                        await inv('write_text_file', { filePath: batPath, content: '@echo off\r\n"' + finalPath + '" /S /R\r\ndel "%~f0"\r\n' });
                        await inv('open_url', { url: batPath });
                    } catch (e2) {
                        console.warn('[updater] .bat 静默安装失败，最终回退 start_umi_ocr:', e2 && (e2.message || e2));
                        await inv('start_umi_ocr', { exePath: finalPath });
                    }
                }
                if (t && t.success) { t.success('✅ 正在静默安装，完成后自动重启'); t.remove(2000); }
                return true;
            } catch (e) {
                console.warn('[updater] 自动下载并安装失败:', e && (e.message || e));
                return false;
            }
        }

        // 点击「新版本」提示（版本号文字 / 新版本 badge）→ 优先原生静默升级，失败才走老的下载到本地。
        function _tfjlUpdateHintClick() {
            _tfjlTryNativeUpgrade().then(function (ok) {
                if (!ok && typeof menuCheckUpdate === 'function') menuCheckUpdate();
            });
        }

        // 菜单「检查更新」：走 Gitee 整包更新通道（快），GitHub 仅兜底索引。
        // 🔴 2026-08-27 整改：彻底弃用 Tauri 原生 updater（window.__TAURI__.updater 连 GitHub，
        //   网络不稳时弹原生「自动更新失败」窗，用户反感）。改为读 updater.json（GitHub Pages 小索引）
        //   → 拿 Gitee 安装包地址 + 版本号，比对本机版本；有新版则走 showInstallerSaveDialog
        //   把 Gitee 整包下载到本地并安装（覆盖升级、数据不丢）。
        // 🔴 2026-08-29：发现新版后先尝试 _tfjlTryNativeUpgrade()，不行才回退 showInstallerSaveDialog。
        async function menuCheckUpdate() {
            await fillCurrentVersion();
            const t = showLoadingToast('🔍 正在检查更新...');
            try {
                const info = await fetchInstallerInfo(); // {url(Gitee), version, fileName, fallbackUrl}
                if (!info || !info.version) {
                    t.error('⚠️ 无法获取版本信息，请检查网络后重试');
                    t.remove(2800);
                    return;
                }
                const newVer = info.version;
                if (!isNewerVersion(newVer, CURRENT_VERSION)) {
                    t.success('✅ 当前已是最新版本 v' + CURRENT_VERSION);
                    t.remove(2500);
                    return;
                }
                // 有新版 → 记录 + 页脚 badge 常驻 + 闪动提示
                _updateVersion = newVer;
                try { window.__tfjlTargetVer = newVer; } catch(e) {} // 供右下角 tooltip 显示「可升目标版本」
                _markVersionNew(newVer);
                try { localStorage.setItem(LAST_NOTIFIED_VERSION_KEY, newVer); } catch(e) {}
                const badge = document.getElementById('updateBadgeFooter');
                if (badge) badge.style.display = 'inline-block';

                // 🔴 2026-08-29：优先走 Rust 原生静默升级（download_and_install + restart），
                //   点一下后台装完自动重启 = 2.0.10 那种体验。只有原生通道不可用（老包无该命令 / 非 Tauri / 失败）
                //   才回退到老的"下载整包到本地、用户自己装"流程（showInstallerSaveDialog）。
                const natOk = await _tfjlTryNativeUpgrade();
                if (natOk) {
                    t.success('🎉 发现新版本 v' + newVer + '，正在后台静默升级…');
                    t.remove(1600);
                    return;
                }
                // 🔴 次选：免选目录的自动升级（下载到固定目录后直接启动安装程序，老包也能用）
                const autoOk = await _tfjlAutoDownloadAndInstall(info);
                if (autoOk) {
                    t.remove(1200);
                    return;
                }
                t.success('🎉 发现新版本 v' + newVer + '，准备下载安装包...');
                t.remove(1600);
                // 兜底：走 Gitee 整包下载写盘（fetch Gitee → base64 → write_binary_file），用户选目录后安装
                await showInstallerSaveDialog(info.url, newVer, info.fileName, info.fallbackUrl);
            } catch (e) {
                console.warn('[updater] menuCheckUpdate 异常:', e);
                try {
                    // 兜底：弹出补救窗（含 Gitee 下载按钮）
                    showUpdateFailedModal(String(e && (e.message || e) || e), _updateVersion);
                } catch (e2) {
                    _resetUpdateState();
                    t.error('⚠️ 检查失败，请稍后重试');
                    t.remove(2800);
                }
            }
        }

        // 菜单「刷新最新资源」：清理所有缓存并强制重新加载，确保拿到最新前端
        // 核心优化：用时间戳 URL 强刷，彻底绕过浏览器/SW/WebView 各级缓存
        // 🔴 2026-12-12 重写为「仅一次强制走网络」：不清缓存、不注销SW。
        //    双击右下角/升级气泡等都走这里——只让下次加载从网络拉最新资源并更新缓存，
        //    其余缓存(皮肤/动画/未变hash文件)全部保留→不开VPN也不会全量重下卡死。
        // 🌐 站点连接状态探测（2026-12-16）：分别探测各拉取源，返回状态码/耗时/错误类型。
        //   目的：让所有人一眼看出「有没有在拉、拉成功没、是网络还是程序问题」。
        const SITE_PROBES = [
            // 真实拉取源：程序读版本/配置实际走 GitHub Pages 静态文件（不是 API）
            { key: "githubPages", label: "GitHub Pages(版本/配置·实际使用)", url: "https://gyq-svip.github.io/tfjl-web/version.json" },
            { key: "rawGithub", label: "raw.githubusercontent(代码/皮肤源·静态直链)", url: "https://raw.githubusercontent.com/gyq-svip/tfjl-web/main/version.json" },
            { key: "giteeApi", label: "Gitee 发行版(安装包·API方式)", url: "https://gitee.com/api/v5/repos/dragon-soars-across-the-world_0/tfjl-web/releases/latest" }
        ];
        async function _probeOne(p) {
            const t0 = Date.now();
            const ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
            const timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 8000) : null;
            try {
                const resp = await fetch(p.url + (p.url.includes("?") ? "&" : "?") + "_probe=" + Date.now(), { cache: "no-store", signal: ctrl ? ctrl.signal : undefined });
                const ms = Date.now() - t0;
                let remoteVer = "";
                try { const j = await resp.json(); remoteVer = (j && (j.frontVersion ? ('前端' + j.frontVersion) : (j.tag_name || j.version || j.package))) || ""; } catch (e) {}
                return { key: p.key, label: p.label, status: resp.status, ok: resp.ok, ms: ms, remoteVer: String(remoteVer).slice(0, 40) };
            } catch (e) {
                const msg = String(e && e.name === "AbortError" ? "超时(8秒)" : (e && e.message) || e);
                return { key: p.key, label: p.label, status: 0, ok: false, ms: Date.now() - t0, err: msg.slice(0, 80) };
            } finally { if (timer) clearTimeout(timer); }
        }
        async function probeSiteStatus() {
            const results = await Promise.all(SITE_PROBES.map(_probeOne));
            const anyOk = results.some(function (r) { return r.ok; });
            const github = results.find(function (r) { return r.key === "githubPages"; });
            const rawGh = results.find(function (r) { return r.key === "rawGithub"; });
            const mainOk = (github && github.ok) || (rawGh && rawGh.ok);
            const summary = !anyOk ? "全部失败(网络/代理不通)"
                : (mainOk ? "正常(静态源可拉取)" : "仅 API 可通(静态源不通，网页/配置拉不到)");
            const out = { time: new Date().toLocaleString("zh-CN"), summary: summary, results: results };
            try { localStorage.setItem("TFJL_SiteProbe_Last", JSON.stringify(out)); } catch (e) {}
            try { window.__tfjlSiteProbe = out; } catch (e) {}
            _paintSiteStatusMenu(out);
            return out;
        }
        function _paintSiteStatusMenu(out) {
            try {
                const el = document.getElementById("menuSiteStatusItem");
                if (!el) return;
                const okCount = (out.results || []).filter(function (r) { return r.ok; }).length;
                const color = okCount === 0 ? "#ef5350" : (okCount === (out.results || []).length ? "#81c784" : "#ffb74d");
                el.textContent = "🌐 连接状态：" + okCount + "/" + (out.results || []).length + " 通";
                el.style.color = color;
            } catch (e) {}
        }
        window.probeSiteStatus = probeSiteStatus;
        window.showSiteStatus = async function () {
            const _esc = function (v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]; }); };
            const t = showLoadingToast("🌐 正在探测各拉取源...");
            const out = await probeSiteStatus();
            try { t.remove(); } catch (e) {}
            const rows = (out.results || []).map(function (r) {
                const c = r.ok ? "#81c784" : "#ef5350";
                const st = r.ok ? ("HTTP " + r.status + " · " + r.ms + "ms" + (r.remoteVer ? " · 远端 " + r.remoteVer : "")) : ((r.status ? "HTTP " + r.status : r.err || "失败") + " · " + r.ms + "ms");
                return "<div style=\"padding:7px 9px;margin-bottom:6px;background:rgba(0,0,0,0.25);border-radius:7px;font-size:0.78rem;\"><span style=\"color:" + c + ";font-weight:700;\">" + (r.ok ? "✅" : "❌") + "</span> " + _esc(r.label) + "<br><span style=\"color:rgba(255,255,255,0.65);\">" + st + "</span></div>";
            }).join("");
            const hint = out.summary.indexOf("全部失败") >= 0
                ? "<div style=\"color:#ffb74d;font-size:0.75rem;line-height:1.6;margin-top:8px;\">全失败=网络/代理不通。当前用缓存运行，不会拉到新版。请检查代理是否指向能访问 github.com 与 github.io 的节点。</div>"
                : (out.summary.indexOf("部分") >= 0 ? "<div style=\"color:#ffd54f;font-size:0.75rem;line-height:1.6;margin-top:8px;\">GitHub Pages 不通=Gitee 能拉到更新包，但网页配置/皮肤索引拉不到；页面走缓存，功能可用但可能停在旧版。</div>" : "");
            let box = document.getElementById("siteStatusBox");
            if (!box) {
                box = document.createElement("div");
                box.id = "siteStatusBox";
                box.style.cssText = "position:fixed;right:14px;top:60px;width:320px;max-height:80vh;overflow:auto;background:rgba(24,28,48,0.97);border:1px solid rgba(255,215,0,0.4);border-radius:10px;padding:12px;z-index:2147483647;box-shadow:0 8px 30px rgba(0,0,0,0.6);color:#fff;font-size:0.82rem;";
                document.body.appendChild(box);
            }

            // 当前加载的前端版本 vs 线上版本：让用户一眼看出「是不是还停在旧版」
            let _verHtml = "";
            try {
                const gp = (out.results || []).find(function (r) { return r.key === "githubPages"; });
                const remote = (gp && gp.remoteVer) || "";
                const tag = document.getElementById("versionTag");
                const localV = (tag && (tag.dataset.swVersion || tag.textContent.replace("●", "").trim())) || "未知";
                const same = remote && localV && (String(localV).indexOf(String(remote).replace("前端", "")) >= 0);
                _verHtml = "<div style=\"padding:7px 9px;margin-bottom:8px;background:rgba(255,215,0,0.08);border:1px solid rgba(255,215,0,0.25);border-radius:7px;font-size:0.76rem;line-height:1.6;\">" +
                  "<div><span style=\"color:#9fc7ff;\">当前版本：</span>" + _esc(localV) + "</div>" +
                  "<div><span style=\"color:#9fc7ff;\">线上版本：</span>" + _esc(remote || "拉取失败，未知") + "</div>" +
                  (remote ? "<div style=\"color:" + (same ? "#81c784" : "#ffb74d") + ";font-weight:700;\">" + (same ? "✅ 已是最新" : "⚠️ 当前可能不是最新版（缓存中）") + "</div>" : "") +
                  (function () { try { var c = JSON.parse(localStorage.getItem("TFJL_LastChunked") || "null"); return c ? "<div style=\"color:#4db6ac;margin-top:3px;\">🔧 最近断点续传：" + _esc(c.name) + " " + c.kb + "KB · " + new Date(c.at).toLocaleString("zh-CN") + "</div>" : ""; } catch (e) { return ""; } })() +
                  "</div>";
            } catch (e) {}
            box.innerHTML = "<div style=\"display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;\"><b style=\"color:#ffd700;\">🌐 拉取状态</b><span style=\"cursor:pointer;color:#aaa;\" onclick=\"this.closest('#siteStatusBox').remove()\">✕</span></div>" +
              "<div style=\"color:rgba(255,255,255,0.6);font-size:0.72rem;margin-bottom:8px;\">探测时间：" + out.time + " · 结论：" + out.summary + "</div>" + rows + hint + _verHtml +
              "<button onclick=\"window.probeSiteStatus().then(window.showSiteStatus)\" style=\"margin-top:6px;padding:6px 12px;background:rgba(255,215,0,0.15);color:#ffd700;border:1px solid rgba(255,215,0,0.4);border-radius:6px;cursor:pointer;font-size:0.75rem;\">🔄 重新探测</button>";
        };
        // 🔴 2026-12-16：记录 SW 断点续传成功事件 → 连接状态面板可见（判断「这次快是运气还是修复生效」）
        try {
            if ('serviceWorker' in navigator) {
                navigator.serviceWorker.addEventListener('message', function (e) {
                    if (e && e.data && e.data.type === 'CHUNKED_OK') {
                        try { localStorage.setItem('TFJL_LastChunked', JSON.stringify(e.data)); } catch (err) {}
                    }
                });
            }
        } catch (e) {}

        // 启动后台探测一次（延迟 3 秒，不阻塞首屏）
        setTimeout(function () { try { probeSiteStatus(); } catch (e) {} }, 3000);

        async function forceRefreshLatest() {
            // 保存编辑中的草稿/项目，防止刷新丢失（原逻辑保留）
            try { if (typeof window.__tfjlSaveEditorDraft === 'function') window.__tfjlSaveEditorDraft(); } catch (e) {}
            try {
                if (typeof window.__tfjlSaveAllProjects === 'function') {
                    const list = (typeof window.__tfjlLoadProjectList === 'function') ? await window.__tfjlLoadProjectList() : null;
                    if (list) await window.__tfjlSaveAllProjects(list);
                }
            } catch (e) { console.warn('[刷新前落盘] 失败（不阻塞）:', e); }
            try { localStorage.setItem('TFJL_ReloadRedDotSuppress', String(Date.now())); } catch (e) {}
            try {
                const rp = document.getElementById('reputationPanel');
                if (rp) localStorage.setItem('TFJL_RepPanelOpen', (rp.style.display === 'flex') ? '1' : '0');
            } catch (e) {}
            // 关键：告诉SW"下一次加载强制走网络拉新"(SW收到后对本次所有资源networkFirst+更新缓存，30秒后自动失效)
            // 🔴 2026-12-16 修复竞态：等 SW 回 ACK 再 reload（原来固定 300ms，丢包/WebView 慢时消息可能还没送达就 reload →
            //    SW 标记没置位 → 本次仍走缓存 → 表现为「双击拉新没反应/拉不到新版」）。ACK 超时 1200ms 兜底仍 reload。
            let _ackDone = false;
            const _doReload = function () {
                if (_ackDone) return;
                _ackDone = true;
                try { navigator.serviceWorker.removeEventListener('message', _onAck); } catch (e) {}
                const url = new URL(location.href);
                url.search = url.search.replace(/[?&]_t=\d+/, '') + '&_t=' + Date.now();
                try { window.location.href = url.toString(); } catch (e) { location.reload(true); }
            };
            const _onAck = function (e) {
                if (e && e.data && e.data.type === 'FORCE_NETWORK_ACK') _doReload();
            };
            try {
                if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                    navigator.serviceWorker.addEventListener('message', _onAck);
                    navigator.serviceWorker.controller.postMessage('FORCE_NETWORK_ONCE');
                }
            } catch (e) {}
            try { localStorage.setItem('TFJL_NetworkOnce', String(Date.now())); } catch (e) {}
            try { if (typeof showToast === 'function') showToast('🔄 正在联网获取最新版（仅此次，不清缓存）...'); } catch (e) {}
            setTimeout(_doReload, 1200); // ACK 没来也要走，避免卡死
        }

        // 菜单「更新皮肤资源」：优先从 Gitee 发行版下载皮肤包解压到本地（本地化，无网可用）；
        // 本地化命令不可用时回退在线同步（jsDelivr 主源，GitHub Pages 兜底），force=true 允许重复触发
        async function updateSkinsResource() {
            const t = showLoadingToast('🎨 正在更新皮肤资源...');
            let unlisten = null;
            try {
                // 监听 Rust 侧下载进度事件，实时反馈阶段（避免用户以为卡死）
                try {
                    const listenFn = window.__TAURI_INTERNALS__?.event?.listen || window.__TAURI__?.event?.listen;
                    if (typeof listenFn === 'function') {
                        unlisten = await listenFn('skin-download-progress', (ev) => {
                            const p = (ev && ev.payload) || {};
                            if (p.stage === 'start') t.update('📥 正在从 Gitee 下载皮肤包…');
                            else if (p.stage === 'extract') t.update('📦 下载完成，正在解压到本地…');
                            else if (p.stage === 'done') t.update('🔍 解压完成，正在扫描皮肤…');
                            else if (p.stage === 'uptodate') t.update('✅ 皮肤已是最新，正在扫描…');
                        });
                    }
                } catch (e) {}

                const invokeFn = window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke;
                const isTauriEnv = !!(window.__TAURI_INTERNALS__ || window.__TAURI__);
                // 🔴 2026-08-30 网页版关键修复：清空 IndexedDB 皮肤缓存【只属于 Tauri 流程】
                //    （下载 zip → 解压磁盘 → scanSkins 重建）。网页版没有整包下载通道：
                //    先清光 27MB 缓存再只重拉 registry 索引 → 皮肤图全部丢失、只能靠懒加载一张张回填，
                //    而且 deleteDatabase 还会被 skins-web 的活跃连接 blocked 挂起 → 后续读取静默失败
                //    → 这就是「点更新皮肤资源后皮肤反而全没了」的元凶。网页版改为：不清缓存，
                //    清单同步（远端为准，孤儿自动剔除）+ 后台全量预热重建。
                if (isTauriEnv && typeof window.clearSkinIdbCache === 'function') { try { await window.clearSkinIdbCache(); } catch (e) {} }
                if (typeof invokeFn === 'function') {
                    try {
                        // force=true：菜单主动点「更新皮肤资源」时强制重拉（跳过"已是最新"判断）
                        const r = await invokeFn('download_skins', { force: true });
                        if (r) console.log('[SKIN] ' + r);
                        if (typeof window.scanSkins === 'function') await window.scanSkins();
                    } catch (e) {
                        console.warn('[SKIN] 本地下载失败，回退在线同步:', e);
                        t.update('⚠️ 本地包下载失败，改用在线同步…');
                    }
                } else if (!isTauriEnv) {
                    t.update('🌐 网页版：正在同步最新皮肤清单…');
                }
                if (typeof window.syncRemoteSkins === 'function') {
                    await window.syncRemoteSkins(true);
                }
                // 🔴 2026-08-30 网页版：清单同步完立即后台全量预热（先秒拉 20 个常用默认皮，再全量铺），
                //    新皮肤/未缓存皮肤自动灌进 IndexedDB（单飞去重，与首屏加载不重复下载）。
                if (!isTauriEnv && typeof window._webPreheatAll === 'function') {
                    try { window._webPreheatAll(6); } catch (e) {}
                }
                // 统计实际扫描到的数量，让用户能确认皮肤是否拉全
                let skinCount = 0, heroCount = 0;
                try {
                    const reg = window.skinRegistry || {};
                    heroCount = Object.keys(reg).length;
                    for (const k of Object.keys(reg)) skinCount += ((reg[k] || []).length || 0);
                } catch (e) {}
                t.success('✅ 皮肤更新完成：共 ' + skinCount + ' 张皮肤 / ' + heroCount + ' 个英雄' + (isTauriEnv ? '' : '（图片后台缓存中，稍后全部就绪）'));
            } catch (e) {
                t.error('❌ 皮肤更新失败: ' + (e && e.message ? e.message : e));
            } finally {
                // 修复：showLoadingToast 返回的对象只有 remove()，没有 close()，之前 t.close() 永远不执行导致 loading 不消失
                if (typeof unlisten === 'function') { try { unlisten(); } catch (e) {} }
                if (t && t.remove) t.remove(2500);
            }
        }

        // 检查更新（静默模式，在 App 启动时使用）
        async function checkForUpdates() {
            await fillCurrentVersion();
            const release = await fetchLatestRelease();
            if (!release) {
                showToast('⚠️ 无法获取最新版本信息');
                return false;
            }

            if (isNewerVersion(release.version, CURRENT_VERSION)) {
                return { hasUpdate: true, version: release.version, url: release.downloadUrl || release.htmlUrl };
            }
            return { hasUpdate: false, version: CURRENT_VERSION };
        }

        // ========== 更新失败补救：弹窗 + 动态下载地址 + 选择保存位置 ==========

        // 解析「最新版本安装包」下载地址，三通道按序尝试：
        //   ① Gitee Open API 拉 latest release（最稳，不依赖分支/raw 路径，不依赖 updater.json 文件）
        //   ② Gitee 仓库 raw 试 master/main 上的 updater.json
        //   ③ GitHub Pages 兜底（你浏览器已验证可达，WebView 通常也行）
        // 成功返回 { url, version, fileName, fallbackUrl, source }；全失败返回 null
        async function fetchInstallerInfo() {
            // 🔴 2026-12-16 重写：静态文件优先，不用 API（用户明令）。
            //    根因：Gitee releases/latest 返回 bg-themes（最后更新的非安装包 tag）→ 找不到 .exe；
            //    而 updater.json 静态文件里写死了正确的 v2.2.1 Gitee exe 直链。
            //    新顺序：① updater.json 静态直链（github.io / raw 双源）→ ② Gitee API 兜底。
            const STATIC_UPDATER_URLS = [
                'https://gyq-svip.github.io/tfjl-web/updater.json',
                'https://raw.githubusercontent.com/gyq-svip/tfjl-web/main/updater.json'
            ];
            for (const u of STATIC_UPDATER_URLS) {
                try {
                    const ctrl = new AbortController();
                    const tid = setTimeout(() => ctrl.abort(), 8000);
                    try {
                        const resp = await fetch(u + (u.includes('?') ? '&' : '?') + '_t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
                        if (!resp.ok) { console.warn('[updater] 静态源 HTTP', resp.status, u); continue; }
                        const data = await resp.json();
                        const plat = data && data.platforms && (data.platforms.windows || data.platforms['windows-x86_64']);
                        const url = plat && plat.url;
                        if (!url) continue;
                        const fileName = decodeURIComponent(url.split('?')[0].split('/').pop()) || 'tfjl-assistant-setup.exe';
                        console.log('[updater] 静态 updater.json 命中:', u, '版本', data.version);
                        return { url: url, version: data.version || '', fileName: fileName, fallbackUrl: '', source: 'static-updater' };
                    } finally { clearTimeout(tid); }
                } catch (e) { console.warn('[updater] 静态源失败:', u, e && e.message); }
            }

            // 兜底：Gitee Open API（注意 latest 可能是 bg-themes 等非安装包 tag，仅作最后尝试）
            try {
                const ctrl = new AbortController();
                const tid = setTimeout(() => ctrl.abort(), 8000);
                try {
                    const resp = await fetch(UPDATER_DISCOVERY_URLS.giteeApi, { cache: 'no-cache', signal: ctrl.signal });
                    if (resp.ok) {
                        const rel = await resp.json();
                        const asset = (rel.assets || []).find(a => /\.exe$/i.test(a.name || ''));
                        if (asset && asset.browser_download_url) {
                            const verRaw = (rel.tag_name || '').replace(/^v/i, '').trim();
                            if (verRaw) {
                                const fileName = asset.name || 'tfjl-assistant-setup.exe';
                                console.log('[updater] Gitee API 兜底命中:', verRaw);
                                return { url: asset.browser_download_url, version: verRaw, fileName: fileName, fallbackUrl: '', source: 'gitee-api' };
                            }
                        }
                    }
                } finally { clearTimeout(tid); }
            } catch (e) { console.warn('[updater] Gitee API 兜底失败:', e && e.message); }

            console.warn('[updater] 全部通道失败');
            return null;
        }

        // ArrayBuffer -> base64（用于二进制安装包写盘）
        function arrayBufferToBase64(buffer) {
            const bytes = new Uint8Array(buffer);
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
            }
            return btoa(binary);
        }

        // 弹出「更新失败」引导弹窗（含「下载最新版」按钮，地址动态解析自 updater.json）
        async function showUpdateFailedModal(errMsg, version) {
            const info = await fetchInstallerInfo();
            const dlUrl = info ? info.url : '';
            const dlFallback = info ? info.fallbackUrl : '';
            const dlVer = (info && info.version) ? info.version : (version || '');
            const dlName = info ? info.fileName : 'tfjl-assistant-setup.exe';

            const modal = document.createElement('div');
            modal.id = 'updateFailedModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:100001;';
            modal.innerHTML = `
                <div style="background:linear-gradient(135deg,#2a1a1a,#3a1620);border:2px solid rgba(255,82,82,0.6);border-radius:16px;padding:24px;max-width:460px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.6);">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;">
                        <span style="color:#ff5252;font-size:1.1rem;font-weight:bold;">⚠️ 自动更新失败</span>
                        <span onclick="document.getElementById('updateFailedModal').remove()" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;line-height:1;">×</span>
                    </div>
                    <div style="color:rgba(255,255,255,0.7);font-size:0.82rem;line-height:1.6;margin-bottom:8px;">
                        自动更新没能完成（可能是网络/代理或签名校验问题）。请下载最新版手动安装，安装包会覆盖升级、数据不丢。
                    </div>
                    <div style="color:rgba(255,255,255,0.45);font-size:0.72rem;word-break:break-all;background:rgba(0,0,0,0.3);padding:8px 10px;border-radius:8px;margin-bottom:14px;">
                        ${errMsg ? ('错误: ' + (errMsg.length > 80 ? errMsg.slice(0, 78) + '…' : errMsg)) : ''}
                    </div>
                    <button id="_updDlBtn" style="width:100%;background:linear-gradient(135deg,#ff9800,#f57c00);color:#fff;border:none;padding:12px;border-radius:10px;cursor:pointer;font-size:0.95rem;font-weight:bold;">
                        📥 下载最新版${dlVer ? ' v' + dlVer : ''}
                    </button>
                    <div style="display:flex;gap:8px;margin-top:8px;">
                        <button id="_updCopyBtn" style="flex:1;background:rgba(255,255,255,0.1);color:rgba(255,255,255,0.7);border:1px solid rgba(255,255,255,0.15);padding:9px;border-radius:8px;cursor:pointer;font-size:0.8rem;">📋 复制地址</button>
                        <button id="_updBrowserBtn" style="flex:1;background:rgba(255,255,255,0.1);color:rgba(255,255,255,0.7);border:1px solid rgba(255,255,255,0.15);padding:9px;border-radius:8px;cursor:pointer;font-size:0.8rem;">🌐 浏览器打开</button>
                    </div>
                    <div style="color:rgba(255,255,255,0.3);font-size:0.68rem;text-align:center;margin-top:12px;">下载地址随每次发布自动更新，无需手动维护</div>
                </div>`;
            modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
            document.body.appendChild(modal);

            const dlBtn = document.getElementById('_updDlBtn');
            const copyBtn = document.getElementById('_updCopyBtn');
            const browserBtn = document.getElementById('_updBrowserBtn');

            // 给弹窗按钮加「按下」视觉反馈（缩放+高亮），让用户明确感知点中了
            function _updBtnFeedback(btn) {
                if (!btn) return;
                btn.style.transition = 'transform 0.08s ease, filter 0.08s ease, opacity 0.12s ease';
                const press = () => { btn.style.transform = 'scale(0.95)'; btn.style.filter = 'brightness(1.18)'; };
                const release = () => { btn.style.transform = 'scale(1)'; btn.style.filter = ''; };
                btn.addEventListener('mousedown', press);
                btn.addEventListener('mouseup', release);
                btn.addEventListener('mouseleave', release);
                btn.addEventListener('touchstart', press, { passive: true });
                btn.addEventListener('touchend', release);
            }
            _updBtnFeedback(dlBtn); _updBtnFeedback(copyBtn); _updBtnFeedback(browserBtn);

            if (dlBtn) dlBtn.onclick = () => {
                dlBtn.disabled = true;
                dlBtn.style.opacity = '0.65';
                dlBtn.style.pointerEvents = 'none';
                dlBtn.innerHTML = '⏳ 正在打开下载...';
                showToast('📥 正在打开下载窗口');
                setTimeout(() => { modal.remove(); showInstallerSaveDialog(dlUrl, dlVer, dlName, dlFallback); }, 180);
            };
            if (copyBtn) copyBtn.onclick = () => {
                if (!dlUrl) { showToast('⚠️ 没有可用的下载地址'); return; }
                try {
                    navigator.clipboard.writeText(dlUrl);
                    copyBtn.innerHTML = '✓ 已复制';
                    copyBtn.style.background = 'rgba(76,175,80,0.35)';
                    copyBtn.style.borderColor = 'rgba(76,175,80,0.6)';
                    copyBtn.style.color = '#a5d6a7';
                    showToast('✅ 已复制下载地址');
                    setTimeout(() => {
                        copyBtn.innerHTML = '📋 复制地址';
                        copyBtn.style.background = ''; copyBtn.style.borderColor = ''; copyBtn.style.color = '';
                    }, 1600);
                } catch (e) { showToast('复制失败: ' + dlUrl); }
            };
            if (browserBtn) browserBtn.onclick = async () => {
                if (!dlUrl) { showToast('⚠️ 没有可用的下载地址'); return; }
                browserBtn.innerHTML = '⏳ 打开中...';
                browserBtn.disabled = true;
                try {
                    const ok = await openUrl(dlUrl);
                    if (ok) {
                        browserBtn.innerHTML = '✓ 已打开';
                        browserBtn.style.background = 'rgba(76,175,80,0.35)';
                        browserBtn.style.borderColor = 'rgba(76,175,80,0.6)';
                        browserBtn.style.color = '#a5d6a7';
                        // 直接 .exe 链接浏览器会静默下到「下载」文件夹，明确提示用户去哪找
                        showToast('🌐 已用浏览器开始下载（文件存到「下载」文件夹）');
                    } else {
                        // 打开失败 → 兜底：复制链接到剪贴板，保证用户一定有地址可用
                        try {
                            navigator.clipboard.writeText(dlUrl);
                            browserBtn.innerHTML = '📋 已复制链接';
                            browserBtn.style.background = 'rgba(76,175,80,0.35)';
                            browserBtn.style.borderColor = 'rgba(76,175,80,0.6)';
                            browserBtn.style.color = '#a5d6a7';
                            showToast('⚠️ 浏览器打开失败，已复制地址，请粘贴到浏览器下载');
                        } catch (e2) {
                            browserBtn.innerHTML = '⚠️ 打开失败';
                            showToast('打开失败，地址：' + dlUrl);
                        }
                    }
                } catch (e) {
                    browserBtn.innerHTML = '⚠️ 打开失败';
                    showToast('打开失败：' + (e && e.message ? e.message : e));
                }
                setTimeout(() => {
                    browserBtn.innerHTML = '🌐 浏览器打开';
                    browserBtn.style.background = ''; browserBtn.style.borderColor = ''; browserBtn.style.color = '';
                    browserBtn.disabled = false;
                }, 1800);
            };
        }

        // 选择保存位置并把安装包下载到该文件夹（复用「需求墙下载」那种文件夹选择器）
        async function showInstallerSaveDialog(url, version, fileName) {
            if (!url) { alert('未获取到下载地址'); return; }
            const safeName = fileName || 'tfjl-assistant-setup.exe';

            const modal = document.createElement('div');
            modal.id = 'installerSaveModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:100000;';
            modal.innerHTML = `
                <div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,152,0,0.5);border-radius:16px;padding:24px;max-width:480px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5);">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px;">
                        <div>
                            <span style="color:#ff9800;font-size:1.1rem;font-weight:bold;">📥 保存安装包</span>
                            <div style="color:rgba(255,255,255,0.4);font-size:0.72rem;margin-top:4px;">${safeName}</div>
                        </div>
                        <span onclick="document.getElementById('installerSaveModal').remove()" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;line-height:1;">×</span>
                    </div>
                    <div style="color:rgba(255,255,255,0.5);font-size:0.76rem;margin-bottom:12px;">选择文件夹，安装包将下载并保存到该位置（覆盖升级，数据不丢）。</div>
                    <div style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12);border-radius:10px;padding:14px;">
                        <div style="display:flex;align-items:center;gap:10px;">
                            <span style="font-size:1.2rem;">📂</span>
                            <button id="_instPickBtn" style="background:linear-gradient(135deg,#2196f3,#1565c0);color:#fff;border:none;padding:7px 16px;border-radius:6px;cursor:pointer;font-size:0.8rem;white-space:nowrap;">浏览文件夹...</button>
                            <span id="_instFolderText" style="color:rgba(255,255,255,0.35);font-size:0.75rem;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">未选择</span>
                        </div>
                        <div id="_instPreview" style="display:none;margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.08);">
                            <div style="color:#4caf50;font-size:0.75rem;margin-bottom:8px;word-break:break-all;" id="_instFullPath"></div>
                            <button id="_instSaveBtn" style="background:linear-gradient(135deg,#4caf50,#2e7d32);color:#fff;border:none;padding:9px 20px;border-radius:8px;cursor:pointer;font-size:0.85rem;width:100%;">✅ 下载并保存到此处</button>
                        </div>
                    </div>
                    <button id="_instCancel" style="background:rgba(255,255,255,0.08);color:rgba(255,255,255,0.6);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:10px;cursor:pointer;font-size:0.85rem;width:100%;margin-top:12px;">取消</button>
                </div>`;
            modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
            document.body.appendChild(modal);

            let selectedFolder = '';
            const invokeFn = window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke;

            const pickBtn = document.getElementById('_instPickBtn');
            const cancelBtn = document.getElementById('_instCancel');
            const saveBtn = document.getElementById('_instSaveBtn');
            // 按下缩放+高亮反馈
            function _instBtnFeedback(btn) {
                if (!btn) return;
                btn.style.transition = 'transform 0.08s ease, filter 0.08s ease';
                const press = () => { btn.style.transform = 'scale(0.95)'; btn.style.filter = 'brightness(1.15)'; };
                const release = () => { btn.style.transform = 'scale(1)'; btn.style.filter = ''; };
                btn.addEventListener('mousedown', press);
                btn.addEventListener('mouseup', release);
                btn.addEventListener('mouseleave', release);
                btn.addEventListener('touchstart', press, { passive: true });
                btn.addEventListener('touchend', release);
            }
            _instBtnFeedback(pickBtn); _instBtnFeedback(cancelBtn); _instBtnFeedback(saveBtn);

            if (pickBtn) pickBtn.onclick = async () => {
                try {
                    const folder = invokeFn ? await invokeFn('open_directory_dialog') : null;
                    if (!folder) return;
                    selectedFolder = folder;
                    const ft = document.getElementById('_instFolderText');
                    if (ft) { ft.textContent = folder; ft.style.color = 'rgba(255,255,255,0.8)'; }
                    const fp = document.getElementById('_instFullPath');
                    if (fp) fp.textContent = folder.replace(/[\\/]+$/, '') + '\\' + safeName;
                    const pv = document.getElementById('_instPreview');
                    if (pv) pv.style.display = 'block';
                } catch (e) { console.warn('目录选择失败:', e); }
            };
            if (cancelBtn) cancelBtn.onclick = () => modal.remove();
            if (saveBtn) saveBtn.onclick = async () => {
                if (!selectedFolder) return;
                const savePath = selectedFolder.replace(/[\\/]+$/, '') + '\\' + safeName;
                const t = showLoadingToast('⏳ 正在下载安装包...');
                try {
                    const resp = await fetch(url, { cache: 'no-cache' });
                    if (!resp.ok) throw new Error('下载失败 (' + resp.status + ')');
                    const buf = await resp.arrayBuffer();
                    if (t && t.update) t.update('💾 正在保存到 ' + safeName + ' ...');
                    const b64 = arrayBufferToBase64(buf);
                    if (!invokeFn) throw new Error('当前环境不支持本地保存');
                    await invokeFn('write_binary_file', { filePath: savePath, contentBase64: b64 });
                    if (t && t.success) { t.success('✅ 已保存: ' + safeName); t.remove(2600); }
                    modal.remove();
                    showToast('✅ 安装包已保存到：' + savePath);
                } catch (e) {
                    console.warn('[updater] 安装包保存失败，回退浏览器下载:', e);
                    if (t && t.error) { t.error('⚠️ 本地下载失败，改用浏览器下载'); t.remove(2500); }
                    // openUrl 在 Tauri 内若未能唤起系统浏览器，则复制链接兜底，保证用户一定有地址可用
                    const opened = await openUrl(url);
                    if (!opened) {
                        try {
                            navigator.clipboard.writeText(url);
                            showToast('⚠️ 浏览器打开失败，已复制地址，请粘贴到浏览器下载');
                        } catch (e2) {
                            showToast('下载失败：' + url);
                        }
                    }
                }
            };
        }

        // App 启动时后台自动检查更新（仅检测 + 提示，不预下载整包）
        // 🔴 2026-08-27 整改：更新包一律走 Gitee 下载通道（快），GitHub 仅作兜底索引。
        //   原实现用 Tauri 原生 updater（window.__TAURI__.updater.checkUpdate() 连 GitHub）导致启动即弹
        //   原生「自动更新失败」窗（用户反感）。现改为读 updater.json（GitHub Pages 索引，体积小能通）
        //   → 拿 Gitee 安装包地址 + 版本号，比对本机版本，有新版则闪动提示 + 显示 badge，点击走 Gitee 整包下载。
        async function autoCheckUpdate() {
            const isTauri = !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
            if (!isTauri) return;

            // 填充当前版本号（桌面版从 Tauri 取真实版本，在线版保持「网页版」）
            await fillCurrentVersion();

            try {
                // —— 走 Gitee 整包更新通道：读 updater.json（GitHub Pages 小索引）→ Gitee 安装包地址 + 版本 ——
                const info = await fetchInstallerInfo();
                if (!info || !info.version) return; // 索引获取失败，静默不提示（不影响使用）
                const newVer = info.version;
                // 已是最新 → 清掉旧通知痕迹
                if (!isNewerVersion(newVer, CURRENT_VERSION)) {
                    try {
                        localStorage.removeItem(LAST_NOTIFIED_VERSION_KEY);
                        localStorage.removeItem(DOWNLOADED_VERSION_KEY);
                    } catch(e) {}
                    return;
                }
                // 有新版 → 记录 + 底部版本号旁常驻「🔔 新版本」提示；toast 只在该版本首次发现时弹一次
                _updateVersion = newVer;
                try { window.__tfjlTargetVer = newVer; } catch(e) {} // 供右下角 tooltip 显示「可升目标版本」
                _markVersionNew(newVer);
                const lastNotified = (function(){ try { return localStorage.getItem(LAST_NOTIFIED_VERSION_KEY) || ''; } catch(e) { return ''; } })();
                if (lastNotified !== newVer) {
                    try { localStorage.setItem(LAST_NOTIFIED_VERSION_KEY, newVer); } catch(e) {}
                    _notifyNewVersion(newVer); // 首次发现该版本：顶部 toast + 常驻提示
                }
                // 已通知过 → 仅常驻提示（下方运行中复查路径复用本函数，不重复弹 toast）
            } catch (e) {
                console.warn('[auto-update] Gitee 通道自动检测失败（不影响使用）:', e);
            }
        }

        // 🔴 2026-08-31 新增：大版本运行中复查（10 分钟节流），挂到 window 供 app-picker.js 联动。
        //   根因：大版本检查只在启动跑一次（autoCheckUpdate + Rust check_app_update），
        //   发版时 APP 正开着 → 提示永远弹不出来，用户只能重启 APP 才发现新版本。
        //   修法：SW 确认「有新前端版本」时（= 刚发过版）联动复查大版本，长期挂着的 APP 也能弹提示。
        window.__tfjlRecheckBigVersion = (function () {
            let lastRun = 0;
            return function () {
                const now = Date.now();
                if (now - lastRun < 600000) return; // 10 分钟节流，防 SW 反复触发
                lastRun = now;
                // 🔴 强制升级门禁：运行中复查也评估（SW 感知到新前端版本时，顺带逼后台常开的旧版）
                checkVersionGate().catch(() => {});
                autoCheckUpdate();
            };
        })();

        // 下载完成提示（预下载成功，点击秒装）
        function _notifyPreDownloadReady() {
            const badge = document.getElementById('updateBadgeFooter');
            if (badge) badge.style.display = 'inline-block';
            _markVersionNew(_updateVersion);
            setTimeout(() => {
                const toast = document.createElement('div');
                toast.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);padding:12px 25px;border-radius:10px;font-size:0.95rem;font-weight:500;z-index:99999;background:rgba(76,175,80,0.9);color:#fff;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,0.3);transition:transform 0.2s;';
                toast.textContent = '✅ v' + _updateVersion + ' 已下载完成，点击立即更新';
                toast.addEventListener('mouseenter', () => { toast.style.transform = 'translateX(-50%) scale(1.05)'; });
                toast.addEventListener('mouseleave', () => { toast.style.transform = 'translateX(-50%) scale(1)'; });
                toast.onclick = function() { _tfjlUpdateHintClick(); toast.remove(); };
                document.body.appendChild(toast);
                setTimeout(() => { if (toast.parentNode) toast.remove(); }, 15000);
            }, 2000);
        }

        // 仅检测到新版本但未下载（显示提示）
        // APP 内点击走 Tauri 自动更新；网页版才打开下载弹窗
        function _notifyNewVersion(version) {
            const isTauri = !!(window.__TAURI__ || window.__TAURI_INTERNALS__);
            const badge = document.getElementById('updateBadgeFooter');
            if (badge) badge.style.display = 'inline-block';
            _markVersionNew(version);
            setTimeout(() => {
                const toast = document.createElement('div');
                toast.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);padding:12px 25px;border-radius:10px;font-size:0.95rem;font-weight:500;z-index:99999;background:rgba(76,175,80,0.9);color:#fff;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,0.3);';
            toast.textContent = isTauri
                    ? '🔄 有新版本 v' + version + '！点击立即更新'
                    : '🔄 有新版本 v' + version + ' 可下载！点击查看';
                toast.onclick = function() {
                    // 🔴 2026-08-29：Tauri 内优先原生静默升级（点一下后台装完自动重启）
                    if (isTauri) { _tfjlUpdateHintClick(); }
                    else { openDownloadModal(); }
                    toast.remove();
                };
                document.body.appendChild(toast);
                setTimeout(() => { if (toast.parentNode) toast.remove(); }, isTauri ? 15000 : 8000);
            }, 2000);
        }

        // 2026-08-31 恢复：底部「版本: X」旁常驻「🔔 新版本 vX」绿色提示，点击立即静默升级。
        // （2026-08-29 曾按当时诉求整体移除，用户 08-31 反馈大版本提示消失、只剩小版本气泡，故恢复；
        //   版本号文字本身保持纯显示、不闪动，tooltip 仍只显示小版本号——两条历史诉求都不回退。）
        function _markVersionNew(version) {
            const hint = document.getElementById('versionUpdateHint');
            if (!hint) return;
            hint.textContent = '🔔 新版本 v' + version;
            hint.style.display = 'inline-flex';
            hint.title = '发现新版本 v' + version + '，点击立即更新';
            hint.onclick = function () { _tfjlUpdateHintClick(); };
        }

        // 显示拍卖操作提示
        function showAuctionToast(message, type) {
            const toast = document.createElement('div');
            toast.style.cssText = `
                position: fixed;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                padding: 15px 30px;
                border-radius: 10px;
                font-size: 1rem;
                font-weight: 500;
                z-index: 99999;
                animation: fadeInOut 2s ease-in-out;
                ${type === 'success' ? 'background: rgba(74,222,128,0.9); color: #1a1a2e;' : 'background: rgba(239,68,68,0.9); color: white;'}
            `;
            toast.textContent = message;
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 2000);
        }

        function getQualityColor(q) {
            const map = { '红色': '#ef4444', '金色': '#ffd700', '紫色': '#a78bfa', '蓝色': '#60a5fa', '绿色': '#4ade80' };
            return map[q] || 'rgba(255,255,255,0.6)';
        }

        function renderAuctionsList() {
            const container = document.getElementById('auctionsListContainer');
            const room = getRoomData();
            
            if (!room || ((!room.auctions || room.auctions.length === 0) && (!room.buyRequests || room.buyRequests.length === 0))) {
                container.innerHTML = '<div style="color:rgba(255,255,255,0.3);text-align:center;padding:30px;">暂无拍卖和求购</div>';
                return;
            }

            // 保存当前输入的自定义出价值
            const savedInputs = {};
            container.querySelectorAll('input[id^="quickBidInput_"]').forEach(input => {
                savedInputs[input.id] = input.value;
            });

            const now = Date.now();
            let html = '';

            // 渲染求购列表
            if (room.buyRequests && room.buyRequests.length > 0) {
                // 清理过期的求购
                room.buyRequests = room.buyRequests.filter(br => now < br.expireTime && br.status === 'active');
                
                html += room.buyRequests.slice().reverse().map(br => {
                    // quality和profession可能是数组（新格式）或字符串（旧格式）
                    const qArr = Array.isArray(br.quality) ? br.quality : (br.quality && br.quality !== '不限' ? [br.quality] : []);
                    const pArr = Array.isArray(br.profession) ? br.profession : (br.profession && br.profession !== '不限' ? [br.profession] : []);
                    const qualityColor = qArr.length > 0 ? getQualityColor(qArr[0]) : 'rgba(255,255,255,0.6)';
                    
                    let desc = [];
                    if (qArr.length > 0) desc.push(qArr.join('/'));
                    if (pArr.length > 0) desc.push(pArr.join('/'));
                    if (br.minBonusDmg > 0) desc.push('附加>=' + br.minBonusDmg);
                    if (br.minIgnoreIce > 0) desc.push('无视>=' + br.minIgnoreIce);
                    const descStr = desc.length > 0 ? desc.join(' · ') : '不限';

                    const timeAgo = Math.floor((now - br.createTime) / 60000);
                    const timeStr = timeAgo < 60 ? `${timeAgo}分钟前` : `${Math.floor(timeAgo / 60)}小时前`;

                    return `
                        <div style="background:rgba(59,130,246,0.06);border:1px solid rgba(59,130,246,0.2);border-left:4px solid #3b82f6;border-radius:8px;padding:10px;margin-bottom:8px;transition:all 0.2s;" onmouseover="this.style.background='rgba(59,130,246,0.1)'" onmouseout="this.style.background='rgba(59,130,246,0.06)'">
                            <div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;">
                                <span style="background:linear-gradient(135deg,#3b82f6,#1d4ed8);color:white;padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:600;">🛒 求购</span>
                                <span style="color:${qualityColor};font-size:0.75rem;font-weight:600;">${descStr}</span>
                                <span style="color:rgba(255,255,255,0.3);font-size:0.65rem;margin-left:auto;">${timeStr}</span>
                            </div>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                                <span style="color:rgba(255,255,255,0.7);font-size:0.8rem;">👤 ${br.creator}</span>
                                ${br.budget ? `<span style="color:#fbbf24;font-size:0.75rem;padding:2px 6px;background:rgba(251,191,36,0.1);border-radius:3px;">💰 ${br.budget}</span>` : ''}
                                ${br.note ? `<span style="color:rgba(255,255,255,0.5);font-size:0.7rem;">📝 ${br.note}</span>` : ''}
                            </div>
                        </div>
                    `;
                }).join('');
            }

            // 渲染拍卖列表
            if (room.auctions && room.auctions.length > 0) {
                html += room.auctions.slice().reverse().map(auction => {
                const isEnded = auction.status === 'ended' || now >= auction.endTime;
                const currentBid = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].amount : auction.startPrice;
                const currentBidder = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].bidder : '';
                const bidCount = auction.bids.length;
                const qualityColor = getQualityColor(auction.quality);
                const quality = auction.quality || '';
                const profession = auction.profession || '';
                const bonusDmg = auction.bonusDmg || 0;
                const ignoreIce = auction.ignoreIce || 0;
                const isExchange = auction.isExchange || false;
                const exchangeWant = auction.exchangeWant || '';

                let timeHtml = '';
                if (isEnded) {
                    timeHtml = '<div style="color:#ef4444;font-size:0.75rem;text-align:right;">已结束</div>';
                } else {
                    const remaining = Math.max(0, auction.endTime - now);
                    const mins = Math.floor(remaining / 60000);
                    const secs = Math.floor((remaining % 60000) / 1000);
                    timeHtml = `<div style="color:#f59e0b;font-size:0.75rem;text-align:right;" data-auction-id="${auction.id}">⏳${mins}分${secs}秒</div>`;
                }

                let attrsHtml = '';
                if (bonusDmg > 0) attrsHtml += `<span style="background:rgba(239,68,68,0.15);color:#f87171;padding:2px 6px;border-radius:3px;font-size:0.7rem;">附加伤害+${bonusDmg}%</span> `;
                if (ignoreIce > 0) attrsHtml += `<span style="background:rgba(96,165,250,0.15);color:#93c5fd;padding:2px 6px;border-radius:3px;font-size:0.7rem;">无视冰甲+${ignoreIce}%</span>`;

                let exchangeBadgeHtml = '';
                if (isExchange) {
                    exchangeBadgeHtml = `<span style="background:linear-gradient(135deg,#f97316,#ea580c);color:white;padding:2px 8px;border-radius:4px;font-size:0.7rem;font-weight:600;margin-left:6px;box-shadow:0 1px 3px rgba(249,115,22,0.3);">支持交换</span>`;
                }

                const imageSize = 110;
                const auctionId = auction.id;
                // 优先使用 imageGistId，兼容旧的 image 字段
                const hasImage = auction.imageGistId || auction.image;
                // 透明占位图，避免初始 src="" 触发 onerror
                const placeholder = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                const imageHtml = hasImage
                    ? `<div style="position:relative;width:${imageSize}px;height:${imageSize}px;flex-shrink:0;background:rgba(255,255,255,0.05);border-radius:8px;" onmouseover="showAuctionImagePreview(this,'${auctionId}')" onmouseout="hideAuctionImagePreview()"><img data-auction-id="${auctionId}" data-image-gist-id="${auction.imageGistId || ''}" src="${placeholder}" style="width:${imageSize}px;height:${imageSize}px;object-fit:cover;border-radius:8px;border:2px solid ${qualityColor};box-shadow:0 2px 8px rgba(0,0,0,0.3);display:none;" onload="if(this.src.startsWith('data:image/jpeg')){this.style.display='block';this.parentElement.style.background='transparent';}" onerror="if(this.src.startsWith('data:image/jpeg')){console.warn('图片加载失败:', this.dataset.auctionId);this.style.display='none';}"></div>`
                    : `<div style="width:${imageSize}px;height:${imageSize}px;background:rgba(255,255,255,0.05);border-radius:8px;border:2px solid ${qualityColor};display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 2px 8px rgba(0,0,0,0.3);"><span style="color:${qualityColor};font-size:1.6rem;">⚔️</span></div>`;

                let bidderHtml = '';
                if (currentBidder) {
                    bidderHtml = `<div style="color:rgba(255,255,255,0.7);font-size:0.8rem;text-align:right;">👤 ${currentBidder}</div>`;
                }

                let exchangeWantHtml = '';
                if (isExchange && exchangeWant) {
                    exchangeWantHtml = `<div style="color:#fbbf24;font-size:0.7rem;margin-top:3px;padding:3px 6px;background:rgba(251,191,36,0.1);border-radius:3px;">想要: ${exchangeWant}</div>`;
                }

                const savedValue = savedInputs[`quickBidInput_${auction.id}`] || '';

                return `
                    <div style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-left:4px solid ${isExchange ? '#f97316' : qualityColor};border-radius:8px;padding:10px;margin-bottom:8px;display:flex;gap:10px;align-items:flex-start;transition:all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.07)'" onmouseout="this.style.background='rgba(255,255,255,0.04)'">
                        ${imageHtml}
                        <div style="flex:1;min-width:0;padding-left:5px;">
                            <div style="display:flex;align-items:center;gap:4px;margin-bottom:3px;flex-wrap:nowrap;">
                                <span style="color:${qualityColor};font-size:0.65rem;font-weight:700;">#${auction.id}</span>
                                <span style="color:${qualityColor};font-size:0.65rem;font-weight:600;">${quality}·${profession}</span>
                                ${exchangeBadgeHtml}
                            </div>
                            <div style="margin-bottom:4px;white-space:nowrap;">${attrsHtml}</div>
                            ${exchangeWantHtml}
                            <div style="display:flex;flex-direction:column;gap:4px;min-width:0;">
                                ${!isEnded
                                    ? `<div style="display:flex;gap:3px;margin-bottom:2px;">
                                        <button onclick="event.stopPropagation();quickBid('${auction.id}',10)" style="padding:3px 8px;border-radius:4px;border:none;background:linear-gradient(135deg,#ffd700,#ff6b6b);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.75rem;">+10</button>
                                        <button onclick="event.stopPropagation();quickBid('${auction.id}',20)" style="padding:3px 8px;border-radius:4px;border:none;background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.75rem;">+20</button>
                                        <button onclick="event.stopPropagation();quickBid('${auction.id}',50)" style="padding:3px 8px;border-radius:4px;border:none;background:linear-gradient(135deg,#fb923c,#ea580c);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.75rem;">+50</button>
                                    </div>
                                    <div style="display:flex;align-items:center;gap:4px;">
                                        <input type="number" id="quickBidInput_${auction.id}" placeholder="数值>50" min="51" value="${savedValue}" style="flex:1;padding:4px 8px;border-radius:4px;border:1px solid rgba(255,215,0,0.3);background:rgba(0,0,0,0.4);color:white;font-size:0.7rem;outline:none;min-width:0;">
                                        <button onclick="event.stopPropagation();customQuickBid('${auction.id}')" style="padding:4px 10px;border-radius:4px;border:none;background:linear-gradient(135deg,#ffd700,#ff6b6b);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.75rem;white-space:nowrap;">出价</button>
                                    </div>`
                                    : `<span style="padding:3px 8px;border-radius:4px;background:rgba(255,255,255,0.05);color:rgba(255,255,255,0.3);font-size:0.7rem;">已结束</span>`
                                }
                                <span style="color:rgba(255,255,255,0.3);font-size:0.65rem;">${bidCount}次出价</span>
                            </div>
                        </div>
                        <div style="flex-shrink:0;text-align:right;min-width:70px;">
                            ${timeHtml}
                            <div style="color:#ffd700;font-size:1.2rem;font-weight:700;margin:8px 0 3px 0;">${isExchange ? '' : '💰'}${currentBid}</div>
                            ${bidderHtml}
                        </div>
                    </div>
                `;
            }).join('');
            } // end of auctions rendering

            container.innerHTML = html;
            
            // 异步加载所有图片
            container.querySelectorAll('img[data-auction-id]').forEach(img => {
                const auctionId = img.dataset.auctionId;
                const imageGistId = img.dataset.imageGistId;
                
                // 优先使用 imageGistId 加载图片
                if (imageGistId) {
                    loadImage(imageGistId).then(base64Url => {
                        if (base64Url) {
                            img.src = base64Url;
                        } else {
                            img.style.display = 'none';
                        }
                    });
                } else {
                    // 兼容旧数据，使用 auctionId 加载
                    loadImage(auctionId).then(base64Url => {
                        if (base64Url) {
                            img.src = base64Url;
                        } else {
                            img.style.display = 'none';
                        }
                    });
                }
            });
        }

        function showAuctionImagePreview(el, auctionId) {
            hideAuctionImagePreview();
            const room = getRoomData();
            if (!room) return;
            const auction = room.auctions.find(a => a.id === auctionId);
            if (!auction || (!auction.imageGistId && !auction.image)) return;
            const preview = document.createElement('div');
            preview.id = 'auctionImgPreviewOverlay';
            preview.style.cssText = 'position:fixed;z-index:10001;pointer-events:none;';
            const rect = el.getBoundingClientRect();
            preview.style.left = (rect.right + 8) + 'px';
            preview.style.top = rect.top + 'px';
            // 异步加载图片
            const img = document.createElement('img');
            img.style.cssText = 'max-width:250px;max-height:250px;border-radius:10px;border:2px solid rgba(255,215,0,0.5);box-shadow:0 8px 30px rgba(0,0,0,0.7);';
            img.onerror = function() { img.style.display = 'none'; };
            preview.appendChild(img);
            document.body.appendChild(preview);
            
            // 异步加载图片（优先使用 imageGistId）
            const imageSource = auction.imageGistId || auctionId;
            loadImage(imageSource).then(base64Url => {
                if (base64Url) {
                    img.src = base64Url;
                } else {
                    img.style.display = 'none';
                }
            });
            
            const previewRect = preview.getBoundingClientRect();
            if (previewRect.right > window.innerWidth) {
                preview.style.left = (rect.left - previewRect.width - 8) + 'px';
            }
            if (previewRect.bottom > window.innerHeight) {
                preview.style.top = (window.innerHeight - previewRect.height - 10) + 'px';
            }
        }

        function hideAuctionImagePreview() {
            const el = document.getElementById('auctionImgPreviewOverlay');
            if (el) el.remove();
        }

        function showAuctionDetail(auctionId) {
            const room = getRoomData();
            if (!room) return;
            const auction = room.auctions.find(a => a.id === auctionId);
            if (!auction) return;

            const now = Date.now();
            const isEnded = auction.status === 'ended' || now >= auction.endTime;
            const currentBid = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].amount : auction.startPrice;
            const isCreator = auction.creator === currentChatNick;
            const qualityColor = getQualityColor(auction.quality);
            const quality = auction.quality || '';
            const profession = auction.profession || '';
            const bonusDmg = auction.bonusDmg || 0;
            const ignoreIce = auction.ignoreIce || 0;
            const isExchange = auction.isExchange || false;
            const exchangeWant = auction.exchangeWant || '';

            let winnerHtml = '';
            if (isEnded && isCreator && auction.bids.length > 0) {
                const winner = auction.bids[auction.bids.length - 1];
                winnerHtml = `
                    <div style="background:rgba(74,222,128,0.1);border:1px solid rgba(74,222,128,0.3);border-radius:8px;padding:12px;margin-top:10px;">
                        <div style="color:#4ade80;font-weight:500;margin-bottom:5px;">🏆 中标者信息（仅发布者可见）</div>
                        <div style="color:rgba(255,255,255,0.8);">昵称: ${winner.bidder}</div>
                        <div style="color:rgba(255,255,255,0.8);">出价: ${winner.amount}</div>
                        <div style="color:rgba(255,255,255,0.5);font-size:0.8rem;">时间: ${new Date(winner.time).toLocaleString()}</div>
                    </div>
                `;
            }

            let bidHistoryHtml = '';
            if (isCreator && auction.bids.length > 0) {
                bidHistoryHtml = `
                    <div style="margin-top:10px;">
                        <div style="color:rgba(255,255,255,0.6);font-size:0.85rem;margin-bottom:5px;">出价记录（仅发布者可见）</div>
                        ${auction.bids.slice().reverse().map(b => `
                            <div style="display:flex;justify-content:space-between;padding:4px 0;font-size:0.8rem;border-bottom:1px solid rgba(255,255,255,0.05);">
                                <span style="color:rgba(255,255,255,0.7);">${b.bidder}</span>
                                <span style="color:#ffd700;">${b.amount}</span>
                            </div>
                        `).join('')}
                    </div>
                `;
            }

            const imgAuctionId = auction.id;
            const imageHtml = auction.image
                ? `<img data-auction-id="${imgAuctionId}" src="" style="width:100%;max-height:200px;object-fit:cover;border-radius:8px;margin-bottom:10px;border:2px solid ${qualityColor};" onerror="this.style.display='none'">`
                : '';

            const content = document.getElementById('auctionDetailContent');
            content.innerHTML = `
                <button onclick="closeAuctionDetail()" style="position:absolute;top:12px;right:16px;background:none;border:none;color:rgba(255,255,255,0.5);font-size:1.5rem;cursor:pointer;">&times;</button>
                <div style="color:${qualityColor};font-size:1.1rem;font-weight:600;margin-bottom:10px;">#${auction.id} ${quality}·${profession}</div>
                ${imageHtml}
                ${isExchange ? `
                    <div style="background:rgba(255,152,0,0.1);border:1px solid rgba(255,152,0,0.3);border-radius:6px;padding:8px;margin-bottom:10px;">
                        <div style="color:#fbbf24;font-size:0.85rem;font-weight:500;margin-bottom:3px;">支持交换</div>
                        ${exchangeWant ? `<div style="color:rgba(255,255,255,0.7);font-size:0.8rem;">想要: ${exchangeWant}</div>` : ''}
                    </div>
                ` : ''}
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
                    <div style="background:rgba(255,255,255,0.05);padding:8px;border-radius:6px;text-align:center;">
                        <div style="color:rgba(255,255,255,0.4);font-size:0.75rem;">起拍价</div>
                        <div style="color:#ffd700;font-size:1rem;">${auction.startPrice}</div>
                    </div>
                    <div style="background:rgba(255,255,255,0.05);padding:8px;border-radius:6px;text-align:center;">
                        <div style="color:rgba(255,255,255,0.4);font-size:0.75rem;">当前最高</div>
                        <div style="color:#ffd700;font-size:1rem;">${currentBid}</div>
                    </div>
                    <div style="background:rgba(255,255,255,0.05);padding:8px;border-radius:6px;text-align:center;">
                        <div style="color:rgba(255,255,255,0.4);font-size:0.75rem;">快捷出价</div>
                        <div style="color:rgba(255,255,255,0.7);">10/20/50</div>
                    </div>
                    <div style="background:rgba(255,255,255,0.05);padding:8px;border-radius:6px;text-align:center;">
                        <div style="color:rgba(255,255,255,0.4);font-size:0.75rem;">出价次数</div>
                        <div style="color:rgba(255,255,255,0.7);">${auction.bids.length}</div>
                    </div>
                </div>
                ${bonusDmg > 0 ? `<div style="background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.2);border-radius:6px;padding:6px 10px;margin-bottom:6px;font-size:0.85rem;color:#f87171;">附加伤害 +${bonusDmg}</div>` : ''}
                ${ignoreIce > 0 ? `<div style="background:rgba(96,165,250,0.1);border:1px solid rgba(96,165,250,0.2);border-radius:6px;padding:6px 10px;margin-bottom:6px;font-size:0.85rem;color:#93c5fd;">无视冰甲 +${ignoreIce}</div>` : ''}
                <div style="text-align:center;margin-bottom:10px;">
                    ${isEnded
                        ? '<span style="color:#ef4444;font-size:0.95rem;">拍卖已结束</span>'
                        : `<span style="color:#f59e0b;font-size:0.9rem;" id="auctionDetailCountdown">⏳ 进行中</span>`
                    }
                </div>
                ${!isEnded ? `
                    <div style="text-align:center;margin-bottom:10px;">
                        <div style="color:rgba(255,255,255,0.5);font-size:0.8rem;margin-bottom:8px;">出价金额</div>
                        <div style="display:flex;justify-content:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
                            <button onclick="placeBid('${auction.id}',10)" style="padding:8px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#ffd700,#ff6b6b);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.9rem;">+10</button>
                            <button onclick="placeBid('${auction.id}',20)" style="padding:8px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.9rem;">+20</button>
                            <button onclick="placeBid('${auction.id}',50)" style="padding:8px 20px;border-radius:8px;border:none;background:linear-gradient(135deg,#fb923c,#ea580c);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.9rem;">+50</button>
                        </div>
                        <div style="display:flex;justify-content:center;align-items:center;gap:8px;">
                            <input type="number" id="detailBidInput" placeholder="自定义加价>50" min="51" style="width:180px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,215,0,0.3);background:rgba(0,0,0,0.4);color:white;font-size:0.95rem;outline:none;">
                            <button onclick="customPlaceBid('${auction.id}')" style="padding:8px 22px;border-radius:8px;border:none;background:linear-gradient(135deg,#ffd700,#ff6b6b);color:#1a1a2e;cursor:pointer;font-weight:600;font-size:0.9rem;">确认出价</button>
                        </div>
                        <div style="color:rgba(255,215,0,0.6);font-size:0.75rem;margin-top:6px;">当前最高: ${currentBid} | 自定义需>50</div>
                    </div>
                ` : ''}
                ${winnerHtml}
                ${bidHistoryHtml}
                <div style="color:rgba(255,255,255,0.3);font-size:0.75rem;text-align:center;margin-top:10px;">发布者: ${auction.creator} · ${new Date(auction.startTime).toLocaleString()}</div>
            `;

            document.getElementById('auctionDetailModal').style.display = 'flex';
            
            // 异步加载图片
            const detailImg = content.querySelector('img[data-auction-id]');
            if (detailImg) {
                const imgAuctionId = detailImg.dataset.auctionId;
                loadImage(imgAuctionId).then(base64Url => {
                    if (base64Url) {
                        detailImg.src = base64Url;
                    } else {
                        detailImg.style.display = 'none';
                    }
                });
            }
        }

        function closeAuctionDetail() {
            document.getElementById('auctionDetailModal').style.display = 'none';
        }

        function showBidToast(msg, success) {
            const toast = document.createElement('div');
            toast.style.cssText = `position:fixed;top:20px;left:50%;transform:translateX(-50%);padding:14px 28px;border-radius:10px;color:white;font-size:0.95rem;font-weight:600;z-index:99999;box-shadow:0 4px 20px rgba(0,0,0,0.5);max-width:90vw;text-align:center;`;
            toast.style.background = success ? 'linear-gradient(135deg,#4ade80,#22c55e)' : 'linear-gradient(135deg,#ef4444,#dc2626)';
            toast.textContent = msg;
            document.body.appendChild(toast);
            setTimeout(() => {
                toast.style.transition = 'opacity 0.8s';
                toast.style.opacity = '0';
                setTimeout(() => toast.remove(), 800);
            }, 5000);
        }

        let bidLock = false;
        let bidCountdownTimer = null;

        function showBidCountdown(bidAmount, totalSeconds) {
            removeBidCountdown();
            const toast = document.createElement('div');
            toast.id = 'bidCountdownToast';
            toast.style.cssText = `position:fixed;top:20px;left:50%;transform:translateX(-50%);padding:14px 28px;border-radius:10px;color:white;font-size:1rem;font-weight:600;z-index:99999;box-shadow:0 4px 20px rgba(0,0,0,0.5);max-width:90vw;text-align:center;background:linear-gradient(135deg,#3b82f6,#2563eb);`;
            toast.innerHTML = `⏳ 正在出价 <b>${bidAmount}</b>... <span id="bidCountdownNum" style="font-size:1.3em;">${totalSeconds}</span>秒`;
            document.body.appendChild(toast);
            let remaining = totalSeconds;
            bidCountdownTimer = setInterval(() => {
                remaining--;
                const numEl = document.getElementById('bidCountdownNum');
                if (numEl) numEl.textContent = remaining;
                if (remaining <= 0) clearInterval(bidCountdownTimer);
            }, 1000);
        }

        function updateBidCountdown(bidAmount) {
            const toast = document.getElementById('bidCountdownToast');
            if (toast) toast.innerHTML = `⏳ 正在出价 <b>${bidAmount}</b>... 查询中`;
        }

        function removeBidCountdown() {
            if (bidCountdownTimer) { clearInterval(bidCountdownTimer); bidCountdownTimer = null; }
            const existing = document.getElementById('bidCountdownToast');
            if (existing) existing.remove();
        }

        async function doBid(auctionId, fromDetail, customIncrement) {
            if (!currentChatRoom) return;
            if (bidLock) { showBidToast('正在处理中，请稍候', false); return; }
            bidLock = true;

            try {
                // 先清除本地缓存，确保获取最新数据
                const roomId = currentChatRoom || 'default';
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                
                await fetchChatRoomData();
                let room = getRoomData();
                if (!room) { bidLock = false; renderAuctionsList(); return; }
                let auction = room.auctions.find(a => a.id === auctionId);
                if (!auction) { showBidToast('拍卖不存在', false); renderAuctionsList(); bidLock = false; return; }
                if (auction.status === 'ended' || Date.now() >= auction.endTime) { showBidToast('拍卖已结束', false); renderAuctionsList(); renderChatMessages(); bidLock = false; return; }
                if (auction.creator === currentChatNick) { showBidToast('不能竞拍自己发布的拍卖', false); renderAuctionsList(); bidLock = false; return; }

                // 检查是否有人在出价（冷却期检查）
                const BID_COOLDOWN = 10000; // 10秒冷却期
                const lastBidLockTime = auction.bidLockTime || 0;
                const lastBidLockUser = auction.bidLockUser || '';
                
                if (lastBidLockTime > 0 && lastBidLockUser !== currentChatNick) {
                    const timeSinceLock = Date.now() - lastBidLockTime;
                    if (timeSinceLock < BID_COOLDOWN) {
                        const waitSec = Math.ceil((BID_COOLDOWN - timeSinceLock) / 1000);
                        showBidToast(`⏳ ${lastBidLockUser} 正在出价，请等待 ${waitSec} 秒`, false);
                        bidLock = false;
                        renderAuctionsList();
                        return;
                    }
                }

                // 设置出价锁
                auction.bidLockTime = Date.now();
                auction.bidLockUser = currentChatNick;
                await saveChatRoomData();

                const currentBid = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].amount : auction.startPrice;
                const currentBidder = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].bidder : '';

                const increment = customIncrement || auction.bidIncrement || 10;
                const myBid = currentBid + increment;

                // 等待时间（防止并发）
                const baseWait = 3000;
                const jitter = Math.floor(Math.random() * 1000);
                const totalWait = baseWait + jitter;
                const totalWaitSec = Math.ceil(totalWait / 1000);

                showBidCountdown(myBid, totalWaitSec);

                await new Promise(r => setTimeout(r, totalWait));

                removeBidCountdown();

                // 再次获取最新数据
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                await fetchChatRoomData();
                room = getRoomData();
                if (!room) { bidLock = false; renderAuctionsList(); return; }
                auction = room.auctions.find(a => a.id === auctionId);
                if (!auction) { showBidToast('拍卖不存在', false); renderAuctionsList(); bidLock = false; return; }
                if (auction.status === 'ended' || Date.now() >= auction.endTime) { showBidToast('拍卖已结束', false); renderAuctionsList(); renderChatMessages(); bidLock = false; return; }

                const latestBid = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].amount : auction.startPrice;
                const latestBidder = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].bidder : '';

                if (latestBidder === currentChatNick) {
                    showBidToast('你已经是最高出价者', false);
                    // 释放锁
                    auction.bidLockTime = 0;
                    auction.bidLockUser = '';
                    await saveChatRoomData();
                    bidLock = false;
                    renderAuctionsList();
                    return;
                }

                const actualBid = latestBid + increment;

                if (actualBid !== myBid) {
                    showBidToast(`价格已变化！当前 ${latestBid}(${latestBidder})，需出价 ${latestBid + increment}，请重新出价`, false);
                    // 释放锁
                    auction.bidLockTime = 0;
                    auction.bidLockUser = '';
                    await saveChatRoomData();
                    renderAuctionsList();
                    renderChatMessages();
                    bidLock = false;
                    return;
                }

                showBidToast(`正在出价 ${actualBid}...`, true);

                auction.bids.push({
                    bidder: currentChatNick,
                    amount: actualBid,
                    time: Date.now()
                });
                
                // 延时拍卖：每次出价延长30秒
                const EXTEND_TIME = 30 * 1000; // 30秒
                const now = Date.now();
                if (auction.endTime > now) {
                    auction.endTime += EXTEND_TIME;
                }
                
                // 释放出价锁
                auction.bidLockTime = 0;
                auction.bidLockUser = '';

                const quality = auction.quality || '';
                const profession = auction.profession || '';
                const bonusDmg = auction.bonusDmg || 0;
                const ignoreIce = auction.ignoreIce || 0;
                room.messages.push({
                    id: 'msg_' + Date.now(),
                    author: '系统',
                    content: `💰 ${currentChatNick} 对 #${auction.id} ${quality}·${profession}${bonusDmg > 0 ? ' 附加伤害+' + bonusDmg : ''}${ignoreIce > 0 ? ' 无视冰甲+' + ignoreIce : ''} 出价 ${actualBid}`,
                    time: Date.now()
                });

                await saveChatRoomData();

                showBidToast(`🎉 出价 ${actualBid} 成功！`, true);

                // 公告播报出价信息
                const bidRoomId = currentChatRoom || 'default';
                addAuctionBroadcast(`【拍卖行◆${bidRoomId}】${currentChatNick} 出价${actualBid} → ${quality}·${profession}${bonusDmg > 0 ? ' 附加+' + bonusDmg : ''}${ignoreIce > 0 ? ' 无视+' + ignoreIce : ''}`, bidRoomId);

                await fetchChatRoomData();
                if (fromDetail) closeAuctionDetail();
                renderAuctionsList();
                renderChatMessages();
            } catch (error) {
                showBidToast('出价失败: ' + error.message, false);
                renderAuctionsList();
                renderChatMessages();
            } finally {
                removeBidCountdown();
                bidLock = false;
            }
        }

        async function quickBid(auctionId, increment) {
            if (!currentChatRoom) return;
            const bidBtn = event.target.closest('button');
            if (bidBtn) {
                bidBtn.disabled = true;
                bidBtn.dataset.origText = bidBtn.textContent;
                bidBtn.textContent = '⏳';
            }
            await doBid(auctionId, false, increment);
            if (bidBtn) {
                bidBtn.disabled = false;
                bidBtn.textContent = bidBtn.dataset.origText || '+10';
            }
        }

        async function customQuickBid(auctionId) {
            if (!currentChatRoom) return;
            const inputEl = document.getElementById('quickBidInput_' + auctionId);
            const bidBtn = event.target.closest('button');
            if (!inputEl) return;
            
            const increment = parseInt(inputEl.value);
            if (!increment || increment < 51) {
                showBidToast('自定义出价需大于50', false);
                return;
            }
            
            if (bidBtn) {
                bidBtn.disabled = true;
                bidBtn.dataset.origText = bidBtn.textContent;
                bidBtn.textContent = '⏳';
            }
            await doBid(auctionId, false, increment);
            if (bidBtn) {
                bidBtn.disabled = false;
                bidBtn.textContent = bidBtn.dataset.origText || '出价';
            }
            inputEl.value = '';
        }

        async function placeBid(auctionId, increment) {
            if (!currentChatRoom) return;
            const bidBtn = event.target.closest('button');
            if (bidBtn) {
                bidBtn.disabled = true;
                bidBtn.dataset.origText = bidBtn.textContent;
                bidBtn.textContent = '⏳等待中...';
            }
            await doBid(auctionId, true, increment);
            if (bidBtn) {
                bidBtn.disabled = false;
                bidBtn.textContent = bidBtn.dataset.origText || '出价';
            }
        }

        async function customPlaceBid(auctionId) {
            if (!currentChatRoom) return;
            const inputEl = document.getElementById('detailBidInput');
            const bidBtn = event.target.closest('button');
            if (!inputEl) return;
            
            const increment = parseInt(inputEl.value);
            if (!increment || increment < 51) {
                showBidToast('自定义出价需大于50', false);
                return;
            }
            
            if (bidBtn) {
                bidBtn.disabled = true;
                bidBtn.dataset.origText = bidBtn.textContent;
                bidBtn.textContent = '⏳等待中...';
            }
            await doBid(auctionId, true, increment);
            if (bidBtn) {
                bidBtn.disabled = false;
                bidBtn.textContent = bidBtn.dataset.origText || '确认出价';
            }
            inputEl.value = '';
        }

        // 记录上次刷新时的拍卖数据快照，用于检测新出价/新上架
        let lastAuctionSnapshot = {};

        function startChatRefresh() {
            if (chatRefreshInterval) clearInterval(chatRefreshInterval);
            function getRefreshInterval() {
                const room = getRoomData();
                if (!room || !room.auctions) return 15000;
                const hasActive = room.auctions.some(a => a.status === 'active' && Date.now() < a.endTime);
                return hasActive ? 5000 : 15000;
            }
            function doRefresh() {
                if (!currentChatRoom) return;
                fetchChatRoomData().then(() => {
                    // 检测拍卖数据变化，播报新的出价和上架
                    try {
                        const room = getRoomData();
                        if (room && room.auctions) {
                            const roomId = currentChatRoom || 'default';
                            room.auctions.forEach(auction => {
                                const key = `${roomId}_${auction.id}`;
                                const lastSnap = lastAuctionSnapshot[key];
                                if (!lastSnap) {
                                    // 新上架的拍品（首次刷新时不播报，避免进入房间时大量播报）
                                    lastAuctionSnapshot[key] = {
                                        bidCount: auction.bids ? auction.bids.length : 0,
                                        lastBidTime: auction.bids && auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].time : 0
                                    };
                                } else {
                                    // 检测新出价
                                    const currentBidCount = auction.bids ? auction.bids.length : 0;
                                    if (currentBidCount > lastSnap.bidCount && auction.bids && auction.bids.length > 0) {
                                        const latestBid = auction.bids[auction.bids.length - 1];
                                        // 只播报不是自己的出价（自己的已在doBid中播报）
                                        if (latestBid.bidder !== currentChatNick && latestBid.time > lastSnap.lastBidTime) {
                                            const q = auction.quality || '';
                                            const p = auction.profession || '';
                                            const bd = auction.bonusDmg || 0;
                                            const ii = auction.ignoreIce || 0;
                                            addAuctionBroadcast(`【拍卖行◆${roomId}】${latestBid.bidder} 出价${latestBid.amount} → ${q}·${p}${bd > 0 ? ' 附加+' + bd : ''}${ii > 0 ? ' 无视+' + ii : ''}`, roomId);
                                        }
                                    }
                                    lastAuctionSnapshot[key] = {
                                        bidCount: currentBidCount,
                                        lastBidTime: auction.bids && auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].time : 0
                                    };
                                }
                            });
                        }
                    } catch (e) {
                        // 播报检测失败不影响主流程
                    }

                    renderChatMessages();
                    renderAuctionsList();
                    const newInterval = getRefreshInterval();
                    if (newInterval !== chatRefreshCurrentInterval) {
                        chatRefreshCurrentInterval = newInterval;
                        clearInterval(chatRefreshInterval);
                        chatRefreshInterval = setInterval(doRefresh, newInterval);
                    }
                }).catch(() => {});
            }
            chatRefreshCurrentInterval = getRefreshInterval();
            chatRefreshInterval = setInterval(doRefresh, chatRefreshCurrentInterval);
        }

        let chatRefreshCurrentInterval = 5000;

        async function manualRefreshAuctions() {
            if (!currentChatRoom) return;
            const btn = document.getElementById('manualRefreshBtn');
            if (!btn) return;
            
            // 视觉反馈：漏斗动画 + 禁用
            btn.innerHTML = '<span style="display:inline-block;animation:spin 0.8s linear infinite;">⏳</span>';
            btn.disabled = true;
            btn.style.opacity = '0.7';
            
            try {
                // 清除本地缓存，强制从服务器获取最新数据
                const roomId = currentChatRoom || 'default';
                localStorage.removeItem(`chatroom_gist_${roomId}`);
                
                await fetchChatRoomData();
                renderChatMessages();
                renderAuctionsList();
                showBidToast('✅ 刷新成功', true);
            } catch (e) {
                console.error('刷新失败:', e);
                showBidToast('❌ 刷新失败，请重试', false);
            } finally {
                // 恢复原状
                btn.innerHTML = '↻';
                btn.disabled = false;
                btn.style.opacity = '1';
            }
        }

        function startAuctionCountdown() {
            if (auctionCounterInterval) clearInterval(auctionCounterInterval);
            auctionCounterInterval = setInterval(() => {
                if (!currentChatRoom) return;
                const room = getRoomData();
                if (!room || !room.auctions) return;
                const now = Date.now();
                let needRender = false;
                room.auctions.forEach(auction => {
                    if (auction.status === 'active' && now >= auction.endTime) {
                        auction.status = 'ended';
                        needRender = true;
                        
                        // 标记图片为已结束
                        if (auction.image) {
                            markImageAsEnded(auction.id).catch(() => {});
                        }
                        
                        // 记录成交信息到历史记录
                        if (!room.auctionHistory) room.auctionHistory = [];
                        const currentBid = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].amount : auction.startPrice;
                        const winner = auction.bids.length > 0 ? auction.bids[auction.bids.length - 1].bidder : '无';
                        const finalRecord = {
                            auctionId: auction.id,
                            creator: auction.creator,
                            winner: winner,
                            quality: auction.quality,
                            profession: auction.profession,
                            startPrice: auction.startPrice,
                            finalPrice: currentBid,
                            bonusDmg: auction.bonusDmg || 0,
                            ignoreIce: auction.ignoreIce || 0,
                            image: auction.image || '',
                            endTime: auction.endTime,
                            roomId: currentChatRoom,
                            recordTime: now
                        };
                        room.auctionHistory.push(finalRecord);
                    }
                });
                if (needRender) {
                    saveChatRoomData().catch(() => {});
                    renderAuctionsList();
                }
                document.querySelectorAll('[data-auction-id]').forEach(el => {
                    const auction = room.auctions.find(a => a.id === el.dataset.auctionId);
                    if (auction && auction.status === 'active') {
                        const remaining = Math.max(0, auction.endTime - now);
                        const mins = Math.floor(remaining / 60000);
                        const secs = Math.floor((remaining % 60000) / 1000);
                        el.textContent = `⏳ ${mins}分${secs}秒`;
                    }
                });
            }, 1000);
        }

        function escapeHtml(text) {
            if (!text) return '';
            const s = String(text);
            return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
        }

        const chatRoomEntryModal = document.getElementById('chatRoomEntryModal');
        if (chatRoomEntryModal) {
            chatRoomEntryModal.addEventListener('click', (e) => {
                if (e.target === e.currentTarget) closeChatRoomEntry();
            });
        }

        const auctionPostModal = document.getElementById('auctionPostModal');
        if (auctionPostModal) {
            auctionPostModal.addEventListener('click', (e) => {
                if (e.target === e.currentTarget) closeAuctionPostModal();
            });
        }

        const auctionDetailModal = document.getElementById('auctionDetailModal');
        if (auctionDetailModal) {
            auctionDetailModal.addEventListener('click', (e) => {
                if (e.target === e.currentTarget) closeAuctionDetail();
            });
        }

        function showRefImageList() {
            const content = document.getElementById('referencePanelContent');
            content.innerHTML = `
                <div id="referenceImagesGrid" style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;"></div>
                <div style="margin-top:10px;">
                    <input type="file" id="refImageInput" accept="image/*" style="display:none;" onchange="handleRefImageUpload(this)">
                    <button onclick="document.getElementById('refImageInput').click()" style="background:linear-gradient(135deg,#9c27b0,#7b1fa2);color:white;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-size:0.85rem;width:100%;">📤 上传参考图片</button>
                </div>
            `;
            renderReferenceImages();
        }

        // 打开「帮助」页面（兼容 Tauri APP 与浏览器）
        function openHelpPage() {
            const helpUrl = 'https://gyq-svip.github.io/tfjl-web/help.html';
            // Tauri APP 环境：webview 禁止 window.open 弹新窗口，改为当前窗口直接跳转
            // help.html 自带「← 返回助手」按钮可回到主界面
            if (window.__TAURI__) {
                window.location.href = helpUrl;
                return;
            }
            // 浏览器环境：新标签页打开，保留主页面
            window.open(helpUrl, '_blank');
        }

        // 帮助模态框
        function showHelpModal() {
            const modal = document.createElement('div');
            modal.id = 'helpModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.85);z-index:10000;display:flex;align-items:center;justify-content:center;padding:20px;';
            
            // 使用动态配置
            const wechat = currentConfig.wechat || 'GYQSVIP';
            const game = currentConfig.game || '九区-龙行';
            const notice = currentConfig.notice || '';
            
            let noticeHtml = '';
            if (notice) {
                noticeHtml = `<p style="margin:10px 0 0 0;font-size:1rem;color:#4fc3f7;">${notice}</p>`;
            }
            
            modal.innerHTML = `
                <div style="background:#1a1a2e;border:2px solid rgba(255,215,0,0.5);border-radius:16px;padding:30px;max-width:700px;width:100%;max-height:85vh;overflow-y:auto;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
                        <h2 style="margin:0;color:#ffd700;">❓ 塔防精灵阵容归档使用帮助</h2>
                        <span onclick="closeHelpModal()" style="cursor:pointer;color:#f44336;font-size:2rem;line-height:1;">×</span>
                    </div>

                    <!-- 功能介绍 -->
                    <div style="margin-bottom:25px;">
                        <h3 style="color:#4fc3f7;margin-bottom:10px;border-left:3px solid #4fc3f7;padding-left:10px;">📖 功能介绍</h3>
                        <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:15px;font-size:0.9rem;line-height:1.8;">
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">📁 项目管理</strong> - 脚本分类存储，便于日后查找。数据存储在本地浏览器缓存中，支持项目中存放脚本文件、图片、阵容站位、皮肤融合，还有记事本可备注战车及注意事项，保存后均跟随单个项目</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">📝 记事本</strong> - 记录阵容思路、心得笔记，保存后跟随项目</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">📄 脚本文件</strong> - 支持脚本解析到手牌，方便调整站位一目了然；支持拖拽排序；支持分享到需求墙，所有人均可查看、下载和直接导入使用</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">🔍 脚本解析与生成</strong> - 支持解析文本到手牌，自动生成活动和隐藏脚本（带时间轴），建议生成后手动微调效果更佳</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ff9800;">🏰 副本脚本</strong> - 已支持蛇女、雷精灵、天使、火炮、虎弓、后羿等阵容的自动生成，后续遇到新阵容会持续完善</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">🖼️ 参考图片</strong> - 上传、预览阵容参考图，可拖动调整大小</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">🏪 拍卖行</strong> - 闲置物品自由上架、交换、求购，入口在右上角需求墙小喇叭旁边，完全免费！纯玩！</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">📢 需求墙</strong> - 发布需求、分享脚本、互动交流</p>
                            <p style="margin:0 0 10px 0;"><strong style="color:#ffd700;">💾 备份恢复</strong> - 全部数据或单个项目备份/恢复/分享</p>
                            
                            <p style="margin:0;"><strong style="color:#ffd700;">⭐ 收藏功能</strong> - 右键卡牌添加到常用收藏</p>
                        </div>
                    </div>

                    <!-- 使用教程 -->
                    <div style="margin-bottom:25px;">
                        <h3 style="color:#ba68c8;margin-bottom:10px;border-left:3px solid #ba68c8;padding-left:10px;">📚 使用教程</h3>
                        <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:15px;font-size:0.9rem;line-height:1.8;">
                            <p style="margin:0 0 8px 0;"><strong style="color:#4fc3f7;">第一步：</strong>选择10张卡牌构成手牌</p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 点击卡牌添加到"我的手牌"或"队友手牌"</p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 右键点击卡牌可收藏到常用卡</p>
                            <p style="margin:0 0 15px 0;"><strong style="color:#4fc3f7;">第二步：</strong>拖动卡牌到战斗槽</p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 点击手牌中的卡牌自动上到空槽</p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 工程卡只能上到最上方工程槽</p>
                            <p style="margin:0 0 15px 0;padding-left:20px;">• 右键点击战斗槽卡牌可下阵</p>
                            <p style="margin:0 0 8px 0;"><strong style="color:#4fc3f7;">第三步：</strong>保存阵容</p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 点击右上角💾保存按钮</p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 选择分类并输入项目名称</p>
                            <p style="margin:0 0 8px 0;"><strong style="color:#4fc3f7;">卡牌等级：</strong></p>
                            <p style="margin:0 0 8px 0;padding-left:20px;">• 点击卡牌上的等级数字可修改等级</p>
                            <p style="margin:0 0 15px 0;padding-left:20px;">• 队友卡等级独立保存，不影响我的卡等级</p>
                            <p style="margin:0 0 8px 0;"><strong style="color:#4fc3f7;">备份恢复：</strong></p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">• 点击右上角≡菜单按钮</p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">• 📋全部数据：备份/恢复所有项目</p>
                            <p style="margin:0 0 15px 0;padding-left:20px;">• 📁单个项目：备份/恢复当前项目</p>
                        </div>
                    </div>

                    <!-- 需求墙 -->
                    <div style="margin-bottom:25px;">
                        <h3 style="color:#ff9800;margin-bottom:10px;border-left:3px solid #ff9800;padding-left:10px;">📢 需求墙</h3>
                        <div style="background:rgba(255,152,0,0.1);border-radius:8px;padding:15px;font-size:0.9rem;line-height:1.8;">
                            <p style="margin:0 0 10px 0;"><strong style="color:#4fc3f7;">功能说明：</strong></p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">✓ 发布需求或分享脚本</p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">✓ 上传脚本文件（最大10MB）</p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">✓ 消息默认永久保存，可选限时删除</p>
                            <p style="margin:0 0 15px 0;padding-left:20px;">✓ 支持拖动窗口位置</p>
                            <p style="margin:0;"><strong style="color:#ffd700;">提示：</strong>点击左上角📢按钮打开需求墙</p>
                        </div>
                    </div>

                    <!-- 隐私说明 -->
                    <div style="margin-bottom:25px;">
                        <h3 style="color:#4caf50;margin-bottom:10px;border-left:3px solid #4caf50;padding-left:10px;">🔒 隐私保护</h3>
                        <div style="background:rgba(76,175,80,0.1);border-radius:8px;padding:15px;font-size:0.9rem;line-height:1.8;">
                            <p style="margin:0 0 5px 0;padding-left:20px;">✓ 所有数据仅存储在您的浏览器本地</p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">✓ 昵称仅为方便交流，无需真实信息</p>
                            <p style="margin:0 0 5px 0;padding-left:20px;">✓ 访问统计仅记录访问次数</p>
                            <p style="margin:0;padding-left:20px;">✓ 您可随时清除本地数据</p>
                        </div>
                    </div>

                    <!-- 联系方式 -->
                    <div style="margin-bottom:25px;">
                        <h3 style="color:#4ecdc4;margin-bottom:10px;border-left:3px solid #4ecdc4;padding-left:10px;">💡 意见反馈</h3>
                        <div style="background:rgba(78,205,196,0.1);border:1px solid rgba(78,205,196,0.3);border-radius:8px;padding:15px;text-align:center;font-size:0.9rem;line-height:1.8;">
                            <p style="margin:0 0 10px 0;color:rgba(255,255,255,0.85);">有好的需求、想法，欢迎在需求墙（右上角小喇叭）留言！</p>
                        </div>
                    </div>

                    <!-- 联系方式 -->
                    <div>
                        <h3 style="color:#ffd700;margin-bottom:10px;border-left:3px solid #ffd700;padding-left:10px;">📞 问题反馈</h3>
                        <div style="background:rgba(255,215,0,0.1);border:1px solid rgba(255,215,0,0.3);border-radius:8px;padding:20px;text-align:center;">
                            <p style="margin:10px 0 0 0;font-size:1.5rem;color:#ffd700;font-weight:bold;">微信:${wechat}</p>
                            <p style="margin:10px 0 0 0;font-size:1.5rem;color:#ffd700;font-weight:bold;">游戏:${game}</p>
                            ${noticeHtml}
                        </div>
                    </div>

                    <div style="margin-top:25px;text-align:center;">
                        <button onclick="closeHelpModal()" style="background:linear-gradient(135deg,#666,#444);color:white;border:none;padding:12px 30px;border-radius:8px;cursor:pointer;font-size:1rem;">关闭</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.addEventListener('click', function(e) {
                if (e.target === modal) closeHelpModal();
            });
        }

        function closeHelpModal() {
            const modal = document.getElementById('helpModal');
            if (modal) modal.remove();
        }

        // ===== 🖱 鼠标悬浮提示【总开关】（2026-09-21）=====
        // 需求：提示框挡视线时能一键关掉（与「显示融合」同款开关，勾选/取消立即生效、会记住）。
        // 关掉后：全站不再弹 data-tip 提示框（原生 title 的迁移照旧保留数据，只是不显示），鼠标悬停完全干净。
        let tfjlHoverTipsEnabled = true;
        try { tfjlHoverTipsEnabled = (localStorage.getItem('tfjl_hover_tips') !== '0'); } catch (e) {}
        window.tfjlHoverTipsEnabled = tfjlHoverTipsEnabled;
        function toggleHoverTips(on) {
            tfjlHoverTipsEnabled = !!on;
            window.tfjlHoverTipsEnabled = tfjlHoverTipsEnabled;
            try { localStorage.setItem('tfjl_hover_tips', tfjlHoverTipsEnabled ? '1' : '0'); } catch (e) {}
            // 立即生效：把当前正在显示的提示框、以及"正在计时等待弹"的一起清掉
            try { if (typeof window.__tfjlResetHoverTip === 'function') window.__tfjlResetHoverTip(); } catch (e) {}
            try { document.querySelectorAll('.tfjl-tooltip').forEach(function (t) { t.classList.remove('show'); }); } catch (e) {}
            // 两个入口（页面顶部 + 游戏监控面板）状态互相同步
            try {
                ['hoverTipToggle', 'gmImTipToggle'].forEach(function (id) {
                    const el = document.getElementById(id);
                    if (el) el.checked = tfjlHoverTipsEnabled;
                });
            } catch (e) {}
            try { if (typeof showToast === 'function') showToast(tfjlHoverTipsEnabled ? '🖱 已开启悬浮提示' : '🖱 已关闭悬浮提示（悬停不再弹说明框）', 'info'); } catch (e) {}
        }
        // 供其它面板调用：把勾选框同步成当前状态
        window.syncHoverTipToggle = function (id) {
            try { const el = document.getElementById(id || 'hoverTipToggle'); if (el) el.checked = tfjlHoverTipsEnabled; } catch (e) {}
        };
        window.toggleHoverTips = toggleHoverTips;
        // 初始化勾选框状态（默认开）
        try { const _ht = document.getElementById('hoverTipToggle'); if (_ht) _ht.checked = tfjlHoverTipsEnabled; } catch (e) {}

        // ===== 🌐 断网恢复（2026-09-22）=====
        // 用户反馈：从没网切回有网后"网络不会恢复"——之前失败的云请求（公告/云数据/皮肤）不会自动重试。
        // 现在首页全量缓存优先、刷新≈秒开 → online 事件时提示并自动刷新一次即可完全恢复；offline 时提示本地功能不受影响。
        let _tfjlWasOffline = false;
        try { _tfjlWasOffline = (navigator.onLine === false); } catch (e) {}   // 开屏就处于离线的情况也算
        window.addEventListener('offline', function () {
            _tfjlWasOffline = true;
            try { if (typeof showToast === 'function') showToast('📴 网络已断开：本地功能不受影响，云功能暂时不可用', 'info'); } catch (e) {}
        });
        window.addEventListener('online', function () {
            if (!_tfjlWasOffline) return;   // 正常开机联网不折腾（只有"断过网"才自动刷新）
            _tfjlWasOffline = false;
            try { if (typeof showToast === 'function') showToast('🌐 网络已恢复，正在刷新以同步云数据…', 'info'); } catch (e) {}
            setTimeout(function () { try { location.reload(); } catch (e) {} }, 1200);
        });

        // ===== 🖲 「本地/共享」下拉支持鼠标滚轮切换（2026-09-22 用户要求）=====
        // 悬停在 #projectScopeSelector 上滚动即切换本地↔共享（preventDefault 避免连带着滚动页面）。
        (function bindScopeWheel() {
            var sel = document.getElementById('projectScopeSelector');
            if (!sel || sel.__tfjlWheelBound) return;
            sel.__tfjlWheelBound = 1;
            sel.addEventListener('wheel', function (e) {
                e.preventDefault();
                var n = sel.options.length, i = sel.selectedIndex;
                var ni = Math.max(0, Math.min(n - 1, i + (e.deltaY > 0 ? 1 : -1)));
                if (ni !== i) {
                    sel.selectedIndex = ni;
                    try { if (typeof handleProjectScopeChange === 'function') handleProjectScopeChange(); } catch (e2) {}
                }
            }, { passive: false });
        })();

        // ===== 悬浮提示 tooltip（读取 data-tip） =====
        (function initTooltips() {
            // 🖱 2026-09-21 用户要求：不再"碰到就弹"，改成**悬停满 1 秒才弹**（鼠标路过/快速划过去不弹）。
            //   想临时改时长：控制台执行 localStorage.tfjl_tip_delay_ms = 500（毫秒，0~5000）后刷新即可。
            let TIP_DELAY = 1000;
            try { const _d = parseInt(localStorage.getItem('tfjl_tip_delay_ms'), 10); if (_d >= 0 && _d <= 5000) TIP_DELAY = _d; } catch (e) {}
            let tipEl = null;
            let _curEl = null;        // 当前已弹出提示的元素
            let _pendEl = null;       // 正在计时、还没到 1 秒的元素
            let _tipTimer = null;
            function cancelTipTimer() { if (_tipTimer) { try { clearTimeout(_tipTimer); } catch (e) {} _tipTimer = null; } }
            function getTip() {
                if (!tipEl) {
                    tipEl = document.createElement('div');
                    tipEl.className = 'tfjl-tooltip';
                    tipEl.setAttribute('role', 'tooltip');
                    document.body.appendChild(tipEl);
                }
                return tipEl;
            }
            function showTip(el) {
                if (!tfjlHoverTipsEnabled) return;   // 🖱 总开关关掉 → 一律不弹
                const text = el.getAttribute('data-tip');
                if (!text) return;
                const tip = getTip();
                tip.textContent = text;
                const r = el.getBoundingClientRect();
                const tw = tip.offsetWidth || 240;
                const th = tip.offsetHeight || 50;
                let pos = 'bottom';
                let left = r.left;
                let top = r.bottom + 8;
                if (top + th > window.innerHeight - 8) { pos = 'top'; top = r.top - th - 8; }
                left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
                tip.style.left = left + 'px';
                tip.style.top = top + 'px';
                tip.setAttribute('data-pos', pos);
                tip.classList.add('show');
            }
            function hideTip() { if (tipEl) tipEl.classList.remove('show'); _curEl = null; }
            function findTipEl(e) {
                // WebView2 下 e.target 命中偶发不准，优先用元素命中测试取真实顶层元素
                let el = null;
                try {
                    if (typeof e.clientX === 'number' && typeof e.clientY === 'number') {
                        const hit = document.elementFromPoint(e.clientX, e.clientY);
                        if (hit && hit.closest) el = hit.closest('[data-tip]');
                    }
                } catch (e2) {}
                if (!el && e.target && e.target.closest) el = e.target.closest('[data-tip]');
                return el;
            }
            function onMove(e) {
                if (!tfjlHoverTipsEnabled) { cancelTipTimer(); _pendEl = null; if (_curEl) hideTip(); return; }   // 🖱 关掉后立刻收起、不再弹
                const el = findTipEl(e);
                if (!el) {
                    // 离开任何提示元素 → 取消计时 + 收起已显示的
                    cancelTipTimer(); _pendEl = null;
                    if (_curEl) hideTip();
                    return;
                }
                if (el === _curEl) return;         // 已经显示着，保持不动
                if (el === _pendEl) return;        // 已经在等这 1 秒，别重置计时
                // 换到新元素：先把旧的收掉，再重新计时 1 秒（鼠标路过不弹）
                cancelTipTimer();
                if (_curEl) hideTip();
                _pendEl = el;
                _tipTimer = setTimeout(function () {
                    _tipTimer = null;
                    if (_pendEl !== el) return;                       // 期间已经划走
                    if (!tfjlHoverTipsEnabled) return;                // 期间被关掉了
                    _curEl = el; showTip(el);
                }, TIP_DELAY);
            }
            // 立即收起（滚动/移出/失焦）：连计时一起取消
            function hideNow() { cancelTipTimer(); _pendEl = null; hideTip(); }
            // 供总开关调用：开关切换时把"计时中的等待"也一起清掉（否则关一下再开，同一元素要重新悬停才弹）
            window.__tfjlResetHoverTip = hideNow;
            // 多事件源兜底：WebView2 对不同指针事件的派发不稳定，pointermove/mousemove
            // 持续检测 + mouseover/pointerover 补一组，任一触发即可开始计时。
            document.addEventListener('pointermove', onMove, { passive: true });
            document.addEventListener('mousemove', onMove, { passive: true });
            document.addEventListener('mouseover', onMove, { passive: true });
            document.addEventListener('pointerover', onMove, { passive: true });
            window.addEventListener('scroll', hideNow, true);
            document.addEventListener('pointerleave', hideNow);
            window.addEventListener('blur', hideNow);

            // 🔴 2026-08-30 统一悬停提示：把所有原生 title 迁移为自定义 data-tip 提示框，
            //    避免"系统原生灰底小提示 + 自定义提示框"两套并存/样式不一致。
            //    迁移 = 复制文本到 data-tip（已有 data-tip 的优先，不覆盖）+ 移除原生 title（不再弹原生样式）。
            //    含动态创建的节点（MutationObserver 持续迁移），JS 各处 title="xxx" 写法无需逐个改。
            function migrateTitle(root) {
                try {
                    const els = (root || document).querySelectorAll('[title]');
                    for (let i = 0; i < els.length; i++) {
                        const el = els[i];
                        const t = el.getAttribute('title');
                        if (!t) { el.removeAttribute('title'); continue; }
                        if (!el.getAttribute('data-tip')) { try { el.setAttribute('data-tip', t); } catch (e2) {} }
                        el.removeAttribute('title');
                    }
                } catch (e) {}
            }
            migrateTitle(document);
            let _migTimer = null;
            try {
                const mo = new MutationObserver(function () {
                    // 批量迁移去抖：一帧内的多次 DOM 变更只跑一遍
                    if (_migTimer) return;
                    _migTimer = setTimeout(function () { _migTimer = null; migrateTitle(document); }, 60);
                });
                // childList：动态插入的节点带 title；attributes+title：JS 里 xxx.title='..' 的属性赋值。
                // （迁移移除 title 也会触发一次观察，但去抖后已无 title 可迁，自然停止，不构成死循环）
                mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
            } catch (e) {}
        })();





        // 记事本面板切换
        function toggleNotepadPanel() {
            const panel = document.getElementById('notepadPanel');
            panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
            if (panel.style.display === 'block') { if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('记事本'); }
        }

        // 脚本文件面板切换
        function toggleTxtFilesPanel() {
            const panel = document.getElementById('txtFilesPanel');
            panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
            if (panel.style.display === 'block') {
                if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('脚本管理');
                // 默认显示「脚本文件」tab（直接看到当前项目的脚本列表）
                switchTxtPanelTab('files');
                applyTxtPanelTipBar();
            }
        }

        // 脚本面板顶部「悬停看说明」提示条：点 × 后永久隐藏（localStorage 记住）
        const TXT_TIP_BAR_KEY = 'tdjl_txtPanelTipHidden';
        function applyTxtPanelTipBar() {
            const bar = document.getElementById('txtPanelTipBar');
            if (!bar) return;
            const hidden = localStorage.getItem(TXT_TIP_BAR_KEY) === '1';
            bar.style.display = hidden ? 'none' : 'flex';
            // 提示条占约 26px，隐藏后把内容区高度还回去
            const h = hidden ? 'calc(100% - 90px)' : 'calc(100% - 116px)';
            const p = document.getElementById('txtTabParser');
            const f = document.getElementById('txtTabFiles');
            if (p) p.style.height = h;
            if (f) f.style.height = h;
        }
        function dismissTxtPanelTip() {
            localStorage.setItem(TXT_TIP_BAR_KEY, '1');
            applyTxtPanelTipBar();
            showToast('已隐藏提示条，悬停按钮仍会显示说明');
        }

        // 文本解析面板切换（已集成到脚本文件面板的tab中）
        function toggleTextParserPanel() {
            const panel = document.getElementById('txtFilesPanel');
            panel.style.display = 'block';
            switchTxtPanelTab('parser');
            applyTxtPanelTipBar();
        }

        // 脚本文件面板Tab切换
        function switchTxtPanelTab(tab) {
            const filesTab = document.getElementById('txtTabFiles');
            const parserTab = document.getElementById('txtTabParser');
            const filesBtn = document.getElementById('txtTabBtn');
            const parserBtn = document.getElementById('parserTabBtn');

            if (tab === 'files') {
                filesTab.style.display = 'flex';
                parserTab.style.display = 'none';
                filesBtn.style.background = 'rgba(76,175,80,0.3)';
                filesBtn.style.color = '#fff';
                filesBtn.style.fontWeight = 'bold';
                filesBtn.style.borderBottom = '2px solid #4caf50';
                parserBtn.style.background = 'transparent';
                parserBtn.style.color = 'rgba(255,255,255,0.5)';
                parserBtn.style.fontWeight = 'normal';
                parserBtn.style.borderBottom = 'none';
                // 恢复布局偏好
                if (typeof initScriptLayout === 'function') initScriptLayout();
                // 自动静默扫描并刷新列表（setTimeout 确保浏览器先绘制标签切换 UI，再渲染列表）
                if (window.silentScanFiles) { window.silentScanFiles().then(() => { setTimeout(() => { renderScriptFileCategoryFilter(); if (typeof filterTxtFilesList === 'function') filterTxtFilesList(); }, 0); }); }
                else { renderScriptFileCategoryFilter(); }
                // 🔴 2026-09-18 A/B 对比入口（幂等注入到搜索框旁）
                try {
                    const si = document.getElementById('txtFileSearchInput');
                    if (si && !document.getElementById('scriptCompareBtn')) {
                        const btn = document.createElement('button');
                        btn.id = 'scriptCompareBtn';
                        btn.textContent = '🅰️🅱️ 对比';
                        btn.setAttribute('data-tip', 'A/B 脚本对比：按每行第一个逗号前的键同步定位，点行互相跳转+同底色高亮，支持行编辑与换卡自动同步到 B');
                        btn.style.cssText = 'margin-left:6px;padding:6px 10px;border-radius:6px;border:1px solid rgba(206,147,216,0.5);background:rgba(156,80,221,0.2);color:#e1bee7;font-size:0.75rem;cursor:pointer;white-space:nowrap;';
                        btn.onclick = function () { openScriptCompare(); };
                        si.parentElement.appendChild(btn);
                    }
                } catch (e) {}
            } else {
                filesTab.style.display = 'none';
                parserTab.style.display = 'flex';
                parserBtn.style.background = 'rgba(0,188,212,0.3)';
                parserBtn.style.color = '#fff';
                parserBtn.style.fontWeight = 'bold';
                parserBtn.style.borderBottom = '2px solid #00bcd4';
                // 切到解析tab时触发减伤计算
                setTimeout(() => updateRealTimeDamageReduction(), 100);
                filesBtn.style.background = 'transparent';
                filesBtn.style.color = 'rgba(255,255,255,0.5)';
                filesBtn.style.fontWeight = 'normal';
                filesBtn.style.borderBottom = 'none';
            }
        }

        // ==================== 🅰️🅱️ 脚本 A/B 同步对比（2026-09-18） ====================
        // 场景：两边换卡/互换——A 里某波换了卡，要在 B 的同一波做对应修改。
        // 规则：每行「第一个逗号前的文字/数字」= 键（如 "120" / "暗月雷神1号球同色"），键相同 = 同一波。
        // 点一行 → 两侧同键行互相滚动定位 + 同底色高亮；支持行编辑；🤖 自动把 A 行相对打开时的
        // 改动（换掉的卡名 → 换上的卡名）按序替换到 B 行（确定性规则替换，非 AI）。
        function _cmpKey(line) {
            const t = String(line || '').trim();
            if (!t) return null;
            const k = t.split(/[,，]/)[0].trim();
            return k || null;
        }
        // 多重集差：a0 有而 a 没有的 token（被换掉的），a 有而 a0 没有的（换上的）
        function _cmpTokenDiff(a0, a) {
            const cnt0 = {}, cntA = {};
            a0.forEach(t => { cnt0[t] = (cnt0[t] || 0) + 1; });
            a.forEach(t => { cntA[t] = (cntA[t] || 0) + 1; });
            const removed = [], added = [];
            Object.keys(cnt0).forEach(t => { const d = cnt0[t] - (cntA[t] || 0); for (let i = 0; i < d; i++) removed.push(t); });
            Object.keys(cntA).forEach(t => { const d = cntA[t] - (cnt0[t] || 0); for (let i = 0; i < d; i++) added.push(t); });
            return { removed, added };
        }
        function _cmpTokenize(line) {
            return String(line || '').split(/[,，]/).map(t => t.trim()).filter(t => t !== '');
        }
        let _cmpState = null;

        function openScriptCompare() {
            if (!Array.isArray(txtFiles) || txtFiles.length < 1) { if (typeof showToast === 'function') showToast('没有脚本文件，先在脚本面板新建/导入', 'error'); return; }
            if (document.getElementById('scriptCompareModal')) return;
            if (window.trackFeature) window.trackFeature('脚本A/B对比');
            const names = txtFiles.map((f, i) => '<option value="' + i + '">' + (f.name || ('脚本' + (i + 1))) + '</option>').join('');
            const modal = document.createElement('div');
            modal.id = 'scriptCompareModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(4,4,12,0.985);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);z-index:310000;display:flex;flex-direction:column;padding:10px;box-sizing:border-box;';
            modal.innerHTML =
                '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
                  '<span style="color:#ffd700;font-weight:bold;">🅰️🅱️ 脚本 A/B 同步对比</span>' +
                  '<span style="color:#e1bee7;font-size:0.78rem;">A</span><select id="cmpSelA" style="background:#2a2a4a;color:#fff;border:1px solid rgba(255,215,0,0.35);border-radius:6px;padding:5px 8px;font-size:0.78rem;cursor:pointer;">' + names + '</select>' +
                  '<button id="cmpSwapAB" style="background:rgba(255,255,255,0.1);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:6px;padding:5px 8px;font-size:0.72rem;cursor:pointer;">🔁 交换A/B</button>' +
                  '<span style="color:#e1bee7;font-size:0.78rem;">B</span><select id="cmpSelB" style="background:#2a2a4a;color:#fff;border:1px solid rgba(255,215,0,0.35);border-radius:6px;padding:5px 8px;font-size:0.78rem;cursor:pointer;">' + names + '</select>' +
                  '<span style="flex:1;"></span>' +
                  '<button id="cmpSaveA" style="background:linear-gradient(135deg,#4fc3f7,#0288d1);color:#fff;border:none;border-radius:8px;padding:7px 12px;font-size:0.76rem;cursor:pointer;font-weight:bold;">💾 保存A</button>' +
                  '<button id="cmpSaveB" style="background:linear-gradient(135deg,#ce93d8,#7b1fa2);color:#fff;border:none;border-radius:8px;padding:7px 12px;font-size:0.76rem;cursor:pointer;font-weight:bold;">💾 保存B</button>' +
                  '<button id="cmpClose" style="background:rgba(244,67,54,0.8);color:#fff;border:none;border-radius:8px;padding:7px 12px;font-size:0.76rem;cursor:pointer;">✕ 关闭</button>' +
                '</div>' +
                '<div style="color:rgba(255,255,255,0.45);font-size:0.7rem;margin-bottom:6px;">规则：每行「第一个逗号前」的文字/数字 = 键，键相同 = 同一波。点任意一行 → 对侧同键行滚动定位并<b style="color:#ffd700;">同底色高亮</b>；双击行可直接编辑；换卡后在配对操作条点「🤖 同步A的改动到B」自动替换对应对面的卡名。</div>' +
                '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;background:rgba(156,80,221,0.1);border:1px solid rgba(206,147,216,0.35);border-radius:10px;padding:7px 10px;">' +
                  '<span style="color:#e1bee7;font-size:0.78rem;font-weight:bold;">🔀 全局卡名互换（所有波数一起换）</span>' +
                  '<span style="color:#4fc3f7;font-size:0.74rem;">A方卡名</span>' +
                  '<input id="cmpSwapX" placeholder="如：天使" style="width:110px;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(79,195,247,0.45);border-radius:6px;padding:5px 8px;font-size:0.78rem;outline:none;">' +
                  '<span style="color:#ce93d8;font-size:0.8rem;">↔</span>' +
                  '<span style="color:#ce93d8;font-size:0.74rem;">B方卡名</span>' +
                  '<input id="cmpSwapY" placeholder="如：水灵" style="width:110px;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(206,147,216,0.45);border-radius:6px;padding:5px 8px;font-size:0.78rem;outline:none;">' +
                  '<button id="cmpSwapPreview" style="background:rgba(255,255,255,0.1);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:6px;padding:5px 10px;font-size:0.74rem;cursor:pointer;">👁 预览</button>' +
                  '<button id="cmpSwapApply" style="background:linear-gradient(135deg,#ce93d8,#7b1fa2);color:#fff;border:none;border-radius:6px;padding:5px 12px;font-size:0.74rem;cursor:pointer;font-weight:bold;">✅ 执行互换</button>' +
                  '<span id="cmpSwapInfo" style="color:rgba(255,255,255,0.55);font-size:0.72rem;"></span>' +
                  '<div style="width:100%;color:rgba(255,255,255,0.4);font-size:0.68rem;">说明：把 A 里所有「A方卡名」换成 B 的卡、B 里所有「B方卡名」换成 A 的卡（含 169/158 等不同行、上/下/满/1级 等后缀一起替换）；改完检查无误再点 💾保存A / 💾保存B。</div>' +
                '</div>' +
                '<div style="flex:1;display:flex;gap:8px;min-height:0;">' +
                  '<div style="flex:1;display:flex;flex-direction:column;min-width:0;border:1px solid rgba(79,195,247,0.4);border-radius:10px;overflow:hidden;">' +
                    '<div id="cmpTitleA" style="padding:6px 10px;background:rgba(79,195,247,0.12);color:#4fc3f7;font-size:0.78rem;font-weight:bold;">A</div>' +
                    '<div id="cmpColA" style="flex:1;overflow:auto;font-family:monospace;font-size:0.76rem;line-height:1.5;"></div>' +
                  '</div>' +
                  '<div style="flex:1;display:flex;flex-direction:column;min-width:0;border:1px solid rgba(206,147,216,0.4);border-radius:10px;overflow:hidden;">' +
                    '<div id="cmpTitleB" style="padding:6px 10px;background:rgba(206,147,216,0.12);color:#ce93d8;font-size:0.78rem;font-weight:bold;">B</div>' +
                    '<div id="cmpColB" style="flex:1;overflow:auto;font-family:monospace;font-size:0.76rem;line-height:1.5;"></div>' +
                  '</div>' +
                '</div>' +
                '<div id="cmpActionBar" style="display:none;margin-top:8px;background:rgba(20,20,40,0.92);border:1px solid rgba(255,215,0,0.35);border-radius:10px;padding:8px 12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                  '<span id="cmpPairInfo" style="color:#ffd700;font-size:0.78rem;"></span>' +
                  '<span style="flex:1;"></span>' +
                  '<button id="cmpEditA" style="background:rgba(79,195,247,0.2);color:#4fc3f7;border:1px solid rgba(79,195,247,0.5);border-radius:6px;padding:5px 10px;font-size:0.74rem;cursor:pointer;">✏️ 编辑A行</button>' +
                  '<button id="cmpEditB" style="background:rgba(206,147,216,0.2);color:#ce93d8;border:1px solid rgba(206,147,216,0.5);border-radius:6px;padding:5px 10px;font-size:0.74rem;cursor:pointer;">✏️ 编辑B行</button>' +
                  '<button id="cmpCopyA2B" style="background:rgba(255,255,255,0.1);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:6px;padding:5px 10px;font-size:0.74rem;cursor:pointer;">📋 用A行覆盖B行</button>' +
                  '<button id="cmpAutoSync" style="background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;border-radius:6px;padding:5px 12px;font-size:0.74rem;cursor:pointer;font-weight:bold;">🤖 同步A的改动到B</button>' +
                '</div>';
            document.body.appendChild(modal);
            modal.querySelector('#cmpClose').onclick = function () { modal.remove(); _cmpState = null; };
            modal.querySelector('#cmpSelA').onchange = function () { _cmpLoadSide('A', parseInt(this.value, 10) || 0); };
            modal.querySelector('#cmpSelB').onchange = function () { _cmpLoadSide('B', parseInt(this.value, 10) || 0); };
            modal.querySelector('#cmpSwapAB').onclick = function () {
                const a = modal.querySelector('#cmpSelA'), b = modal.querySelector('#cmpSelB');
                const t = a.value; a.value = b.value; b.value = t;
                _cmpLoadSide('A', parseInt(a.value, 10) || 0);
                _cmpLoadSide('B', parseInt(b.value, 10) || 0);
            };
            modal.querySelector('#cmpSaveA').onclick = function () { _cmpSaveSide('A'); };
            modal.querySelector('#cmpSaveB').onclick = function () { _cmpSaveSide('B'); };
            modal.querySelector('#cmpEditA').onclick = function () { _cmpEditLine('A'); };
            modal.querySelector('#cmpEditB').onclick = function () { _cmpEditLine('B'); };
            modal.querySelector('#cmpCopyA2B').onclick = function () { _cmpCopyA2B(); };
            modal.querySelector('#cmpAutoSync').onclick = function () { _cmpAutoSync(); };
            modal.querySelector('#cmpSwapPreview').onclick = function () { _cmpGlobalSwap(false); };
            modal.querySelector('#cmpSwapApply').onclick = function () { _cmpGlobalSwap(true); };
            // 默认 A=第一个，B=第二个（不同文件）
            const selA = modal.querySelector('#cmpSelA'), selB = modal.querySelector('#cmpSelB');
            selA.value = '0';
            selB.value = txtFiles.length > 1 ? '1' : '0';
            _cmpLoadSide('A', parseInt(selA.value, 10) || 0);
            _cmpLoadSide('B', parseInt(selB.value, 10) || 0);
        }

        function _cmpLoadSide(side, fileIdx) {
            const st = _cmpState || (_cmpState = { A: null, B: null, sel: null });
            const f = txtFiles[fileIdx];
            if (!f) return;
            const lines = String(f.content || '').split('\n');
            st[side] = { fileIdx, lines, a0: lines.slice() };
            const title = document.getElementById('cmpTitle' + side);
            if (title) title.textContent = side + ' · ' + (f.name || ('脚本' + (fileIdx + 1))) + '（' + lines.length + ' 行）';
            // 🔴 加载任一幕后两侧一起重绘（只绘自己那一侧会读到空的另一侧抛异常 → 两边都空白）
            if (st.A) _cmpRenderSide('A');
            if (st.B) _cmpRenderSide('B');
        }

        // 🔴 统一配对表：A 行 ←→ B 行（键相同按出现顺序一一配对），两边渲染共用同一 pid。
        //    旧 bug：A/B 各自渲染时各生成 "A0_0" / "B0_0" 式 pid → 字符串对不上 → 对侧永远高亮不到。
        function _cmpBuildPairs() {
            const st = _cmpState;
            if (!st || !st.A || !st.B) return;
            const q = {};
            st.B.lines.forEach((l, i) => {
                const k = _cmpKey(l);
                if (k === null) return;
                (q[k] = q[k] || []).push(i);
            });
            st.pairA = {}; st.pairB = {};
            st.A.lines.forEach((l, i) => {
                const k = _cmpKey(l);
                if (k === null || !q[k] || !q[k].length) return;
                const b = q[k].shift();
                const pid = 'P' + i + '_' + b;
                st.pairA[i] = { b: b, pid: pid };
                st.pairB[b] = { a: i, pid: pid };
            });
        }

        function _cmpRenderSide(side) {
            const st = _cmpState; if (!st || !st[side]) return;
            const col = document.getElementById('cmpCol' + side);
            if (!col) return;
            _cmpBuildPairs(); // 每次渲染前统一重建配对（编辑改键后也保持最新），两边 pid 完全一致
            const map = side === 'A' ? st.pairA : st.pairB;
            let html = '';
            st[side].lines.forEach((text, i) => {
                const k = _cmpKey(text);
                const _pair = map ? map[i] : null;
                const pid = _pair ? _pair.pid : '';
                const edited = (side === 'A' && st.A && st.A.a0[i] !== undefined && st.A.a0[i] !== text);
                const unmatched = k === null || !pid;
                html += '<div class="cmp-line' + (unmatched ? ' cmp-unmatched' : '') + '" data-side="' + side + '" data-idx="' + i + '"' + (pid ? ' data-pid="' + pid + '"' : '') +
                    ' style="display:flex;gap:6px;padding:2px 8px;border-left:3px solid ' + (unmatched ? 'rgba(248,113,113,0.5)' : 'transparent') + ';cursor:pointer;' + (edited ? 'background:rgba(255,152,0,0.08);' : '') + '">' +
                    '<span style="width:30px;flex-shrink:0;color:rgba(255,255,255,0.3);text-align:right;">' + (i + 1) + '</span>' +
                    (k !== null ? '<span style="flex-shrink:0;color:#7dd3fc;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + k.replace(/</g, '&lt;') + '</span>' : '<span style="flex-shrink:0;color:rgba(255,255,255,0.2);">—</span>') +
                    '<span style="flex:1;white-space:pre-wrap;word-break:break-all;color:rgba(255,255,255,0.85);">' + String(text).replace(/</g, '&lt;') + '</span>' +
                    (edited ? '<span style="flex-shrink:0;color:#ff9800;font-size:0.62rem;">已改</span>' : '') +
                    '</div>';
            });
            col.innerHTML = html;
            col.onclick = function (e) {
                const line = e.target.closest('.cmp-line');
                if (!line || line.querySelector('textarea')) return;
                _cmpSelect(line);
            };
            col.ondblclick = function (e) {
                const line = e.target.closest('.cmp-line');
                if (!line || line.querySelector('textarea')) return;
                _cmpEditLine(line.dataset.side, parseInt(line.dataset.idx, 10));
            };
            if (st.sel) {
                const keep = col.querySelector('.cmp-line[data-idx="' + st.sel[side] + '"]');
                if (keep) keep.classList.add('cmp-active');
            }
        }

        function _cmpSelect(lineEl) {
            const st = _cmpState; if (!st) return;
            const side = lineEl.dataset.side, idx = parseInt(lineEl.dataset.idx, 10);
            st.sel = st.sel || {}; st.sel[side] = idx;
            document.querySelectorAll('#scriptCompareModal .cmp-active').forEach(x => x.classList.remove('cmp-active'));
            lineEl.classList.add('cmp-active');
            // 对侧同 pid 定位
            const pid = lineEl.dataset.pid;
            const other = side === 'A' ? 'B' : 'A';
            st.sel[other] = null;
            if (pid) {
                const oLine = document.querySelector('#scriptCompareModal .cmp-line[data-pid="' + pid + '"][data-side="' + other + '"]');
                if (oLine) {
                    oLine.classList.add('cmp-active');
                    st.sel[other] = parseInt(oLine.dataset.idx, 10);
                    oLine.scrollIntoView({ block: 'center' });
                }
            }
            lineEl.scrollIntoView({ block: 'center' });
            _cmpUpdateActionBar();
        }

        function _cmpCurPair() {
            const st = _cmpState; if (!st || !st.sel) return null;
            const aIdx = st.sel.A, bIdx = st.sel.B;
            if (aIdx === undefined || aIdx === null || bIdx === undefined || bIdx === null) return null;
            if (_cmpKey(st.A.lines[aIdx]) !== _cmpKey(st.B.lines[bIdx])) return null;
            return { aIdx, bIdx, aLine: st.A.lines[aIdx], bLine: st.B.lines[bIdx], key: _cmpKey(st.A.lines[aIdx]) };
        }

        function _cmpUpdateActionBar() {
            const bar = document.getElementById('cmpActionBar');
            if (!bar) return;
            const pair = _cmpCurPair();
            if (!pair) { bar.style.display = 'none'; return; }
            bar.style.display = 'flex';
            const aEdited = _cmpState.A.a0[pair.aIdx] !== undefined && _cmpState.A.a0[pair.aIdx] !== pair.aLine;
            document.getElementById('cmpPairInfo').textContent = '配对键：' + pair.key + '（A 第' + (pair.aIdx + 1) + '行 ↔ B 第' + (pair.bIdx + 1) + '行）' + (aEdited ? ' · A 行有改动' : '');
            const autoBtn = document.getElementById('cmpAutoSync');
            if (autoBtn) autoBtn.style.display = aEdited ? 'inline-block' : 'none';
        }

        function _cmpEditLine(side, idx) {
            const st = _cmpState; if (!st || !st[side]) return;
            if (idx === undefined) {
                const pair = _cmpCurPair(); if (!pair) return;
                idx = side === 'A' ? pair.aIdx : pair.bIdx;
            }
            const col = document.getElementById('cmpCol' + side);
            const lineEl = col && col.querySelector('.cmp-line[data-idx="' + idx + '"]');
            if (!lineEl || lineEl.querySelector('textarea')) return;
            const old = st[side].lines[idx];
            lineEl.innerHTML = '';
            const ta = document.createElement('textarea');
            ta.value = old;
            ta.style.cssText = 'flex:1;min-height:52px;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,215,0,0.4);border-radius:6px;padding:6px;font-family:monospace;font-size:0.76rem;resize:vertical;';
            const btns = document.createElement('div');
            btns.style.cssText = 'display:flex;flex-direction:column;gap:4px;flex-shrink:0;';
            const ok = document.createElement('button');
            ok.textContent = '✓'; ok.style.cssText = 'background:#4caf50;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;';
            const no = document.createElement('button');
            no.textContent = '✕'; no.style.cssText = 'background:#666;color:#fff;border:none;border-radius:6px;padding:4px 10px;cursor:pointer;';
            btns.appendChild(ok); btns.appendChild(no);
            lineEl.appendChild(ta); lineEl.appendChild(btns);
            ta.focus();
            const done = function (save) {
                if (save && ta.value !== old) {
                    st[side].lines[idx] = ta.value;
                    if (window.trackFeature) window.trackFeature('脚本对比行编辑:' + side);
                }
                _cmpRenderSide('A'); _cmpRenderSide('B');
                const keep = document.querySelector('#cmpCol' + side + ' .cmp-line[data-idx="' + idx + '"]');
                if (keep) _cmpSelect(keep);
            };
            ok.onclick = function (e) { e.stopPropagation(); done(true); };
            no.onclick = function (e) { e.stopPropagation(); done(false); };
        }

        function _cmpCopyA2B() {
            const st = _cmpState, pair = _cmpCurPair();
            if (!st || !pair) { if (typeof showToast === 'function') showToast('先点选一对同键行', 'error'); return; }
            st.B.lines[pair.bIdx] = pair.aLine;
            _cmpRenderSide('B');
            if (typeof showToast === 'function') showToast('✅ 已用 A 行覆盖 B 行（记得💾保存B）');
        }

        function _cmpAutoSync() {
            const st = _cmpState, pair = _cmpCurPair();
            if (!st || !pair) return;
            const a0 = st.A.a0[pair.aIdx];
            const aNow = pair.aLine;
            if (a0 === aNow) { if (typeof showToast === 'function') showToast('A 行没有改动', 'info'); return; }
            const diff = _cmpTokenDiff(_cmpTokenize(a0), _cmpTokenize(aNow));
            if (!diff.removed.length) { if (typeof showToast === 'function') showToast('没识别到被换掉的卡（A 行只是新增内容），请手动编辑 B 行', 'info'); return; }
            // 在 B 行 token 里按序替换：removed[i] → added[i]（数量不等时多余 removed 仅删除）
            const toks = _cmpTokenize(pair.bLine);
            const used = {};
            diff.removed.forEach(function (rm, i) {
                const add = diff.added[i] || '';
                for (let t = 0; t < toks.length; t++) {
                    if (toks[t] === rm && !used[t]) { toks[t] = add; used[t] = 1; break; }
                }
            });
            st.B.lines[pair.bIdx] = toks.join(',');
            _cmpRenderSide('B');
            if (window.trackFeature) window.trackFeature('换卡自动同步到B');
            if (typeof showToast === 'function') showToast('🤖 已把 A 的换卡改动同步到 B 行（' + diff.removed.join('/') + ' → ' + (diff.added.join('/') || '∅') + '），检查后💾保存B');
        }

        // 🔴 2026-09-18 全局卡名互换（用户核心需求：两边换卡、所有波数一起换、不同行也换）
        //    A 里所有 X → Y；B 里所有 Y → X。用占位符做「同时替换」，避免 A 换出的 Y 又被换成 X。
        //    纯字符串交叉替换 = 确定性操作（比 AI 可靠：不漏行、不乱改），带预览确认。
        function _cmpGlobalSwap(apply) {
            const st = _cmpState;
            const info = document.getElementById('cmpSwapInfo');
            if (!st || !st.A || !st.B) { if (typeof showToast === 'function') showToast('先加载 A/B 两个脚本', 'error'); return; }
            const x = (document.getElementById('cmpSwapX').value || '').trim();
            const y = (document.getElementById('cmpSwapY').value || '').trim();
            if (!x || !y) { if (typeof showToast === 'function') showToast('把 A方卡名 和 B方卡名 都填上', 'error'); return; }
            if (x === y) { if (typeof showToast === 'function') showToast('两个卡名一样，不用换', 'info'); return; }
            const PH = '\u0000TFJL_SWAP\u0000';
            const swapAll = function (lines) {
                let changed = 0; const samples = [];
                const out = lines.map(function (l) {
                    const before = l;
                    let t = l.split(x).join(PH);
                    t = t.split(y).join(x);
                    t = t.split(PH).join(y);
                    if (t !== before) { changed++; if (samples.length < 3) samples.push(before.trim() + '  →  ' + t.trim()); }
                    return t;
                });
                return { out: out, changed: changed, samples: samples };
            };
            const ra = swapAll(st.A.lines);
            const rb = swapAll(st.B.lines);
            const msg = 'A：' + ra.changed + ' 行含「' + x + '」（→' + y + '）；B：' + rb.changed + ' 行含「' + y + '」（→' + x + '）';
            if (!apply) {
                const sp = (ra.samples[0] || rb.samples[0] || '');
                info.innerHTML = (ra.changed || rb.changed) ? (msg + (sp ? '<br><span style="color:rgba(255,255,255,0.4);">示例：' + sp.replace(/</g, '&lt;') + '</span>' : '')) : '<span style="color:#f87171;">两边都没找到这两个卡名（检查拼写）</span>';
                return;
            }
            if (!ra.changed && !rb.changed) { info.innerHTML = '<span style="color:#f87171;">两边都没找到这两个卡名（检查拼写）</span>'; return; }
            st.A.lines = ra.out; st.B.lines = rb.out;
            _cmpRenderSide('A'); _cmpRenderSide('B');
            info.innerHTML = '✅ 已互换：' + msg + '　<b style="color:#ffd700;">记得点 💾保存A / 💾保存B 落盘</b>';
            if (window.trackFeature) window.trackFeature('脚本卡名互换');
            if (typeof showToast === 'function') showToast('🔀 已交换 ' + x + ' ↔ ' + y + '（共 ' + (ra.changed + rb.changed) + ' 行），检查后点保存');
        }

        function _cmpSaveSide(side) {
            const st = _cmpState; if (!st || !st[side]) return;
            const f = txtFiles[st[side].fileIdx];
            if (!f) return;
            f.content = st[side].lines.join('\n');
            if (typeof autoSaveProject === 'function') autoSaveProject();
            if (window.trackFeature) window.trackFeature('脚本对比保存:' + side);
            if (typeof showToast === 'function') showToast('💾 已保存到脚本「' + (f.name || '') + '」');
        }

        window.openScriptCompare = openScriptCompare;

        // 搜索脚本按钮 - 打开脚本面板并聚焦搜索框
        function focusScriptSearch() {
            const panel = document.getElementById('txtFilesPanel');
            panel.style.display = 'block';
            switchTxtPanelTab('files');
            setTimeout(() => {
                const searchInput = document.getElementById('txtFileSearchInput');
                if (searchInput) {
                    searchInput.focus();
                    searchInput.select();
                }
            }, 100);
        }

        // 全局项目搜索面板
        function showProjectSearchPanel() {
            let panel = document.getElementById('projectSearchPanel');
            if (panel) {
                panel.style.display = panel.style.display === 'none' ? 'flex' : 'none';
                if (panel.style.display === 'flex') {
                    if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('项目搜索');
                    setTimeout(() => document.getElementById('projectSearchInput')?.focus(), 100);
                }
                return;
            }

            panel = document.createElement('div');
            panel.id = 'projectSearchPanel';
            panel.style.cssText = 'position:fixed;top:80px;right:20px;width:420px;height:500px;background:rgba(26,26,46,0.95);border:2px solid rgba(0,188,212,0.5);border-radius:12px;z-index:9997;box-shadow:0 4px 20px rgba(0,0,0,0.5);flex-direction:column;resize:both;min-width:320px;min-height:350px;overflow:hidden;';
            panel.innerHTML = `
                <div id="projectSearchPanelHeader" style="background:linear-gradient(135deg,#00bcd4,#00838f);padding:10px 15px;cursor:move;display:flex;justify-content:space-between;align-items:center;">
                    <span style="color:white;font-weight:bold;">🔍 搜索项目（本地+共享）</span>
                    <button onclick="document.getElementById('projectSearchPanel').style.display='none'" style="background:transparent;border:none;color:white;font-size:1.2rem;cursor:pointer;padding:0 5px;">×</button>
                </div>
                <div style="padding:12px;flex:1;overflow:auto;display:flex;flex-direction:column;">
                    <input id="projectSearchInput" type="text" placeholder="输入关键字搜索项目/共享库（项目名·分类·卡牌·分享者…）" oninput="searchAllProjects()" style="width:100%;padding:10px 12px;border-radius:8px;border:1px solid rgba(0,188,212,0.3);background:rgba(0,0,0,0.3);color:#fff;font-size:0.9rem;box-sizing:border-box;margin-bottom:10px;">
                    <div id="projectSearchResults" style="flex:1;overflow:auto;display:flex;flex-direction:column;gap:8px;">
                        <div style="color:rgba(255,255,255,0.4);text-align:center;padding:20px;">输入关键字开始搜索</div>
                    </div>
                </div>
            `;
            document.body.appendChild(panel);
            makePanelDraggable('projectSearchPanel', 'projectSearchPanelHeader');
            setTimeout(() => document.getElementById('projectSearchInput')?.focus(), 100);
        }

        // 搜索所有项目
        let _searchAllProjectsTimer = null;
        function searchAllProjects() {
            clearTimeout(_searchAllProjectsTimer);
            _searchAllProjectsTimer = setTimeout(() => {
                const keyword = (document.getElementById('projectSearchInput')?.value || '').trim().toLowerCase();
                const resultsEl = document.getElementById('projectSearchResults');
                if (!resultsEl) return;

                if (!keyword) {
                    resultsEl.innerHTML = '<div style="color:rgba(255,255,255,0.4);text-align:center;padding:20px;">输入关键字开始搜索</div>';
                    return;
                }

                Promise.all([
                    loadProjectListFromDB().catch(function () { return []; }),
                    (typeof _hubLoadSharedProjects === 'function' ? _hubLoadSharedProjects() : Promise.resolve([])).catch(function () { return []; })
                ]).then(function (resArr) {
                    const projects = resArr[0] || [];
                    const __shared = resArr[1] || [];
                    if (!projects || projects.length === 0) {
                        // 本地无项目不提前返回：共享库可能仍有匹配
                    }

                    let html = '';
                    projects.forEach(p => {
                        // 搜索项目名、分类
                        const nameMatch = p.name.toLowerCase().includes(keyword);
                        const catMatch = (p.category || '').toLowerCase().includes(keyword);

                        // 搜索所有卡牌（手牌+已放置）
                        const myCards = Array.isArray(p.myHandCards) ? p.myHandCards : [];
                        const teammateCards = Array.isArray(p.teammateHandCards) ? p.teammateHandCards : [];
                        const myPlaced = Array.isArray(p.myPlacedCards) ? p.myPlacedCards : [];
                        const teammatePlaced = Array.isArray(p.teammatePlacedCards) ? p.teammatePlacedCards : [];
                        const allCards = [...myCards, ...teammateCards, ...myPlaced, ...teammatePlaced];
                        const cardMatch = allCards.some(c => String(c || '').toLowerCase().includes(keyword));

                        // 搜索卡皮
                        const skins = p.cardSkins ? Object.values(p.cardSkins) : [];
                        const skinMatch = skins.some(s => (s || '').toLowerCase().includes(keyword));

                        // 搜索牌组信息
                        const deckInfo = [p.myDeckInfo || '', p.teammateDeckInfo || ''];
                        const deckMatch = deckInfo.some(d => d.toLowerCase().includes(keyword));

                        // 搜索脚本文件
                        const txtFiles = Array.isArray(p.txtFiles) ? p.txtFiles : [];
                        const matchedFiles = txtFiles.filter(f =>
                            (f.name || '').toLowerCase().includes(keyword) ||
                            (f.content || '').toLowerCase().includes(keyword)
                        );
                        const fileMatch = matchedFiles.length > 0;

                        // 搜索记事本
                        const notepadMatch = (p.notepad || '').toLowerCase().includes(keyword);

                        if (!nameMatch && !catMatch && !cardMatch && !skinMatch && !deckMatch && !fileMatch && !notepadMatch) return;

                        // 高亮关键字
                        const highlight = (text) => {
                            if (!text) return '';
                            const escaped = text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
                            const regex = new RegExp(`(${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
                            return escaped.replace(regex, '<span style="background:#ff9800;color:#000;padding:0 2px;border-radius:2px;">$1</span>');
                        };

                        let matchInfo = [];
                        if (nameMatch) matchInfo.push('项目名');
                        if (catMatch) matchInfo.push('分类');
                        if (cardMatch) matchInfo.push('卡牌');
                        if (skinMatch) matchInfo.push('卡皮');
                        if (deckMatch) matchInfo.push('牌组');
                        if (fileMatch) matchInfo.push(`脚本(${matchedFiles.length}个)`);
                        if (notepadMatch) matchInfo.push('记事本');

                        html += `
                            <div style="background:rgba(0,0,0,0.3);border:1px solid rgba(0,188,212,0.2);border-radius:8px;padding:10px;cursor:pointer;" onclick="loadProjectByName('${p.name.replace(/'/g, "\\'")}')">
                                <div style="display:flex;justify-content:space-between;align-items:center;">
                                    <div style="flex:1;overflow:hidden;">
                                        <div style="color:#4fc3f7;font-weight:bold;margin-bottom:4px;">📁 ${highlight(p.name)}</div>
                                        <div style="color:rgba(255,255,255,0.5);font-size:0.8rem;">分类：${highlight(p.category || '默认分类')}</div>
                                        <div style="color:rgba(255,255,255,0.4);font-size:0.75rem;margin-top:2px;">匹配：${matchInfo.join('、')}</div>
                                    </div>
                                    <button onclick="event.stopPropagation();loadProjectByName('${p.name.replace(/'/g, "\\'")}')" style="background:linear-gradient(135deg,#4caf50,#2e7d32);color:white;border:none;padding:4px 10px;border-radius:5px;cursor:pointer;font-size:0.75rem;flex-shrink:0;">加载</button>
                                </div>
                            </div>
                        `;
                    });

                    // ---- 共享库项目（按 名称/分类/分享者 匹配）----
                    const sh = function (text) {
                        if (!text) return '';
                        const escaped = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                        const regex = new RegExp('(' + keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
                        return escaped.replace(regex, '<span style="background:#ff9800;color:#000;padding:0 2px;border-radius:2px;">$1</span>');
                    };
                    __shared.forEach(function (s) {
                        const nameMatch = (s.name || '').toLowerCase().includes(keyword);
                        const catMatch = (s.category || '').toLowerCase().includes(keyword);
                        const authorMatch = (s.author || '').toLowerCase().includes(keyword);
                        if (!nameMatch && !catMatch && !authorMatch) return;
                        const matchInfo = [];
                        if (nameMatch) matchInfo.push('项目名');
                        if (catMatch) matchInfo.push('分类');
                        if (authorMatch) matchInfo.push('分享者');
                        const sname = (s.name || '').replace(/'/g, "\\'");
                        html += '<div style="background:rgba(0,0,0,0.3);border:1px solid rgba(255,215,0,0.25);border-radius:8px;padding:10px;cursor:pointer;" onclick="_searchOpenShared(\'' + sname + '\')">'
                            + '<div style="display:flex;justify-content:space-between;align-items:center;">'
                            + '<div style="flex:1;overflow:hidden;">'
                            + '<div style="color:#ffd700;font-weight:bold;margin-bottom:4px;">🌐 ' + sh(s.name) + '</div>'
                            + '<div style="color:rgba(255,255,255,0.5);font-size:0.8rem;">分类：' + sh(s.category || '默认分类') + ' · 👤 ' + sh(s.author || '匿名') + '</div>'
                            + '<div style="color:rgba(255,255,255,0.4);font-size:0.75rem;margin-top:2px;">匹配：' + matchInfo.join('、') + '（共享资源·只读）</div>'
                            + '</div>'
                            + '<button onclick="event.stopPropagation();_searchOpenShared(\'' + sname + '\')" style="background:linear-gradient(135deg,#ff9800,#e65100);color:white;border:none;padding:4px 10px;border-radius:5px;cursor:pointer;font-size:0.75rem;flex-shrink:0;">打开</button>'
                            + '</div></div>';
                    });

                    if (!html) {
                        html = '<div style="color:rgba(255,255,255,0.4);text-align:center;padding:20px;">未找到匹配的项目</div>';
                    }
                    resultsEl.innerHTML = html;
                });
            }, 300);
        }

        // 从搜索结果打开共享库项目（只读）：切到共享模式并加载
        function _searchOpenShared(name) {
            if (typeof _hubLoadSharedProjects !== 'function') return;
            _hubLoadSharedProjects().then(function (shared) {
                window.__sharedProjects = shared || [];
                window.__projectScope = 'shared';
                const scopeSel = document.getElementById('projectScopeSelector');
                if (scopeSel) scopeSel.value = 'shared';
                if (typeof refreshProjectSelectors === 'function') refreshProjectSelectors();
                if (typeof _hubLoadSharedProjectByName === 'function') _hubLoadSharedProjectByName(name);
                const panel = document.getElementById('projectSearchPanel');
                if (panel) panel.style.display = 'none';
            });
        }
        window._searchOpenShared = _searchOpenShared;

        // 清空解析输入
        function clearParserInput() {
            document.getElementById('parserInput').value = '';
            document.getElementById('parserResult').innerHTML = '';
        }

        // 只清空「上阵卡」输入框（连同快速输入卡名框/联想框），不动下方生成结果
        function clearParserInputBox() {
            const ta = document.getElementById('parserInput');
            if (ta) ta.value = '';
            const q = document.getElementById('quickCardInput');
            if (q) q.value = '';
            const s = document.getElementById('quickCardSuggest');
            if (s) s.style.display = 'none';
            if (typeof updateRealTimeDamageReduction === 'function') updateRealTimeDamageReduction();
        }

        // 提醒：魔化行已默认填入全部非精灵上阵卡，生成后提示用户自行核对并删除没有的卡（不中止生成）
        function remindMoHua(moHuaCards) {
            const list = (moHuaCards && moHuaCards.length) ? moHuaCards.join('、') : '（空）';
            alert('⚠️ 魔化行已默认填入全部非精灵上阵卡：\n\n' + list + '\n\n请核对并删除您实际没有魔化的卡（精灵类无需魔化，已自动排除）。');
        }

        // ==================== 快速输入卡牌（拼音联想，支持全拼+简拼） ====================
        // 内置字符级拼音映射表，覆盖所有卡牌用到的汉字，无需外部CDN

        const CHAR_PINYIN_MAP = {
            // 战士类
            '战':'zhan','将':'jiang','刀':'dao','客':'ke','霸':'ba','王':'wang',
            '狂':'kuang','龙':'long','亡':'wang','领':'ling','孤':'gu','星':'xing',
            '拳':'quan','鱼':'yu','铁':'tie','剑':'jian','斧':'fu','恶':'e',
            '匪':'fei','钢':'gang','鬃':'zong','刺':'ci','神':'shen','石':'shi','头':'tou',
            // 法师类
            '小':'xiao','丑':'chou','女':'nv','雷':'lei','谜':'mi','云':'yun',
            '沙':'sha','龟':'gui','相':'xiang','阿':'a','翼':'yi','火':'huo',
            '凤':'feng','凰':'huang','冰':'bing','鸟':'niao','电':'dian','法':'fa',
            '飞':'fei','炎':'yan','暗':'an','炮':'pao','弹':'dan',
            // 弓箭手类
            '虎':'hu','毒':'du','后':'hou','船':'chuan','爱':'ai','海':'hai',
            '骨':'gu','弓':'gong','枪':'qiang','松':'song','绿':'lv','蛛':'zhu',
            // 召唤师类
            '幽':'you','灵':'ling','钟':'zhong','馗':'kui','悟':'wu','空':'kong',
            '骑':'qi','祭':'ji','司':'si','魔':'mo','鬼':'gui','妖':'yao',
            // 牧师类
            '咕':'gu','野':'ye','圣':'sheng','鲛':'jiao','天':'tian','使':'shi',
            '巫':'wu','医':'yi','死':'si','工':'gong','地':'di','精':'jing',
            '萨':'sa','满':'man','酋':'qiu','长':'zhang','猫':'mao','咪':'mi',
            '大':'da','树':'shu','鹿':'lu',
            // 术士类
            '影':'ying','魇':'yan','葵':'kui','傀':'kui','邪':'xie','闪':'shan',
            // 熊猫类
            '萌':'meng','水':'shui','风':'feng','土':'tu',
            // 工程类
            '宝':'bao','库':'ku','射':'she','咬':'yao','人':'ren','娃':'wa',
            '潜':'qian','艇':'ting',
            // 精灵类
            '光':'guang','木':'mu','魂':'hun','幻':'huan','彩':'cai',
            // 其他常见卡牌用字
            '白':'bai','黑':'hei','红':'hong','金':'jin','银':'yin','木':'mu',
            '土':'tu','日':'ri','月':'yue','星':'xing','辰':'chen',
            '甲':'jia','盾':'dun','剑':'jian','刃':'ren','锋':'feng',
            '兽':'shou','狼':'lang','虎':'hu','豹':'bao','熊':'xiong',
            '蛇':'she','蝎':'xie','蛛':'zhu','虫':'chong','鱼':'yu',
            '鸟':'niao','鹰':'ying','雀':'que','凤':'feng','龙':'long',
            '仙':'xian','神':'shen','鬼':'gui','魔':'mo','妖':'yao','怪':'guai',
            '皇':'huang','帝':'di','君':'jun','王':'wang','侯':'hou','伯':'bo',
            '将':'jiang','帅':'shuai','兵':'bing','卒':'zu','士':'shi',
            '战':'zhan','斗':'dou','攻':'gong','守':'shou','防':'fang',
            '杀':'sha','生':'sheng','死':'si','灭':'mie','破':'po',
            '冰':'bing','雪':'xue','霜':'shuang','寒':'han','冻':'dong',
            '炎':'yan','焰':'yan','烈':'lie','炽':'chi','燃':'ran','烧':'shao',
            '雷':'lei','电':'dian','闪':'shan','光':'guang','明':'ming','暗':'an',
            '风':'feng','云':'yun','雨':'yu','雾':'wu','岚':'lan',
            '山':'shan','岩':'yan','石':'shi','铁':'tie','钢':'gang','金':'jin',
            '木':'mu','林':'lin','森':'sen','树':'shu','叶':'ye','花':'hua',
            '水':'shui','海':'hai','江':'jiang','河':'he','湖':'hu','泽':'ze',
            '火':'huo','焰':'yan','烟':'yan','灰':'hui','炭':'tan',
            '土':'tu','地':'di','沙':'sha','尘':'chen','泥':'ni'
        };

        // 获取所有卡牌名列表（仅含真正的卡牌，排除手牌组合名）
        function getAllCardNames() {
            // SKIN_ATTRIBUTES 已涵盖全部100张卡牌
            const names = Object.keys(SKIN_ATTRIBUTES || {});
            if (window.cloudCards) Object.keys(window.cloudCards).forEach(n => names.push(n));
            // 从收藏卡牌中补充（自定义卡牌也会收录到这里）
            if (typeof favoriteCards !== 'undefined' && Array.isArray(favoriteCards)) {
                favoriteCards.forEach(c => { if (c && c.name) names.push(c.name); });
            }
            return [...new Set(names)].sort();
        }

        // 获取卡名的全拼（无空格小写）和首字母简拼
        function getCardPinyin(name) {
            let full = '', initial = '';
            for (const char of name) {
                if (/[a-zA-Z0-9]/.test(char)) {
                    full += char.toLowerCase();
                    initial += char.toLowerCase();
                } else if (CHAR_PINYIN_MAP[char]) {
                    const py = CHAR_PINYIN_MAP[char];
                    full += py;
                    initial += py[0];
                }
                // 未收录的汉字跳过（不影响其他字符的匹配）
            }
            return { full, initial };
        }

        // 快速输入 - 输入时联想（支持全拼、简拼、中文模糊匹配，收藏优先）
        let quickSuggestList = [];
        let quickSuggestIndex = -1;

        function onQuickCardInput(event) {
            const input = event.target.value.trim().toLowerCase();
            const suggestBox = document.getElementById('quickCardSuggest');
            if (!input) {
                suggestBox.style.display = 'none';
                quickSuggestList = [];
                return;
            }

            const allNames = getAllCardNames();
            // 收藏卡牌名集合（用于优先排序）
            const favNames = new Set();
            if (typeof favoriteCards !== 'undefined' && Array.isArray(favoriteCards)) {
                favoriteCards.forEach(c => { if (c && c.name) favNames.add(c.name); });
            }
            const matched = [];

            for (const name of allNames) {
                const py = getCardPinyin(name);
                let score = 0;
                // 完全匹配首字母简拼
                if (py.initial === input) score = 100;
                // 首字母简拼开头匹配
                else if (py.initial.startsWith(input)) score = 90;
                // 首字母简拼包含
                else if (py.initial.includes(input)) score = 70;
                // 完全匹配全拼
                if (py.full === input) score = Math.max(score, 95);
                // 全拼开头匹配
                else if (py.full.startsWith(input)) score = Math.max(score, 85);
                // 全拼包含
                else if (py.full.includes(input)) score = Math.max(score, 65);
                // 卡名包含输入（中文模糊）
                if (name.includes(input) || name.toLowerCase().includes(input)) score = Math.max(score, 80);
                // 卡名开头匹配
                if (name.toLowerCase().startsWith(input)) score = Math.max(score, 88);

                if (score > 0) {
                    // 收藏卡牌加分（优先显示）
                    if (favNames.has(name)) score += 5;
                    matched.push({ name, score, initial: py.initial, full: py.full, isFav: favNames.has(name) });
                }
            }

            matched.sort((a, b) => b.score - a.score);
            quickSuggestList = matched.slice(0, 10);
            quickSuggestIndex = -1;

            if (quickSuggestList.length === 0) {
                suggestBox.style.display = 'none';
                return;
            }

            // 渲染建议列表
            let html = '<div style="position:absolute;top:0;left:0;right:0;background:#1a1a2e;border:1px solid rgba(0,188,212,0.5);border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,0.6);max-height:220px;overflow-y:auto;z-index:30;">';
            quickSuggestList.forEach((item, idx) => {
                const favStar = item.isFav ? '<span style="color:#ffd700;margin-right:4px;">★</span>' : '';
                const nameColor = item.isFav ? '#ffd700' : '#00bcd4';
                html += `<div class="quick-suggest-item" data-name="${item.name}" onclick="selectQuickCard('${item.name}')" style="padding:6px 12px;cursor:pointer;font-size:0.85rem;color:#fff;border-bottom:1px solid rgba(255,255,255,0.05);display:flex;justify-content:space-between;align-items:center;${item.isFav ? 'background:rgba(255,215,0,0.08);' : ''}" onmouseover="this.style.background='rgba(0,188,212,0.2)';quickSuggestIndex=${idx};" onmouseout="this.style.background='${item.isFav ? 'rgba(255,215,0,0.08)' : ''}';">`;
                html += `<span style="color:${nameColor};">${favStar}${item.name}</span>`;
                html += `<span style="color:rgba(255,255,255,0.3);font-size:0.72rem;">${item.initial} / ${item.full}</span>`;
                html += `</div>`;
            });
            html += '</div>';
            suggestBox.innerHTML = html;
            suggestBox.style.display = 'block';
        }

        function onQuickCardKeydown(event) {
            const suggestBox = document.getElementById('quickCardSuggest');
            if (suggestBox.style.display === 'none' || quickSuggestList.length === 0) return;

            const items = suggestBox.querySelectorAll('.quick-suggest-item');
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                quickSuggestIndex = Math.min(quickSuggestIndex + 1, items.length - 1);
                updateSuggestHighlight(items);
            } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                quickSuggestIndex = Math.max(quickSuggestIndex - 1, 0);
                updateSuggestHighlight(items);
            } else if (event.key === 'Enter') {
                event.preventDefault();
                const name = quickSuggestIndex >= 0 ? quickSuggestList[quickSuggestIndex].name : quickSuggestList[0].name;
                selectQuickCard(name);
            } else if (event.key === 'Escape') {
                suggestBox.style.display = 'none';
            }
        }

        function updateSuggestHighlight(items) {
            items.forEach((item, idx) => {
                item.style.background = idx === quickSuggestIndex ? 'rgba(0,188,212,0.3)' : '';
            });
            // 滚动到可见
            if (items[quickSuggestIndex]) {
                items[quickSuggestIndex].scrollIntoView({ block: 'nearest' });
            }
        }

        // 上阵行自动排序：精灵类卡排到最后（非精灵保持原相对顺序，精灵也保持原相对顺序）
        // 只改「上阵：」这一行，魔化/皮肤/主战车/副战车等行不动。
        // force=true 时跳过光标检查（供程序追加卡后调用）
        function sortParserDeploySpiritsLast(ta, force) {
            if (!ta) ta = document.getElementById('parserInput');
            if (!ta) return;
            const v = ta.value;
            if (!v) return;
            const lines = v.split('\n');
            const idx = lines.findIndex(l => /^\s*上阵[：:]/.test(l));
            if (idx < 0) return;
            const m = lines[idx].match(/^\s*上阵[：:]\s*(.*)$/);
            if (!m) return;
            const raw = m[1];
            const cards = raw.split(/[,，]/).map(s => s.trim()).filter(Boolean);
            if (cards.length < 2) return;
            const jl = ['冰精灵', '光精灵', '魔精灵', '木精灵', '土精灵', '雷精灵', '暗精灵', '幻精灵', '魂精灵', '彩精灵'];
            const sorted = [
                ...cards.filter(n => !jl.some(j => n.includes(j))),
                ...cards.filter(n => jl.some(j => n.includes(j)))
            ];
            if (sorted.join(',') === cards.join(',')) return;   // 顺序已正确就不动，避免打断输入
            if (!force) {
                // 光标不在上阵行时不重排，避免在「魔化：」等行打字时被打扰
                const sel = ta.selectionStart;
                let acc = 0, caretLine = -1;
                for (let i = 0; i < lines.length; i++) {
                    const end = acc + lines[i].length;
                    if (sel >= acc && sel <= end + 1) { caretLine = i; break; }
                    acc = end + 1;
                }
                if (caretLine !== idx) return;
            }
            // 保留行尾逗号，方便继续接着输入下一张
            const trailing = (raw.match(/[,，][ \t]*$/) || [''])[0];
            lines[idx] = '上阵：' + sorted.join(',') + trailing;
            ta.value = lines.join('\n');
        }

        // 手动输入时自动排序：停止输入 600ms 后把精灵卡挪到最后（防抖，打字过程不打扰）
        let parserSortTimer = null;
        document.addEventListener('input', function(e){
            const t = e.target;
            if (!t || t.id !== 'parserInput') return;
            if (parserSortTimer) clearTimeout(parserSortTimer);
            parserSortTimer = setTimeout(() => { sortParserDeploySpiritsLast(t, false); }, 600);
        }, false);

        function selectQuickCard(name) {
            const textarea = document.getElementById('parserInput');
            const jingLingNames = ['冰精灵','光精灵','魔精灵','木精灵','土精灵','雷精灵','暗精灵','幻精灵','魂精灵','彩精灵'];
            const isJingLing = jingLingNames.some(jl => name.includes(jl));

            // 辅助：按行追加卡名（去重）
            const appendToLine = (lines, prefix, val) => {
                let idx = lines.findIndex(l => l.trim().startsWith(prefix));
                if (idx === -1) { lines.push(prefix + '：'); idx = lines.length - 1; }
                const line = lines[idx];
                const existing = line.split(/[,，]/).map(s => s.trim()).filter(Boolean);
                if (existing.includes(val)) return; // 已存在则跳过
                const sep = /[：:]$/.test(line) ? '' : ',';
                lines[idx] = line + sep + val;
            };

            let lines = textarea.value.split('\n');

            // 补齐/确保模板四行
            ['魔化','皮肤','主战车','副战车'].forEach(prefix => {
                if (!lines.some(l => l.trim().startsWith(prefix))) {
                    lines.push(prefix + '：');
                }
            });

            // 上阵行必须存在
            if (!lines.some(l => l.trim().startsWith('上阵'))) {
                lines.unshift('上阵：');
            }

            // 追加到上阵；非精灵同时追加到魔化
            appendToLine(lines, '上阵', name);
            if (!isJingLing) appendToLine(lines, '魔化', name);

            textarea.value = lines.join('\n');

            // 清空输入框，继续输入下一张
            document.getElementById('quickCardInput').value = '';
            document.getElementById('quickCardSuggest').style.display = 'none';
            quickSuggestList = [];
            // 追加后自动把精灵卡排到最后（程序改 value 不触发 input 事件，这里显式调用）
            sortParserDeploySpiritsLast(textarea, true);
            // 实时更新减伤显示
            updateRealTimeDamageReduction();
            // 焦点回到输入框，方便连续输入
            document.getElementById('quickCardInput').focus();
        }

        function clearQuickCardInput() {
            document.getElementById('quickCardInput').value = '';
            document.getElementById('quickCardSuggest').style.display = 'none';
            quickSuggestList = [];
            document.getElementById('quickCardInput').focus();
        }

        // 减伤解析页：用通用筛选器从全部英雄卡里挑一张，选完追加到下方文本
        function openParserCardPicker() {
            const seen = new Set();
            const items = [];
            document.querySelectorAll('.collapsible-section .card-item, #favoriteCardsGrid .card-item').forEach(el => {
                const name = el.dataset.name;
                if (!name || seen.has(name)) return;
                seen.add(name);
                items.push({
                    value: name,
                    label: name,
                    profession: el.dataset.profession,
                    py: window.hanziInitials ? window.hanziInitials(name) : ''
                });
            });
            items.sort((a, b) => (a.py || a.label).localeCompare(b.py || b.label, 'zh-Hans-CN'));
            openGenericPicker({
                title: '📋 选择英雄卡（加入减伤计算）',
                searchPlaceholder: '输入首字母或卡名关键字…',
                items: items,
                onPick: function (val) {
                    selectQuickCard(val);
                }
            });
        }

        // 点击其他地方关闭联想框
        document.addEventListener('click', function(e) {
            if (!e.target.closest('#quickCardInput') && !e.target.closest('#quickCardSuggest')) {
                const box = document.getElementById('quickCardSuggest');
                if (box) box.style.display = 'none';
            }
        });

        // 脚本解析输入框 - 拖拽支持
        function handleParserDragOver(event) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            const hint = document.getElementById('parserDropHint');
            if (hint) hint.style.display = 'flex';
        }

        function handleParserDragLeave(event) {
            // 只有离开整个面板才隐藏（避免子元素间跳动）
            const panel = document.getElementById('txtTabParser');
            if (!panel) return;
            const rect = panel.getBoundingClientRect();
            const x = event.clientX, y = event.clientY;
            if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) {
                const hint = document.getElementById('parserDropHint');
                if (hint) hint.style.display = 'none';
            }
        }

        function handleParserDrop(event) {
            event.preventDefault();
            const hint = document.getElementById('parserDropHint');
            if (hint) hint.style.display = 'none';

            // 拖拽的文件（仅支持单个文件解析）
            const files = event.dataTransfer.files;
            if (files && files.length > 0) {
                if (files.length > 1) {
                    document.getElementById('parserResult').innerHTML = '<span style="color:#ff9800;">⚠️ 解析框仅支持单个文件，多文件请拖到"脚本文件"列表</span>';
                    return;
                }
                const file = files[0];
                const validExts = ['.txt', '.js', '.json', '.lua', '.py', '.sh'];
                if (!(file.type === 'text/plain' || validExts.some(ext => file.name.toLowerCase().endsWith(ext)))) {
                    document.getElementById('parserResult').innerHTML = '<span style="color:#ef4444;">⚠️ 仅支持 .txt / .js / .json / .lua / .py / .sh 文本文件</span>';
                    return;
                }
                const reader = new FileReader();
                reader.onload = function(e) {
                    const ta = document.getElementById('parserInput');
                    ta.value = e.target.result;
                    // 导入后自动把精灵卡排到最后（程序改 value 不触发 input 事件，这里显式调用）
                    sortParserDeploySpiritsLast(ta, true);
                    document.getElementById('parserResult').innerHTML = `<span style="color:#4caf50;">✅ 已从文件 "${file.name}" 导入文本</span>`;
                };
                reader.readAsText(file, 'UTF-8');
                return;
            }

            // 没有文件则处理拖拽的文本
            const text = event.dataTransfer.getData('text');
            if (text) {
                const ta = document.getElementById('parserInput');
                ta.value = text;
                // 导入后自动把精灵卡排到最后
                sortParserDeploySpiritsLast(ta, true);
                document.getElementById('parserResult').innerHTML = '<span style="color:#4caf50;">✅ 已导入拖拽文本</span>';
            }
        }

        // 脚本文件Tab - 拖拽支持（拖拽文件直接上传到脚本列表）
        function handleFilesTabDragOver(event) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            const hint = document.getElementById('filesDropHint');
            if (hint) hint.style.display = 'flex';
        }

        function handleFilesTabDragLeave(event) {
            const panel = document.getElementById('txtTabFiles');
            if (!panel) return;
            const rect = panel.getBoundingClientRect();
            const x = event.clientX, y = event.clientY;
            if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) {
                const hint = document.getElementById('filesDropHint');
                if (hint) hint.style.display = 'none';
            }
        }

        function handleFilesTabDrop(event) {
            event.preventDefault();
            const hint = document.getElementById('filesDropHint');
            if (hint) hint.style.display = 'none';

            const files = event.dataTransfer.files;
            if (!files || files.length === 0) return;

            const validExts = ['.txt', '.js', '.json', '.lua', '.py', '.sh'];
            let added = 0, skipped = 0;

            Array.from(files).forEach(file => {
                const ext = '.' + file.name.split('.').pop().toLowerCase();
                if (validExts.includes(ext) || file.type === 'text/plain') {
                    const reader = new FileReader();
                    reader.onload = function(e) {
                        if (!currentProjectName) {
                            alert('请先选择或创建一个项目！');
                            return;
                        }
                        if (!txtFiles) txtFiles = [];
                        // 避免重名
                        let fileName = file.name;
                        let counter = 1;
                        while (txtFiles.some(f => f.name === fileName)) {
                            const dotIdx = file.name.lastIndexOf('.');
                            fileName = dotIdx > 0 ? file.name.substring(0, dotIdx) + `(${counter})` + file.name.substring(dotIdx) : file.name + `(${counter})`;
                            counter++;
                        }
                        txtFiles.push({ name: fileName, content: e.target.result });
                        added++;
                        updateTxtFilesList();
                        autoSaveProject();
                    };
                    reader.readAsText(file, 'UTF-8');
                } else {
                    skipped++;
                }
            });

            if (added > 0 && skipped > 0) {
                // 用延时确保 added 已更新
            } else if (skipped > 0 && added === 0) {
                // 所有文件都不支持
            }
        }

        // 全局粘贴支持（面板可见时：解析tab粘贴到输入框，文件tab粘贴文件到列表）
        document.addEventListener('paste', function(event) {
            const panel = document.getElementById('txtFilesPanel');
            if (!panel || panel.style.display === 'none') return;

            // 脚本文件tab激活时：粘贴文件到列表
            const filesTab = document.getElementById('txtTabFiles');
            if (filesTab && filesTab.style.display !== 'none') {
                // 如果焦点在搜索框内，不拦截
                if (document.activeElement && document.activeElement.id === 'txtFileSearchInput') return;
                const items = event.clipboardData?.items;
                if (!items) return;
                let pasted = false;
                const validExts = ['.txt', '.js', '.json', '.lua', '.py', '.sh'];
                for (const item of items) {
                    if (item.kind === 'file') {
                        const file = item.getAsFile();
                        if (!file) continue;
                        const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
                        if (validExts.includes(ext) || file.type === 'text/plain') {
                            const reader = new FileReader();
                            reader.onload = function(e) {
                                if (!currentProjectName) {
                                    alert('请先选择或创建一个项目！');
                                    return;
                                }
                                if (!txtFiles) txtFiles = [];
                                let fileName = file.name;
                                let counter = 1;
                                while (txtFiles.some(f => f.name === fileName)) {
                                    const dotIdx = file.name.lastIndexOf('.');
                                    fileName = dotIdx > 0 ? file.name.substring(0, dotIdx) + `(${counter})` + file.name.substring(dotIdx) : file.name + `(${counter})`;
                                    counter++;
                                }
                                txtFiles.push({ name: fileName, content: e.target.result });
                                updateTxtFilesList();
                                autoSaveProject();
                            };
                            reader.readAsText(file, 'UTF-8');
                            pasted = true;
                        }
                    }
                }
                if (pasted) event.preventDefault();
                return;
            }

            // 脚本解析tab激活时：粘贴文本到输入框
            const parserTab = document.getElementById('txtTabParser');
            if (!parserTab || parserTab.style.display === 'none') return;

            // 🔴 2026-09-09 修复：焦点在「其它可编辑元素」时（快速输入卡名框 quickCardInput、脚本编辑器
            //    scriptEditorTextarea、搜索框、记事本等），不劫持粘贴，交给浏览器默认行为（粘到当前光标处）。
            //    否则会出现「在别处粘贴却跑到上阵输入框、且生成结果被清空（parserResult 被覆盖）」的问题。
            const _ae = event.target || document.activeElement;
            const _isEditable = el => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true);
            if (_isEditable(_ae) && _ae.id !== 'parserInput') return;

            // 如果焦点已经在输入框内，让浏览器默认行为处理（插入到光标处）
            if (document.activeElement && document.activeElement.id === 'parserInput') return;

            const text = event.clipboardData?.getData('text');
            if (text && text.trim().length > 0) {
                const input = document.getElementById('parserInput');
                // 只有「整段脚本/阵容」（含「上阵：」或多行）才覆盖输入框；
                // 单个卡名等短片段在输入框已有内容时不接管，避免微调时被整框覆盖、生成结果被清空
                const _looksLikeScript = /上阵[：:]/.test(text) || text.trim().split(/\r?\n/).length > 1;
                if (!_looksLikeScript && input.value.trim()) return;
                event.preventDefault();
                input.value = text;
                input.focus();
                document.getElementById('parserResult').innerHTML = '<span style="color:#4caf50;">✅ 已粘贴文本，点击解析或生成</span>';
                updateRealTimeDamageReduction();
            }
        });

        // 解析文本并添加卡牌到手牌
        function parseTextAndAddCards() {
            const input = document.getElementById('parserInput').value.trim();
            const target = document.getElementById('parserHandTarget').value;
            const resultEl = document.getElementById('parserResult');
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('解析并添加手牌');

            if (!input) {
                resultEl.innerHTML = '<span style="color:#f44336;">请输入文本！</span>';
                return;
            }

            // 解析"上阵："后面的内容
            let heroNames = [];
            
            // 支持"上阵：英雄1,英雄2,..."格式
            const match = input.match(/上阵[：:]\s*(.+)/);
            if (match && match[1]) {
                // 按逗号分割，支持中英文逗号
                heroNames = match[1].split(/[,，]/).map(name => name.trim()).filter(name => name);
            } else {
                // 如果没有"上阵："，直接按逗号分割
                heroNames = input.split(/[,，]/).map(name => name.trim()).filter(name => name);
            }

            if (heroNames.length === 0) {
                resultEl.innerHTML = '<span style="color:#f44336;">未找到英雄名称！</span>';
                return null;
            }

            // 🟢 2026-11-06 脚本导入手牌边界：老马脚本里是短名（火炮/宝库/射线/潜艇），
            //   卡池/手牌统一用官方名 → 先转官方名再查 `.card-item[data-name]`，否则「火炮」查不到卡。
            if (typeof normalizeScriptCardNames === 'function') heroNames = normalizeScriptCardNames(heroNames);

            // 过滤融合卡（融合卡不能用于脚本，需拆分为单卡）
            // 🟢 2026-11-06 改为按「英雄名 components」判定，不再用「长度为4且为偶数 + 前2后2都是英雄」硬切：
            //    · 工程官方名本身就是 4 字、融合后是 8 字；
            //    · 「地精宝库」前两字「地精」恰是独立英雄，旧算法会把它误判成融合卡整张丢弃（用户实测）。
            const filteredFusion = [];
            heroNames = heroNames.filter(name => {
                const parts = (typeof getFusionParts === 'function') ? getFusionParts(name) : null;
                if (parts && parts.length >= 2) {
                    filteredFusion.push(name);
                    return false;
                }
                return true;
            });

            // 限制最多10张
            let overLimitCards = [];
            if (heroNames.length > 10) {
                overLimitCards = heroNames.slice(10);
                heroNames = heroNames.slice(0, 10);
            }

            // 精灵类卡统一排到最后（保持各自原有相对顺序）
            const handJingLingNames = ['冰精灵', '光精灵', '魔精灵', '木精灵', '土精灵', '雷精灵', '暗精灵', '幻精灵', '魂精灵', '彩精灵'];
            heroNames = [
                ...heroNames.filter(name => !handJingLingNames.some(jl => name.includes(jl))),
                ...heroNames.filter(name => handJingLingNames.some(jl => name.includes(jl)))
            ];

            // 获取目标手牌数组
            const targetHand = target === 'my' ? myHandCards : teammateHandCards;

            // 查找并添加卡牌
            let addedCount = 0;
            let notFoundCards = [];
            let duplicateCards = [];

            heroNames.forEach(heroName => {
                // 在卡池中查找卡牌
                const cardEl = document.querySelector(`.card-item[data-name="${heroName}"]`);
                
                if (!cardEl) {
                    notFoundCards.push(heroName);
                    return;
                }

                const cardId = cardEl.dataset.id;
                const cardType = cardEl.dataset.type;
                const isEngineering = cardEl.dataset.engineering === 'true';
                const profession = cardEl.dataset.profession;

                // 检查是否已在手牌中
                if (targetHand.some(c => c.id === cardId) || handHasIdentity(targetHand, heroName)) {
                    duplicateCards.push(heroName);
                    return;
                }

                // 检查手牌是否已满
                if (targetHand.length >= MAX_HAND_CARDS) {
                    return;
                }

                // 添加到手牌
                targetHand.push({
                    id: cardId,
                    name: heroName,
                    placed: null,
                    isEngineering,
                    profession,
                    type: cardType
                });
                addedCount++;
            });

            // 更新手牌显示
            updateHandDisplay(target);
            
            // 更新卡牌等级徽章显示
            updateAllCardLevelBadges();
            
            // 保存项目
            autoSaveProject();
            
            // 调试：检查手牌数据

            // 显示结果
            let resultHtml = '';
            if (addedCount > 0) {
                resultHtml += `<span style="color:#4caf50;">✅ 成功添加 ${addedCount} 张卡牌到${target === 'my' ? '我的手牌' : '队友手牌'}</span>`;
            }
            if (filteredFusion.length > 0) {
                resultHtml += `<br><span style="color:#9c27b0;">🚫 已过滤融合卡：${filteredFusion.join('、')}（融合卡需拆分为单卡）</span>`;
            }
            if (overLimitCards.length > 0) {
                resultHtml += `<br><span style="color:#ff5722;">⚠️ 超出10张上限，已忽略：${overLimitCards.join('、')}</span>`;
            }
            if (duplicateCards.length > 0) {
                resultHtml += `<br><span style="color:#ff9800;">⚠️ 重复卡牌：${duplicateCards.join('、')}</span>`;
            }
            if (notFoundCards.length > 0) {
                resultHtml += `<br><span style="color:#f44336;">❌ 未找到：${notFoundCards.join('、')}</span>`;
            }

            resultEl.innerHTML = resultHtml;
        }

        // 活动脚本生成功能
        // 读取手牌到脚本输入框：取「分配到手牌」所选那份，融合卡自动取主卡，只填不生成（生成由用户自行选择）
        function importHandToParser() {
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('读取手牌到脚本框');
            const targetSel = document.getElementById('parserHandTarget');
            const target = targetSel ? (targetSel.value || 'my') : 'my';
            const isTeammate = (target === 'teammate');
            const src = isTeammate
                ? (typeof teammateHandCards !== 'undefined' ? teammateHandCards : [])
                : (typeof myHandCards !== 'undefined' ? myHandCards : []);
            if (!src || !src.length) {
                const r = document.getElementById('parserResult');
                if (r) r.innerHTML = '<span style="color:#ffb74d;">⚠️ 「' + (isTeammate ? '队友手牌' : '我的手牌') + '」为空，无法读取。请先在卡池点选加入手牌。</span>';
                return;
            }
            const names = src.map(c => (c && c.name) ? c.name : '').filter(Boolean)
                .map(n => (typeof getMainCardName === 'function') ? getMainCardName(n) : n);
            const seen = new Set(); const uniq = [];
            names.forEach(n => { if (!seen.has(n)) { seen.add(n); uniq.push(n); } });
            // 🔴 2026-09-09 读取手牌统一排序：复现活动脚本「正确部署顺序」
            //   工程卡(置前) → 主战卡前3 → 加速卡(蛇女加速优先级前2，占4-5位) → 蛇女(第6) → 主战余/其余加速 → 精灵(最后)
            //   规则来源：活动脚本生成器 sheNvPriority（火灵>虎弓>风灵>冰鸟>后羿>小野>天使>水灵），加速卡放4-5位、蛇女固定第6位。
            //   小野/凤凰按活动脚本规则属主战（可能进前3），不参与"无敌链置后"——隐藏榜的无敌链置后由隐藏榜生成器独立处理（见 6891 后）。
            //   加速卡超过2张时只取优先级最高2张占4-5位，其余加速卡与多余主战一并移到蛇女之后（保证蛇女精确第6，与活动脚本生成器 arrangedCards 一致）。
            const _jlSet = ['冰精灵','光精灵','魔精灵','木精灵','土精灵','雷精灵','暗精灵','幻精灵','魂精灵','彩精灵'];
            const _gcSet = ['火炮','咬人娃娃','潜艇','宝库','射线'];
            const _sheNvPriority = ['火灵','虎弓','风灵','冰鸟','后羿','小野','天使','水灵']; // 蛇女加速优先级
            const _isJ = n => _jlSet.some(j => n.includes(j));
            const _isG = n => _gcSet.some(g => n.includes(g));
            const _isShe = n => n.includes('蛇女');
            const _isAccel = n => !_isJ(n) && !_isG(n) && !_isShe(n) && _sheNvPriority.some(p => n.includes(p));
            const _accelCmp = (a, b) => {
                const ia = _sheNvPriority.findIndex(p => a.includes(p));
                const ib = _sheNvPriority.findIndex(p => b.includes(p));
                return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
            };
            const _accelAll = uniq.filter(_isAccel).sort(_accelCmp);
            const _accelFront = _accelAll.slice(0, 2);   // 加速卡前2张，占 4-5 位
            // 🔴 2026-09-09 修复：_isMain 只排除「加速前2张」，其余加速卡（如水灵，常排第3+）必须归主战组，
            //    否则会像之前那样被整体排除且未 push 而丢失（表现：水灵读取不到 / 阵容读取不完整）。
            const _isMain = n => !_isJ(n) && !_isG(n) && !_isShe(n) && !_accelFront.some(f => f === n); // 主战（含凤凰、含未进top2的加速卡如水灵/风灵/小野）
            const _mainCards = uniq.filter(_isMain);
            const _mainFront = _mainCards.slice(0, 3);   // 前3位主战卡
            const _mainRest = _mainCards.slice(3);        // 多余主战卡（移到蛇女之后）
            const _gGc = uniq.filter(_isG); // 工程卡：生成器单独满上、不占6位置，保留并置前
            const _gShe = uniq.filter(_isShe);
            const _gJl = uniq.filter(_isJ);
            uniq.length = 0;
            uniq.push(..._gGc, ..._mainFront, ..._accelFront, ..._gShe, ..._mainRest, ..._gJl);
            // 🔴 2026-09-09 自动读取规则：小野/凤凰为无敌链替代卡，垫在所有非精灵卡之后、精灵之前（开局不上阵）；
            //   手动输入时此规则不生效（buildScriptBase 按输入顺序），仅自动读取时保证排最后。
            {
                const _xyFh = uniq.filter(n => n.includes('小野') || n.includes('凤凰'));
                if (_xyFh.length) {
                    const _nonXY = uniq.filter(n => !n.includes('小野') && !n.includes('凤凰'));
                    const _jl = _nonXY.filter(n => _isJ(n));
                    const _nonXYNonJl = _nonXY.filter(n => !_isJ(n));
                    uniq.length = 0;
                    uniq.push(..._nonXYNonJl, ..._xyFh, ..._jl); // 非精灵其他卡 → 小野/凤凰 → 精灵(最末)
                }
            }
            const input = document.getElementById('parserInput');
            if (input) {
                // 读取手牌时自动把非精灵卡（含工程卡）填到魔化行（精灵不上卡槽、也不魔化）
                const jingLingNames = ['冰精灵','光精灵','魔精灵','木精灵','土精灵','雷精灵','暗精灵','幻精灵','魂精灵','彩精灵'];
                const moHuaNames = uniq.filter(n => !jingLingNames.some(jl => n.includes(jl)));
                input.value = '上阵：' + uniq.join(',')
                    + '\n魔化：' + moHuaNames.join(',')
                    + '\n皮肤：'
                    + '\n主战车：'
                    + '\n副战车：';
                // 读取后把精灵卡排到上阵行最后
                sortParserDeploySpiritsLast(input, true);
                if (typeof updateRealTimeDamageReduction === 'function') updateRealTimeDamageReduction();
            }
            if (typeof switchTxtPanelTab === 'function') switchTxtPanelTab('parser');
            const r = document.getElementById('parserResult');
            if (r) r.innerHTML = '<span style="color:#4caf50;">✅ 已从「' + (isTeammate ? '队友手牌' : '我的手牌') + '」读取 ' + uniq.length + ' 张（融合卡已自动取主卡），已填入输入框。请选择下方按钮生成对应脚本。</span>';
        }

        // 粘贴到脚本输入框时，若只有「上阵：」一行（首行），自动在末尾补 4 行模板（避免手打）
        // 已包含魔化/皮肤/主战车/副战车任一行的不补（说明是完整脚本）
        document.addEventListener('paste', function(e){
            const t = e.target;
            if(!t || t.id !== 'parserInput') return;
            setTimeout(()=>{
                const v = t.value;
                if(!v) return;
                const firstLine = v.split('\n').find(l => l.trim()) || '';
                if(!/^上阵[：:]/.test(firstLine)) return;   // 首行不是「上阵：」不补（可能粘贴别处文本）
                if(!/^(魔化|皮肤|主战车|副战车)[：:]/m.test(v)) {   // 已含模板行则不补
                    t.value = v.trimEnd() + '\n魔化：\n皮肤：\n主战车：\n副战车：';
                }
                // 粘贴后光标落在末尾（不在上阵行），防抖排序会被光标检查跳过，这里强制排一次
                sortParserDeploySpiritsLast(t, true);
            }, 0);
        }, false);

        // ==================== 活动脚本 / 隐藏榜脚本（已拆成两套独立逻辑） ====================
        // 隐藏榜：规则长期稳定，基本不再改动。
        // 活动：每期活动都可能调整。
        // 两者共用「输入解析 + 基础时间轴」buildScriptBase，差异部分各自独立：
        //   · 隐藏榜专属：buildHiddenSwitchPart（无敌链/切卡）+ 00:01 行光葫芦
        //   · 活动专属：见 parseActivityScript 内的「活动专属区」
        // 👉 以后改活动脚本只动 parseActivityScript / 活动专属区，不要动 buildHiddenSwitchPart。
        function buildScriptBase(isHidden) {
            const input = document.getElementById('parserInput').value.trim();
            const resultEl = document.getElementById('parserResult');

            if (!input) {
                resultEl.innerHTML = '<span style="color:#f44336;">请输入文本！</span>';
                return null;
            }

            // 按行分割输入
            const lines = input.split('\n').map(line => line.trim()).filter(line => line);
            
            // 解析"上阵："后面的内容
            let heroNames = [];
            let zhenZhanLine = '';
            let otherLines = []; // 魔化、皮肤、主战车、副战车等行
            let moHuaCards = []; // 魔化的卡牌列表
            
            lines.forEach((line, index) => {
                if (line.match(/^上阵[：:]/)) {
                    zhenZhanLine = line;
                    const match = line.match(/上阵[：:]\s*(.+)/);
                    if (match && match[1]) {
                        heroNames = match[1].split(/[,，]/).map(name => name.trim()).filter(name => name);
                    }
                } else if (line.match(/^魔化[：:]/)) {
                    otherLines.push(line);
                    // 提取魔化的卡牌名称
                    const match = line.match(/魔化[：:]\s*(.+)/);
                    if (match && match[1]) {
                        moHuaCards = match[1].split(/[,，]/).map(name => name.trim()).filter(name => name);
                    }
                } else if (line.match(/^(皮肤|主战车|副战车)[：:]/)) {
                    otherLines.push(line);
                } else if (index === 0 && !line.match(/^(魔化|皮肤|主战车|副战车)[：:]/)) {
                    // 没有"上阵："前缀时，直接解析第一行作为卡牌列表
                    heroNames = line.split(/[,，]/).map(name => name.trim()).filter(name => name);
                }
            });

            // 没有"上阵："时，自动补上
            if (heroNames.length > 0 && !zhenZhanLine) {
                zhenZhanLine = '上阵：' + heroNames.join(',');
            }

            if (heroNames.length === 0) {
                resultEl.innerHTML = '<span style="color:#f44336;">未找到英雄名称！</span>';
                return null;
            }

            // 过滤融合卡（融合卡不能用于脚本，需拆分为单卡）
            // 🟢 2026-11-06 改为按「英雄名 components」判定，不再用「长度为4且为偶数 + 前2后2都是英雄」硬切：
            //    · 工程官方名本身就是 4 字、融合后是 8 字；
            //    · 「地精宝库」前两字「地精」恰是独立英雄，旧算法会把它误判成融合卡整张丢弃（用户实测）。
            const filteredFusion = [];
            heroNames = heroNames.filter(name => {
                const parts = (typeof getFusionParts === 'function') ? getFusionParts(name) : null;
                if (parts && parts.length >= 2) {
                    filteredFusion.push(name);
                    return false;
                }
                return true;
            });

            if (heroNames.length === 0 && filteredFusion.length > 0) {
                resultEl.innerHTML = '<span style="color:#9c27b0;">🚫 输入的均为融合卡，已过滤。融合卡需拆分为单卡后重新输入。</span>';
                return null;
            }

            // 超出10张上限提示
            let overLimitCards = [];
            if (heroNames.length > 10) {
                overLimitCards = heroNames.slice(10);
                heroNames = heroNames.slice(0, 10);
            }

            // 精灵类卡名列表（精灵不占位置，跳过）
            const jingLingNames = ['冰精灵', '光精灵', '魔精灵', '木精灵', '土精灵', '雷精灵', '暗精灵', '幻精灵', '魂精灵', '彩精灵'];
            // 工程类卡名列表（工程卡不占6位置，单独满）
            const gongChengNames = ['火炮', '咬人娃娃', '潜艇', '宝库', '射线'];

            // 精灵类卡统一排到最后（非精灵保持原相对顺序，精灵也保持原相对顺序）
            heroNames = [
                ...heroNames.filter(name => !jingLingNames.some(jl => name.includes(jl))),
                ...heroNames.filter(name => jingLingNames.some(jl => name.includes(jl)))
            ];
            // 上阵行按重排后的顺序重建，保证输出的"上阵："也是精灵在最后
            if (zhenZhanLine) zhenZhanLine = '上阵：' + heroNames.join(',');

            // 检查是否有工程卡
            const hasGongCheng = heroNames.some(name => gongChengNames.some(gc => name.includes(gc)));
            
            // 分离工程卡和非工程卡
            const gongChengCards = heroNames.filter(name => gongChengNames.some(gc => name.includes(gc)));
            // 过滤掉精灵类和工程卡，取前6张
            const filteredCards = heroNames.filter(name => {
                if (jingLingNames.some(jl => name.includes(jl))) return false;
                if (gongChengNames.some(gc => name.includes(gc))) return false;
                return true;
            });
            const first6 = filteredCards.slice(0, 6);
            
            // 检查是否有魔精灵、光精灵、木精灵、魂精灵
            const hasMoJingLing = heroNames.some(name => name.includes('魔精灵'));
            const hasLongWang = heroNames.some(name => name.includes('龙王'));
            const hasGuangJingLing = heroNames.some(name => name.includes('光精灵'));
            const hasMuJingLing = heroNames.some(name => name.includes('木精灵'));
            const hasHunJingLing = heroNames.some(name => name.includes('魂精灵'));
            const hasLeiJingLing = heroNames.some(name => name.includes('雷精灵'));
            const hasHuanJingLing = heroNames.some(name => name.includes('幻精灵'));
            // 检查是否有蛇女
            const hasSheNv = heroNames.some(name => name.includes('蛇女'));
            // 检查是否有飞机和大圣（同排机制）
            const hasFeiJi = heroNames.some(name => name.includes('飞机'));
            const hasDaSheng = heroNames.some(name => name.includes('大圣'));
            const hasTongPai = hasFeiJi && hasDaSheng;

            // 构建输出
            // 第一部分：原样输出输入的行
            let output = '';
            if (zhenZhanLine) {
                output += zhenZhanLine + '\n';
            }
            // 始终输出魔化、皮肤、主战车、副战车这几行
            const defaultLines = ['魔化：', '皮肤：', '主战车：', '副战车：'];
            // 活动/隐藏榜：魔化栏默认自动填入「除精灵外的所有卡」（用户自己填了魔化行则以用户为准）
            const moHuaAutoList = heroNames.filter(name => !jingLingNames.some(jl => name.includes(jl)));
            defaultLines.forEach(defaultLine => {
                // 检查输入中是否有这一行
                const foundLine = otherLines.find(line => line.startsWith(defaultLine.replace('：', '')));
                if (foundLine) {
                    output += foundLine + '\n';
                } else if (defaultLine === '魔化：' && moHuaAutoList.length) {
                    // 同步进 moHuaCards，后面上卡等级就会按"有魔化"判成上4级
                    moHuaCards = moHuaAutoList.slice();
                    output += '魔化：' + moHuaAutoList.join(',') + '\n';
                } else {
                    output += defaultLine + '\n';
                }
            });

            // 提醒用户核对魔化行（已默认全填非精灵卡）
            remindMoHua(moHuaCards);

            // 空一行
            output += '\n';
            
            // 构建上卡字符串
            // 如果有光精灵就上3级（魔化的卡上4级），否则上满
            let shangKaStr = '';
            
            // 辅助函数：判断卡牌是否在魔化列表中
            const isMoHua = (name) => moHuaCards.some(mh => name.includes(mh) || mh.includes(name));
            
            // 蛇女加速优先级：火灵 > 虎弓 > 风灵 > 后羿 > 小野 > 天使 > 水灵
            // 有蛇女时优先级最高的2张卡放第4、5位，蛇女固定第6位
            // 🔴 2026-09-09 用户指定顺序：冰鸟插在「风灵」之后、「后羿」之前
            //   小野/凤凰为无敌链替代卡，不参与加速优先级（永远垫后），故从 sheNvPriority 排除；垫后由 importHandToParser 自动读取时完成
            const sheNvPriority = ['火灵', '虎弓', '风灵', '冰鸟', '后羿', '天使', '水灵'];
            const priorityCards = sheNvPriority.filter(p =>
                filteredCards.some(name => name.includes(p))
            ).map(p => filteredCards.find(name => name.includes(p)));
            const sheNvCards = filteredCards.filter(name => name.includes('蛇女'));

            // 构建上卡列表
            let arrangedCards = [];
            if (hasSheNv) {
                // 有蛇女：第4-5位放优先级最高的2张，第6位蛇女，前3位放剩余卡
                const top2 = priorityCards.slice(0, 2);
                const restPriority = priorityCards.slice(2);
                const nonPriorityNonGongCheng = filteredCards.filter(name =>
                    !priorityCards.some(p => p === name) && !name.includes('蛇女') &&
                    !gongChengNames.some(gc => name.includes(gc))
                );
                const first3 = [...restPriority, ...nonPriorityNonGongCheng].slice(0, 3);
                arrangedCards.push(...first3);      // 前3位
                arrangedCards.push(...top2);        // 第4-5位：优先级最高2张
                arrangedCards.push(...sheNvCards);  // 第6位：蛇女
            } else {
                // 没有蛇女，正常上卡（取前6张）
                arrangedCards = [...first6];
            }

            // 生成上卡字符串
            // 隐藏榜：🔴 2026-09-09 起开局上卡统一「上XX满」（原：魔化的卡上4级、不魔化上3级）
            // 活动（不变）：有光精灵→魔化4级/其他3级；无光精灵→全满
            arrangedCards.forEach(name => {
                if (isHidden) {
                    shangKaStr += `上${name}满,`;
                } else if (hasGuangJingLing) {
                    const level = isMoHua(name) ? '4级' : '3级';
                    shangKaStr += `上${name}${level},`;
                } else {
                    shangKaStr += `上${name}满,`;
                }
            });

            // 工程卡加在最后（第7位）
            if (hasGongCheng) {
                gongChengCards.forEach(name => {
                    // 隐藏榜同样统一「上XX满」
                    if (isHidden) {
                        shangKaStr += `上${name}满,`;
                    } else if (hasGuangJingLing) {
                        const level = isMoHua(name) ? '4级' : '3级';
                        shangKaStr += `上${name}${level},`;
                    } else {
                        shangKaStr += `上${name}满,`;
                    }
                });
            }

            // 第一行脚本
            // 如果有蛇女，加"强制顺序上卡,"
            const qiangZhiStr = hasSheNv ? '强制顺序上卡,' : '';
            // 如果有飞机和大圣同排，加"飞机大圣同排,"
            const tongPaiStr = hasTongPai ? '飞机大圣同排,' : '';
            // 光葫芦（仅隐藏榜）：对上阵的卡逐张生成"光葫芦{卡名}"，顺序与上卡一致（6张非工程 + 工程卡第7位）
            //   有"强制顺序上卡"时排在其后，没有则放在开头
            let guangHuLuStr = '';
            if (isHidden && hasGuangJingLing) {
                const guangHuLuCards = hasGongCheng ? [...arrangedCards, ...gongChengCards] : [...arrangedCards];
                guangHuLuStr = guangHuLuCards.map(name => '光葫芦' + name + ',').join('');
            }
            output += `00:01,${qiangZhiStr}${guangHuLuStr}${tongPaiStr}${shangKaStr}\n`;
            
            // 如果有光精灵，添加光精灵输出
            // 光精灵次数 = 20 - 魔化卡数量（最少1次）
            if (hasGuangJingLing) {
                const guangJingLingCount = Math.max(1, 20 - moHuaCards.length);
                output += `00:55,每0.1秒共${guangJingLingCount}次光精灵,关闭验光\n`;
            }

            // 龙王：没有魔精灵时，01:20下龙王上龙王不满
            if (hasLongWang && !hasMoJingLing) {
                output += '01:20,下龙王,上龙王不满,\n';
            }

            // 同排机制：飞机+大圣
            if (hasTongPai) {
                if (hasGuangJingLing) {
                    output += '01:20,下大圣,上大圣4级,光葫芦大圣,关闭验光,\n';
                } else {
                    output += '01:20,下大圣,上大圣满,\n';
                }
            }

            // 如果有魔精灵、木精灵、魂精灵，添加到同一行
            const jingLing01_25 = [];
            if (hasLeiJingLing) jingLing01_25.push('每0.1秒共5000次雷精灵');
            if (hasMoJingLing) jingLing01_25.push('每5秒共5000次魔精灵');
            if (hasMuJingLing) jingLing01_25.push('每3秒共5000次木精灵');
            if (hasHunJingLing) jingLing01_25.push('每3秒共5000次魂精灵');
            if (jingLing01_25.length > 0) {
                output += '01:25,' + jingLing01_25.join(',') + ',\n';
            }

            // 龙王+幻精灵同时存在时，01:40重复01:25的精灵操作并加换强袭
            if (hasLongWang && hasHuanJingLing) {
                if (jingLing01_25.length > 0) {
                    output += '01:40,换强袭,' + jingLing01_25.join(',') + ',\n';
                } else {
                    output += '01:40,换强袭,\n';
                }
            }

            // —— 以上是活动/隐藏榜共用的基础时间轴 ——
            return {
                output: output,
                arrangedCards: arrangedCards,
                gongChengCards: gongChengCards,
                heroNames: heroNames,
                gongChengNames: gongChengNames,
                jingLingNames: jingLingNames,
                overLimitCards: overLimitCards,
                hasLeiJingLing: hasLeiJingLing,
                hasMoJingLing: hasMoJingLing,
                hasMuJingLing: hasMuJingLing,
                hasHunJingLing: hasHunJingLing
            };
        }

        // 隐藏榜专属：无敌链逻辑（小野8秒无敌 → 凤凰6秒无敌）
        // ⚠️ 这段是隐藏榜长期稳定的规则，改活动脚本时不要动这里。
        function buildHiddenSwitchPart(ctx) {
            const arrangedCards = ctx.arrangedCards;
            const heroNames = ctx.heroNames;
            const gongChengNames = ctx.gongChengNames;
            const jingLingNames = ctx.jingLingNames;
            const hasLeiJingLing = ctx.hasLeiJingLing;
            const hasMoJingLing = ctx.hasMoJingLing;
            const hasMuJingLing = ctx.hasMuJingLing;
            const hasHunJingLing = ctx.hasHunJingLing;
            let output = '';

            // 第一张卡名（arrangedCards的第一张）
            const firstCardName = arrangedCards[0] || '第一张卡';
            // 凤凰/小野检测：区分"携带"（在牌库中）和"上阵"（在arrangedCards中）
            // 只有携带但没有上阵的卡才需要切卡提示
            const fengHuangCarried = heroNames.some(name => name.includes('凤凰'));
            const xiaoYeCarried = heroNames.some(name => name.includes('小野'));
            const fengHuangDeployed = arrangedCards.some(name => name.includes('凤凰'));
            const xiaoYeDeployed = arrangedCards.some(name => name.includes('小野'));

            // 非工程非精灵卡数量
            const nonGongChengNonJingLingCount = heroNames.filter(name =>
                !gongChengNames.some(gc => name.includes(gc)) &&
                !jingLingNames.some(jl => name.includes(jl))
            ).length;

            // 情况1：小野携带但没上阵 + 凤凰携带但没上阵 + 卡>6张 → 02:26上下小野 + 02:38上下凤凰（小野扛02:30 boss）
            // 情况2：只有凤凰没有小野（凤凰携带但没上阵，小野未携带）→ 02:26上凤凰扛02:30 boss，02:31下凤凰恢复
            // 情况3：小野携带但没上阵 + 凤凰已上阵 → 02:36下凤凰上小野（不切回）
            // 情况4：小野已上阵 + 凤凰携带但没上阵 → 02:38下小野上下凤凰（切回小野）
            // 情况5：其他情况不切卡（没携带的不切）

            const xiaoYeNotInBattle = xiaoYeCarried && !xiaoYeDeployed;
            const fengHuangNotInBattle = fengHuangCarried && !fengHuangDeployed;

            // 精灵字符串：切卡回"上满"后紧接打精灵
            const jlArr = [];
            if (hasLeiJingLing) jlArr.push('每0.1秒共5000次雷精灵');
            if (hasMoJingLing) jlArr.push('每5秒共5000次魔精灵');
            if (hasMuJingLing) jlArr.push('每3秒共5000次木精灵');
            if (hasHunJingLing) jlArr.push('每3秒共5000次魂精灵');
            const jlStr = jlArr.length > 0 ? ',' + jlArr.join(',') : '';

            // 02:26-02:31 上下小野（小野没上阵 + 凤凰没上阵或未携带 + 卡>6张）
            const needXiaoYeSwitch = xiaoYeNotInBattle && !fengHuangDeployed && nonGongChengNonJingLingCount > 6;
            if (needXiaoYeSwitch) {
                output += `02:26,下${firstCardName},上小野满${jlStr},\n`;
                output += `02:31,下小野,上${firstCardName}满${jlStr},\n`;
            }

            // 情况3：小野没上阵 + 凤凰携带且已上阵（凤凰被手动写进前6，开局就在阵上）
            // 🔴 2026-09-09 规则：小野优先上（扛 02:30），凤凰只在 02:50 用——凤凰开局在阵也要先换下给小野
            const needFengHuangToXiaoYe = xiaoYeNotInBattle && fengHuangCarried && fengHuangDeployed;
            if (needFengHuangToXiaoYe) {
                output += `02:26,下凤凰,上小野满${jlStr},\n`;   // 小野优先上，扛 02:30
                output += `02:31,下小野,上凤凰满${jlStr},\n`;   // 换回凤凰，满级待命 02:50
                output += `02:50,下凤凰,上小野满${jlStr},\n`;   // 扛完 02:50，凤凰下场，小野补位
            }

            // 凤凰上下（情况1/情况2/情况4）
            // 情况1：小野没上阵+凤凰没上阵+卡>6 → 02:44下{第一张卡}上凤凰3级 → 02:49上凤凰满 → 02:50下凤凰上{第一张卡}满接精灵
            // 情况2：只有凤凰没有小野（凤凰没上阵，小野未携带）→ 同样 02:44/02:49/02:50 三段（凤凰只扛 02:50，02:30 无人扛）
            // 情况4：小野已上阵+凤凰没上阵 → 同上三段，用「小野」做切换卡（最后切回小野接精灵）
            const needFengHuangOnlySwitch = fengHuangNotInBattle && !xiaoYeCarried;  // 情况2：只有凤凰没有小野
            const needFengHuangSwitch = fengHuangNotInBattle && (needXiaoYeSwitch || xiaoYeDeployed || needFengHuangOnlySwitch);
            if (needFengHuangSwitch) {
                if (needXiaoYeSwitch) {
                    // 情况1：小野是切换进来的，02:31已下小野并接了精灵；🔴 2026-09-09 凤凰改为三段（02:44/02:49/02:50，先3级后满）
                    output += `02:44,下${firstCardName},上凤凰3级,\n`;
                    output += `02:49,上凤凰满,\n`;
                    output += `02:50,下凤凰,上${firstCardName}满${jlStr},\n`;
                } else if (xiaoYeDeployed) {
                    // 情况4：小野本来在阵容，用小野上下凤凰，最后切回小野接精灵（同样改三段）
                    output += `02:44,下小野,上凤凰3级,\n`;
                    output += `02:49,上凤凰满,\n`;
                    output += `02:50,下凤凰,上小野满${jlStr},\n`;
                } else if (needFengHuangOnlySwitch) {
                    // 情况2：只有凤凰没有小野（没小野扛 02:30）→ 🔴 凤凰只扛 02:50，同样用三段（02:44/02:49/02:50）
                    output += `02:44,下${firstCardName},上凤凰3级,\n`;
                    output += `02:49,上凤凰满,\n`;
                    output += `02:50,下凤凰,上${firstCardName}满${jlStr},\n`;
                }
            }

            const hasAnySwitch = needXiaoYeSwitch || needFengHuangSwitch || needFengHuangToXiaoYe || needFengHuangOnlySwitch;
            // 切卡提示：有凤凰/小野需要切卡时统一提示（仅隐藏榜）
            const needXiaoYeAlert = needXiaoYeSwitch;
            const needFengHuangAlert = needFengHuangSwitch;
            const needFengHuangToXiaoYeAlert = needFengHuangToXiaoYe;
            const needFengHuangOnlyAlert = needFengHuangOnlySwitch;
            if (needFengHuangAlert || needXiaoYeAlert || needFengHuangToXiaoYeAlert || needFengHuangOnlyAlert) {
                setTimeout(() => {
                    alert('⚠️ 检查到有凤凰或小野，可能要切卡\n\n请注意：\n1. 请根据实际情况修改需要上下的卡\n2. 请根据自身情况修改上下卡时间\n3. 不需要上下卡的请自行删除即可');
                }, 100);
            }
            return output;
        }

        // 🔴 老马脚本兼容：官方4字工程卡名 → 老马短名。仅脚本生成输出时转换；
        //    识别 / 显示 / 手牌仍用官方名（邪能火炮等），生成的脚本一律适配老马（火炮等）。
        function toLaoMaScriptName(s) {
            if (!s) return s;
            // 统一走 app-core 的唯一映射（官方名 → 老马短名），避免两处表各自维护漂移。
            // 8 字融合名同样适用：邪能火炮侏儒射线 → 火炮射线。
            if (typeof toLamaHeroName === 'function') return toLamaHeroName(s);
            const MAP = { '邪能火炮':'火炮', '地精宝库':'宝库', '侏儒射线':'射线', '微型潜艇':'潜艇' };
            return String(s).replace(/邪能火炮|地精宝库|侏儒射线|微型潜艇/g, m => MAP[m] || m);
        }

        // 共用收尾：计算总减伤 + 渲染结果面板
        function finishScriptOutput(ctx, output, label) {
            output = toLaoMaScriptName(output);  // 🔴 生成脚本适配老马：官方工程卡名→短名
            const resultEl = document.getElementById('parserResult');
            const overLimitCards = ctx.overLimitCards;
            const arrangedCards = ctx.arrangedCards;
            const gongChengCards = ctx.gongChengCards;

            // 计算总减伤（只算实际上阵的卡：6张非工程+工程卡）
            loadDamageReductionData();
            const actualBattleCards = [...arrangedCards, ...gongChengCards];
            window._autoGenBattleCards = actualBattleCards;
            const totalDamageReduction = calculateDamageReductionForCards(actualBattleCards, 'my', window._autoGenDrTable || '我的');

            // 显示结果
            const overLimitHtml = overLimitCards.length > 0 ? `<div style="color:#ff5722;font-size:0.85rem;margin-bottom:8px;">⚠️ 超出10张上限，已忽略：${overLimitCards.join('、')}</div>` : '';
            resultEl.innerHTML = `
                <div style="background:rgba(0,0,0,0.3);padding:10px;border-radius:8px;margin-top:5px;">
                    <div style="color:#4caf50;font-weight:bold;margin-bottom:8px;">✅ ${label}脚本输出：</div>
                    ${overLimitHtml}
                    <div style="background:rgba(78,205,196,0.1);border:1px solid rgba(78,205,196,0.3);border-radius:6px;padding:8px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">
                        <span style="color:#4ecdc4;font-size:0.85rem;">🛡️ 总减伤：<strong id="autoGenDrValue" style="color:#fff;font-size:1rem;">${totalDamageReduction}</strong></span>
                        <select id="autoGenDrTable" onchange="recomputeAutoGenDr()" style="background:rgba(30,30,60,0.95);border:1px solid rgba(78,205,196,0.4);color:#fff;padding:4px 8px;border-radius:6px;font-size:0.8rem;">${drTableSelectOptions(window._autoGenDrTable || '我的')}</select>
                        <span style="color:rgba(255,255,255,0.5);font-size:0.75rem;">主界面「🛡️ 减伤」按钮设置每张卡的减伤洗炼值 · 支持多张减伤表，我的/队友可分开</span>
                    </div>
                    <textarea id="activityScriptTextarea" oninput="window._activityScriptOutput=this.value" style="width:100%;min-height:350px;color:#fff;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:8px;font-family:monospace;font-size:0.85rem;white-space:pre-wrap;word-break:break-all;resize:vertical;">${output.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</textarea>
                    <div style="display:flex;gap:8px;margin-top:10px;">
                        <button onclick="copyActivityScriptOutput()" style="background:linear-gradient(135deg,#4caf50,#2e7d32);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">📋 复制脚本</button>
                        <button onclick="showSaveScriptDialog('activity')" style="background:linear-gradient(135deg,#2196f3,#1565c0);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">💾 保存到项目</button>
                        <button onclick="saveActivityScriptToMa()" style="background:linear-gradient(135deg,#e65100,#bf360c);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;" title="保存到老马的活动脚本目录">💾 保存到老马</button>
                        <button onclick="shareScriptToWall('activity')" style="background:linear-gradient(135deg,#9c27b0,#7b1fa2);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">📢 分享到需求墙</button>
                        <button onclick="openLocalFilePublisher()" style="background:linear-gradient(135deg,#ff9800,#e65100);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;" title="从老马目录选择脚本文件发布到需求墙">📂 选择本地文件</button>
                    </div>
                </div>
            `;

            // 保存输出到全局变量供复制使用
            window._activityScriptOutput = output;
        }

        // 📜 活动脚本生成 —— 每期活动会调整，改这里（不会影响隐藏榜）
        function parseActivityScript() {
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('活动脚本生成');
            const ctx = buildScriptBase(false);
            if (!ctx) return;
            let output = ctx.output;
            // ===== 活动专属区 START（每期活动按需在这里加/减指令）=====
            // 例：output += '最大承伤次数，4\n';
            // ===== 活动专属区 END =====
            finishScriptOutput(ctx, output, '活动');
        }

        // 🎭 隐藏榜脚本生成 —— 规则长期稳定，非必要不改；与活动脚本互不影响
        function parseHiddenScript() {
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('隐藏榜脚本生成');
            const ctx = buildScriptBase(true);
            if (!ctx) return;
            let output = ctx.output;
            // ===== 隐藏榜专属区 START =====
            output += buildHiddenSwitchPart(ctx);
            // ===== 隐藏榜专属区 END =====
            finishScriptOutput(ctx, output, '隐藏榜');
        }

        // 复制活动脚本输出
        function copyActivityScriptOutput() {
            if (!window._activityScriptOutput) return;
            navigator.clipboard.writeText(window._activityScriptOutput).then(() => {
                const resultEl = document.getElementById('parserResult');
                resultEl.innerHTML += '<br><span style="color:#4caf50;">✅ 已复制到剪贴板！</span>';
            }).catch(err => {
                console.error('复制失败:', err);
            });
        }

        // 保存活动脚本到老马目录
        async function saveActivityScriptToMa() {
            const content = window._activityScriptOutput || document.getElementById('activityScriptTextarea')?.value;
            if (!content) { alert('没有可保存的脚本内容'); return; }
            if (!window.saveScriptToMaDir) { alert('此功能仅在桌面应用中可用\n\n需要先配置老马目录（左上角"APP本地设置"）'); return; }
            const defaultName = '活动脚本_' + new Date().toISOString().slice(0,10).replace(/-/g,'') + '.txt';
            const fileName = await askTextInputAsync({ title: '保存到老马', label: '脚本文件名（含扩展名）：', defaultValue: defaultName });
            if (!fileName) return;
            await window.saveScriptToMaDir('activity', fileName, content);
        }

        // 保存副本脚本到老马目录
        async function saveDungeonScriptToMa() {
            const content = window._dungeonScriptOutput || document.getElementById('dungeonScriptTextarea')?.value;
            if (!content) { alert('没有可保存的脚本内容'); return; }
            if (!window.saveScriptToMaDir) { alert('此功能仅在桌面应用中可用\n\n需要先配置老马目录（左上角"APP本地设置"）'); return; }
            const defaultName = '深海脚本_' + new Date().toISOString().slice(0,10).replace(/-/g,'') + '.txt';
            const fileName = await askTextInputAsync({ title: '保存到老马', label: '脚本文件名（含扩展名）：', defaultValue: defaultName });
            if (!fileName) return;
            await window.saveScriptToMaDir('coop', fileName, content);
        }

        // 深海脚本生成功能
        function parseDungeonScript() {
            const input = document.getElementById('parserInput').value.trim();
            const resultEl = document.getElementById('parserResult');
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('深海脚本生成');

            if (!input) {
                resultEl.innerHTML = '<span style="color:#f44336;">请输入文本！</span>';
                return;
            }

            const lines = input.split('\n').map(line => line.trim()).filter(line => line);
            let heroNames = [];
            let zhenZhanLine = '';
            let otherLines = []; // 魔化、皮肤、主战车、副战车等行
            let moHuaCards = []; // 魔化的卡牌列表

            lines.forEach((line, index) => {
                if (line.match(/^上阵[：:]/)) {
                    zhenZhanLine = line;
                    const match = line.match(/上阵[：:]\s*(.+)/);
                    if (match && match[1]) {
                        heroNames = match[1].split(/[,，]/).map(name => name.trim()).filter(name => name);
                    }
                } else if (line.match(/^魔化[：:]/)) {
                    otherLines.push(line);
                    // 提取魔化的卡牌名称
                    const match = line.match(/魔化[：:]\s*(.+)/);
                    if (match && match[1]) {
                        moHuaCards = match[1].split(/[,，]/).map(name => name.trim()).filter(name => name);
                    }
                } else if (line.match(/^(皮肤|主战车|副战车)[：:]/)) {
                    otherLines.push(line);
                } else if (index === 0 && !line.match(/^(魔化|皮肤|主战车|副战车)[：:]/)) {
                    // 没有"上阵："前缀时，直接解析第一行作为卡牌列表
                    heroNames = line.split(/[,，]/).map(name => name.trim()).filter(name => name);
                }
            });

            // 没有"上阵："时，自动补上
            if (heroNames.length > 0 && !zhenZhanLine) {
                zhenZhanLine = '上阵：' + heroNames.join(',');
            }

            if (heroNames.length === 0) {
                resultEl.innerHTML = '<span style="color:#f44336;">未找到英雄名称！</span>';
                return null;
            }

            // 过滤融合卡（融合卡不能用于脚本，需拆分为单卡）
            // 🟢 2026-11-06 改为按「英雄名 components」判定，不再用「长度为4且为偶数 + 前2后2都是英雄」硬切：
            //    · 工程官方名本身就是 4 字、融合后是 8 字；
            //    · 「地精宝库」前两字「地精」恰是独立英雄，旧算法会把它误判成融合卡整张丢弃（用户实测）。
            const filteredFusion = [];
            heroNames = heroNames.filter(name => {
                const parts = (typeof getFusionParts === 'function') ? getFusionParts(name) : null;
                if (parts && parts.length >= 2) {
                    filteredFusion.push(name);
                    return false;
                }
                return true;
            });

            if (heroNames.length === 0 && filteredFusion.length > 0) {
                resultEl.innerHTML = '<span style="color:#9c27b0;">🚫 输入的均为融合卡，已过滤。融合卡需拆分为单卡后重新输入。</span>';
                return null;
            }

            // 超出10张上限提示
            let overLimitCards = [];
            if (heroNames.length > 10) {
                overLimitCards = heroNames.slice(10);
                heroNames = heroNames.slice(0, 10);
            }

            // 卡牌分类
            const jingLingNames = ['冰精灵', '光精灵', '魔精灵', '木精灵', '土精灵', '雷精灵', '暗精灵', '幻精灵', '魂精灵', '彩精灵'];
            const gongChengNames = ['火炮', '咬人娃娃', '潜艇', '射线', '宝库'];

            // 🔴 2026-09-08 新排序规则（隐藏榜）：小野 / 凤凰是「到时间替换上去」的卡，不是开局上阵卡。
            //    顺序 = ①其他卡（非精灵、非小野、非凤凰）→ ②小野 → ③凤凰 → ④精灵卡（精灵仍排最后）。
            //    效果：其他卡够数时，小野/凤凰自然落在上阵位之后（不上阵，由 02:26 上小野 / 02:38 上凤凰 的切卡逻辑处理）；
            //          其他卡不足时小野优先补位上阵；小野永远排在凤凰前面，凤凰开局不上阵。
            const _isJL = name => jingLingNames.some(jl => name.includes(jl));
            const _isXY = name => name.includes('小野');
            const _isFH = name => name.includes('凤凰');
            heroNames = [
                ...heroNames.filter(name => !_isJL(name) && !_isXY(name) && !_isFH(name)),
                ...heroNames.filter(name => _isXY(name)),
                ...heroNames.filter(name => _isFH(name)),
                ...heroNames.filter(name => _isJL(name))
            ];
            // 上阵行按重排后的顺序重建，保证输出的"上阵："也是小野/凤凰在精灵之前、精灵在最后
            if (zhenZhanLine) zhenZhanLine = '上阵：' + heroNames.join(',');

            const hasSheNv = heroNames.some(name => name.includes('蛇女'));
            const hasHuoLing = heroNames.some(name => name.includes('火灵'));
            const hasTianShi = heroNames.some(name => name.includes('天使'));
            const hasFengLing = heroNames.some(name => name.includes('风灵'));
            const hasHuGong = heroNames.some(name => name.includes('虎弓'));
            const hasGuangJingLing = heroNames.some(name => name.includes('光精灵'));
            const hasMoJingLing = heroNames.some(name => name.includes('魔精灵'));
            const hasLeiJingLing = heroNames.some(name => name.includes('雷精灵'));
            const hasMuJingLing = heroNames.some(name => name.includes('木精灵'));
            const hasHunJingLing = heroNames.some(name => name.includes('魂精灵'));
            const hasHuanJingLing = heroNames.some(name => name.includes('幻精灵'));

            const hasSheXian = heroNames.some(name => name.includes('射线'));
            const hasBaoKu = heroNames.some(name => name.includes('宝库'));
            const hasGongCheng = heroNames.some(name => gongChengNames.some(gc => name.includes(gc))) || hasSheXian || hasBaoKu;

            // 过滤精灵和射线/宝库
            const filteredCards = heroNames.filter(name => {
                if (jingLingNames.some(jl => name.includes(jl))) return false;
                return true;
            });

            // 分离卡牌类型
            const gongChengCards = filteredCards.filter(name =>
                gongChengNames.some(gc => name.includes(gc)) || name.includes('射线') || name.includes('宝库')
            );
            const sheNvCards = filteredCards.filter(name => name.includes('蛇女'));

            // 循环卡：火灵、虎弓、天使（19下49上，逢9上逢0下）
            const cycleCardNames = [];
            if (hasHuoLing) cycleCardNames.push('火灵');
            if (hasHuGong) cycleCardNames.push('虎弓');
            if (hasTianShi) cycleCardNames.push('天使');
            const hasCycle = cycleCardNames.length > 0;

            // 蛇女加速优先级（第4、第5位）
            // 🔴 2026-09-09 用户指定顺序：冰鸟插在「风灵」之后、「后羿」之前
            const sheNvPriority = ['火灵', '虎弓', '风灵', '冰鸟', '后羿', '小野', '天使', '水灵'];
            const priorityCards = sheNvPriority.filter(p =>
                filteredCards.some(name => name.includes(p))
            ).map(p => filteredCards.find(name => name.includes(p)));

            // 构建上卡顺序
            // 工程卡不占6个位置，放在最上面，不参与强制顺序
            // 剩余6卡：有蛇女时，第4-5位放优先级最高的2张，第6位蛇女，前3位放其余卡
            let arrangedCards = [];
            let gongChengOrder = []; // 工程卡单独排
            
            if (hasSheNv) {
                // 有蛇女：第4-5位放优先级最高的2张，第6位蛇女，前3位放剩余卡
                const top2 = priorityCards.slice(0, 2); // 优先级最高的2张放第4-5位
                const restPriority = priorityCards.slice(2); // 剩余优先级卡
                // 前三位：剩余优先级卡 + 非优先级非工程非蛇女的卡
                // 🔴 2026-09-09 修正：与无蛇女分支一致，凤凰保留兜底（排序靠后，卡够时轮不到它），避免凑不满 6 张非工程
                const nonPriorityNonGongCheng = filteredCards.filter(name =>
                    !priorityCards.some(p => p === name) && !name.includes('蛇女') &&
                    !gongChengNames.some(gc => name.includes(gc)) && !name.includes('射线') && !name.includes('宝库')
                );
                const first3 = [...restPriority, ...nonPriorityNonGongCheng].slice(0, 3);
                
                arrangedCards.push(...first3);    // 前3位
                arrangedCards.push(...top2);       // 第4-5位：优先级最高2张
                arrangedCards.push(...sheNvCards); // 第6位：蛇女
            } else {
                // 无蛇女：工程卡单独放 gongChengOrder（最上面），非工程卡正常排
                // 🔴 2026-09-09 修正：此前直接把凤凰过滤掉 → 非工程凑不满 6 张时总数变成 5+1=6（有工程却只上 6 张）。
                //    现在凤凰保留在池中兜底：上方排序已把凤凰排在其他卡/小野之后，
                //    其他卡够 6 张时 slice(0,6) 会自然挤掉凤凰（仍不上阵）；不够时才由小野、凤凰依次补位，
                //    保证「6 张非工程 + 1 张工程 = 7 张」。
                const otherCards = filteredCards.filter(name =>
                    !gongChengNames.some(gc => name.includes(gc)) &&
                    !name.includes('射线') && !name.includes('宝库') &&
                    !name.includes('蛇女')
                );
                arrangedCards.push(...otherCards);
                // 注意：风灵/火灵/虎弓/天使/蛇女 已包含在 otherCards 中，切勿重复 push，否则重复占位置导致少上一张卡
            }

            // 有蛇女时，工程卡单独放最前面，不参与强制顺序
            if (hasSheNv) {
                gongChengOrder = [...gongChengCards];
                // arrangedCards 只保留非工程卡（6张）
                arrangedCards = arrangedCards.filter(name =>
                    !gongChengNames.some(gc => name.includes(gc)) && !name.includes('射线') && !name.includes('宝库')
                );
                arrangedCards = arrangedCards.slice(0, 6);
            } else {
                // 无蛇女：工程卡单独算（gongChengOrder），非工程卡固定取前6张；
                // 有工程卡时总上卡数 = 6张非工程 + 1张工程 = 7张，无工程卡时 = 6张
                gongChengOrder = [...gongChengCards];
                arrangedCards = arrangedCards.filter(name =>
                    !gongChengNames.some(gc => name.includes(gc)) && !name.includes('射线') && !name.includes('宝库') && !name.includes('蛇女')
                ).slice(0, 6);
            }

            // 🔴 2026-09-09 隐藏榜：小野/凤凰为无敌链替代卡，开局不上阵，统一移到 arrangedCards 末尾（蛇女之后）。
            //   读取手牌按活动脚本顺序排（小野凤凰可能进前3），此处独立重排保证隐藏榜正确，不依赖读取顺序。
            arrangedCards = [
                ...arrangedCards.filter(name => !name.includes('小野') && !name.includes('凤凰')),
                ...arrangedCards.filter(name => name.includes('小野')),
                ...arrangedCards.filter(name => name.includes('凤凰'))
            ];

            // 构建输出
            let output = '';

            // 头部信息
            if (zhenZhanLine) output += zhenZhanLine + '\n';
            // 保留用户输入的魔化、皮肤、主战车、副战车行，没有则输出默认空行（顺序与活动/隐藏榜一致）
            const defaultLines = ['魔化：', '皮肤：', '主战车：', '副战车：'];
            // 深海：未填魔化行时，默认把非精灵上阵卡填入魔化
            const moHuaAutoList = heroNames.filter(name => !jingLingNames.some(jl => name.includes(jl)));
            defaultLines.forEach(defaultLine => {
                const foundLine = otherLines.find(line => line.startsWith(defaultLine.replace('：', '')));
                if (foundLine) {
                    output += foundLine + '\n';
                } else if (defaultLine === '魔化：' && moHuaAutoList.length) {
                    moHuaCards = moHuaAutoList.slice();
                    output += '魔化：' + moHuaAutoList.join(',') + '\n';
                } else {
                    output += defaultLine + '\n';
                }
            });
            // 提醒用户核对魔化行（已默认全填非精灵卡）
            remindMoHua(moHuaCards);
            output += '\n';

            // 第1行 (时间1)
            let line1Parts = [];
            if (hasSheNv) line1Parts.push('强制顺序上卡');

            // 光葫芦（第1行）
            if (hasGuangJingLing) {
                // 火炮光葫芦
                if (gongChengCards.some(name => name.includes('火炮'))) {
                    line1Parts.push('光葫芦火炮');
                }
                // 风灵光葫芦（第一波特殊）
                if (hasFengLing) {
                    line1Parts.push('光葫芦风灵');
                }
                // 循环卡光葫芦（火灵、虎弓、天使）
                cycleCardNames.forEach(card => {
                    line1Parts.push('光葫芦' + card);
                });
            }

            // 上卡列表：工程卡先上（满），然后非工程卡按顺序
            if (hasSheNv) {
                // 工程卡先上，满，不参与强制顺序
                gongChengOrder.forEach(name => {
                    line1Parts.push('上' + name + '满');
                });
                // 非工程卡按强制顺序上，不满
                arrangedCards.forEach(name => {
                    line1Parts.push('上' + name);
                });
            } else {
                // 没有蛇女：工程卡先上（满），然后非工程卡全部满
                gongChengOrder.forEach(name => {
                    line1Parts.push('上' + name + '满');
                });
                arrangedCards.forEach(name => {
                    line1Parts.push('上' + name + '满');
                });
            }
            output += '1,' + line1Parts.join(',') + ',\n';

            // 第2行 (时间11) - 有蛇女时全满
            if (hasSheNv) {
                let line2Parts = [];
                gongChengOrder.forEach(name => {
                    line2Parts.push('上' + name + '满');
                });
                arrangedCards.forEach(name => {
                    line2Parts.push('上' + name + '满');
                });
                output += '11,' + line2Parts.join(',') + ',\n';
            }

            // 有幻精灵时，16波换龙心
            if (hasHuanJingLing) {
                output += '16,换龙心,\n';
            }

            // 第3行 (时间19) - 下循环卡（火灵、虎弓、天使）
            let line19Parts = [];
            cycleCardNames.forEach(card => {
                line19Parts.push('下' + card);
            });
            if (line19Parts.length > 0) {
                output += '19,' + line19Parts.join(',') + ',\n';
            }

            // 49波之后的循环
            const guangHuLuTargets = [];
            if (hasGuangJingLing) {
                cycleCardNames.forEach(card => {
                    guangHuLuTargets.push(card);
                });
            }

            const hasJingLingOps = hasLeiJingLing || hasMoJingLing || hasMuJingLing || hasHunJingLing;

            if (hasCycle || hasJingLingOps) {
                for (let wave = 49; wave <= 129; wave += 10) {
                    let upParts = [];

                    // 光葫芦 + 上循环卡
                    if (hasCycle) {
                        guangHuLuTargets.forEach(target => {
                            upParts.push('光葫芦' + target);
                        });
                    }
                    cycleCardNames.forEach(card => {
                        upParts.push('上' + card + '满');
                    });

                    // 精灵操作：逢9就打（>=49波）
                    if (hasLeiJingLing) upParts.push('每4秒共100次雷精灵');
                    if (hasMoJingLing) upParts.push('每4秒共100次魔精灵');
                    if (hasMuJingLing) upParts.push('每4秒共100次木精灵');
                    if (hasHunJingLing) upParts.push('每2秒共100次魂精灵');

                    if (upParts.length > 0) {
                        output += wave + ',' + upParts.join(',') + ',\n';
                    }

                    // 逢0停球 + 下循环卡
                    if (wave < 129) {
                        let stopParts = ['停球'];
                        if (hasCycle) {
                            cycleCardNames.forEach(card => {
                                stopParts.push('下' + card);
                            });
                        }
                        if (hasJingLingOps || hasCycle) {
                            output += (wave + 1) + ',' + stopParts.join(',') + ',\n';
                        }
                    }
                }
                // 130波停球
                if (hasJingLingOps) {
                    output += '130,停球,\n';
                }
            }

            // 计算总减伤（只算实际上阵的卡）
            loadDamageReductionData();
            let dungeonBattleCards = [];
            if (hasSheNv) {
                dungeonBattleCards = [...gongChengOrder, ...arrangedCards];
            } else {
                dungeonBattleCards = [...arrangedCards];
            }
            const totalDamageReduction = calculateDamageReductionForCards(dungeonBattleCards);

            // 🔴 生成脚本适配老马：官方工程卡名→短名（邪能火炮→火炮 等）
            output = toLaoMaScriptName(output);

            // 显示结果
            const overLimitHtml2 = overLimitCards.length > 0 ? '<div style="color:#ff5722;font-size:0.85rem;margin-bottom:8px;">⚠️ 超出10张上限，已忽略：' + overLimitCards.join('、') + '</div>' : '';
            resultEl.innerHTML = '<div style="background:rgba(0,0,0,0.3);padding:10px;border-radius:8px;margin-top:5px;">' +
                '<div style="color:#ff9800;font-weight:bold;margin-bottom:8px;">✅ 深海脚本输出：</div>' +
                overLimitHtml2 +
                '<div style="background:rgba(78,205,196,0.1);border:1px solid rgba(78,205,196,0.3);border-radius:6px;padding:8px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;">' +
                '<span style="color:#4ecdc4;font-size:0.85rem;">🛡️ 总减伤：<strong id="dungeonDrValue" style="color:#fff;font-size:1rem;">' + totalDamageReduction + '</strong></span>' +
                '<select id="dungeonDrTable" onchange="recomputeDungeonDr()" style="background:rgba(30,30,60,0.95);border:1px solid rgba(78,205,196,0.4);color:#fff;padding:4px 8px;border-radius:6px;font-size:0.8rem;">' + drTableSelectOptions(window._dungeonDrTable || '我的') + '</select>' +
                '<span style="color:rgba(255,255,255,0.5);font-size:0.75rem;">主界面「🛡️ 减伤」按钮设置每张卡的减伤洗炼值 · 支持多张减伤表，我的/队友可分开</span>' +
                '</div>' +
                '<textarea id="dungeonScriptTextarea" oninput="window._dungeonScriptOutput=this.value" style="width:100%;min-height:350px;color:#fff;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:8px;font-family:monospace;font-size:0.85rem;white-space:pre-wrap;word-break:break-all;resize:vertical;">' + output.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') + '</textarea>' +
                '<div style="display:flex;gap:8px;margin-top:10px;">' +
                '<button onclick="copyDungeonScriptOutput()" style="background:linear-gradient(135deg,#ff9800,#e65100);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">📋 复制脚本</button>' +
                '<button onclick="showSaveScriptDialog(\'dungeon\')" style="background:linear-gradient(135deg,#2196f3,#1565c0);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">💾 保存到项目</button>' +
                '<button onclick="saveDungeonScriptToMa()" style="background:linear-gradient(135deg,#e65100,#bf360c);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;" title="保存到老马的合作脚本目录">💾 保存到老马</button>' +
                '<button onclick="shareScriptToWall(\'dungeon\')" style="background:linear-gradient(135deg,#9c27b0,#7b1fa2);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;">📢 分享到需求墙</button>' +
                '<button onclick="openLocalFilePublisher()" style="background:linear-gradient(135deg,#ff9800,#e65100);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.85rem;" title="从老马目录选择脚本文件发布到需求墙">📂 选择本地文件</button>' +
                '</div></div>';

            window._dungeonScriptOutput = output;
        }

        // 复制副本脚本输出
        function copyDungeonScriptOutput() {
            if (!window._dungeonScriptOutput) return;
            navigator.clipboard.writeText(window._dungeonScriptOutput).then(() => {
                const resultEl = document.getElementById('parserResult');
                resultEl.innerHTML += '<br><span style="color:#ff9800;">✅ 已复制到剪贴板！</span>';
            }).catch(err => {
                console.error('复制失败:', err);
            });
        }

        // ===== 分享选项（时长 + 密码） =====

        // ===== 分享加密（方案A：PBKDF2 + AES-GCM） =====
        // 防暴力/字典破解靠：①KDF 故意算很慢（迭代次数高，每试一个密码都要跑很多轮哈希）
        // ②随机 salt（存在密文里，salt 不需保密，仅用于防止预存彩虹表）
        // 说明：不靠"加时间/日期"——时间若保密则合法方也解不开，若公开则攻击者也能用，毫无净收益。
        const _ENC_FIXED_SALT = 'tfjl-share-v2-salt'; // 应用级固定 salt（公开无妨），仅用于密码哈希校验
        const _PBKDF2_ITER = 200000;                  // 迭代次数：让单次猜测成本≈数十毫秒，拖慢字典攻击
        const _ENC_PREFIX = 'tfjlA1$';                // 新格式标记，用于与旧 XOR 密文区分（兼容历史分享）

        function _abToB64(buf) {
            const bytes = new Uint8Array(buf);
            let bin = '';
            for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            return btoa(bin);
        }
        function _b64ToAb(b64) {
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes.buffer;
        }

        // 旧 XOR 实现（仅作兼容回退，不再用于新分享）
        function _legacyEncrypt(content, password) {
            const key = password;
            let encrypted = '';
            for (let i = 0; i < content.length; i++) {
                encrypted += String.fromCharCode(content.charCodeAt(i) ^ key.charCodeAt(i % key.length));
            }
            return btoa(unescape(encodeURIComponent(encrypted)));
        }
        function _legacyDecrypt(encryptedBase64, password) {
            try {
                const key = password;
                const encrypted = decodeURIComponent(escape(atob(encryptedBase64)));
                let decrypted = '';
                for (let i = 0; i < encrypted.length; i++) {
                    decrypted += String.fromCharCode(encrypted.charCodeAt(i) ^ key.charCodeAt(i % key.length));
                }
                return decrypted;
            } catch (e) {
                return null;
            }
        }

        // 密码哈希（v2：PBKDF2-SHA256 慢哈希，抵抗对公开哈希的离线暴破）
        // 返回 'v2$<base64>'
        async function hashPassword(password) {
            try {
                if (window.crypto && window.crypto.subtle) {
                    const enc = new TextEncoder();
                    const salt = enc.encode(_ENC_FIXED_SALT);
                    const km = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
                    const bits = await crypto.subtle.deriveBits(
                        { name: 'PBKDF2', salt: salt, iterations: _PBKDF2_ITER, hash: 'SHA-256' }, km, 256);
                    return 'v2$' + _abToB64(bits);
                }
            } catch (e) { /* 降级 */ }
            let h1 = 0x811c9dc5, h2 = 0x1000193;
            for (let i = 0; i < password.length; i++) {
                const c = password.charCodeAt(i);
                h1 = (h1 ^ c) * 0x01000193;
                h2 = (h2 + c * 16777619) >>> 0;
            }
            return 'fnv' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
        }

        // 验证密码：兼容旧 SHA-256/fnv 哈希 与 新 v2 PBKDF2 哈希（旧分享仍可解密）
        async function verifyPassword(input, storedHash) {
            if (!storedHash) return false;
            if (storedHash.indexOf('v2$') === 0) {
                return (await hashPassword(input)) === storedHash;
            }
            // 旧版哈希
            try {
                if (window.crypto && window.crypto.subtle) {
                    const data = new TextEncoder().encode(input);
                    const hash = await crypto.subtle.digest('SHA-256', data);
                    if (btoa(String.fromCharCode(...new Uint8Array(hash))) === storedHash) return true;
                }
            } catch (e) {}
            let h1 = 0x811c9dc5, h2 = 0x1000193;
            for (let i = 0; i < input.length; i++) {
                const c = input.charCodeAt(i);
                h1 = (h1 ^ c) * 0x01000193;
                h2 = (h2 + c * 16777619) >>> 0;
            }
            return ('fnv' + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16)) === storedHash;
        }

        // 加密（方案A：PBKDF2 派生密钥 + AES-GCM，密文 = tfjlA1$ + base64(salt|iv|ct)）
        async function encryptContent(content, password) {
            try {
                if (window.crypto && window.crypto.subtle) {
                    const enc = new TextEncoder();
                    const salt = crypto.getRandomValues(new Uint8Array(16));
                    const iv = crypto.getRandomValues(new Uint8Array(12));
                    const km = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
                    const key = await crypto.subtle.deriveKey(
                        { name: 'PBKDF2', salt: salt, iterations: _PBKDF2_ITER, hash: 'SHA-256' },
                        km, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
                    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, enc.encode(content));
                    const blob = new Uint8Array(16 + 12 + ct.byteLength);
                    blob.set(salt, 0); blob.set(iv, 16); blob.set(new Uint8Array(ct), 28);
                    return _ENC_PREFIX + _abToB64(blob.buffer);
                }
            } catch (e) { /* 降级到旧 XOR */ }
            return _legacyEncrypt(content, password);
        }

        // ====================== 方案B：密码 + 恢复密钥（双密钥包裹） ======================
        // 生成一串用户可保存的恢复密钥（高熵随机串，base64url 编码，约 43 字符）
        function generateRecoveryKey() {
            const bytes = crypto.getRandomValues(new Uint8Array(32));
            return _abToB64(bytes.buffer).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        }
        // 把恢复密钥字符串转成可加解密的 AES-GCM CryptoKey（raw 32 字节）
        async function recoveryKeyToCryptoKey(rk) {
            let b64 = (rk || '').trim().replace(/-/g, '+').replace(/_/g, '/');
            if (b64.length % 4) b64 += '='.repeat(4 - (b64.length % 4));
            const bytes = new Uint8Array(_b64ToAb(b64));
            return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
        }
        // 用「密码 + 恢复密钥」双重加密：随机 dataKey 加密内容；dataKey 分别用密码密钥与恢复密钥包裹
        async function encryptContentB(content, password, recoveryKey) {
            const enc = new TextEncoder();
            const dataKeyBytes = crypto.getRandomValues(new Uint8Array(32));
            const dataKey = await crypto.subtle.importKey('raw', dataKeyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
            const ivCt = crypto.getRandomValues(new Uint8Array(12));
            const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivCt }, dataKey, enc.encode(content)));
            // 用密码包裹 dataKey
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const km = await crypto.subtle.importKey('raw', enc.encode(password || ''), 'PBKDF2', false, ['deriveKey']);
            const pwKey = await crypto.subtle.deriveKey(
                { name: 'PBKDF2', salt: salt, iterations: _PBKDF2_ITER, hash: 'SHA-256' },
                km, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
            const ivPw = crypto.getRandomValues(new Uint8Array(12));
            const wPw = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivPw }, pwKey, dataKeyBytes));
            // 用恢复密钥包裹 dataKey
            const rkKey = await recoveryKeyToCryptoKey(recoveryKey);
            const ivRk = crypto.getRandomValues(new Uint8Array(12));
            const wRk = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivRk }, rkKey, dataKeyBytes));
            // 组装：salt(16) | ivCt(12) | ct | ivPw(12) | wPw(60) | ivRk(12) | wRk(60)
            const blob = new Uint8Array(16 + 12 + ct.length + 12 + wPw.length + 12 + wRk.length);
            let o = 0;
            blob.set(salt, o); o += 16; blob.set(ivCt, o); o += 12; blob.set(ct, o); o += ct.length;
            blob.set(ivPw, o); o += 12; blob.set(wPw, o); o += wPw.length; blob.set(ivRk, o); o += 12; blob.set(wRk, o);
            return 'tfjlB1$' + _abToB64(blob.buffer);
        }

        // 解密：优先新格式；方案B 支持密码或恢复密钥任一解锁；方案A 仅密码；否则回退旧 XOR
        async function decryptContent(encryptedBase64, secret) {
            // 方案B：密码或恢复密钥二选一
            if (encryptedBase64 && encryptedBase64.indexOf('tfjlB1$') === 0) {
                try {
                    const bin = new Uint8Array(_b64ToAb(encryptedBase64.slice('tfjlB1$'.length)));
                    const total = bin.byteLength;
                    const salt = bin.slice(0, 16);
                    const ivCt = bin.slice(16, 28);
                    const wRk = bin.slice(total - 48, total);
                    const ivRk = bin.slice(total - 60, total - 48);
                    const wPw = bin.slice(total - 108, total - 60);
                    const ivPw = bin.slice(total - 120, total - 108);
                    const ct = bin.slice(28, total - 120);
                    const importDK = async (kb) => crypto.subtle.importKey('raw', kb, { name: 'AES-GCM' }, false, ['decrypt']);
                    // 先试密码
                    try {
                        const enc = new TextEncoder();
                        const km = await crypto.subtle.importKey('raw', enc.encode(secret || ''), 'PBKDF2', false, ['deriveKey']);
                        const pwKey = await crypto.subtle.deriveKey(
                            { name: 'PBKDF2', salt: salt, iterations: _PBKDF2_ITER, hash: 'SHA-256' },
                            km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
                        const dk1 = await importDK(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivPw }, pwKey, wPw)));
                        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivCt }, dk1, ct));
                    } catch (e) { /* 密码不对，试恢复密钥 */ }
                    // 再试恢复密钥
                    try {
                        const rkKey = await recoveryKeyToCryptoKey(secret || '');
                        const dk2 = await importDK(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivRk }, rkKey, wRk)));
                        return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivCt }, dk2, ct));
                    } catch (e) { return null; }
                } catch (e) { return null; }
            }
            // 方案A：仅密码（现代格式，密钥错误返回 null，不再回退旧版避免误判）
            if (encryptedBase64 && encryptedBase64.indexOf(_ENC_PREFIX) === 0 && window.crypto && window.crypto.subtle) {
                try {
                    const blob = new Uint8Array(_b64ToAb(encryptedBase64.slice(_ENC_PREFIX.length)));
                    const salt = blob.slice(0, 16), iv = blob.slice(16, 28), ct = blob.slice(28);
                    const enc = new TextEncoder();
                    const km = await crypto.subtle.importKey('raw', enc.encode(secret || ''), 'PBKDF2', false, ['deriveKey']);
                    const key = await crypto.subtle.deriveKey(
                        { name: 'PBKDF2', salt: salt, iterations: _PBKDF2_ITER, hash: 'SHA-256' },
                        km, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
                    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct));
                } catch (e) { return null; }
            }
            // 旧版（无前缀）兼容
            return _legacyDecrypt(encryptedBase64, secret);
        }

        // 分享成功后的密码提醒弹窗（让用户记住/复制密码，转发给接收者）
        function showPasswordReminder(fileName, password, header, recoveryKey) {
            const existing = document.getElementById('passwordReminderModal');
            if (existing) existing.remove();

            const rkHtml = recoveryKey
                ? `<div style="color:rgba(255,255,255,0.7);font-size:0.85rem;margin:6px 0 8px;line-height:1.5;">
                       同时已生成 <b style="color:#4fc3f7;">恢复密钥</b>（备用钥匙）：忘记密码时，凭它也能解锁。请<b style="color:#fff;">单独保存</b>：
                   </div>
                   <div style="background:rgba(79,195,247,0.08);border:1px solid rgba(79,195,247,0.35);border-radius:8px;padding:12px;display:flex;align-items:center;gap:10px;margin-bottom:14px;">
                       <input type="text" id="recoveryReminderValue" value="${recoveryKey.replace(/"/g, '&quot;')}" readonly style="flex:1;background:transparent;border:none;color:#aee;font-size:0.85rem;font-family:monospace;outline:none;">
                       <button id="recoveryReminderCopyBtn" style="background:linear-gradient(135deg,#4fc3f7,#29b6f6);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.8rem;font-weight:bold;">📋 复制</button>
                   </div>`
                : '';

            const modal = document.createElement('div');
            modal.id = 'passwordReminderModal';
            modal.style.cssText = `position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:100001;`;
            modal.innerHTML = `
                <div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(206,147,216,0.5);border-radius:16px;padding:24px;max-width:480px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5);">
                    <div style="color:#ce93d8;font-size:1.1rem;font-weight:bold;margin-bottom:14px;">🔐 ${header || '已加密分享'}</div>
                    <div style="color:rgba(255,255,255,0.7);font-size:0.85rem;margin-bottom:14px;line-height:1.5;">
                        文件 <b style="color:#fff;">${fileName}</b> 已加密分享。<br>查看者需要输入以下密码（或恢复密钥）才能查看：
                    </div>
                    <div style="background:rgba(0,0,0,0.4);border:1px solid rgba(206,147,216,0.3);border-radius:8px;padding:12px;display:flex;align-items:center;gap:10px;margin-bottom:10px;">
                        <input type="text" id="passwordReminderValue" value="${password.replace(/"/g, '&quot;')}" readonly style="flex:1;background:transparent;border:none;color:#ffd700;font-size:1rem;font-family:monospace;outline:none;letter-spacing:1px;">
                        <button id="passwordReminderCopyBtn" style="background:linear-gradient(135deg,#4fc3f7,#29b6f6);color:white;border:none;padding:6px 12px;border-radius:6px;cursor:pointer;font-size:0.8rem;font-weight:bold;">📋 复制</button>
                    </div>
                    ${rkHtml}
                    <div style="color:rgba(255,255,255,0.5);font-size:0.72rem;line-height:1.4;margin-bottom:16px;">
                        💡 提示：把密码/密钥通过其他渠道（微信、QQ 等）单独发给接收者。<br>
                        ⚠️ URL 本身是公开的（任何拿到链接的人都能下载加密文件），但没密码/密钥无法解密查看。
                    </div>
                    <button id="passwordReminderCloseBtn" style="width:100%;background:linear-gradient(135deg,#ff9800,#f57c00);color:white;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">我已记住</button>
                </div>`;
            modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
            const valueInput = modal.querySelector('#passwordReminderValue');
            const copyBtn = modal.querySelector('#passwordReminderCopyBtn');
            const closeBtn = modal.querySelector('#passwordReminderCloseBtn');
            copyBtn.onclick = function() {
                valueInput.select();
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(password).then(function() {
                            copyBtn.textContent = '✅ 已复制';
                            setTimeout(function() { copyBtn.textContent = '📋 复制'; }, 1500);
                        });
                    } else {
                        document.execCommand('copy');
                        copyBtn.textContent = '✅ 已复制';
                        setTimeout(function() { copyBtn.textContent = '📋 复制'; }, 1500);
                    }
                } catch (e) {
                    alert('请手动复制密码');
                }
            };
            if (recoveryKey) {
                const rkInput = modal.querySelector('#recoveryReminderValue');
                const rkBtn = modal.querySelector('#recoveryReminderCopyBtn');
                rkBtn.onclick = function() {
                    rkInput.select();
                    try {
                        if (navigator.clipboard && navigator.clipboard.writeText) {
                            navigator.clipboard.writeText(recoveryKey).then(function() {
                                rkBtn.textContent = '✅ 已复制';
                                setTimeout(function() { rkBtn.textContent = '📋 复制'; }, 1500);
                            });
                        } else {
                            document.execCommand('copy');
                            rkBtn.textContent = '✅ 已复制';
                            setTimeout(function() { rkBtn.textContent = '📋 复制'; }, 1500);
                        }
                    } catch (e) { alert('请手动复制恢复密钥'); }
                };
                rkInput.onclick = function() { rkInput.select(); };
            }
            closeBtn.onclick = function() { modal.remove(); };
            valueInput.onclick = function() { valueInput.select(); };
            document.body.appendChild(modal);
            setTimeout(function() { valueInput.select(); }, 100);
        }

        // 格式化时长显示（分钟 → 可读文本）
        function formatDuration(minutes) {
            if (!minutes || minutes <= 0) return '永久';
            if (minutes < 60) return minutes + '分钟';
            if (minutes < 1440) return Math.floor(minutes / 60) + '小时';
            return Math.floor(minutes / 1440) + '天';
        }

        // 分享选项弹窗（时长 + 密码，所有分享入口统一调用）
        // callback(expireMinutes, password): expireMinutes 0=永久, null=用户取消; password ''=无密码
        // defCat：可选，指定「🏷️ 分类标签」下拉的默认选中项（如分享活动脚本时传「活动」）
        function showShareOptionsDialog(callback, defCat) {
            const existing = document.getElementById('shareOptionsModal');
            if (existing) existing.remove();

            let selectedScheme = 'A'; // 'A' = 仅密码, 'B' = 密码+恢复密钥
            let recoveryKey = '';

            const modal = document.createElement('div');
            modal.id = 'shareOptionsModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:100001;';
            modal.innerHTML = `
                <div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,152,0,0.5);border-radius:16px;padding:24px;max-width:460px;width:92%;max-height:92vh;overflow:auto;box-shadow:0 8px 32px rgba(0,0,0,0.5);">
                    <div style="color:#ff9800;font-size:1.1rem;font-weight:bold;margin-bottom:14px;">🔒 分享选项</div>

                    <div style="color:rgba(255,255,255,0.8);font-size:0.85rem;margin-bottom:6px;">加密方式</div>
                    <div style="display:flex;gap:10px;margin-bottom:12px;">
                        <div id="schemeABtn" onclick="window.__setShareScheme('A')" style="flex:1;cursor:pointer;background:rgba(255,152,0,0.18);border:2px solid #ff9800;border-radius:10px;padding:10px;text-align:center;">
                            <div style="color:#ffb74d;font-size:0.92rem;font-weight:bold;">🔒 仅密码</div>
                            <div style="color:rgba(255,255,255,0.5);font-size:0.66rem;margin-top:3px;">适合自己私密备份</div>
                        </div>
                        <div id="schemeBBtn" onclick="window.__setShareScheme('B')" style="flex:1;cursor:pointer;background:rgba(255,255,255,0.06);border:2px solid rgba(255,255,255,0.15);border-radius:10px;padding:10px;text-align:center;">
                            <div style="color:#fff;font-size:0.92rem;font-weight:bold;">🔑 密码+恢复密钥</div>
                            <div style="color:rgba(255,255,255,0.5);font-size:0.66rem;margin-top:3px;">团队协作用，防忘密码</div>
                        </div>
                    </div>

                    <div id="recoveryBox" style="display:none;background:rgba(79,195,247,0.08);border:1px solid rgba(79,195,247,0.35);border-radius:10px;padding:12px;margin-bottom:14px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <span style="color:#4fc3f7;font-size:0.8rem;font-weight:bold;">🔑 恢复密钥（请妥善保存）</span>
                            <span onclick="window.__copyRecoveryKey()" style="cursor:pointer;color:#4fc3f7;font-size:0.72rem;text-decoration:underline;">复制</span>
                        </div>
                        <input id="recoveryKeyInput" readonly style="width:100%;margin-top:8px;padding:8px;border-radius:6px;border:1px solid rgba(79,195,247,0.4);background:#0d1b2a;color:#aee;font-size:0.72rem;font-family:monospace;box-sizing:border-box;">
                        <div style="color:rgba(255,255,255,0.55);font-size:0.68rem;margin-top:8px;line-height:1.5;">
                            <b style="color:#4fc3f7;">恢复密钥是什么？</b><br>
                            它是这串分享的「<b>备用钥匙</b>」。平时用密码打开内容；万一你或队友<b>忘了密码</b>，凭这串密钥照样能解锁，不至于因忘密码而打不开。<br>
                            它和密码<b>二选一</b>即可解锁。请把它单独存到安全的地方（<b>别和密码一起发出去</b>），谁拿到密钥谁就能打开。
                        </div>
                    </div>

                    <div style="margin-bottom:14px;">
                        <label style="color:rgba(255,255,255,0.8);font-size:0.85rem;display:block;margin-bottom:6px;">🔑 查看密码（可选，留空则不加密；选了"密码+恢复密钥"时也可留空，只用密钥解锁）</label>
                        <input type="text" id="sharePassword" placeholder="设置查看密码" maxlength="50" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.4);color:white;font-size:0.85rem;outline:none;box-sizing:border-box;">
                        <div style="color:rgba(255,255,255,0.35);font-size:0.7rem;margin-top:4px;">设置密码后，查看者需输入密码（或恢复密钥）才能查看</div>
                    </div>

                    <div style="margin-bottom:16px;">
                        <label style="color:rgba(255,255,255,0.8);font-size:0.85rem;display:block;margin-bottom:6px;">⏱️ 有效期</label>
                        <select id="shareExpireMinutes" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.4);color:white;font-size:0.85rem;outline:none;cursor:pointer;">
                            <option value="0" style="background:#1a1a2e;">永久</option>
                            <option value="3" style="background:#1a1a2e;">3分钟</option>
                            <option value="10" style="background:#1a1a2e;">10分钟</option>
                            <option value="30" style="background:#1a1a2e;">30分钟</option>
                            <option value="60" style="background:#1a1a2e;">1小时</option>
                            <option value="360" style="background:#1a1a2e;">6小时</option>
                            <option value="720" style="background:#1a1a2e;">12小时</option>
                            <option value="1440" style="background:#1a1a2e;">1天</option>
                            <option value="4320" style="background:#1a1a2e;">3天</option>
                            <option value="10080" selected style="background:#1a1a2e;">7天</option>
                            <option value="21600" style="background:#1a1a2e;">15天</option>
                            <option value="43200" style="background:#1a1a2e;">30天</option>
                        </select>
                    </div>

                    <div style="margin-bottom:16px;">
                        <label style="color:rgba(255,255,255,0.8);font-size:0.85rem;display:block;margin-bottom:6px;">🏷️ 分类标签</label>
                        <select id="shareCategory" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.4);color:white;font-size:0.85rem;outline:none;box-sizing:border-box;">
                            ${(window.WALL_CATEGORIES || ['未分类']).map(function(c){ return '<option value="'+c+'" style="background:#1a1a2e;"' + (defCat && c === defCat ? ' selected' : '') + '>'+c+'</option>'; }).join('')}
                        </select>
                    </div>

                    <div style="display:flex;gap:10px;">
                        <button id="shareOptionsConfirmBtn" style="flex:2;background:linear-gradient(135deg,#ff9800,#f57c00);color:white;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">确认分享</button>
                        <button id="shareOptionsCancelBtn" style="flex:1;background:rgba(255,255,255,0.1);color:rgba(255,255,255,0.6);border:1px solid rgba(255,255,255,0.2);padding:10px;border-radius:8px;cursor:pointer;font-size:0.85rem;">取消</button>
                    </div>
                </div>`;
            modal.onclick = function(e) {
                if (e.target === modal) { modal.remove(); callback(null, '', ''); }
            };
            const confirmBtn = modal.querySelector('#shareOptionsConfirmBtn');
            const cancelBtn = modal.querySelector('#shareOptionsCancelBtn');
            const expireSelect = modal.querySelector('#shareExpireMinutes');
            const passwordInput = modal.querySelector('#sharePassword');
            window.__setShareScheme = function(scheme) {
                selectedScheme = scheme;
                const a = document.getElementById('schemeABtn');
                const b = document.getElementById('schemeBBtn');
                const box = document.getElementById('recoveryBox');
                if (scheme === 'A') {
                    a.style.background = 'rgba(255,152,0,0.18)'; a.style.borderColor = '#ff9800';
                    b.style.background = 'rgba(255,255,255,0.06)'; b.style.borderColor = 'rgba(255,255,255,0.15)';
                    box.style.display = 'none';
                } else {
                    b.style.background = 'rgba(79,195,247,0.18)'; b.style.borderColor = '#4fc3f7';
                    a.style.background = 'rgba(255,255,255,0.06)'; a.style.borderColor = 'rgba(255,255,255,0.15)';
                    box.style.display = 'block';
                    if (!recoveryKey) {
                        recoveryKey = generateRecoveryKey();
                        document.getElementById('recoveryKeyInput').value = recoveryKey;
                    }
                }
            };
            window.__copyRecoveryKey = function() {
                const v = document.getElementById('recoveryKeyInput').value;
                try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(v).then(function(){ showToast('✅ 恢复密钥已复制'); }); return; } } catch(e){}
                alert('请手动复制恢复密钥：\n' + v);
            };
            confirmBtn.onclick = function() {
                const expireMinutes = parseInt(expireSelect.value) || 0;
                const password = passwordInput.value.trim();
                const rk = (selectedScheme === 'B') ? (document.getElementById('recoveryKeyInput').value || recoveryKey) : '';
                const category = ((document.getElementById('shareCategory') || {}).value || '').trim() || '未分类';
                modal.remove();
                callback(expireMinutes, password, rk, category);
            };
            cancelBtn.onclick = function() {
                modal.remove();
                callback(null, '', '', '未分类');
            };
            passwordInput.onkeydown = function(e) {
                if (e.key === 'Enter') confirmBtn.click();
            };
            document.body.appendChild(modal);
            setTimeout(function() { passwordInput.focus(); }, 100);
        }

        // 分享生成的脚本到需求墙
        async function shareScriptToWall(type) {
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('分享脚本到墙');
            const scriptContent = type === 'activity' ? window._activityScriptOutput : window._dungeonScriptOutput;
            const scriptType = type === 'activity' ? '活动脚本' : '副本脚本';
            if (!scriptContent) {
                alert('没有可分享的脚本内容！');
                return;
            }

            // 强需求：分享前必须设置昵称（仅用于展示，全局唯一，取消则不打开发布）
            const nick = await ensureNickname();
            if (!nick) { alert('分享脚本需要先设置昵称（昵称仅用于发言/分享脚本展示，设置后不可自行修改）'); return; }

            if (!getGistToken()) {
                alert('离线版暂不支持发送，请检查网络连接');
                return;
            }

            // 【关键安全】分享前先从Gist加载历史消息，确保本地wallMessages完整
            // 否则可能只有新消息，保存后覆盖历史消息
            if (wallMessages.length === 0) {
                try { await fetchMessages(); } catch (e) { console.warn('预加载消息失败:', e); }
            }

            const now = new Date();
            const defaultName = `${scriptType}_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
            const inputName = await askTextInputAsync({ title: '分享脚本', label: '分享文件名（不含扩展名）：', defaultValue: defaultName });
            if (!inputName) return;
            const fileName = inputName.endsWith('.txt') ? inputName : inputName + '.txt';

            // 分享选项弹窗（时长 + 密码）
            // 🔴 2026-09-08：分享活动脚本时，「🏷️ 分类标签」默认选中「活动」，省去每次手动选
            const shareOpts = await new Promise(function(resolve) { showShareOptionsDialog(function(e, p, rk, cat) { resolve([e, p, rk, cat]); }, (type === 'activity' ? '活动' : '')); });
            if (shareOpts === null || shareOpts[0] === null) return;
            const expireMinutes = shareOpts[0];
            const sharePassword = shareOpts[1];
            const recoveryKey = shareOpts[2] || '';
            const category = shareOpts[3] || '未分类';

            try {
                // 上传到Gist
                const token = getGistToken();
                // 有密码则加密内容（选了恢复密钥则走方案B：密码+恢复密钥双加密）
                let uploadContent = scriptContent;
                let passwordHash = null;
                const willEncrypt = !!(sharePassword || recoveryKey);
                if (willEncrypt) {
                    uploadContent = recoveryKey ? await encryptContentB(scriptContent, sharePassword, recoveryKey) : await encryptContent(scriptContent, sharePassword);
                    passwordHash = await hashPassword(sharePassword || '');
                }
                const response = await fetch('https://api.github.com/gists', {
                    method: 'POST',
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'Authorization': `token ${token}`
                    },
                    body: JSON.stringify({
                        description: `脚本分享: ${fileName}` + (sharePassword ? ' [加密]' : ''),
                        public: true,
                        files: {
                            [fileName]: { content: uploadContent }
                        }
                    })
                });

                if (!response.ok) throw new Error('上传失败');
                const data = await response.json();
                const scriptUrl = data.files[fileName]?.raw_url || `https://gist.githubusercontent.com/${data.id}/raw/${encodeURIComponent(fileName)}`;

                // 发布到需求墙
                const nickname = localStorage.getItem('TFJL_UserName') || '匿名用户';
                const content = `分享${scriptType}: ${fileName}\n${scriptUrl}`;
                const newMsg = {
                    content: content,
                    author: nickname,
                    time: Date.now(),
                    scriptUrl: scriptUrl,
                    expireMinutes: expireMinutes > 0 ? expireMinutes : null,
                    isEncrypted: !!willEncrypt,
                    category: category || '未分类'
                };
                if (passwordHash) newMsg.passwordHash = passwordHash;
                if (recoveryKey) newMsg.encScheme = 'B';

                wallMessages.unshift(newMsg);
                if (wallMessages.length > MAX_MESSAGES) {
                    wallMessages = wallMessages.slice(0, MAX_MESSAGES);
                }

                await saveMessagesToGist();
                renderMessages();
                if (sharePassword || recoveryKey) {
                    showPasswordReminder(fileName, sharePassword, '脚本已分享', recoveryKey);
                } else {
                    showToast('✅ 脚本已分享到需求墙！');
                }
            } catch (err) {
                console.error('分享失败:', err);
                alert('分享失败: ' + err.message);
            }
        }

        // 分享脚本文件到需求墙
        // shareOpts: { expireMinutes, password } 预选选项（批量调用时传入，跳过弹窗）
        async function shareTxtFileToWall(index, providedName = null, shareOpts = null) {
            const file = txtFiles[index];
            if (!file) return;

            // 强需求：分享前必须设置昵称（仅用于展示，全局唯一，取消则不打开发布）
            const nick = await ensureNickname();
            if (!nick) { alert('分享脚本需要先设置昵称（昵称仅用于发言/分享脚本展示，设置后不可自行修改）'); return; }

            if (!getGistToken()) {
                alert('离线版暂不支持发送，请检查网络连接');
                return;
            }

            // 【关键安全】分享前先从Gist加载历史消息，确保本地wallMessages完整
            if (wallMessages.length === 0) {
                try { await fetchMessages(); } catch (e) { console.warn('预加载消息失败:', e); }
            }

            let shareFileName = providedName;
            if (!shareFileName) {
                const now = new Date();
                const defaultName = `${file.name.replace(/\.txt$/,'')}_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
                const inputName = await askTextInputAsync({ title: '分享脚本', label: '分享文件名（不含扩展名）：', defaultValue: defaultName });
                if (!inputName) return;
                shareFileName = inputName.endsWith('.txt') ? inputName : inputName + '.txt';
            }

            // 分享选项弹窗（时长 + 密码），批量时使用预选值
            let expireMinutes = 0;
            let sharePassword = '';
            let recoveryKey = '';
            let category = shareOpts ? (shareOpts.category || '未分类') : '未分类';
            if (shareOpts) {
                expireMinutes = shareOpts.expireMinutes;
                sharePassword = shareOpts.password;
                recoveryKey = shareOpts.recoveryKey || '';
            } else {
                const opts = await new Promise(function(resolve) { showShareOptionsDialog(function(e, p, rk, cat) { resolve([e, p, rk, cat]); }, window.inferScriptCat(file ? file.name : '')); });
                if (opts === null || opts[0] === null) return;
                expireMinutes = opts[0];
                sharePassword = opts[1];
                recoveryKey = opts[2] || '';
                category = opts[3] || '未分类';
            }

            try {
                const token = getGistToken();
                // 有密码则加密内容
                let uploadContent = file.content;
                let passwordHash = null;
                const willEncrypt = !!(sharePassword || recoveryKey);
                if (willEncrypt) {
                    uploadContent = recoveryKey ? await encryptContentB(file.content, sharePassword, recoveryKey) : await encryptContent(file.content, sharePassword);
                    passwordHash = await hashPassword(sharePassword || '');
                }
                const response = await fetch('https://api.github.com/gists', {
                    method: 'POST',
                    headers: {
                        'Accept': 'application/vnd.github.v3+json',
                        'Content-Type': 'application/json',
                        'Authorization': `token ${token}`
                    },
                    body: JSON.stringify({
                        description: `脚本分享: ${shareFileName}` + (sharePassword ? ' [加密]' : ''),
                        public: true,
                        files: {
                            [shareFileName]: { content: uploadContent }
                        }
                    })
                });

                if (!response.ok) throw new Error('上传失败');
                const data = await response.json();
                const scriptUrl = data.files[shareFileName]?.raw_url || `https://gist.githubusercontent.com/${data.id}/raw/${encodeURIComponent(shareFileName)}`;

                const nickname = localStorage.getItem('TFJL_UserName') || '匿名用户';
                const content = `分享脚本: ${shareFileName}\n${scriptUrl}`;
                const newMsg = {
                    content: content,
                    author: nickname,
                    time: Date.now(),
                    scriptUrl: scriptUrl,
                    expireMinutes: expireMinutes > 0 ? expireMinutes : null,
                    isEncrypted: !!willEncrypt,
                    category: category || '未分类'
                };
                if (passwordHash) newMsg.passwordHash = passwordHash;
                if (recoveryKey) newMsg.encScheme = 'B';

                wallMessages.unshift(newMsg);
                if (wallMessages.length > MAX_MESSAGES) {
                    wallMessages = wallMessages.slice(0, MAX_MESSAGES);
                }

                await saveMessagesToGist();
                renderMessages();
                if (sharePassword) {
                    showPasswordReminder(shareFileName, sharePassword, '脚本已分享', recoveryKey);
                } else {
                    showToast('✅ 脚本已分享到需求墙！');
                }
                return true;
            } catch (err) {
                console.error('分享失败:', err);
                alert('分享失败: ' + err.message);
                return false;
            }
        }

        // 批量分享项目文件到需求墙
                // 批量分享项目文件到需求墙
        // 🔴 2026-09-24 改为「打包成一个多文件 Gist + 一条需求墙消息」：多个 txt 脚本一起发（不再每条消息一个文件刷屏）
        async function batchShareTxtFilesToWall(indices) {
            if (!indices || indices.length === 0) return;
            if (!getGistToken()) { alert('离线版暂不支持发送，请检查网络连接'); return; }
            const now = new Date();
            const suffix = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;
            const baseName = await askTextInputAsync({ title: '打包分享', label: '打包名（作为分享标题，如「周三活动脚本」）：', defaultValue: `脚本包_${suffix}` });
            if (baseName === null) return;
            const opts = await new Promise(function(resolve) { showShareOptionsDialog(function(e, p, rk, cat) { resolve([e, p, rk, cat]); }); });
            if (opts === null || opts[0] === null) return;
            const expireMinutes = opts[0], sharePassword = opts[1], recoveryKey = opts[2] || '', category = opts[3] || '未分类';
            const nickname = localStorage.getItem('TFJL_UserName') || '匿名用户';
            const files = {};
            for (const idx of indices) {
                const file = txtFiles[idx];
                if (!file) continue;
                let fname = file.name.endsWith('.txt') ? file.name : (file.name + '.txt');
                if (files[fname]) { let k = 1; while (files[fname + '_' + k + '.txt'] || files[fname + '_' + k]) k++; fname = file.name.replace(/\.txt$/, '') + '_' + k + '.txt'; }
                let content = file.content || '';
                if (sharePassword || recoveryKey) { content = recoveryKey ? await encryptContentB(content, sharePassword, recoveryKey) : await encryptContent(content, sharePassword); }
                files[fname] = { content: content };
            }
            if (!Object.keys(files).length) { alert('没有可分享的文件'); return; }
            try {
                const token = getGistToken();
                const resp = await fetch('https://api.github.com/gists', { method: 'POST', headers: { 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', 'Authorization': `token ${token}` }, body: JSON.stringify({ description: `脚本包: ${baseName}` + (sharePassword ? ' [加密]' : ''), public: true, files: files }) });
                if (!resp.ok) throw new Error('上传失败 (' + resp.status + ')');
                const data = await resp.json();
                const multi = [];
                for (const f of Object.values(data.files)) { multi.push({ name: f.filename, url: f.raw_url || (`https://gist.githubusercontent.com/${data.id}/raw/` + encodeURIComponent(f.filename)) }); }
                const gistUrl = data.html_url || (`https://gist.github.com/${data.id}`);
                const newMsg = { content: `📦 脚本包(${multi.length}个): ${baseName}`, author: nickname, time: Date.now(), scriptUrl: gistUrl, multiFiles: multi, expireMinutes: expireMinutes > 0 ? expireMinutes : null, isEncrypted: !!(sharePassword || recoveryKey), category: category || '未分类' };
                if (sharePassword) newMsg.passwordHash = await hashPassword(sharePassword);
                if (recoveryKey) newMsg.encScheme = 'B';
                wallMessages.unshift(newMsg);
                if (wallMessages.length > MAX_MESSAGES) wallMessages = wallMessages.slice(0, MAX_MESSAGES);
                await saveMessagesToGist();
                renderMessages();
                showToast(`✅ 已打包分享 ${multi.length} 个脚本到需求墙（1 条消息）！`);
            } catch (err) { console.error('打包分享失败:', err); alert('打包分享失败: ' + err.message); }
        }
        window.batchShareTxtFilesToWall = batchShareTxtFilesToWall;
        // type: 'activity' | 'dungeon' | 任意自定义标签（externalContent/windowId 提供时为通用"另存为副本"）
        function showSaveScriptDialog(type, externalContent, windowId) {
            let scriptContent = externalContent || '';
            // 🔴 2026-08-30 空内容防串：内容来自窗口 stash（hasOwnProperty 判定，含空字符串）时，
            //    不再回退到 type 兜底（老 _activity/_dungeonScriptOutput 是上次生成器的残留，
            //    空脚本误回退会把陈旧内容导入项目）。空内容直接走下方「没有可保存」拦截。
            const _fromWindow = !!(windowId && window.__notebookSaveContent && Object.prototype.hasOwnProperty.call(window.__notebookSaveContent, windowId));
            if (!scriptContent && _fromWindow) {
                scriptContent = window.__notebookSaveContent[windowId] || '';
            }
            if (!scriptContent && !_fromWindow) {
                scriptContent = (type === 'activity' ? window._activityScriptOutput : window._dungeonScriptOutput);
            }
            const isCopy = !!(externalContent || (windowId && window.__notebookSaveContent && window.__notebookSaveContent[windowId]));
            const copyName = (windowId && window.__notebookSaveName && window.__notebookSaveName[windowId])
                || (typeof type === 'string' && type !== 'activity' && type !== 'dungeon' ? type : '');
            const scriptType = isCopy ? (copyName || '脚本') : (type === 'activity' ? '活动脚本' : '副本脚本');
            if (!scriptContent) {
                alert('没有可保存的脚本内容！');
                return;
            }

            // 获取所有项目列表（失败兜底：仍可新建项目保存副本）
            const renderSaveModal = (projects) => {
                // 按分类分组
                const grouped = {};
                if (projects && projects.length > 0) {
                    projects.forEach(p => {
                        const cat = p.category || '默认分类';
                        if (!grouped[cat]) grouped[cat] = [];
                        grouped[cat].push(p);
                    });
                }

                // 🔴 2026-08-31 两级选择（与主界面顶部一致）：先选分类，再选该分类下的项目。
                //    分类全集 = 现有 categories ∪ 项目数据里出现过的分类（项目可能带未登记进分类表的分类）。
                const allCats = Array.from(new Set([...(categories || []), ...Object.keys(grouped)])).sort();
                // 默认分类 = 当前项目所在分类；无当前项目（或不在列表）时取第一个分类
                let defCat = allCats[0] || '默认分类';
                if (currentProjectName && projects && projects.length) {
                    const cp = projects.find(p => p.name === currentProjectName);
                    if (cp && cp.category) defCat = cp.category;
                }
                // 🔴 2026-08-31 两个分类下拉都加「➕ 新建分类…」（统一导入规范：分类在下拉里直接建）
                const catOptionsHtml = allCats.map(c => `<option value="${c}" ${c === defCat ? 'selected' : ''}>${c}</option>`).join('') + '<option value="__NEWCAT__">➕ 新建分类…</option>';
                // 新建项目时的分类下拉默认跟随外层选中分类（联动时同步刷新）
                const newCatOptionsHtml = allCats.map(c => `<option value="${c}" ${c === defCat ? 'selected' : ''}>${c}</option>`).join('') + '<option value="__NEWCAT__">➕ 新建分类…</option>';

                // 项目下拉选项 = ➕新建项目 + 该分类下的项目（当前项目在该分类时默认选中）
                const buildProjectOptions = (cat) => {
                    let oh = '<option value="__NEW__" style="color:#4ade80;font-weight:bold;">➕ 新建项目</option>';
                    (grouped[cat] || []).forEach(p => {
                        oh += `<option value="${p.name}"${p.name === currentProjectName ? ' selected' : ''}>${p.name}</option>`;
                    });
                    return oh;
                };
                // 供联动函数 saveScriptCategoryChange 读取
                window.__saveScriptGrouped = grouped;

                // 创建对话框
                const modal = document.createElement('div');
                modal.id = 'saveScriptModal';
                // 🔴 2026-08-30 层级修复：扫描文件查看窗（zAboveSettings）z-index 是 100000+，
                //    固定 10000 的弹窗会被压在浮窗后面（点「📥 导入项目」看似没反应）。
                //    动态取 200000+ 确保永远盖过所有浮窗（普通窗 windowZIndex 与顶置窗 100000+ 均不及）。
                modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.7);z-index:' + (200000 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;';
                modal.innerHTML = `
                    <div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(33,150,243,0.5);border-radius:12px;padding:20px;width:360px;max-width:90vw;">
                        <div style="color:#fff;font-weight:bold;font-size:1.1rem;margin-bottom:8px;">${isCopy ? '📥 导入脚本到项目' : '💾 保存' + scriptType + '到项目'}</div>
                        ${isCopy ? `<div style="color:rgba(255,255,255,0.55);font-size:0.78rem;margin-bottom:12px;line-height:1.4;">📌 另存为<b>副本</b>：仅写入所选项目的脚本列表，<b>源文件不会被修改</b>（扫描文件 / 需求墙 / 原项目均不受影响）</div>` : ''}
                        <div style="margin-bottom:10px;">
                            <label style="color:rgba(255,255,255,0.7);font-size:0.85rem;display:block;margin-bottom:5px;">选择分类：</label>
                            <select id="saveScriptCategorySelect" onchange="saveScriptCategoryChange()" title="先选分类，下面只列该分类的项目" style="width:100%;padding:8px;border-radius:6px;border:1px solid rgba(33,150,243,0.3);background:#2a2a4a;color:#fff;font-size:0.9rem;">${catOptionsHtml}</select>
                        </div>
                        <div style="margin-bottom:10px;">
                            <label style="color:rgba(255,255,255,0.7);font-size:0.85rem;display:block;margin-bottom:5px;">选择项目：</label>
                            <select id="saveScriptProjectSelect" onchange="toggleNewProjectInput()" style="width:100%;padding:8px;border-radius:6px;border:1px solid rgba(33,150,243,0.3);background:#2a2a4a;color:#fff;font-size:0.9rem;">${buildProjectOptions(defCat)}</select>
                        </div>
                        <div id="newProjectInputRow" style="display:none;margin-bottom:10px;">
                            <label style="color:rgba(255,255,255,0.7);font-size:0.85rem;display:block;margin-bottom:5px;">新项目名称：</label>
                            <input id="newProjectNameInput" type="text" placeholder="输入新项目名称" style="width:100%;padding:8px;border-radius:6px;border:1px solid rgba(33,150,243,0.3);background:#2a2a4a;color:#fff;font-size:0.9rem;box-sizing:border-box;">
                        </div>
                        <div id="newProjectCategoryRow" style="display:none;margin-bottom:10px;">
                            <label style="color:rgba(255,255,255,0.7);font-size:0.85rem;display:block;margin-bottom:5px;">新项目分类：</label>
                            <select id="newProjectCategorySelect" onchange="newProjectCategoryChange()" title="新建项目要归入的分类；没有合适的可下拉里直接新建" style="width:100%;padding:8px;border-radius:6px;border:1px solid rgba(33,150,243,0.3);background:#2a2a4a;color:#fff;font-size:0.9rem;">${newCatOptionsHtml}</select>
                        </div>
                        <div style="margin-bottom:15px;">
                            <label style="color:rgba(255,255,255,0.7);font-size:0.85rem;display:block;margin-bottom:5px;">脚本文件名：</label>
                            <input id="saveScriptFileName" type="text" value="${(() => { try { return (isCopy && copyName && /\.txt$/i.test(copyName)) ? copyName : (scriptType + '_' + new Date().toLocaleDateString('zh-CN').replace(/\//g, '') + '.txt'); } catch (e) { return '脚本.txt'; } })().replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}" style="width:100%;padding:8px;border-radius:6px;border:1px solid rgba(33,150,243,0.3);background:#2a2a4a;color:#fff;font-size:0.9rem;box-sizing:border-box;">
                        </div>
                        <div style="display:flex;gap:10px;justify-content:flex-end;">
                            <button onclick="document.getElementById('saveScriptModal').remove()" style="background:rgba(255,255,255,0.1);color:white;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;">取消</button>
                            <button onclick="doSaveScriptToProject('${type}', ${externalContent ? JSON.stringify(externalContent) : 'null'}, ${windowId ? `'${windowId}'` : 'null'})" style="background:linear-gradient(135deg,#2196f3,#1565c0);color:white;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;font-weight:500;">保存</button>
                        </div>
                    </div>
                `;
                document.body.appendChild(modal);
                // 🔴 2026-08-31 滚轮切换：弹窗内三个下拉悬停滚轮即可换选项（跳过「➕ 新建项目」防误触）
                ['saveScriptCategorySelect', 'saveScriptProjectSelect', 'newProjectCategorySelect'].forEach(id => {
                    if (typeof attachSelectWheel === 'function') attachSelectWheel(document.getElementById(id));
                });
            };
            loadProjectListFromDB().then(projects => {
                renderSaveModal(projects);
            }).catch(err => {
                console.error('加载项目列表失败:', err);
                showToast('⚠️ 项目列表读取失败，仅可新建项目保存副本');
                renderSaveModal([]);
            });
        }

        // 🔴 2026-08-31 导入弹窗分类联动：切分类 → 项目下拉只列该分类的项目，
        //    新建项目行的分类下拉同步跟随（新建时默认就是当前选的分类）。
        //    选「➕ 新建分类…」→ 共用 _importPromptNewCategory 创建，取消回退上一个分类。
        function saveScriptCategoryChange() {
            const catSel = document.getElementById('saveScriptCategorySelect');
            const projSel = document.getElementById('saveScriptProjectSelect');
            if (!catSel || !projSel) return;
            if (catSel.value === '__NEWCAT__') {
                const nm = (typeof _importPromptNewCategory === 'function') ? _importPromptNewCategory() : null;
                if (!nm) {
                    catSel.value = catSel.dataset.prevCat || (catSel.options[0] && catSel.options[0].value) || '';
                } else {
                    let has = false;
                    for (const o of catSel.options) { if (o.value === nm) { has = true; break; } }
                    if (!has) {
                        const opt = document.createElement('option');
                        opt.value = nm; opt.textContent = nm;
                        catSel.insertBefore(opt, catSel.querySelector('option[value="__NEWCAT__"]'));
                    }
                    catSel.value = nm;
                    // 新建项目分类下拉同步补上这个新分类（那边也用它）
                    const nc0 = document.getElementById('newProjectCategorySelect');
                    if (nc0) {
                        let nh = false;
                        for (const o of nc0.options) { if (o.value === nm) { nh = true; break; } }
                        if (!nh) {
                            const opt2 = document.createElement('option');
                            opt2.value = nm; opt2.textContent = nm;
                            nc0.insertBefore(opt2, nc0.querySelector('option[value="__NEWCAT__"]'));
                        }
                    }
                }
            }
            catSel.dataset.prevCat = catSel.value;
            const cat = catSel.value;
            const grouped = window.__saveScriptGrouped || {};
            let oh = '<option value="__NEW__" style="color:#4ade80;font-weight:bold;">➕ 新建项目</option>';
            (grouped[cat] || []).forEach(p => { oh += `<option value="${p.name}">${p.name}</option>`; });
            projSel.innerHTML = oh;
            // 该分类下有项目默认选第一个，没有则停在「➕ 新建项目」
            if (projSel.options.length > 1) projSel.selectedIndex = 1;
            // 新建项目分类下拉同步跟随当前分类
            const nc = document.getElementById('newProjectCategorySelect');
            if (nc) { for (const o of nc.options) { if (o.value === cat) { nc.value = cat; break; } } }
            toggleNewProjectInput();
        }

        // 🔴 2026-08-31 新建项目分类下拉的「➕ 新建分类…」：prompt 创建后选中，取消回退
        function newProjectCategoryChange() {
            const nc = document.getElementById('newProjectCategorySelect');
            if (!nc) return;
            if (nc.value === '__NEWCAT__') {
                const nm = (typeof _importPromptNewCategory === 'function') ? _importPromptNewCategory() : null;
                if (!nm) {
                    nc.value = nc.dataset.prevCat || (nc.options[0] && nc.options[0].value) || '';
                } else {
                    let has = false;
                    for (const o of nc.options) { if (o.value === nm) { has = true; break; } }
                    if (!has) {
                        const opt = document.createElement('option');
                        opt.value = nm; opt.textContent = nm;
                        nc.insertBefore(opt, nc.querySelector('option[value="__NEWCAT__"]'));
                    }
                    nc.value = nm;
                    // 外层分类下拉同步补上（两边共用一份分类）
                    const catSel = document.getElementById('saveScriptCategorySelect');
                    if (catSel) {
                        let ch = false;
                        for (const o of catSel.options) { if (o.value === nm) { ch = true; break; } }
                        if (!ch) {
                            const opt2 = document.createElement('option');
                            opt2.value = nm; opt2.textContent = nm;
                            catSel.insertBefore(opt2, catSel.querySelector('option[value="__NEWCAT__"]'));
                        }
                    }
                }
            }
            nc.dataset.prevCat = nc.value;
        }

        // 切换新项目输入框显示
        function toggleNewProjectInput() {
            const select = document.getElementById('saveScriptProjectSelect');
            const nameRow = document.getElementById('newProjectInputRow');
            const categoryRow = document.getElementById('newProjectCategoryRow');
            if (!select || !nameRow || !categoryRow) return;

            if (select.value === '__NEW__') {
                nameRow.style.display = 'block';
                categoryRow.style.display = 'block';
                document.getElementById('newProjectNameInput')?.focus();
            } else {
                nameRow.style.display = 'none';
                categoryRow.style.display = 'none';
            }
        }

        // 执行保存脚本到项目（externalContent/windowId 提供副本内容，用于需求墙副本另存为；源文件不变）
        function doSaveScriptToProject(type, externalContent, windowId) {
            let scriptContent = externalContent || '';
            if (!scriptContent && windowId && window.__notebookSaveContent && window.__notebookSaveContent[windowId]) {
                scriptContent = window.__notebookSaveContent[windowId];
            }
            if (!scriptContent) {
                scriptContent = (type === 'activity' ? window._activityScriptOutput : window._dungeonScriptOutput);
            }
            const isCopy = !!(externalContent || (windowId && window.__notebookSaveContent && window.__notebookSaveContent[windowId]));
            const selectValue = document.getElementById('saveScriptProjectSelect')?.value;
            const fileName = document.getElementById('saveScriptFileName')?.value?.trim();

            if (!fileName || !scriptContent) {
                alert('请填写完整信息！');
                return;
            }

            // 判断是新建项目还是保存到现有项目
            if (selectValue === '__NEW__') {
                // 新建项目
                const newProjectName = document.getElementById('newProjectNameInput')?.value?.trim();
                let newCategory = document.getElementById('newProjectCategorySelect')?.value || '默认分类';
                if (!newProjectName) {
                    alert('请输入新项目名称！');
                    return;
                }
                // 兜底：停在「➕ 新建分类…」没触发 change 时，在这里补建（正常路径已在下拉里创建好）
                if (newCategory === '__NEWCAT__') {
                    newCategory = (typeof _importPromptNewCategory === 'function') ? _importPromptNewCategory() : null;
                    if (!newCategory) return;
                }

                // 创建新项目数据
                const newProjectData = {
                    name: newProjectName,
                    category: newCategory,
                    timestamp: new Date().toISOString(),
                    myHandCards: [],
                    teammateHandCards: [],
                    myPlacedCards: [],
                    teammatePlacedCards: [],
                    cardLevels: {},
                    cardSkins: {},
                    fusionSkins: {},
                    myDeckInfo: '',
                    teammateDeckInfo: '',
                    notepad: '',
                    txtFiles: [{ name: fileName, content: scriptContent, marks: (window.__notebookSaveMarks && window.__notebookSaveMarks[windowId]) ? window.__notebookSaveMarks[windowId] : [] }],
                    referenceImages: []
                };

                // 直接保存新项目
                saveProjectToDBDirect(newProjectData).then(() => {
                    document.getElementById('saveScriptModal')?.remove();
                    showToast(`✅ 新项目"${newProjectName}"已创建（分类：${newCategory}）${isCopy ? '，副本已保存（源文件不变）' : '，脚本已保存'}！`);
                    refreshProjectSelectors();
                    // 【修复】新建项目后切换到它：loadProjectFromDB 内部 clearCurrentData() 会清空记事本等残留，
                    // 避免屏幕上仍显示上一个项目的旧记事本（此前只存库不切项目，文本框未清）
                    return loadProjectFromDB(newProjectName);
                }).then(() => {
                    const sel = document.getElementById('projectSelector1');
                    if (sel && newProjectName) sel.value = newProjectName;
                }).catch(err => {
                    console.error('创建项目失败:', err);
                    alert('创建项目失败: ' + err);
                });
            } else {
                // 保存到现有项目
                const projectName = selectValue;
                if (!projectName) {
                    alert('请选择项目！');
                    return;
                }

                // 从数据库获取目标项目数据（不影响当前项目状态）
                getProjectFromDB(projectName).then(project => {
                    if (!project) {
                        throw new Error('项目不存在');
                    }

                    // 获取项目的txtFiles
                    const projectTxtFiles = Array.isArray(project.txtFiles) ? project.txtFiles : [];

                    // 检查是否已存在同名文件
                    const existIdx = projectTxtFiles.findIndex(f => f.name === fileName);
                    if (existIdx !== -1) {
                        if (!confirm(`项目"${projectName}"中已存在"${fileName}"，是否覆盖？`)) return;
                        projectTxtFiles[existIdx].content = scriptContent;
                        if (window.__notebookSaveMarks && window.__notebookSaveMarks[windowId]) projectTxtFiles[existIdx].marks = window.__notebookSaveMarks[windowId];
                    } else {
                        projectTxtFiles.push({ name: fileName, content: scriptContent, marks: (window.__notebookSaveMarks && window.__notebookSaveMarks[windowId]) ? window.__notebookSaveMarks[windowId] : [] });
                    }

                    // 更新项目数据中的txtFiles
                    project.txtFiles = projectTxtFiles;
                    project.timestamp = new Date().toISOString();

                    // 使用 saveProjectToDBDirect 直接保存修改后的项目数据
                    return saveProjectToDBDirect(project);
                }).then(() => {
                    document.getElementById('saveScriptModal')?.remove();
                    showToast(isCopy ? `✅ 已导入副本到项目"${projectName}"（源文件不变）` : `✅ 脚本已保存到项目"${projectName}"`);

                    // 如果保存到当前项目，刷新脚本文件列表
                    if (projectName === currentProjectName) {
                        const existIdx = txtFiles.findIndex(f => f.name === fileName);
                        if (existIdx !== -1) {
                            txtFiles[existIdx].content = scriptContent;
                            if (window.__notebookSaveMarks && window.__notebookSaveMarks[windowId]) txtFiles[existIdx].marks = window.__notebookSaveMarks[windowId];
                        } else {
                            txtFiles.push({ name: fileName, content: scriptContent, marks: (window.__notebookSaveMarks && window.__notebookSaveMarks[windowId]) ? window.__notebookSaveMarks[windowId] : [] });
                        }
                        updateTxtFilesList();
                    }
                }).catch(err => {
                    console.error('保存脚本失败:', err);
                    alert('保存失败: ' + err);
                });
            }
        }

        // 通用面板拖拽功能
        // 需求墙移动/缩放时同步贡献榜（保持贴附墙右侧关系，跟随墙一起移动+高度一致）
        function syncReputationToWall() {
            const wall = document.getElementById('messageWall');
            const rp = document.getElementById('reputationPanel');
            if (!wall || !rp) return;
            if (rp.style.display === 'none' || rp.style.display === '') return;
            const r = wall.getBoundingClientRect();
            rp.style.left = (r.left + r.width + 10) + 'px';
            rp.style.top = r.top + 'px';
            rp.style.height = r.height + 'px';
            rp.style.right = 'auto';
        }
        function startPanelDrag(e, panelId) {
            if (e.target.closest('button') || e.target.closest('select') || e.target.closest('input') || e.target.closest('.wall-resize-handle')) return;
            e.preventDefault();
            const panel = document.getElementById(panelId);
            if (!panel) return;
            const rect = panel.getBoundingClientRect();
            const ox = e.clientX - rect.left;
            const oy = e.clientY - rect.top;
            function onMove(ev) {
                panel.style.left = Math.max(0, ev.clientX - ox) + 'px';
                panel.style.top = Math.max(0, ev.clientY - oy) + 'px';
                panel.style.right = 'auto';
                if (panelId === 'messageWall') syncReputationToWall();
            }
            function onUp() {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
            }
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        }

        function startPanelTouch(e, panelId) {
            if (e.target.closest('button') || e.target.closest('select') || e.target.closest('input') || e.target.closest('.wall-resize-handle')) return;
            if (e.touches.length !== 1) return;
            const panel = document.getElementById(panelId);
            if (!panel) return;
            const rect = panel.getBoundingClientRect();
            const ox = e.touches[0].clientX - rect.left;
            const oy = e.touches[0].clientY - rect.top;
            function onMove(ev) {
                if (ev.touches.length !== 1) return;
                panel.style.left = Math.max(0, ev.touches[0].clientX - ox) + 'px';
                panel.style.top = Math.max(0, ev.touches[0].clientY - oy) + 'px';
                panel.style.right = 'auto';
                if (panelId === 'messageWall') syncReputationToWall();
            }
            function onUp() {
                document.removeEventListener('touchmove', onMove);
                document.removeEventListener('touchend', onUp);
                document.removeEventListener('touchcancel', onUp);
            }
            document.addEventListener('touchmove', onMove, {passive: true});
            document.addEventListener('touchend', onUp);
            document.addEventListener('touchcancel', onUp);
        }

        // 需求墙缩放（右下角手柄拖动改变宽高），并同步贡献榜位置
        function startPanelResize(e) {
            e.preventDefault();
            e.stopPropagation();
            const panel = document.getElementById('messageWall');
            if (!panel) return;
            const rect = panel.getBoundingClientRect();
            const startX = e.clientX, startY = e.clientY;
            const startW = rect.width, startH = rect.height;
            function onMove(ev) {
                const nw = Math.max(300, Math.min(window.innerWidth - 40, startW + (ev.clientX - startX)));
                const nh = Math.max(350, Math.min(window.innerHeight - 40, startH + (ev.clientY - startY)));
                panel.style.width = nw + 'px';
                panel.style.height = nh + 'px';
                syncReputationToWall();
            }
            function onUp() {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                document.body.style.userSelect = '';
            }
            document.body.style.userSelect = 'none';
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        }
        window.startPanelResize = startPanelResize;
        window.syncReputationToWall = syncReputationToWall;

        document.addEventListener('DOMContentLoaded', () => {
            makePanelDraggable('referencePanel', 'referencePanelHeader');
            makePanelDraggable('notepadPanel', 'notepadPanelHeader');
            makePanelDraggable('txtFilesPanel', 'txtFilesPanelHeader');
            makePanelDraggable('activityCalcPanel', 'activityCalcPanelHeader');
        });

        function makePanelDraggable(panelId, headerId) {
            const panel = document.getElementById(panelId);
            const header = document.getElementById(headerId);
            if (!panel || !header) return;
            header.addEventListener('mousedown', function(e) { startPanelDrag(e, panelId); });
            header.addEventListener('touchstart', function(e) { startPanelTouch(e, panelId); }, {passive: true});
        }

        // ==================== 🔧 异常诊断 弹窗渲染 ====================
        // 依赖 app-local.js 暴露的 window.runDiagnostics() 返回各检查项结果数组。
        window.openDiagnosticsModal = async function (forceRerun) {
            const modal = document.getElementById('diagModal');
            const list = document.getElementById('diagList');
            const summary = document.getElementById('diagSummary');
            if (!modal || !list) { alert('诊断模块未加载（app-local.js 缺失？）'); return; }
            modal.style.display = 'flex';
            summary.textContent = '正在全面检查…';
            list.innerHTML = '<div style="color:rgba(255,255,255,0.5);padding:10px 0;">⏳ 运行中，请稍候（含网络测速）…</div>';
            if (typeof window.runDiagnostics !== 'function') {
                list.innerHTML = '<div style="color:#ff6b6b;padding:10px 0;">❌ 诊断函数未加载（app-local.js 未就绪），请联系 wx：gyqsvip</div>';
                summary.textContent = '诊断不可用';
                return;
            }
            let items = [];
            try {
                items = await window.runDiagnostics();
            } catch (e) {
                list.innerHTML = '<div style="color:#ff6b6b;padding:10px 0;">❌ 诊断过程异常：' + String(e && e.message || e) + '，联系 wx：gyqsvip</div>';
                summary.textContent = '诊断失败';
                return;
            }
            const colorMap = { ok: '#4caf50', warn: '#ff9800', error: '#ff5252', info: '#4fc3f7', running: '#aaa' };
            const iconMap = { ok: '✅', warn: '⚠️', error: '❌', info: 'ℹ️', running: '⏳' };
            let errCount = 0, warnCount = 0;
            const html = items.map(it => {
                if (it.status === 'error') errCount++;
                else if (it.status === 'warn') warnCount++;
                const c = colorMap[it.status] || '#fff';
                const ic = iconMap[it.status] || 'ℹ️';
                const adv = it.advice ? ('<div style="margin-top:4px;color:#ffcc80;font-size:0.78rem;">↳ 分析：' + it.advice + '</div>') : '';
                return '<div style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.06);">' +
                    '<div style="display:flex;gap:8px;align-items:baseline;"><span style="color:' + c + ';">' + ic + '</span>' +
                    '<span style="font-weight:600;color:#fff;">' + it.name + '</span></div>' +
                    (it.detail ? ('<div style="margin-top:3px;color:rgba(255,255,255,0.7);font-size:0.8rem;padding-left:22px;word-break:break-all;">' + it.detail + '</div>') : '') +
                    adv + '</div>';
            }).join('');
            list.innerHTML = html;
            let verdict;
            if (errCount > 0) verdict = '❌ 发现 ' + errCount + ' 项异常（标红项请按分析处理，仍无法解决联系 wx：gyqsvip）';
            else if (warnCount > 0) verdict = '⚠️ 检查完成，' + warnCount + ' 项提醒（多为非致命，可忽略或按提示优化）';
            else verdict = '✅ 全部检查通过，非数据丢失问题；若仍异常多为网络/远端服务波动，可稍后重试';
            summary.textContent = verdict;
        };

        // ==================== ① 清理缓存 / 重建索引 ====================
        // 温和清理：仅清 SW/CacheStorage + 皮肤缓存，不动 localStorage/tfjl.dat，然后重预热皮肤。
        window.clearCacheAndReindex = async function () {
            if (!confirm('🔄 清理缓存并重建索引？\n\n将清除：\n• Service Worker 缓存\n• CacheStorage 全部缓存\n• 皮肤缓存（浏览器/App本地图缓存）\n\n不会动你的设置/项目/昵称（这些走 tfjl.dat 落盘）。\n清完后重新加载皮肤，首次略慢。')) return;
            try {
                // 1. 通知 SW + 清 CacheStorage
                if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
                    try { navigator.serviceWorker.controller.postMessage('CLEAR_CACHE'); } catch (e) {}
                }
                if (window.caches) {
                    const names = await caches.keys();
                    await Promise.all(names.map(n => caches.delete(n)));
                }
                // 2. 皮肤缓存/重拉（复用现有修复逻辑）
                if (typeof window.repairSkins === 'function') await window.repairSkins();
                // 3. 重新预热皮肤（若存在）
                if (typeof window._preheatSkins === 'function') {
                    try { await window._preheatSkins(); } catch (e) {}
                }
                alert('✅ 缓存清理完成，皮肤已重新加载。如需彻底绕过缓存可刷新页面。');
            } catch (e) {
                alert('⚠️ 清理异常：' + String(e && e.message || e));
            }
        };

        // ==================== ② 数据备份 / 导出 + 恢复 ====================
        window.backupDataExport = async function () {
            try {
                const api = window.__tfjlDiagApi;
                // 收集 localStorage（排除易变/敏感）
                const skip = new Set(['TFJL_Password', 'TFJL_LoggedIn', '__tfjl_diag_probe__']);
                const ls = {};
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (skip.has(k)) continue;
                    ls[k] = localStorage.getItem(k);
                }
                // 收集 App 统一存储 tfjl.dat
                let appStore = null;
                if (api && api.getStoreMap) {
                    try { appStore = JSON.stringify([...api.getStoreMap().entries()]); } catch (e) {}
                }
                // 收集 IndexedDB 项目
                let projects = [];
                try {
                    if (typeof window.__tfjlLoadProjectList === 'function') projects = await window.__tfjlLoadProjectList();
                } catch (e) {}
                // 🔴 2026-09-03 收集小卡片（本机阵容卡片）随系统备份一起导出
                let cards = [];
                try { if (typeof _cardList === 'function') cards = await _cardList(); } catch (e) {}

                const payload = {
                    __tfjl_backup__: true,
                    version: 's1.0.199',
                    exportedAt: new Date().toISOString(),
                    appStore,
                    projects,
                    cards,
                    localStorage: ls,
                };
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const ts = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'tfjl-backup-' + ts + '.json';
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(a.href), 3000);
                alert('✅ 备份已导出：tfjl-backup-' + ts + '.json\n\n包含：设置/昵称(tfjl.dat) + 项目(IndexedDB) + 浏览器缓存项。\n换机或清缓存后，用本菜单「💾 恢复备份」选此文件即可还原。');
            } catch (e) {
                alert('⚠️ 备份失败：' + String(e && e.message || e));
            }
        };

        window.backupDataRestore = async function () {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'application/json,.json';
            input.onchange = async () => {
                const file = input.files && input.files[0];
                if (!file) return;
                if (!confirm('💾 恢复备份？\n\n将用备份文件覆盖当前：\n• 设置/昵称（写回 tfjl.dat）\n• 项目（写回 IndexedDB + App磁盘）\n• 浏览器缓存项\n\n当前未备份的数据会被覆盖，确认继续？')) return;
                try {
                    const text = await file.text();
                    const data = JSON.parse(text);
                    if (!data.__tfjl_backup__) throw new Error('不是有效的 tfjl 备份文件');
                    const api = window.__tfjlDiagApi;
                    // 1. localStorage 回灌
                    if (data.localStorage) {
                        for (const k in data.localStorage) localStorage.setItem(k, data.localStorage[k]);
                    }
                    // 2. 项目写回 IndexedDB + App 磁盘
                    if (Array.isArray(data.projects) && data.projects.length) {
                        if (typeof window.__tfjlSaveAllProjects === 'function') await window.__tfjlSaveAllProjects(data.projects);
                    }
                    // 3. App 统一存储写回并落盘
                    if (data.appStore && api && api.getStoreMap) {
                        try {
                            const entries = JSON.parse(data.appStore);
                            const map = api.getStoreMap();
                            entries.forEach(([k, v]) => map.set(k, v));
                            if (api.syncAllNow) await api.syncAllNow();
                        } catch (e) { console.warn('appStore 恢复失败:', e); }
                    }
                    // 🔴 2026-09-03 小卡片写回 IndexedDB
                    if (Array.isArray(data.cards) && data.cards.length) {
                        for (const c of data.cards) {
                            if (c && c.dataUrl) { try { await _cardSave(c.dataUrl, { projectName: c.projectName || '导入卡片', code: c.code || '', kind: c.kind || 'gen', source: c.source || '' }); } catch (e) {} }
                        }
                    }
                    alert('✅ 恢复完成！部分变更（如皮肤/英雄缓存）需刷新页面后完全生效。建议刷新。');
                } catch (e) {
                    alert('⚠️ 恢复失败：' + String(e && e.message || e));
                }
            };
            input.click();
        };

        // ==================== ③ 存储占用统计 ====================
        window.showStorageStats = function () {
            const api = window.__tfjlDiagApi;
            const isApp = !!(api && api.isTauriApp);
            const fmt = (b) => (b >= 1048576 ? (b / 1048576).toFixed(2) + ' MB' : b >= 1024 ? (b / 1024).toFixed(1) + ' KB' : b + ' B');

            // 🔴 先建好 modal 并绑好关闭事件（同步、在任何 await 之前），
            // 否则一旦后面 await 抛错，事件没绑上→遮罩残留→全屏点不动必须刷新。
            const modal = document.createElement('div');
            modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:99999;display:flex;align-items:center;justify-content:center;';
            modal.innerHTML = '<div style="background:#1a1f2e;border:1px solid rgba(255,255,255,0.15);border-radius:14px;max-width:480px;width:90%;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,0.6);">' +
                '<div style="font-size:1.05rem;font-weight:600;color:#ffd54f;margin-bottom:12px;">📊 存储占用统计</div>' +
                '<div id="__ssBody" style="min-height:60px;color:rgba(255,255,255,0.6);font-size:0.82rem;">⏳ 统计中…</div>' +
                '<div style="margin-top:16px;text-align:right;"><button id="__ssCloseBtn" style="background:#ffd54f;color:#1a1f2e;border:none;padding:6px 16px;border-radius:6px;cursor:pointer;font-weight:600;">关闭</button></div>' +
                '</div>';
            document.body.appendChild(modal);
            const closeFn = () => { if (modal && modal.parentNode) modal.parentNode.removeChild(modal); };
            const closeBtn = modal.querySelector('#__ssCloseBtn');
            if (closeBtn) closeBtn.addEventListener('click', closeFn);
            modal.addEventListener('click', (e) => { if (e.target === modal) closeFn(); });

            // 异步填充数据（失败也不影响关闭）
            (async () => {
                const lines = [];
                try {
                    // localStorage
                    let lsBytes = 0;
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        lsBytes += (k.length + (localStorage.getItem(k) || '').length) * 2;
                    }
                    lines.push(['浏览器缓存 localStorage', localStorage.length + ' 项', fmt(lsBytes)]);

                    // tfjl.dat（App）
                    if (isApp && api.getSyncDir) {
                        try {
                            const raw = await api.readTextFile(api.getDatPath(api.getSyncDir()));
                            lines.push(['统一存储 tfjl.dat (App)', raw ? '存在' : '空', fmt(raw ? raw.length * 2 : 0)]);
                        } catch (e) { lines.push(['统一存储 tfjl.dat (App)', '读取失败', '—']); }
                    } else {
                        lines.push(['统一存储 tfjl.dat', '仅限App版', '—']);
                    }

                    // 项目
                    let projCount = 0, projBytes = 0;
                    try {
                        if (typeof window.__tfjlLoadProjectList === 'function') {
                            const pj = await window.__tfjlLoadProjectList();
                            projCount = Array.isArray(pj) ? pj.length : 0;
                            projBytes = JSON.stringify(pj).length * 2;
                        }
                    } catch (e) {}
                    lines.push(['项目数据 (IndexedDB)', projCount + ' 个', fmt(projBytes)]);

                    // CacheStorage
                    let cacheBytes = 0, cacheN = 0;
                    if (window.caches) {
                        try {
                            const names = await caches.keys();
                            cacheN = names.length;
                            for (const n of names) {
                                const c = await caches.open(n);
                                const reqs = await c.keys();
                                for (const r of reqs) { try { const res = await c.match(r); if (res) cacheBytes += (res.headers.get('content-length') | 0); } catch (e) {} }
                            }
                        } catch (e) {}
                    }
                    lines.push(['资源缓存 CacheStorage', cacheN + ' 个缓存', fmt(cacheBytes)]);

                    const html = lines.map(([n, c, s]) =>
                        '<div style="display:flex;justify-content:space-between;padding:7px 2px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:0.82rem;">' +
                        '<span style="color:rgba(255,255,255,0.8);">' + n + '</span>' +
                        '<span style="color:#ffd54f;">' + c + '</span>' +
                        '<span style="color:rgba(255,255,255,0.6);">' + s + '</span></div>'
                    ).join('');
                    const body = modal.querySelector('#__ssBody');
                    if (body) body.innerHTML = html;
                } catch (e) {
                    const body = modal.querySelector('#__ssBody');
                    if (body) body.innerHTML = '❌ 统计出错：' + String(e && e.message || e);
                }
            })();
        };

        // ==================== 📸 阵容一键分享图（2026-08-31） ====================
        // 把当前上阵阵容（我方 7 格 + 队友 7 格）canvas 渲染成一张分享图：职业渐变底/皮肤图/等级徽章/
        // 魔化🔮/融合副卡（左上金框斜切）/洗炼减伤，底部附 8 位项目短码 + 二维码。
        // 分享即整个项目上传 Gist（阵容+脚本+记事本），接收方报短码 / 扫码 / 点 #pg= 链接 →
        // 与「分享整个项目」同款导入（完整项目），不再有独立的阵容码/离线码链路。
        // 数据源直接读 DOM 槽位：所见即所得，皮肤层 <img> 已解码（blob:/asset: 同源无跨域），canvas 不污染。

        // 职业渐变（与 styles.css .battle-slot.filled[data-profession] 保持一致，改 CSS 记得同步这里）
        const LINEUP_PROF_COLORS = {
            warrior: ['#dc2626', '#991b1b'], mage: ['#93c5fd', '#60a5fa'], archer: ['#3b82f6', '#1d4ed8'],
            summoner: ['#a855f7', '#7c3aed'], priest: ['#4ade80', '#22c55e'], warlock: ['#374151', '#1f2937'],
            panda: ['#fcd34d', '#f59e0b'], engineering: ['#14b8a6', '#0d9488'], pokeball: ['#ef4444', '#b91c1c']
        };

        // 读取一侧（u=我方 / t=队友）7 个槽位（u0/t0 是工程格）的展示数据；空槽返回 null 占位
        function _lineupCollect(prefix) {
            const out = [];
            for (let i = 0; i <= 6; i++) {
                const slot = document.querySelector('.battle-slot[data-slot="' + prefix + i + '"]');
                if (!slot || !slot.classList.contains('filled')) { out.push(null); continue; }
                const nameEl = slot.querySelector('.card-name');
                const badge = slot.querySelector('.card-level-badge');
                const badgeTxt = badge ? (badge.textContent || '') : '';
                const _full = (nameEl && nameEl.dataset && nameEl.dataset.fullName) || (nameEl ? nameEl.textContent : '');
                // 🔴 2026-10-08 融合副卡等级/魔化：副卡数据按「副卡名」全局存（window.fusionLevels/fusionMoHua），
                //    分享图之前只画了主卡角标，副卡只有图没有等级/魔化 → 这里补采，画到副卡角上。
                let fusedLevel = '', fusedMohua = false;
                try {
                    const parts = (typeof window.getFusionParts === 'function') ? window.getFusionParts(_full) : null;
                    if (parts && parts.length >= 2) {
                        const sub = parts[1];
                        fusedLevel = (window.fusionLevels && window.fusionLevels[sub] !== undefined) ? String(window.fusionLevels[sub]) : '1';
                        fusedMohua = !!(window.fusionMoHua && window.fusionMoHua[sub] === true);
                    }
                } catch (e) {}
                out.push({
                    slot: prefix + i,
                    name: _full,
                    display: nameEl ? nameEl.textContent : '',
                    level: badgeTxt.replace('👹', '').trim(),
                    mohua: badgeTxt.indexOf('👹') >= 0 || !!slot.querySelector('.card-mohua-icon'),
                    skin: (badge && badge.dataset && badge.dataset.skin) || '',
                    q: (badge && badge.dataset && badge.dataset.cardType) || '',   // 品质(gold/purple/blue/green)，等级方块上色
                    prof: slot.dataset.profession || '',
                    eng: slot.dataset.type === 'engineering',
                    fusedLevel: fusedLevel,
                    fusedMohua: fusedMohua,
                    mainImg: slot.querySelector('.skin-layer'),
                    fusedImg: slot.querySelector('.skin-layer-fused')
                });
            }
            return out;
        }

        // 采集手牌区未上阵的卡（游戏每人带10张：上阵7 + 手牌3；手牌 = 容器里无 .placed 的卡）
        // ⚠️ 手牌皮肤层类名与战斗槽不同：主皮 .hand-skin-layer、融合副卡 .hand-skin-fused（applyFusionSkinToHandCard），
        //    纯背景皮走 applySkinBgToHandCard 也可能残留 .skin-layer（兼容两套一起取）
        function _lineupCollectHand(containerId) {
            const out = [];
            let els = [];
            try { els = document.querySelectorAll('#' + containerId + ' .selected-card'); } catch (e) { return out; }
            els.forEach(function (el) {
                if (!el || !el.classList || el.classList.contains('empty') || el.classList.contains('placed')) return;
                const nameEl = el.querySelector('.card-name');
                const badge = el.querySelector('.card-level-badge');
                const badgeTxt = badge ? (badge.textContent || '') : '';
                const _full = (nameEl && nameEl.dataset && nameEl.dataset.fullName) || (nameEl ? nameEl.textContent : '');
                // 🔴 2026-10-08 融合副卡等级/魔化（同 _lineupCollect）
                let fusedLevel = '', fusedMohua = false;
                try {
                    const parts = (typeof window.getFusionParts === 'function') ? window.getFusionParts(_full) : null;
                    if (parts && parts.length >= 2) {
                        const sub = parts[1];
                        fusedLevel = (window.fusionLevels && window.fusionLevels[sub] !== undefined) ? String(window.fusionLevels[sub]) : '1';
                        fusedMohua = !!(window.fusionMoHua && window.fusionMoHua[sub] === true);
                    }
                } catch (e) {}
                out.push({
                    slot: 'h',
                    name: _full,
                    display: nameEl ? nameEl.textContent : '',
                    level: badgeTxt.replace('👹', '').trim(),
                    mohua: badgeTxt.indexOf('👹') >= 0 || !!el.querySelector('.card-mohua-icon'),
                    skin: (badge && badge.dataset && badge.dataset.skin) || '',
                    q: (badge && badge.dataset && badge.dataset.cardType) || '',   // 品质(gold/purple/blue/green)
                    prof: el.dataset.profession || '',
                    eng: el.dataset.engineering === 'true',
                    fusedLevel: fusedLevel,
                    fusedMohua: fusedMohua,
                    mainImg: el.querySelector('.hand-skin-layer') || el.querySelector('.skin-layer'),
                    fusedImg: el.querySelector('.hand-skin-fused') || el.querySelector('.skin-layer-fused')
                });
            });
            return out;
        }

        // ---- canvas 绘图小工具 ----
        function _lineupRoundRect(ctx, x, y, w, h, r) {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + w, y, x + w, y + h, r);
            ctx.arcTo(x + w, y + h, x, y + h, r);
            ctx.arcTo(x, y + h, x, y, r);
            ctx.arcTo(x, y, x + w, y, r);
            ctx.closePath();
        }
        function _lineupDrawCover(ctx, img, x, y, w, h) {
            const iw = img.naturalWidth, ih = img.naturalHeight;
            if (!iw || !ih) return;
            const scale = Math.max(w / iw, h / ih);
            const dw = iw * scale, dh = ih * scale;
            ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        }

        // 🔴 2026-10-08 等级/魔化角标：完全复刻主页（createLevelBadgeHTML + styles.css 3308+）：
        //    等级=左下角品质色方块(.card-level-number 22px)，魔化=右下角官方恶魔图标(.card-mohua-icon 28px)。
        //    旧的「右上角 等级+👹 合并角标」已废弃（用户要求与主页完全一致）。
        const LINEUP_Q_COLORS = { gold: '#FFD700', purple: '#A855F7', blue: '#3B82F6', green: '#22C55E' };
        let _mohuaIconImg = null;
        // 预加载官方魔化图标（与主页同源 PNG）；同源不污染 canvas
        function _preloadMohuaIcon() {
            return new Promise(function (res) {
                if (_mohuaIconImg && _mohuaIconImg.complete && _mohuaIconImg.naturalWidth) return res(_mohuaIconImg);
                const img = new Image();
                img.onload = function () { _mohuaIconImg = img; res(img); };
                img.onerror = function () { res(null); };
                img.src = 'skins/icons/mohua-icon.png';
            });
        }
        // 左下角等级方块（品质色底 + 深色粗数字，复刻 .card-level-number）
        function _lineupDrawLvSquare(ctx, x, y, size, level, q) {
            if (level === '' || level === null || level === undefined) return;
            const col = LINEUP_Q_COLORS[q] || LINEUP_Q_COLORS.gold;
            _lineupRoundRect(ctx, x, y, size, size, Math.max(2, Math.round(size * 0.18)));
            ctx.fillStyle = col;
            ctx.fill();
            ctx.fillStyle = '#1a1a2e';
            ctx.font = '900 ' + Math.max(8, Math.round(size * 0.55)) + 'px "Microsoft YaHei", sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(String(level), x + size / 2, y + size / 2 + size * 0.04);
        }
        // 右下角魔化图标（官方红恶魔 PNG，复刻 .card-mohua-icon）
        function _lineupDrawMohuaIcon(ctx, x, y, size) {
            const img = _mohuaIconImg;
            if (!img || !img.complete || !img.naturalWidth) return;
            try { ctx.drawImage(img, x, y, size, size); } catch (e) {}
        }

        // 画一个槽位卡片（字号随卡宽缩放，紧凑版默认 94×110）。card 为 null 时画空槽。
        function _lineupDrawSlot(ctx, x, y, w, h, card) {
            const s = w / 120;                       // 相对标准卡(120宽)的缩放系数
            const r = Math.max(6, Math.round(12 * s));
            if (!card) {
                _lineupRoundRect(ctx, x, y, w, h, r);
                ctx.fillStyle = 'rgba(255,255,255,0.05)';
                ctx.fill();
                ctx.setLineDash([6, 5]);
                ctx.strokeStyle = 'rgba(255,255,255,0.22)';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle = 'rgba(255,255,255,0.3)';
                ctx.font = Math.round(16 * s) + 'px "Microsoft YaHei", sans-serif';
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText('空', x + w / 2, y + h / 2);
                return;
            }
            const pair = LINEUP_PROF_COLORS[card.prof] || ['#5c6bc0', '#3949ab'];
            const hasImg = !!(card.mainImg && card.mainImg.complete && card.mainImg.naturalWidth > 0);
            // 底：无皮肤=职业渐变铺满；有皮肤=先铺渐变（边框外露），图 cover 裁切
            _lineupRoundRect(ctx, x, y, w, h, r);
            ctx.save();
            ctx.clip();
            const grad = ctx.createLinearGradient(x, y, x + w, y + h);
            grad.addColorStop(0, pair[0]); grad.addColorStop(1, pair[1]);
            ctx.fillStyle = grad;
            ctx.fillRect(x, y, w, h);
            if (hasImg) {
                _lineupDrawCover(ctx, card.mainImg, x, y, w, h);
            }
            // 融合副卡：左上 42% 正方形 + 金色边框 + 右下切角（与 CSS .hand-skin-fused 一致）
            if (card.fusedImg && card.fusedImg.complete && card.fusedImg.naturalWidth > 0) {
                const fo = Math.max(2, Math.round(4 * s));
                const fw = Math.round(w * 0.42), fh = fw;
                const fusedPath = function () {
                    ctx.beginPath();
                    ctx.moveTo(x + fo, y + fo);
                    ctx.lineTo(x + fo + fw, y + fo);
                    ctx.lineTo(x + fo + fw, y + fo + fh * 0.85);
                    ctx.lineTo(x + fo + fw * 0.85, y + fo + fh);
                    ctx.lineTo(x + fo, y + fo + fh);
                    ctx.closePath();
                };
                ctx.save();
                fusedPath();
                ctx.clip();
                _lineupDrawCover(ctx, card.fusedImg, x + fo, y + fo, fw, fh);
                ctx.restore();
                ctx.strokeStyle = '#FFD700';
                ctx.lineWidth = Math.max(1.5, 3 * s);
                fusedPath();
                ctx.stroke();
                // 🔴 2026-10-08 融合副卡角标：与主页一致（左下等级方块 + 右下魔化图标），画在副卡方块内。
                const _ls = Math.max(11, Math.round(20 * s));   // 副卡方块小，等级方块略缩但保持可读
                const _ms = Math.max(13, Math.round(24 * s));
                _lineupDrawLvSquare(ctx, x + fo + Math.max(1, 2 * s), y + fo + fh - _ls - Math.max(1, 2 * s), _ls, card.fusedLevel, card.q);
                if (card.fusedMohua) _lineupDrawMohuaIcon(ctx, x + fo + fw - _ms - Math.max(1, 2 * s), y + fo + fh - _ms - Math.max(1, 2 * s), _ms);
            }
            ctx.restore();
            // 卡名：底部贴边（有皮肤=半透明黑条；无皮肤=居中大字）
            ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
            if (hasImg) {
                const barH = Math.max(16, Math.round(26 * s));
                ctx.fillStyle = 'rgba(0,0,0,0.55)';
                ctx.fillRect(x, y + h - barH, w, barH);
                ctx.fillStyle = '#fff';
                ctx.font = 'bold ' + Math.max(10, Math.round(15 * s)) + 'px "Microsoft YaHei", sans-serif';
                ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 4;
                ctx.fillText(card.display || card.name, x + w / 2, y + h - Math.max(4, Math.round(8 * s)));
                ctx.shadowBlur = 0;
            } else {
                ctx.fillStyle = '#fff';
                ctx.font = 'bold ' + Math.max(11, Math.round(17 * s)) + 'px "Microsoft YaHei", sans-serif';
                ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 4;
                ctx.fillText(card.display || card.name, x + w / 2, y + h / 2 - Math.max(4, Math.round(8 * s)));
                ctx.shadowBlur = 0;
            }
            // 🔴 2026-10-08 等级/魔化角标：与主页一致 —— 左下角品质色等级方块 + 右下角官方魔化图标。
            //    （旧的「右上角 等级+👹 合并角标」已废弃）
            const _mls = Math.max(13, Math.round(22 * s));
            const _mms = Math.max(15, Math.round(28 * s));
            const _m = Math.max(1, Math.round(2 * s));
            _lineupDrawLvSquare(ctx, x + _m, y + h - _mls - _m, _mls, card.level, card.q);
            if (card.mohua) _lineupDrawMohuaIcon(ctx, x + w - _mms - _m, y + h - _mms - _m, _mms);
            // 工程格 🔧 标记
            if (card.eng) {
                ctx.font = Math.round(16 * s) + 'px "Microsoft YaHei", sans-serif';
                ctx.textAlign = 'left'; ctx.textBaseline = 'top';
                ctx.fillStyle = 'rgba(255,255,255,0.95)';
                ctx.fillText('🔧', x + 5, y + 5);
            }
        }

        // 分享图可选背景图片加载
        function _loadShareBgImage(dataUrl) {
            return new Promise(function (res, rej) {
                const img = new Image();
                img.onload = function () { res(img); };
                img.onerror = function () { rej(new Error('背景图加载失败')); };
                img.src = dataUrl;
            });
        }
        // 解析分享背景来源：'lib:<id>' → 从 IndexedDB 图库取 blob 转 objectURL（用完 revoke）；否则原样（dataURL）
        async function _resolveShareBgSrc(val) {
            if (val && String(val).indexOf('lib:') === 0 && typeof window.__bgLibGet === 'function') {
                const rec = await window.__bgLibGet(String(val).slice(4));
                if (rec && rec.blob) return URL.createObjectURL(rec.blob);
                throw new Error('背景图不存在（可能已在图库删除）');
            }
            return val;
        }

        // 生成分享图 canvas（含标题/两行阵容+手牌/8位项目短码/品牌脚注）
        // qrText：传入项目短链（#pg=）时右下角绘制二维码（扫码直达网页版并自动弹导入）
        // shortCode：8 位项目分享短码（整个项目已上传 Gist，导入方输码即得完整项目）
        // customMsg：用户自定义留言（绘制在二维码左侧、推广语上方，随分享图一起发出去）
        // homeQrText：传入主页链接（#pu=）时项目码左侧再画一个主页二维码（扫码进个人主页看全部作品）
        async function _lineupBuildCanvas(qrText, shortCode, customMsg, homeQrText, opts) {
            opts = opts || {};
            const drTxt = function (id) { const el = document.getElementById(id); const m = el && /([\d.]+)/.exec(el.textContent || ''); return m ? m[1] : null; };
            let my, tm, myHand, tmHand, projName, catName, myDr, tmDr;
            let filled;
            if (opts.fromData) {
                // 🔴 2026-09-03 作品分享：卡组直接由数据注入（不从当前打开项目的 DOM 收集）
                my = opts.my || []; tm = opts.tm || []; myHand = opts.myHand || []; tmHand = opts.tmHand || [];
                projName = (opts.projName != null) ? opts.projName : '';
                catName = (opts.catName != null) ? opts.catName : '';
                myDr = (opts.myDr != null) ? opts.myDr : null;
                tmDr = (opts.tmDr != null) ? opts.tmDr : null;
            } else {
                my = _lineupCollect('u');
                tm = _lineupCollect('t');
                myHand = _lineupCollectHand('myHandContainer');
                tmHand = _lineupCollectHand('teammateHandContainer');
                projName = (typeof currentProjectName !== 'undefined' && currentProjectName) ? currentProjectName : '';
                catName = (typeof currentProjectCategory !== 'undefined' && currentProjectCategory) ? String(currentProjectCategory) : '';
                myDr = drTxt('myDamageReduction'); tmDr = drTxt('teammateDamageReduction');
            }
            // 🔴 2026-10-08 预加载官方魔化图标（右下角角标用），失败不阻塞分享
            try { await _preloadMohuaIcon(); } catch (e) {}
            filled = my.concat(tm, myHand, tmHand).filter(Boolean).length;
            if (!filled) return { canvas: null, filled: 0 };

            // 紧凑布局：960 宽 + 94×110 小卡，一张图完整容纳（上阵×2 + 手牌×2 + 短码/二维码）
            const W = 960, PAD = 32;
            const SLOT_W = 94, SLOT_H = 110, GAP = 10;
            const gridW = 7 * SLOT_W + 6 * GAP;
            const gridX = Math.round((W - gridW) / 2);

            const now = new Date();
            const dateStr = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
            const nick = (function () { try { return localStorage.getItem('TFJL_UserName') || '匿名'; } catch (e) { return '匿名'; } })();

            // 底部区（项目短链版才有二维码）：右下角 132px 二维码；左列 = 短码 + 自定义留言 + 推广语 + 生成信息（底边与二维码对齐）
            const QR_SIZE = 132;
            const HOME_QR_SIZE = 104;                             // 主页二维码（比项目码小一号，并排在左侧）
            const hasQr = !!(qrText && typeof window.qrcode === 'function');
            const hasHomeQr = !!(homeQrText && typeof window.qrcode === 'function');
            const codeOnlyH = 92;
            const msgH = 26;                                      // 自定义留言行（用户自由编写，空则不占位）
            const hasMsg = !!(customMsg && String(customMsg).trim());
            // 有码：底部区 = 左列(短码92+留言26+推广/生成62) 与 右列(QR132+说明22) 取高；无码：短码 + 居中脚注64
            const bottomH = hasQr
                ? Math.max(codeOnlyH + (hasMsg ? msgH : 0) + 62, QR_SIZE + 34)
                : codeOnlyH + 64;

            // 高度公式（与下方绘制严格对应）：头部 + 两行阵容 + 手牌行 + 底部区
            const HEAD_H = 78;
            const rowH = 24 + SLOT_H + 16;                       // 上阵行：标签24 + 卡 + 底距16
            const handRowH = function (n) { return n > 0 ? 22 + SLOT_H + 12 : 0; };  // 手牌行更紧凑
            const H = HEAD_H + rowH * 2 + handRowH(myHand.length) + handRowH(tmHand.length) + 8 + bottomH + 12;

            const canvas = document.createElement('canvas');
            canvas.width = W; canvas.height = H;
            const ctx = canvas.getContext('2d');
            // 背景：可选背景图片（cover 铺满 + 45% 压暗，保证卡面/文字清晰），否则默认深色渐变
            const _drawDefBg = function () {
                const bg = ctx.createLinearGradient(0, 0, W, H);
                bg.addColorStop(0, '#1a1a2e'); bg.addColorStop(1, '#141426');
                ctx.fillStyle = bg;
                ctx.fillRect(0, 0, W, H);
            };
            if (opts.bgDataUrl) {
                let _u = null;
                try {
                    _u = await _resolveShareBgSrc(opts.bgDataUrl);
                    const _bgImg = await _loadShareBgImage(_u);
                    const _s = Math.max(W / _bgImg.width, H / _bgImg.height);
                    const _dw = _bgImg.width * _s, _dh = _bgImg.height * _s;
                    ctx.drawImage(_bgImg, (W - _dw) / 2, (H - _dh) / 2, _dw, _dh);
                    ctx.fillStyle = 'rgba(10,10,24,0.45)';
                    ctx.fillRect(0, 0, W, H);
                } catch (e) { _drawDefBg(); }
                try { if (_u && _u.indexOf('blob:') === 0) URL.revokeObjectURL(_u); } catch (e) {}
            } else {
                _drawDefBg();
            }
            // 标题 = 阵容名字（一眼看出打什么，最显眼）；副标题 = 品牌 + 分类(金) + 日期 + 作者（小一号）
            // 🔴 2026-09-06 卡片名称自定义：opts.cardName 优先（分享者填写的主题），否则用项目名兜底，再否则「当前阵容」
            ctx.textBaseline = 'alphabetic';
            ctx.textAlign = 'center';
            const _nameTitle = (opts.cardName && String(opts.cardName).trim()) ? String(opts.cardName).trim() : (projName ? projName : '当前阵容');
            ctx.fillStyle = '#ffd700';
            let _nameFont = 30;
            ctx.font = 'bold ' + _nameFont + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
            // 阵容名过长自动缩小字号，避免溢出画布
            while (ctx.measureText(_nameTitle).width > W - 48 && _nameFont > 18) {
                _nameFont -= 2;
                ctx.font = 'bold ' + _nameFont + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
            }
            ctx.fillText(_nameTitle, W / 2, 42);
            // 副标题分段绘制：品牌 + 分类段金色加粗 + 其余半透明白（分段测量宽度后整体居中）
            ctx.font = 'bold 18px "Microsoft YaHei", sans-serif';
            const segs = [
                { t: '塔防精灵 · 阵容分享', bold: false },
                catName ? { t: '📁 ' + catName, bold: true } : null,
                { t: dateStr, bold: false },
                { t: 'by ' + nick, bold: false }
            ].filter(Boolean);
            const SEP = '　·　';
            const segW = segs.map(function (s) {
                ctx.font = s.bold ? 'bold 18px "Microsoft YaHei", sans-serif' : '17px "Microsoft YaHei", sans-serif';
                return ctx.measureText(s.t).width;
            });
            ctx.font = '17px "Microsoft YaHei", sans-serif';
            const sepW = ctx.measureText(SEP).width;
            const subW = segW.reduce(function (a, b) { return a + b; }, 0) + sepW * (segs.length - 1);
            let subX = Math.round((W - subW) / 2);
            ctx.textAlign = 'left';
            segs.forEach(function (s, i) {
                ctx.font = s.bold ? 'bold 18px "Microsoft YaHei", sans-serif' : '17px "Microsoft YaHei", sans-serif';
                ctx.fillStyle = s.bold ? '#ffd700' : 'rgba(255,255,255,0.65)';
                ctx.fillText(s.t, subX, 67);
                subX += segW[i];
                if (i < segs.length - 1) {
                    ctx.font = '17px "Microsoft YaHei", sans-serif';
                    ctx.fillStyle = 'rgba(255,255,255,0.4)';
                    ctx.fillText(SEP, subX, 67);
                    subX += sepW;
                }
            });

            // 两行阵容
            let y = HEAD_H;
            // 🚂 战车：取当前项目的主/副战车显示文本（4 个字），画在该方标题行的右端
            const _chrData = (typeof window.collectChariotData === 'function') ? window.collectChariotData() : null;
            const _chrTxt = function (c) {
                if (!c) return '';
                if (typeof window.chariotShort === 'function') { try { return window.chariotShort(c.main, c.sub) || ''; } catch (e) { return ''; } }
                return '';
            };
            const chrMy = _chrData ? _chrTxt(_chrData.myChariot) : '';
            const chrMate = _chrData ? _chrTxt(_chrData.teammateChariot) : '';
            const drawRow = function (label, cards, drVal, labelColor, chariotTxt) {
                ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                ctx.fillStyle = labelColor;
                ctx.font = 'bold 18px "Microsoft YaHei", sans-serif';
                const fullLabel = label + (drVal ? '　洗炼总减伤 ' + drVal : '');
                ctx.fillText(fullLabel, gridX, y + 12);
                if (chariotTxt) {
                    ctx.textAlign = 'right';
                    ctx.fillStyle = '#ffd700';
                    ctx.font = 'bold 18px "Microsoft YaHei", sans-serif';
                    ctx.fillText('🚂 ' + chariotTxt, gridX + gridW, y + 12);
                    ctx.textAlign = 'left';
                }
                y += 24;
                cards.forEach(function (c, i) {
                    _lineupDrawSlot(ctx, gridX + i * (SLOT_W + GAP), y, SLOT_W, SLOT_H, c);
                });
                y += SLOT_H + 16;
            };
            // 手牌行：与上阵同尺寸绘制，label 说明「未上阵」（战局中可随时换上）
            const drawHandRow = function (label, cards, labelColor) {
                if (!cards.length) return;
                ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                ctx.fillStyle = labelColor;
                ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
                ctx.fillText(label + '（未上阵，随时可换上）', gridX, y + 11);
                y += 22;
                cards.forEach(function (c, i) {
                    _lineupDrawSlot(ctx, gridX + i * (SLOT_W + GAP), y, SLOT_W, SLOT_H, c);
                });
                y += SLOT_H + 12;
            };
            drawRow('👤 我方', my, myDr, '#4fc3f7', chrMy);
            drawHandRow('🃏 我方手牌', myHand, '#4fc3f7');
            drawRow('👥 队友', tm, tmDr, '#81c784', chrMate);
            drawHandRow('🃏 队友手牌', tmHand, '#81c784');

            // ---- 底部区：整框背景（短码 + 留言/推广/生成信息 + 右下二维码）----
            y += 8;
            const boxBottom = y + bottomH;
            ctx.fillStyle = 'rgba(255,255,255,0.05)';
            _lineupRoundRect(ctx, PAD, y, W - PAD * 2, bottomH, 10);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,215,0,0.35)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            if (shortCode) {
                ctx.fillStyle = '#ffd700';
                ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
                ctx.fillText(hasQr ? '🎫 项目分享短码（右扫码 / 软件内输码，导入完整项目）' : '🎫 项目分享短码（在软件「📥 从短码导入」输入即可）', PAD + 14, y + 20);
                ctx.fillStyle = '#ffd700';
                ctx.font = 'bold 32px Consolas, "Courier New", monospace';
                ctx.fillText(shortCode, PAD + 14, y + 56);
                ctx.fillStyle = 'rgba(255,255,255,0.55)';
                ctx.font = '13px "Microsoft YaHei", sans-serif';
                ctx.fillText('👆 8 位短码，在软件菜单「📥 从短码导入」输入 → 导入完整项目（阵容+脚本+记事本）', PAD + 14, y + 82);
            } else if (opts && opts.workLink) {
                // 🔴 2026-09-03 作品分享：无项目短码，改为显示作品链接（对齐阵容卡片布局，避免「失败」警告）
                ctx.fillStyle = '#4fc3f7';
                ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
                ctx.fillText('🔗 作品链接（扫码直达 / 软件内导入）', PAD + 14, y + 20);
                ctx.fillStyle = 'rgba(255,255,255,0.7)';
                ctx.font = '14px Consolas, "Courier New", monospace';
                let wl = String(opts.workLink); if (wl.length > 56) wl = wl.slice(0, 53) + '…';
                ctx.fillText(wl, PAD + 14, y + 50);
                ctx.fillStyle = 'rgba(255,255,255,0.45)';
                ctx.font = '13px "Microsoft YaHei", sans-serif';
                ctx.fillText('👆 扫码或复制链接，在软件「📥 从链接导入」打开此作品', PAD + 14, y + 82);
            } else {
                ctx.fillStyle = '#ff8a80';
                ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
                ctx.fillText('⚠️ 分享短码生成失败（网络/限额），图片仅供查看，请重新分享', PAD + 14, y + 48);
            }

            // 推广脚注文案：主句米黄 + 「如果觉得有用请分享！」红色（用户指定红字落位）
            const FOOT_MAIN = '📦 塔防助手：脚本 · 皮肤 · 记事本 · 站位 · 分享即展示 —— ';
            const FOOT_RED = '扫码可获取脚本！';
            const GEN_LINE = '塔防精灵助手 生成于 ' + dateStr + ' ' + now.toTimeString().slice(0, 5);
            const drawFootTwo = function (cx, footBaseY, genBaseY) {   // 两行脚注（居中坐标）
                ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
                ctx.font = 'bold 19px "Microsoft YaHei", sans-serif';
                let fw = ctx.measureText(FOOT_MAIN).width + ctx.measureText(FOOT_RED).width;
                if (fw > W - PAD * 2) { // 超宽兜底：缩一档保证完整可读
                    ctx.font = 'bold 17px "Microsoft YaHei", sans-serif';
                }
                fw = ctx.measureText(FOOT_MAIN).width + ctx.measureText(FOOT_RED).width;
                let fx = Math.round((W - fw) / 2);
                ctx.textAlign = 'left';
                ctx.fillStyle = '#ffe082';
                ctx.fillText(FOOT_MAIN, fx, footBaseY);
                fx += ctx.measureText(FOOT_MAIN).width;
                ctx.fillStyle = '#ff5252';
                ctx.fillText(FOOT_RED, fx, footBaseY);
                ctx.textAlign = 'center';
                ctx.fillStyle = 'rgba(255,255,255,0.45)';
                ctx.font = '14px "Microsoft YaHei", sans-serif';
                ctx.fillText(GEN_LINE, cx, genBaseY);
            };

            // 二维码：右下角白底黑码 + 下方说明（短链内容，扫码直达网页版自动弹导入）
            if (hasQr) {
                const qx = W - PAD - 14 - QR_SIZE;
                const qy = boxBottom - 22 - QR_SIZE;
                try {
                    const qr = window.qrcode(0, 'M');
                    qr.addData(qrText);
                    qr.make();
                    const n = qr.getModuleCount();
                    const cell = Math.floor((QR_SIZE - 12) / n);        // 四周留 6px 白边
                    const off = (QR_SIZE - cell * n) / 2;
                    ctx.fillStyle = '#fff';
                    ctx.fillRect(qx, qy, QR_SIZE, QR_SIZE);
                    ctx.fillStyle = '#111';
                    for (let r = 0; r < n; r++) {
                        for (let c = 0; c < n; c++) {
                            if (qr.isDark(r, c)) ctx.fillRect(qx + off + c * cell, qy + off + r * cell, cell + 0.5, cell + 0.5);
                        }
                    }
                } catch (e) { /* 码字超容量等异常：跳过 QR 只留短码 */ }
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillStyle = 'rgba(255,255,255,0.6)';
                ctx.font = '14px "Microsoft YaHei", sans-serif';
                ctx.fillText('📱 扫码一键导入', qx + QR_SIZE / 2, qy + QR_SIZE + 15);

                // 🏠 主页二维码（勾选后）：项目码左侧并排，顶部对齐，扫码进个人主页看全部作品
                let homeQrLeft = qx - 14;
                if (hasHomeQr) {
                    const hx = qx - 16 - HOME_QR_SIZE;
                    const hy = qy;                                      // 顶部与项目码对齐（比原底边对齐上移28px，更美观不挡）
                    try {
                        const hq = window.qrcode(0, 'M');
                        hq.addData(homeQrText);
                        hq.make();
                        const hn = hq.getModuleCount();
                        const hcell = Math.floor((HOME_QR_SIZE - 10) / hn);
                        const hoff = (HOME_QR_SIZE - hcell * hn) / 2;
                        ctx.fillStyle = '#fff';
                        ctx.fillRect(hx, hy, HOME_QR_SIZE, HOME_QR_SIZE);
                        ctx.fillStyle = '#7e57c2';                     // 主页码用紫黑色，与项目码区分
                        for (let r = 0; r < hn; r++) {
                            for (let c = 0; c < hn; c++) {
                                if (hq.isDark(r, c)) ctx.fillRect(hx + hoff + c * hcell, hy + hoff + r * hcell, hcell + 0.5, hcell + 0.5);
                            }
                        }
                        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                        ctx.fillStyle = 'rgba(179,157,219,0.95)';
                        ctx.font = '13px "Microsoft YaHei", sans-serif';
                        ctx.fillText('🏠 我的主页', hx + HOME_QR_SIZE / 2, hy + HOME_QR_SIZE + 13);
                        homeQrLeft = hx - 14;
                    } catch (e) { /* 主页码失败不影响项目码 */ }
                }

                // 左列（二维码左侧）：自定义留言在上，推广语+生成信息贴齐二维码底边
                const colL = PAD + 14, colR = homeQrLeft;
                const colW = colR - colL;
                if (hasMsg) {
                    let mt = String(customMsg).trim();
                    ctx.font = 'bold 17px "Microsoft YaHei", sans-serif';
                    if (ctx.measureText(mt).width > colW) {           // 超宽兜底：缩一档，仍超则截断
                        ctx.font = 'bold 15px "Microsoft YaHei", sans-serif';
                        while (mt.length > 4 && ctx.measureText(mt + '…').width > colW) mt = mt.slice(0, -1);
                        mt += '…';
                    }
                    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                    ctx.fillStyle = '#80deea';
                    ctx.fillText('💬 ' + mt, colL, y + codeOnlyH + msgH / 2 - 2);
                }
                const qrBottom = qy + QR_SIZE;
                ctx.textBaseline = 'alphabetic';
                // 推广语 + 生成信息：贴齐二维码底边（生成信息在最下，与码底基本重合）
                ctx.textAlign = 'left';
                ctx.font = 'bold 19px "Microsoft YaHei", sans-serif';
                let fw2 = ctx.measureText(FOOT_MAIN).width + ctx.measureText(FOOT_RED).width;
                if (fw2 > colW) ctx.font = 'bold 17px "Microsoft YaHei", sans-serif';
                fw2 = ctx.measureText(FOOT_MAIN).width + ctx.measureText(FOOT_RED).width;
                let fx2 = colL;
                ctx.fillStyle = '#ffe082';
                ctx.fillText(FOOT_MAIN, fx2, qrBottom - 24);
                fx2 += ctx.measureText(FOOT_MAIN).width;
                ctx.fillStyle = '#ff5252';
                ctx.fillText(FOOT_RED, fx2, qrBottom - 24);
                ctx.textAlign = 'left';
                ctx.fillStyle = 'rgba(255,255,255,0.45)';
                ctx.font = '14px "Microsoft YaHei", sans-serif';
                ctx.fillText(GEN_LINE, colL, qrBottom - 2);
            } else {
                // 无二维码：脚注整幅居中（推广语 + 生成信息）
                drawFootTwo(W / 2, boxBottom - 30, boxBottom - 10);
            }
            y = boxBottom + 12;

            return { canvas: canvas, filled: filled };
        }

        // 🔴 2026-09-03 从作品 Gist 的 project.json 重建卡组（含皮肤图），供作品分享生成对齐阵容的卡片
        async function _buildWorkCardsFromProject(project) {
            if (!project) return { my: [], tm: [], myHand: [], tmHand: [] };
            const loader = async function (pc, side) {
                if (!pc) return null;
                const idKey = side + '_' + pc.id;
                const skinName = (project.cardSkins && project.cardSkins[idKey]) || '默认';
                let img = null;
                if (skinName && skinName !== '默认' && typeof window.resolveHeroSkinUrl === 'function') {
                    try {
                        const url = await window.resolveHeroSkinUrl(pc.name, skinName);
                        if (url) {
                            img = await new Promise(function (res) {
                                const im = new Image();
                                im.crossOrigin = 'anonymous';
                                im.onload = function () { res(im); };
                                im.onerror = function () { res(null); };
                                im.src = url;
                            });
                        }
                    } catch (e) { img = null; }
                }
                return {
                    slot: pc.slot || pc.placed || 'h',
                    name: pc.name,
                    display: pc.name,
                    level: '',
                    mohua: false,
                    skin: skinName,
                    prof: pc.profession || '',
                    eng: !!pc.isEngineering,
                    mainImg: img,
                    fusedImg: null
                };
            };
            const norm = function (arr) { return Array.isArray(arr) ? arr : []; };
            const my = await Promise.all(norm(project.myPlacedCards).map(function (c) { return loader(c, 'my'); }));
            const tm = await Promise.all(norm(project.teammatePlacedCards).map(function (c) { return loader(c, 'teammate'); }));
            const myHand = await Promise.all(norm(project.myHandCards).map(function (c) { return loader(c, 'my'); }));
            const tmHand = await Promise.all(norm(project.teammateHandCards).map(function (c) { return loader(c, 'teammate'); }));
            return { my: my, tm: tm, myHand: myHand, tmHand: tmHand };
        }
        window._buildWorkCardsFromProject = _buildWorkCardsFromProject;

        // ---- 分享短链：整个项目上传公开 Gist → #pg=<gistId> 短链 → 图上二维码 ----
        // Gist 公开可读：手机扫码（未登录网页版）也能拉取；有 token 则带上提高限额。
        const LINEUP_SHARE_WEB_BASE = 'https://gyq-svip.github.io/tfjl-web/';

        let _qrLibPromise = null;
        function _lineupEnsureQrLib() {
            if (typeof window.qrcode === 'function') return Promise.resolve();
            if (_qrLibPromise) return _qrLibPromise;
            _qrLibPromise = new Promise(function (resolve, reject) {
                const s = document.createElement('script');
                s.src = 'vendor/qrcode-generator.js';
                s.onload = function () { (typeof window.qrcode === 'function') ? resolve() : reject(new Error('二维码库加载异常')); };
                s.onerror = function () { _qrLibPromise = null; reject(new Error('二维码库加载失败（检查网络后重试）')); };
                (document.head || document.documentElement).appendChild(s);
            });
            return _qrLibPromise;
        }

        function _lineupGistHeaders() {
            const h = { 'Accept': 'application/vnd.github.v3+json' };
            const token = (typeof getGistToken === 'function' ? getGistToken() : '') || '';
            if (token) h['Authorization'] = 'token ' + token;
            return h;
        }

        // 8 字符短码（大小写字母+数字，去易混淆 0O1lI）——项目分享 Gist 的 description 检索 key
        function _lineupShortCodeGen() {
            const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
            const bytes = (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(8)) : null;
            let s = '';
            for (let i = 0; i < 8; i++) {
                const n = bytes ? (bytes[i] % ALPHA.length) : Math.floor(Math.random() * ALPHA.length);
                s += ALPHA.charAt(n);
            }
            return s;
        }

        // 🔴 2026-09-16 全局复制文本工具（顶层，页面加载即存在）：
        //    多处弹窗（取回卡片 / 转发 / 作品分享…）都写成 `if (typeof copyText === 'function') copyText(...)`，
        //    但它们各自作用域里并没有 copyText（只有分享弹窗/画廊/项目分享几个函数内部有局部定义）
        //    → 判断为 false → 点下去静默什么都不做（用户只看到"没反应"，连报错都没有）。
        //    挂到 window 上，让这些受保护调用全部真正生效；签名与局部版一致 (text, okMsg, btn)。
        window.copyText = async function (text, okMsg, btn) {
            const fb = function (t, ms) {
                if (!btn) return;
                if (!btn._origText) btn._origText = btn.textContent;
                btn.textContent = t;
                if (btn._fbTimer) clearTimeout(btn._fbTimer);
                btn._fbTimer = setTimeout(function () { btn.textContent = btn._origText; }, ms || 1600);
            };
            try {
                if (!text) { if (typeof showToast === 'function') showToast('没有可复制的内容', 'error'); return; }
                await navigator.clipboard.writeText(text);
                fb('✓ 已复制');
                if (okMsg && typeof showToast === 'function') showToast(okMsg, 'success');
            } catch (e) {
                try {
                    // 兜底：老 WebView 无 clipboard API，选中 textarea + execCommand
                    const ta = document.createElement('textarea');
                    ta.value = text; document.body.appendChild(ta); ta.select();
                    document.execCommand('copy'); ta.remove();
                    fb('✓ 已复制');
                    if (okMsg && typeof showToast === 'function') showToast(okMsg, 'success');
                } catch (e2) {
                    fb('❌ 复制失败');
                    if (typeof showToast === 'function') showToast('❌ 复制失败，请手动复制', 'error');
                }
            }
        };

        // 📸 分享阵容图：先选有效期/密码 → 🔴先查本机是否分享过同一套阵容（命中可直取回，不重复上传）→ 整个项目上传 Gist（含脚本/记事本/参考图）→ 生成图+短码 → 弹窗预览
        // 对方扫码 / 报短码 / 点链接 → 与「分享整个项目」同款导入（完整项目，非纯阵容）。
        // 上传失败自动降级为纯图片（无短码，图上有重试提示），分享功能不受影响。
        async function shareLineupImage(skipPrecheck) {
            if (window.__sharedProjectReadOnly) { alert('当前是共享资源（只读），不能生成分享图/上传云端。请先「📥 导入到本地」后再分享。'); return; }
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('分享阵容图');
            // 🔴 分享前检测：这套阵容之前分享过 → 直接弹「查看卡片」，不重新上传（省云端、不重复生成）
            if (!skipPrecheck) {
                try {
                    let _hit = await _sharePrecheckHit();
                    if (!_hit) _hit = await _shareEnsureDemoCard(); // 内置示例无缓存→现场生成，不传 9M
                    if (_hit) { _showTakenCardModal(_hit, function () { shareLineupImage(true); }); return; }
                } catch (e) {}
            }
            // 1) 分享选项：有效期 + 可选密码（需求墙同款 PBKDF2+AES-GCM 加密）
            const opts = await _lineupShareOptionsDialog();
            if (!opts) return;
            let result;
            try { result = await _lineupBuildCanvas('', '', opts.msg, '', opts); }
            catch (e) {
                if (typeof showToast === 'function') showToast('❌ 生成阵容图失败：' + (e && e.message || e), 'error');
                return;
            }
            if (!result || !result.canvas) {
                if (typeof showToast === 'function') showToast('当前阵容是空的（我方和队友都没有上阵卡），先摆好阵容再分享', 'error');
                return;
            }

            // 整个项目上传 Gist（与「分享整个项目」同一条链路）：右上角浮条提示，断网/限额静默降级
            let shortLink = '', shortCode = '', _curFp = '';
            {
                const tip = document.createElement('div');
                tip.style.cssText = 'position:fixed;top:14px;right:14px;z-index:' + (200000 + (window.topWinZIndex || 0)) + ';background:rgba(20,20,40,0.92);border:1px solid rgba(255,215,0,0.4);color:#ffd700;padding:8px 14px;border-radius:8px;font-size:0.82rem;box-shadow:0 4px 16px rgba(0,0,0,0.5);';
                tip.textContent = opts.pw ? '⏳ 正在加密并上传项目…' : '⏳ 正在上传项目生成短码…';
                document.body.appendChild(tip);
                try {
                    opts.by = (function () { try { return localStorage.getItem('TFJL_UserName') || '匿名'; } catch (e) { return '匿名'; } })();
                    const _pl = _projShareBuildPayload();
                    _curFp = (typeof _shareContentFingerprint === 'function') ? _shareContentFingerprint(_pl) : '';
                    const r = await _projShareCreate(_pl, opts);
                    shortLink = PROJECT_SHARE_LINK_BASE + r.id;
                    shortCode = r.code;
                    if (r.reused && typeof showToast === 'function') {
                        showToast('♻️ 内容没变，已复用你 ' + _shareReuseDateText(r.ts) + ' 的分享（省一份云端空间）');
                    } else if (r.updated && typeof showToast === 'function') {
                        showToast('🔄 阵容有更新，已覆盖到原来的分享（短码 ' + r.code + ' 不变，之前发出去的码照样拿到新内容）');
                    }
                } catch (e) {
                    shortLink = ''; shortCode = '';
                    if (typeof showToast === 'function') showToast('❌ 项目上传失败（' + (e && e.message || e) + '），图片无短码', 'error');
                }
                tip.remove();
            }
            // 上传成功且二维码库就绪 → 带二维码+短码重画（右下角扫码直达项目导入）
            if (shortLink) {
                try {
                    await _lineupEnsureQrLib();
                    // 🏠 勾选「图上加我的主页二维码」：扫码进个人主页看全部作品（引流）
                    const homeNick = (function () { try { return localStorage.getItem('TFJL_UserName') || ''; } catch (e) { return ''; } })();
                    const homeQrText = (opts.homeQr && homeNick) ? (LINEUP_SHARE_WEB_BASE + '#pu=' + encodeURIComponent(homeNick)) : '';
                    const r2 = await _lineupBuildCanvas(shortLink, shortCode, opts.msg, homeQrText, opts);
                    if (r2 && r2.canvas) result = r2;
                } catch (e) { /* 库加载失败：保留无码版，短链仍走「复制链接」 */ }
            }
            let dataUrl = '';
            try { dataUrl = result.canvas.toDataURL('image/png'); }
            catch (e) {
                // canvas 被跨域皮肤图污染（理论不该发生，兜底提示）
                if (typeof showToast === 'function') showToast('❌ 图片导出被浏览器安全策略拦截（皮肤图跨域），请截图分享', 'error');
                return;
            }
            // 🔴 自动缓存小卡片到本机（IndexedDB，最近 30 张），方便日后随时取回发给朋友，不用重走分享流程
            //    带上内容指纹 fp：下次分享同一套阵容时可直接取回，不重复占云端空间
            if (dataUrl) {
                const _cardProjectName = (opts && opts.cardName && String(opts.cardName).trim()) ? String(opts.cardName).trim() : ((typeof currentProjectName !== 'undefined' && currentProjectName) ? currentProjectName : '');
                Promise.resolve(_cardSave(dataUrl, { projectName: _cardProjectName, code: shortCode, link: shortLink, fp: _curFp })).catch(function () {});
            }
            // 短链（#pg= 项目短链，~80字符，与二维码同款）；上传失败则无链接按钮
            const link = shortLink;

            const old = document.getElementById('lineupShareModal');
            if (old) old.remove();
            const modal = document.createElement('div');
            modal.id = 'lineupShareModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.72);z-index:' + (200000 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML =
                '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.45);border-radius:16px;padding:18px 20px;max-width:860px;width:96%;max-height:92vh;overflow-y:auto;box-shadow:0 10px 40px rgba(0,0,0,0.6);">' +
                  '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
                    '<div><span style="color:#ffd700;font-size:1.1rem;font-weight:bold;">📸 阵容分享图</span>' +
                    '<div style="color:rgba(255,255,255,0.45);font-size:0.74rem;margin-top:2px;">' + (shortCode ? '整个项目已上传云端（阵容+脚本+记事本），对方<b style="color:#ffd54f;">报短码</b>、<b style="color:#ffd54f;">扫码</b>或点链接即可导入完整项目' : '项目上传失败，图片仅供查看，请重新分享') + '</div></div>' +
                    '<span id="lineupShareClose" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;">×</span>' +
                  '</div>' +
                  '<img id="lineupShareImg" style="width:100%;border-radius:10px;display:block;box-shadow:0 4px 18px rgba(0,0,0,0.5);" alt="阵容分享图">' +
                  (shortCode ?
                    '<div style="margin-top:12px;background:linear-gradient(135deg,rgba(255,215,0,0.12),rgba(255,152,0,0.10));border:2px solid rgba(255,215,0,0.5);border-radius:12px;padding:12px 16px;display:flex;align-items:center;gap:14px;">' +
                      '<div style="flex:1;min-width:0;">' +
                        '<div style="color:rgba(255,255,255,0.55);font-size:0.74rem;">分享短码（对方在软件「📥 从短码导入」直接输入这 8 位）：</div>' +
                        '<div style="color:#ffd700;font-size:2rem;font-weight:bold;letter-spacing:0.22em;font-family:Consolas,monospace;text-shadow:0 0 12px rgba(255,215,0,0.35);margin-top:4px;">' + shortCode + '</div>' +
                        '<div style="color:rgba(255,255,255,0.45);font-size:0.7rem;margin-top:2px;">有效期：' + (opts.days > 0 ? opts.days + ' 天后过期' : '永久有效') + (opts.pw ? ' · 🔒 已加密（对方需输入你设置的密码）' : '') + '</div>' +
                      '</div>' +
                      '<button id="lineupShareCopyShort" style="flex-shrink:0;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:12px 18px;border-radius:10px;cursor:pointer;font-size:0.95rem;font-weight:bold;">📋 复制短码</button>' +
                    '</div>' : '') +
                  '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">' +
                    '<button id="lineupShareDl" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">💾 下载图片</button>' +
                    '<button id="lineupShareCopyImg" style="flex:1;min-width:120px;background:linear-gradient(135deg,#26a69a,#00796b);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">📋 复制图片</button>' +
                    (link ? '<button id="lineupShareCopyLink" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ab47bc,#6a1b9a);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">🔗 复制链接</button>' : '') +
                    '<button id="lineupShareViewHome" style="flex:1;min-width:140px;background:linear-gradient(135deg,#5c6bc0,#283593);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;" title="打开我的贡献主页，查看/分享我所有作品">🏠 查看我的主页</button>' +
                    '<button id="lineupShareGetCard" style="flex:1;min-width:140px;background:linear-gradient(135deg,#ffa726,#f57c00);color:#1a1a2e;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;" title="取回我之前分享过的卡片，直接发给朋友">📇 取回之前卡片</button>' +
                  '</div>' +
                '</div>';
            document.body.appendChild(modal);
            modal.querySelector('#lineupShareImg').src = dataUrl;
            const close = function () { modal.remove(); };
            modal.querySelector('#lineupShareClose').onclick = close;
            modal.onclick = function (e) { if (e.target === modal) close(); };

            // 按钮点击反馈：文字瞬时变化 + 恢复（用户「点了不知道有没有点上」）
            const _btnFb = function (btn, text, ms) {
                if (!btn) return;
                if (btn._fbTimer) clearTimeout(btn._fbTimer);
                if (!btn._origText) btn._origText = btn.textContent;
                btn.textContent = text;
                btn.style.transform = 'scale(0.97)';
                requestAnimationFrame(function () { btn.style.transition = 'transform 0.15s'; btn.style.transform = 'scale(1)'; });
                btn._fbTimer = setTimeout(function () { btn.textContent = btn._origText; }, ms || 1600);
            };
            modal.querySelector('#lineupShareDl').onclick = function () {
                const a = document.createElement('a');
                a.href = dataUrl;
                const pn = (opts && opts.cardName && String(opts.cardName).trim()) ? String(opts.cardName).trim().replace(/[\\/:*?"<>|]/g, '') : ((typeof currentProjectName !== 'undefined' && currentProjectName) ? currentProjectName.replace(/[\\/:*?"<>|]/g, '') : '阵容');
                a.download = '塔防阵容_' + pn + '_' + Date.now() + '.png';
                document.body.appendChild(a); a.click(); a.remove();
                _btnFb(this, '✓ 已开始下载');
                if (typeof showToast === 'function') showToast('💾 图片已开始下载（看浏览器下载栏 / APP 的保存目录）', 'success');
            };
            modal.querySelector('#lineupShareCopyImg').onclick = async function () {
                const btn = this;
                _btnFb(btn, '⏳ 复制中…', 4000);
                try {
                    const blob = await new Promise(function (res, rej) { result.canvas.toBlob(function (b) { b ? res(b) : rej(new Error('toBlob 失败')); }, 'image/png'); });
                    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                    _btnFb(btn, '✓ 图片已复制');
                    if (typeof showToast === 'function') showToast('📋 图片已复制，可直接粘贴到微信/QQ', 'success');
                } catch (e) {
                    _btnFb(btn, '❌ 复制失败');
                    if (typeof showToast === 'function') showToast('❌ 当前环境不支持复制图片，请用「下载图片」', 'error');
                }
            };
            const copyText = async function (text, okMsg, btn) {
                try {
                    await navigator.clipboard.writeText(text);
                    if (btn) _btnFb(btn, '✓ 已复制');
                    if (typeof showToast === 'function') showToast(okMsg, 'success');
                } catch (e) {
                    // 兜底：老 WebView 无 clipboard API，选中 textarea + execCommand
                    try {
                        const ta = document.createElement('textarea');
                        ta.value = text; document.body.appendChild(ta); ta.select();
                        document.execCommand('copy'); ta.remove();
                        if (btn) _btnFb(btn, '✓ 已复制');
                        if (typeof showToast === 'function') showToast(okMsg, 'success');
                    } catch (e2) {
                        if (btn) _btnFb(btn, '❌ 复制失败');
                        if (typeof showToast === 'function') showToast('❌ 复制失败，请手动从文本框复制', 'error');
                    }
                }
            };
            const shortBtn = modal.querySelector('#lineupShareCopyShort');
            if (shortBtn) shortBtn.onclick = function () { copyText(shortCode, '📋 短码 ' + shortCode + ' 已复制：发给对方，在软件「从短码导入」输入即可', shortBtn); };
            const linkBtn = modal.querySelector('#lineupShareCopyLink');
            if (linkBtn) linkBtn.onclick = function () { copyText(link, '🔗 分享链接已复制：对方浏览器/软件打开会自动弹导入', linkBtn); };
            // 🏠 查看我的主页：关闭分享弹窗，打开当前用户贡献主页（让人看到所有作品，吸引关注）
            const viewHomeBtn = modal.querySelector('#lineupShareViewHome');
            if (viewHomeBtn) viewHomeBtn.onclick = function () {
                const myNick = (function () { try { return localStorage.getItem('TFJL_UserName') || ''; } catch (e) { return ''; } })();
                if (!myNick) { if (typeof showToast === 'function') showToast('请先设置昵称再查看主页', 'info'); return; }
                close();
                if (typeof openContributionCard === 'function') openContributionCard(encodeURIComponent(myNick));
                else if (window.openContributionCard) window.openContributionCard(encodeURIComponent(myNick));
            };
            // 🔴 取回之前缓存的卡片（本机 IndexedDB），弹画廊随时发给朋友
            const getCardBtn = modal.querySelector('#lineupShareGetCard');
            if (getCardBtn) getCardBtn.onclick = function () { if (typeof _cardGallery === 'function') _cardGallery(); };

            // 需求墙同步（选项窗开关，默认开）：后台静默发整个项目，不阻塞弹窗；密码保护时同密码加密上墙
            if (opts.wall && typeof shareProjectToWall === 'function') {
                Promise.resolve(shareProjectToWall({ auto: true, days: opts.days, pw: opts.pw, cat: opts.cat })).then(function (ok) {
                    if (ok && typeof showToast === 'function') showToast('📢 已同步到需求墙（整个项目，大家可浏览/导入）', 'success');
                }).catch(function (e) { console.warn('[需求墙同步] 失败:', e); });
            }
        }

        // 分享选项小窗：有效期下拉 + 可选密码加密（复用需求墙 PBKDF2+AES-GCM）
        // cfg.kind === 'project' 时切换为「分享项目」文案（阵容分享/项目分享共用一个选项窗）
        // 🔴 2026-09-18 背景图库选择器：列出 IndexedDB 媒体库里的图片（视频做不了 canvas 背景不列），点选回调
        function _shareBgLibPicker(cb) {
            const old = document.getElementById('shareBgLibModal');
            if (old) old.remove();
            const modal = document.createElement('div');
            modal.id = 'shareBgLibModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.62);z-index:' + (200003 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML =
                '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(206,147,216,0.45);border-radius:14px;padding:16px;max-width:560px;width:94%;max-height:80vh;overflow:auto;">' +
                  '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
                    '<span style="color:#ce93d8;font-weight:bold;">🎞️ 从我的背景图库选择（仅图片）</span>' +
                    '<button id="shareBgLibClose" style="background:none;border:none;color:#fff;font-size:1.2rem;cursor:pointer;">✕</button>' +
                  '</div>' +
                  '<div id="shareBgLibGrid" style="display:flex;flex-wrap:wrap;gap:10px;"><span style="color:rgba(255,255,255,0.5);font-size:0.78rem;">加载中…</span></div>' +
                  '<div style="color:rgba(255,255,255,0.4);font-size:0.7rem;margin-top:10px;">点一张即设为分享图默认背景；没有想要的先去「🎨 背景」上传</div>' +
                '</div>';
            document.body.appendChild(modal);
            const _urls = [];
            const close = function () {
                _urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (e) {} });
                modal.remove();
            };
            modal.querySelector('#shareBgLibClose').onclick = close;
            modal.onclick = function (e) { if (e.target === modal) close(); };
            const grid = modal.querySelector('#shareBgLibGrid');
            const render = function (list) {
                if (!list || !list.length) { grid.innerHTML = '<span style="color:rgba(255,255,255,0.5);font-size:0.78rem;">图库还是空的——先去「🎨 背景」上传几张</span>'; return; }
                grid.innerHTML = '';
                list.forEach(function (rec) {
                    const u = URL.createObjectURL(rec.blob);
                    _urls.push(u);
                    const name = String(rec.name || '背景图').replace(/[<>&"']/g, '');
                    const wrap = document.createElement('div');
                    wrap.style.cssText = 'width:96px;text-align:center;cursor:pointer;';
                    wrap.innerHTML = '<div style="width:96px;height:64px;border-radius:8px;background-image:url(' + u + ');background-size:cover;background-position:center;border:2px solid rgba(255,255,255,0.25);"></div>' +
                        '<div style="font-size:0.66rem;color:rgba(255,255,255,0.6);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + name + '</div>';
                    wrap.onclick = function () { const r = rec; close(); cb(r); };
                    grid.appendChild(wrap);
                });
            };
            if (typeof window.__bgLibImages === 'function') {
                window.__bgLibImages().then(render).catch(function () { grid.innerHTML = '<span style="color:#ff8a80;font-size:0.78rem;">读取图库失败</span>'; });
            } else {
                grid.innerHTML = '<span style="color:#ff8a80;font-size:0.78rem;">图库组件未就绪，稍后再试</span>';
            }
        }

        function _lineupShareOptionsDialog(cfg) {
            cfg = cfg || {};
            const isProj = cfg.kind === 'project';
            return new Promise(function (resolve) {
                const old = document.getElementById('lineupShareOptsModal');
                if (old) old.remove();
                const modal = document.createElement('div');
                modal.id = 'lineupShareOptsModal';
                modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.62);z-index:' + (200002 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
                modal.innerHTML =
                    '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.45);border-radius:14px;padding:18px 20px;max-width:460px;width:94%;box-shadow:0 10px 40px rgba(0,0,0,0.6);">' +
                      '<div style="color:' + (isProj ? '#ce93d8' : '#ffd700') + ';font-size:1.05rem;font-weight:bold;margin-bottom:4px;">' + (isProj ? '📤 分享项目设置' : '📤 分享阵容设置') + '</div>' +
                      '<div style="color:rgba(255,255,255,0.5);font-size:0.74rem;margin-bottom:12px;">' + (isProj ? '整个项目（阵容+脚本+记事本+参考图）打包上传云端，生成 8 位短码，对方报短码 / 点链接即可导入成新项目' : '整个项目（阵容+脚本+记事本）上传云端生成分享图 + 8 位短码，对方扫码 / 报短码 / 点链接导入完整项目') + '</div>' +
                      '<div style="color:rgba(255,255,255,0.65);font-size:0.78rem;margin-bottom:5px;">有效期</div>' +
                      '<select id="lineupShareDays" style="width:100%;box-sizing:border-box;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:8px;padding:9px 10px;font-size:0.84rem;cursor:pointer;">' +
                        '<option value="30" selected>30 天（推荐）</option>' +
                        '<option value="7">7 天</option>' +
                        '<option value="90">90 天</option>' +
                        '<option value="0">永久有效</option>' +
                      '</select>' +
                      '<div style="color:rgba(255,255,255,0.65);font-size:0.78rem;margin:12px 0 5px;">🏷️ 卡片名称（自定义主题名，印在分享图顶部，留空则用项目名）</div>' +
                      '<input id="lineupShareCardName" type="text" maxlength="40" placeholder="如：合租火炮的脚本 / 深海车队25波稳过" style="width:100%;box-sizing:border-box;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,215,0,0.35);border-radius:8px;padding:9px 10px;font-size:0.84rem;">' +
                      '<div style="color:rgba(255,255,255,0.65);font-size:0.78rem;margin:12px 0 5px;">✍️ 自定义留言（印在分享图二维码左侧，可留空）</div>' +
                      '<input id="lineupShareMsg" type="text" maxlength="60" placeholder="如：深海车队招人 / 稳过25波 / 联系方式…" style="width:100%;box-sizing:border-box;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:8px;padding:9px 10px;font-size:0.84rem;">' +
                      '<div style="display:flex;align-items:center;gap:8px;margin-top:12px;">' +
                        '<input id="lineupSharePwChk" type="checkbox" style="accent-color:#ffd700;width:16px;height:16px;cursor:pointer;">' +
                        '<label for="lineupSharePwChk" style="color:rgba(255,255,255,0.75);font-size:0.8rem;cursor:pointer;">🔒 密码保护（对方需输入密码才能导入）</label>' +
                      '</div>' +
                      '<input id="lineupSharePw" type="text" placeholder="分享密码（勾选后填写，口头告诉对方）" style="width:100%;box-sizing:border-box;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:8px;padding:9px 10px;font-size:0.84rem;margin-top:8px;display:none;">' +
                      '<div style="display:flex;align-items:center;gap:8px;margin-top:12px;background:rgba(77,182,172,0.08);border:1px solid rgba(77,182,172,0.25);border-radius:8px;padding:8px 10px;">' +
                        '<input id="lineupShareWallChk" type="checkbox" style="accent-color:#4db6ac;width:16px;height:16px;cursor:pointer;flex-shrink:0;">' +
                        '<label for="lineupShareWallChk" style="color:rgba(255,255,255,0.8);font-size:0.78rem;cursor:pointer;line-height:1.4;">📢 同步到需求墙（整个项目，大家都能浏览/一键导入；私密分享可取消勾选）</label>' +
                      '</div>' +
                      '<div id="lineupShareCatBox" style="margin-top:10px;">' +
                        '<div style="color:rgba(255,255,255,0.65);font-size:0.78rem;margin-bottom:5px;">🏷️ 需求墙分类（同步上墙时归到哪个分类）</div>' +
                        '<select id="lineupShareCat" style="width:100%;box-sizing:border-box;height:36px;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,255,255,0.25);border-radius:8px;padding:0 8px;font-size:0.84rem;">' +
                          ((window.WALL_CATEGORIES || ['未分类']).map(function (c) { return '<option value="' + c + '" style="background:#1a1a2e;">' + c + '</option>'; }).join('')) +
                        '</select>' +
                      '</div>' +
                      '<div style="margin-top:12px;background:rgba(156,80,221,0.1);border:1px solid rgba(156,80,221,0.3);border-radius:8px;padding:8px 10px;">' +
                        '<div style="display:flex;align-items:center;gap:8px;">' +
                          '<input id="lineupShareBgChk" type="checkbox" style="accent-color:#ce93d8;width:16px;height:16px;cursor:pointer;flex-shrink:0;">' +
                          '<label for="lineupShareBgChk" style="color:rgba(255,255,255,0.8);font-size:0.78rem;cursor:pointer;line-height:1.4;">🖼️ 分享图使用背景图片（自动压暗，卡面/文字依旧清晰）</label>' +
                        '</div>' +
                        '<div id="lineupShareBgRow" style="margin-top:8px;">' +
                          '<label id="lineupShareBgPick" style="display:inline-block;padding:6px 10px;border-radius:6px;background:linear-gradient(135deg,#ce93d8,#7b1fa2);color:#fff;font-size:0.76rem;cursor:pointer;font-weight:600;">📷 选择图片</label>' +
                          '<label id="lineupShareBgLib" style="display:inline-block;margin-left:8px;padding:6px 10px;border-radius:6px;background:rgba(156,80,221,0.22);border:1px solid rgba(206,147,216,0.5);color:#e1bee7;font-size:0.76rem;cursor:pointer;font-weight:600;">🎞️ 从背景图库选</label>' +
                          '<button id="lineupShareBgClear" style="margin-left:8px;padding:6px 10px;border-radius:6px;background:rgba(255,255,255,0.1);color:#fff;border:1px solid rgba(255,255,255,0.2);font-size:0.76rem;cursor:pointer;">🗑 清除已选</button>' +
                          '<span id="lineupShareBgState" style="margin-left:8px;color:rgba(255,255,255,0.5);font-size:0.72rem;"></span>' +
                          '<input id="lineupShareBgFile" type="file" accept="image/*" style="display:none;">' +
                        '</div>' +
                        '<div style="color:rgba(255,255,255,0.4);font-size:0.7rem;margin-top:6px;">自动压缩并压暗 45%；<b>选中即为默认</b>，每次分享自动带上；可随时更换或清除</div>' +
                      '</div>' +
                      '<div style="display:flex;align-items:center;gap:8px;margin-top:12px;background:rgba(92,107,192,0.1);border:1px solid rgba(92,107,192,0.3);border-radius:8px;padding:8px 10px;">' +
                        '<input id="lineupShareHomeQrChk" type="checkbox" style="accent-color:#5c6bc0;width:16px;height:16px;cursor:pointer;flex-shrink:0;">' +
                        '<label for="lineupShareHomeQrChk" style="color:rgba(255,255,255,0.8);font-size:0.78rem;cursor:pointer;line-height:1.4;">🏠 图上加我的主页二维码（扫码进我主页，看我所有分享的作品）</label>' +
                      '</div>' +
                      '<div id="lineupShareForceNewBox" style="display:flex;align-items:center;gap:8px;margin-top:12px;background:rgba(255,152,0,0.08);border:1px solid rgba(255,152,0,0.28);border-radius:8px;padding:8px 10px;">' +
                        '<input id="lineupShareForceNewChk" type="checkbox" style="accent-color:#ff9800;width:16px;height:16px;cursor:pointer;flex-shrink:0;">' +
                        '<label for="lineupShareForceNewChk" style="color:rgba(255,255,255,0.8);font-size:0.78rem;cursor:pointer;line-height:1.4;">🆕 强制新建一份（内容没变也重新上传。默认会自动复用你以前分享过的相同阵容，省云端空间）</label>' +
                      '</div>' +
                      '<div style="display:flex;gap:10px;margin-top:16px;">' +
                        '<button id="lineupShareOptsCancel" style="flex:1;background:rgba(255,255,255,0.08);color:#fff;border:1px solid rgba(255,255,255,0.2);padding:10px;border-radius:8px;cursor:pointer;">取消</button>' +
                        '<button id="lineupShareOptsOk" style="flex:1.8;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">📤 生成分享</button>' +
                      '</div>' +
                    '</div>';
                document.body.appendChild(modal);
                const pwChk = modal.querySelector('#lineupSharePwChk');
                const pwInput = modal.querySelector('#lineupSharePw');
                const wallChk = modal.querySelector('#lineupShareWallChk');
                const msgInput = modal.querySelector('#lineupShareMsg');
                // 默认开 + 记住上次的选择（私密分享关过一次，下次默认还是关）
                let wallDefault = true;
                try { wallDefault = localStorage.getItem('TFJL_ShareWallSync') !== '0'; } catch (e) {}
                if (wallChk) wallChk.checked = wallDefault;
                // 分类输入框：默认当前项目分类，记住上次选择；随需求墙勾选联动显示/隐藏
                const catInput = modal.querySelector('#lineupShareCat');
                const catBox = modal.querySelector('#lineupShareCatBox');
                if (catInput) {
                    let catDefault = '';
                    try { catDefault = localStorage.getItem('TFJL_ShareWallCat') || ''; } catch (e) {}
                    if (!catDefault) { try { catDefault = (typeof currentProjectCategory !== 'undefined' && currentProjectCategory) || ''; } catch (e) {} }
                    // 已保存的自定义分类不在预设列表里时补一个选项，避免换成 select 后值丢失
                    if (catDefault && !Array.prototype.some.call(catInput.options, function (o) { return o.value === catDefault; })) {
                        const op = document.createElement('option');
                        op.value = catDefault; op.textContent = catDefault;
                        catInput.appendChild(op);
                    }
                    catInput.value = catDefault;
                }
                if (catBox && wallChk) catBox.style.display = wallChk.checked ? 'block' : 'none';
                wallChk.onchange = function () { if (catBox) catBox.style.display = wallChk.checked ? 'block' : 'none'; };
                // 主页二维码勾选：默认关 + 记住上次选择（引流用，想让群里的人进主页就勾上）
                const homeQrChk = modal.querySelector('#lineupShareHomeQrChk');
                if (homeQrChk) {
                    try { homeQrChk.checked = localStorage.getItem('TFJL_ShareHomeQr') === '1'; } catch (e) {}
                }
                // 自定义留言：记住上次写的内容（每换一条不用重打）
                try { msgInput.value = localStorage.getItem('TFJL_ShareMsg') || ''; } catch (e) {}
                // 卡片名称：默认「当前项目名」（2026-09-16 修复：旧版无条件沿用上次写的名字，
                // 换项目分享时名字还停在旧项目上 → 不同项目的卡片同名，取卡片/看图都会互相串、覆盖）。
                // 现在按项目记忆：只有「上次的名字本来就是给当前项目起的」才沿用，否则填当前项目名。
                const cardNameInput = modal.querySelector('#lineupShareCardName');
                try {
                    const curProj = (typeof currentProjectName !== 'undefined' && currentProjectName) || '';
                    const lastCardName = localStorage.getItem('TFJL_ShareCardName') || '';
                    const lastForProj = localStorage.getItem('TFJL_ShareCardNameProj') || '';
                    cardNameInput.value = (lastCardName && lastForProj === curProj) ? lastCardName : curProj;
                } catch (e) {}
                // 🔴 2026-09-18 背景图片（可选）：压缩到最长边 1280/JPEG0.78 存本地，勾选即用、记住上次
                const bgChk = modal.querySelector('#lineupShareBgChk');
                const bgState = modal.querySelector('#lineupShareBgState');
                const bgPick = modal.querySelector('#lineupShareBgPick');
                const bgClearBtn = modal.querySelector('#lineupShareBgClear');
                const bgFileInput = modal.querySelector('#lineupShareBgFile');
                let bgHasData = false;
                const bgLib = modal.querySelector('#lineupShareBgLib');
                try {
                    const _cur = localStorage.getItem('TFJL_ShareBgData') || '';
                    bgHasData = !!_cur;
                    bgChk.checked = bgHasData && localStorage.getItem('TFJL_ShareBgOn') !== '0';
                    bgState.textContent = bgHasData ? (_cur.indexOf('lib:') === 0 ? '已设为默认 ✓（来自背景图库）' : '已设为默认 ✓（本地上传，点「📷」可更换）') : '未选择（选中即为默认）';
                } catch (e) {}
                if (bgPick) bgPick.onclick = function () { bgFileInput.click(); };
                if (bgLib) bgLib.onclick = function () {
                    _shareBgLibPicker(function (rec) {
                        try {
                            localStorage.setItem('TFJL_ShareBgData', 'lib:' + rec.id);
                            bgHasData = true; bgChk.checked = true;
                            bgState.textContent = '已设为默认 ✓（图库：' + (rec.name || '背景图') + '）';
                            if (window.trackFeature) window.trackFeature('分享背景从图库选');
                        } catch (e) {}
                    });
                };
                if (bgClearBtn) bgClearBtn.onclick = function () {
                    try { localStorage.removeItem('TFJL_ShareBgData'); } catch (e) {}
                    bgHasData = false; bgChk.checked = false; bgState.textContent = '已清除';
                };
                if (bgFileInput) bgFileInput.onchange = function () {
                    const f = bgFileInput.files && bgFileInput.files[0];
                    if (!f) return;
                    bgState.textContent = '处理中…';
                    const reader = new FileReader();
                    reader.onload = function () {
                        const img = new Image();
                        img.onload = function () {
                            try {
                                const maxSide = 1280;
                                const s = Math.min(1, maxSide / Math.max(img.width, img.height));
                                const c = document.createElement('canvas');
                                c.width = Math.max(1, Math.round(img.width * s));
                                c.height = Math.max(1, Math.round(img.height * s));
                                c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                                const dataUrl = c.toDataURL('image/jpeg', 0.78);
                                localStorage.setItem('TFJL_ShareBgData', dataUrl);
                                bgHasData = true; bgChk.checked = true;
                                bgState.textContent = '已设为默认 ✓（本地上传 ' + c.width + '×' + c.height + '）';
                            } catch (e) { bgState.textContent = '处理失败，换一张试试'; }
                        };
                        img.onerror = function () { bgState.textContent = '图片读取失败'; };
                        img.src = reader.result;
                    };
                    reader.readAsDataURL(f);
                };
                // 加密分享不参与复用（无法安全判断密码是否与上次一致），勾了密码就藏起「强制新建」，免得勾了没效果
                const forceNewBox = modal.querySelector('#lineupShareForceNewBox');
                const forceNewChk = modal.querySelector('#lineupShareForceNewChk');
                pwChk.onchange = function () {
                    pwInput.style.display = pwChk.checked ? 'block' : 'none';
                    if (forceNewBox) forceNewBox.style.display = pwChk.checked ? 'none' : 'flex';
                    if (pwChk.checked) pwInput.focus();
                };
                const finish = function (val) { modal.remove(); resolve(val); };
                modal.querySelector('#lineupShareOptsCancel').onclick = function () { finish(null); };
                modal.onclick = function (e) { if (e.target === modal) finish(null); };
                modal.querySelector('#lineupShareOptsOk').onclick = function () {
                    const days = parseInt(modal.querySelector('#lineupShareDays').value, 10) || 0;
                    let pw = '';
                    if (pwChk.checked) {
                        pw = (pwInput.value || '').trim();
                        if (pw.length < 2) { pwInput.style.borderColor = '#ff8a80'; pwInput.placeholder = '密码至少 2 个字符'; pwInput.focus(); return; }
                        pwInput.style.borderColor = '';
                    }
                    if (wallChk) { try { localStorage.setItem('TFJL_ShareWallSync', wallChk.checked ? '1' : '0'); } catch (e) {} }
                    const msg = (msgInput.value || '').trim();
                    try { localStorage.setItem('TFJL_ShareMsg', msg); } catch (e) {}
                    // 卡片名称：自定义主题名，留空则分享图/卡片用项目名兜底；按项目记住（换项目自动换成新项目名）
                    const cardName = (cardNameInput && cardNameInput.value || '').trim();
                    try {
                        localStorage.setItem('TFJL_ShareCardName', cardName);
                        localStorage.setItem('TFJL_ShareCardNameProj', (typeof currentProjectName !== 'undefined' && currentProjectName) || '');
                    } catch (e) {}
                    // 🔴 2026-09-01 分类选择：同步上墙时归到所选分类（记住上次，没选则用当前项目分类）
                    const cat = ((catInput && catInput.value) || '').trim() || (function () { try { return (typeof currentProjectCategory !== 'undefined' && currentProjectCategory) || ''; } catch (e) { return ''; } })();
                    try { localStorage.setItem('TFJL_ShareWallCat', cat); } catch (e) {}
                    // 主页二维码勾选持久化 + 传出
                    const homeQr = !!(homeQrChk && homeQrChk.checked);
                    try { localStorage.setItem('TFJL_ShareHomeQr', homeQr ? '1' : '0'); } catch (e) {}
                    // 🔴 背景图片（可选）：勾选且本地有已选图 → 传给画布铺底
                    let bgDataUrl = null;
                    try {
                        const _bgOn = !!(bgChk && bgChk.checked);
                        localStorage.setItem('TFJL_ShareBgOn', _bgOn ? '1' : '0');
                        const _bgData = localStorage.getItem('TFJL_ShareBgData') || '';
                        if (_bgOn && _bgData) { bgDataUrl = _bgData; if (window.trackFeature) window.trackFeature('分享图加背景图'); }
                    } catch (e) {}
                    finish({ days: days, pw: pw, wall: !!(wallChk && wallChk.checked), msg: msg, cat: cat, homeQr: homeQr, forceNew: !!(forceNewChk && forceNewChk.checked), cardName: cardName, bgDataUrl: bgDataUrl });
                };
            });
        }

        // 🔴 2026-08-31 统一导入规范：所有导入弹窗（项目/阵容/脚本）的分类下拉共用「➕ 新建分类…」
        //    prompt 输入 → push categories + 落库 → 刷新主界面分类下拉；返回分类名（取消/空返回 null，已存在返回原名）
        function _importPromptNewCategory() {
            const input = window.prompt('请输入新分类名称：', '');
            if (input === null) return null;
            const name = String(input || '').trim();
            if (!name) return null;
            try {
                if (typeof categories !== 'undefined' && Array.isArray(categories)) {
                    if (categories.indexOf(name) < 0) {
                        categories.push(name);
                        if (typeof saveCategories === 'function') { try { saveCategories().catch(function () {}); } catch (e) {} }
                    }
                    if (typeof refreshCategorySelector === 'function') { try { refreshCategorySelector(); } catch (e) {} }
                    if (typeof updateCategorySelector === 'function') { try { updateCategorySelector(); } catch (e) {} }
                }
            } catch (e) {}
            return name;
        }
        window._importPromptNewCategory = _importPromptNewCategory;

        // 分享链接自动检测：#pg=<gistId> 项目分享拉取后弹项目导入（唯一入口，2026-08-31 统一）
        (function _lineupHashCheck() {
            async function check() {
                try {
                    const hash = location.hash || '';
                    const mProj = hash.match(/(?:^|[&#])pg=([A-Za-z0-9_-]+)/);
                    if (mProj && mProj[1]) {
                        history.replaceState(null, '', location.pathname + location.search);
                        if (typeof showToast === 'function') showToast('⏳ 正在拉取分享的项目…', 'info');
                        try {
                            const body = await _projShareFetchById(mProj[1]);
                            if (typeof showToast === 'function') showToast('✅ 已拉取项目「' + ((body.project && body.project.name) || '') + '」，选择名称和分类后导入', 'success');
                            _projShareImportBody(body);
                        } catch (e) {
                            // 🔴 2026-09-01 降级兼容：需求墙脚本类分享的 Gist 没有 project.json（是 txt 格式），
                            //   主页「分享」按钮生成的 #pg= 链接对脚本作品同样有效：按脚本智能导入处理
                            if (typeof importScriptToTxtFiles === 'function') {
                                try {
                                    if (typeof showToast === 'function') showToast('📄 检测到脚本分享，正在按脚本导入…', 'info');
                                    importScriptToTxtFiles('https://gist.github.com/tfjl/' + mProj[1]);
                                    return;
                                } catch (e2) { /* 脚本导入失败则走原始报错 */ }
                            }
                            if (typeof showToast === 'function') showToast('❌ 拉取项目分享失败：' + (e && e.message || e), 'error');
                        }
                    }
                } catch (e) {}
            }
            if (document.readyState === 'complete') setTimeout(check, 800);
            else window.addEventListener('load', function () { setTimeout(check, 800); });
        })();

        window.shareLineupImage = shareLineupImage;

        // ==================== 整项目分享（短码闭环，2026-08-31）====================
        // 项目全量（卡组/等级/皮肤/魔化/融合副卡/卡组说明/记事本+颜色+逐字标记/脚本文件/参考图）
        // → 公开 Gist（project.json + 参考图独立文件）→ 8 位短码（description「TFJL项目 <code> 」）
        // → 对方报短码 / 点 #pg= 链接 → 拉取解密校验 → 复用「恢复项目」同款导入（选名称+分类，新建不覆盖当前项目）
        // 参考图必须拆成独立 Gist 文件；project.json / 大图超 Gist API 1MB 内联上限时，拉取端走 raw_url 取全量（≤10MB）。
        const PROJECT_SHARE_LINK_BASE = LINEUP_SHARE_WEB_BASE + '#pg=';

        // 采集当前项目完整数据（与 saveProjectToDB 同源：DOM + 全局变量，未保存的编辑也会被带上）
        function _projShareBuildPayload() {
            const safeArr = function (v) { return Array.isArray(v) ? v : []; };
            let data = {
                name: (typeof currentProjectName !== 'undefined' && currentProjectName) || '未命名项目',
                category: (typeof currentProjectCategory !== 'undefined' && currentProjectCategory) || '默认分类',
                timestamp: new Date().toISOString(),
                myHandCards: safeArr(typeof myHandCards !== 'undefined' ? myHandCards : []),
                teammateHandCards: safeArr(typeof teammateHandCards !== 'undefined' ? teammateHandCards : []),
                myPlacedCards: safeArr(typeof myPlacedCards !== 'undefined' ? myPlacedCards : []),
                teammatePlacedCards: safeArr(typeof teammatePlacedCards !== 'undefined' ? teammatePlacedCards : []),
                cardLevels: (typeof cardLevels !== 'undefined' && cardLevels) || {},
                cardSkins: (typeof cardSkins !== 'undefined' && cardSkins) || {},
                fusionSkins: (window.fusionSkins) || {},
                cardMoHua: (typeof cardMoHua !== 'undefined' && cardMoHua) || {},
                myDeckInfo: (document.getElementById('myDeckInfo') && document.getElementById('myDeckInfo').value) || '',
                teammateDeckInfo: (document.getElementById('teammateDeckInfo') && document.getElementById('teammateDeckInfo').value) || '',
                notepad: (document.getElementById('notepad') && document.getElementById('notepad').value) || '',
                notepadMarks: (typeof getNotebookMainMarks === 'function' ? (getNotebookMainMarks() || []) : []),
                notebookColor: (typeof notebookColorCfg !== 'undefined' && notebookColorCfg && notebookColorCfg.color) || (typeof DEFAULT_NOTEBOOK_COLOR !== 'undefined' ? DEFAULT_NOTEBOOK_COLOR : '#e0e0e0'),
                txtFiles: safeArr(typeof txtFiles !== 'undefined' ? txtFiles : []),
                referenceImages: (typeof referenceImages !== 'undefined' ? referenceImages.slice() : []),
                // 🚂 战车随项目分享：导入方 / 打开共享项目时战车设置与分享方保持一致
                myChariot: (typeof window.collectChariotData === 'function' ? window.collectChariotData().myChariot : { main: 1, sub: 0 }),
                teammateChariot: (typeof window.collectChariotData === 'function' ? window.collectChariotData().teammateChariot : { main: 1, sub: 0 })
            };
            // 皮肤固化：把继承全局默认皮的卡显式写进项目配置，单项目分享自包含（与导出备份/需求墙分享同款）
            if (typeof materializeProjectSkinConfig === 'function') {
                try {
                    const m = materializeProjectSkinConfig(data);
                    if (m) data = Object.assign({}, data, { cardSkins: m.cardSkins, fusionSkins: m.fusionSkins });
                } catch (e) {}
            }
            return { type: 'tower-defense-project', version: '1.0', exportDate: new Date().toISOString(), project: data };
        }

        // ==================== 分享复用：内容指纹（2026-09-02）====================
        // 目的：同一套阵容反复分享给不同人时，不再每次新建一份 Gist（省云端空间 + 控索引膨胀）。
        // 🔴 关键难点：payload 里塞满了"每次都变"的字段（exportDate / project.timestamp / 短码 sc /
        //   有效期 exp / 项目名），直接对整个 JSON 哈希永远算不出相同——这正是早先评估"去重率≈0"的根因。
        //   所以先规整再哈希：① 剔除易变 key；② 参考图 base64（可达数 MB）各自先哈希再参与；
        //   ③ 对象按 key 排序序列化 → 保证"内容一样 ⇒ 字符串一定一样"。
        const _SHARE_FP_VOLATILE = { exportDate: 1, timestamp: 1, ts: 1, time: 1, date: 1, sc: 1, exp: 1 };
        function _shareFpHash(str) {
            let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
            for (let i = 0; i < str.length; i++) {
                const ch = str.charCodeAt(i);
                h1 = Math.imul(h1 ^ ch, 2654435761);
                h2 = Math.imul(h2 ^ ch, 1597334677);
            }
            h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
            h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
            return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
        }
        function _shareNormForFp(v) {
            if (Array.isArray(v)) return v.map(_shareNormForFp);
            if (v && typeof v === 'object') {
                const out = {};
                Object.keys(v).sort().forEach(function (k) {
                    if (_SHARE_FP_VOLATILE[k]) return;
                    out[k] = _shareNormForFp(v[k]);
                });
                return out;
            }
            return (v === undefined || v === null) ? '' : String(v);
        }
        // exportData（_projShareBuildPayload 的产物）→ 指纹字符串；失败返回 ''
        function _shareContentFingerprint(exportData) {
            try {
                const d = JSON.parse(JSON.stringify(exportData || {}));
                const p = d.project || {};
                // 项目名不参与：给张三/给李四 改个名而已，阵容没动就该复用
                delete p.name;
                // 参考图：base64 太大，每张先各自哈希（内容变了即视为不同阵容）
                if (Array.isArray(p.referenceImages)) {
                    p.referenceImages = p.referenceImages.map(function (im) {
                        if (!im) return null;
                        return { name: String(im.name || ''), projectName: String(im.projectName || ''), h: _shareFpHash(String(im.data || '')) };
                    }).filter(Boolean);
                }
                return 'fp1_' + _shareFpHash(JSON.stringify(_shareNormForFp(d)));
            } catch (e) { return ''; }
        }
        window._shareContentFingerprint = _shareContentFingerprint;

        // 在短码索引里找「我以前分享过、内容完全相同、且还没过期」的一份 → 可复用
        // 老分享没有 fp 字段（本功能上线前创建的），自然匹配不到，只能新建——这是预期行为。
        async function _shareFindReusable(fp, by) {
            if (!fp) return null;
            try {
                const idx = await _shareIndexLoad();
                const now = Date.now();
                let best = null;
                Object.keys(idx || {}).forEach(function (code) {
                    const it = idx[code];
                    if (!it || it.del) return;                  // 已（软）删除
                    if (it.fp !== fp) return;                   // 内容不同
                    if ((it.by || '') !== (by || '')) return;   // 只复用自己的
                    if (it.exp && it.exp < now) return;         // 已过期：对方拉取会报错，不能复用
                    if (!best || (it.ts || 0) > (best.ts || 0)) best = { code: code, id: it.id, ts: it.ts || 0, exp: it.exp || 0 };
                });
                return best;
            } catch (e) { return null; }
        }

        // 找「我以前分享过的同名项目」→ 用于内容变更时覆盖更新（短码不变，云端始终一份）
        // 注意：内容变了指纹必然不同，所以这里按「项目名 + 作者」认定是同一项目的不同版本。
        async function _shareFindByProject(name, by) {
            const key = String(name || '').trim().slice(0, 40);   // 索引里的 n 存的是截取 40 字符后的名字
            if (!key) return null;
            try {
                const idx = await _shareIndexLoad();
                let best = null;
                Object.keys(idx || {}).forEach(function (code) {
                    const it = idx[code];
                    if (!it || it.del || !it.id) return;
                    if ((it.by || '') !== (by || '')) return;
                    if (String(it.n || '').trim() !== key) return;
                    if (!best || (it.ts || 0) > (best.ts || 0)) best = { code: code, id: it.id, ts: it.ts || 0, exp: it.exp || 0, fp: it.fp || '' };
                });
                return best;
            } catch (e) { return null; }
        }

        // 覆盖更新旧分享：拉旧文件清单 → 本次不再需要的（旧参考图）置 null 删除 → 写新内容
        async function _shareOverwriteGist(gistId, files) {
            const ctrl = new AbortController();
            const timer = setTimeout(function () { ctrl.abort(); }, 30000);
            let oldFiles = {};
            try {
                const g = await fetch('https://api.github.com/gists/' + encodeURIComponent(gistId), {
                    headers: _lineupGistHeaders(), signal: ctrl.signal
                });
                if (g && g.ok) { const j = await g.json(); oldFiles = (j && j.files) || {}; }
            } catch (e) { /* 拉不到旧清单就只覆盖写，不删多余文件（不阻断） */ }
            finally { clearTimeout(timer); }
            const patch = {};
            Object.keys(files).forEach(function (k) { patch[k] = files[k]; });
            Object.keys(oldFiles).forEach(function (k) {
                if (k === 'card.jpg') return;   // 卡片图由卡片流程单独维护，别被覆盖流程删掉
                if (!Object.prototype.hasOwnProperty.call(patch, k)) patch[k] = null;   // null = 删除该文件
            });
            const c2 = new AbortController();
            const t2 = setTimeout(function () { c2.abort(); }, 60000);
            let res;
            try {
                res = await fetch('https://api.github.com/gists/' + encodeURIComponent(gistId), {
                    method: 'PATCH',
                    headers: Object.assign({ 'Content-Type': 'application/json' }, _lineupGistHeaders()),
                    signal: c2.signal,
                    body: JSON.stringify({ files: patch })
                });
            } finally { clearTimeout(t2); }
            if (!res || !res.ok) {
                let msg = '更新旧分享失败 (' + (res && res.status) + ')';
                try { const j = await res.json(); if (j && j.message) msg += '：' + j.message; } catch (e) {}
                throw new Error(msg);
            }
            return true;
        }

        function _shareReuseDateText(ts) {
            try {
                const d = new Date(ts);
                if (!ts || isNaN(d.getTime())) return '之前';
                return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
            } catch (e) { return '之前'; }
        }

        // 创建项目分享：公开 Gist = project.json + 参考图独立文件，返回 { id, code, dropped, imgs }
        // opts = { days: 有效期天数（0=永久）, pw: 加密密码（''=不加密）, by: 分享者昵称, forceNew: 强制新建不复用 }
        async function _projShareCreate(exportData, opts) {
            opts = opts || {};
            // 🔴 复用检查（命中则完全不碰网络新建 Gist）：内容完全相同 + 非加密 + 未强制新建
            //    加密分享不参与复用：密文由随机 salt 生成，无法安全判断这次密码与上次是否一致，
            //    复用会让本次新设的密码失效（对方得用旧密码打开），故加密一律新建。
            const fp = _shareContentFingerprint(exportData);
            if (fp && !opts.pw && !opts.forceNew) {
                const hit = await _shareFindReusable(fp, opts.by);
                if (hit && hit.id && hit.code) {
                    return { id: hit.id, code: hit.code, reused: true, ts: hit.ts, exp: hit.exp, dropped: [], imgs: 0 };
                }
            }
            // 🔴 自动覆盖旧版（用户 2026-09-03 拍板）：内容变了不再新建一份，而是更新「我 + 同项目名」的那份，
            //    沿用原短码 —— 云端始终只有一份，之前发出去的短码会自动指向新内容。
            let overwrite = null;
            if (fp && !opts.forceNew) {
                const old = await _shareFindByProject((exportData && exportData.project && exportData.project.name) || '', opts.by);
                if (old && old.id && old.code && old.fp !== fp) overwrite = old;   // 内容相同的话上面复用分支已处理
            }
            const sc = (overwrite && overwrite.code) ? overwrite.code : _lineupShortCodeGen();
            const body = Object.assign({}, exportData, { sc: sc });
            if (opts.days > 0) body.exp = Date.now() + opts.days * 86400000;

            // referenceImages 抽成独立 Gist 文件，project.json 里只留引用
            // 🔴 2026-09-01 上限放宽：拉取端已支持 raw_url 取全量（Gist API 内联只给 1MB，raw_url 官方支持到 10MB）
            const proj = Object.assign({}, body.project);
            const srcImgs = Array.isArray(proj.referenceImages) ? proj.referenceImages.filter(function (im) { return im && im.name && im.data; }) : [];
            const refList = [];
            const files = {};
            const dropped = [];
            srcImgs.forEach(function (img) {
                if (String(img.data).length > 8000000) { dropped.push(img.name || ('参考图' + (refList.length + 1))); return; }
                const fname = 'img-' + refList.length + '.jpg';
                files[fname] = { content: String(img.data) };
                refList.push({ name: img.name, projectName: img.projectName, __gistFile: fname });
            });
            proj.referenceImages = refList;
            body.project = proj;

            let content = body;
            if (opts.pw) {
                if (typeof encryptContent !== 'function') throw new Error('加密模块不可用');
                content = { t: 'TFJLPROJ', e: 1, sc: sc, exp: body.exp || 0, x: await encryptContent(JSON.stringify(body), opts.pw) };
            }
            // 🔴 2026-09-01 修复大项目分享失败：此前按「字符数」限 95 万——中文记事本/脚本 1 字符=UTF-8 3 字节，
            //   字符数达标但字节数可超 1MB → 上传成功、读取端被 Gist API truncated（内联只给 ≤1MB）→ 导入报
            //   「项目分享内容缺失」。现改为按「字节数」判断；且拉取端已支持 raw_url 取全量（官方支持到 10MB），
            //   上限同步放宽到 9MB 字节，大项目（大记事本/大脚本）也能完整分享导入。
            const json = JSON.stringify(content);
            const jsonBytes = (function (s) { try { return new TextEncoder().encode(s).length; } catch (e) { return s.length; } })(json);
            if (jsonBytes > 9000000) {
                throw new Error('项目内容 ' + (jsonBytes / 1048576).toFixed(1) + ' MB 超过云端单文件 9MB 上限（脚本/记事本过大），请精简后再分享');
            }
            files['project.json'] = { content: json };

            // 覆盖旧版：PATCH 已有 Gist（短码不变）；失败则回退为新建，不阻断分享
            if (overwrite && overwrite.id) {
                try {
                    await _shareOverwriteGist(overwrite.id, files);
                    const _idx1 = { id: overwrite.id, n: String(proj.name || '').slice(0, 40), by: String(opts.by || '').slice(0, 24), exp: body.exp || 0, ts: Date.now(), fp: fp };
                    if (opts.hub) { _idx1.hub = true; _idx1.cat = String(opts.hubCat || (typeof currentProjectCategory !== 'undefined' ? currentProjectCategory : '默认分类')); }
                    _shareIndexPut(overwrite.code, _idx1).catch(function (e) { console.warn('[分享索引] 覆盖后写索引失败:', e); });
                    return { id: overwrite.id, code: overwrite.code, updated: true, dropped: dropped, imgs: refList.length, fp: fp };
                } catch (e) {
                    console.warn('[分享覆盖] 更新旧分享失败，改为新建一份:', e);
                }
            }

            const ctrl = new AbortController();
            const timer = setTimeout(function () { ctrl.abort(); }, 60000);
            let res;
            try {
                res = await fetch('https://api.github.com/gists', {
                    method: 'POST',
                    headers: Object.assign({ 'Content-Type': 'application/json' }, _lineupGistHeaders()),
                    signal: ctrl.signal,
                    body: JSON.stringify({
                        description: 'TFJL项目 ' + sc + ' · ' + (proj.name || '项目') + ' · ' + (opts.by || '匿名') + ' ' + (body.exportDate || '').slice(0, 10) + ' · ' + (opts.days > 0 ? '有效' + opts.days + '天' : '永久') + (opts.pw ? ' · 加密' : ''),
                        public: true,
                        files: files
                    })
                });
            } finally { clearTimeout(timer); }
            if (!res.ok) {
                let msg = '创建项目分享失败 (' + res.status + ')';
                try { const j = await res.json(); if (j && j.message) msg += '：' + j.message; } catch (e) {}
                throw new Error(msg);
            }
            const data = await res.json();
            if (!data || !data.id) throw new Error('创建项目分享失败（未返回 gist id）');
            // 🔴 写短码索引：对方查询从「翻 Gist 列表」变「查目录」（写入失败不阻断分享，仅查询慢一点）
            const _idx2 = { id: data.id, n: String(proj.name || '').slice(0, 40), by: String(opts.by || '').slice(0, 24), exp: body.exp || 0, ts: Date.now(), fp: fp };
            if (opts.hub) { _idx2.hub = true; _idx2.cat = String(opts.hubCat || (typeof currentProjectCategory !== 'undefined' ? currentProjectCategory : '默认分类')); }
            _shareIndexPut(sc, _idx2).catch(function (e) { console.warn('[分享索引] 写入失败（不影响本次分享）:', e); });
            return { id: data.id, code: sc, dropped: dropped, imgs: refList.length, fp: fp };
        }

        // ==================== 小卡片本机缓存（2026-09-03）====================
        // 生成的阵容小卡片存本机 IndexedDB（最近 30 张），随时取回发给朋友，不用重走分享流程。
        // ⚠️ 仅本机可见：扫码进你主页的人看不到（那是第 4 项，需云端存图）。
        // IndexedDB 只在浏览器里有；Node/测试环境没有，函数全部容错（noop / 返回空）。
        const _CARD_DB_NAME = 'tfjl_share_cards';
        const _CARD_STORE = 'cards';
        const _CARD_MAX = 30;
        function _cardDbOpen() {
            return new Promise(function (resolve) {
                if (typeof indexedDB === 'undefined' || !indexedDB) { resolve(null); return; }
                try {
                    const req = indexedDB.open(_CARD_DB_NAME, 1);
                    req.onupgradeneeded = function () { try { req.result.createObjectStore(_CARD_STORE, { keyPath: 'id' }); } catch (e) {} };
                    req.onsuccess = function () { resolve(req.result); };
                    req.onerror = function () { resolve(null); };
                } catch (e) { resolve(null); }
            });
        }
        async function _cardSave(dataUrl, meta) {
            try {
                const db = await _cardDbOpen();
                if (!db || !dataUrl) return;
                // fp=内容指纹：供「分享前查本机是否分享过同一套阵容」识别（不存则无法去重）
                const entry = { id: 'c_' + Date.now() + '_' + Math.floor(Math.random() * 1e6), dataUrl: dataUrl, ts: Date.now(), projectName: String(meta.projectName || ''), code: String(meta.code || ''), kind: meta.kind || 'gen', source: String(meta.source || ''), link: String(meta.link || ''), fp: String(meta.fp || '') };
                await new Promise(function (resolve) {
                    try {
                        const tx = db.transaction(_CARD_STORE, 'readwrite');
                        tx.objectStore(_CARD_STORE).put(entry);
                        tx.oncomplete = resolve; tx.onerror = function () { resolve(); }; tx.onabort = function () { resolve(); };
                    } catch (e) { resolve(); }
                });
                const all = await _cardList();
                if (all.length > _CARD_MAX) {
                    const oldest = all.slice(0, all.length - _CARD_MAX);   // 超出 30 张，删最旧的
                    await new Promise(function (resolve) {
                        try {
                            const tx = db.transaction(_CARD_STORE, 'readwrite');
                            oldest.forEach(function (o) { tx.objectStore(_CARD_STORE).delete(o.id); });
                            tx.oncomplete = resolve; tx.onerror = function () { resolve(); };
                        } catch (e) { resolve(); }
                    });
                }
            } catch (e) {}
        }
        async function _cardList() {
            try {
                const db = await _cardDbOpen();
                if (!db) return [];
                return await new Promise(function (resolve) {
                    const out = [];
                    try {
                        const tx = db.transaction(_CARD_STORE, 'readonly');
                        const cur = tx.objectStore(_CARD_STORE).openCursor();
                        cur.onsuccess = function (e) {
                            const c = e.target.result;
                            if (c) { out.push(c.value); c.continue(); }
                            else { out.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); }); resolve(out); }
                        };
                        cur.onerror = function () { resolve(out); };
                    } catch (e) { resolve(out); }
                });
            } catch (e) { return []; }
        }

        // 🔴 2026-09-04 分享前本机查重：按内容指纹找本机已缓存的「同一套阵容」卡片
        async function _cardFindByFp(fp) {
            if (!fp) return null;
            try {
                const all = await _cardList();
                for (let i = 0; i < all.length; i++) {
                    const c = all[i];
                    if (c && c.fp && c.fp === fp && c.dataUrl) return c;   // _cardList 已按 ts 倒序，首个即最新
                }
            } catch (e) {}
            return null;
        }
        window._cardFindByFp = _cardFindByFp;

        // 按项目名查本机已分享卡片（与 _cardFindByFp 互补：指纹可能因微调变化，但项目名稳定）
        async function _cardFindByName(name) {
            if (!name) return null;
            try {
                const all = await _cardList();
                for (let i = 0; i < all.length; i++) {
                    const c = all[i];
                    if (c && c.projectName && c.projectName === name && c.dataUrl) return c;
                }
            } catch (e) {}
            return null;
        }
        // 🔴 分享前统一检测：指纹命中 或 项目名命中本机已分享卡片 → 返回该卡片（供直接弹「查看卡片」）
        async function _sharePrecheckHit() {
            try {
                const name = (typeof currentProjectName !== 'undefined' && currentProjectName) || '';
                const payload = (typeof _projShareBuildPayload === 'function') ? _projShareBuildPayload() : null;
                const fp = (function () { try { return payload ? _shareContentFingerprint(payload) : ''; } catch (e) { return ''; } })();
                if (fp) { const h = await _cardFindByFp(fp); if (h) return h; }
                if (name) { const h = await _cardFindByName(name); if (h) return h; }
            } catch (e) {}
            return null;
        }

        // 🔴 内置示例项目（默认启动项如「王城低配版」）：本机无分享缓存时，现场用当前阵容生成轻量示例卡片，
        //    避免用户拿 9M 大项目反复「分享整个项目」上传慢、以为软件不好用。卡片图轻量、不重传云端。
        const BUILTIN_DEMO_PROJECTS = { '王城低配版': true };
        async function _shareEnsureDemoCard() {
            const name = (typeof currentProjectName !== 'undefined' && currentProjectName) || '';
            if (!BUILTIN_DEMO_PROJECTS[name]) return null;
            const cached = await _cardFindByName(name);
            if (cached) return cached;
            try {
                const r = await _lineupBuildCanvas('', '', '内置示例阵容 · ' + name, '');
                if (r && r.canvas) {
                    const dataUrl = r.canvas.toDataURL('image/png');
                    await _cardSave(dataUrl, { projectName: name, code: '', kind: 'demo', source: 'builtin' });
                    return { dataUrl: dataUrl, projectName: name, code: '', ts: Date.now(), kind: 'demo' };
                }
            } catch (e) {}
            return null;
        }

        // 命中「本机已分享过这套阵容」→ 让用户选「取回旧卡片」还是「仍然重新分享」
        function _confirmTakeOldCard(card) {
            return new Promise(function (resolve) {
                try {
                    const old = document.getElementById('takeOldCardModal');
                    if (old) old.remove();
                    const d = new Date(card.ts || Date.now());
                    const dt = (isNaN(d.getTime()) ? '之前' : (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 ' +
                        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
                    const modal = document.createElement('div');
                    modal.id = 'takeOldCardModal';
                    modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.72);z-index:' + (200100 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
                    modal.innerHTML =
                        '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.45);border-radius:16px;padding:18px 20px;max-width:520px;width:96%;box-shadow:0 10px 40px rgba(0,0,0,0.6);">' +
                          '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px;">' +
                            '<div style="min-width:0;"><span style="color:#ffd700;font-size:1.05rem;font-weight:bold;">♻️ 这套阵容你分享过</span>' +
                            '<div style="color:rgba(255,255,255,0.5);font-size:0.76rem;margin-top:4px;">本机存有 ' + dt + ' 生成的卡片' + (card.code ? '（短码 ' + card.code + '）' : '') + '，直接取回即可，不用再上传一次</div></div>' +
                            '<span id="takeOldClose" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;margin-left:10px;">×</span>' +
                          '</div>' +
                          '<img id="takeOldImg" style="width:100%;border-radius:10px;display:block;box-shadow:0 4px 18px rgba(0,0,0,0.5);max-height:44vh;object-fit:contain;background:#000;">' +
                          '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;">' +
                            '<button id="takeOldBtn" style="flex:1;min-width:140px;background:linear-gradient(135deg,#ffa726,#f57c00);color:#1a1a2e;border:none;padding:11px;border-radius:8px;cursor:pointer;font-size:0.92rem;font-weight:bold;">📇 取回这张卡片</button>' +
                            '<button id="reshareBtn" style="flex:1;min-width:140px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.25);color:#fff;padding:11px;border-radius:8px;cursor:pointer;font-size:0.9rem;">🔄 仍然重新分享</button>' +
                          '</div>' +
                          '<div style="color:rgba(255,255,255,0.42);font-size:0.7rem;margin-top:8px;text-align:center;">取回＝拿本机已存的那张，不重复占云端空间；重新分享＝走正常上传流程</div>' +
                        '</div>';
                    document.body.appendChild(modal);
                    const img = modal.querySelector('#takeOldImg');
                    if (img) img.src = card.dataUrl || '';
                    const done = function (v) { modal.remove(); resolve(v); };
                    modal.querySelector('#takeOldBtn').onclick = function () { done('take'); };
                    modal.querySelector('#reshareBtn').onclick = function () { done('new'); };
                    modal.querySelector('#takeOldClose').onclick = function () { done('cancel'); };
                    modal.onclick = function (e) { if (e.target === modal) done('cancel'); };
                } catch (e) { resolve('new'); }
            });
        }

        // 取回展示：本机卡片 + 短码 + 下载/复制（未走云端，纯本机）
        function _showTakenCardModal(card, onReshare) {
            try {
                const old = document.getElementById('lineupShareModal');
                if (old) old.remove();
                const modal = document.createElement('div');
                modal.id = 'lineupShareModal';
                modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.72);z-index:' + (200000 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
                modal.innerHTML =
                    '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.45);border-radius:16px;padding:18px 20px;max-width:860px;width:96%;max-height:92vh;overflow-y:auto;box-shadow:0 10px 40px rgba(0,0,0,0.6);">' +
                      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
                        '<div><span style="color:#ffd700;font-size:1.1rem;font-weight:bold;">📇 已取回卡片（本机）</span>' +
                        '<div style="color:rgba(255,255,255,0.45);font-size:0.74rem;margin-top:2px;">未重复上传云端，直接用你之前分享的那张</div></div>' +
                        '<span id="lineupShareClose" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;">×</span>' +
                      '</div>' +
                      '<img id="lineupShareImg" style="width:100%;border-radius:10px;display:block;box-shadow:0 4px 18px rgba(0,0,0,0.5);" alt="阵容分享图">' +
                      (card.code ?
                        '<div style="margin-top:12px;background:linear-gradient(135deg,rgba(255,215,0,0.12),rgba(255,152,0,0.10));border:2px solid rgba(255,215,0,0.5);border-radius:12px;padding:12px 16px;display:flex;align-items:center;gap:14px;">' +
                          '<div style="flex:1;min-width:0;">' +
                            '<div style="color:rgba(255,255,255,0.55);font-size:0.74rem;">分享短码（对方在软件「📥 从短码导入」输入这 8 位）：</div>' +
                            '<div style="color:#ffd700;font-size:2rem;font-weight:bold;letter-spacing:0.22em;font-family:Consolas,monospace;text-shadow:0 0 12px rgba(255,215,0,0.35);margin-top:4px;">' + card.code + '</div>' +
                          '</div>' +
                          '<button id="lineupShareCopyShort" style="flex-shrink:0;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:12px 18px;border-radius:10px;cursor:pointer;font-size:0.95rem;font-weight:bold;">📋 复制短码</button>' +
                        '</div>' : '') +
                      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">' +
                        '<button id="lineupShareDl" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">💾 下载图片</button>' +
                        '<button id="lineupShareCopyImg" style="flex:1;min-width:120px;background:linear-gradient(135deg,#26a69a,#00796b);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">📋 复制图片</button>' +
                        (onReshare ? '<button id="lineupShareReshare" style="flex:1;min-width:140px;background:rgba(255,255,255,0.14);border:1px solid rgba(255,255,255,0.25);color:#fff;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">🔄 重新分享</button>' : '') +
                      '</div>' +
                    '</div>';
                document.body.appendChild(modal);
                const img = modal.querySelector('#lineupShareImg');
                if (img) img.src = card.dataUrl || '';
                const close = function () { modal.remove(); };
                modal.querySelector('#lineupShareClose').onclick = close;
                modal.onclick = function (e) { if (e.target === modal) close(); };
                modal.querySelector('#lineupShareDl').onclick = function () {
                    try {
                        const a = document.createElement('a');
                        a.href = card.dataUrl;
                        const pn = String(card.projectName || '阵容').replace(/[\\/:*?"<>|]/g, '');
                        a.download = '塔防阵容_' + pn + '_' + Date.now() + '.png';
                        document.body.appendChild(a); a.click(); a.remove();
                    } catch (e) {}
                };
                // 🔴 2026-09-16 修复「点复制图片没反应」：
                //    旧实现调 copyText(card.dataUrl,...) —— ① copyText 是分享弹窗内部的局部函数，本作用域不存在
                //    （typeof 判断为 false → 静默什么都不做）；② 即便存在也只是把 base64 文本写进剪贴板，粘贴出来是字符串不是图。
                //    现在改成真正的图片复制：dataUrl → blob → ClipboardItem 写图片；不支持时明确提示改用「下载图片」。
                modal.querySelector('#lineupShareCopyImg').onclick = async function () {
                    const btn = this;
                    const orig = btn.textContent;
                    btn.textContent = '⏳ 复制中…';
                    const restore = function (t, ms) { btn.textContent = t; setTimeout(function () { btn.textContent = orig; }, ms || 1600); };
                    try {
                        if (!card.dataUrl) throw new Error('卡片图片为空');
                        if (!navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === 'undefined') {
                            throw new Error('当前环境不支持复制图片');
                        }
                        const blob = await (await fetch(card.dataUrl)).blob();
                        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
                        restore('✓ 图片已复制');
                        if (typeof showToast === 'function') showToast('📋 图片已复制，可直接粘贴到微信/QQ', 'success');
                    } catch (e) {
                        restore('❌ 复制失败', 2200);
                        if (typeof showToast === 'function') showToast('❌ 复制图片失败（' + ((e && e.message) || '环境不支持') + '），请用「💾 下载图片」', 'error');
                    }
                };
                if (onReshare) {
                    const _rb = modal.querySelector('#lineupShareReshare');
                    if (_rb) _rb.onclick = function () { try { close(); onReshare(); } catch (e) {} };
                }
                if (card.code) {
                    modal.querySelector('#lineupShareCopyShort').onclick = function () {
                        try { if (typeof copyText === 'function') copyText(card.code, '📋 短码 ' + card.code + ' 已复制', this); } catch (e) {}
                    };
                }
                if (typeof showToast === 'function') showToast('📇 已取回本机卡片（未重复上传云端）', 'success');
            } catch (e) {}
        }

        // 🔴 2026-09-03 小卡片画廊（增强）：悬浮窗（拖拽标题栏 + 右下角缩放），工具栏含上传/备份/恢复，区分生成/上传
        async function _cardGallery() {
            // 🔴 2026-09-10：打开画廊先清理「云端已彻底删除/失效」的卡片（远程删了 → 本机下次打开自动消失）
            try {
                const pruned = await _cardPruneInvalid();
                if (pruned > 0 && typeof showToast === 'function') {
                    showToast('🧹 已自动清理 ' + pruned + ' 张云端已失效的卡片', 'info');
                }
            } catch (e) {}
            const cards = await _cardList();
            const old = document.getElementById('lineupCardGallery');
            if (old) old.remove();
            const modal = document.createElement('div');
            modal.id = 'lineupCardGallery';
            modal.style.cssText = 'position:fixed;left:120px;top:60px;width:680px;max-width:92vw;height:74vh;max-height:90vh;background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.4);border-radius:16px;z-index:' + (210000 + (window.topWinZIndex || 0)) + ';display:flex;flex-direction:column;overflow:hidden;box-shadow:0 18px 60px rgba(0,0,0,0.6);';
            const head = '<div id="cardGalHead" style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:rgba(255,215,0,0.12);border-bottom:1px solid rgba(255,255,255,0.1);cursor:move;flex:0 0 auto;">' +
                '<span style="color:#ffd700;font-size:1rem;font-weight:bold;">📇 我的小卡片（本机）</span>' +
                '<div style="display:flex;gap:6px;align-items:center;">' +
                  '<button id="cardGalUpload" style="background:rgba(255,255,255,0.14);border:none;color:#fff;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:0.78rem;">📤 上传</button>' +
                  '<button id="cardGalExport" style="background:rgba(255,255,255,0.14);border:none;color:#fff;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:0.78rem;">⬇️ 备份</button>' +
                  '<button id="cardGalImport" style="background:rgba(255,255,255,0.14);border:none;color:#fff;padding:5px 10px;border-radius:7px;cursor:pointer;font-size:0.78rem;">⬆️ 恢复</button>' +
                  '<span id="lineupCardGalleryClose" style="cursor:pointer;color:rgba(255,255,255,0.5);font-size:1.4rem;margin-left:4px;">×</span>' +
                '</div></div>';
            let body;
            if (!cards.length) {
                body = '<div style="flex:1;overflow-y:auto;padding:24px;color:rgba(255,255,255,0.7);text-align:center;">' +
                  '<div style="font-size:3rem;margin-bottom:12px;">🃏</div>' +
                  '<div style="font-size:1rem;font-weight:bold;color:#ffd700;margin-bottom:10px;">你还没有任何小卡片</div>' +
                  '<div style="font-size:0.85rem;line-height:1.8;color:rgba(255,255,255,0.6);max-width:440px;margin:0 auto;text-align:left;">' +
                  '小卡片 = 一键分享的阵容图，随时发给朋友、随时取回。怎么得到第一张？<br>' +
                  '① 打开任意阵容 → 点「📸 生成卡片图」分享，卡片会<b>自动存到这里</b>；<br>' +
                  '② 或点上方「📤 上传」，把朋友发你的卡片图存进来（可填来源链接，之后点「🔍 解析」一键导入到你的阵容）。' +
                  '</div></div>';
            } else {
                let grid = '<div style="flex:1;overflow-y:auto;padding:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;align-content:start;">';
                cards.forEach(function (c) {
                    const pn = String(c.projectName || '未命名阵容');
                    const ts = (function () { try { const d = new Date(c.ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); } catch (e) { return ''; } })();
                    const isUp = c.kind === 'upload';
                    const tag = isUp
                        ? '<span style="background:rgba(186,104,200,0.3);color:#ce93d8;padding:1px 6px;border-radius:6px;font-size:0.64rem;">🟣 上传</span>'
                        : '<span style="background:rgba(76,175,80,0.25);color:#a5d6a7;padding:1px 6px;border-radius:6px;font-size:0.64rem;">🟢 生成</span>';
                    grid += '<div data-cid="' + c.id + '" style="cursor:pointer;border:1px solid rgba(255,255,255,0.12);border-radius:10px;overflow:hidden;background:rgba(0,0,0,0.3);position:relative;">' +
                        '<div style="position:absolute;top:6px;left:6px;z-index:2;">' + tag + '</div>' +
                        '<img src="' + c.dataUrl + '" style="width:100%;display:block;" alt="' + pn + '">' +
                        '<div style="padding:6px 8px;font-size:0.72rem;color:rgba(255,255,255,0.7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + pn + '</div>' +
                        '<div style="padding:0 8px 6px;font-size:0.66rem;color:rgba(255,255,255,0.4);">' + ts + (c.code ? ' · ' + c.code : '') + '</div>' +
                      '</div>';
                });
                grid += '</div>';
                body = grid;
            }
            modal.innerHTML = head + body;
            document.body.appendChild(modal);
            // 拖拽标题栏
            (function () {
                const h = modal.querySelector('#cardGalHead');
                let sx, sy, ox, oy, drag = false;
                h.onmousedown = function (e) {
                    if (e.target.tagName === 'BUTTON') return;
                    drag = true; sx = e.clientX; sy = e.clientY; ox = modal.offsetLeft; oy = modal.offsetTop;
                    document.onmousemove = function (ev) { if (!drag) return; modal.style.left = (ox + ev.clientX - sx) + 'px'; modal.style.top = (oy + ev.clientY - sy) + 'px'; };
                    document.onmouseup = function () { drag = false; document.onmousemove = null; document.onmouseup = null; };
                };
            })();
            // 右下角缩放手柄
            const handle = document.createElement('div');
            handle.style.cssText = 'position:absolute;right:2px;bottom:2px;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 50%,rgba(255,215,0,0.65) 50%);border-bottom-right-radius:14px;';
            modal.appendChild(handle);
            (function () {
                let sx, sy, sw, sh, rz = false;
                handle.onmousedown = function (e) {
                    rz = true; sx = e.clientX; sy = e.clientY; sw = modal.offsetWidth; sh = modal.offsetHeight;
                    e.stopPropagation();
                    document.onmousemove = function (ev) { if (!rz) return; modal.style.width = Math.max(360, sw + ev.clientX - sx) + 'px'; modal.style.height = Math.max(260, sh + ev.clientY - sy) + 'px'; };
                    document.onmouseup = function () { rz = false; document.onmousemove = null; document.onmouseup = null; };
                };
            })();
            // 🔴 2026-09-10：小卡片「悬停放大预览」——鼠标移到卡片上即放大，移开收起；
            //    手机没有 hover，用「长按 400ms」触发，点任意处关闭。
            //    🔴 2026-09-10 改版：不再全屏遮罩大图（会挡住后面的卡片），改成
            //      「跟随鼠标的小预览」——约 300px，能看清是什么就行，鼠标移到哪它跟到哪，
            //      靠近屏幕右/下边缘会自动翻到另一侧，不会被截断。
            //    ⚠️ 防闪烁两个关键点（同日修复「一直闪」）：
            //      ① 预览层必须 pointer-events:none —— 否则它一出现就盖住鼠标，
            //         触发 mouseleave 隐藏 → 鼠标又回到卡片 → 再显示，无限循环闪烁；
            //      ② 用 mouseenter/mouseleave 直接绑在每张卡上（不冒泡），
            //         避免鼠标在卡片内部子元素（img / 文字 / 标签）之间移动时反复触发。
            (function () {
                let pv = document.getElementById('cardHoverPreview');
                if (!pv) {
                    pv = document.createElement('div');
                    pv.id = 'cardHoverPreview';
                    pv.style.cssText = 'display:none;position:fixed;left:0;top:0;z-index:2147483646;pointer-events:none;' +
                        'padding:0;background:rgba(10,10,24,0.92);border:2px solid rgba(255,215,0,0.55);border-radius:10px;' +
                        'box-shadow:0 8px 24px rgba(0,0,0,0.6);overflow:hidden;line-height:0;';
                    pv.innerHTML = '<img id="cardHoverPreviewImg" src="" style="display:block;max-width:380px;max-height:380px;width:auto;height:auto;background:#111;">';
                    document.body.appendChild(pv);
                }
                const pvImg = pv.querySelector('#cardHoverPreviewImg');
                const move = function (x, y) {
                    const w = pv.offsetWidth || 380, h = pv.offsetHeight || 380, gap = 18;
                    let left = x + gap, top = y + gap;
                    if (left + w > window.innerWidth - 8) left = Math.max(8, x - w - gap);   // 右边放不下 → 翻到左侧
                    if (top + h > window.innerHeight - 8) top = Math.max(8, y - h - gap);    // 下边放不下 → 翻到上方
                    pv.style.transform = '';
                    pv.style.left = Math.max(8, left) + 'px';
                    pv.style.top = Math.max(8, top) + 'px';
                };
                const show = function (src, x, y) {
                    if (!pvImg || !src) return;
                    pvImg.src = src;
                    pv.style.display = 'block';
                    if (typeof x === 'number') move(x, y);
                    else {   // 无鼠标坐标（手机长按）→ 屏幕居中
                        pv.style.left = '50%';
                        pv.style.top = '50%';
                        pv.style.transform = 'translate(-50%,-50%)';
                    }
                };
                const hide = function () { if (pv.style.display !== 'none') pv.style.display = 'none'; };
                let showT = null, hideT = null, lastX = 0, lastY = 0;
                Array.prototype.forEach.call(modal.querySelectorAll('[data-cid]'), function (cell) {
                    cell.addEventListener('mouseenter', function (e) {
                        if (hideT) { clearTimeout(hideT); hideT = null; }
                        const im = cell.querySelector('img');
                        if (!im || !im.src) return;
                        lastX = e.clientX; lastY = e.clientY;
                        if (showT) clearTimeout(showT);
                        showT = setTimeout(function () { show(im.src, lastX, lastY); }, 160);   // 轻微延迟：快速划过不弹
                    });
                    cell.addEventListener('mouseleave', function () {
                        if (showT) { clearTimeout(showT); showT = null; }
                        if (hideT) clearTimeout(hideT);
                        hideT = setTimeout(hide, 120);
                    });
                });
                // 鼠标移动 → 预览跟着走
                modal.addEventListener('mousemove', function (e) {
                    lastX = e.clientX; lastY = e.clientY;
                    if (pv.style.display === 'block') move(e.clientX, e.clientY);
                });
                // 手机：长按 400ms 触发（居中显示），移动手指取消
                let lp = null;
                const clearLp = function () { if (lp) { clearTimeout(lp); lp = null; } };
                modal.addEventListener('touchstart', function (e) {
                    const cell = (e.target && e.target.closest) ? e.target.closest('[data-cid]') : null;
                    if (!cell) return;
                    const im = cell.querySelector('img');
                    if (im && im.src) lp = setTimeout(function () { show(im.src); }, 400);   // 不传坐标 → 居中
                }, { passive: true });
                modal.addEventListener('touchend', clearLp);
                modal.addEventListener('touchmove', clearLp, { passive: true });
                // 全局关闭（只绑一次）：点任意处 / Esc
                if (!pv.__bound) {
                    pv.__bound = true;
                    document.addEventListener('touchstart', function () { hide(); }, { passive: true });
                    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
                }
            })();
            modal.querySelector('#lineupCardGalleryClose').onclick = function () {
                const _pv = document.getElementById('cardHoverPreview'); if (_pv) _pv.remove();   // 关画廊时清掉预览层，避免残留
                modal.remove();
            };
            modal.querySelector('#cardGalUpload').onclick = function () { _cardUpload(); };
            modal.querySelector('#cardGalExport').onclick = function () { _cardExportBackup(); };
            modal.querySelector('#cardGalImport').onclick = function () { _cardImportBackup(); };
            Array.prototype.forEach.call(modal.querySelectorAll('[data-cid]'), function (cell) {
                cell.onclick = function () {
                    const idx = cards.findIndex(function (c) { return c.id === cell.getAttribute('data-cid'); });
                    if (idx >= 0) _cardPreview(cards[idx], idx, cards);
                };
            });
        }
        function _cardPreview(card, index, list) {
            list = Array.isArray(list) ? list : null;
            index = (typeof index === 'number') ? index : -1;
            const old = document.getElementById('lineupCardPreview');
            if (old) old.remove();
            const m = document.createElement('div');
            m.id = 'lineupCardPreview';
            m.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);z-index:' + (220000 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;flex-direction:column;padding:16px;';
            document.body.appendChild(m);
            // 按钮点击反馈（点了不知道有没有点上）
            const _btnFb = function (btn, text, ms) {
                if (!btn) return;
                if (btn._fbTimer) clearTimeout(btn._fbTimer);
                if (!btn._origText) btn._origText = btn.textContent;
                btn.textContent = text; btn.style.transform = 'scale(0.97)';
                requestAnimationFrame(function () { btn.style.transition = 'transform 0.15s'; btn.style.transform = 'scale(1)'; });
                btn._fbTimer = setTimeout(function () { btn.textContent = btn._origText; }, ms || 1600);
            };
            const copyText = async function (text, okMsg, btn) {
                if (!text) { if (typeof showToast === 'function') showToast('该卡片没有可复制的内容', 'error'); return; }
                try {
                    await navigator.clipboard.writeText(text);
                    if (btn) _btnFb(btn, '✓ 已复制');
                    if (typeof showToast === 'function') showToast(okMsg, 'success');
                } catch (e) {
                    try {
                        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
                        document.execCommand('copy'); ta.remove();
                        if (btn) _btnFb(btn, '✓ 已复制');
                        if (typeof showToast === 'function') showToast(okMsg, 'success');
                    } catch (e2) {
                        if (btn) _btnFb(btn, '❌ 复制失败');
                        if (typeof showToast === 'function') showToast('❌ 复制失败，请手动复制', 'error');
                    }
                }
            };
            const box = document.createElement('div');
            box.style.cssText = 'background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(255,215,0,0.4);border-radius:16px;padding:14px;max-width:90vw;max-height:90vh;overflow:auto;';
            m.appendChild(box);
            function render(cur, idx) {
                const isUp = cur.kind === 'upload';
                const hasLink = !!cur.link, hasCode = !!cur.code;
                const pager = (list && list.length > 1)
                    ? '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">' +
                        '<button id="cpPrev" style="background:rgba(255,255,255,0.15);border:none;color:#fff;padding:6px 12px;border-radius:8px;cursor:pointer;">◀ 上一张</button>' +
                        '<span style="color:rgba(255,255,255,0.6);font-size:0.78rem;">' + (idx + 1) + ' / ' + list.length + '</span>' +
                        '<button id="cpNext" style="background:rgba(255,255,255,0.15);border:none;color:#fff;padding:6px 12px;border-radius:8px;cursor:pointer;">下一张 ▶</button>' +
                      '</div>'
                    : '';
                const parseBtn = isUp
                    ? '<button id="cpParse" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ab47bc,#7b1fa2);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">🔍 解析到阵容</button>'
                    : '';
                const linkBtn = hasLink
                    ? '<button id="cpLink" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ab47bc,#6a1b9a);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">🔗 复制链接</button>'
                    : '';
                const shortBtn = hasCode
                    ? '<button id="cpShort" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">📋 复制短码</button>'
                    : '';
                box.innerHTML = pager +
                    '<img src="' + cur.dataUrl + '" style="max-width:100%;max-height:52vh;border-radius:10px;display:block;margin:0 auto;">' +
                    '<div style="color:rgba(255,255,255,0.6);font-size:0.78rem;margin:8px 2px;">' + (isUp ? '🟣 别人上传的卡片' : '🟢 自己生成的卡片') +
                        (cur.projectName ? ' · ' + String(cur.projectName).slice(0, 40) : '') + (cur.code ? ' · 短码 ' + cur.code : '') + '</div>' +
                    '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">' +
                      '<button id="cpDl" style="flex:1;min-width:120px;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">💾 下载图片</button>' +
                      '<button id="cpCopy" style="flex:1;min-width:120px;background:linear-gradient(135deg,#26a69a,#00796b);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">📋 复制图片</button>' +
                      linkBtn + shortBtn + parseBtn +
                      '<button id="cpDel" style="flex:1;min-width:100px;background:rgba(255,82,82,0.18);color:#ff8a80;border:1px solid rgba(255,82,82,0.4);padding:10px;border-radius:8px;cursor:pointer;">🗑 删除</button>' +
                      '<button id="cpClose" style="flex:1;min-width:100px;background:rgba(255,255,255,0.15);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;">关闭</button>' +
                    '</div>';
                box.querySelector('#cpClose').onclick = function () { m.remove(); };
                if (box.querySelector('#cpPrev')) box.querySelector('#cpPrev').onclick = function () { const n = (idx - 1 + list.length) % list.length; render(list[n], n); };
                if (box.querySelector('#cpNext')) box.querySelector('#cpNext').onclick = function () { const n = (idx + 1) % list.length; render(list[n], n); };
                box.querySelector('#cpDl').onclick = function () {
                    const a = document.createElement('a'); a.href = cur.dataUrl;
                    const pn = String(cur.projectName || '阵容').replace(/[\\/:*?"<>|]/g, '');
                    a.download = '塔防阵容_' + pn + '_' + cur.ts + '.png';
                    document.body.appendChild(a); a.click(); a.remove();
                    _btnFb(this, '✓ 已开始下载');
                    if (typeof showToast === 'function') showToast('💾 已开始下载', 'success');
                };
                box.querySelector('#cpCopy').onclick = async function () {
                    try {
                        const blob = await (await fetch(cur.dataUrl)).blob();
                        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
                        _btnFb(this, '✓ 已复制');
                        if (typeof showToast === 'function') showToast('📋 已复制，可直接粘贴到微信/QQ', 'success');
                    } catch (e) { if (typeof showToast === 'function') showToast('❌ 当前环境不支持复制图片，请用下载', 'error'); }
                };
                if (box.querySelector('#cpLink')) box.querySelector('#cpLink').onclick = function () { copyText(cur.link, '🔗 链接已复制：对方浏览器/软件打开会自动弹导入', this); };
                if (box.querySelector('#cpShort')) box.querySelector('#cpShort').onclick = function () { copyText(cur.code, '📋 短码 ' + cur.code + ' 已复制：在软件「从短码导入」输入即可', this); };
                box.querySelector('#cpDel').onclick = async function () {
                    try {
                        // ① 第一次确认：删本机（原来没有确认，容易误删且不可恢复）
                        if (!window.confirm('确定删除这张卡片吗？\n\n⚠️ 本机记录将被永久删除，不可恢复。')) return;
                        // ② 第二次确认：是否连远程分享一起彻底删除（仅「生成」的卡片带短码）
                        let delRemote = false;
                        if (cur.code) {
                            delRemote = window.confirm(
                                '是否同时删除远程分享？\n\n短码：' + cur.code + '\n\n' +
                                '【确定】= 连远程一起删：\n' +
                                '  · 云端 Gist 数据彻底删除\n' +
                                '  · 对方用此短码/链接将提示已失效\n' +
                                '  · 其他人本机的该卡片，下次打开会自动消失\n\n' +
                                '【取消】= 只删本机这张卡片（云端分享仍然有效）');
                        }
                        const db = await _cardDbOpen();
                        if (db) { await new Promise(function (res) { try { const tx = db.transaction(_CARD_STORE, 'readwrite'); tx.objectStore(_CARD_STORE).delete(cur.id); tx.oncomplete = res; tx.onerror = res; tx.onabort = res; } catch (e) { res(); } }); }
                        let remoteMsg = '';
                        if (delRemote && cur.code) {
                            const r = await _shareHardDelete(cur.code);
                            remoteMsg = (r.gist || r.index)
                                ? ('（远程已删 Gist:' + (r.gist ? '✓' : '✗') + ' 索引:' + (r.index ? '✓' : '✗') + '）')
                                : '（⚠️ 远程删除失败，仅本机已删）';
                        }
                        m.remove();
                        const gal = document.getElementById('lineupCardGallery'); if (gal) gal.remove();
                        _cardGallery();
                        if (typeof showToast === 'function') showToast('🗑 已删除该卡片' + remoteMsg, 'success');
                    } catch (e) {}
                };
                const parseEl = box.querySelector('#cpParse');
                if (parseEl) parseEl.onclick = async function () {
                    parseEl.disabled = true; parseEl.textContent = '🔍 识别中…';
                    let code = (cur.source && cur.source.trim()) || '';
                    // 优先 OCR 识别卡片图上的 8 位短码（APP 端 Umi-OCR，短码画在图底部固定位置）
                    if (!code && typeof window.__recImg !== 'undefined' && typeof window.__recImg.ocrRawText === 'function') {
                        try {
                            const txt = await window.__recImg.ocrRawText(cur.dataUrl);
                            const all = (txt || '').match(/[A-Za-z2-9]{8}/g) || [];
                            code = all.find(function (s) { return !/[0O1lI]/.test(s); }) || all[0] || '';
                        } catch (e) { console.warn('[解析] OCR失败:', e); }
                    }
                    if (!code) { if (typeof showToast === 'function') showToast('⚠️ 未识别到短码：请在桌面APP端（需Umi-OCR）解析，或上传时填写来源短码', 'error'); parseEl.disabled = false; parseEl.textContent = '🔍 解析到阵容'; return; }
                    if (typeof importProjectViaCode === 'function') { m.remove(); importProjectViaCode(code); }
                    else if (typeof showToast === 'function') showToast('解析功能不可用', 'error');
                };
            }
            m.onclick = function (e) { if (e.target === m) m.remove(); };
            render(card, index < 0 ? 0 : index);
        }
        // 🔴 2026-09-03 上传本地图片作为「别人生成的卡片」（解析时自动 OCR 短码，无需手填来源）
        function _cardUpload() {
            const inp = document.createElement('input');
            inp.type = 'file'; inp.accept = 'image/*';
            inp.onchange = function () {
                const f = inp.files && inp.files[0];
                if (!f) return;
                const rd = new FileReader();
                rd.onload = function () {
                    const dataUrl = rd.result;
                    _cardSave(dataUrl, { projectName: ('上传·' + (f.name || '卡片')).slice(0, 40), code: '', kind: 'upload', source: '' }).then(function () {
                        const gal = document.getElementById('lineupCardGallery'); if (gal) gal.remove();
                        _cardGallery();
                        if (typeof showToast === 'function') showToast('📤 卡片已上传（点开可「🔍 解析到阵容」，自动 OCR 识别短码）', 'success');
                    });
                };
                rd.readAsDataURL(f);
            };
            inp.click();
        }
        // 🔴 2026-09-03 小卡片独立备份/恢复（导出为 JSON 文件，含生成与上传的卡片）
        async function _cardExportBackup() {
            try {
                const cards = await _cardList();
                if (!cards.length) { if (typeof showToast === 'function') showToast('没有卡片可备份', 'info'); return; }
                const payload = { type: 'tfjl_share_cards', version: 1, exportedAt: Date.now(), cards: cards };
                const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
                const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
                a.download = '塔防小卡片备份_' + new Date().toISOString().slice(0, 10) + '.json';
                document.body.appendChild(a); a.click(); a.remove();
                if (typeof showToast === 'function') showToast('⬇️ 已导出 ' + cards.length + ' 张卡片备份', 'success');
            } catch (e) { if (typeof showToast === 'function') showToast('导出失败：' + (e.message || e), 'error'); }
        }
        function _cardImportBackup() {
            const inp = document.createElement('input');
            inp.type = 'file'; inp.accept = 'application/json,.json';
            inp.onchange = function () {
                const f = inp.files && inp.files[0];
                if (!f) return;
                const rd = new FileReader();
                rd.onload = async function () {
                    try {
                        const data = JSON.parse(rd.result);
                        const list = (data && data.cards) || (Array.isArray(data) ? data : []);
                        if (!Array.isArray(list) || !list.length) { if (typeof showToast === 'function') showToast('备份文件无卡片数据', 'error'); return; }
                        let n = 0;
                        for (const c of list) {
                            if (!c || !c.dataUrl) continue;
                            await _cardSave(c.dataUrl, { projectName: c.projectName || '导入卡片', code: c.code || '', kind: c.kind || 'upload', source: c.source || '', link: c.link || '' });
                            n++;
                        }
                        const gal = document.getElementById('lineupCardGallery'); if (gal) gal.remove();
                        _cardGallery();
                        if (typeof showToast === 'function') showToast('⬆️ 已恢复 ' + n + ' 张卡片', 'success');
                    } catch (e) { if (typeof showToast === 'function') showToast('恢复失败：' + (e.message || e), 'error'); }
                };
                rd.readAsText(f);
            };
            inp.click();
        }
        window._cardGallery = _cardGallery;
        window._cardUpload = _cardUpload;
        window._cardExportBackup = _cardExportBackup;
        window._cardImportBackup = _cardImportBackup;

        // gist 内容 → 解密 + 有效期校验 → exportData（tower-defense-project 格式）
        async function _projShareResolveContent(raw) {
            let body;
            try { body = JSON.parse(raw); } catch (e) { throw new Error('项目分享内容损坏（JSON 解析失败）'); }
            if (body && body.t === 'TFJLPROJ' && body.e === 1 && typeof body.x === 'string') {
                const pw = window.prompt('这份项目分享已加密 🔒\n请输入分享者设置的密码：', '');
                if (pw === null) { const e0 = new Error('已取消'); e0.cancelled = true; throw e0; }
                if (typeof decryptContent !== 'function') throw new Error('解密模块不可用');
                let json;
                try { json = await decryptContent(body.x, pw); } catch (e) { throw new Error('密码错误或内容损坏'); }
                try { body = JSON.parse(json); } catch (e) { throw new Error('密码错误或内容损坏'); }
            }
            if (!body || body.type !== 'tower-defense-project' || !body.project) throw new Error('不是有效的项目分享');
            if (body.exp && Date.now() > body.exp) throw new Error('⏰ 这份项目分享已过期，请联系分享者重新分享');
            return body;
        }

        // 按 gist id 拉取项目分享：project.json → 校验解密 → 参考图从独立文件回填
        // 🔴 2026-09-01 修复「分享的项目太大导入报内容缺失」：Gist API 单文件只内联返回 ≤1MB，
        //   超限时 truncated=true 且 content 为空 → 此前直接报错。现按官方文档改走 raw_url 拉全量
        //   （≤10MB），历史已分享的大项目链接（旧版无大小校验 / 中文字节数超限）全部复活。
        //   注：raw 拉取逻辑内嵌为本函数局部（公开 Gist 无需鉴权；不带 Authorization 避免
        //   gist.githubusercontent.com 跨域预检失败），保持函数源码自包含可单测。
        async function _projShareFetchById(gistId) {
            const fetchRaw = async function (rawUrl, timeoutMs) {
                const ctrl = new AbortController();
                const timer = setTimeout(function () { ctrl.abort(); }, timeoutMs || 120000);
                try {
                    const res = await fetch(rawUrl, { signal: ctrl.signal });
                    if (!res.ok) return null;
                    return await res.text();
                } catch (e) {
                    return null;
                } finally { clearTimeout(timer); }
            };
            const ctrl = new AbortController();
            const timer = setTimeout(function () { ctrl.abort(); }, 60000);
            let res;
            try {
                res = await fetch('https://api.github.com/gists/' + encodeURIComponent(gistId), {
                    headers: _lineupGistHeaders(), signal: ctrl.signal
                });
            } finally { clearTimeout(timer); }
            if (!res.ok) throw new Error('读取项目分享失败 (' + res.status + (res.status === 404 ? '：分享可能已被删除' : '') + ')');
            const g = await res.json();
            const f = g && g.files && g.files['project.json'];
            if (!f) throw new Error('项目分享内容缺失（project.json 不存在）');
            let pjContent = f.content || '';
            if (!pjContent || f.truncated) {
                if (!f.raw_url) throw new Error('项目分享内容缺失（project.json 无内容且缺少 raw 链接）');
                pjContent = await fetchRaw(f.raw_url, 120000);
                if (!pjContent) throw new Error('项目内容超过 Gist 读取上限（>1MB），且 raw 链接拉取失败，请稍后重试');
            }
            const body = await _projShareResolveContent(pjContent);
            const proj = body.project;
            if (proj && Array.isArray(proj.referenceImages) && proj.referenceImages.length) {
                const out = [];
                let lost = 0;
                for (const r of proj.referenceImages) {
                    if (r && r.__gistFile) {
                        const gf = g.files[r.__gistFile];
                        if (gf && gf.content && !gf.truncated) {
                            out.push({ name: r.name, data: gf.content, projectName: r.projectName });
                        } else if (gf && gf.raw_url) {
                            // 大图超 1MB 内联上限：同样走 raw_url 取全量
                            const ic = await fetchRaw(gf.raw_url, 120000);
                            if (ic) out.push({ name: r.name, data: ic, projectName: r.projectName });
                            else lost++;
                        } else {
                            lost++;
                        }
                    } else if (r && r.data) { out.push(r); }
                }
                proj.referenceImages = out;
                if (lost && typeof showToast === 'function') showToast('⚠️ ' + lost + ' 张参考图超过云端读取上限未随分享带回', 'info');
            }
            return body;
        }

        // 🔴 2026-09-02 短码索引（根治「查询短码卡半天」）：
        //   过去短码只写在 Gist 的 description 里，查询只能翻 GET /gists 列表（每页 100、最多 5 页、
        //   单次 15s 超时 → 最坏 75 秒；且 Gist 总数超 500 的老分享根本查不到）。
        //   现复用「总表 Gist」新建独立文件 share_index.json —— 与 room_index.json / alliance_index.json
        //   共存于同一 Gist（PATCH 仅改本文件，不破坏其它文件，盟战系统已是同款范式）。
        //   效果：查询从「翻箱倒柜」变成「查目录」1 次请求命中；且纳入总表统一的备份/清理/诊断。
        const SHARE_INDEX_GIST_ID = (window.TFJL_MASTER_GIST_ID) || 'a32a0628bd9275f3a4922cd12cf298c9';
        const SHARE_INDEX_FILE = 'share_index.json';
        const SHARE_INDEX_TTL = 5 * 60 * 1000;            // 内存缓存 5 分钟
        const SHARE_CACHE_KEY = 'tfjl_share_idx_v1';      // 本地持久化缓存键（混淆存储）
        const SHARE_INDEX_REFRESH_MS = 4 * 3600 * 1000;   // 本地缓存超过 4 小时 → 后台静默更新
        let _shareIndexCache = null;

        // 🔴 本地缓存做轻量混淆（XOR + base64）：只防「打开 localStorage 一眼看穿别人的分享短码/地址」。
        //   前端代码跑在用户机器上，做不到真正的加密，别用它存密钥级信息（索引里也不存密码/内容）。
        function _shareCacheObf(str) {
            const k = 'TFJL-SHARE-IDX-2026';
            let out = '';
            for (let i = 0; i < str.length; i++) out += String.fromCharCode(str.charCodeAt(i) ^ k.charCodeAt(i % k.length));
            try { return btoa(unescape(encodeURIComponent(out))); } catch (e) { return ''; }
        }
        function _shareCacheDeobf(b64) {
            try {
                const out = decodeURIComponent(escape(atob(b64)));
                const k = 'TFJL-SHARE-IDX-2026';
                let s = '';
                for (let i = 0; i < out.length; i++) s += String.fromCharCode(out.charCodeAt(i) ^ k.charCodeAt(i % k.length));
                return s;
            } catch (e) { return ''; }
        }
        function _shareCacheRead() {
            try {
                const raw = localStorage.getItem(SHARE_CACHE_KEY);
                if (!raw) return null;
                const obj = JSON.parse(_shareCacheDeobf(raw));
                return (obj && obj.data) ? { data: obj.data, ts: obj.ts || 0 } : null;
            } catch (e) { return null; }
        }
        function _shareCacheWrite(data) {
            try { localStorage.setItem(SHARE_CACHE_KEY, _shareCacheObf(JSON.stringify({ data: data, ts: Date.now() }))); } catch (e) {}
        }

        // 从云端拉最新索引 → 写内存 + 写本地缓存
        async function _shareIndexRefresh() {
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(function () { ctrl.abort(); }, 20000);
                let res;
                try {
                    res = await fetch('https://api.github.com/gists/' + encodeURIComponent(SHARE_INDEX_GIST_ID), {
                        headers: _lineupGistHeaders(), signal: ctrl.signal
                    });
                } finally { clearTimeout(timer); }
                if (!res || !res.ok) throw new Error('读取分享索引失败 (' + (res && res.status) + ')');
                const g = await res.json();
                const f = g && g.files && g.files[SHARE_INDEX_FILE];
                let data = {};
                if (f && f.content && !f.truncated) {
                    try { data = JSON.parse(f.content) || {}; } catch (e) { data = {}; }
                } else if (f && f.raw_url) {
                    // 索引超 1MB 内联上限时走 raw 取全量（与 project.json 同款兜底）
                    const raw = await fetch(f.raw_url).then(function (r) { return r.ok ? r.text() : null; }).catch(function () { return null; });
                    if (raw) { try { data = JSON.parse(raw) || {}; } catch (e) {} }
                }
                _shareIndexCache = { data: data, ts: Date.now() };
                _shareCacheWrite(data);
                return data;
            } catch (e) {
                const local = _shareCacheRead();
                return (local && local.data) || (_shareIndexCache && _shareIndexCache.data) || {};
            }
        }

        // 读索引：内存 → 本地缓存（命中立即返回，陈旧则后台刷新）→ 云端
        // （DNS 缓存思路：先拿本地的应答，同时后台把新的取回来，查询永不被更新阻塞）
        async function _shareIndexLoad(force) {
            if (!force && _shareIndexCache && (Date.now() - _shareIndexCache.ts) < SHARE_INDEX_TTL) return _shareIndexCache.data;
            if (!force) {
                const local = _shareCacheRead();
                if (local && local.data) {
                    _shareIndexCache = { data: local.data, ts: local.ts };
                    if (Date.now() - local.ts > SHARE_INDEX_REFRESH_MS) setTimeout(function () { _shareIndexRefresh(); }, 50);
                    return local.data;
                }
            }
            return await _shareIndexRefresh();
        }

        // 启动 6 秒后 + 每 4 小时：后台静默更新本地缓存，让查询长期接近「本地命中」
        async function _shareIndexAutoRefresh() {
            try {
                const local = _shareCacheRead();
                if (local && (Date.now() - local.ts) < SHARE_INDEX_REFRESH_MS) return;
                await _shareIndexRefresh();
            } catch (e) {}
        }
        setTimeout(function () { _shareIndexAutoRefresh(); }, 6000);
        setInterval(function () { _shareIndexAutoRefresh(); }, SHARE_INDEX_REFRESH_MS);

        // 写索引：读-改-写 + 3 次重试（多人同时分享时 PATCH 可能互相覆盖）；顺带剔除过期 30 天以上的条目控制体积
        async function _shareIndexPut(code, entry) {
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const data = await _shareIndexLoad(true);
                    data[code] = entry;
                    const now = Date.now();
                    Object.keys(data).forEach(function (k) {
                        const it = data[k];
                        if (it && it.exp && it.exp < now - 30 * 86400000) delete data[k];
                    });
                    const files = {};
                    files[SHARE_INDEX_FILE] = { content: JSON.stringify(data) };
                    const ctrl = new AbortController();
                    const timer = setTimeout(function () { ctrl.abort(); }, 20000);
                    let res;
                    try {
                        res = await fetch('https://api.github.com/gists/' + encodeURIComponent(SHARE_INDEX_GIST_ID), {
                            method: 'PATCH',
                            headers: Object.assign({ 'Content-Type': 'application/json' }, _lineupGistHeaders()),
                            signal: ctrl.signal,
                            body: JSON.stringify({ files: files })
                        });
                    } finally { clearTimeout(timer); }
                    if (res && res.ok) {
                        _shareIndexCache = { data: data, ts: Date.now() };
                        _shareCacheWrite(data);
                        return true;
                    }
                } catch (e) { /* 继续重试 */ }
                await new Promise(function (r) { setTimeout(r, 400 * (attempt + 1)); });
            }
            return false;
        }

        // 8 位短码 → exportData：① 查索引目录（快）② 未命中才翻 /gists 列表（兼容老分享，命中后回写索引自愈）
        async function _projShareFetchByCode(code) {
            code = String(code || '').trim();
            if (!code) throw new Error('短码为空');
            // ① 快路径：查总表 Gist 的 share_index.json（1 次请求命中，多老的分享都能查到）
            try {
                const idx = await _shareIndexLoad();
                const hit = idx && idx[code];
                if (hit && hit.id) {
                    // 管理员删除过的分享：直接判失效。保留 del 记录（而非从索引移除）正是为了
                    // 让它命中索引后立刻报错，不会退化成翻页、把已删的分享又翻出来。
                    if (hit.del) throw new Error('⏰ 这份分享已被移除或已过期，请联系分享者重新分享');
                    if (hit.exp && Date.now() > hit.exp) throw new Error('⏰ 这份项目分享已过期，请联系分享者重新分享');
                    return await _projShareFetchById(hit.id);
                }
            } catch (e) {
                // 「已过期」是索引给出的明确结论，不必再翻页空等几十秒
                if (e && /已过期/.test(String((e && e.message) || ''))) throw e;
            }
            // ② 慢路径（索引建立前的老分享）：翻页匹配 description；命中后回写索引，下次即快路径
            if (typeof showToast === 'function') showToast('⏳ 短码不在索引中（较早的分享），正在翻页查找…', 'info');
            const marker = 'TFJL项目 ' + code + ' ';
            for (let page = 1; page <= 5; page++) {
                const ctrl = new AbortController();
                const timer = setTimeout(function () { ctrl.abort(); }, 15000);
                let res;
                try {
                    res = await fetch('https://api.github.com/gists?per_page=100&page=' + page, {
                        headers: _lineupGistHeaders(), signal: ctrl.signal
                    });
                } finally { clearTimeout(timer); }
                if (!res.ok) throw new Error('查询项目分享失败 (' + res.status + ')');
                const list = await res.json();
                if (!Array.isArray(list) || !list.length) break;
                const hit = list.find(function (g) { return g && typeof g.description === 'string' && g.description.indexOf(marker) === 0; });
                if (hit && hit.id) {
                    _shareIndexPut(code, { id: hit.id, ts: Date.now(), legacy: 1 }).catch(function () {});
                    return await _projShareFetchById(hit.id);
                }
                if (list.length < 100) break;
            }
            throw new Error('没有找到短码 ' + code + ' 的项目分享（可能已删除或输错了）');
        }

        // ==================== 管理员：分享管理（查看全部 / 删除） ====================
        // 索引条目字段：{ id: 项目Gist, n: 项目名, by: 分享者, exp: 过期时间戳(0=永久), ts: 分享时间, del: 1=已删除 }
        // 索引只存「地址 + 元信息」，不含任何项目内容和密码，管理员看到的是分享台账而非用户数据本身。
        async function adminLoadShareManager() {
            const box = document.getElementById('adminShareManagerBody');
            if (!box) return;
            box.innerHTML = '<div style="color:rgba(255,255,255,0.5);font-size:0.8rem;">⏳ 正在读取分享索引…</div>';
            let idx = {};
            try { idx = await _shareIndexLoad(true); } catch (e) {
                box.innerHTML = '<div style="color:#ff8a80;font-size:0.8rem;">❌ 读取失败：' + ((e && e.message) || e) + '</div>';
                return;
            }
            const now = Date.now();
            const codes = Object.keys(idx || {});
            if (!codes.length) {
                box.innerHTML = '<div style="color:rgba(255,255,255,0.5);font-size:0.8rem;">暂无分享记录（之后新分享会自动登记到这里）</div>';
                return;
            }
            let alive = 0, expired = 0, deleted = 0;
            const fmt = function (t) {
                if (!t) return '—';
                try {
                    const d = new Date(t);
                    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
                } catch (e) { return '—'; }
            };
            const rows = codes.map(function (code) {
                const it = idx[code] || {};
                const isDel = !!it.del;
                const isExp = !isDel && it.exp && now > it.exp;
                if (isDel) deleted++; else if (isExp) expired++; else alive++;
                // 🔴 2026-09-10：已软删除的条目默认隐藏（避免「删了还在」的观感），勾选「显示已删除」才出现
                if (isDel && !(window.__shareShowDel)) return '';
                const st = isDel ? '<span style="color:#ff8a80;">已删除</span>'
                    : (isExp ? '<span style="color:#ffb74d;">已过期</span>' : '<span style="color:#81c784;">有效</span>');
                const name = String(it.n || '').replace(/</g, '&lt;') || '（未命名）';
                const by = String(it.by || '').replace(/</g, '&lt;') || '匿名';
                // 已删除条目：提供「彻底移除」按钮（从索引删除审计记录，远程 Gist 若还在一并删）；其余提供「删除」
                const delBtn = isDel
                    ? '<button onclick="adminHardRemoveShare(\'' + code + '\')" style="background:rgba(120,120,140,0.18);color:#cfd8dc;border:1px solid rgba(120,120,140,0.4);border-radius:6px;padding:3px 9px;cursor:pointer;font-size:0.72rem;">🧹 彻底移除</button>'
                    : '<button onclick="adminDeleteShare(\'' + code + '\')" style="background:rgba(244,67,54,0.15);color:#ff8a80;border:1px solid rgba(244,67,54,0.35);border-radius:6px;padding:3px 9px;cursor:pointer;font-size:0.72rem;">🗑 删除</button>';
                return '<div style="display:flex;align-items:center;gap:8px;padding:7px 9px;background:rgba(255,255,255,0.04);border-radius:7px;margin-bottom:5px;font-size:0.76rem;flex-wrap:wrap;">'
                    + '<span style="color:#ffd700;font-family:Consolas,monospace;font-weight:bold;letter-spacing:1px;">' + code + '</span>'
                    + '<span style="color:#fff;flex:1;min-width:100px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + name + '</span>'
                    + '<span style="color:rgba(255,255,255,0.6);">👤 ' + by + '</span>'
                    + '<span style="color:rgba(255,255,255,0.45);">分享 ' + fmt(it.ts) + '</span>'
                    + '<span style="color:rgba(255,255,255,0.45);">⏰ ' + (it.exp ? fmt(it.exp) : '永久') + '</span>'
                    + st
                    + delBtn
                    + '</div>';
            }).join('');
            box.innerHTML =
                '<div style="color:rgba(255,255,255,0.6);font-size:0.75rem;margin-bottom:8px;line-height:1.6;">'
                + '共 ' + codes.length + ' 条 · 有效 <b style="color:#81c784;">' + alive + '</b> · 过期 <b style="color:#ffb74d;">' + expired + '</b> · 已删除 <b style="color:#ff8a80;">' + deleted + '</b>'
                + (deleted ? ' <label style="margin-left:6px;cursor:pointer;color:rgba(255,255,255,0.7);"><input type="checkbox" ' + (window.__shareShowDel ? 'checked ' : '') + 'onchange="window.__shareShowDel=this.checked;adminLoadShareManager();"> 显示已删除</label>' : '')
                + '<br>'
                + '<span style="color:rgba(255,255,255,0.35);">索引只存短码/项目名/分享者/时间/地址，不含项目内容与密码；删除后对方拉取直接提示「已失效」。</span>'
                + '</div>' + rows;
        }
        window.adminLoadShareManager = adminLoadShareManager;

        // ==================== 删除联动（2026-09-10）====================
        // 需求：一边删除 → 两边都清；Gist 上的数据也真删；本机卡片在下次打开时自动消失。

        // ① 彻底删除远程分享：删承载内容的 Gist + 从 share_index.json 移除条目（不再是软删除标记）
        async function _shareHardDelete(code) {
            const out = { gist: false, index: false };
            try {
                const idx = await _shareIndexLoad(true);
                const e = idx && idx[code];
                const gid = e && (e.id || e.gistId || e.g);
                if (gid) {
                    try {
                        const res = await fetch('https://api.github.com/gists/' + encodeURIComponent(gid), {
                            method: 'DELETE', headers: _lineupGistHeaders()
                        });
                        out.gist = !!(res && res.ok);
                    } catch (err) { /* 删 Gist 失败不阻断索引清理 */ }
                }
                if (idx && idx[code]) {
                    delete idx[code];
                    try {
                        const files = {};
                        files[SHARE_INDEX_FILE] = { content: JSON.stringify(idx) };
                        const res = await fetch('https://api.github.com/gists/' + encodeURIComponent(SHARE_INDEX_GIST_ID), {
                            method: 'PATCH',
                            headers: Object.assign({ 'Content-Type': 'application/json' }, _lineupGistHeaders()),
                            body: JSON.stringify({ files: files })
                        });
                        out.index = !!(res && res.ok);
                        if (out.index) { _shareIndexCache = { data: idx, ts: Date.now() }; _shareCacheWrite(idx); }
                    } catch (err) {}
                }
            } catch (err) {}
            return out;
        }

        // ② 删除本机中某短码对应的卡片（远程删了 → 本机这条也跟着清）
        async function _cardDeleteByCode(code) {
            if (!code) return 0;
            try {
                const db = await _cardDbOpen();
                if (!db) return 0;
                const all = await new Promise(function (res) {
                    try {
                        const tx = db.transaction(_CARD_STORE, 'readonly');
                        const rq = tx.objectStore(_CARD_STORE).getAll();
                        rq.onsuccess = function () { res(rq.result || []); };
                        rq.onerror = function () { res([]); };
                    } catch (e) { res([]); }
                });
                const hits = (all || []).filter(function (c) { return c && c.code === code; });
                if (!hits.length) return 0;
                await new Promise(function (res) {
                    try {
                        const tx = db.transaction(_CARD_STORE, 'readwrite');
                        const st = tx.objectStore(_CARD_STORE);
                        hits.forEach(function (c) { st.delete(c.id); });
                        tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
                    } catch (e) { res(); }
                });
                return hits.length;
            } catch (e) { return 0; }
        }

        // ③ 打开画廊时校验：云端已彻底删除/标记失效的短码 → 本机卡片自动消失
        //    （网络失败或索引拿不到时不删，避免误删本地数据）
        async function _cardPruneInvalid() {
            try {
                const cards = await _cardList();
                const coded = (cards || []).filter(function (c) { return c && c.code; });
                if (!coded.length) return 0;
                const idx = await _shareIndexLoad(true);
                if (!idx) return 0;
                const db = await _cardDbOpen();
                if (!db) return 0;
                let n = 0;
                for (let i = 0; i < coded.length; i++) {
                    const e = idx[coded[i].code];
                    if (!e || e.del === 1) {
                        await new Promise(function (res) {
                            try {
                                const tx = db.transaction(_CARD_STORE, 'readwrite');
                                tx.objectStore(_CARD_STORE).delete(coded[i].id);
                                tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
                            } catch (err) { res(); }
                        });
                        n++;
                    }
                }
                return n;
            } catch (e) { return 0; }
        }
        window._cardPruneInvalid = _cardPruneInvalid;

        // 删除分享 = 软删除（保留条目并标记 del=1）：既留下审计信息（谁分享的、何时），
        // 又保证查询命中索引即判失效，不会退化成翻页把已删分享翻出来。
        async function adminDeleteShare(code) {
            if (!code) return;
            // ① 第一次确认
            if (!window.confirm('确定删除分享「' + code + '」？\n\n删除后对方用这个短码拉取会提示「已失效」。')) return;
            // ② 第二次确认：是否连云端 Gist 数据一起彻底删除
            const hard = window.confirm(
                '是否同时彻底删除远程数据？\n\n' +
                '【确定】= 连远程一起删：\n' +
                '  · 云端 Gist 数据被彻底删除（不可恢复）\n' +
                '  · 短码从分享索引中移除\n' +
                '  · 本机保存的该卡片会同步删除\n' +
                '  · 其他人本机的该卡片，下次打开会自动消失\n\n' +
                '【取消】= 仅标记失效（保留审计记录，不删 Gist）');
            try {
                if (hard) {
                    const r = await _shareHardDelete(code);
                    if (typeof showToast === 'function') {
                        showToast((r.gist || r.index)
                            ? ('✅ 已彻底删除 ' + code + '（Gist:' + (r.gist ? '✓' : '✗') + ' 索引:' + (r.index ? '✓' : '✗') + '）')
                            : '⚠️ 远程删除失败，请重试', (r.gist || r.index) ? 'success' : 'error');
                    }
                } else {
                    const idx = await _shareIndexLoad(true);
                    if (!idx[code]) { if (typeof showToast === 'function') showToast('索引中已无该分享', 'info'); return; }
                    idx[code].del = 1;
                    idx[code].delTs = Date.now();
                    const ok = await _shareIndexPut(code, idx[code]);
                    if (typeof showToast === 'function') showToast(ok ? ('✅ 已标记失效 ' + code) : '⚠️ 删除失败，请重试', ok ? 'success' : 'error');
                }
                // 联动：本机同短码的卡片一并删除
                try {
                    const n = await _cardDeleteByCode(code);
                    if (n > 0 && typeof showToast === 'function') showToast('🗑 已同步删除本机 ' + n + ' 张对应卡片', 'success');
                } catch (e) {}
                await adminLoadShareManager();
            } catch (e) {
                if (typeof showToast === 'function') showToast('❌ 删除失败：' + ((e && e.message) || e), 'error');
            }
        }
        window.adminDeleteShare = adminDeleteShare;

        // 彻底移除「已删除」的分享条目：直接删索引里的审计记录（远程 Gist 若还在会被一并删除）。
        // 🔴 2026-09-10：解决软删除残留「删不掉」——软删除后条目无删除按钮，这里给它们一个真正清空入口。
        async function adminHardRemoveShare(code) {
            if (!code) return;
            if (!window.confirm('彻底从分享台账移除「' + code + '」？\n\n这会从索引删除该条审计记录（不可恢复）；若远程 Gist 还在将一并删除。')) return;
            try {
                const out = await _shareHardDelete(code);
                if (typeof showToast === 'function') {
                    showToast(out.index ? ('✅ 已彻底移除 ' + code) : '⚠️ 移除失败，请重试', out.index ? 'success' : 'error');
                }
                await adminLoadShareManager();
            } catch (e) {
                if (typeof showToast === 'function') showToast('❌ ' + ((e && e.message) || e), 'error');
            }
        }
        window.adminHardRemoveShare = adminHardRemoveShare;

        // 拉取到的项目 → 复用「恢复项目」同款导入弹窗（选名称+分类 → 新建/覆盖同名 → 落库不串当前项目）
        function _projShareImportBody(body) {
            if (typeof showImportCategoryDialog === 'function') {
                showImportCategoryDialog(body);
            } else {
                window.alert('✅ 项目分享拉取成功「' + ((body.project && body.project.name) || '') + '」，但导入组件未加载，请刷新页面后重试');
            }
        }

        // 📦 分享整个项目：选项窗（有效期+密码）→ 打包上传 → 短码+链接结果弹窗
        async function shareProjectViaCode(skipPrecheck) {
            if (window.__sharedProjectReadOnly) { alert('当前是共享资源（只读），不能把整个项目上传云端。请先「📥 导入到本地」后再分享。'); return; }
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('分享整个项目');
            // 🔴 分享前检测：此项目之前分享过 → 直接弹「查看卡片」，不重新打包上传（王城低配版等 9M 大项目尤其省）
            if (!skipPrecheck) {
                try {
                    let _hit = await _sharePrecheckHit();
                    if (!_hit) _hit = await _shareEnsureDemoCard(); // 内置示例无缓存→现场生成，不传 9M
                    if (_hit) { _showTakenCardModal(_hit, function () { shareProjectViaCode(true); }); return; }
                } catch (e) {}
            }
            const name = (typeof currentProjectName !== 'undefined' && currentProjectName) || '';
            if (!name) {
                if (typeof showToast === 'function') showToast('当前没有打开的项目，先创建或选择一个项目再分享', 'error');
                return;
            }
            const opts = await _lineupShareOptionsDialog({ kind: 'project' });
            if (!opts) return;
            const tip = document.createElement('div');
            tip.style.cssText = 'position:fixed;top:14px;right:14px;z-index:' + (200000 + (window.topWinZIndex || 0)) + ';background:rgba(20,20,40,0.92);border:1px solid rgba(206,147,216,0.5);color:#ce93d8;padding:8px 14px;border-radius:8px;font-size:0.82rem;box-shadow:0 4px 16px rgba(0,0,0,0.5);';
            tip.textContent = opts.pw ? '⏳ 正在加密并上传项目…' : '⏳ 正在打包上传项目…';
            document.body.appendChild(tip);
            let r;
            let pj;
            try {
                const exportData = _projShareBuildPayload();
                pj = exportData.project;
                opts.by = (function () { try { return localStorage.getItem('TFJL_UserName') || '匿名'; } catch (e) { return '匿名'; } })();
                r = await _projShareCreate(exportData, opts);
            } catch (e) {
                tip.remove();
                if (typeof showToast === 'function') showToast('❌ 生成项目分享失败：' + (e && e.message || e), 'error');
                return;
            }
            tip.remove();
            if (r.reused && typeof showToast === 'function') {
                showToast('♻️ 内容没变，已复用你 ' + _shareReuseDateText(r.ts) + ' 的分享（省一份云端空间）');
            } else if (r.updated && typeof showToast === 'function') {
                showToast('🔄 阵容有更新，已覆盖到原来的分享（短码 ' + r.code + ' 不变，之前发出去的码照样拿到新内容）');
            }
            if (r.dropped && r.dropped.length && typeof showToast === 'function') {
                showToast('⚠️ ' + r.dropped.length + ' 张参考图超过 8MB 上限未随分享带出：' + r.dropped.join('、'), 'error');
            }
            const link = PROJECT_SHARE_LINK_BASE + r.id;
            const statTxt = '阵容 ' + ((pj.myPlacedCards || []).length + (pj.teammatePlacedCards || []).length + (pj.myHandCards || []).length + (pj.teammateHandCards || []).length) + ' 张 · 脚本 ' + (pj.txtFiles || []).length + ' 个 · 参考图 ' + r.imgs + ' 张 · 记事本 ' + ((pj.notepad || '').length) + ' 字';
            const shareText = '【塔防精灵项目分享】「' + pj.name + '」（' + pj.category + '）\n' + statTxt + '\n8位短码：' + r.code + '（软件菜单「📥 从短码导入项目」输入即可导入）\n链接：' + link;

            const old = document.getElementById('projShareModal');
            if (old) old.remove();
            const modal = document.createElement('div');
            modal.id = 'projShareModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.72);z-index:' + (200000 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML =
                '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(206,147,216,0.5);border-radius:16px;padding:18px 20px;max-width:520px;width:96%;box-shadow:0 10px 40px rgba(0,0,0,0.6);">' +
                  '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
                    '<div><span style="color:#ce93d8;font-size:1.1rem;font-weight:bold;">📦 项目分享已生成</span>' +
                    '<div style="color:rgba(255,255,255,0.5);font-size:0.74rem;margin-top:2px;">' + statTxt + '</div></div>' +
                    '<span id="projShareClose" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;">×</span>' +
                  '</div>' +
                  '<div style="background:linear-gradient(135deg,rgba(206,147,216,0.14),rgba(156,39,176,0.10));border:2px solid rgba(206,147,216,0.55);border-radius:12px;padding:14px 16px;display:flex;align-items:center;gap:14px;">' +
                    '<div style="flex:1;min-width:0;">' +
                      '<div style="color:rgba(255,255,255,0.55);font-size:0.74rem;">分享短码（对方在软件菜单「📥 从短码导入项目」输入这 8 位）：</div>' +
                      '<div style="color:#ffd700;font-size:2.1rem;font-weight:bold;letter-spacing:0.22em;font-family:Consolas,monospace;text-shadow:0 0 12px rgba(255,215,0,0.35);margin-top:4px;">' + r.code + '</div>' +
                      '<div style="color:rgba(255,255,255,0.45);font-size:0.7rem;margin-top:4px;">有效期：' + (opts.days > 0 ? opts.days + ' 天后过期' : '永久有效') + (opts.pw ? ' · 🔒 已加密（对方需输入你设置的密码）' : '') + '</div>' +
                    '</div>' +
                    '<button id="projShareCopyShort" style="flex-shrink:0;background:linear-gradient(135deg,#ffd700,#ff9800);color:#1a1a2e;border:none;padding:12px 18px;border-radius:10px;cursor:pointer;font-size:0.95rem;font-weight:bold;">📋 复制短码</button>' +
                  '</div>' +
                  '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">' +
                    '<button id="projShareCopyLink" style="flex:1;min-width:140px;background:linear-gradient(135deg,#ab47bc,#6a1b9a);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">🔗 复制链接</button>' +
                    '<button id="projShareCopyAll" style="flex:1.4;min-width:140px;background:linear-gradient(135deg,#26a69a,#00796b);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;">📋 复制分享文案</button>' +
                    '<button id="projShareViewHome" style="flex:1;min-width:140px;background:linear-gradient(135deg,#5c6bc0,#283593);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-size:0.9rem;font-weight:bold;" title="打开我的贡献主页，查看/分享我所有作品">🏠 查看我的主页</button>' +
                  '</div>' +
                  '<div style="margin-top:10px;background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:8px 10px;">' +
                    '<div style="color:rgba(255,255,255,0.45);font-size:0.72rem;margin-bottom:4px;">分享链接（微信/QQ 点开自动弹导入，需在装了本软件的电脑上打开）：</div>' +
                    '<textarea id="projShareLinkTa" readonly style="width:100%;box-sizing:border-box;height:44px;background:rgba(0,0,0,0.35);color:#cfd8dc;border:1px solid rgba(255,255,255,0.15);border-radius:6px;padding:6px 8px;font-size:0.72rem;font-family:Consolas,monospace;resize:none;"></textarea>' +
                  '</div>' +
                '</div>';
            document.body.appendChild(modal);
            modal.querySelector('#projShareLinkTa').value = link;
            const close = function () { modal.remove(); };
            modal.querySelector('#projShareClose').onclick = close;
            modal.onclick = function (e) { if (e.target === modal) close(); };
            const copyText = async function (text, okMsg) {
                try {
                    await navigator.clipboard.writeText(text);
                    if (typeof showToast === 'function') showToast(okMsg, 'success');
                } catch (e) {
                    try {
                        const ta = document.createElement('textarea');
                        ta.value = text; document.body.appendChild(ta); ta.select();
                        document.execCommand('copy'); ta.remove();
                        if (typeof showToast === 'function') showToast(okMsg, 'success');
                    } catch (e2) {
                        if (typeof showToast === 'function') showToast('❌ 复制失败，请手动从文本框复制', 'error');
                    }
                }
            };
            modal.querySelector('#projShareCopyShort').onclick = function () { copyText(r.code, '📋 短码 ' + r.code + ' 已复制：发给对方，在软件「从短码导入项目」输入即可'); };
            modal.querySelector('#projShareCopyLink').onclick = function () { copyText(link, '🔗 项目分享链接已复制：对方点开会自动弹导入'); };
            modal.querySelector('#projShareCopyAll').onclick = function () { copyText(shareText, '📋 分享文案已复制（短码+链接+项目信息）'); };
            // 🏠 查看我的主页：关闭分享弹窗，打开当前用户贡献主页
            const projViewHomeBtn = modal.querySelector('#projShareViewHome');
            if (projViewHomeBtn) projViewHomeBtn.onclick = function () {
                const myNick = (function () { try { return localStorage.getItem('TFJL_UserName') || ''; } catch (e) { return ''; } })();
                if (!myNick) { if (typeof showToast === 'function') showToast('请先设置昵称再查看主页', 'info'); return; }
                close();
                if (typeof openContributionCard === 'function') openContributionCard(encodeURIComponent(myNick));
                else if (window.openContributionCard) window.openContributionCard(encodeURIComponent(myNick));
            };
            const linkTa = modal.querySelector('#projShareLinkTa');
            if (linkTa) linkTa.onclick = function () { linkTa.select(); };

            // 需求墙同步（选项窗开关，默认开）：与阵容分享同款，密码保护时同密码加密上墙
            if (opts.wall && typeof shareProjectToWall === 'function') {
                Promise.resolve(shareProjectToWall({ auto: true, days: opts.days, pw: opts.pw, cat: opts.cat })).then(function (ok) {
                    if (ok && typeof showToast === 'function') showToast('📢 已同步到需求墙（整个项目，大家可浏览/导入）', 'success');
                }).catch(function (e) { console.warn('[需求墙同步] 失败:', e); });
            }
        }

        // 📥 从短码导入项目：输入 8 位短码 / #pg= 链接 → 拉取 → 恢复项目同款导入（选名称+分类）
        function importProjectViaCode(prefillCode) {
            if (typeof window.__recordFeatureUse === 'function') window.__recordFeatureUse('从短码导入项目');
            const old = document.getElementById('projImportModal');
            if (old) old.remove();
            const modal = document.createElement('div');
            modal.id = 'projImportModal';
            modal.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.72);z-index:' + (200000 + (window.topWinZIndex || 0)) + ';display:flex;align-items:center;justify-content:center;padding:16px;';
            modal.innerHTML =
                '<div style="background:linear-gradient(135deg,#1a1a2e,#16213e);border:2px solid rgba(206,147,216,0.45);border-radius:16px;padding:18px 20px;max-width:520px;width:96%;box-shadow:0 10px 40px rgba(0,0,0,0.6);">' +
                  '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
                    '<span style="color:#ce93d8;font-size:1.05rem;font-weight:bold;">📥 从短码导入项目</span>' +
                    '<span id="projImportClose" style="cursor:pointer;color:rgba(255,255,255,0.4);font-size:1.5rem;">×</span>' +
                  '</div>' +
                  '<div style="color:rgba(255,255,255,0.55);font-size:0.78rem;margin-bottom:10px;line-height:1.5;">输入对方分享的 8 位<b style="color:#ffd700;">项目短码</b>，或粘贴含 <b style="color:#ffd700;">#pg=</b> 的分享链接。导入的是<b style="color:#ffd54f;">完整项目</b>（阵容+脚本+记事本+参考图），下一步可自选<b style="color:#ffd54f;">项目名称和分类</b>，<b>不会覆盖你当前打开的项目</b>。</div>' +
                  '<input id="projImportTa" type="text" placeholder="8 位短码，如 Ab3dEf9g（#pg= 链接也可直接粘贴）" style="width:100%;box-sizing:border-box;height:44px;background:rgba(0,0,0,0.35);color:#fff;border:1px solid rgba(255,255,255,0.2);border-radius:8px;padding:10px;font-size:0.95rem;font-family:Consolas,monospace;">' +
                  '<div id="projImportInfo" style="color:rgba(255,255,255,0.5);font-size:0.72rem;margin-top:6px;min-height:1em;"></div>' +
                  '<div style="display:flex;gap:10px;margin-top:12px;">' +
                    '<button id="projImportCancel" style="flex:1;background:rgba(255,255,255,0.08);color:#fff;border:1px solid rgba(255,255,255,0.2);padding:10px;border-radius:8px;cursor:pointer;">取消</button>' +
                    '<button id="projImportOk" style="flex:1.6;background:linear-gradient(135deg,#ab47bc,#6a1b9a);color:#fff;border:none;padding:10px;border-radius:8px;cursor:pointer;font-weight:bold;">✅ 拉取项目</button>' +
                  '</div>' +
                '</div>';
            document.body.appendChild(modal);
            const ta = modal.querySelector('#projImportTa');
            const info = modal.querySelector('#projImportInfo');
            if (prefillCode) ta.value = prefillCode;
            const close = function () { modal.remove(); };
            modal.querySelector('#projImportClose').onclick = close;
            modal.querySelector('#projImportCancel').onclick = close;
            modal.onclick = function (e) { if (e.target === modal) close(); };
            ta.addEventListener('keydown', function (e) { if (e.key === 'Enter') modal.querySelector('#projImportOk').click(); });
            modal.querySelector('#projImportOk').onclick = async function () {
                const raw = (ta.value || '').trim();
                if (!raw) { info.style.color = '#ff8a80'; info.textContent = '❌ 请先输入 8 位短码或分享链接'; return; }
                const mPg = /(?:^|[&#])pg=([A-Za-z0-9_-]+)/.exec(raw);
                if (!mPg && !/^[A-Za-z0-9]{6,10}$/.test(raw)) { info.style.color = '#ff8a80'; info.textContent = '❌ 只支持 8 位项目短码或含 #pg= 的分享链接'; return; }
                info.style.color = '#ffd54f';
                info.textContent = mPg ? '⏳ 正在拉取分享的项目…' : '⏳ 正在查询短码 ' + raw + ' …';
                let body;
                try {
                    body = mPg ? await _projShareFetchById(mPg[1]) : await _projShareFetchByCode(raw);
                } catch (e) {
                    if (e && e.cancelled) { info.style.color = 'rgba(255,255,255,0.5)'; info.textContent = '已取消'; return; }
                    info.style.color = '#ff8a80';
                    info.textContent = '❌ ' + (e && e.message || e);
                    return;
                }
                close();
                const p = body.project || {};
                if (typeof showToast === 'function') showToast('✅ 已拉取项目「' + (p.name || '') + '」，选择名称和分类后导入', 'success');
                _projShareImportBody(body);
            };
            setTimeout(function () { try { ta.focus(); } catch (e) {} }, 60);
        }

        window.shareProjectViaCode = shareProjectViaCode;
        window.importProjectViaCode = importProjectViaCode;
