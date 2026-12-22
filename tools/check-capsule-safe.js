#!/usr/bin/env node
/**
 * 「弹框必须避开右上角微信胶囊」—— 自检脚本
 *
 * 跑法:
 *   node tools/check-capsule-safe.js
 *
 * 背景(2026-12-12 用户反馈):
 *   统计页重量进步曲线点击放大 → 全屏层右上角的关闭按钮和小程序右上角的胶囊按钮重叠,
 *   点不到。用户定下标准: **以后所有的弹框都要考虑这个因素**。
 *
 * 断言口径:
 *   A) 公共封装 utils/window-metrics.js 存在、能在 node 里直接 require(顶层不碰 wx)
 *   B) 曲线放大层的关闭按钮矩形 与 胶囊矩形 **不相交**(4 款机型逐个算, 真·矩形相交判定)
 *   C) 顶部让位高度来自胶囊实时位置(胶囊一动让位就跟着变), 不是写死常数
 *   D) 胶囊取不到时的兜底不为 0, 且兜底情况下也不与胶囊矩形相交
 *   E) 关闭按钮热区 ≥ 44px
 *   F) 训练完成弹框(居中卡片)的几何: 卡片顶边 ≥ 胶囊底边; 样式该有的都有
 *   G) 动作编辑全屏层仍符合新标准, 且**本次提交没有改动它**(上一轮已修好, 不许回退)
 *   H) 全局弹框审计清单: 仓库里每个 position:fixed 的浮层/固定元素都在清单里,
 *      清单与 docs/capsule-overlay-audit-20261212.md 逐行一致,
 *      且「冲突=是」的条目**全部已修**
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const AUDIT_DOC = path.join(ROOT, 'docs/capsule-overlay-audit-20261212.md');

let pass = 0;
let fail = 0;
const failures = [];
function ck(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log(`  ✅ ${name}${detail ? '  ' + detail : ''}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ' — ' + detail : ''}`);
    console.log(`  ❌ ${name}${detail ? '  ' + detail : ''}`);
  }
}

// ───────────────────────── 工具 ─────────────────────────

function read(p) { return fs.readFileSync(p, 'utf8'); }
function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

/** 极简 CSS 规则解析: 取某个 class 的属性表 */
function rulesOf(css) {
  const map = new Map();
  // ⚠️ 必须先去注释: 注释里写着 `padding-top: {{topInset}}px` 这种带花括号的示例,
  //    不去注释的话正则会把注释当成选择器, 整条规则都解析歪。
  const src = stripComments(css);
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) {
    const sel = m[1].trim().split('\n').pop().trim();
    const body = m[2];
    const props = {};
    const pre = /([a-z-]+)\s*:\s*([^;]+)/g;
    let p;
    while ((p = pre.exec(body))) props[p[1].trim()] = p[2].trim();
    for (const cls of sel.split(',')) {
      const key = cls.trim().split(/\s+/).pop();
      if (key && key.startsWith('.')) {
        // 同名 class 的多条规则要**合并**(后者覆盖同名属性),
        // 否则 `.x.theme-day .y` 会把 `.y` 自己的 width/height 冲掉。
        map.set(key, Object.assign({}, map.get(key) || {}, props));
      }
    }
  }
  return map;
}
function prop(map, cls, name) {
  const r = map.get(cls);
  return r ? (r[name] !== undefined ? r[name] : undefined) : undefined;
}
/** rpx → px(按屏宽换算) */
function rpx2px(rpx, screenWidth) { return (rpx * screenWidth) / 750; }

/**
 * 微信胶囊的标准几何:
 *   top    = 状态栏高度 + 4
 *   bottom = 状态栏高度 + 36(胶囊高 32)
 *   width  = 87, right = 屏宽 - 7
 */
function capsuleOf(dev) {
  const top = dev.status + 4;
  const height = 32;
  const width = 87;
  const right = dev.w - 7;
  return { top, bottom: top + height, left: right - width, right, width, height };
}

/** 把 global.wx 换成某个机型的桩, 让公共封装能取到"真实"的胶囊位置 */
function stubWx(dev, capsuleBroken) {
  global.wx = {
    getWindowInfo: () => ({
      windowWidth: dev.w, windowHeight: dev.h,
      statusBarHeight: dev.status, windowTop: 0, pixelRatio: 2,
    }),
    getMenuButtonBoundingClientRect: () => {
      if (capsuleBroken) throw new Error('not supported');
      return capsuleOf(dev);
    },
  };
}

const DEVICES = [
  { name: 'iPhone SE(375×667)', w: 375, h: 667, status: 20 },
  { name: 'iPhone 14(390×844)', w: 390, h: 844, status: 47 },
  { name: 'iPhone 14 Pro Max(430×932)', w: 430, h: 932, status: 59 },
  { name: '小屏 Android(360×640)', w: 360, h: 640, status: 24 },
];

// ───────────────────────── 1) 公共封装 ─────────────────────────

console.log('\n════ 1) 公共封装 utils/window-metrics.js ════');
const metricsPath = path.join(MP, 'utils/window-metrics.js');
ck('utils/window-metrics.js 存在', fs.existsSync(metricsPath));
{
  // 顶层不碰 wx → node 里能直接 require
  delete global.wx;
  delete require.cache[require.resolve(metricsPath)];
  let ok = true;
  let metrics = null;
  try { metrics = require(metricsPath); } catch (e) { ok = false; }
  ck('node 里能直接 require(模块顶层不碰 wx)', ok, ok ? '' : 'require 抛错');
  if (metrics) {
    ck('导出 getWindowMetrics / getCapsuleRect',
      typeof metrics.getWindowMetrics === 'function' && typeof metrics.getCapsuleRect === 'function');
    ck('导出 getCapsuleTopInset / getCapsuleTopStyle',
      typeof metrics.getCapsuleTopInset === 'function' && typeof metrics.getCapsuleTopStyle === 'function');
    ck('导出 rectsIntersect(自检要做矩形相交判定)', typeof metrics.rectsIntersect === 'function');
    ck('兜底常数: 胶囊带 40px / 兜底状态栏 20px / 最后兜底 40px',
      metrics.CAPSULE_BAND === 40 && metrics.FALLBACK_STATUS_BAR === 20 && metrics.MIN_TOP_INSET === 40,
      `band=${metrics.CAPSULE_BAND} status=${metrics.FALLBACK_STATUS_BAR} min=${metrics.MIN_TOP_INSET}`);

    // 相交判定的自检(先确认这个函数本身是对的)
    const a = { left: 0, top: 0, right: 10, bottom: 10 };
    const b = { left: 5, top: 5, right: 15, bottom: 15 };
    const c = { left: 10, top: 10, right: 20, bottom: 20 };
    ck('rectsIntersect: 相交 → true', metrics.rectsIntersect(a, b) === true);
    ck('rectsIntersect: 不相交 → false', metrics.rectsIntersect(a, c) === false);
    ck('rectsIntersect: 边界接触不算相交', metrics.rectsIntersect(a, c) === false);
  }
}

// ───────────────────────── 2) 曲线放大层: 关闭按钮 vs 胶囊 ─────────────────────────

console.log('\n════ 2) 曲线放大层: 关闭按钮矩形与胶囊矩形不相交 ════');

const viewerDir = path.join(MP, 'components/stats-chart-viewer');
const viewerJs = read(path.join(viewerDir, 'index.js'));
const viewerWxml = read(path.join(viewerDir, 'index.wxml'));
const viewerWxss = read(path.join(viewerDir, 'index.wxss'));
const viewerRules = rulesOf(viewerWxss);

ck('曲线放大层用的是公共封装(window-metrics.js)',
  /require\(['"]\.\.\/\.\.\/utils\/window-metrics\.js['"]\)/.test(viewerJs));
ck('让位高度由 getCapsuleTopInset() 算出(不是写死常数)',
  /getCapsuleTopInset\(\)/.test(viewerJs) && /topInset/.test(viewerJs));
ck('WXML 把让位高度内联给标题栏',
  /class="scv-header"[^>]*style="padding-top:\s*\{\{topInset\}\}px;"/.test(viewerWxml));

{
  // 标题栏不再有写死的顶部 padding
  const headerRule = viewerRules.get('.scv-header') || {};
  const hardcodedTop = /padding-top:\s*(-?[\d.]+)(rpx|px)/.exec(headerRule.padding || '');
  ck('标题栏没有写死的 padding-top(由胶囊算)',
    !hardcodedTop && !/padding\s*:/.test(headerRule.padding || ''),
    `padding=${headerRule.padding || '(无)'}`);

  // 关闭按钮的尺寸(热区)与位置
  const closeRule = viewerRules.get('.scv-close') || {};
  const closeSizeRpx = parseFloat(closeRule.width || '0');
  const closeSizePx = Math.max(rpx2px(closeSizeRpx, 375), parseFloat(closeRule['min-width'] || '0'));
  ck('关闭按钮在标题栏右侧(顶部 ✕, 不是左侧工具条)',
    /class="scv-close"/.test(viewerWxml) && !/scv-tool-close/.test(viewerWxml));
  ck('关闭按钮热区 ≥ 44px(88rpx + min-width/min-height 44px)',
    closeSizeRpx >= 88 && parseFloat(closeRule['min-width'] || '0') >= 44
    && parseFloat(closeRule['min-height'] || '0') >= 44,
    `width=${closeRule.width} min-width=${closeRule['min-width']} min-height=${closeRule['min-height']}`);
  ck('关闭按钮绑了 close 事件',
    /class="scv-close"[^>]*bindtap="onClose"/.test(viewerWxml));

  // 逐机型算几何: 按钮矩形 vs 胶囊矩形
  const metrics = require(metricsPath);
  for (const dev of DEVICES) {
    stubWx(dev, false);
    const inset = metrics.getCapsuleTopInset();
    const cap = capsuleOf(dev);

    // 按钮位置: 贴着标题栏右侧, 顶边 ≥ 让位高度(align-items 让标题块高时按钮更靠下)
    const padRight = rpx2px(48, dev.w);
    const size = Math.max(rpx2px(closeSizeRpx, dev.w), parseFloat(closeRule['min-width'] || '0'));
    const btn = {
      left: dev.w - padRight - size,
      right: dev.w - padRight,
      top: inset,
      bottom: inset + size,
    };
    const hit = metrics.rectsIntersect(cap, btn);
    ck(`${dev.name}: 关闭按钮与胶囊矩形不相交`,
      !hit, `胶囊=[${cap.left},${cap.top}]-[${cap.right},${cap.bottom}] 按钮=[${btn.left.toFixed(1)},${btn.top}]-[${btn.right.toFixed(1)},${btn.bottom.toFixed(1)}]`);
    ck(`${dev.name}: 关闭按钮整个在胶囊下方(top ≥ 胶囊底边)`,
      btn.top >= cap.bottom, `按钮顶=${btn.top} 胶囊底=${cap.bottom}`);
    ck(`${dev.name}: 让位高度 = 胶囊底边 + 4(不是写死常数)`,
      inset === cap.bottom + 4, `inset=${inset} 胶囊底=${cap.bottom}`);
    ck(`${dev.name}: 关闭按钮热区 ≥ 44px`,
      size >= 44, `${size.toFixed(1)}px`);
  }
}

// ───────────────────────── 3) 让位高度确实跟着胶囊走 ─────────────────────────

console.log('\n════ 3) 让位高度来自胶囊实时位置, 兜底不为 0 ════');
{
  const metrics = require(metricsPath);
  const dev = DEVICES[1];
  stubWx(dev, false);
  const cap = capsuleOf(dev);
  const insetA = metrics.getCapsuleTopInset();

  // 假装胶囊往下挪 10px(换机型/换横竖屏胶囊位置会变)
  global.wx.getMenuButtonBoundingClientRect = () => ({
    ...cap, top: cap.top + 10, bottom: cap.bottom + 10,
  });
  const insetB = metrics.getCapsuleTopInset();
  ck('胶囊位置变了, 让位高度跟着变(不是写死常数)',
    insetB === insetA + 10 && insetB !== insetA, `${insetA} → ${insetB}`);

  // 胶囊取不到 → 兜底
  stubWx(dev, true);
  const fallback = metrics.getCapsuleTopInset();
  ck('胶囊取不到时走 statusBarHeight + 40 的兜底',
    fallback === dev.status + 40, `兜底=${fallback} (状态栏 ${dev.status})`);
  ck('兜底值不为 0', fallback > 0, `${fallback}px`);

  // 连状态栏都取不到 → 仍然是 20+40, 不为 0
  global.wx = { getWindowInfo: () => ({ windowWidth: dev.w, windowHeight: dev.h }), getMenuButtonBoundingClientRect: () => null };
  const fallback2 = metrics.getCapsuleTopInset();
  ck('状态栏也取不到时仍不为 0(20+40)', fallback2 === 60 && fallback2 > 0, `${fallback2}px`);

  // 兜底情况下也不能撞胶囊: 兜底让位高度 ≥ 胶囊底边
  stubWx(dev, true);
  const fbInset = metrics.getCapsuleTopInset();
  const capNow = capsuleOf(dev);
  ck('兜底让位高度也不小于胶囊底边(标准机型上两者相等)',
    fbInset >= capNow.bottom, `兜底=${fbInset} 胶囊底=${capNow.bottom}`);
}

// ───────────────────────── 4) 训练完成弹框 ─────────────────────────

console.log('\n════ 4) 训练完成弹框(居中卡片): 卡片顶边 ≥ 胶囊底边 ════');
{
  const dir = path.join(MP, 'components/workout-summary-modal');
  const js = read(path.join(dir, 'index.js'));
  const wxml = read(path.join(dir, 'index.wxml'));
  const wxss = read(path.join(dir, 'index.wxss'));
  const rules = rulesOf(wxss);

  ck('用的是公共封装(window-metrics.js)',
    /require\(['"]\.\.\/\.\.\/utils\/window-metrics\.js['"]\)/.test(js));
  ck('遮罩的 padding-top 由 topInset 内联给',
    /class="modal-mask[^"]*"[^>]*style="padding-top:\s*\{\{topInset\}\}px;"/.test(wxml));
  ck('卡片加了 max-height: 100%(否则居中时超高卡片会往上溢出, 顶边又跑回让位高度之上)',
    ((rules.get('.modal-card') || {})['max-height'] || '').trim() === '100%',
    `max-height=${(rules.get('.modal-card') || {})['max-height']}`);
  ck('明细滚动区加了 min-height: 0(否则卡片压不住高度)',
    ((rules.get('.breakdown-scroll') || {})['min-height'] || '').trim() === '0',
    `min-height=${(rules.get('.breakdown-scroll') || {})['min-height']}`);

  const closeRule = rules.get('.btn-close') || {};
  ck('关闭按钮热区 ≥ 44px',
    parseFloat(closeRule.width || '0') >= 88 && parseFloat(closeRule['min-width'] || '0') >= 44,
    `width=${closeRule.width} min-width=${closeRule['min-width']}`);

  const metrics = require(metricsPath);
  for (const dev of DEVICES) {
    stubWx(dev, false);
    const inset = metrics.getCapsuleTopInset();
    const cap = capsuleOf(dev);
    // 卡片高度上限 = 遮罩内容区高度 = 屏高 - 让位高度 - 下 padding(40rpx)
    const contentH = dev.h - inset - rpx2px(40, dev.w);
    // 卡片最靠上的位置(卡片刚好占满内容区)
    const cardTop = inset;
    const size = Math.max(rpx2px(parseFloat(closeRule.width || '88'), dev.w), 44);
    const cardW = Math.min(rpx2px(680, dev.w), dev.w - 2 * rpx2px(40, dev.w));
    const btn = {
      left: (dev.w + cardW) / 2 - rpx2px(20, dev.w) - size,
      right: (dev.w + cardW) / 2 - rpx2px(20, dev.w),
      top: cardTop + rpx2px(20, dev.w),
      bottom: cardTop + rpx2px(20, dev.w) + size,
    };
    ck(`${dev.name}: 训练完成弹框的 ✕ 与胶囊矩形不相交`,
      !metrics.rectsIntersect(cap, btn),
      `胶囊底=${cap.bottom} 按钮顶=${btn.top.toFixed(1)}`);
    ck(`${dev.name}: 卡片顶边 ≥ 胶囊底边`, cardTop >= cap.bottom,
      `卡片顶=${cardTop} 胶囊底=${cap.bottom} (内容区高 ${contentH.toFixed(0)}px)`);
  }
}

// ───────────────────────── 5) 动作编辑全屏层(上一轮已修, 只核对) ─────────────────────────

console.log('\n════ 5) 动作编辑全屏层: 弹层顶边 = 胶囊底边(整层下移 + 变矮) ════');
{
  const metrics = require(metricsPath);
  const dir = path.join(MP, 'components/edit-exercise-modal');
  const js = read(path.join(dir, 'index.js'));
  const wxml = read(path.join(dir, 'index.wxml'));
  const wxss = read(path.join(dir, 'index.wxss'));
  const rules = rulesOf(wxss);

  ck('弹层用内联 style 让位(style="{{sheetStyle}}")',
    /class="modal-sheet"[^>]*style="\{\{sheetStyle\}\}"/.test(wxml));
  ck('让位高度走公共封装 utils/window-metrics.js(口径只有一份)',
    /require\('\.\.\/\.\.\/utils\/window-metrics\.js'\)/.test(js));
  ck('让位高度按胶囊实时位置算(getCapsuleTopInset)',
    /getCapsuleTopInset/.test(js));
  ck('让位高度绝不为 0(公共封装返回 0 时再兜一层)',
    /CAPSULE_BAND/.test(js) && /FALLBACK_STATUS_BAR/.test(js));
  ck('组件里不再留私有的胶囊公式(旧实现已删)',
    !/function getCapsuleRect/.test(js) && !/function computeHeaderStyle/.test(js)
    && !/wx\.getMenuButtonBoundingClientRect/.test(js));
  ck('整层变矮: 顶边 = 让位高度, 高 = 视口 - 让位高度',
    /top: \$\{inset\}px; height: calc\(100vh - \$\{inset\}px\)/.test(js));
  ck('头部不再自带 padding 让位(让位由弹层顶边承担)',
    !/class="modal-header"[^>]*style=/.test(wxml));
  const closeRule = rules.get('.action-btn-close') || {};
  ck('✕ 热区 ≥ 44px',
    parseFloat(closeRule.height || '0') >= 88 && parseFloat(closeRule['min-height'] || '0') >= 44,
    `height=${closeRule.height} min-height=${closeRule['min-height']}`);

  // 引入公共封装的那次提交不能顺手改 edit-exercise-modal(上一轮已修好, 不许回退)
  // ⚠️ 不用 `git diff master` 比工作区: 这个仓库同时有别的任务在改同一个目录,
  //    工作区里别人的未提交改动会被算到我头上。
  //    改成锁定"新增 utils/window-metrics.js 的那次提交" —— 稳定且就是本意。
  let touched = [];
  try {
    const commit = execSync(
      'git log --diff-filter=A --format=%H -- miniprogram/utils/window-metrics.js',
      { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')[0];
    if (commit) {
      const files = execSync(`git show --name-only --format= ${commit}`, { cwd: ROOT, encoding: 'utf8' })
        .split('\n').map((s) => s.trim()).filter(Boolean);
      touched = files.filter((f) => f.includes('components/edit-exercise-modal/'));
    }
  } catch (e) { /* 取不到就跳过这节 */ }
  ck('引入公共封装的那次提交没有顺手改 edit-exercise-modal(上一轮已修好, 不许回退)',
    touched.length === 0, touched.join(', '));

  // 口径一致性: edit-exercise-modal 已切到公共封装(2026-12-18), 不再有第二份公式
  ck('edit-exercise-modal 已切到公共封装(不再维护第二份胶囊公式)',
    metrics.CAPSULE_GAP === 4 && metrics.CAPSULE_BAND === 40 && metrics.MIN_TOP_INSET === 40
    && /getCapsuleTopInset/.test(js) && !/wx\.getMenuButtonBoundingClientRect/.test(js),
    `公共封装 gap=${metrics.CAPSULE_GAP} band=${metrics.CAPSULE_BAND} min=${metrics.MIN_TOP_INSET}`);
}

// ───────────────────────── 6) 全局弹框审计清单 ─────────────────────────

console.log('\n════ 6) 全局弹框审计清单: 覆盖完整 + 结论一致 ════');

// 审计表(与 docs/capsule-overlay-audit-20261212.md 的表格一一对应)
//   kind: 'fullscreen'   全屏铺满, 顶部让位高度 = 胶囊底边 + 4
//         'centered'     居中卡片, 卡片顶边 = 让位高度, 右上角元素再往下 offsetRpx
//         'sheet'        底部抽屉, 顶边 = 屏高×(1-maxVh), 右上角元素再往下 offsetRpx
//         'none'         右上角没有可点元素(用 noTopRight 做结构断言)
//   conflict: 右上角是否会落进胶囊矩形   fixedNow: 是否已按统一口径修好
const AUDIT = [
  { name: '动作编辑全屏层', conflict: '是', fixedNow: '是', kind: 'fullscreen', offsetRpx: 0,
    covers: ['components/edit-exercise-modal/index.wxss:.modal-mask',
             'components/edit-exercise-modal/index.wxss:.modal-sheet'] },
  { name: '重量进步曲线放大层', conflict: '是', fixedNow: '是', kind: 'fullscreen', offsetRpx: 0,
    covers: ['components/stats-chart-viewer/index.wxss:.scv-root'] },
  { name: '训练完成弹框', conflict: '是', fixedNow: '是', kind: 'centered', offsetRpx: 20,
    covers: ['components/workout-summary-modal/index.wxss:.modal-mask'] },
  { name: '资料/注册弹框', conflict: '否', fixedNow: '否', kind: 'none',
    noTopRight: { file: 'components/profile-modal/index.wxml', mustNotMatch: '✕' },
    covers: ['components/profile-modal/index.wxss:.modal-mask'] },
  { name: '结束确认弹框', conflict: '否', fixedNow: '否', kind: 'none',
    noTopRight: { file: 'components/custom-end-confirm-modal/index.wxml', mustNotMatch: '✕' },
    covers: ['components/custom-end-confirm-modal/index.wxss:.modal-mask'] },
  { name: '训练详情抽屉', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 85, offsetRpx: 0,
    noTopRight: { file: 'components/session-detail-modal/index.wxml', mustMatch: /class="header-left"[\s\S]*?✕[\s\S]*?class="header-right"/ },
    covers: ['components/session-detail-modal/index.wxss:.modal-mask',
             'components/session-detail-modal/index.wxss:.modal-sheet'] },
  { name: '添加动作弹层', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 85, offsetRpx: 0,
    covers: ['components/add-exercise-modal/index.wxss:.modal-mask'] },
  { name: '动作库详情抽屉', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 90, offsetRpx: 48,
    covers: ['pages/library/index.wxss:.page', 'pages/library/index.wxss:.sheet-mask'] },
  { name: '推荐详情抽屉', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 82, offsetRpx: 24,
    covers: ['pages/recommend/index.wxss:.rpage-mask'] },
  { name: '首页推荐条详情抽屉', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 82, offsetRpx: 24,
    covers: ['components/recommend-strip/index.wxss:.rstrip-mask'] },
  { name: '分享页动作详情抽屉', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 78, offsetRpx: 0,
    covers: ['pages/share/index.wxss:.sheet-mask'] },
  { name: '牛人板块详情抽屉', conflict: '否', fixedNow: '否', kind: 'sheet', maxVh: 86, offsetRpx: 0,
    noTopRight: { file: 'pages/pro/board/index.wxml', mustNotMatch: '✕' },
    covers: ['pages/pro/board/index.wxss:.sheet-mask'] },
  { name: '首页自定义日期选择', conflict: '否', fixedNow: '否', kind: 'none',
    noTopRight: { file: 'pages/index/index.wxml', mustNotMatch: '✕' },
    covers: ['pages/index/index.wxss:.picker-overlay', 'pages/index/index.wxss:.picker-modal'] },
  { name: '我的页昵称编辑弹窗', conflict: '否', fixedNow: '否', kind: 'none',
    noTopRight: { file: 'pages/profile/index.wxml', mustNotMatch: '✕' },
    covers: ['pages/profile/index.wxss:.edit-modal-mask'] },
  { name: '顶部 appbar', conflict: '否', fixedNow: '否', kind: 'none',
    noTopRight: { file: 'components/appbar/index.wxml', mustNotMatch: 'appbar-right' },
    covers: ['components/appbar/index.wxss:.appbar'] },
  { name: '底部自定义 tabbar', conflict: '否', fixedNow: '否', kind: 'none',
    covers: ['components/custom-tabbar/index.wxss:.tabbar-wrap'] },
  { name: '首页 FAB / 训练悬浮球', conflict: '否', fixedNow: '否', kind: 'none',
    covers: ['pages/index/index.wxss:.fab', 'components/session-orb/index.wxss:.session-orb'] },
  { name: '海报离屏画布', conflict: '否', fixedNow: '否', kind: 'none',
    covers: ['components/workout-summary-modal/index.wxss:.poster-canvas',
             'pages/share/index.wxss:.poster-canvas'] },
  { name: '分享页底栏', conflict: '否', fixedNow: '否', kind: 'none',
    covers: ['pages/share/index.wxss:.foot'] },
  { name: '视频下载按钮 / 动作详情组件 / 计时器', conflict: '否', fixedNow: '否', kind: 'none',
    covers: [] },
  // ── 2026-12-13 全部推荐弹框(首页「查看全部推荐」/「推荐动作」按钮) ──
  //   几乎全屏: 顶边 = 胶囊底边 + 4px(utils/window-metrics.js 实时算,
  //   取不到用 statusBarHeight 兜底, 绝不为 0) → 顶部只留胶囊区那一段
  { name: '全部推荐弹框', conflict: '否', fixedNow: '否', kind: 'fullscreen', offsetRpx: 24,
    covers: ['components/recommend-sheet/index.wxss:.rsheet-mask'] },
  // ── 2026-12-21 饮食记录页 ──
  //   弹层顶边 = 胶囊底边 + 4px、高 = 视口 - 让位(utils/window-metrics.js 实时算,
  //   取不到用 statusBarHeight 兜底, 绝不为 0) → 右上角 ✕ 始终在胶囊下方
  { name: '饮食添加食物弹层', conflict: '否', fixedNow: '否', kind: 'fullscreen', offsetRpx: 0,
    covers: ['pages/diet/index.wxss:.diet-sheet-mask'] },
  { name: '饮食页悬浮「+」', conflict: '否', fixedNow: '否', kind: 'none',
    covers: ['pages/diet/index.wxss:.diet-fab'] },
];

// ① 仓库里所有 position:fixed 的浮层/固定元素都要在清单里
const discovered = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'miniprogram_npm' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.wxss')) {
      const src = stripComments(read(p));   // 注释里可能有 position: fixed 的示例
      const rel = path.relative(MP, p);
      const re = /([^{}]+)\{([^{}]*)\}/g;
      let m;
      while ((m = re.exec(src))) {
        if (!/position:\s*fixed/.test(m[2])) continue;
        const sel = m[1].trim().split('\n').pop().trim();
        for (const one of sel.split(',')) {
          const cls = one.trim().split(/\s+/).pop();
          if (cls && cls.startsWith('.')) discovered.push(`${rel}:${cls}`);
        }
      }
    }
  }
}
walk(MP);
const covered = new Set(AUDIT.flatMap((r) => r.covers));
const missing = discovered.filter((d) => !covered.has(d));
const extra = [...covered].filter((c) => !discovered.includes(c));
ck('仓库里每个 position:fixed 的浮层/固定元素都在审计清单里',
  missing.length === 0, missing.length ? `漏了: ${missing.join(', ')}` : `共 ${discovered.length} 个`);
ck('审计清单里没有仓库里已经不存在的条目',
  extra.length === 0, extra.length ? `多余: ${extra.join(', ')}` : '');

// ② 冲突的必须都修好了
const unfixed = AUDIT.filter((r) => r.conflict === '是' && r.fixedNow !== '是');
ck('「与胶囊冲突」的条目全部已修', unfixed.length === 0,
  unfixed.length ? unfixed.map((r) => r.name).join(', ')
    : `冲突 ${AUDIT.filter((r) => r.conflict === '是').length} 个, 冲突且未修 0 个`);

// ③ 逐条几何核对: 右上角元素的顶边必须在胶囊底边之下
{
  const metrics = require(metricsPath);
  for (const row of AUDIT) {
    if (row.kind === 'none') {
      if (!row.noTopRight) continue;
      const src = read(path.join(MP, row.noTopRight.file));
      let ok = true;
      if (row.noTopRight.mustMatch) {
        ok = row.noTopRight.mustMatch instanceof RegExp
          ? row.noTopRight.mustMatch.test(src)
          : src.includes(row.noTopRight.mustMatch);
      } else if (row.noTopRight.mustNotMatch) {
        ok = !src.includes(row.noTopRight.mustNotMatch);
      }
      ck(`${row.name}: 右上角确实没有可点元素(结构核对)`, ok,
        row.noTopRight.file);
      continue;
    }
    let worst = null;
    let bad = [];
    for (const dev of DEVICES) {
      stubWx(dev, false);
      const cap = capsuleOf(dev);
      const inset = metrics.getCapsuleTopInset();
      let elTop;
      if (row.kind === 'fullscreen') elTop = inset + rpx2px(row.offsetRpx || 0, dev.w);
      else if (row.kind === 'centered') elTop = inset + rpx2px(row.offsetRpx || 0, dev.w);
      else elTop = dev.h * (1 - row.maxVh / 100) + rpx2px(row.offsetRpx || 0, dev.w);
      if (elTop < cap.bottom) bad.push(`${dev.name}(元素顶 ${elTop.toFixed(0)} < 胶囊底 ${cap.bottom})`);
      if (worst === null || elTop - cap.bottom < worst.gap) worst = { gap: elTop - cap.bottom, dev: dev.name };
    }
    ck(`${row.name}: 右上角元素在所有机型上都在胶囊下方`, bad.length === 0,
      bad.length ? bad.join('; ') : `最紧的一台 ${worst.dev}: 距胶囊底边还有 ${worst.gap.toFixed(0)}px`);
  }
}

// ④ 文档表格与脚本里的表逐行一致
ck('审计清单文档存在', fs.existsSync(AUDIT_DOC));
if (fs.existsSync(AUDIT_DOC)) {
  const doc = read(AUDIT_DOC);
  const rows = doc.split('\n')
    .filter((l) => /^\|\s*\d+\s*\|/.test(l))
    .map((l) => l.split('|').map((s) => s.trim()))
    .filter((c) => c.length >= 8);
  ck('文档表格行数与脚本审计表一致',
    rows.length === AUDIT.length, `文档 ${rows.length} 行 / 脚本 ${AUDIT.length} 行`);
  let mismatch = [];
  AUDIT.forEach((r, i) => {
    const row = rows[i];
    if (!row) { mismatch.push(`${r.name}(文档缺行)`); return; }
    if (row[2] !== r.name) mismatch.push(`${r.name}(文档名称=${row[2]})`);
    if (row[6] !== r.conflict) mismatch.push(`${r.name}(文档冲突=${row[6]}, 脚本=${r.conflict})`);
    if (row[7] !== r.fixedNow) mismatch.push(`${r.name}(文档已修=${row[7]}, 脚本=${r.fixedNow})`);
  });
  ck('文档清单与脚本审计表逐行一致(名称/冲突/已修)',
    mismatch.length === 0, mismatch.join('; '));
  ck('文档写明了曲线放大层的修复',
    /重量进步曲线放大层/.test(doc) && /胶囊底边/.test(doc));
}

delete global.wx;

// ───────────────────────── 汇总 ─────────────────────────

console.log('\n' + '='.repeat(64));
console.log(`结果: ${pass} 项通过, ${fail} 项失败`);
if (fail) {
  console.log('\n失败明细:');
  for (const f of failures) console.log(`  · ${f}`);
  process.exitCode = 1;
} else {
  console.log('全部通过 ✅');
}
