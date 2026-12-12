// utils/window-metrics.js —— 窗口 / 微信胶囊度量(全屏弹框统一口径)
//
// 为什么要有这个文件:
//   小程序页面用的是 navigationStyle: custom —— 微信右上角的胶囊按钮
//   (··· + ⊙)**浮在页面内容之上**, 不是原生导航栏的一部分。
//   所以任何一个"铺满全屏"的弹层(全屏编辑层 / 全屏图表层)如果自己不做避让,
//   右上角的 ✕ 就会被胶囊压住 → 用户点不到 → 退不出去。
//
//   之前这套算法只写在 components/edit-exercise-modal/index.js 里(模块私有),
//   别的弹层想用就得再抄一遍 —— 抄两份的公式, 迟早有一份忘了改。
//   这里抽成**唯一的一份**, 各弹框都从这儿取胶囊位置与让位高度。
//
// 口径(2026-12-12 用户定的标准):
//   ① 让位高度按胶囊的**底边**算: cap.bottom + CAPSULE_GAP
//      —— 不是"跟胶囊并排", 是整个落在胶囊下面(理由见 edit-exercise-modal 的注释)
//   ② 胶囊位置取不到时兜底: statusBarHeight + CAPSULE_BAND(40px)
//      —— 兜底值**绝不为 0**: 写 0 等于没让位, ✕ 还是会撞上胶囊/状态栏
//   ③ 页面用原生导航栏(windowTop > 0)时不用让位:
//      WebView 本来就在导航栏下面, 胶囊不在内容区里
//
// ⚠️ 这个文件**不能**在模块顶层碰 wx:
//   自检脚本(check-capsule-safe.js)在 node 里 require 它做断言,
//   node 里没有 wx, 顶层调用会直接抛。取值的动作一律放进函数里。

/** 胶囊底边之下留的间隙(px) */
const CAPSULE_GAP = 4;

/** 胶囊取不到时, 状态栏之下让出的"胶囊带"高度(px) */
const CAPSULE_BAND = 40;

/** 连状态栏高度都取不到时的兜底(px) —— 典型 iOS 值 */
const FALLBACK_STATUS_BAR = 20;

/** 让位高度的最后一层兜底(px) —— 绝不为 0 */
const MIN_TOP_INSET = 40;

/**
 * 取窗口信息(状态栏高度 / 窗口宽高 / windowTop)
 *
 * ⚠️ getWindowInfo 是新接口, 老基础库没有 → 退回 getSystemInfoSync,
 *    两个都拿不到就返回 null(调用方自己兜底)。
 */
function getWindowMetrics() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getWindowInfo === 'function') {
      const info = wx.getWindowInfo();
      if (info && info.windowWidth) return info;
    }
  } catch (e) { /* 换下一个接口 */ }
  try {
    if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
      return wx.getSystemInfoSync();
    }
  } catch (e) { /* 拿不到就算了 */ }
  return null;
}

/**
 * 取微信胶囊按钮的矩形(相对视口左上角)
 *
 * @returns {{top:number,right:number,bottom:number,left:number,width:number,height:number}|null}
 *   取不到返回 null(调用方走 statusBar 兜底)
 */
function getCapsuleRect() {
  try {
    if (typeof wx !== 'undefined' && typeof wx.getMenuButtonBoundingClientRect === 'function') {
      const r = wx.getMenuButtonBoundingClientRect();
      if (r && r.width > 0 && r.left > 0 && r.bottom > 0) return r;
    }
  } catch (e) { /* 拿不到就靠 statusBarHeight 兜底 */ }
  return null;
}

/**
 * 算"顶部要让出多少"(px) —— 全屏弹框统一的让位高度
 *
 * @param {object} [opts]
 * @param {object} [opts.capsuleRect]  直接指定胶囊矩形(自检脚本用; 不传就现场取)
 * @param {object} [opts.windowInfo]   直接指定窗口信息(自检脚本用)
 * @param {number} [opts.gap]          胶囊底边之下的间隙(默认 CAPSULE_GAP)
 * @returns {number} 让位高度(px, **绝不为 0**)
 */
function getCapsuleTopInset(opts) {
  const o = opts || {};
  const info = o.windowInfo !== undefined ? o.windowInfo : getWindowMetrics();

  // 原生导航栏: 内容区本来就在胶囊下面 → 不用让位
  const windowTop = (info && typeof info.windowTop === 'number') ? info.windowTop : 0;
  if (windowTop > 0) return 0;

  const statusBarHeight = (info && info.statusBarHeight) || 0;
  const cap = o.capsuleRect !== undefined ? o.capsuleRect : getCapsuleRect();

  let topInset = 0;
  if (cap && cap.bottom > 0) {
    topInset = Math.round(cap.bottom + (o.gap !== undefined ? o.gap : CAPSULE_GAP));
  } else {
    // 胶囊取不到: 状态栏 + 胶囊带(标准胶囊 32px + 4px 间隙 + 4px 余量)
    topInset = Math.round((statusBarHeight || FALLBACK_STATUS_BAR) + CAPSULE_BAND);
  }
  if (topInset <= 0) topInset = MIN_TOP_INSET;   // 兜底的兜底: 绝不写 0
  return topInset;
}

/**
 * 让位高度 → 内联 style(直接塞给 wxml 的 style="{{xxx}}")
 *
 * @param {object} [opts] 同 getCapsuleTopInset
 * @returns {string} 例如 'padding-top: 87px;'
 */
function getCapsuleTopStyle(opts) {
  const inset = getCapsuleTopInset(opts);
  return `padding-top: ${inset}px;`;
}

/**
 * 两个矩形是否相交(边界接触不算相交)
 *
 * 用途: 自检脚本断言"关闭按钮的矩形"与"胶囊矩形"不相交。
 *      运行时也能用 —— 判断某个绝对定位的元素会不会落到胶囊底下。
 *
 * @param {{left:number,top:number,right:number,bottom:number}} a
 * @param {{left:number,top:number,right:number,bottom:number}} b
 * @returns {boolean}
 */
function rectsIntersect(a, b) {
  if (!a || !b) return false;
  const al = Number(a.left), at = Number(a.top), ar = Number(a.right), ab = Number(a.bottom);
  const bl = Number(b.left), bt = Number(b.top), br = Number(b.right), bb = Number(b.bottom);
  if ([al, at, ar, ab, bl, bt, br, bb].some((v) => !isFinite(v))) return false;
  return al < br && bl < ar && at < bb && bt < ab;
}

/**
 * 胶囊底边之下"还能放东西"的起点(px) —— 顶部元素该从这儿开始
 *
 * 与 getCapsuleTopInset 的区别: 那个是"要撑开多少", 这个是"从哪儿开始摆"。
 */
function getSafeContentTop(opts) {
  return getCapsuleTopInset(opts);
}

module.exports = {
  CAPSULE_GAP,
  CAPSULE_BAND,
  FALLBACK_STATUS_BAR,
  MIN_TOP_INSET,
  getWindowMetrics,
  getCapsuleRect,
  getCapsuleTopInset,
  getCapsuleTopStyle,
  getSafeContentTop,
  rectsIntersect,
};
