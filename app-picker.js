
        // ==================== 速选器 QuickPicker（通用选择器 · 内部函数名 openGenericPicker，请勿改名）====================
        // 汉字→拼音首字母紧凑字典（塔防精灵全部卡名用字，457字全覆盖，由 scripts 生成校验）
        window._hanziPyMap = null;
        window.hanziInitials = function(str) {
            if (!window._hanziPyMap) {
                const _d = "亡w将j傀k光g精j灵l冰b弓g法f骑q鸟n凤f凰h刀d客k刺c剑j后h羿y咕g咬y人r娃w土t圣s地d大d树s天t使s女n妖y王w孤g星x宝b库k射s线x小x丑c炮p野y鹿l工g匠j巫w医y幻h幽y彩c影y恶e匪f魔m悟w空k战z斧f暗a木m松s鼠s死s神s毒d水s沙s皇h海h潜q艇t火h枪q炎y炸z弹d爱a狂k龙l猫m咪m电d石s头t龛k祭j司s绿l船c长z萌m萨s满m葵k虎h蛇s蜘z蛛z谜m云y邪x酋q钟z馗k钢g鬃z铁t闪s阿a翼y雷l霸b领l主z风f飞f机j骨g魂h魇y鱼y鲛j拳q龟g相x融r合h番f僧s李l公g榴l姐j扇s蜈w蚣g左z慈c传c国g玉y玺x葫h芦l狮s令l牌p雪x莲l暴b诞d郎l寒h真z气q陨y陆l五w教j周z瑜y怪g杰j竖s白b育y娅y太t平p乐l仙x华h夫f佗t老l爷y少s林l掌z门m深s异y兽s宋s江j虚x触c须x关g羽y武w创c世s泰t坦t孙s权q无w士s月y财c阀f美m猴h齐q至z尊z戚q秦q氏s清q扬y晶j娘n子z潘p金j任r盈y如r烟y和h伊y玄x刚g冢z侏z儒r峰f塔t日r晷g川c谱p花h师s提t督d官g貂d蝉c秋q香x沈s璧b君j十s三s姨y万w甜t心x七q仪y琳l紫z霞x蟠p桃t千q年n包b婆p疗l甲j柴c进j衡h山s豚t夏x孔k明m灯d铃l铛d二e卢l俊j义y上s知z钱q楼l马m虹h黄h鸿h之z吕l布b萧x一y许x仕s卷j帘l兔t粉f色s南n瓜g节j指z名m谛d听t杨y志z叶y城c潮c汐x刘l备b有y为w青q西x庆q巨j鲨s号h微w型x狐h冲c谢x晓x张z吼h能n尚s方f霜s向x燕y永y恒h黑h旋x奥a特t曼m艾a斯s唐t豪h银y河h招z春c戴d宗z烈l焰y状z元y猎l手s对d穿c肠c冥m奶n藏c诸z葛g亮l鸦y莫m再z嫦c娥e东d不b败b乔q丝s娜n罗l刹c夺d命m书s生s吹c蝎x牛n智z多d吴w用y蓬p帅s镜j缺q嵩s祝z枝z冬d呼h延y灼z讲j菩p祖z隐y身s哪n吒z科k学x家j符f咒z赛s文w常c威w寻x欢h的d伯b典d狱y鬼g荣r徽h还h丹d曹c操g高g俅q豹b绝j盒h甘g宁n梁l宽k田t儿e顺s碧b蓝l岳y珊s脚j鲁l广g帝d角j宫g象x";
                const _m = {};
                for (let _i = 0; _i < _d.length; _i += 2) _m[_d[_i]] = _d[_i + 1];
                window._hanziPyMap = _m;
            }
            let _o = '';
            const _s = (str == null ? '' : String(str));
            for (const _c of _s) { if (window._hanziPyMap[_c]) _o += window._hanziPyMap[_c]; }
            return _o;
        };
        // ===================== 速选器 QuickPicker（openGenericPicker）=====================
        // 统一的「首字母 / 关键字搜索」浮层选择器，被所有 选卡 / 选英雄 / 选融合卡 / OCR 修正 场景复用。
        // 搜索：基于 window.hanziInitials（汉字→拼音首字母）做简拼匹配（sl→水灵）+ 关键字子串匹配。
        // 调用：window.openGenericPicker(opts)
        //   opts.items     : [{ value, label, py?, style?, current?, profession?, favorite? }, ...]  py=拼音首字母(供搜索)
        //   opts.title     : 标题
        //   opts.searchPlaceholder : 搜索框占位符
        //   opts.onPick    : (value, item) => void  点击某项的回调
        //   opts.multi     : true 多选模式（手牌选卡上阵，配合 columns）
        //   opts.align     : 'center' | 'left' | 'right'  浮层对齐
        //   opts.floating  : true 悬浮窗（无背景 / 可拖拽缩放 / 多实例并存），配 opts.floatKey 记忆位置（存 localStorage tfjl_floatrect_<key>）
        //   opts.wide / overlayWidth / columns / noBackdrop / overlayId / parent / floatWidth : 外观与挂载控制
        //   opts.learn     : true(默认) 开启「高频优先(学习)」——自动记录常选卡并置顶(收藏 favorite 永远最前)
        //   opts.learnKey  : 学习分组键(默认取 title)；不同场景用不同 key 隔离高频统计
        // 复用点：① 减伤计算·选英雄卡  ② 融合卡变体菜单  ③ 手牌·选卡上阵(我的/队友)  ④ OCR 修正英雄
        // 通用筛选器：居中浮层 + 搜索框（关键字 / 首字母）+ 列表，点击回调 onPick(value, item)
        function openGenericPicker(opts) {
            opts = opts || {};
            const items = opts.items || [];
            const title = opts.title || '请选择';
            const placeholder = opts.searchPlaceholder || '🔍 输入关键字或首字母';
            const onPick = opts.onPick || function() {};
            // —— 高频优先（"学习"）：自动记录常选的卡，下次打开时置顶；favorite 收藏永远最前 ——
            const learn = opts.learn !== false; // 默认开启；个别场景可传 learn:false 关闭
            const _learnKey = 'tfjl_picker_freq_v1::' + (opts.learnKey || title || 'generic');
            function _loadFreq() { try { return JSON.parse(localStorage.getItem(_learnKey) || '{}') || {}; } catch (e) { return {}; } }
            function _bumpFreq(value) { if (!learn || !value) return; try { const f = _loadFreq(); f[value] = Math.min(9999, (f[value] || 0) + 1); localStorage.setItem(_learnKey, JSON.stringify(f)); } catch (e) {} }
            const _freq = learn ? _loadFreq() : {};
            function _sortItems(arr) {
                if (!learn) return arr;
                return arr.map(function(it, i) { return { it: it, i: i }; }).sort(function(a, b) {
                    const fa = a.it.favorite ? 1e9 : (_freq[a.it.value] || 0);
                    const fb = b.it.favorite ? 1e9 : (_freq[b.it.value] || 0);
                    if (fb !== fa) return fb - fa; // 收藏/高频在前
                    return a.i - b.i;             // 同频保持原序（稳定排序）
                }).map(function(x) { return x.it; });
            }
            const multi = !!opts.multi; // 卡片多选模式
            const wide = !!opts.wide;
            // 多列密度：'2'|'3'|'4'。手牌多选默认 2 列（选多职业卡片变多也不拥挤）；皮肤等单选走自适应
            const cols = opts.columns || (multi ? '4' : 'auto');
            // 浮层宽度：默认 420；手牌多选 4 列用窄框（两行布局不裁切）
            const overlayWidth = opts.overlayWidth || (wide ? 'min(860px,96vw)' : (multi ? 'min(440px,92vw)' : 'min(420px,92vw)'));
            const align = opts.align || 'center'; // center | left | right —— 手牌选择器靠左/靠右弹出
            const floating = !!opts.floating; // 悬浮窗模式：无全屏背景，可拖拽/缩放，多个可并存
            const floatWidth = opts.floatWidth || 'min(300px,82vw)'; // 悬浮窗默认小框
            const noBackdrop = !!opts.noBackdrop;
            // 不同手牌的 picker 给独立 id，避免「点另一个放大镜先点的消失」（未指定时用单次随机后缀）
            const overlayId = opts.overlayId || ('tfjlGenericPicker_' + Date.now() + '_' + Math.floor(Math.random() * 1e6));
            // 同 id 仍然先 remove 旧实例（更新式打开）；但手牌侧放大镜各自生成独立 id 故可并存
            const old = document.getElementById(overlayId);
            if (old && opts.overlayId) old.remove();
            // 职业分类集合（多选 toggle）；有收藏卡则追加「收藏」
            const profSet = new Set();
            let hasFav = false;
            items.forEach(function(it) { if (it.profession) profSet.add(it.profession); if (it.favorite) hasFav = true; });
            const profs = Array.from(profSet);
            const overlay = document.createElement('div');
            overlay.id = overlayId;
            // 双侧并排的子 picker 嵌到父容器：parent/noBackdrop 决定样式
            const parent = opts.parent || document.body;
            const box = document.createElement('div');
            if (floating) {
                // 悬浮窗：透明全屏容器不挡页面操作；box 固定定位在左/右侧，可拖拽、可缩放
                overlay.style.cssText = 'position:fixed;inset:0;z-index:100015;pointer-events:none;';
                const fLeft = (align === 'right') ? 'auto' : '12px';
                const fRight = (align === 'right') ? '12px' : 'auto';
                box.style.cssText = 'position:fixed;top:88px;left:' + fLeft + ';right:' + fRight + ';width:' + floatWidth + ';height:360px;pointer-events:auto;background:rgba(28,30,40,0.98);border:1px solid rgba(255,215,0,0.4);border-radius:12px;padding:14px;box-shadow:0 8px 32px rgba(0,0,0,0.6);display:flex;flex-direction:column;box-sizing:border-box;';
                // 记忆上次位置/大小：恢复时改 left 定位
                const _fkey = (typeof opts.floatKey === 'string' && opts.floatKey) ? opts.floatKey : ('gen_' + (title || ''));
                try {
                    const _sr = JSON.parse(localStorage.getItem('tfjl_floatrect_' + _fkey) || 'null');
                    if (_sr) {
                        if (_sr.left) { box.style.left = _sr.left; box.style.right = 'auto'; }
                        if (_sr.top) box.style.top = _sr.top;
                        if (_sr.width) box.style.width = _sr.width + 'px';
                        if (_sr.height) box.style.height = _sr.height + 'px';
                    }
                } catch (e) {}
                box._saveFloatRect = function() {
                    try {
                        const r = { width: box.offsetWidth, height: box.offsetHeight };
                        if (box.style.left && box.style.left !== 'auto') r.left = box.style.left;
                        if (box.style.top) r.top = box.style.top;
                        localStorage.setItem('tfjl_floatrect_' + _fkey, JSON.stringify(r));
                    } catch (e) {}
                };
            } else if (noBackdrop) {
                overlay.style.cssText = 'display:flex;align-items:stretch;justify-content:center;min-height:0;width:100%;height:100%;';
                box.style.cssText = 'width:100%;height:100%;background:rgba(28,30,40,0.98);border:1px solid rgba(255,215,0,0.4);border-radius:10px;padding:12px;box-shadow:none;display:flex;flex-direction:column;box-sizing:border-box;';
            } else {
                const justifyContent = (align === 'left') ? 'flex-start' : (align === 'right') ? 'flex-end' : 'center';
                const padX = (align === 'left') ? '2vw' : (align === 'right') ? '2vw' : '0';
                overlay.style.cssText = 'position:fixed;inset:0;z-index:100010;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:' + justifyContent + ';padding-left:' + (align === 'left' ? padX : '0') + ';padding-right:' + (align === 'right' ? padX : '0') + ';box-sizing:border-box;';
                box.style.cssText = 'width:' + overlayWidth + ';height:min(72vh,560px);background:rgba(28,30,40,0.98);border:1px solid rgba(255,215,0,0.4);border-radius:12px;padding:14px;box-shadow:0 8px 32px rgba(0,0,0,0.6);display:flex;flex-direction:column;';
            }
            overlay.appendChild(box);
            const head = document.createElement('div');
            head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';
            const hEl = document.createElement('div');
            hEl.textContent = title;
            hEl.style.cssText = 'font-size:0.95rem;font-weight:600;color:#ffd54f;';
            const closeBtn = document.createElement('button');
            closeBtn.textContent = '✕';
            closeBtn.style.cssText = 'background:none;border:none;color:#fff;font-size:1.1rem;cursor:pointer;opacity:0.7;';
            closeBtn.onclick = function() { overlay.remove(); };
            head.appendChild(hEl); head.appendChild(closeBtn);
            box.appendChild(head);
            // 悬浮窗：拖拽（标题栏）+ 缩放（右下角手柄）
            if (floating) {
                head.style.cursor = 'move';
                let drag = null;
                head.addEventListener('mousedown', function(e) {
                    if (e.target === closeBtn) return; // 点关闭不触发拖拽
                    drag = { x: e.clientX, y: e.clientY, l: box.offsetLeft, t: box.offsetTop };
                    e.preventDefault();
                });
                document.addEventListener('mousemove', function(e) {
                    if (!drag) return;
                    const nx = Math.max(0, Math.min(window.innerWidth - box.offsetWidth, drag.l + (e.clientX - drag.x)));
                    const ny = Math.max(0, Math.min(window.innerHeight - 40, drag.t + (e.clientY - drag.y)));
                    box.style.left = nx + 'px';
                    box.style.top = ny + 'px';
                    box.style.right = 'auto'; // 拖拽后转 left 定位
                });
                document.addEventListener('mouseup', function() { drag = null; if (box._saveFloatRect) box._saveFloatRect(); });
                const rz = document.createElement('div');
                rz.title = '拖拽缩放';
                rz.style.cssText = 'position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;background:linear-gradient(135deg,transparent 45%,rgba(255,255,255,0.45) 45%,rgba(255,255,255,0.45) 55%,transparent 55%,transparent 70%,rgba(255,255,255,0.45) 70%,rgba(255,255,255,0.45) 80%,transparent 80%);';
                box.appendChild(rz);
                let rsize = null;
                rz.addEventListener('mousedown', function(e) {
                    rsize = { x: e.clientX, y: e.clientY, w: box.offsetWidth, h: box.offsetHeight };
                    e.preventDefault(); e.stopPropagation();
                });
                document.addEventListener('mousemove', function(e) {
                    if (!rsize) return;
                    box.style.width = Math.max(220, rsize.w + (e.clientX - rsize.x)) + 'px';
                    box.style.height = Math.max(160, rsize.h + (e.clientY - rsize.y)) + 'px';
                });
                document.addEventListener('mouseup', function() { rsize = null; if (box._saveFloatRect) box._saveFloatRect(); });
            }
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.placeholder = placeholder;
            inp.style.cssText = 'width:100%;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.3);color:#fff;font-size:0.85rem;box-sizing:border-box;margin-bottom:6px;';
            box.appendChild(inp);
            // 多选状态
            let selectedProf = ''; // 职业单选：''=全部, '__fav'=收藏, 其他=职业 key
            const selectedCards = new Set(); // 卡片多选（pickKey 集合）
            // 职业/收藏分类栏（单选 radio 风格：互斥切换；点同一项再点取消）
            let profBar = null;
            if (profs.length > 1 || hasFav) {
                function makeProfBtn(label, val) {
                    const b = document.createElement('button');
                    b.textContent = label;
                    b.dataset.val = val;
                    const on = (selectedProf === val);
                    b.style.cssText = 'padding:3px 10px;border-radius:12px;border:1px solid rgba(255,255,255,0.2);background:' + (on ? 'rgba(255,215,0,0.25)' : 'rgba(255,255,255,0.06)') + ';color:#fff;font-size:0.72rem;cursor:pointer;' + (on ? 'border-color:rgba(255,215,0,0.5);' : '');
                    b.onclick = function() {
                        // 单选：点同一项→回到全部；点别的→切换
                        selectedProf = (selectedProf === val) ? '' : val;
                        profBar.querySelectorAll('button').forEach(function(x) {
                            const v = x.dataset.val;
                            const active = (selectedProf === v);
                            x.style.background = active ? 'rgba(255,215,0,0.25)' : 'rgba(255,255,255,0.06)';
                            x.style.borderColor = active ? 'rgba(255,215,0,0.5)' : 'rgba(255,255,255,0.2)';
                        });
                        render(inp.value);
                    };
                    return b;
                }
                profBar = document.createElement('div');
                profBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;';
                profBar.appendChild(makeProfBtn('全部', ''));
                profs.forEach(function(p) { profBar.appendChild(makeProfBtn(window.professionToCn ? window.professionToCn(p) : p, p)); });
                if (hasFav) profBar.appendChild(makeProfBtn('⭐收藏', '__fav'));
                box.appendChild(profBar);
            }
            const list = document.createElement('div');
            if (multi) {
                // 多列密度：'2'|'3'|'4' 走固定列数；其它走自适应
                const colsCss = cols === '4' ? 'repeat(4,1fr)'
                              : cols === '3' ? 'repeat(3,1fr)'
                              : cols === '2' ? 'repeat(2,1fr)'
                              : 'repeat(auto-fill,minmax(88px,1fr))';
                list.style.cssText = 'overflow-y:auto;flex:1;min-height:0;display:grid;grid-template-columns:' + colsCss + ';gap:6px;align-content:start;padding:2px;';
            } else {
                list.style.cssText = 'overflow-y:auto;flex:1;min-height:0;';
            }
            box.appendChild(list);
            // 多选底部操作栏
            let _doneBtn = null, _infoEl = null;
            if (multi) {
                const actionBar = document.createElement('div');
                actionBar.style.cssText = 'display:flex;gap:8px;margin-top:8px;';
                const info = document.createElement('div');
                info.style.cssText = 'flex:1;align-self:center;font-size:0.8rem;color:rgba(255,255,255,0.7);';
                const done = document.createElement('button');
                done.textContent = '完成 (0)';
                done.style.cssText = 'padding:8px 16px;border:none;border-radius:8px;background:linear-gradient(135deg,#4caf50,#2e7d32);color:#fff;font-size:0.85rem;font-weight:600;cursor:pointer;';
                done.onclick = function() {
                    const vals = Array.from(selectedCards);
                    const its = items.filter(function(it) { return selectedCards.has(pickKey(it)); });
                    overlay.remove();
                    vals.forEach(function(v) { _bumpFreq(v); });
                    onPick(vals, its);
                };
                actionBar.appendChild(info); actionBar.appendChild(done);
                box.appendChild(actionBar);
                _doneBtn = done; _infoEl = info;
            }
            function pickKey(it) { return (it && it._ds && it._ds.id) ? it._ds.id : (it ? it.value : ''); }
            function render(q) {
                q = (q || '').trim().toLowerCase();
                list.innerHTML = '';
                let shown = 0;
                const _ordered = _sortItems(items);
                _ordered.forEach(function(it) {
                    const label = (it.label != null ? it.label : it.value);
                    const py = (it.py != null ? it.py : window.hanziInitials(label)).toLowerCase();
                    const hit = !q || label.toLowerCase().indexOf(q) >= 0 || py.indexOf(q) >= 0;
                    if (!hit) return;
                    if (selectedProf) {
                        if (selectedProf === '__fav') { if (!it.favorite) return; }
                        else { if (it.profession !== selectedProf) return; }
                    }
                    shown++;
                    const profCn = (it.profession && window.professionToCn) ? window.professionToCn(it.profession) : it.profession;
                    const row = document.createElement('div');
                    const key = pickKey(it);
                    const isSel = multi && selectedCards.has(key);
                    if (multi) {
                        // 两行布局：上行卡名(粗+省略), 下行职业标签(小字); 不再被一行裁切显得拥挤
                        row.style.cssText = 'padding:5px 6px;border-radius:7px;cursor:pointer;color:' + (it.current ? '#4caf50' : '#fff') + ';font-size:0.78rem;line-height:1.25;border:1px solid ' + (isSel ? 'rgba(76,175,80,0.9)' : 'rgba(255,255,255,0.12)') + ';background:' + (isSel ? 'rgba(76,175,80,0.18)' : 'rgba(255,255,255,0.04)') + ';position:relative;overflow:hidden;min-height:42px;display:flex;flex-direction:column;gap:1px;box-sizing:border-box;';
                        const nameEl = document.createElement('div');
                        nameEl.textContent = label;
                        nameEl.style.cssText = 'font-weight:600;font-size:0.82rem;text-overflow:ellipsis;overflow:hidden;white-space:nowrap;';
                        row.appendChild(nameEl);
                        const subEl = document.createElement('div');
                        const subParts = [];
                        if (profCn) subParts.push(profCn);
                        if (it.sub) subParts.push(it.sub);
                        if (it.current) subParts.push('✓');
                        subEl.textContent = subParts.join(' · ');
                        subEl.style.cssText = 'font-size:0.66rem;color:rgba(255,255,255,0.55);text-overflow:ellipsis;overflow:hidden;white-space:nowrap;';
                        row.appendChild(subEl);
                        if (isSel) { const badge = document.createElement('span'); badge.textContent = '✓'; badge.style.cssText = 'position:absolute;top:2px;right:4px;color:#81c784;font-size:0.8rem;font-weight:bold;'; row.appendChild(badge); }
                    } else {
                        row.style.cssText = 'padding:7px 10px;border-radius:7px;cursor:pointer;color:' + (it.current ? '#4caf50' : '#fff') + ';font-size:0.85rem;' + (it.current ? 'background:rgba(76,175,80,0.12);' : '');
                    }
                    if (!multi) {
                        row.textContent = '';
                        const _t = document.createElement('span');
                        _t.textContent = label + (profCn ? ('  ·  ' + profCn) : '');
                        row.appendChild(_t);
                        if ((_freq[it.value] || 0) >= 2 && !it.favorite) {
                            const _tag = document.createElement('span');
                            _tag.textContent = ' 常用';
                            _tag.style.cssText = 'color:rgba(255,255,255,0.4);font-size:0.72rem;margin-left:2px;';
                            row.appendChild(_tag);
                        }
                    }
                    if (multi) {
                        row.onclick = function() {
                            if (selectedCards.has(key)) selectedCards.delete(key); else selectedCards.add(key);
                            render(inp.value);
                        };
                    } else {
                        row.onmouseenter = function() { if (!it.current) row.style.background = 'rgba(255,255,255,0.08)'; };
                        row.onmouseleave = function() { if (!it.current) row.style.background = 'transparent'; };
                        row.onclick = function() { _bumpFreq(it.value); onPick(it.value, it); overlay.remove(); };
                    }
                    list.appendChild(row);
                });
                if (shown === 0) {
                    const e = document.createElement('div');
                    e.textContent = '无匹配项';
                    e.style.cssText = 'padding:10px;color:rgba(255,255,255,0.5);font-size:0.8rem;text-align:center;' + (multi ? 'grid-column:1/-1;' : '');
                    list.appendChild(e);
                }
                if (multi) { _infoEl.textContent = '已选 ' + selectedCards.size + ' 张'; _doneBtn.textContent = '完成 (' + selectedCards.size + ')'; }
            }
            inp.oninput = function() { render(inp.value); };
            render('');
            // 点击外面关闭：仅普通主 picker（fixed backdrop）启用；悬浮窗/双排子 picker 不自关
            if (!noBackdrop && !floating) {
                overlay.addEventListener('click', function(e) { if (e.target === overlay) overlay.remove(); });
            }
            parent.appendChild(overlay);
            setTimeout(function() { try { inp.focus(); } catch (e) {} }, 50);
        }
        window.openGenericPicker = openGenericPicker;
        // ==================== Tauri 窗口托盘状态（用于判断 APP 是否已挂后台） ====================
        // 点 X 关闭 → 拦下并藏进托盘 → window-hide/close-requested → __tfjlInTray=true（可静默升级）
        // 点「-」最小化 → 仅缩到任务栏（任务栏仍留小图标），但用户已"离开前台" → 同样视为可静默升级
        // 重新打开到前台 → window-show → __tfjlInTray=false（前台坚决不自动升级）
        (function setupTrayState() {
            try {
                const w = window;
                if (w.__TAURI_INTERNALS__ && w.__TAURI_INTERNALS__.invoke) {
                    Promise.all([
                        import('@tauri-apps/api/event').then(m => m.listen).catch(() => null),
                        w.__TAURI__ && w.__TAURI__.event ? Promise.resolve(w.__TAURI__.event.listen) : Promise.resolve(null)
                    ]).then(([l1, l2]) => {
                        const listen = l1 || l2;
                        if (typeof listen !== 'function') return;
                        listen('tauri://window-hide', () => { window.__tfjlInTray = true; });
                        listen('tauri://window-show', () => { window.__tfjlInTray = false; });
                        listen('tauri://close-requested', () => { window.__tfjlInTray = true; });
                        // 🔴 点「-」最小化到任务栏：Tauri v2 不派发 window-minimize 全局事件，由 Rust 端在
                        // Minimized 时 emit 自定义事件（见 lib.rs）。这里监听它 → 视为离开前台(可静默升级)，
                        // 窗口仍留任务栏图标（用户要求"最小化到任务栏、非关闭"）。
                        listen('tfjl-minimized', () => { window.__tfjlInTray = true; });
                        // 从最小化恢复 → 回到前台，不再允许自动升级
                        listen('tfjl-restored', () => { window.__tfjlInTray = false; });
                    }).catch(() => {});
                }
            } catch (e) {}
        })();
        // ==================== 大版本整包升级提示（独立于右下角 #versionTag，绝不碰它） ====================
        // 需求：不显示具体版本号，只提示"有新版本"；点击 → 立即检查并安装（点一下就升，不弹引导）。
        // Rust 检测到新大版本会 emit('app-update-available')；前端在 #versionTag 旁显示独立 badge。
        (function setupAppUpdateBadge() {
            try {
                const badge = document.getElementById('appUpdateBadge');
                if (!badge) return;
                // Tauri 环境下才启用（网页版无整包更新）
                const isTauri = !!(window.__TAURI_INTERNALS__ || window.__TAURI__ || navigator.userAgent.indexOf('Tauri') >= 0);
                if (!isTauri) return;
                // 调用 Rust 命令（兼容 v1/v2 两种 invoke 写法）
                const invoke = (cmd) => {
                    if (window.__TAURI__?.core?.invoke) return window.__TAURI__.core.invoke(cmd);
                    if (window.__TAURI_INTERNALS__?.invoke) return window.__TAURI_INTERNALS__.invoke(cmd);
                    if (window.__TAURI__?.invoke) return window.__TAURI__.invoke(cmd);
                    return Promise.reject('no invoke');
                };
                // 🔴 2026-08-27 v2.0.16 恢复：整包更新走 Tauri 原生 updater（endpoints 主 Gitee 备 GitHub Pages），
                //   点一下后台静默装完自动重启（installMode=passive）。Rust check() 失敗静默不弹窗。
                // 收到 Rust 'app-update-available' 事件 → 显示 badge（不带版本号）。
                if (window.__TAURI_INTERNALS__?.event?.listen) {
                    window.__TAURI_INTERNALS__.event.listen('app-update-available', () => {
                        badge.style.display = 'inline-block';
                    });
                }
                // 点击 badge → 调原生 install_app_update（Rust 内部 download_and_install + restart，点一下就升）
                badge.onclick = function () {
                    badge.textContent = '⏳ 升级中…';
                    // 🔴 2026-08-29：Rust 现在会把失败原因返回来（之前静默 Ok，用户只看到文字变回去、不知为何）。
                    // 成功路径走 app.restart()，进程直接退出，下方 then 通常不可达。
                    invoke('install_app_update').catch((e) => {
                        console.warn('[更新] 整包升级失败:', e);
                        badge.textContent = '🟢 有新版本';
                        const msg = (typeof e === 'string') ? e : ((e && e.message) ? e.message : '');
                        if (msg) {
                            try {
                                if (typeof showToast === 'function') showToast('⚠️ 升级失败：' + msg);
                                else if (typeof window.showToast === 'function') window.showToast('⚠️ 升级失败：' + msg);
                            } catch (_) {}
                        }
                    });
                };
                // 启动让 Rust 静默查一次（有更新才显示 badge，不干扰前台；失败静默）
                invoke('check_app_update').catch(() => {});
            } catch (e) {}
        })();

        // ==================== 24h 兜底升级（仅挂托盘/失焦时，前台绝不触发） ====================
        // 老顽固客户端若一直挂在前台、从不挂托盘，常规 FORCE_RELOAD 挂托盘逻辑碰不到它。
        // 兜底：发现新版本满 24h 后，仅当它处于「挂托盘(__tfjlInTray) 或 网页版隐藏」才静默升级。
        // 铁律：前台打开界面（APP visible 且未挂托盘 / 网页版前台）绝对不自动升级。
        (function setup24hFallbackUpgrade() {
            try {
                if (typeof window.__tfjl24hFallbackStarted === 'function') return;
                const started = {};
                window.__tfjl24hFallbackStarted = started;
                setInterval(() => {
                    if (!window.__tfjlNewVerSince) return;
                    // 🔴 修复：24h 兜底升级也必须受「强制更新总开关」控制（2026-08-27 实测关开关仍自动升，根因在此段漏判开关）。
                    if (!window.__diagForceReload) return; // 开关关 → 不兜底强刷，尊重用户关闭意图
                    const elapsed = Date.now() - window.__tfjlNewVerSince;
                    if (elapsed < 24 * 60 * 60 * 1000) return; // 未满 24h 不兜底
                    const isTauri = !!(window.__TAURI_INTERNALS__ || window.__TAURI__ || navigator.userAgent.indexOf('Tauri') >= 0);
                    const safeToUpgrade = isTauri ? !!window.__tfjlInTray : document.hidden;
                    if (!safeToUpgrade) return; // 前台使用中 → 绝不升级，继续等下次轮询
                    console.log('[更新] 发现新版本已满 24h 且当前挂托盘/后台，执行兜底静默升级');
                    const doSilentUpgrade = function () {
                        if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
                        else location.reload(true);
                    };
                    const isEditing = function () {
                        return !!(window.__tfjlProjectDirty) || (typeof window.__tfjlIsEditing === 'function' && window.__tfjlIsEditing());
                    };
                    if (isEditing()) {
                        let waited = 0;
                        const iv = setInterval(() => {
                            waited += 3000;
                            if (!isEditing()) { clearInterval(iv); doSilentUpgrade(); }
                        }, 3000);
                    } else {
                        doSilentUpgrade();
                    }
                }, 5 * 60 * 1000); // 每 5 分钟检查一次
            } catch (e) {}
        })();
        // 首次访问缓存资源，后续打开用缓存秒开，后台静默更新
        // 关键体验：优先用缓存秒开（打开速度不受影响），后台拉到新资源后弹提示「新版本已就绪」
        if ('serviceWorker' in navigator) {
            // 监听 SW 通知：后台已拉到新版本
            navigator.serviceWorker.addEventListener('message', function(event) {
                if (event.data && event.data.type === 'NEW_VERSION_READY') {
                    // 收到"有新版本"信号后先核实远端版本，避免刚强刷完（SW激活广播）误报
                    _verifyNewVersion();
                    // 记录首次发现新版本时刻（用于 24h 兜底升级，仅挂托盘/失焦时才生效，绝不前台强刷）
                    if (!window.__tfjlNewVerSince) window.__tfjlNewVerSince = Date.now();
                }
                // SW 回报的缓存版本号（如 tfjl-v62）→ 显示在右下角版本标签，便于核对缓存是否更新
                if (event.data && event.data.type === 'SW_VERSION') {
                    // 🔴 2026-09-01 修复「右下角显示最新版本却还弹更新气泡」：
                    //   新 SW install 时也会无条件广播 SW_VERSION（版本=新 SW 的 CACHE_VERSION），
                    //   照单全收会把 dataset.swVersion 抬到新 SW 的版本 → 右下角显示"最新"但页面实际还跑旧资源，
                    //   _verifyNewVersion 又拿 dataset.swVersion 当"本地已加载版本" → 核实链路整体失真。
                    //   规则：只认「当前控制器」回报的版本（= 页面资源真正走的那套缓存）；
                    //   无控制器（forceRefreshLatest unregister 后重载、SW 尚未接管）时才接受任意来源。
                    const _swCtrl = navigator.serviceWorker.controller;
                    if (!_swCtrl || event.source === _swCtrl) {
                        updateCacheVersionDisplay(event.data.version, event.data.deployTag);
                    }
                }
                // 🔴 SW 主动强刷指令（来自 SW 主动轮询 _pollLatestVersion 或 _maybeForceReload，功能开关 forceReloadEnabled 开时发出）。
                // 升级策略（用户硬性要求）：
                //   · APP 已挂托盘/后台（__tfjlInTray 或 document.hidden）→ 静默升级（编辑中再延后，绝不打断）
                //   · APP 前台打开界面 → 坚决不自动升级，最多弹气泡提示，由用户手动点
                //   · 网页版隐藏/最小化 → 静默升级
                //   · 网页版前台 → 不弹气泡、不升级，切后台时静默升
                if (event.data && event.data.type === 'FORCE_RELOAD') {
                    // 🔴 2026-08-30 关键修复：FORCE_RELOAD 来自 SW 轮询，SW 自身 CACHE_VERSION 可能落后于页面实际版本
                    //   （networkFirst 已让页面拿到最新 HTML/JS）。先核实远端版本号是否真比当前页面新，
                    //   如果页面已是最新 → 直接忽略，不弹气泡、不升级。这是「已是最新版还反复弹气泡」的根因。
                    const _latest = event.data.latest || '';
                    const _tagEl = document.getElementById('versionTag');
                    const _curTxt = _tagEl ? _tagEl.textContent.replace('●', '').trim() : '';
                    const _curBase = _curTxt.split(' · ')[0].trim();
                    // 先用 SW 消息携带的 latest 做快速比对（提取日期部分）
                    if (_latest && _curBase) {
                        // latest 格式如 s1.0.180，curBase 格式如 s20260820-37
                        // 无法直接比，用远端版本核实函数异步确认；先同步拦截避免重复弹
                    }
                    // 异步核实远端版本，仅在确认有新版本时才走升级/弹气泡逻辑
                    _verifyNewVersion().then(() => {
                        if (!window.__tfjlHasNewVersion) {
                            console.log('[更新] 收到 FORCE_RELOAD 但页面已是最新版 → 忽略');
                            return;
                        }
                        _handleForceReload(event.data);
                    });
                    return;
                }
                // （原 FORCE_RELOAD 内联逻辑提取为函数，仅核实通过后调用）
                function _handleForceReload(data) {
                    const forceAuto = (data && typeof data.auto === 'boolean')
                        ? data.auto
                        : !!window.__diagForceReload;
                    const isTauri = !!(window.__TAURI_INTERNALS__ || window.__TAURI__ || navigator.userAgent.indexOf('Tauri') >= 0);
                    const inTray = isTauri && window.__tfjlInTray;
                    const inBackground = isTauri ? inTray : document.hidden;

                    // 🔴 开关关 → 无论前后台都只弹气泡，绝不自动升级（用户手动点才升）
                    if (!forceAuto) {
                        console.log('[更新] 收到 FORCE_RELOAD 但强制更新开关关 → 仅弹气泡，不自动升级');
                        if (typeof showSwUpdateBanner === 'function') showSwUpdateBanner();
                        else if (typeof notifyNewVersion === 'function') notifyNewVersion();
                        return;
                    }

                    if (inBackground) {
                        // 后台/托盘：静默升级，但编辑中延后
                        const doSilentUpgrade = function () {
                            if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
                            else location.reload(true);
                        };
                        const isEditing = function () {
                            return !!(window.__tfjlProjectDirty) || (typeof window.__tfjlIsEditing === 'function' && window.__tfjlIsEditing());
                        };
                        if (isEditing()) {
                            console.log('[更新] 后台且编辑中，延后静默升级直到编辑结束');
                            let waited = 0;
                            const iv = setInterval(() => {
                                waited += 3000;
                                if (!isEditing()) { clearInterval(iv); doSilentUpgrade(); }
                            }, 3000);
                        } else {
                            setTimeout(doSilentUpgrade, 15000);
                        }
                    } else if (isTauri) {
                        // APP 前台打开界面：坚决不自动升级，仅弹气泡提示（用户手动点才升）
                        console.log('[更新] APP 前台打开中，仅提示气泡，不自动升级');
                        if (typeof showSwUpdateBanner === 'function') showSwUpdateBanner();
                        else if (typeof notifyNewVersion === 'function') notifyNewVersion();
                        // 兜底：前台弹了气泡但用户没点，之后进托盘/后台 → 自动静默升级（编辑中仍延后）
                        if (!window.__tfjlTrayUpgradeBound) {
                            window.__tfjlTrayUpgradeBound = true;
                            const trayUpgrade = function () {
                                // 仅当真正挂托盘才升级（APP 场景不认 document.hidden，避免被全屏盖住误升）
                                if (window.__tfjlInTray) {
                                    const doSilentUpgrade = function () {
                                        if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
                                        else location.reload(true);
                                    };
                                    const isEditing = function () {
                                        return !!(window.__tfjlProjectDirty) || (typeof window.__tfjlIsEditing === 'function' && window.__tfjlIsEditing());
                                    };
                                    if (isEditing()) {
                                        let waited = 0;
                                        const iv = setInterval(() => {
                                            waited += 3000;
                                            if (!isEditing()) { clearInterval(iv); doSilentUpgrade(); }
                                        }, 3000);
                                    } else { doSilentUpgrade(); }
                                }
                            };
                            document.addEventListener('visibilitychange', trayUpgrade);
                            if (typeof window.addEventListener === 'function') {
                                // 轮询 __tfjlInTray 变化（Tauri 事件可能晚到）
                                setInterval(trayUpgrade, 5000);
                            }
                        }
                    } else {
                        // 网页版前台：不弹气泡、不升级，切后台且空闲时静默升（编辑中无限延后）
                        window.__tfjlHasNewVersion = true;
                        _markNewVersionAvailable();
                        if (!window.__tfjlHideUpgradeBound) {
                            window.__tfjlHideUpgradeBound = true;
                            document.addEventListener('visibilitychange', () => {
                                if (document.hidden && window.__tfjlHasNewVersion) {
                                    const _editing = function () {
                                        return !!(window.__tfjlProjectDirty) || (typeof window.__tfjlIsEditing === 'function' && window.__tfjlIsEditing());
                                    };
                                    if (_editing()) {
                                        console.log('[更新] 网页版切后台但编辑中，延后升级直到编辑结束');
                                        let _iv = setInterval(() => {
                                            if (!_editing()) { clearInterval(_iv); window.__tfjlHasNewVersion = false; if (typeof forceRefreshLatest === 'function') forceRefreshLatest(); else location.reload(true); }
                                        }, 3000);
                                    } else {
                                        window.__tfjlHasNewVersion = false;
                                        if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
                                        else location.reload(true);
                                    }
                                }
                            });
                        }
                    }
                }
            });
            // 标记有新版本可用：版本号始终保持暗色常显（不额外高亮/脉冲），仅更新 tooltip 文案提示
            // 🔴 2026-08-27 优化（用户诉求）：有新版本时也保留「当前版本」显示，并附「可升目标版本」，
            //   方便用户双击刷新后再次 hover 对比是否真的升到了最新。
            function _markNewVersionAvailable() {
                window.__tfjlHasNewVersion = true;
                const tag = document.getElementById('versionTag');
                if (!tag) return;
                // 🔴 修复：#versionTag 与 .version-tooltip 之间隔着 #appUpdateBadge，nextElementSibling 拿到的是 badge 而非 tooltip，
                //   改用父级内 querySelector 精确命中 .version-tooltip。
                const tip = tag.parentElement ? tag.parentElement.querySelector('.version-tooltip') : null;
                // 🔴 2026-08-29：tooltip 永远只显示小版本号，不提示"发现新版本"（用户诉求）。
                // 不动 .version-tooltip 文案，保持 CI 注入的「s日期-HHMM · s1.0.xxx」原样。
                // 有新版本时仅标记 window.__tfjlHasNewVersion 状态（供后台静默升级用），不写 tooltip。
                if (tip && tip.classList.contains('version-tooltip')) {
                    // 不修改 tip.textContent，保留原始小版本号显示
                }
            }
            // 核实是否真有新版本：比对远端 versionTag 主版本号与当前，避免刚强刷完即误报"有新版本"
            // 🔴 2026-08-30 重写（「没有最新版也弹气泡」根治）：
            //    旧版比对【日期字符串】(remoteBase !== cur)——本地日期可能来自 SW 回报的 deployTag、
            //    version.json 的 deployTag、HTML 文本三种来源，同一次部署在三个来源里的时间戳就可能不一致
            //    （且兜底源 raw.githubusercontent 解析到仓库占位符 'dev'），字符串不等 → 误判有新版本 → 气泡乱弹。
            //    改为只比对小版本号 s1.0.NNN 的数字大小：远端 NNN > 本地 NNN 才算有新版本。
            async function _verifyNewVersion() {
                try {
                    const localVer = _getLocalLoadedVersion();
                    const remote = await _checkRemoteFrontVerAsync();
                    const remoteVer = _extractFrontVerNum(remote);
                    const localNum = _extractFrontVerNum(localVer);
                    if (remoteVer > 0 && localNum > 0) {
                        if (remoteVer > localNum) {
                            window.__tfjlHasNewVersion = true;
                            window.__tfjlNewVersionTarget = remoteVer;
                            _markNewVersionAvailable();
                            if (typeof notifyNewVersion === 'function') notifyNewVersion(); // 隐藏(托盘)时静默更，前台仅标记
                            // 🔴 2026-08-31：确认刚发了新前端版本（= 有新部署）→ 联动复查大版本（APP 整包），
                            //   修复「发版时 APP 已开着，大版本提示只在启动查过一次、之后永远不弹，必须重启 APP 才知道」。
                            if (typeof window.__tfjlRecheckBigVersion === 'function') window.__tfjlRecheckBigVersion();
                        } else {
                            window.__tfjlHasNewVersion = false;
                            window.__pendingUpdate = false; // 已是最新：清掉 SW 事件残留的假"待更新"信号，防心跳反复重弹
                            // 已是最新：清掉可能残留的"新版本"标记与已弹出的气泡，绝不留假提示
                            const d = document.getElementById('__verNewDot'); if (d) d.remove();
                            const b = document.getElementById('swUpdateBanner'); if (b) b.remove();
                        }
                    } else {
                        // 远端版本号拉不到 / 本地版本解析不出：网络不可靠，**默认无新版本**
                        // （绝不瞎弹气泡，避免"已是最新还弹"）
                        window.__tfjlHasNewVersion = false;
                    }
                } catch (e) {
                    // 🔴 2026-08-29 修复：网络/解析失败一律按"无新版本"处理，不弹气泡。
                    window.__tfjlHasNewVersion = false;
                }
            }
            // 暴露给 app-core.js 的心跳/兜底逻辑：凡是要触发 notifyNewVersion 的地方，
            // 必须先调用本函数核实（远端小版本号 > 本地才允许弹气泡/静默升级）。
            window.__verifyNewVersionAsync = _verifyNewVersion;
            // 从任意版本串里提取小版本号 s1.0.NNN 的数字部分（如 's20260830-1543 · s1.0.553' → 553）。
            // 解析不出（'dev'/空/日期串）返回 0，调用方据此判定"无法核实 → 不弹气泡"。
            function _extractFrontVerNum(s) {
                if (!s) return 0;
                // 通用语义化版本 sX.Y.Z → major*1e6 + minor*1e3 + patch（支持 1.1.x/1.2.x/2.0.x 逐级递增）
                const m = String(s).match(/s?(\d+)\.(\d+)\.(\d+)/);
                if (!m) return 0;
                return parseInt(m[1], 10) * 1000000 + parseInt(m[2], 10) * 1000 + parseInt(m[3], 10);
            }
            // 把 SW 缓存版本号显示到右下角版本标签（如 "v260727-57 · sw-v62"）
            function updateCacheVersionDisplay(swVersion, deployTag) {
                const tag = document.getElementById('versionTag');
                if (!tag || !swVersion) return;
                const short = swVersion.indexOf('tfjl-') === 0 ? swVersion.slice('tfjl-'.length) : swVersion;
                // base(日期部分)优先级：① SW消息携带的 deployTag（最可靠，部署时注入 sw.js 常量）
                // ② window.__DEPLOY_TAG（部署注入 HTML 的 script）
                // ③ HTML versionTag 文本 split（兜底，可能因 CDN/旧缓存失效）
                let base = '';
                if (typeof deployTag === 'string' && /^s\d{8}/.test(deployTag)) base = deployTag;
                else if (typeof window.__DEPLOY_TAG === 'string' && /^s\d{8}/.test(window.__DEPLOY_TAG)) base = window.__DEPLOY_TAG;
                else base = (tag.textContent.split(' · ')[0] || '').trim();
                if (!base || !/^s\d{8}/.test(base)) base = 's?????';  // 兜底，确保日期段不为空
                // 🔴 方案B：把 SW 回报的真实版本存入 dataset，供 _fillRealVersionTag / 版本比对使用（绝不依赖静态 html 文本）
                tag.dataset.swVersion = short;
                if (base && base !== 's?????') tag.dataset.deployTag = base;
                tag.textContent = base + ' · ' + short;
                // 同步更新相邻 .version-tooltip：只显示小版本号，不带任何"双击/发现新版本"提示（2026-08-29 用户诉求）
                const tip = tag.parentElement ? tag.parentElement.querySelector('.version-tooltip') : null;
                if (tip && tip.classList.contains('version-tooltip')) {
                    tip.textContent = base + ' · ' + short;
                }
                // 同步打印到控制台（浮动调试窗会捕获，便于强制刷新后一眼确认是否刷到最新版）
                _getRemoteVersionOnly().then(function(rv) {
                    if (!rv) { console.log('[VERSION] 当前缓存版本:', swVersion, '（无法获取远端版本）'); return; }
                    const cmp = _versionCompare(rv, swVersion);
                    if (cmp > 0) console.log('[VERSION] 当前缓存版本:', swVersion, '→ 线上最新为', rv, '（需刷新升级）');
                    else if (cmp < 0) console.log('[VERSION] 当前缓存版本:', swVersion, '（本地已领先线上', rv + '）');
                    else console.log('[VERSION] 当前缓存版本:', swVersion, '（已是最新 ✓）');
                });
                // 🔴 方案A：SW 回报真实版本后，立即核对远端是否有更新（不再依赖静态 html 自比）
                _checkAndPromptUpdateIfNeeded();
            }
            window.addEventListener('load', function() {
                // 方案B：启动即用线上 version.json 真实版本号填充右下角标签（占位符 dev → 真实版本），绝不写死误导
                _fillRealVersionTag().catch(function() {});
                // 🔴 2026-09-03 启动强制升级门禁：低于 minVersion 的桌面端 APP 启动即全屏拦截（不能只靠 SW 触发）
                if (typeof checkVersionGate === 'function') {
                    setTimeout(function () { checkVersionGate().catch(function () {}); }, 600);
                }
                // dev 模式（localhost/127.0.0.1）跳过 SW 注册：dev 用 http-server 服务 webroot，SW 的 scope='./' 会缓存 dev 前端，
                // 且会接管之前生产 exe 注册的旧 SW，导致前端初始化卡死、按钮全失效。生产（github.io）才注册 SW。
                const isDev = !localStorage.getItem('tfjl_sw_dev') && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(location.href);
                if (isDev) {
                    console.log('[PWA] 开发模式跳过 Service Worker 注册（避免缓存污染导致按钮失效）');
                    // 顺手清掉可能残留的旧 SW（比如之前生产 exe 注册的），让 dev 永远用最新未缓存前端
                    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
                        navigator.serviceWorker.getRegistrations().then(function(regs) {
                            regs.forEach(function(r) { r.unregister().catch(function() {}); });
                        }).catch(function() {});
                    }
                    return;
                }
                // 🔴 2026-12-02 性能修复：去掉 Date.now() cachebust + 每次启动 registration.update()。
                //    旧逻辑每次启动都用唯一 URL 强制重下 sw.js 并主动 update → 「已是最新还每次拉取」，网络差时黑屏。
                //    新逻辑：SW 用固定 URL（走浏览器缓存）；版本检查交给 SW 内部 _pollLatestVersion（每5分钟，
                //    且只在距上次检查 >30 分钟时才在启动补一次），平时启动零网络、直接读本地缓存秒开。
                const swURL = './sw.js';
                navigator.serviceWorker.register(swURL, { scope: './', updateViaCache: 'imports' }).then(function(registration) {
                    console.log('[PWA] Service Worker 注册成功，scope:', registration.scope);
                    // 🔴 节流版本检查：距上次检查 >30 分钟才 update 一次（平时启动不联网）
                    try {
                        const last = parseInt(localStorage.getItem('TFJL_LastVerCheck') || '0', 10);
                        if (Date.now() - last > 30 * 60 * 1000) {
                            localStorage.setItem('TFJL_LastVerCheck', String(Date.now()));
                            registration.update().catch(function() {});
                        }
                    } catch (e) {}
                    // 向当前 SW 询问缓存版本号并显示到版本标签（controller 未就绪时稍后 controllerchange 再问）
                    const askSwVersion = function() {
                        if (navigator.serviceWorker.controller) {
                            navigator.serviceWorker.controller.postMessage({ type: 'GET_SW_VERSION' });
                        }
                    };
                    askSwVersion();
                    navigator.serviceWorker.addEventListener('controllerchange', askSwVersion);
                    // 监听 SW 安装完成
                    registration.addEventListener('updatefound', function() {
                        var newWorker = registration.installing;
                        if (newWorker) {
                            newWorker.addEventListener('statechange', function() {
                                // 🔴 修复（2026-08-30）：「新 SW 安装完成」≠「真有新版本」。
                                // 旧逻辑只要 newWorker.state==='installed' 就无条件弹气泡，但 sw.js 每次部署都被 CI bump CACHE_VERSION，
                                // 浏览器每次 refresh 都检测到"新" SW → 每次都弹，即使用户感知「功能没更新」。
                                // 改为：先调 _verifyNewVersion() 比对远端版本号与当前版本号，只有真正不同才弹气泡
                                // （与 NEW_VERSION_READY 路径共用同一套核实逻辑，避免两条路径行为不一致）。
                                if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                                    if (typeof _verifyNewVersion === 'function') _verifyNewVersion();
                                    else if (typeof notifyNewVersion === 'function') notifyNewVersion();
                                }
                            });
                        }
                    });
                }).catch(function(err) {
                    console.warn('[PWA] Service Worker 注册失败:', err);
                });
            });
        }

        // 点击右下角版本号 → 弹出版本详情 + 强制刷新（解决「看不清版本/跟不上新版」痛点）
        let _versionPopupShown = false;
        // 填充版本弹窗主体（hasNew 决定按钮文案/动作）。
        // 抽出来是因为要异步拉远端 versionTag，检测到新版本时无需重建整个 overlay，只重填 body。
        function _fillVersionPopupBody(frontVer, swVer, appVer, hasNew, box) {
            box.innerHTML = '<div style="font-size:1.05rem;font-weight:600;margin-bottom:14px;display:flex;align-items:center;gap:8px;">📌 版本信息</div>'
                + '<div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.08);"><span style="color:rgba(255,255,255,0.6);">前端标记</span><span style="font-weight:600;">' + escapeHtml(frontVer) + '</span></div>'
                + '<div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.08);"><span style="color:rgba(255,255,255,0.6);">缓存版本(SW)</span><span style="font-weight:600;">' + escapeHtml(swVer) + '</span></div>'
                + '<div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:7px 0;border-bottom:1px solid rgba(255,255,255,0.08);"><span style="color:rgba(255,255,255,0.6);">App版本</span><span style="font-weight:600;">' + escapeHtml(appVer) + '</span></div>'
                + '<div style="font-size:0.72rem;color:rgba(255,255,255,0.45);margin-top:12px;line-height:1.5;">' + (hasNew
                ? '检测到服务器已有新版本，点下面按钮立即刷新即可拿到最新。'
                : '当前已是服务器最新版本，无需刷新。') + '</div>';
            const btn = document.createElement('button');
            if (hasNew) {
                btn.textContent = '♻️ 强制刷新获取最新';
                btn.style.cssText = 'margin-top:16px;width:100%;padding:11px;border:none;border-radius:10px;background:linear-gradient(135deg,#4caf50,#2e7d32);color:#fff;font-size:0.9rem;font-weight:600;cursor:pointer;';
                btn.onmouseenter = function() { btn.style.filter = 'brightness(1.1)'; };
                btn.onmouseleave = function() { btn.style.filter = 'none'; };
                btn.onclick = function() {
                    _removeVersionPopup();
                    if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
                    else location.reload(true);
                };
            } else {
                btn.textContent = '✅ 已是最新版本（无需刷新）';
                btn.disabled = true;
                btn.style.cssText = 'margin-top:16px;width:100%;padding:11px;border:none;border-radius:10px;background:rgba(255,255,255,0.12);color:rgba(255,255,255,0.5);font-size:0.9rem;font-weight:600;cursor:default;opacity:0.8;';
            }
            box.appendChild(btn);
            // 仍有极少数情况需要手动强刷（如缓存异常）→ 给一个低调的入口
            if (!hasNew) {
                const link = document.createElement('div');
                link.textContent = '仍要强制刷新 ›';
                link.style.cssText = 'margin-top:8px;text-align:center;font-size:0.72rem;color:rgba(255,255,255,0.4);cursor:pointer;text-decoration:underline;';
                link.onclick = function() {
                    _removeVersionPopup();
                    if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
                    else location.reload(true);
                };
                box.appendChild(link);
            }
            // ===== 皮肤修正已移入右上角菜单「重置皮肤」（一键全部重置，无需逐英雄选择）=====
        }

        // 改/恢复皮肤后即时刷新所有槽位 + 手牌皮肤（出问题的用户点完立刻看到效果）
        async function _refreshAllHeroSkins() {
            try {
                document.querySelectorAll('.battle-slot.filled').forEach(async slot => {
                    const name = (typeof getSlotCardName === 'function') ? getSlotCardName(slot) : (slot.dataset.name || '');
                    if (name && typeof applySkinBgToSlot === 'function') { try { await applySkinBgToSlot(slot, name); } catch (e) {} }
                });
                ['myHandContainer', 'teammateHandContainer'].forEach(id => {
                    const c = document.getElementById(id); if (!c) return;
                    c.querySelectorAll('.selected-card').forEach(async card => {
                        const name = card.dataset.name || ''; if (!name || !window.resolveHeroSkinUrl) return;
                        const baseHero = (typeof getBaseHeroName === 'function') ? getBaseHeroName(name).heroName : name;
                        const sel = window.heroSkinSelections ? window.heroSkinSelections[baseHero] : undefined;
                        try {
                            const url = await window.resolveHeroSkinUrl(name, sel);
                            if (url && typeof applySkinBgToHandCard === 'function') applySkinBgToHandCard(card, url);
                            else if (typeof removeSkinBgFromHandCard === 'function') removeSkinBgFromHandCard(card);
                        } catch (e) {}
                    });
                });
                if (typeof refreshAllFusionSkins === 'function') refreshAllFusionSkins();
            } catch (e) { console.warn('刷新皮肤失败:', e); }
        }
        // 拉远端「真实前端版本号」（方案A/B 核心）：
        // 优先级：① 线上 version.json（专门存放前端版本号，最稳，避免解析 html 受 CDN 缓存坑）
        //         ② 远端 index.html 解析 #versionTag 文本（兜底，raw.githubusercontent CORS * 优先，失败回退同域 Pages）
        // 返回形如 's20260829-1706 · s1.0.470'（日期 · 版本），无则 null。
        // 🔴 关键：静态 #versionTag 现在只是占位符 'dev'（方案B：绝不写死成"等于自己"），
        //         所以"当前版本"必须以「本地实际加载的 SW CACHE_VERSION / 部署时间」为准，远端版本以 version.json 为准，
        //         两者真实比对，不再靠静态 html 文本自比。
        async function _checkRemoteFrontVerAsync() {
            // ① 线上 version.json（frontVersion 字段，部署脚本必改，CI 自动 bump）
            try {
                const vr = await fetch('https://gyq-svip.github.io/tfjl-web/version.json?t=' + Date.now(), { cache: 'no-store' });
                if (vr.ok) {
                    const j = await vr.json().catch(() => null);
                    if (j && j.frontVersion && j.deployTag) return j.deployTag + ' · ' + j.frontVersion;
                    if (j && j.frontVersion) return j.frontVersion;
                }
            } catch (e) { /* 试下一个源 */ }
            // ② 远端 index.html 解析（兜底）
            const sources = [
                'https://raw.githubusercontent.com/gyq-svip/tfjl-web/main/index.html?t=' + Date.now(),
                'https://gyq-svip.github.io/tfjl-web/index.html?t=' + Date.now()
            ];
            for (const u of sources) {
                try {
                    const r = await fetch(u, { cache: 'no-store' });
                    if (r.ok) {
                        const txt = await r.text();
                        const m = txt.match(/id="versionTag"[^>]*>([^<]+)</);
                        if (m) return m[1].trim();
                    }
                } catch (e) { /* 试下一个源 */ }
            }
            return null;
        }
        // 拉取线上 version.json 的真实前端版本号（frontVersion 字段，如 's1.0.470'），失败返回 null
        async function _getRemoteVersionOnly() {
            try {
                const vr = await fetch('https://gyq-svip.github.io/tfjl-web/version.json?t=' + Date.now(), { cache: 'no-store' });
                if (vr.ok) {
                    const j = await vr.json().catch(() => null);
                    if (j && j.frontVersion) return j.frontVersion;
                }
            } catch (e) {}
            return null;
        }
        // 本地"实际已加载"的前端版本（来自 SW 回报，最可靠——代表现在页面跑的是哪个版本）
        function _getLocalLoadedVersion() {
            try {
                const tag = document.getElementById('versionTag');
                if (tag && tag.dataset.swVersion) return tag.dataset.swVersion; // 优先用 SW 回报的真实版本
                const t = tag ? tag.textContent.replace('●', '').split(' · ') : [];
                const v = (t[1] || t[0] || '').trim();
                if (v && v !== 'dev') return v;
            } catch (e) {}
            return '';
        }
        // 方案B：用线上 version.json 的真实版本号填充右下角 #versionTag（占位符 dev → 真实版本），
        // 让标签永远显示"当前实际跑的版本"，绝不写死误导。
        async function _fillRealVersionTag() {
            const tag = document.getElementById('versionTag');
            if (!tag) return;
            const remote = await _getRemoteVersionOnly();
            // 本地实际版本（SW 回报或静态 fallback）
            const local = _getLocalLoadedVersion();
            const ver = local || remote || 'dev';
            const base = (tag.dataset.deployTag) || (local ? (local.split(' · ')[0]) : '') || 's?????';
            // 若 SW 已回报真实版本，显示「部署时间 · 版本」；否则先显示版本号，等 SW 回报再补时间
            if (tag.dataset.swVersion) {
                tag.textContent = (tag.dataset.deployTag || '') + ' · ' + tag.dataset.swVersion;
            } else {
                tag.textContent = (base && base !== 's?????' ? base + ' · ' : '') + ver;
            }
        }
        // 方案A 核心：本地已加载版本 vs 线上 version.json 真实版本，不一致就立即触发 SW 更新 + 弹更新提示。
        // 🔴 关键点：两边都是"真实版本"——本地来自 SW 回报的 CACHE_VERSION，远端来自 version.json，绝不靠静态 html 文本自比。
        async function _checkAndPromptUpdateIfNeeded() {
            try {
                const localVer = _getLocalLoadedVersion();
                const remoteVer = await _getRemoteVersionOnly(); // 线上真实版本号
                if (!localVer || !remoteVer) return;
                if (_versionCompare(remoteVer, localVer) > 0) {
                    console.log('[VERSION] 检测到新版本：本地', localVer, '→ 线上', remoteVer, '，触发 SW 更新');
                    // 主动让 SW 检查更新（绕过静态 swCachebust 不刷新的坑）
                    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
                        try { await navigator.serviceWorker.getRegistration().then(r => r && r.update()); } catch (e) {}
                    }
                    _showVersionPopup(remoteVer, localVer); // 弹"发现新版本"提示
                }
            } catch (e) {}
        }
        // 简单版本号比较：a>b 返回 1，a<b 返回 -1，相等 0。支持 's1.1.470' / 's2.0.0' / 'v260729-1706' 这类
        function _versionCompare(a, b) {
            // 🔴 先剥掉前缀字母 s/v：否则 's2.0.0' 的第一段 's2' 会被过滤掉 → major 丢失，
            //    导致 s1.1.8 被误判为大于 s2.0.0。
            const _vparts = (v) => String(v).replace(/^[sSvV]/, '').split(/[.\-]/).filter(x => /^\d+$/.test(x)).map(Number);
            const pa = _vparts(a);
            const pb = _vparts(b);
            const n = Math.max(pa.length, pb.length);
            for (let i = 0; i < n; i++) {
                const x = pa[i] || 0, y = pb[i] || 0;
                if (x > y) return 1;
                if (x < y) return -1;
            }
            return 0;
        }
        // 双击右下角版本号 → 直接强制刷新（清 SW 缓存 + 重载，拿到最新前端）。
        // 不再弹版本详情弹窗：版本信息已由悬浮提示承担，弹窗多余；双击防误触（卡组阵容未手动保存时点刷新会丢未存改动；设置类已自动保存）。
        function onVersionTagForceRefresh() {
            if (typeof forceRefreshLatest === 'function') forceRefreshLatest();
            else location.reload(true);
        }

        async function onVersionTagClick() {
            if (_versionPopupShown) { _removeVersionPopup(); return; }
            _versionPopupShown = true;
            // 获取 SW 缓存版本号（实时问 SW）
            let swVer = (function() {
                const tag = document.getElementById('versionTag');
                const parts = tag ? tag.textContent.replace('●', '').split(' · ') : [];
                return parts[1] || '加载中…';
            })();
            if (swVer === '加载中…') {
                try {
                    await new Promise((resolve) => {
                        const onMsg = (e) => {
                            if (e.data && e.data.type === 'SW_VERSION') {
                                swVer = e.data.version.indexOf('tfjl-') === 0 ? e.data.version.slice('tfjl-'.length) : e.data.version;
                                navigator.serviceWorker.removeEventListener('message', onMsg);
                                resolve();
                            }
                        };
                        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
                            navigator.serviceWorker.addEventListener('message', onMsg);
                            navigator.serviceWorker.controller.postMessage({ type: 'GET_SW_VERSION' });
                            setTimeout(resolve, 1200);
                        } else { resolve(); }
                    });
                } catch (e) {}
            }
            const frontVer = (function() {
                const tag = document.getElementById('versionTag');
                const parts = tag ? tag.textContent.replace('●', '').split(' · ') : [];
                return (parts[0] || tag.textContent || '').trim();
            })();
            const appVer = (typeof CURRENT_VERSION !== 'undefined') ? CURRENT_VERSION : '网页版';
            const overlay = document.createElement('div');
            overlay.id = '__versionPopup';
            overlay.style.cssText = 'position:fixed;inset:0;z-index:100002;background:rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;';
            overlay.onclick = function(e) { if (e.target === overlay) _removeVersionPopup(); };
            const box = document.createElement('div');
            box.style.cssText = 'background:rgba(26,26,46,0.96);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);color:#fff;width:300px;max-width:90vw;border-radius:16px;padding:20px;box-shadow:0 12px 40px rgba(0,0,0,0.5);border:1px solid rgba(255,255,255,0.12);font-family:inherit;position:relative;';
            overlay.appendChild(box);
            document.body.appendChild(overlay);
            // 先用 SW 是否已报新版本渲染（__tfjlHasNewVersion 由 SW 的 NEW_VERSION_READY 置位）
            _fillVersionPopupBody(frontVer, swVer, appVer, window.__tfjlHasNewVersion === true, box);
            // 异步拉远端 versionTag 比较：不依赖 SW，Tauri WebView 下也能正确检测新前端
            try {
                const remoteVer = await _checkRemoteFrontVerAsync();
                const remoteBase = remoteVer ? remoteVer.split(' · ')[0].trim() : '';
                if (remoteBase) {
                    if (remoteBase !== frontVer) {
                        window.__tfjlHasNewVersion = true;
                        _fillVersionPopupBody(frontVer, swVer, appVer, true, box);  // 刷新为「强制刷新」状态
                    } else {
                        // 远端确认与当前一致 → 清除可能的残留"新版本"标记（修复强刷后仍误报）
                        window.__tfjlHasNewVersion = false;
                        const t = document.getElementById('versionTag'); if (t) { t.style.color = ''; const d = document.getElementById('__verNewDot'); if (d) d.remove(); }
                        _fillVersionPopupBody(frontVer, swVer, appVer, false, box);
                    }
                }
            } catch (e) {}
            const close = document.createElement('div');
            close.textContent = '✕';
            close.style.cssText = 'position:absolute;top:12px;right:14px;opacity:0.5;cursor:pointer;font-size:0.9rem;z-index:2;';
            close.onclick = function(e) { e.stopPropagation(); _removeVersionPopup(); };
            box.appendChild(close);
        }
        function _removeVersionPopup() {
            const o = document.getElementById('__versionPopup');
            if (o) o.remove();
            _versionPopupShown = false;
        }
        function escapeHtml(s) {
            return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
            });
        }

        // APP本地功能已拆分到 app-local.js（仅Tauri APP加载，网页版不影响）

        function toggleProjectMenu(btn) {
            const menu = document.getElementById('projectMenu');
            if (menu.style.display === 'none' || menu.style.display === '') {
                const rect = btn.getBoundingClientRect();
                // 先显示才能测高度
                menu.style.display = 'block';
                menu.style.left = rect.left + 'px';
                menu.style.top = ''; // 清掉旧值
                // 动态定位：下方空间不够时，让菜单底部贴齐视口底部（不超出屏幕），并启用滚动
                const menuH = menu.offsetHeight;
                const spaceBelow = window.innerHeight - rect.bottom - 8;
                if (menuH > spaceBelow) {
                    // 下方放不下：优先向上展开（贴按钮上方），上方也不够则贴视口底部并滚动
                    const spaceAbove = rect.top - 8;
                    if (spaceAbove > spaceBelow && spaceAbove > 120) {
                        menu.style.top = Math.max(8, rect.top - menuH - 4) + 'px';
                        menu.style.maxHeight = (rect.top - 12) + 'px';
                    } else {
                        menu.style.top = (rect.bottom + 4) + 'px';
                        menu.style.maxHeight = spaceBelow + 'px';
                    }
                } else {
                    menu.style.top = (rect.bottom + 5) + 'px';
                    menu.style.maxHeight = '85vh';
                }
            } else {
                menu.style.display = 'none';
            }
        }

        document.addEventListener('click', function(e) {
            if (!e.target.matches('button[onclick^="toggleProjectMenu"]') && !e.target.closest('#projectMenu')) {
                document.getElementById('projectMenu').style.display = 'none';
            }
        });

        // 导出项目前自定义文件名（替代 window.prompt：Tauri 桌面端 prompt 返回 null）
        function showExportRenameDialog(defaultName, onConfirm) {
            const m = document.createElement('div');
            m.id = 'exportRenameModal';
            m.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.8);z-index:10001;display:flex;align-items:center;justify-content:center;padding:20px;';
            m.onclick = function(e) { if (e.target === m) m.remove(); };
            m.innerHTML = `
                <div style="background:#1a1a2e;border:2px solid rgba(255,215,0,0.5);border-radius:16px;padding:28px;max-width:480px;width:100%;">
                    <h3 style="margin:0 0 16px 0;color:#ffd700;text-align:center;">💾 导出项目文件</h3>
                    <label style="color:#fff;display:block;margin-bottom:8px;font-size:0.95rem;">文件名（可修改，扩展名 .json 自动补）：</label>
                    <input id="exportRenameInput" value="${escapeHtml(defaultName)}" style="width:100%;padding:10px;border-radius:8px;border:1px solid rgba(255,215,0,0.3);background:#2a2a4a;color:#fff;box-sizing:border-box;font-size:1rem;">
                    <div style="display:flex;gap:10px;margin-top:20px;">
                        <button id="exportRenameOk" style="flex:1;padding:12px;background:linear-gradient(135deg,#4caf50,#2e7d32);color:white;border:none;border-radius:8px;cursor:pointer;font-size:1rem;">确认导出</button>
                        <button id="exportRenameCancel" style="flex:1;padding:12px;background:#666;color:white;border:none;border-radius:8px;cursor:pointer;font-size:1rem;">取消</button>
                    </div>
                </div>`;
            document.body.appendChild(m);
            const inp = document.getElementById('exportRenameInput');
            inp.focus();
            const dot = inp.value.lastIndexOf('.');
            if (dot > 0) inp.setSelectionRange(0, dot); else inp.select();
            document.getElementById('exportRenameOk').onclick = function() {
                let v = inp.value.trim();
                if (!v) { alert('文件名不能为空'); return; }
                v = v.replace(/[\\/:*?"<>|]/g, '_').replace(/\.json$/i, '') + '.json';
                m.remove();
                onConfirm(v);
            };
            document.getElementById('exportRenameCancel').onclick = function() { m.remove(); };
        }

        // 导出当前项目
        function exportCurrentProject() {
            if (!requireLogin()) return;
            const projectName = document.getElementById('projectSelector1').value;
            if (!projectName) {
                alert('请先选择一个项目！');
                return;
            }

            const cat = currentProjectCategory || '默认分类';

            loadProjectListFromDB().then(allProjects => {
                const project = allProjects.find(p => p.name === projectName && p.category === cat);
                if (!project) {
                    alert('未找到该项目！');
                    return;
                }

                // 🔴 物化皮肤：把继承全局默认皮的卡也显式写进本项目配置，使单项目备份自包含、还原不看全局
                const _mat = (typeof materializeProjectSkinConfig === 'function') ? materializeProjectSkinConfig(project) : null;
                const exportProject = _mat ? Object.assign({}, project, { cardSkins: _mat.cardSkins, fusionSkins: _mat.fusionSkins }) : project;
                const exportData = {
                    type: 'tower-defense-project',
                    version: '1.0',
                    exportDate: new Date().toISOString(),
                    project: exportProject
                };

                const jsonStr = JSON.stringify(exportData, null, 2);
                const defaultName = `塔防阵容_${projectName}_${new Date().toLocaleDateString().replace(/\//g, '-')}.json`;
                const doExport = function(fileName) {
                    const isTauri = !!(window.__TAURI_INTERNALS__?.invoke || window.__TAURI__?.core?.invoke);
                    const finish = function() {
                        if (typeof showToast === 'function') showToast('✅ 已备份项目「' + projectName + '」为 JSON 文件（可分享给他人导入）');
                        document.getElementById('projectMenu').style.display = 'none';
                    };
                    if (isTauri) {
                        // 先让用户选目的地，saved=true 才提示成功；取消不误报
                        _downloadScriptTauri(fileName, jsonStr).then(function(saved) {
                            if (saved) finish(); else document.getElementById('projectMenu').style.display = 'none';
                        });
                    } else {
                        _downloadScriptBlob(fileName, jsonStr);
                        finish();
                    }
                };
                showExportRenameDialog(defaultName, doExport);
            });
        }

        // （已移除"备份到软件临时区"：默认项目统一由远程 projects/wangcheng-dipin.json 分发，启动时拉取并缓存到本地 IndexedDB，无需用户手动备份）

        // 分享当前阵容项目到需求墙（整项目 JSON，接收方只能智能导入/下载，不支持预览/导入到老马）
        // 复用与脚本分享一致的 Gist 上传 + 加密 + 需求墙消息机制
        // autoOpts.auto = true：静默自动模式（阵容/项目分享后自动同步需求墙，不弹任何输入框）
        //   - 文件名自动生成；有效期取 autoOpts.days（默认 30 天）；不加密
        //   - 失败只 toast 不 alert，绝不打断主分享流程；返回 true/false 供调用方提示
        async function shareProjectToWall(autoOpts) {
            if (window.__sharedProjectReadOnly) { alert('当前是共享资源（只读），不能分享到需求墙。请先「📥 导入到本地」后再分享。'); return false; }
            const auto = !!(autoOpts && autoOpts.auto);
            const projectName = (document.getElementById('projectSelector1') && document.getElementById('projectSelector1').value) || currentProjectName;
            if (!projectName) { if (auto) { showToast('⚠️ 未找到当前项目，跳过需求墙同步', 'info'); return false; } alert('请先选择一个项目！'); return false; }

            const cat = currentProjectCategory || '默认分类';
            let project = null;
            try {
                const all = await loadProjectListFromDB();
                project = all.find(p => p.name === projectName && (p.category || '默认分类') === cat) || all.find(p => p.name === projectName);
            } catch (e) { project = null; }
            if (!project) { if (auto) { showToast('⚠️ 未找到该项目，跳过需求墙同步：' + projectName, 'info'); return false; } alert('未找到该项目：' + projectName); return false; }

            // 强需求：分享前必须设置昵称（自动模式没昵称就静默跳过，不打断主流程）
            let nickname = localStorage.getItem('TFJL_UserName') || '';
            if (!nickname) {
                if (auto) { showToast('⚠️ 未设置昵称，跳过需求墙同步（设置昵称后可手动「分享阵容到需求墙」）', 'info'); return false; }
                const nick = await ensureNickname();
                if (!nick) { alert('分享阵容需要先设置昵称（昵称仅用于发言/分享展示，设置后不可自行修改）'); return false; }
                nickname = nick;
            }

            if (!getGistToken()) { if (auto) { showToast('⚠️ 离线/网络受限，跳过需求墙同步', 'info'); return false; } alert('离线版暂不支持发送，请检查网络连接'); return false; }

            // 【关键安全】分享前先加载历史消息，避免覆盖
            if (wallMessages.length === 0) {
                try { await fetchMessages(); } catch (e) { console.warn('预加载消息失败:', e); }
            }

            const now = new Date();
            const defaultName = `塔防阵容_${projectName}_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}_${String(now.getMinutes()).padStart(2,'0')}`;
            let fileName, expireMinutes, sharePassword, recoveryKey, category = '未分类';
            if (auto) {
                fileName = defaultName + '.json';
                expireMinutes = Math.max(1, (autoOpts.days || 30)) * 1440;
                // 上游分享若勾了密码保护，上墙副本同密码加密（防止私密分享被公开放明文）
                sharePassword = autoOpts.pw || ''; recoveryKey = '';
                // 🔴 2026-09-01 分类跟随：上游分享选项里选的分类 → 需求墙消息分类（没选则用当前项目分类）
                category = autoOpts.cat || currentProjectCategory || '未分类';
            } else {
                const inputName = await askTextInputAsync({ title: '分享阵容', label: '分享阵容文件名（不含扩展名）：', defaultValue: defaultName });
                if (!inputName) return false;
                fileName = inputName.endsWith('.json') ? inputName : inputName + '.json';

                // 分享选项弹窗（时长 + 密码 + 分类），与脚本分享一致
                const shareOpts = await new Promise(function(resolve) { showShareOptionsDialog(function(e, p, rk, cat) { resolve([e, p, rk, cat]); }); });
                if (shareOpts === null || shareOpts[0] === null) return false;
                expireMinutes = shareOpts[0];
                sharePassword = shareOpts[1];
                recoveryKey = shareOpts[2] || '';
                // 🔴 2026-09-01 修复：分类标签此前被丢弃（回调第4参数没取），上墙消息永远是「未分类」
                category = shareOpts[3] || '未分类';
            }

            try {
                const token = getGistToken();
                // 序列化整项目（与导出备份同一格式，接收方智能导入可直接识别）
                const _matShare = (typeof materializeProjectSkinConfig === 'function') ? materializeProjectSkinConfig(project) : null;
                const _shareProject = _matShare ? Object.assign({}, project, { cardSkins: _matShare.cardSkins, fusionSkins: _matShare.fusionSkins }) : project;
                const exportData = { type: 'tower-defense-project', version: '1.0', exportDate: new Date().toISOString(), project: _shareProject };
                let uploadContent = JSON.stringify(exportData, null, 2);
                let passwordHash = null;
                const willEncrypt = !!(sharePassword || recoveryKey);
                if (willEncrypt) {
                    uploadContent = recoveryKey ? await encryptContentB(uploadContent, sharePassword, recoveryKey) : await encryptContent(uploadContent, sharePassword);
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
                        description: `阵容分享: ${fileName}` + (willEncrypt ? ' [加密]' : ''),
                        public: true,
                        files: { [fileName]: { content: uploadContent } }
                    })
                });

                if (!response.ok) throw new Error('上传失败');
                const data = await response.json();
                const scriptUrl = data.files[fileName]?.raw_url || `https://gist.githubusercontent.com/${data.id}/raw/${encodeURIComponent(fileName)}`;

                const nickname = localStorage.getItem('TFJL_UserName') || '匿名用户';
                const content = `分享阵容: ${fileName}\n${scriptUrl}`;
                const newMsg = {
                    content: content,
                    author: nickname,
                    time: Date.now(),
                    scriptUrl: scriptUrl,
                    expireMinutes: expireMinutes > 0 ? expireMinutes : null,
                    isEncrypted: !!willEncrypt,
                    shareType: 'project',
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
                    showPasswordReminder(fileName, sharePassword, '阵容已分享', recoveryKey);
                } else {
                    showToast('✅ 阵容已分享到需求墙！');
                }
                document.getElementById('projectMenu').style.display = 'none';
            } catch (err) {
                console.error('分享失败:', err);
                alert('分享失败: ' + err.message);
            }
        }

        // 导出当前项目到数据盘（固化成"所有人默认项目"用）：D:\withfriends\塔防精灵助手数据\projects\王城低配版.json
        // 🔴 已删除（2026-08-07）：原函数使用 Tauri v1 API（window.__TAURI__.invoke / .fs.mkdir / .fs.writeTextFile），
        // 实际项目中零调用入口（全项目 grep 无引用），纯死代码。如需此功能，请用「💾 全部备份」+ 手动把 JSON
        // 放到远程仓库 projects/wangcheng-dipin.json，或联系开发者手工固化默认项目。

        function importSingleProject() {
            if (!requireLogin()) return;
            document.getElementById('projectMenu').style.display = 'none';

            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json';
            input.onchange = function(e) {
                const file = e.target.files[0];
                if (!file) return;

                const reader = new FileReader();
                reader.onload = function(e) {
                    try {
                        const data = JSON.parse(e.target.result);
                        if (data.type !== 'tower-defense-project') {
                            alert('无效的项目文件！');
                            return;
                        }

                        // 弹出选择分类的对话框
                        showImportCategoryDialog(data);
                    } catch (err) {
                        alert('文件解析失败：' + err.message);
                    }
                };
                reader.readAsText(file);
            };
            input.click();
        }

        // 显示导入时的分类选择对话框
        // 🔴 2026-08-31 统一导入规范（所有导入入口同款流程）：
        //    ① 先选分类（含「➕ 新建分类…」，下拉里直接建，默认选分享自带的分类）
        //    ② 再选导入目标：「➕ 新建项目（命名导入）」置顶 / 该分类下现有项目（覆盖导入，二次确认）
        //    覆盖入口：文件导入 / 项目短码·#pg= 分享链接 / 需求墙一键导入 —— 全部走这一个弹窗
        function showImportCategoryDialog(data) {
            const old = document.getElementById('importCategoryModal');
            if (old) old.remove();
            window.pendingImportData = data;

            loadProjectListFromDB().then(projects => {
                const allProjects = projects || [];
                // 分类全集 = 已建分类 ∪ 本地项目出现过的分类 ∪ 分享自带分类（自带分类默认选中，导入即归位）
                const catSet = new Set(categories || []);
                allProjects.forEach(p => { if (p && p.category) catSet.add(p.category); });
                const projCat = (data.project && data.project.category) || '';
                if (projCat) catSet.add(projCat);
                const catList = Array.from(catSet).sort((a, b) => a.localeCompare(b, 'zh'));
                const defCat = projCat || catList[0] || '默认分类';

                const grouped = {};
                allProjects.forEach(p => {
                    const c = (p && p.category) || '默认分类';
                    if (!grouped[c]) grouped[c] = [];
                    grouped[c].push(p.name);
                });
                window.__importCatGrouped = grouped;

                const modal = document.createElement('div');
                modal.id = 'importCategoryModal';
                modal.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.8);z-index:10001;display:flex;align-items:center;justify-content:center;padding:20px;';

                const catOptionsHtml = catList.map(c => `<option value="${escapeHtml(c)}"${c === defCat ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('')
                    + '<option value="__NEWCAT__">➕ 新建分类…</option>';
                modal.innerHTML = `
                    <div style="background:#1a1a2e;border:2px solid rgba(255,215,0,0.5);border-radius:16px;padding:26px;max-width:500px;width:100%;">
                        <h3 style="margin:0 0 18px 0;color:#ffd700;text-align:center;">📥 导入项目</h3>
                        <div style="margin-bottom:13px;">
                            <label style="color:#fff;display:block;margin-bottom:7px;">① 项目分类：</label>
                            <select id="importCategorySelect" onchange="importCategoryChange()" title="先选分类；没有合适的可在下拉里直接新建" style="width:100%;padding:10px;border-radius:8px;border:1px solid rgba(255,215,0,0.3);background:#2a2a4a;color:#fff;font-size:1rem;">
                                ${catOptionsHtml}
                            </select>
                        </div>
                        <div style="margin-bottom:13px;">
                            <label style="color:#fff;display:block;margin-bottom:7px;">② 选择项目：</label>
                            <select id="importProjectSelect" onchange="importTargetChange()" title="新建项目（命名导入）置顶；选现有项目=覆盖导入（有二次确认）" style="width:100%;padding:10px;border-radius:8px;border:1px solid rgba(255,215,0,0.3);background:#2a2a4a;color:#fff;font-size:1rem;">
                            </select>
                        </div>
                        <div id="importNameRow" style="margin-bottom:13px;">
                            <label style="color:#fff;display:block;margin-bottom:7px;">新项目名称：</label>
                            <input id="importProjectName" value="${escapeHtml(data.project.name || '')}" style="width:100%;padding:10px;border-radius:8px;border:1px solid rgba(255,215,0,0.3);background:#2a2a4a;color:#fff;box-sizing:border-box;font-size:1rem;">
                        </div>
                        <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;margin-bottom:15px;font-size:0.85rem;color:rgba(255,255,255,0.7);">
                            <p style="margin:0 0 5px 0;">📋 项目信息：</p>
                            <p style="margin:0 0 3px 0;">• 我的手牌：${data.project.myHandCards?.length || 0} 张</p>
                            <p style="margin:0 0 3px 0;">• 队友手牌：${data.project.teammateHandCards?.length || 0} 张</p>
                            <p style="margin:0 0 3px 0;">• 参考图片：${data.project.referenceImages?.length || 0} 张</p>
                            <p style="margin:0;">• 脚本文件：${data.project.txtFiles?.length || 0} 个</p>
                        </div>
                        <div style="display:flex;gap:10px;">
                            <button onclick="confirmImport()" style="flex:1;padding:12px;background:linear-gradient(135deg,#4caf50,#2e7d32);color:white;border:none;border-radius:8px;cursor:pointer;font-size:1rem;">确认导入</button>
                            <button onclick="closeImportModal()" style="flex:1;padding:12px;background:#666;color:white;border:none;border-radius:8px;cursor:pointer;font-size:1rem;">取消</button>
                        </div>
                    </div>
                `;
                document.body.appendChild(modal);
                if (typeof attachSelectWheel === 'function') {
                    ['importCategorySelect', 'importProjectSelect'].forEach(id => attachSelectWheel(document.getElementById(id)));
                }
                rebuildImportProjectOptions(defCat);
                importTargetChange();
            }).catch(err => {
                console.error('加载项目列表失败:', err);
                alert('加载项目列表失败：' + (err && err.message || err));
            });
        }

        // 重建「② 选择项目」下拉：➕ 新建项目置顶，其余为该分类下现有项目（选中=覆盖导入，有二次确认）
        function rebuildImportProjectOptions(cat) {
            const sel = document.getElementById('importProjectSelect');
            if (!sel) return;
            const grouped = window.__importCatGrouped || {};
            let html = '<option value="__NEW__" style="color:#4ade80;font-weight:bold;">➕ 新建项目</option>';
            (grouped[cat] || []).slice().sort((a, b) => a.localeCompare(b, 'zh')).forEach(n => {
                html += `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`;
            });
            sel.innerHTML = html;
        }

        // ① 分类联动：切分类重建项目列表；选「➕ 新建分类…」弹输入框，创建后自动选中
        function importCategoryChange() {
            const sel = document.getElementById('importCategorySelect');
            if (!sel) return;
            if (sel.value === '__NEWCAT__') {
                const name = (typeof _importPromptNewCategory === 'function') ? _importPromptNewCategory() : null;
                if (!name) {
                    sel.value = sel.dataset.prevCat || (sel.options[0] && sel.options[0].value) || '';
                } else {
                    let exists = false;
                    for (const o of sel.options) { if (o.value === name) { exists = true; break; } }
                    if (!exists) {
                        const opt = document.createElement('option');
                        opt.value = name; opt.textContent = name;
                        sel.insertBefore(opt, sel.querySelector('option[value="__NEWCAT__"]'));
                    }
                    sel.value = name;
                }
            }
            sel.dataset.prevCat = sel.value;
            rebuildImportProjectOptions(sel.value);
            importTargetChange();
        }

        // ② 目标联动：选「新建项目」显示命名框；选现有项目收起命名框（覆盖前有二次确认）
        function importTargetChange() {
            const sel = document.getElementById('importProjectSelect');
            const row = document.getElementById('importNameRow');
            if (!sel || !row) return;
            row.style.display = (sel.value === '__NEW__') ? 'block' : 'none';
        }

        function confirmImport() {
            const data = window.pendingImportData;
            if (!data) return;

            const catSel = document.getElementById('importCategorySelect');
            const projSel = document.getElementById('importProjectSelect');
            const nameInput = document.getElementById('importProjectName');
            if (!catSel || !projSel || !nameInput) return;

            const category = catSel.value;
            const target = projSel.value;
            const newName = nameInput.value.trim();

            if (target === '__NEW__' && !newName) {
                alert('请填写新项目名称！');
                nameInput.focus();
                return;
            }

            // 覆盖现有项目：二次确认（该项目全部数据会被分享内容替换）
            if (target !== '__NEW__') {
                if (!confirm('将把分享内容覆盖导入到项目「' + target + '」（分类：' + category + '）。\n该项目的阵容/脚本/记事本/参考图都会被替换！确定继续？')) return;
            }

            const finalName = (target === '__NEW__') ? newName : target;

            // 检查是否已存在同名项目（仅新建路径需要，覆盖路径上面已确认）
            loadProjectListFromDB().then(allProjects => {
                const exists = allProjects.find(p => p.name === finalName && (p.category || '默认分类') === category);
                if (exists && target === '__NEW__') {
                    if (!confirm('分类「' + category + '」下已存在同名项目「' + finalName + '」，是否覆盖？')) return;
                    deleteProjectFromDB(finalName, category);
                }

                // 更新项目名称和分类
                data.project.name = finalName;
                data.project.category = category;

                // 直接保存项目数据（包含参考图片和脚本文件）
                if (typeof showToast === 'function') showToast('⏳ 正在恢复项目「' + finalName + '」…');
                saveProjectToDBDirect(data.project).then(() => {
                    // 导入分类不在分类表（分享自带分类）时补录落库，主界面分类下拉才能选到
                    if (category && Array.isArray(categories) && !categories.includes(category)) {
                        categories.push(category);
                        try { localStorage.setItem('tfjl_categories', JSON.stringify(categories)); } catch (e) {}
                        saveCategories().catch(() => {});
                    }
                    refreshProjectSelectors();
                    showImportSuccessModal(finalName, category);
                    // 刷新下拉后把选中切到刚导入的项目，并自动加载到工作区，避免"重启才出来"
                    setTimeout(() => {
                        const sel = document.getElementById('projectSelector1');
                        if (sel) sel.value = finalName;
                        const csel = document.getElementById('categorySelector1');
                        if (csel && category) csel.value = category;
                        loadProjectFromDB(finalName).then(() => {
                            if (typeof showToast === 'function') showToast('✅ 已恢复并打开项目「' + finalName + '」');
                        }).catch(err => {
                            if (typeof showToast === 'function') showToast('✅ 项目已保存「' + finalName + '」，请在下拉选择打开');
                        });
                    }, 150);
                }).catch(err => {
                    console.error('恢复项目失败', err);
                    if (typeof showToast === 'function') showToast('❌ 恢复项目失败：' + (err && err.message ? err.message : err));
                });

                closeImportModal();
            });
        }

        // 导入成功后的醒目提示：明确告知导入到了哪个分类
        function showImportSuccessModal(name, category) {
            const m = document.createElement('div');
            m.id = 'importSuccessModal';
            m.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.82);z-index:10002;display:flex;align-items:center;justify-content:center;padding:20px;';
            m.onclick = function(e) { if (e.target === m) m.remove(); };
            m.innerHTML = `
                <div style="background:linear-gradient(135deg,#16213e,#1a1a2e);border:3px solid #4caf50;border-radius:18px;padding:34px 30px;max-width:460px;width:100%;text-align:center;box-shadow:0 0 45px rgba(76,175,80,0.55);">
                    <div style="font-size:3.2rem;line-height:1;margin-bottom:8px;">✅</div>
                    <h2 style="margin:0 0 16px;color:#4caf50;font-size:1.55rem;">导入成功！</h2>
                    <p style="margin:0 0 6px;color:#fff;font-size:1.05rem;">项目「<b style="color:#ffd700;">${escapeHtml(name)}</b>」</p>
                    <p style="margin:0 0 24px;color:#fff;font-size:1.05rem;">已导入到分类：<b style="color:#ffd700;font-size:1.3rem;">【${escapeHtml(category)}】</b></p>
                    <button onclick="document.getElementById('importSuccessModal').remove()" style="padding:12px 40px;background:linear-gradient(135deg,#4caf50,#2e7d32);color:#fff;border:none;border-radius:10px;cursor:pointer;font-size:1.05rem;font-weight:bold;">知道了</button>
                </div>`;
            document.body.appendChild(m);
        }

        // 直接保存项目数据到数据库（不依赖全局变量）
        function saveProjectToDBDirect(projectData) {
            return new Promise((resolve, reject) => {
                if (!db) {
                    reject('DB not initialized');
                    return;
                }

                const transaction = db.transaction([STORE_NAME], 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.put(projectData);

                request.onsuccess = function() {
                    persistProjectsToDisk();
                    resolve();
                };

                request.onerror = function(event) {
                    reject(event.target.error);
                };
            });
        }

        // 仅获取项目数据（不影响当前项目状态，不更新界面）
        function getProjectFromDB(projectName) {
            return new Promise((resolve, reject) => {
                if (!db) {
                    reject('DB not initialized');
                    return;
                }

                const transaction = db.transaction([STORE_NAME], 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.get(projectName);

                request.onsuccess = function(event) {
                    resolve(event.target.result);
                };

                request.onerror = function(event) {
                    reject(event.target.error);
                };
            });
        }

        function closeImportModal() {
            const modal = document.getElementById('importCategoryModal');
            if (modal) modal.remove();
            window.pendingImportData = null;
        }
        