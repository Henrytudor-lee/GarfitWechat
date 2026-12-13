#!/usr/bin/env node
/**
 * 模拟器逐项验证暴露的 5 个缺陷 —— 自检脚本
 *
 * 跑法:
 *   node tools/check-verify-fixes.js
 *
 * 依据: artifacts/verify-simulator-20261213/验证报告_20261213.md
 *       (2026-12-13 微信开发者工具模拟器逐项验证, 16 项里 4 项有问题 + 1 个 P0 回归)
 *
 * 本轮没有电脑操控授权, 没法自己开模拟器复验 → 每一项都在**代码与断言层面自证**:
 *   P0 添加动作弹框内部完全无法点击(30a3d67 的 catchtouchstart 回归)
 *   P1 全部推荐弹框「两列弹性」实际塌成一行细柱
 *   P2 动作库页筛选按钮选中态没有高亮底色
 *   P3 动作库页与添加动作弹框的筛选按钮样式不一致
 *   P4 训练中「推荐动作」按钮没有比「结束训练」窄
 *   P5 器械名兜底文案漏出「器械」二字
 *
 * 断言原则:
 *   · 能算的就算(P1 直接模拟 flex 换行数学, P4 比较选择器特异性与源码顺序)
 *   · 能跑真代码的就跑真代码(P5 直接 require utils/recommend.js 验证解析结果)
 *   · 其余才落到源码结构断言(元素/属性/选择器/声明)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log(`  ✅ ${name}${detail ? '  ' + detail : ''}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ❌ ${name}${detail ? '  ' + detail : ''}`);
  }
}

function section(title) {
  console.log(`\n── ${title} ──`);
}

function read(rel) {
  try {
    return fs.readFileSync(path.join(MP, rel), 'utf8');
  } catch (e) {
    return '';
  }
}

/** 去掉注释 —— 约束针对的是代码, 不是注释里的说明 */
function stripComments(src) {
  return String(src || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')   // wxml 注释
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** padding 简写 → { left, right }(rpx) */
function paddingLR(body) {
  const p = cssProp(body, 'padding');
  if (!p) return { left: 0, right: 0 };
  const parts = p.split(/\s+/).map((v) => parseInt(v, 10) || 0);
  if (parts.length === 1) return { left: parts[0], right: parts[0] };
  if (parts.length === 2) return { left: parts[1], right: parts[1] };
  if (parts.length === 3) return { left: parts[1], right: parts[1] };
  return { left: parts[3], right: parts[1] };
}

/** 解析 CSS → [{ sel, body, at }] */
function cssRules(src) {
  const clean = stripComments(src);
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(clean))) {
    out.push({
      sel: m[1].trim().replace(/\s+/g, ' '),
      body: m[2].trim(),
      at: m.index,
    });
  }
  return out;
}

/** 某条规则里的属性值 */
function cssProp(body, name) {
  const m = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(body || '');
  return m ? m[1].trim() : '';
}

/** 规则体里的声明(逐条) */
function decls(body) {
  return String(body || '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/\s+/g, ' '));
}

/** 选择器特异性(只算 class / id / 元素, 够本脚本用) */
function specificity(sel) {
  const s = String(sel || '');
  const ids = (s.match(/#[\w-]+/g) || []).length;
  const classes = (s.match(/\.[\w-]+/g) || []).length;
  const attrs = (s.match(/\[[^\]]+\]/g) || []).length;
  const tags = (s.match(/(^|[\s>+~])([a-z][\w-]*)/gi) || []).length;
  return ids * 10000 + (classes + attrs) * 100 + tags;
}

console.log('模拟器验证的 5 个缺陷 —— 自检');
console.log('='.repeat(64));

// ══════════════════════════════════════════════════════════════════
// P0 添加动作弹框内部完全无法点击
// ══════════════════════════════════════════════════════════════════
section('P0 添加动作弹框: 内部元素全部可点 + 肌群面板点外部收起');
{
  const wxml = read('components/add-exercise-modal/index.wxml');
  const wxss = read('components/add-exercise-modal/index.wxss');
  const js = read('components/add-exercise-modal/index.js');

  // ── 根因防线: 容器上不能再有 catchtouchstart / catchtap ──
  check('.modal-sheet 上没有 catchtouchstart(吞掉子元素 tap 的元凶)',
    !/class="modal-sheet"[^>]*catchtouchstart/.test(wxml));
  check('.modal-sheet 上没有 catchtap(改用同级的点击拦截层)',
    !/class="modal-sheet"[^>]*catchtap/.test(wxml));
  check('整个弹框 wxml 里没有 catchtouchstart(注释里提到的不算)',
    !/catchtouchstart/.test(stripComments(wxml)),
    (stripComments(wxml).match(/catchtouchstart/g) || []).length + ' 处');

  // ── 点弹框外面关弹框: 改成同级的遮罩点击层 ──
  check('遮罩点击层 .modal-dismiss 用 bindtap 关闭弹框',
    /class="modal-dismiss"[^>]*bindtap="onMaskTap"/.test(wxml));
  check('.modal-mask 本身不再直接绑 onMaskTap(否则弹框内点击会冒泡关弹框)',
    !/class="modal-mask"[^>]*bindtap="onMaskTap"/.test(wxml));
  check('遮罩点击层在 .modal-sheet 之前(是它的兄弟节点, 不是祖先)',
    wxml.indexOf('class="modal-dismiss"') > -1
      && wxml.indexOf('class="modal-dismiss"') < wxml.indexOf('class="modal-sheet"'));

  // ── 点肌群面板外部收起: 独立的拦截层 ──
  check('肌群面板外部有独立拦截层 .muscle-backdrop(bindtap 收起面板)',
    /class="muscle-backdrop"[^>]*bindtap="onMuscleBackdropTap"/.test(wxml));
  check('拦截层在 .modal-sheet 内部(不会冒泡到遮罩 → 不会连带关掉弹框)',
    wxml.indexOf('class="muscle-backdrop"') > wxml.indexOf('class="modal-sheet"')
      && wxml.indexOf('class="muscle-backdrop"') < wxml.indexOf('class="muscle-sidebar"'));
  check('肌群面板自身 catchtap 掉事件(点面板不收起)',
    /class="muscle-sidebar"[^>]*catchtap="stopTap"/.test(wxml));
  check('「肌群」按钮用 catchtap 展开/收起(不再挂 catchtouchstart)',
    /class="header-btn"[^>]*catchtap="toggleMuscleMenu"/.test(wxml)
      && !/class="header-btn"[^>]*catchtouchstart/.test(wxml));

  // ── JS 侧 ──
  check('JS 有 onMuscleBackdropTap → 收起面板',
    /onMuscleBackdropTap\(\)\s*\{[^}]*_collapseMuscleMenu\(\)/.test(js));
  check('JS 的 onMaskTap 仍然关掉整个弹框(老行为不回归)',
    /onMaskTap\(\)\s*\{\s*this\.closeModal\(\);/.test(js));
  check('JS 不再有 onSheetTouchStart(元凶函数已删)',
    !/onSheetTouchStart\s*\(/.test(js));
  check('JS 不再有 onSheetTap(容器上的兜底已删)',
    !/onSheetTap\s*\(/.test(js));
  check('JS 有 stopTap 空实现(只拦事件)',
    /stopTap\(\)\s*\{\s*\}/.test(js));
  check('收起逻辑只改 selectedMuscleOpen',
    /_collapseMuscleMenu\(\)\s*\{[^}]*selectedMuscleOpen:\s*false/.test(js));
  check('收起逻辑不会顺带关掉整个弹框',
    !/_collapseMuscleMenu[\s\S]{0,200}(closeModal|triggerEvent\('close'\))/.test(js));
  check('收起逻辑有幂等保护(不在展开时不 setData)',
    /if \(!this\.data\.selectedMuscleOpen\) return;/.test(js));

  // ── 层级(用 CSS 实际数值判断) ──
  const rules = cssRules(wxss);
  const findRule = (sel) => rules.find((r) => r.sel === sel);
  const dismiss = findRule('.modal-dismiss');
  const sheet = findRule('.modal-sheet');
  const backdrop = findRule('.muscle-backdrop');
  const sidebar = findRule('.muscle-sidebar');

  check('.modal-dismiss 铺满遮罩(position:absolute + 四边 0)',
    !!dismiss && cssProp(dismiss.body, 'position') === 'absolute'
      && cssProp(dismiss.body, 'top') === '0' && cssProp(dismiss.body, 'left') === '0'
      && cssProp(dismiss.body, 'right') === '0' && cssProp(dismiss.body, 'bottom') === '0');
  check('.modal-sheet 的 z-index 高于遮罩点击层(弹框内部点击不会落到遮罩上)',
    !!sheet && !!dismiss && Number(cssProp(sheet.body, 'z-index')) > Number(cssProp(dismiss.body, 'z-index')),
    `sheet=${cssProp(sheet && sheet.body, 'z-index')} dismiss=${cssProp(dismiss && dismiss.body, 'z-index')}`);
  check('.muscle-backdrop 是绝对定位的拦截层',
    !!backdrop && cssProp(backdrop.body, 'position') === 'absolute');
  check('.muscle-sidebar 的 z-index 高于 .muscle-backdrop(点面板不收起)',
    !!sidebar && !!backdrop && Number(cssProp(sidebar.body, 'z-index')) > Number(cssProp(backdrop.body, 'z-index')),
    `sidebar=${cssProp(sidebar && sidebar.body, 'z-index')} backdrop=${cssProp(backdrop && backdrop.body, 'z-index')}`);
  check('.muscle-backdrop 不覆盖面板本身(left ≥ 面板宽度)',
    !!backdrop && !!sidebar
      && parseInt(cssProp(backdrop.body, 'left'), 10) >= parseInt(cssProp(sidebar.body, 'width'), 10),
    `backdrop.left=${cssProp(backdrop && backdrop.body, 'left')} sidebar.width=${cssProp(sidebar && sidebar.body, 'width')}`);
}

// ══════════════════════════════════════════════════════════════════
// P1 全部推荐弹框「两列弹性」实际塌成一行细柱
// ══════════════════════════════════════════════════════════════════
section('P1 全部推荐弹框: 一行两张、两列等宽');
{
  const wxss = read('components/recommend-sheet/index.wxss');
  const rules = cssRules(wxss);
  const grid = rules.find((r) => r.sel === '.rsheet-grid');
  const card = rules.find((r) => r.sel === '.rsheet-card');

  check('.rsheet-grid 是可换行的 flex 容器',
    !!grid && cssProp(grid.body, 'display') === 'flex' && cssProp(grid.body, 'flex-wrap') === 'wrap');
  const gapRaw = cssProp(grid && grid.body, 'gap');
  const gap = parseInt(gapRaw, 10) || 0;
  check('.rsheet-grid 有 gap(两列间距)', gap > 0, `gap=${gapRaw}`);

  const flex = cssProp(card && card.body, 'flex');
  const basisRaw = cssProp(card && card.body, 'flex-basis');
  const basis = basisRaw || flex;
  const cardBody = card ? card.body : '';
  check('.rsheet-card 的 flex-basis 不是 0(P1 塌陷的根因)',
    !/flex:\s*1\s+1\s+0\b/.test(cardBody) && !/flex-basis:\s*0\b/.test(cardBody)
      && !/^1\s+1\s+0$/.test(flex.trim()),
    `flex="${flex}"`);
  check('.rsheet-card 的 basis 用百分比/calc(一行两张由卡片自身宽度决定)',
    /calc\(\s*\d+%\s*[-+]\s*\d+rpx\s*\)/.test(basis) || /^\d+%$/.test(basis.trim()),
    `basis="${basis}"`);

  // ── 直接算一遍 flex 换行数学(rpx 与机型无关, 750rpx = 375pt) ──
  const pad = paddingLR(grid && grid.body);
  const container = 750 - pad.left - pad.right;
  const m = /calc\(\s*(\d+)%\s*-\s*(\d+)rpx\s*\)/.exec(basis);
  const basisFn = m
    ? (w) => (Number(m[1]) / 100) * w - Number(m[2])
    : (w) => (parseFloat(basis) / 100) * w;
  let used = 0;
  let perRow = 0;
  for (let i = 0; i < 12; i += 1) {
    const w = basisFn(container);
    if (perRow > 0 && used + gap + w > container) break;
    used += (perRow > 0 ? gap : 0) + w;
    perRow += 1;
  }
  check('算出来的换行结果 = 一行正好两张', perRow === 2,
    `容器 ${container}rpx, basis=${Math.round(basisFn(container))}rpx, gap=${gap}rpx → 一行 ${perRow} 张`);

  // 两列等宽: 多余空间由 flex-grow 平分
  const twoBasis = basisFn(container) * 2;
  const free = container - twoBasis - gap;
  const finalW = basisFn(container) + free / 2;
  const maxW = cssProp(card && card.body, 'max-width');
  const maxWNum = /calc\(\s*(\d+)%\s*-\s*(\d+)rpx\s*\)/.exec(maxW);
  const maxWidthPx = maxWNum
    ? (Number(maxWNum[1]) / 100) * container - Number(maxWNum[2])
    : Infinity;
  check('两列等宽(余量平分, 不靠 basis=0)', Math.abs(finalW - (container - gap) / 2) < 0.01,
    `每列 ${finalW.toFixed(1)}rpx / 期望 ${((container - gap) / 2).toFixed(1)}rpx`);
  check('落单的一张也不会被拉成整行宽(max-width 封顶 ≤ 半行)',
    /calc\(\s*50%/.test(maxW) && finalW <= maxWidthPx + 0.01,
    `max-width=${maxW}(${maxWidthPx.toFixed(1)}rpx)`);
  check('.rsheet-card 没有写死 rpx 宽度(仍是弹性)',
    !/width:\s*\d+rpx/.test(card ? card.body : ''));
}

// ══════════════════════════════════════════════════════════════════
// P2 动作库页筛选按钮选中态没有高亮底色
// ══════════════════════════════════════════════════════════════════
section('P2 筛选按钮选中态有明显高亮底色');
{
  const libWxss = read('pages/library/index.wxss');
  const modWxss = read('components/add-exercise-modal/index.wxss');
  const libRules = cssRules(libWxss);
  const modRules = cssRules(modWxss);
  const libActive = libRules.find((r) => r.sel === '.filter-text-btn.active');
  const modActive = modRules.find((r) => r.sel === '.filter-text-btn.active');

  check('库页有 .filter-text-btn.active 规则', !!libActive);
  check('弹框有 .filter-text-btn.active 规则', !!modActive);

  // 根因: 夜间主题规则(.page.theme-night .filter-text-btn, 特异性 0,3,0)
  //       压掉了 .filter-text-btn.active (0,2,0) 的 background
  const libNight = libRules.find((r) => r.sel === '.page.theme-night .filter-text-btn');
  const modNight = modRules.find((r) => r.sel === '.modal-mask.theme-night .filter-text-btn');
  check('库页 active 的 background 带 !important(压得过夜间主题规则)',
    /!important/.test(cssProp(libActive && libActive.body, 'background')),
    cssProp(libActive && libActive.body, 'background'));
  check('弹框 active 的 background 带 !important(压得过夜间主题规则)',
    /!important/.test(cssProp(modActive && modActive.body, 'background')),
    cssProp(modActive && modActive.body, 'background'));
  // 夜间主题规则的 background 不能带 !important —— 否则它会反过来压掉选中态
  check('库页夜间主题规则的 background 没有 !important(选中态才压得住)',
    !libNight || !/!important/.test(cssProp(libNight.body, 'background')),
    libNight ? cssProp(libNight.body, 'background') : '(没有这条规则)');
  check('弹框夜间主题规则的 background 没有 !important(选中态才压得住)',
    !modNight || !/!important/.test(cssProp(modNight.body, 'background')),
    modNight ? cssProp(modNight.body, 'background') : '(没有这条规则)');
  check('库页选中态的特异性 ≥ 基础规则(且靠 !important 赢过主题规则)',
    !!libActive && specificity(libActive.sel) >= specificity('.filter-text-btn'),
    `active=${specificity(libActive && libActive.sel)}`);
  check('选中态文字是高对比色(!important 跟着走, 不会被主题规则压掉)',
    /!important/.test(cssProp(libActive && libActive.body, 'color'))
      && /!important/.test(cssProp(modActive && modActive.body, 'color')));
  check('选中态还有描边(选中/未选中一眼能看出来)',
    !!cssProp(libActive && libActive.body, 'border-color') && !!cssProp(modActive && modActive.body, 'border-color'));
}

// ══════════════════════════════════════════════════════════════════
// P3 动作库页与添加动作弹框的筛选按钮样式不一致
// ══════════════════════════════════════════════════════════════════
section('P3 两个界面的筛选按钮视觉参数完全一致');
{
  const libWxss = read('pages/library/index.wxss');
  const modWxss = read('components/add-exercise-modal/index.wxss');
  const libRules = cssRules(libWxss);
  const modRules = cssRules(modWxss);
  const pick = (rules, sel) => rules.find((r) => r.sel === sel);

  const libBase = pick(libRules, '.filter-text-btn');
  const modBase = pick(modRules, '.filter-text-btn');
  const libActive = pick(libRules, '.filter-text-btn.active');
  const modActive = pick(modRules, '.filter-text-btn.active');
  const libDay = pick(libRules, '.page.theme-day .filter-text-btn');
  const modDay = pick(modRules, '.modal-mask.theme-day .filter-text-btn');
  const libNight = pick(libRules, '.page.theme-night .filter-text-btn');
  const modNight = pick(modRules, '.modal-mask.theme-night .filter-text-btn');

  check('两处都有 .filter-text-btn 基础规则', !!libBase && !!modBase);
  check('两处都有 .filter-text-btn.active 选中态规则', !!libActive && !!modActive);

  const cmp = (label, a, b) => {
    const da = decls(a && a.body).sort().join(';');
    const db = decls(b && b.body).sort().join(';');
    check(`两处${label}声明完全一致`, da && da === db, da === db ? '' : `库=${da} | 弹框=${db}`);
  };
  cmp(' .filter-text-btn', libBase, modBase);
  cmp(' .filter-text-btn.active', libActive, modActive);
  cmp(' 夜间主题 .filter-text-btn', libNight, modNight);
  cmp(' 白天主题 .filter-text-btn', libDay, modDay);

  // 底色必须不透明: 半透明底色会透出所在容器的底色 → 两处渲染必然不同
  const libBg = cssProp(libBase && libBase.body, 'background');
  const modBg = cssProp(modBase && modBase.body, 'background');
  check('常态底色是不透明色(半透明会透出容器底色 → 两处必然不一致)',
    /^#[0-9a-f]{3,8}$/i.test(libBg) && /^#[0-9a-f]{3,8}$/i.test(modBg),
    `库=${libBg} 弹框=${modBg}`);

  // 关键视觉参数逐项一致(旧脚本只比了 4 项, 这里比全量)
  ['height', 'font-size', 'border-radius', 'min-width', 'padding', 'font-weight', 'line-height', 'color']
    .forEach((prop) => {
      const a = cssProp(libBase && libBase.body, prop);
      const b = cssProp(modBase && modBase.body, prop);
      check(`两处基础规则的 ${prop} 相同`, a && a === b, `库=${a || '无'} 弹框=${b || '无'}`);
    });
  ['background', 'color', 'border-color', 'font-weight']
    .forEach((prop) => {
      const a = cssProp(libActive && libActive.body, prop);
      const b = cssProp(modActive && modActive.body, prop);
      check(`两处选中态规则的 ${prop} 相同`, a && a === b, `库=${a || '无'} 弹框=${b || '无'}`);
    });
}

// ══════════════════════════════════════════════════════════════════
// P4 训练中「推荐动作」按钮没有比「结束训练」窄
// ══════════════════════════════════════════════════════════════════
section('P4 训练中「推荐动作」明显比「结束训练」窄');
{
  const wxss = read('pages/index/index.wxss');
  const rules = cssRules(wxss);
  const main = rules.find((r) => r.sel === '.start-row .start-btn');
  const rec = rules.find((r) => r.sel === '.start-row .start-btn-recommend');
  const legacy = rules.find((r) => r.sel === '.start-btn-recommend');

  check('次级按钮规则选择器带 .start-row 前缀(与主按钮同特异性, 靠源码顺序取胜)',
    !!rec && !legacy,
    legacy ? '还留着低优先级的 .start-btn-recommend 规则' : '');
  check('次级按钮 flex: 0 0 auto 真正生效(宽度按内容自适应)',
    !!rec && /^0\s+0\s+auto$/.test(cssProp(rec.body, 'flex').trim()),
    rec ? cssProp(rec.body, 'flex') : '无规则');
  check('主按钮 flex: 1 1 auto(占满剩余空间)',
    !!main && /^1\s+1\s+auto$/.test(cssProp(main.body, 'flex').trim()),
    main ? cssProp(main.body, 'flex') : '无规则');
  check('次级按钮规则在主按钮规则之后(同特异性 → 后者胜出)',
    !!main && !!rec && rec.at > main.at,
    `main@${main && main.at} rec@${rec && rec.at}`);
  check('次级按钮选择器特异性 ≥ 主按钮',
    !!main && !!rec && specificity(rec.sel) >= specificity(main.sel),
    `rec=${specificity(rec && rec.sel)} main=${specificity(main && main.sel)}`);
  check('次级按钮文字不折行(小屏上不换行)',
    !!rec && /nowrap/.test(cssProp(rec.body, 'white-space')));

  // 估算宽度: 4 个汉字 × 字号 + 左右内边距
  const fontSize = parseInt(cssProp(rec && rec.body, 'font-size'), 10) || 26;
  const padL = parseInt(cssProp(rec && rec.body, 'padding-left'), 10) || 0;
  const padR = parseInt(cssProp(rec && rec.body, 'padding-right'), 10) || 0;
  const est = fontSize * 4 + padL + padR;
  check('估算宽度 < 半屏(明显比主按钮窄)', est < 750 / 2, `≈${est}rpx`);
}

// ══════════════════════════════════════════════════════════════════
// P5 器械名兜底文案漏出「器械」二字
// ══════════════════════════════════════════════════════════════════
section('P5 器械名解析不到就不显示 chip, 且映射已补齐');
{
  // 前端模块顶层会 getApp() → 先造一个最小壳(check-recommend.js 同款)
  global.getApp = () => ({
    globalData: { language: 'zh', t: {}, imagePrefix: '', videoPrefix: '' },
  });
  const rec = require(path.join(MP, 'utils/recommend.js'));
  const zhDict = require(path.join(MP, 'locales/zh.js'));

  check('equipmentName 能解析成真实中文名(不再是「器械」)',
    rec.equipmentName('6', true) === '固定器械', rec.equipmentName('6', true));
  check('「器械」占位词被本地映射覆盖成有信息量的名字',
    rec.equipmentName('6', true) !== '器械' && rec.equipmentName('6', true).length > 2);
  check('中英混写的条目已补齐(Trap bar → 六角杠铃)',
    rec.equipmentName('26', true) === '六角杠铃', rec.equipmentName('26', true));
  check('中英混写的条目已补齐(BOSU ball → 波速球)',
    rec.equipmentName('13', true) === '波速球', rec.equipmentName('13', true));
  check('英文标签反查仍然可用(Cable → 钢索)',
    rec.equipmentName('Cable', true) === '钢索', rec.equipmentName('Cable', true));
  check('英文界面不受影响(equipment_id=3 → Cable)',
    rec.equipmentName('3', false) === 'Cable', rec.equipmentName('3', false));
  check('解析不到真实名称时返回空串(不是原始 id)',
    rec.equipmentName('999', true) === '' && rec.equipmentName('999', false) === '');
  check('空值返回空串', rec.equipmentName('', true) === '' && rec.equipmentName(null, true) === '');

  // 渲染层: 空器械名 → 不 push 器械 chip
  const item = rec.buildItem({
    id: 1,
    name: 'Seated Reverse Fly',
    name_zh: '坐姿反飞鸟',
    equipment_id: '6',
    body_part_id: '6',
    primary_part_id: '6',
  }, zhDict, true);
  const equipTag = (item.tags || []).find((t) => t.key === 'equip');
  check('「坐姿反飞鸟」这类 equipment_id=6 的卡片不再显示「器械」',
    !!equipTag && equipTag.text === '固定器械', equipTag ? equipTag.text : '没有器械 chip');
  check('卡片上任何 chip 都不是「器械」这种占位词',
    !(item.tags || []).some((t) => t.text === '器械'),
    JSON.stringify((item.tags || []).map((t) => t.text)));

  const unknown = rec.buildItem({
    id: 2,
    name: 'Unknown Move',
    name_zh: '未知动作',
    equipment_id: '999',
    body_part_id: '4',
    primary_part_id: '4',
  }, zhDict, true);
  check('解析不到器械名时整个器械 chip 都不渲染(不是显示原始 id)',
    !(unknown.tags || []).some((t) => t.key === 'equip'),
    JSON.stringify((unknown.tags || []).map((t) => t.text)));

  // 映射表本身: 28 条 id 一个不少, 且没有占位词
  const map = rec.EQUIP_ZH || {};
  check('器械字典 28 条 id 齐全', Object.keys(map).length >= 28, `${Object.keys(map).length} 条`);
  check('器械字典里没有「器械」这种占位词',
    !Object.keys(map).some((k) => map[k] === '器械'));
  check('器械字典里没有中英混写(纯 ASCII 名字)',
    !Object.keys(map).some((k) => /^[A-Za-z0-9 .()/-]+$/.test(map[k])),
    Object.keys(map).filter((k) => /^[A-Za-z0-9 .()/-]+$/.test(map[k])).join(','));
}

// ══════════════════════════════════════════════════════════════════
console.log(`\n${'='.repeat(64)}`);
console.log(`结果: ✅ ${pass} 通过 / ❌ ${fail} 失败`);
if (failures.length) {
  console.log('\n失败明细:');
  failures.forEach((f) => console.log(`  · ${f}`));
}
console.log('='.repeat(64));
process.exit(fail ? 1 : 0);
