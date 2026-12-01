/* 英雄图鉴 —— 独立模块，与 app-core.js 完全解耦。
 * 数据源：游戏官方数据（微信小游戏缓存的 staticTableData 配置表 + resources 资源包，
 *         以及官方资源 CDN），由 scripts/sync-hero-deck.mjs 解析生成 data/hero-deck/ 下的
 *         hero-snapshot.json / hero-assets.json 与立绘图集、铭牌图集。
 * 还原游戏「英雄图鉴」页面：金框卡片 + 图集切片立绘 + 搜索/排序/按品质 + 详情。
 * 说明：Spine 模型由官方 resources bundle 提取，部署站上详情面板自动回退为立绘展示。
 */
(function () {
  const OCCUPATION = { 1: ['战士', '⚔️'], 2: ['猎人', '🏹'], 3: ['法师', '🔮'], 4: ['牧师', '✨'], 5: ['召唤', '🐾'], 6: ['精灵', '🌿'], 7: ['熊猫', '🐼'], 8: ['工程', '⚙️'], 9: ['术士', '👻'], 10: ['龙族', '🐉'] }
  const QUALITY = {
    1: { name: '绿', c1: '#57b96a', c2: '#2c7a42', t: '#bff0c8' },
    2: { name: '蓝', c1: '#54a3e8', c2: '#2f6bb0', t: '#bfe0ff' },
    3: { name: '紫', c1: '#b06ae0', c2: '#76448f', t: '#e6c8ff' },
    4: { name: '金', c1: '#ffc84d', c2: '#d99310', t: '#ffe9b8' }
  }
  const ASSET_BASE = 'data/hero-deck/assets/'
  let snap = null
  let heroes = []
  let allForms = {}
  let cache = null
  let state = { kw: '', q: 0, sort: 0 } // sort: 0品质默认 1按名称 2按品质

  function baseUrl() {
    const s = document.querySelector('script[src*="admin-hero-codex.js"]')
    let b = ''
    if (s) { b = s.src.split('?')[0]; b = b.slice(0, b.lastIndexOf('/') + 1) }
    return b
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  }
  async function getData() {
    if (cache) return cache
    const r = await fetch(baseUrl() + 'data/hero-deck/hero-snapshot.json')
    snap = await r.json()
    allForms = snap.allForms || {}
    heroes = Object.values(snap.heroData || {})
    await nameplateMeta()
    cache = true
    return heroes
  }

  /* 图集切片：portraitFile=图集路径，portraitRect=[x,y,w,h]。w=显示宽度，按比例缩放。 */
  function portraitHTML(h, w, extra) {
    const r = h.portraitRect || [0, 0, 204, 198]
    const scale = w / r[2]
    const ht = Math.round(r[3] * scale)
    const url = baseUrl() + ASSET_BASE + (h.portraitFile || '')
    return `<div style="width:${w}px;height:${ht}px;overflow:hidden;border-radius:6px;${extra || ''}">` +
      `<div style="width:${r[2]}px;height:${r[3]}px;background:url('${url}') -${r[0]}px -${r[1]}px no-repeat;transform:scale(${scale});transform-origin:0 0;"></div></div>`
  }

  function fuseCount(h) {
    const f = allForms[h.id] && allForms[h.id].fuses
    return f ? f.length : 1
  }

  function cardHTML(h) {
    const Q = QUALITY[h.heroColor] || QUALITY[1]
    const occ = OCCUPATION[h.occupation] || ['—', '❔']
    const n = fuseCount(h)
    return `<div class="hdc-card" data-id="${esc(h.id)}" style="position:relative;width:152px;border:3px solid #8a5a1c;border-radius:12px;
      background:linear-gradient(180deg,#e9a63b,#c97f16);padding:3px;cursor:pointer;transition:transform .12s;">
      <div style="position:relative;background:linear-gradient(180deg,#f8d878,#f0b43c);border-radius:8px;padding:18px 6px 0;display:flex;flex-direction:column;align-items:center;min-height:196px;">
        <div style="position:absolute;top:-9px;left:50%;transform:translateX(-50%);z-index:2;white-space:nowrap;
          background:linear-gradient(180deg,#ffc63f,#e89a12);border:2px solid #ffd76b;border-radius:9px;padding:2px 10px;
          color:#5a2a08;font-weight:800;box-shadow:0 2px 6px rgba(0,0,0,.35);">${nameSpriteHTML(h, 24)}</div>
        <div style="position:absolute;top:4px;left:5px;z-index:2;width:26px;height:26px;border-radius:50%;
          background:radial-gradient(circle at 35% 30%,#3b4b66,#1c2637);border:2px solid #d9a441;
          display:flex;align-items:center;justify-content:center;font-size:.85rem;" title="${occ[0]}">${occ[1]}</div>
        ${portraitHTML(h, 128, 'margin-top:6px;box-shadow:0 2px 6px rgba(0,0,0,.35);')}
        <div style="position:absolute;bottom:30px;left:7px;z-index:2;width:30px;height:32px;
          clip-path:polygon(50% 100%,100% 72%,100% 12%,0 12%,0 72%);
          background:linear-gradient(180deg,#ffd968,#e0a01e);border-radius:6px 6px 4px 4px;
          display:flex;align-items:center;justify-content:center;color:#7a1f10;font-weight:800;font-size:.8rem;
          text-shadow:0 1px 0 rgba(255,255,255,.5);" title="融合段数">${n}</div>
        <div style="width:100%;margin-top:6px;border-radius:0 0 6px 6px;background:linear-gradient(180deg,#5a3410,#6e4415);
          color:#fff3d6;font-size:.72rem;font-weight:700;display:flex;align-items:center;justify-content:space-between;padding:2px 8px;">
          <span>0/${n}</span><span style="color:#ffd968;">⬆</span>
        </div>
      </div>
      <div data-q="${h.heroColor}" style="position:absolute;inset:0;border-radius:12px;pointer-events:none;
        box-shadow:inset 0 0 0 2px ${Q.c1}55;"></div>
    </div>`
  }

  function filterSort() {
    let list = heroes.slice()
    const kw = state.kw.trim().toLowerCase()
    if (kw) list = list.filter((h) => {
      const occ = OCCUPATION[h.occupation] || ['']
      return (h.name || '').toLowerCase().includes(kw)
        || String(occ[0]).toLowerCase().includes(kw)
        || (h.modelFolder || '').toLowerCase().includes(kw)
        || (h.modelFiles || []).some((f) => String(f).toLowerCase().includes(kw))
    })
    if (state.q) list = list.filter((h) => Number(h.heroColor) === state.q)
    if (state.sort === 1) list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh'))
    else if (state.sort === 2) list.sort((a, b) => (b.heroColor - a.heroColor) || String(a.name).localeCompare(String(b.name), 'zh'))
    else list.sort((a, b) => (b.heroColor - a.heroColor) || (Number(a.id) - Number(b.id)))
    return list
  }

  function renderGrid() {
    const grid = document.getElementById('hdcGrid')
    const tip = document.getElementById('hdcCount')
    if (!grid) return
    const list = filterSort()
    tip.textContent = `共 ${list.length} 位英雄 · 数据表 · 图片素材`
    grid.innerHTML = list.map(cardHTML).join('')
  }

  function detailHTML(h) {
    const Q = QUALITY[h.heroColor] || QUALITY[1]
    const occ = OCCUPATION[h.occupation] || ['—', '❔']
    const form = allForms[h.id] || {}
    const UI = baseUrl() + 'data/hero-deck/ui/'
    const n = fuseCount(h)
    // 品质配色盾牌（等级/阶段数字）
    const shield = (num, sz) => `<span style="display:inline-flex;align-items:center;justify-content:center;flex:none;
      width:${sz}px;height:${Math.round(sz * 1.14)}px;clip-path:polygon(50% 100%,100% 74%,100% 10%,0 10%,0 74%);
      background:linear-gradient(180deg,${Q.c1},${Q.c2});box-shadow:0 1px 3px rgba(0,0,0,.45);color:#fff;font-weight:800;
      font-size:${Math.round(sz * 0.44)}px;text-shadow:0 1px 2px rgba(0,0,0,.6);">${num}</span>`
    // 升级预览：阶段 > 1 的解锁项（天赋名优先，退回被动档位文案）
    const tiers = (h.tiers || []).filter(t => Number(t.level) > 1).map(t => `
      <div style="display:flex;gap:9px;align-items:flex-start;padding:6px 8px;margin-bottom:5px;background:rgba(255,255,255,.06);border-radius:7px;">
        ${shield(t.level, 26)}
        <div style="flex:1;font-size:.78rem;line-height:1.5;color:rgba(255,255,255,.85);">
          <b style="color:#ffe9b8;">${esc(t.talentName || '阶段 ' + t.level)}</b>：${esc(t.talentDesc || t.passiveFull || t.passiveInitial || '')}
        </div>
      </div>`).join('')
    const skins = (form.skins || []).filter(s => s.model).map(s => `
      <button class="hdc-skinplay" data-model="${esc(s.model)}" style="display:flex;gap:8px;align-items:center;width:100%;padding:6px 8px;margin-bottom:4px;border:none;border-radius:7px;background:rgba(255,255,255,.06);color:#fff;cursor:pointer;text-align:left;">
        ${s.hasPortrait ? portraitHTML(s, 40) : ''}
        <span style="font-size:.78rem;color:#ffe9b8;">${esc(s.name)}</span>
      </button>`).join('')
    const attrRow = (ico, k, v) => `<div style="display:flex;gap:8px;align-items:center;padding:5px 8px;margin-bottom:4px;background:rgba(255,255,255,.05);border-radius:7px;">
      <span style="flex:none;width:22px;text-align:center;">${ico}</span>
      <span style="flex:none;width:52px;color:rgba(255,255,255,.55);font-size:.76rem;">${k}</span>
      <span style="flex:1;font-size:.8rem;color:rgba(255,255,255,.9);">${v}</span></div>`
    return `
      <div style="position:relative;width:992px;height:560px;border-radius:16px;overflow:hidden;background:#0e1c30 url('${UI}hero-detail-bg.png') center/cover no-repeat;box-shadow:0 10px 40px rgba(0,0,0,.6);">
        <button id="hdcDetailClose" style="position:absolute;top:10px;right:12px;z-index:30;background:rgba(0,0,0,.35);border:none;color:#fff;width:30px;height:30px;border-radius:50%;cursor:pointer;font-size:1rem;">✕</button>
        <div style="position:absolute;inset:0;z-index:2;">
          <canvas id="hdcSpine" style="width:100%;height:100%;display:block;"></canvas>
          <img src="${UI}hero-ground-shadow.png" alt="" style="position:absolute;left:50%;top:76%;transform:translate(-50%,-50%);width:300px;opacity:.55;pointer-events:none;">
        </div>
        <div id="hdcSpineStatus" style="position:absolute;left:14px;bottom:56px;z-index:20;display:none;font-size:.7rem;color:rgba(255,255,255,.65);background:rgba(0,0,0,.4);padding:2px 8px;border-radius:6px;"></div>
        <div style="position:absolute;left:16px;top:12px;z-index:10;width:340px;display:flex;flex-direction:column;gap:9px;">
          <div style="pointer-events:none;">
            <div style="position:relative;display:inline-block;min-width:250px;padding:10px 18px 8px 52px;clip-path:polygon(0 0,100% 0,94% 100%,0 100%);background:linear-gradient(180deg,#ffc63f,#e89a12);box-shadow:0 2px 8px rgba(0,0,0,.4);">
              <span style="position:absolute;left:-4px;top:50%;transform:translateY(-50%);">${shield(n, 40)}</span>
              <div style="font-size:1.35rem;font-weight:800;color:#fff;text-shadow:0 2px 0 rgba(140,60,0,.55),0 0 6px rgba(0,0,0,.35);">${nameSpriteHTML(h, 30)}</div>
            </div>
            <div style="display:flex;align-items:center;gap:7px;margin-top:7px;">
              <span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#3b4b66,#1c2637);border:2px solid #d9a441;font-size:.95rem;">${occ[1]}</span>
              <b style="font-size:.9rem;text-shadow:0 1px 2px rgba(0,0,0,.6);">${occ[0]}</b>
              ${h.heroDesc ? `<span style="font-size:.8rem;color:#dbe7ff;text-shadow:0 1px 2px rgba(0,0,0,.6);">${esc(h.heroDesc)}</span>` : ''}
            </div>
          </div>
          ${h.skillDesc ? `<div style="pointer-events:none;background:linear-gradient(180deg,rgba(38,80,150,.88),rgba(22,48,96,.88));border:1px solid rgba(120,180,255,.35);border-radius:9px;padding:9px 12px;">
            <span style="float:left;width:20px;height:20px;margin-right:8px;border:2px solid #9fd0ff;border-radius:4px;position:relative;"><i style="position:absolute;inset:4px;background:#9fd0ff;clip-path:polygon(0 0,100% 50%,0 100%);"></i></span>
            <div style="overflow:hidden;font-size:.82rem;line-height:1.55;color:#eaf2ff;text-shadow:0 1px 2px rgba(0,0,0,.5);">${esc(h.skillDesc)}</div>
          </div>` : ''}
          ${(h.passiveDesc || h.passiveDesc2) ? `<div style="pointer-events:none;background:linear-gradient(180deg,rgba(24,52,94,.88),rgba(14,32,64,.88));border:1px solid rgba(120,180,255,.3);border-radius:9px;padding:9px 12px;">
            ${h.passiveDesc ? `<div style="display:flex;gap:8px;margin-bottom:6px;"><img src="${UI}star-initial.png" style="flex:none;width:20px;height:20px;" alt=""><div style="font-size:.8rem;line-height:1.5;color:#eaf2ff;">初始被动 ${esc(h.passiveDesc)}</div></div>` : ''}
            ${h.passiveDesc2 ? `<div style="display:flex;gap:8px;"><img src="${UI}star-full.png" style="flex:none;width:20px;height:20px;" alt=""><div style="font-size:.8rem;line-height:1.5;color:#eaf2ff;">满星被动 ${esc(h.passiveDesc2)}</div></div>` : ''}
          </div>` : ''}
        </div>
        <div style="position:absolute;right:14px;top:14px;bottom:64px;z-index:10;width:322px;display:flex;flex-direction:column;background:rgba(10,22,44,.92);border:1px solid rgba(120,180,255,.35);border-radius:11px;overflow:hidden;">
          <div id="hdcTabs" style="display:flex;flex:none;">
            <button class="hdc-tab is-on" data-tab="attr" style="flex:1;padding:9px 0;border:none;cursor:pointer;font-size:.85rem;font-weight:700;color:#fff;background:linear-gradient(180deg,#2f6fd6,#2456ad);">属性详情</button>
            <button class="hdc-tab" data-tab="up" style="flex:1;padding:9px 0;border:none;cursor:pointer;font-size:.85rem;font-weight:700;color:rgba(255,255,255,.65);background:rgba(255,255,255,.06);">升级预览</button>
          </div>
          <div id="hdcTabAttr" style="flex:1;overflow-y:auto;padding:10px;">
            ${attrRow(occ[1], '职业', occ[0])}
            ${h.heroDesc ? attrRow('🎯', '定位', esc(h.heroDesc.replace(/^定位[：:]\s*/, ''))) : ''}
            ${attrRow('💎', '品质', Q.name + '品质')}
            ${attrRow('🔗', '融合', n + ' 段')}
            ${(form.skins || []).filter(s => s.model).length ? attrRow('🎽', '皮肤', (form.skins || []).filter(s => s.model).length + ' 款可切换') : ''}
            ${h.heroDesc ? attrRow('📖', '图鉴', esc(h.heroDesc)) : ''}
          </div>
          <div id="hdcTabUp" style="flex:1;display:none;overflow-y:auto;padding:10px;">
            ${tiers || '<div style="color:rgba(255,255,255,.5);font-size:.8rem;padding:10px;">暂无升级阶段数据</div>'}
          </div>
        </div>
        <div style="position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:10;display:flex;gap:16px;">
          <button id="hdcSkinBtn" title="切换皮肤" style="width:46px;height:46px;border-radius:50%;border:2px solid #d9a441;background:radial-gradient(circle at 35% 30%,#3b4b66,#1c2637);cursor:pointer;display:flex;align-items:center;justify-content:center;">
            <img src="${UI}skin.png" style="width:26px;height:26px;" alt="皮肤">
          </button>
          <button id="hdcAnimBtn" title="切换动画（idle / attack）" style="width:46px;height:46px;border-radius:50%;border:2px solid #d9a441;background:radial-gradient(circle at 35% 30%,#3b4b66,#1c2637);cursor:pointer;display:flex;align-items:center;justify-content:center;color:#ffd76b;font-size:1.05rem;font-weight:800;">▶</button>
        </div>
        <div id="hdcSkinPop" style="display:none;position:absolute;right:14px;bottom:66px;z-index:25;width:300px;max-height:300px;overflow-y:auto;background:rgba(10,22,44,.96);border:1px solid rgba(120,180,255,.4);border-radius:10px;padding:8px;">
          <div style="font-size:.78rem;color:#ffd76b;font-weight:700;margin-bottom:6px;">选择皮肤</div>
          <button class="hdc-skinplay" data-model="" style="display:flex;gap:8px;align-items:center;width:100%;padding:6px 8px;margin-bottom:4px;border:none;border-radius:7px;background:rgba(255,255,255,.06);color:#fff;cursor:pointer;text-align:left;">
            <span style="font-size:.78rem;color:#ffe9b8;">默认 · ${esc(h.name)}</span>
          </button>
          ${skins}
        </div>
      </div>`
  }

  /* —— Spine 播放（复用 spine-hero.js 的成熟播放器与既有 data/hero-spine 资源，零新增入库）—— */
  let _spineIdxPromise = null
  function spineIndex() {
    if (_spineIdxPromise) return _spineIdxPromise
    // 🔴 2026-10-27 桌面端 __heroSpineIndex 可能来自本地旧皮肤包（缺 modelFxKeep 等新配置，
    //   例：苏小妹风车槽 fx/suxiaomei08 会被 fx 规则误删）。这里统一用线上索引做一次
    //   「字段补齐」后再返回（资源 URL 仍走本地 base，只同步配置数值），离线时静默降级。
    _spineIdxPromise = (async () => {
      let j = window.__heroSpineIndex
      if (!j) {
        try { j = await (await fetch(baseUrl() + 'data/hero-spine/index.json?t=' + Date.now())).json() } catch (e) { j = null }
      }
      let _gotOnline = false
      try {
        // 🔴 2026-11-04 带时间戳回源：sw.js 曾对 index.json 走 cacheFirst 且无视 cache:'no-store'，
        //   桌面端因此一直拿到旧清单，补配置补了个寂寞（死神飞起 / 精灵本体被 dedupe 删）。
        const jo = await (await fetch(baseUrl() + 'data/hero-spine/index.json?t=' + Date.now(), { cache: 'no-store' })).json()
        if (jo && typeof jo === 'object') _gotOnline = true
        if (j && jo && typeof jo === 'object') {
          for (const k of Object.keys(jo)) {
            const o = jo[k]
            if (!o || typeof o !== 'object' || !j[k]) continue
            if (o.modelFxKeep != null && j[k].modelFxKeep == null) j[k].modelFxKeep = o.modelFxKeep
            if (o.scale != null && j[k].scale == null) j[k].scale = o.scale
            if (o.offsetX != null && j[k].offsetX == null) j[k].offsetX = o.offsetX
            // 🔴 2026-10-28 补：modelHideSlots/hideSlots 也必须从线上索引补齐，
            //   否则本地旧皮肤包（缺这两项）被 spineIndex() 写回 __heroSpineIndex 时会把
            //   已合并的 modelHideSlots 丢掉 → 死神 fashi 的 shen01/shen02 特效槽不再隐藏 → 飞起。
            //   与 modelFxKeep 同一来源、同一补齐逻辑（资源 URL 仍走本地 base，只同步配置数值）。
            // 🔴 2026-11-04 改为「逐模型键合并」：旧本地包可能只有部分模型（如仅 fashi），
            //   原来只在整项为 null 时才补 → 新增模型（jingling 的 玉玺/令牌/金饭碗）永远补不进来。
            if (o.modelHideSlots && typeof o.modelHideSlots === 'object') {
              j[k].modelHideSlots = Object.assign({}, j[k].modelHideSlots || {}, o.modelHideSlots)
            }
            if (o.modelFxKeep && typeof o.modelFxKeep === 'object') {
              j[k].modelFxKeep = Object.assign({}, j[k].modelFxKeep || {}, o.modelFxKeep)
            }
            if (o.hideSlots != null && j[k].hideSlots == null) j[k].hideSlots = o.hideSlots
            // 🔴 2026-11-04 新补：modelNoDedupe 之前完全不在补齐名单内 →
            //   桌面端拿旧本地包索引时 dedupe 仍为 true，光精灵 玉玺/令牌/金饭碗 的
            //   本体（yuxi）与阴影同骨骼，被 demo 当「重复槽」整槽删掉 → 面板只剩飘带/空白。
            // 🔴 2026-11-05 改为「数组并集」：旧逻辑只在本地整项缺失时才补，但本地旧包
            //   已有 3 项旧值（玉玺/令牌/金饭碗），线上新增的精灵皮肤（太平符咒/紫金铃铛/
            //   星光宝盒/月光宝盒/绝影）永远补不进来 → 图鉴侧 dedupe 仍误删本体。
            //   与 modelHideSlots 同样逐项合并：线上优先、本地独有项保留、去重。
            if (Array.isArray(o.modelNoDedupe)) {
              const _cur = Array.isArray(j[k].modelNoDedupe) ? j[k].modelNoDedupe : []
              j[k].modelNoDedupe = Array.from(new Set(_cur.concat(o.modelNoDedupe)))
            }
            // 🟢 2026-11-04 顺带把「模型清单/贴图页数」也逐键合并：
            //   本地旧包缺新增皮肤（金饭碗/孔明灯/紫金铃铛/水人）时，图鉴的皮肤下拉与尺寸计算才能对齐线上。
            if (o.models && typeof o.models === 'object') {
              j[k].models = Object.assign({}, j[k].models || {}, o.models)
            }
            if (o.modelPngs && typeof o.modelPngs === 'object') {
              j[k].modelPngs = Object.assign({}, j[k].modelPngs || {}, o.modelPngs)
            }
          }
        }
        // 本地索引缺失的英雄目录直接采用线上条目（资源加载失败会走既有回退）
        if (j && jo) for (const k of Object.keys(jo)) if (!j[k]) j[k] = jo[k]
      } catch (e) {}
      window.__heroSpineIndex = j || window.__heroSpineIndex || {}
      // 🟢 2026-11-04 标记「清单已含线上配置」：详情弹窗 _idxPromise 只复用带此标记的清单，
      //   否则桌面端会一直沿用本地旧包索引（缺 modelHideSlots/modelNoDedupe）。
      if (j && typeof j === 'object' && _gotOnline) window.__heroSpineIdxOnline = true
      return window.__heroSpineIndex
    })()
    return _spineIdxPromise
  }
  // 🟢 2026-10-25 逐模型 fitPadding 覆写（仅登记「统一 pad 下观感明显不齐」的模型）。
  //   图鉴画布与详情弹窗比例不同，数值以本画布实测为准，不照搬 app-core 的 0.58 基线。
  const FIT_PAD_BY_MODEL = {"xiaolupifu2":0.684,"xiaolupifu":0.684,"bingnvpifu2":0.62,"jinshejing":0.618,"chunsanshiniang":0.614,"baifamonv":0.616,"wanshenglieshou":0.616,"feidie":0.598,"shenhaimogui":0.537,"nvwang_bingxue":0.686,"erlangshen":0.609,"lujunyi":0.607,"huanjinglingpifu":0.518,"kongmingdeng":0.518,"xiongmao_shengdan":0.698,"diting":0.6,"yegucheng":0.6,"yangzhi":0.6,"shenlongpifu":0.901,"yueguangbaohe01":0.601,"yueguangbaohe02":0.608,"jueying":0.61,"ayuya":0.512,"houyipifu1":0.511,"houyipifu2":0.512,"taipinglehouyi":0.511,"bodaerduo":0.512,"yanqing":0.595,"aishenpifu":0.602,"qiuwang":0.598,"nezha":0.601,"gangquan":0.598,"sanhaoji":0.598,"luzhishen":0.6,"guijiaoqi":0.6,"baoxiangui":0.6,"baokupifu01":0.6,"baokupifu02":0.598,"jianzhong":0.618,"rigui":0.616,"hunjinglingpifu":0.558,"daocaoren":0.6,"wugongjing":0.608,"tieshangongzhu":0.604,"zuoci":0.6,"shiliujie":0.6,"ligonggong":0.6,"qitiandasheng1":0.598,"qitiandasheng2":0.598,"qitiandasheng3":0.598,"zhizunbao":0.598,"dashengtaipingle":0.601,"luxiaofeng":0.573,"zhouyu":0.569,"wudujiaozhu":0.569,"hanbingzhenqi":0.592,"fashi":0.71,"sishenpifu":0.66,"sishenpifu2":0.66,"pingyizhi":0.66}
  // 死神默认模型 fashi 的紧包围盒底部还有一段留白，套统一 0.76 会让脚底浮在台面上方
  // （实测 0.721，而皮肤是 0.759）→ 把锚点下移补回这段留白。
  // 🟢 2026-10-27 修正：fashi 的 idle 自带大幅上下浮动（实测脚底 0.7643~0.7982、身高 0.616~0.684），
  //    原 0.80 是按「单帧(起播相位)」标定的，浮动到低相位时脚底 0.798 已压到石台下沿 80%（台体正面），
  //    观感即「陷进台子/又还原了」。改为按最低相位标定：0.78 → 脚底区间 0.744~0.778，
  //    整体落在可站立台面 72%~80% 内，且中值 ~0.761 贴台面中心 76%（三个皮肤稳定 0.7589~0.7607 不受影响）。
  // 🟢 2026-11-03 用户反馈「面板里默认皮肤飞起、万圣节/粉色南瓜偏移石台」→ 面板实测（992×496 画布）：
  //    基准英雄（女王/圣骑/剑客/火炮/小野/一指名医）脚底稳定 0.750；fashi 0.78 → 0.738~0.762（高点偏高 1.2%），
  //    sishenpifu/sishenpifu2 走默认 0.76 → 0.744（偏高 0.6%）。按实测下移：fashi 0.78→0.79（区间 0.748~0.772），
  //    万圣节/粉色南瓜补 0.766 → 0.750 与基准齐平；一指名医本就是 0.750，未动。
  const ANCHOR_FEET_BY_MODEL = {"huanyingcike":0.826,"xiaolupifu2":0.786,"xiaolupifu":0.786,"jianna":0.778,"najiapifu":0.776,"fengxingzhe":0.79,"feiji1":0.853,"feidie":0.826,"wushi":0.778,"jingling1":0.781,"jingling2":0.799,"baohulu_lei":0.774,"taipingfuzhou":0.826,"yougui":0.776,"jingling3":0.837,"huniu":0.776,"jingling4":0.78,"jingling6_1":0.78,"yueguangbaohe01":0.778,"yueguangbaohe02":0.78,"houyi":0.759,"songshupifu":0.774,"xiaolifeidao":0.792,"caijingling":0.808,"tujingling":0.781,"tujinglingpifu01":0.785,"tujinglingpifu02":0.785,"guichengxiang01":0.773,"guichengxiang02":0.773,"aishen":0.774,"baijingjing":0.774,"jingling7":0.806,"fenghuang":0.826,"bingjingling":0.794,"lanlianhua":0.796,"zhangfei":0.78,"qianshuiting":0.821,"qianshuitingpifu":0.815,"bingniao":0.794,"xuemo":0.776,"fashi":0.79,"sishenpifu":0.766,"sishenpifu2":0.766}
  // pad 无效的模型（包围盒极宽，fitByHeight 的 min() 被宽度项卡住）改用 scale 直接缩放
  const SCALE_BY_MODEL = {"jianongpao":0.72,"huopaopifu":0.72,"xiaolifeidao":0.95,"shangfangbaojian":1.003,"tujinglingpifu02":0.946,"leifengta":1.024,"chushouguai":1.049,"lanlianhua":0.95,"xiongmao_shengdan":0.928,"houyi":0.494,"ayuya":0.621,"houyipifu1":0.623,"houyipifu2":0.623,"taipinglehouyi":0.623,"bodaerduo":0.623,"gangquan":0.736,"sanhaoji":0.736,"luzhishen":0.763,"guijiaoqi":0.727,"leibao":0.98,"daocaoren":0.734,"wugongjing":0.727,"tieshangongzhu":0.731,"zuoci":0.731,"shiliujie":0.734,"ligonggong":0.731,"qitiandasheng1":0.734,"qitiandasheng2":0.806,"qitiandasheng3":0.749,"zhizunbao":0.738,"dashengtaipingle":0.734,"shenhulu_guang":0.985,"jingling3":1.007,"baohulu_an":0.997,"mohulu":0.982,"luxiaofeng":0.965,"tianshi":1.005}
  // 🟢 2026-11-05 横向定心覆写（世界单位，正值 = 取景中心右移 → 画面左移）。
  //   死神「万圣节/粉色南瓜」整张图只有一个附件 idle/a0000，左侧长柄镰刀把包围盒拉宽，
  //   按包围盒居中会把人物本体推到石台右侧：实测脚底触地中心 0.5334/0.5355（石台中心应 0.500）。
  //   该模型无法按槽分离挂件（visN=1），故按模型给固定横向取景偏移把本体拉回石台中心。
  //   992×496 画布 zoom≈1.37，需左移 ≈35px ⇒ 35/1.37 ≈ 25 世界单位。
  //   🟢 2026-12-01 虚空兽·女王(zhizhunvwang)：本体带巨大左伸挂件，vbBody 取景中心仍把人物推离石台，
  //      图鉴实测躯干中心 0.438（默认皮肤基准 0.513，偏左 75px）→ 负值=画面右移；
  //      A/B 实测 -68 → cx=0.513 与基准齐平（992×560 画布）。
  const OFFSET_X_BY_MODEL = {"sishenpifu":25,"sishenpifu2":25,"huopaopifu":0,"xiaolifeidao":52,"zhizhunvwang":-68}
  // 🟢 2026-10-27 单一数据源：把图鉴这套完整校准表共享给「英雄详情弹窗 / 卡牌设置弹窗」。
  //    此前弹窗只有 4+1 条私有小表，与图鉴 ~90 条实测表长期漂移（死神 fashi：图鉴 0.71/0.78
  //    而弹窗 0.78/0.76），同一模型在两个入口大小/站位不一致 → 用户看到「死神又飞起来了」。
  //    这里把**同一个表对象**挂到全局，spine-hero.fitOptions 运行时读取，二者不可能再分叉。
  window.__SPINE_FIT_TABLES = {
    FIT_PAD_BY_MODEL: FIT_PAD_BY_MODEL,
    ANCHOR_FEET_BY_MODEL: ANCHOR_FEET_BY_MODEL,
    SCALE_BY_MODEL: SCALE_BY_MODEL,
    OFFSET_X_BY_MODEL: OFFSET_X_BY_MODEL
  }
  let _lastSpineCanvas = null
  let _spineRetry = 0
  // 🟢 2026-10-27 播放令牌：每次 playHeroSpine 都会作废上一次的轮询定时器。
  //    旧 poll 若不被取消，会带着**它自己闭包里的旧 model**继续跑：切到「十三姨·小野」后，
  //    打开详情时启动的旧 poll（model=undefined）检测到画面静止，就用旧参数重播 → 把十三姨
  //    覆盖成默认模型 qiqi（用户反馈「十三姨没有模型/不显示动图」即此）。
  let _spineToken = 0
  function playHeroSpine(h, model, noHideFx) {
    const myToken = ++_spineToken
    const canvas = document.getElementById('hdcSpine')
    const st = document.getElementById('hdcSpineStatus')
    if (!canvas) return
    if (st) { st.style.display = 'block'; st.textContent = '加载动画…' }
    spineIndex().then((idx) => {
      // 🟢 2026-11-04 皮肤可指定独立目录（幻精灵 紫金铃铛/孔明灯 在 jingling，英雄默认在 jingling1）
      const _form = allForms[h.id] || {}
      const _skinRow = model ? ((_form.skins || []).find(function (s) { return s.model === model; }) || null) : null
      const _folder = (_skinRow && _skinRow.folder) || h.modelFolder
      const man = (window.spineHero && _folder) ? idx[_folder] : null
      if (!man) throw new Error('no-spine')
      // 模型选择：皮肤指定 > snapshot 的 defaultModel（每英雄权威）> index 默认。
      // 不能直接用 index.model——多英雄共用目录时（jingling 放了 6 个精灵）那是别的英雄的模型。
      const useModel = model || h.defaultModel || man.model || ''
      // 资源校验：皮肤登记的骨骼模型若未随资源入库（如幻精灵紫金铃铛/孔明灯），
      // 直接播放会走加载失败分支 → 画面残留上一个模型，表现为「偏大/位置怪异」。
      // 这里回退到默认模型并明确提示，而不是留一个坏画面。
      let effModel = useModel
      let fallbackTip = ''
      if (useModel) {
        const hasModel = !!(man.models && Object.keys(man.models).some((k) => man.models[k] === useModel))
        const isDefault = useModel === (h.defaultModel || man.model)
        if (!hasModel && !isDefault) {
          effModel = h.defaultModel || man.model || ''
          fallbackTip = '该皮肤暂无骨骼动画，已显示默认外观'
        }
      }
      const pngs = effModel ? ((man.modelPngs || {})[effModel] || 0) : (man.pngs || 0)
      // 🟢 2026-11-04 精灵（occupation=6）：视觉主要靠 fx 光效，剔 fx 后只剩白球 → 保留特效
      const _isElf = Number(h && h.occupation) === 6
      if (fallbackTip && st) { st.style.display = 'block'; st.textContent = fallbackTip }
      window.spineHero.play(canvas, _folder, {
        model: effModel || undefined,
        pngs: pngs,
        tight: true,
        hideFx: _isElf ? false : !noHideFx,
        // 🟢 2026-11-04 个别模型（光精灵 玉玺/令牌/金饭碗）本体与阴影同骨骼，dedupe 会误删本体 → 按 index 关闭
        dedupe: !((man.modelNoDedupe || []).indexOf(effModel) >= 0),
        // 🟢 统一观感：所有模型按「可见高度」归一化到同一档。
        //   逐模型 scale 原本是为「特效撑大包围盒」做补偿的（我们不剔特效时必须套），
        //   而图鉴已剔除 fx，再套会导致 200/161/128/113 这种参差（运行时不使用逐模型 x/y 偏移）。
        fitByHeight: true,
        // 🟢 2026-10-25 按模型覆写（与「英雄详情弹窗」同一套死神 fashi 专项）：
        //   默认模型 fashi 的可见包围盒含大片透明留白，统一 pad 下身高明显小于三个皮肤，
        //   故按 model 名单独给 pad（数值经图鉴画布实测校准，目标：四皮肤身高一致）。
        fitPadding: FIT_PAD_BY_MODEL[effModel] || 0.65,
        anchorFeet: ANCHOR_FEET_BY_MODEL[effModel] || 0.76,
        // 🟢 2026-11-05 单侧挂件模型横向定心（见 OFFSET_X_BY_MODEL 注释；图鉴与弹窗共用同一张表）
        offsetX: OFFSET_X_BY_MODEL[effModel] || 0,
        // 🟢 2026-10-27 传入「fx 路径下的身体部件」保留名单（如苏小妹的风车），避免被特效剔除误删
        fxKeep: (man.modelFxKeep || {})[effModel] || undefined,
        // scale 覆写：部分模型 index 自带 scale（补偿特效撑盒），显式替代以绕过宽度约束
        scale: (SCALE_BY_MODEL[effModel] ? ((window.__heroSpineIndex && _folder && window.__heroSpineIndex[_folder] && window.__heroSpineIndex[_folder].scale > 0) ? window.__heroSpineIndex[_folder].scale : 1) * SCALE_BY_MODEL[effModel] : undefined),
        // 不套官方 x/y 偏移：那是给「特效撑大包围盒 + 官方 scale」做补偿的；
        // tight 包围盒（已剔 fx）本身居中，再偏移反而歪（蛇女/炸弹/虎弓偏移的来源）
        // 🔴 2026-11-05 APP 兜底（加固）：死神 fashi 飞起根因是 shen01/shen02（镰刀/红环特效槽）。
        //   线上索引 modelHideSlots 含 shen01/shen02/bone2/zha01 四项，web 因此正常；桌面端走本地整包，
        //   合并线上配置失败时只剩后两项被藏 → shen01/shen02 残留 → 飞起。四项全部硬编码兜底
        //   （与 spine-hero.fitOptions 同源），强制隐藏，不替代 index.json。
        hideSlots: (function () {
          const _hs = (man.hideSlots || []).concat((man.modelHideSlots || {})[effModel] || [])
          if (_folder === 'fashi' || effModel === 'fashi') {
            ;['shen01', 'shen02', 'bone2', 'zha01'].forEach(function (s) { if (_hs.indexOf(s) < 0) _hs.push(s) })
          }
          return _hs
        })(),
        onStatus: (s) => {
          const el = document.getElementById('hdcSpineStatus')
          if (!el) return
          // 运行时/资源加载失败自动重试（网络抖动兜底，最多 2 次）
          if (s && /失败/.test(s) && _spineRetry < 2) {
            _spineRetry++
            el.style.display = 'block'
            el.textContent = s + '，自动重试 ' + _spineRetry + '/2…'
            setTimeout(() => { if (document.body.contains(canvas)) playHeroSpine(h, model, noHideFx) }, 1500)
            return
          }
          if (s) { el.style.display = 'block'; el.textContent = s } else { el.style.display = 'none'; el.textContent = '' }
        }
      })
      // 按实际像素判断「画出来了没有 + 动没动」：
      // ① 有些模型（如后羿）idle 前几秒角色尚未出场 → 立绘保持到画布真的有内容为止；
      // ② 有些模型（如萌萌 bingdundun2）idle 只动画特效槽，剔 fx 后完全静止
      //    → 检测到「有画面但像素级静止」自动带特效重播（fx 即动画，放弃隐藏）。
      const t0 = Date.now()
      let lastSum = null, fxTried = !noHideFx
      const poll = () => {
        // 🟢 2026-10-27 已被后续播放取代的 poll 必须退出，否则会用旧 model 覆盖当前画面
        if (myToken !== _spineToken) return
        if (!document.body.contains(canvas)) return
        let px = 0, sum = 0
        try {
          const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
          for (let i = 3; i < d.length; i += 4) { if (d[i] > 30) { px++; sum = (sum + d[i] * 31 + i) % 99999991 } }
        } catch (e) {}
        if (px > 500) {
          _spineRetry = 0
          if (fxTried && lastSum !== null && lastSum === sum) {
            fxTried = false
            if (st) { st.style.display = 'block'; st.textContent = '特效即动画，切换为带特效播放…' }
            setTimeout(function () { if (document.body.contains(canvas)) playHeroSpine(h, model, true) }, 200)
            return
          }
          lastSum = sum
        }
        if (Date.now() - t0 > 15000 && px <= 500) { if (st) { st.style.display = 'block'; st.textContent = '动画暂未呈现' } return }
        // 🟢 2026-10-27 绝对上限：原逻辑只在「画面为空」时超时退出，画面有内容就永久轮询，
        //    每切一次皮肤都多一个常驻定时器 → 累积后互相打架。20s 后无论如何收手。
        if (Date.now() - t0 > 20000) return
        setTimeout(poll, 500)
      }
      poll()
    }).catch(() => {
      if (st) st.style.display = 'none'
    })
  }

  function openDetail(h) {
    let ov = document.getElementById('hdcDetail')
    const hide = () => {
      if (ov) ov.style.display = 'none'
      if (_lastSpineCanvas) { try { window.spineHero && window.spineHero.stop(_lastSpineCanvas) } catch (e) {} }
    }
    if (!ov) {
      ov = document.createElement('div')
      ov.id = 'hdcDetail'
      ov.style.cssText = 'position:fixed;inset:0;z-index:99997;background:rgba(4,8,14,.8);display:none;align-items:center;justify-content:center;padding:12px;'
      ov.innerHTML = '<div id="hdcDetailBody"></div>'
      document.body.appendChild(ov)
      ov.addEventListener('click', (e) => { if (e.target === ov) hide() })
    }
    // 换英雄/关面板前停掉旧画布的 raf，避免泄漏
    if (_lastSpineCanvas) { try { window.spineHero && window.spineHero.stop(_lastSpineCanvas) } catch (e) {} }
    _lastSpineCanvas = null
    ov.querySelector('#hdcDetailBody').innerHTML = detailHTML(h)
    ov.style.display = 'flex'
    ov.querySelector('#hdcDetailClose').addEventListener('click', hide)
    _lastSpineCanvas = document.getElementById('hdcSpine')
    _spineRetry = 0
    playHeroSpine(h)
    // 页签切换：属性详情 / 升级预览
    const tabs = ov.querySelectorAll('.hdc-tab')
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => {
          const on = t === tab
          t.classList.toggle('is-on', on)
          t.style.color = on ? '#fff' : 'rgba(255,255,255,.65)'
          t.style.background = on ? 'linear-gradient(180deg,#2f6fd6,#2456ad)' : 'rgba(255,255,255,.06)'
        })
        const up = tab.dataset.tab === 'up'
        ov.querySelector('#hdcTabAttr').style.display = up ? 'none' : 'block'
        ov.querySelector('#hdcTabUp').style.display = up ? 'block' : 'none'
      })
    })
    // 皮肤弹层：列出默认 + 各皮肤，点击切模型
    const pop = ov.querySelector('#hdcSkinPop')
    ov.querySelector('#hdcSkinBtn').addEventListener('click', () => {
      pop.style.display = pop.style.display === 'block' ? 'none' : 'block'
    })
    ov.querySelectorAll('.hdc-skinplay').forEach((btn) => {
      btn.addEventListener('click', () => {
        playHeroSpine(h, btn.dataset.model || undefined)
        pop.style.display = 'none'
      })
    })
    // 动画切换：idle / attack / … 循环
    const animBtn = ov.querySelector('#hdcAnimBtn')
    animBtn.addEventListener('click', () => {
      const st = _lastSpineCanvas && _lastSpineCanvas._spineSt
      if (!st || !st.anims || !st.anims.length || !st.state) return
      st._animIdx = ((st._animIdx == null ? -1 : st._animIdx) + 1) % st.anims.length
      st.state.setAnimation(0, st.anims[st._animIdx], true)
      animBtn.textContent = st.anims[st._animIdx] === 'idle' ? '▶' : '⚔'
    })
  }

  /* —— 英雄铭牌图集（官方名字美术字，data/hero-deck/nameatlas/，提取自官方 resources bundle）—— */
  let npMeta = null
  function nameplateMeta() {
    if (npMeta) return Promise.resolve(npMeta)
    return fetch(baseUrl() + 'data/hero-deck/nameatlas/meta.json')
      .then((r) => r.json())
      .then((j) => { npMeta = j; return j })
      .catch(() => null)
  }
  // 名牌帧键：普通英雄 = id；80100+ 特殊英雄 = id - 80000（帧键规则与官方图鉴一致）
  function nameImgKey(id) {
    const n = Number(id)
    return Number.isFinite(n) && n >= 80000 ? String(n - 80000) : String(id)
  }
  // 铭牌雪碧图：外层按自然宽高比撑开，内层图集切片；旋转帧绕中心转回（标准雪碧图内层对齐算法）
  function nameSpriteHTML(h, boxH) {
    const meta = npMeta
    const frame = meta && meta.frames[nameImgKey(h.id)]
    if (!frame) return `<span style="font-size:${Math.round(boxH * 0.85)}px;font-weight:800;color:#fff;text-shadow:0 1px 2px rgba(140,60,0,.6);">${esc(h.name)}</span>`
    const rotated = frame.rotated === 1
    const texW = rotated ? frame.h : frame.w
    const texH = rotated ? frame.w : frame.h
    const innerWpct = (texW / frame.w) * 100
    const innerHpct = (texH / frame.h) * 100
    const bgWpct = (meta.aw / texW) * 100
    const bgHpct = (meta.ah / texH) * 100
    const posX = (-frame.x / (texW - meta.aw)) * 100
    const posY = (-frame.y / (texH - meta.ah)) * 100
    const atlas = baseUrl() + 'data/hero-deck/nameatlas/atlas.png'
    return `<span style="display:flex;align-items:center;justify-content:center;height:${boxH}px;width:auto;aspect-ratio:${frame.w} / ${frame.h};">` +
      `<i style="display:block;width:${innerWpct}%;height:${innerHpct}%;background:url('${atlas}') no-repeat;` +
      `background-size:${bgWpct}% ${bgHpct}%;background-position:${posX}% ${posY}%;${rotated ? 'transform:rotate(-90deg);' : ''}"></i></span>`
  }

  function buildUI() {
    const old = document.getElementById('heroDeckOverlay')
    if (old) old.remove()
    const el = document.createElement('div')
    el.id = 'heroDeckOverlay'
    el.style.cssText = 'position:fixed;inset:0;z-index:99995;display:none;flex-direction:column;color:#fff;' +
      "background:radial-gradient(1200px 600px at 50% -10%,#1d4066,#12283f 55%,#0b1826);"
    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid rgba(255,215,107,.18);flex-wrap:wrap;background:rgba(6,12,22,.55);">
        <div style="width:38px;height:38px;border-radius:10px;background:linear-gradient(180deg,#8a63f0,#5f3dc4);display:flex;align-items:center;justify-content:center;font-size:1.2rem;box-shadow:0 2px 8px rgba(0,0,0,.4);">🎴</div>
        <div>
          <div style="font-size:1.05rem;font-weight:800;color:#ffd76b;">英雄图鉴 <span style="font-size:.66rem;color:rgba(255,255,255,.45);font-weight:400;">e9937</span></div>
          <div id="hdcCount" style="font-size:.7rem;color:rgba(255,255,255,.5);"></div>
        </div>
        <div style="flex:1"></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <div style="position:relative;">
            <input id="hdcSearch" placeholder="🔍 搜索英雄/职业（支持拼音模型名）" style="width:250px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;font-size:.85rem;outline:none;">
          </div>
          <button id="hdcSort" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;font-size:.82rem;cursor:pointer;">排序</button>
          <button id="hdcQ" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;font-size:.82rem;cursor:pointer;">🎨 按品质</button>
          <button id="hdcClose" style="padding:8px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;font-size:.82rem;cursor:pointer;">✕ 关闭</button>
        </div>
      </div>
      <div id="hdcGrid" style="flex:1;overflow-y:auto;padding:22px;display:grid;grid-template-columns:repeat(auto-fill,minmax(158px,1fr));gap:16px;justify-content:center;align-content:start;"></div>`
    document.body.appendChild(el)

    el.querySelector('#hdcClose').addEventListener('click', () => { el.style.display = 'none' })
    el.querySelector('#hdcSearch').addEventListener('input', (e) => { state.kw = e.target.value; renderGrid() })
    el.querySelector('#hdcSort').addEventListener('click', () => {
      state.sort = (state.sort + 1) % 3
      el.querySelector('#hdcSort').textContent = ['排序', '排序·名称', '排序·品质'][state.sort]
      renderGrid()
    })
    el.querySelector('#hdcQ').addEventListener('click', () => {
      state.q = (state.q + 1) % 5
      const names = { 0: '🎨 按品质', 1: '🟢 绿色', 2: '🔵 蓝色', 3: '🟣 紫色', 4: '🟡 金色' }
      el.querySelector('#hdcQ').textContent = names[state.q]
      renderGrid()
    })
    el.querySelector('#hdcGrid').addEventListener('click', (e) => {
      const card = e.target.closest('.hdc-card')
      if (!card) return
      const h = heroes.find((x) => String(x.id) === card.dataset.id)
      if (h) openDetail(h)
    })
  }

  window.openHeroDeck = async function () {
    const el = document.getElementById('heroDeckOverlay') || (buildUI(), document.getElementById('heroDeckOverlay'))
    el.style.display = 'flex'
    try {
      await getData()
      renderGrid()
    } catch (e) {
      document.getElementById('hdcGrid').innerHTML =
        `<div style="grid-column:1/-1;color:#f87171;padding:30px;text-align:center;">英雄数据加载失败：${esc(e.message || e)}<br><span style="color:rgba(255,255,255,.5);font-size:.8rem;">请运行 scripts/sync-hero-deck.mjs 从官方微信小游戏缓存重新同步数据</span></div>`
    }
  }
})()
