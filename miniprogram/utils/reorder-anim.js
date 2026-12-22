/**
 * 首页动作模块「重排平滑上移动画」(FLIP) —— 纯函数 + 状态机
 *
 * 背景:
 *   首页动作模块按最新记录排在最前(_loadExerciseGroups 里把刚新增记录的动作 prepend)。
 *   在中间/靠后模块点「+」新增一组后, 该模块会从原位置跳到列表最前 —— 原来是瞬间闪现。
 *   这里用 FLIP(First-Last-Invert-Play) 把"位置突变"变成 transform 过渡:
 *     ① 重排前用 selector query 量出各模块的 top / height
 *     ② 用旧高度 + 新增记录行高(新增一组只会让该卡片多一行 grid, 行高可从旧 DOM 量出来)
 *        预测重排后的新 top
 *     ③ 新顺序渲染时直接把位移模块的 transform 设成 (旧 top - 新 top) 的反向偏移
 *        —— 和顺序变更在同一次 setData 里, 不会先按新位置闪一帧再跳回去
 *     ④ 下一帧改成 translate3d(0,0,0) + transition, 走真实 CSS 过渡
 *     ⑤ 过渡结束后清理所有 reorderStyle(不留 transform / transition / z-index)
 *
 *   ⚠️ 为什么不用"先 setData 新顺序 → 量新位置 → 设回旧位置 → 过渡":
 *      那样新顺序会先按最终位置渲染, 真机上会明显"闪一下再跳回旧位置再动画"。
 *      新增一组只改变那张卡片的 grid 行数(行高/行距可提前量出来), 其余卡片高度不变,
 *      所以新位置可以在渲染前算准。
 *
 * ⚠️ 本文件是纯函数/状态机, 不能在模块顶层碰 wx —— 自检脚本(check-reorder-anim.js)
 *    在 node 里直接 require 它跑断言。
 */

const DURATION_MS = 300;
const EASING = 'cubic-bezier(0.22, 0.61, 0.36, 1)';   // ease-out, iOS 观感
const MIN_DELTA_PX = 0.5;      // 小于半个像素的差值不算位移, 不播动画
const CLEANUP_BUFFER_MS = 80;  // 过渡结束后的清理余量(给视图层留一点余量, 不参与位移计算)

// 与 index.wxss 的口径保持一致(优先用 DOM 实测值, 这些常量只是"量不到"时的兜底)
// ⚠️ 自检 tools/check-reorder-anim.js 会解析 index.wxss 与这里逐项对账:
//    改了 index.wxss 的 gap / grid-template-columns / padding 而没同步这里 → 自检直接失败。
const LAYOUT_METRICS = {
  cardGapRpx: 12,       // .exercise-list { gap: 12rpx }
  gridGapRpx: 16,       // .ec-sets-grid { gap: 16rpx }
  gridColumns: 2,       // .ec-sets-grid { grid-template-columns: 1fr 1fr }
  latestPadSideRpx: 1,  // .exercise-card-track.latest-added { padding: 1rpx } 单边
  latestPadRpx: 2,      // padding 1rpx 上下各一 → 垂直合计 2rpx
};

const PHASE = {
  IDLE: 'idle',
  PRIMED: 'primed',      // 已按新顺序 + 反向偏移渲染, 等待下一帧开始过渡
  RUNNING: 'running',    // 过渡样式已生效, 等待时长走完清理
};

function idKey(id) {
  const n = Number(id);
  return Number.isFinite(n) ? n : String(id);
}

function setsCountOf(group) {
  if (!group) return 0;
  if (group.setsCount != null) {
    const n = Number(group.setsCount);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  if (Array.isArray(group.sets)) return group.sets.length;
  return 0;
}

function isLatestOf(group) {
  return !!(group && group.isLatestAdded);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function medianHeight(rects) {
  if (!Array.isArray(rects)) return 0;
  const heights = rects
    .map((r) => num(r && r.height))
    .filter((h) => Number.isFinite(h) && h > 0)
    .sort((a, b) => a - b);
  if (!heights.length) return 0;
  return heights[Math.floor(heights.length / 2)];
}

function medianPositive(values) {
  const arr = (Array.isArray(values) ? values : [])
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (!arr.length) return 0;
  return arr[Math.floor(arr.length / 2)];
}

/**
 * 从 .ec-set-item 的 rect 列表里挑一行的高度(取中位数, 容忍某一行恰好是编辑态偏高)
 *
 * 行高优先用"本次发生位移的那张卡自身"的 .ec-set-item 实测值,
 * 取不到(该卡没量到/不在屏幕内等)再退回全页所有 .ec-set-item 的中位数。
 *
 * @param {Array<{height:number}>} setItemRects 全页所有 .ec-set-item 的 rect
 * @param {Array<{height:number}>} [movedCardSetItems] 目标卡自身的 .ec-set-item 的 rect
 * @returns {number} 量不到返回 0
 */
function pickRowHeight(setItemRects, movedCardSetItems) {
  const own = medianHeight(movedCardSetItems);
  if (own > 0) return own;
  return medianHeight(setItemRects);
}

/**
 * 把全页扁平的 .ec-set-item rect 按所属卡片分组(供 pickRowHeight / measureGridMetrics 使用)
 *
 * 小程序 selector query 的 selectAll 只能拿到扁平列表, 这里按 rect 的垂直中心
 * 落在哪张 .exercise-card-track 的 top~bottom 之内归组; 不属于任何卡片轨道的
 * 孤立 rect 不参与分组(避免把其它来源的同名节点混进目标卡行高)。
 *
 * @param {Array<{top:number,height:number}>} tracks .exercise-card-track 的 rect(与旧 groups 同序)
 * @param {Array<{top:number,height:number}>} setItems .ec-set-item 的 rect
 * @returns {Array<Array<object>>} 与 tracks 一一对应的分组
 */
function groupSetItemsByTracks(tracks, setItems) {
  const list = Array.isArray(tracks) ? tracks : [];
  const groups = list.map(() => []);
  if (!Array.isArray(setItems) || !list.length) return groups;
  const bounds = list.map((t) => {
    const top = num(t && t.top);
    const height = num(t && t.height);
    return Number.isFinite(top) && Number.isFinite(height) && height > 0
      ? { top, bottom: top + height }
      : null;
  });
  setItems.forEach((item) => {
    if (!item) return;
    const top = num(item.top);
    const height = num(item.height);
    if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return;
    const center = top + height / 2;
    for (let i = 0; i < bounds.length; i++) {
      const b = bounds[i];
      if (!b) continue;
      if (center >= b.top && center <= b.bottom) {
        groups[i].push(item);
        return;
      }
    }
  });
  return groups;
}

/**
 * 从按卡片分组的 .ec-set-item rect 实测网格列数与垂直行距
 * 量不到时返回 0 → computePlan 退回 LAYOUT_METRICS(与 index.wxss 对账过的常量)
 *
 * @param {Array<Array<object>>} setItemsByCard groupSetItemsByTracks 的结果
 * @returns {{gridColumns:number,gridGap:number}}
 */
function measureGridMetrics(setItemsByCard) {
  const out = { gridColumns: 0, gridGap: 0 };
  if (!Array.isArray(setItemsByCard)) return out;
  const colCounts = [];
  const gaps = [];
  setItemsByCard.forEach((rects) => {
    if (!Array.isArray(rects) || !rects.length) return;
    const items = rects
      .map((r) => ({ top: num(r && r.top), height: num(r && r.height) }))
      .filter((r) => Number.isFinite(r.top) && Number.isFinite(r.height) && r.height > 0)
      .sort((a, b) => a.top - b.top);
    if (!items.length) return;
    // 同一行: top 差在 1px 内 (网格同一行顶部对齐)
    const rows = [];
    items.forEach((r) => {
      const row = rows[rows.length - 1];
      if (row && Math.abs(r.top - row[0].top) < 1) row.push(r);
      else rows.push([r]);
    });
    const maxCols = rows.reduce((m, row) => Math.max(m, row.length), 0);
    if (maxCols >= 2) colCounts.push(maxCols);
    for (let i = 1; i < rows.length; i++) {
      const prevTop = rows[i - 1][0].top;
      const prevBottom = rows[i - 1].reduce((m, r) => Math.max(m, r.top + r.height), prevTop);
      const nextTop = rows[i][0].top;
      const gap = nextTop - prevBottom;
      if (gap > 0) gaps.push(gap);
    }
  });
  if (colCounts.length) {
    const max = Math.max.apply(null, colCounts);
    if (max >= 2) out.gridColumns = max;
  }
  out.gridGap = medianPositive(gaps);
  return out;
}

function noPlan(reason) {
  return { animate: false, reason, items: [], durationMs: DURATION_MS, easing: EASING };
}

/**
 * 计算重排动画方案(纯函数)
 *
 * @param {object} input
 * @param {Array} input.oldGroups  旧顺序的 exerciseGroups(用于算旧索引/旧 set 数/旧高亮)
 * @param {Array} input.newGroups  新顺序的 exerciseGroups
 * @param {Array} input.oldRects   与 oldGroups 一一对应的旧 DOM rect({top,height})
 * @param {number} input.rowHeight 一条 .ec-set-item 的高度(px) —— 新增一组时多出的行高
 * @param {number} input.windowWidth 窗口宽度(px), 用于把 rpx 折算成 px
 * @param {number} [input.cardGap] 卡片间距(px); 不传则用旧 rect 反推, 再退回 12rpx
 * @param {number} [input.gridGap] 网格行距(px, DOM 实测); 量不到退回 16rpx
 * @param {number} [input.gridColumns] 网格列数(DOM 实测); 量不到退回 2 列
 * @param {number} [input.latestPad] latest-added 垂直内边距合计(px, DOM 实测); 退回 2rpx
 * @returns {{animate:boolean,reason:string,items:Array,durationMs:number,easing:string}}
 *   items 与 newGroups 同序: { exerciseId, delta, movedUp, oldIndex, newIndex }
 *   delta > 0 = 模块上移(旧的 top 在下面 → 初始反向偏移为正, 向上过渡回 0)
 *   delta < 0 = 模块下移(被别的卡片挤下去)
 */
function computePlan(input) {
  const opt = input || {};
  const oldGroups = Array.isArray(opt.oldGroups) ? opt.oldGroups : [];
  const newGroups = Array.isArray(opt.newGroups) ? opt.newGroups : [];
  const oldRects = Array.isArray(opt.oldRects) ? opt.oldRects : [];

  if (!oldGroups.length || !newGroups.length) return noPlan('empty');
  if (oldRects.length !== oldGroups.length) return noPlan('geometry-missing');
  if (oldGroups.length !== newGroups.length) return noPlan('set-changed');

  // ① 顺序真的变了才播动画 —— 顺序没变不白播
  let orderChanged = false;
  for (let i = 0; i < newGroups.length; i++) {
    if (idKey(newGroups[i] && newGroups[i].exercise_id) !== idKey(oldGroups[i] && oldGroups[i].exercise_id)) {
      orderChanged = true;
      break;
    }
  }
  if (!orderChanged) return noPlan('order-unchanged');

  // ② 收集旧几何信息
  const oldMap = new Map();
  for (let i = 0; i < oldGroups.length; i++) {
    const g = oldGroups[i];
    const k = idKey(g && g.exercise_id);
    if (oldMap.has(k)) return noPlan('duplicate-id');
    const top = num(oldRects[i] && oldRects[i].top);
    const height = num(oldRects[i] && oldRects[i].height);
    if (!Number.isFinite(top) || !Number.isFinite(height) || height <= 0) return noPlan('geometry-missing');
    oldMap.set(k, { group: g, rect: { top, height }, index: i });
  }

  const windowWidth = num(opt.windowWidth);
  if (!(windowWidth > 0)) return noPlan('bad-metrics');
  const rpx = windowWidth / 750;
  const rowHeight = num(opt.rowHeight);

  // 布局口径: DOM 实测优先, 量不到才退回与 index.wxss 对账过的常量
  const measuredGridGap = num(opt.gridGap);
  const gridGap = measuredGridGap > 0 ? measuredGridGap : LAYOUT_METRICS.gridGapRpx * rpx;
  const measuredLatestPad = num(opt.latestPad);
  const latestPad = measuredLatestPad >= 0 ? measuredLatestPad : LAYOUT_METRICS.latestPadRpx * rpx;
  const measuredColumns = num(opt.gridColumns);
  const gridColumns = Number.isFinite(measuredColumns) && measuredColumns >= 1
    ? Math.floor(measuredColumns)
    : LAYOUT_METRICS.gridColumns;

  // ③ 预测每个模块在新顺序下的高度(旧高度 + grid 行数变化 + latest-added 内边距变化)
  const newHeights = new Map();
  for (let i = 0; i < newGroups.length; i++) {
    const g = newGroups[i];
    const k = idKey(g && g.exercise_id);
    const old = oldMap.get(k);
    if (!old) return noPlan('set-changed');

    const oldRows = Math.ceil(setsCountOf(old.group) / gridColumns);
    const newRows = Math.ceil(setsCountOf(g) / gridColumns);
    const rowDelta = newRows - oldRows;
    if (rowDelta !== 0 && !(rowHeight > 0)) return noPlan('bad-row-height');

    const rowsGapDelta = Math.max(newRows - 1, 0) - Math.max(oldRows - 1, 0);
    const gridDelta = rowDelta * (rowHeight > 0 ? rowHeight : 0) + rowsGapDelta * gridGap;
    const padDelta = ((isLatestOf(g) ? 1 : 0) - (isLatestOf(old.group) ? 1 : 0)) * latestPad;
    newHeights.set(k, old.rect.height + gridDelta + padDelta);
  }

  // ④ 卡片间距: 优先用旧 DOM 量出来的真实值(至少 2 张卡时), 否则退回 12rpx
  let cardGap = num(opt.cardGap);
  if (!(cardGap >= 0)) {
    if (oldRects.length >= 2) {
      const t0 = num(oldRects[0] && oldRects[0].top);
      const h0 = num(oldRects[0] && oldRects[0].height);
      const t1 = num(oldRects[1] && oldRects[1].top);
      if (Number.isFinite(t0) && Number.isFinite(h0) && Number.isFinite(t1)) cardGap = t1 - (t0 + h0);
    }
    if (!(cardGap >= 0)) cardGap = LAYOUT_METRICS.cardGapRpx * rpx;
  }

  const listTop = oldRects[0].top;
  let cursor = listTop;
  const items = [];
  for (let i = 0; i < newGroups.length; i++) {
    if (i > 0) cursor += cardGap;
    const g = newGroups[i];
    const k = idKey(g && g.exercise_id);
    const old = oldMap.get(k);
    let delta = old.rect.top - cursor;
    if (!Number.isFinite(delta) || Math.abs(delta) < MIN_DELTA_PX) delta = 0;
    else delta = Math.round(delta * 100) / 100;
    items.push({
      exerciseId: g.exercise_id,
      delta,
      movedUp: delta > 0,
      oldIndex: old.index,
      newIndex: i,
    });
    cursor += newHeights.get(k);
  }

  if (!items.some((it) => it.delta !== 0)) return noPlan('no-displacement');
  return { animate: true, reason: 'reorder', items, durationMs: DURATION_MS, easing: EASING };
}

// ── 样式生成 / 清理 ────────────────────────────────────────────

function styleForItem(item, phase, plan) {
  // 上移的模块(z-index 3)压在同时下移的模块(2)上面, 交叉时不会从别人背后穿过
  const z = item.delta > 0 ? 3 : 2;
  if (phase === 'settle') {
    const dur = (plan && plan.durationMs) || DURATION_MS;
    const ease = (plan && plan.easing) || EASING;
    return `transform: translate3d(0, 0, 0); transition: transform ${dur}ms ${ease}; z-index: ${z}; will-change: transform;`;
  }
  return `transform: translate3d(0, ${item.delta}px, 0); transition: none; z-index: ${z}; will-change: transform;`;
}

function applyStyles(groups, plan, phase) {
  const deltaMap = new Map();
  if (plan && plan.animate && Array.isArray(plan.items)) {
    plan.items.forEach((it) => {
      if (it && it.delta) deltaMap.set(idKey(it.exerciseId), it);
    });
  }
  return (groups || []).map((g) => {
    if (!g) return g;
    const next = { ...g };
    delete next.reorderStyle;
    const it = deltaMap.get(idKey(g.exercise_id));
    if (it) next.reorderStyle = styleForItem(it, phase, plan);
    return next;
  });
}

/** 第一帧: 新顺序 + 反向偏移(不对齐旧位置, transition:none) */
function applyInitialStyles(groups, plan) {
  return applyStyles(groups, plan, 'initial');
}

/** 第二帧: 位移回 0, 开启 transform 过渡 */
function applySettleStyles(groups, plan) {
  return applyStyles(groups, plan, 'settle');
}

/** 清掉所有模块上的 reorderStyle(不残留 transform / transition / z-index) */
function clearStyles(groups) {
  return (groups || []).map((g) => {
    if (!g || g.reorderStyle === undefined) return g;
    const next = { ...g };
    delete next.reorderStyle;
    return next;
  });
}

function hasStyles(groups) {
  return (groups || []).some((g) => !!(g && typeof g.reorderStyle === 'string' && g.reorderStyle !== ''));
}

// ── 动画状态机 ────────────────────────────────────────────────
//   idle --start(plan)--> primed --markRunning--> running --finish--> idle
//   cancel 从任意状态回到 idle 且换 token(旧回调/旧定时器看到 token 不一致就作废)

function createState() {
  return { phase: PHASE.IDLE, token: 0, ids: [], durationMs: 0 };
}

function start(state, plan) {
  const prev = state || createState();
  const token = (Number(prev.token) || 0) + 1;
  const ids = [];
  if (plan && plan.animate && Array.isArray(plan.items)) {
    plan.items.forEach((it) => {
      if (it && it.delta) ids.push(idKey(it.exerciseId));
    });
  }
  if (!ids.length) return { phase: PHASE.IDLE, token, ids: [], durationMs: 0 };
  return {
    phase: PHASE.PRIMED,
    token,
    ids,
    durationMs: (plan && plan.durationMs) || DURATION_MS,
  };
}

function markRunning(state) {
  if (!state || state.phase !== PHASE.PRIMED) return state || createState();
  return {
    phase: PHASE.RUNNING,
    token: state.token,
    ids: state.ids.slice(),
    durationMs: state.durationMs,
  };
}

function finish(state) {
  if (!state) return createState();
  return { phase: PHASE.IDLE, token: state.token, ids: [], durationMs: 0 };
}

function cancel(state) {
  const prev = state || createState();
  return {
    phase: PHASE.IDLE,
    token: (Number(prev.token) || 0) + 1,
    ids: [],
    durationMs: 0,
  };
}

function isCurrent(state, token) {
  return !!state && state.phase !== PHASE.IDLE && state.token === token;
}

module.exports = {
  DURATION_MS,
  EASING,
  MIN_DELTA_PX,
  CLEANUP_BUFFER_MS,
  LAYOUT_METRICS,
  PHASE,
  pickRowHeight,
  groupSetItemsByTracks,
  measureGridMetrics,
  computePlan,
  applyInitialStyles,
  applySettleStyles,
  clearStyles,
  hasStyles,
  createState,
  start,
  markRunning,
  finish,
  cancel,
  isCurrent,
};
