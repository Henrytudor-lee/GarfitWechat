// utils/stats-chart.js — 统计页「重量进步曲线」的纯计算 + Canvas 绘制
//
// 为什么单独抽出来:
//   1) 卡片里的预览曲线和全屏可缩放视图画的是**同一张图**, 两边共用一份算法,
//      不然改一次坐标轴要改两处, 很快就会画出两个样。
//   2) 缩放/平移/tooltip/刻度全是纯计算, 抽出来才能被 node 脚本直接 require
//      跑断言(见 tools/check-stats-chart.js), 不依赖小程序运行时。
//
// ⚠️ 本文件**不许引用 wx / getApp** —— utils/theme.js 顶层就调 getApp(),
//    node 里 require 会直接炸。所以主题色由调用方用 buildColors(themeVars) 传进来。
//
// 口径(与后端 stats.exerciseRecords 对齐, 见 docs/feature_design_stats_calories_history_20261212.md §A5):
//   - 后端已按天聚合: 一行 = 一天, 重量/次数来自同一行(严格配套)。
//   - 前端只负责画: X 轴用**真实日期**(不是记录序号), Y 轴不从 0 起算。
//   - 自重动作(weight=0)也有曲线: 改用「次数」当纵轴, 不让卡片消失。

const SCALE_MIN = 0.8;      // 最小缩放倍率(略缩小, 看得见上下留白)
const SCALE_MAX = 8;        // 最大缩放倍率
const SCALE_FACTOR = 1.2;   // 按钮每次缩放的倍率

// ───────────────────────────── 基础工具 ─────────────────────────────

function num(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function clamp(v, lo, hi) {
  if (!isFinite(v)) return lo;
  return v < lo ? lo : (v > hi ? hi : v);
}

/** 模板填空: '第 {n} 组' + {n: 3} → '第 3 组' */
function fillTemplate(tpl, vars) {
  if (!tpl) return '';
  let s = String(tpl);
  Object.keys(vars || {}).forEach((k) => {
    s = s.split(`{${k}}`).join(String(vars[k]));
  });
  return s;
}

// ───────────────────────────── 数据整形 ─────────────────────────────

/**
 * 后端按天聚合的 records → 图表用的结构
 *
 * @param {Array} records [{ date, weight, weight_raw, weight_unit, reps, set_no, sets_count, session_count }]
 * @returns {object} { points, metric, hasWeight, hasBodyweightDay, hasData }
 *   metric = 'weight' 用重量画(有负重记录时); 'reps' 用次数画(纯自重动作)
 */
function buildChartSeries(records) {
  const rows = (Array.isArray(records) ? records : [])
    .map((r) => ({
      date: String(r.date || ''),
      weight: num(r.weight),                       // kg, 后端已统一换算
      weightRaw: num(r.weight_raw),
      unit: r.weight_unit || 'kg',
      reps: num(r.reps),
      setNo: num(r.set_no),
      setsCount: num(r.sets_count),
      sessionCount: num(r.session_count),
    }))
    .filter((r) => r.date);

  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const hasWeight = rows.some((r) => r.weight > 0);
  const hasBodyweightDay = rows.some((r) => r.weight <= 0);
  const metric = hasWeight ? 'weight' : 'reps';

  // 有可用数值才算有数据 —— 全 0 的次数(比如只记了时长)画出来是一条贴底的直线, 不如不画
  const hasData = metric === 'weight'
    ? rows.some((r) => r.weight > 0)
    : rows.some((r) => r.reps > 0);

  return { points: rows, metric, hasWeight, hasBodyweightDay, hasData };
}

/** 主曲线每个点的值(没有值的点返回 null, 画线时断开) */
function primaryValues(series) {
  const metric = series.metric || 'weight';
  return series.points.map((p) => {
    if (metric === 'weight') return p.weight > 0 ? p.weight : null;
    return p.reps > 0 ? p.reps : null;
  });
}

/** 副曲线(次数): 只在"有负重也有自重日"的混合场景画, 用右轴 */
function secondaryValues(series) {
  return series.points.map((p) => p.reps > 0 ? p.reps : null);
}

/**
 * 找上一个"有值"的点 —— tooltip 的「较上次」要跟它比
 * @returns {number} 索引, 没有则 -1
 */
function prevComparableIndex(series, index) {
  const vals = primaryValues(series);
  for (let i = index - 1; i >= 0; i--) {
    if (vals[i] !== null) return i;
  }
  return -1;
}

// ───────────────────────────── 缩放状态 ─────────────────────────────

function clampScale(scale) {
  return clamp(num(scale) || 1, SCALE_MIN, SCALE_MAX);
}

/** 按钮缩放: dir 'in' 放大 / 'out' 缩小, 越界就贴边 */
function zoomScale(scale, dir) {
  const factor = dir === 'out' ? 1 / SCALE_FACTOR : SCALE_FACTOR;
  return clampScale(clampScale(scale) * factor);
}

/** 当前缩放下能看到的点数(浮点) */
function spanFor(total, scale) {
  if (!total) return 0;
  return Math.max(2, total / clampScale(scale));
}

/**
 * 平移偏移夹紧 —— offset 是"窗口左边缘落在第几个点"(浮点, 可为负=两侧留白)
 *
 * ⚠️ 方向别搞反:
 *   offset 越大 = 窗口越往右 = 看到越晚的数据(拖手指向左 → offset 变大)。
 *   窗口盖住 [offset, offset+span], 所以:
 *     - span ≤ total(放大后): 合法区间 [0, total-span]
 *       offset=0 → 看最早那段; offset=total-span → 看最晚那段
 *     - span > total(缩到 0.8 倍, 图比数据宽): 合法区间 [total-span, 0]
 *       允许两侧留白, 让数据居中
 *   合起来就是夹在 [min(0, total-span), max(0, total-span)]。
 */
function clampOffset(offset, total, span) {
  const hi = Math.max(0, num(total) - num(span));
  const lo = Math.min(0, num(total) - num(span));
  return clamp(num(offset), lo, hi);
}

/**
 * 以某个像素点为锚做缩放 —— 锚点下的数据点缩放前后停在原地
 *
 * @param {object} state { scale, offset }
 * @param {number} newScale 目标倍率
 * @param {number} anchorX  锚点像素(相对绘图区左边)
 * @param {object} geom { plotW, total }
 * @returns {object} { scale, offset }
 */
function zoomAround(state, newScale, anchorX, geom) {
  const total = geom.total;
  const oldSpan = spanFor(total, state.scale);
  const oldOffset = clampOffset(state.offset, total, oldSpan);
  const ratio = geom.plotW > 0 ? clamp(anchorX / geom.plotW, 0, 1) : 0.5;
  // 缩放前, 锚点落在第几个点上(浮点)
  const anchorIndex = oldOffset + ratio * oldSpan;

  const scale = clampScale(newScale);
  const span = spanFor(total, scale);
  const offset = clampOffset(anchorIndex - ratio * span, total, span);
  return { scale, offset };
}

// ───────────────────────────── 坐标轴 ─────────────────────────────

/** 取一个"好看"的刻度步长(1 / 2 / 2.5 / 5 / 10 × 10^k) */
function niceStep(raw) {
  if (!isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = Math.pow(10, exp);
  const norm = raw / base;
  let mult;
  if (norm <= 1) mult = 1;
  else if (norm <= 2) mult = 2;
  else if (norm <= 2.5) mult = 2.5;
  else if (norm <= 5) mult = 5;
  else mult = 10;
  return mult * base;
}

/**
 * Y 轴范围 —— **不从 0 起算**(D12), 否则 40~60kg 的数据全被压在下面
 * @param {Array<number>} values 参与计算的值(null 忽略)
 * @param {object} opts { tickCount }
 */
function computeYRange(values, opts) {
  const o = opts || {};
  const vs = (values || []).filter((v) => v !== null && v !== undefined && isFinite(v));
  if (!vs.length) return { min: 0, max: 1, step: 1, ticks: [0, 1] };

  let min = Math.min.apply(null, vs);
  let max = Math.max.apply(null, vs);
  if (min === max) {
    const d = Math.max(1, Math.abs(min) * 0.2);
    max = min + d;
    min = Math.max(0, min - d);
  }
  const span = max - min;
  const pad = span * 0.15;
  const lo = Math.max(0, min - pad);
  const hi = max + pad;

  const step = niceStep((hi - lo) / (o.tickCount || 4));
  const niceMin = Math.floor(lo / step) * step;
  const niceMax = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = niceMin; v <= niceMax + step * 1e-6; v += step) {
    ticks.push(Math.round(v * 1e6) / 1e6);
  }
  return { min: niceMin, max: niceMax, step, ticks };
}

/**
 * X 轴刻度 —— 按**日期**取标签, 并按能放下的标签数自动决定密度
 *
 * @param {Array} points 可见的点
 * @param {number} maxLabels 最多放几个标签(按像素宽度算)
 * @returns {Array} [{ index, label, full }]
 */
function pickDateTicks(points, maxLabels) {
  const n = (points || []).length;
  if (!n) return [];
  const budget = Math.max(2, num(maxLabels) || 6);

  const idx = [];
  if (n <= budget) {
    for (let i = 0; i < n; i++) idx.push(i);
  } else {
    // 步长按"含首尾一共不超过 budget 个"来算:
    //   step = ceil((n-1) / (budget-1))
    // ⚠️ 早先写成 ceil(n / budget), 结果末尾再补一个最后点 → 标签数变成 budget+1,
    //    最后一个标签跟倒数第二个挨太近, 还是会叠字。
    const step = Math.max(1, Math.ceil((n - 1) / (budget - 1)));
    for (let i = 0; i < n; i += step) idx.push(i);
    const last = n - 1;
    if (idx[idx.length - 1] !== last) {
      // 末尾标签跟上一个挨太近就把上一个换掉, 免得叠字
      if (last - idx[idx.length - 1] < step * 0.6) idx.pop();
      idx.push(last);
    }
  }

  return idx.map((i) => ({
    index: i,
    label: formatDateLabel(points[i].date, i === 0 || i === n - 1),
    full: i === 0 || i === n - 1,
  }));
}

/**
 * 日期标签: 中间用 MM-DD, 首尾用 YYYY-MM-DD
 *
 * ⚠️ 不走 new Date('2026-10-02') —— 那个字符串按 UTC 零点解析,
 *    在 UTC-8 的机器上日期整体前移一天。这里按字符串切片, 与时区无关。
 */
function formatDateLabel(date, full) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!m) return String(date || '');
  return full ? `${m[1]}-${m[2]}-${m[3]}` : `${m[2]}-${m[3]}`;
}

// ───────────────────────────── tooltip ─────────────────────────────

/**
 * 生成 tooltip 的两行文案
 *
 * @param {object} point  当前点
 * @param {object} prev   上一个有值的点(没有则 null)
 * @param {object} opts   { t, metric }
 * @returns {Array<string>} [标题行, 详情行]
 */
function formatTooltip(point, prev, opts) {
  const o = opts || {};
  const t = o.t || {};
  const metric = o.metric || 'weight';
  if (!point) return [];

  const repsUnit = t.REPS_UNIT || '次';
  const isRepsMode = metric === 'reps' || point.weight <= 0;

  // 重量按用户**原始单位**显示(lb 用户看到 lb, 不是被换算过的 kg)
  let weightText = '';
  if (!isRepsMode) {
    const raw = point.weightRaw > 0 ? point.weightRaw : point.weight;
    weightText = `${Math.round(raw * 100) / 100}${point.unit || 'kg'}`;
  }
  const valueText = isRepsMode
    ? `${point.reps} ${repsUnit}`
    : `${weightText} × ${point.reps}`;

  const title = `${point.date}    ${valueText}`;

  const parts = [];
  if (point.setNo > 0) {
    parts.push(fillTemplate(t.CHART_TOOLTIP_SET || '当天第 {n} 组', { n: point.setNo }));
  }
  if (point.sessionCount > 0) {
    parts.push(fillTemplate(t.CHART_TOOLTIP_SESSIONS || '当天 {n} 次训练', { n: point.sessionCount }));
  }
  if (prev) {
    const diff = isRepsMode ? point.reps - prev.reps : point.weight - prev.weight;
    if (Math.abs(diff) >= 0.01) {
      const sign = diff > 0 ? '+' : '-';
      const abs = Math.abs(diff);
      const unit = isRepsMode ? repsUnit : 'kg';
      const d = `${sign}${Math.round(abs * 100) / 100}${unit}`;
      parts.push(fillTemplate(t.CHART_TOOLTIP_DELTA || '较上次 {d}', { d }));
    }
  }

  return parts.length ? [title, parts.join(' · ')] : [title];
}

// ───────────────────────────── 主题配色 ─────────────────────────────

/**
 * 从 theme.js 的 THEMES[theme] 变出一套画图用的颜色(不新造色板)
 * @param {object} themeVars THEMES.day / THEMES.night
 */
function buildColors(themeVars) {
  const v = themeVars || {};
  return {
    bg: v.surface || '#1c1c1c',
    grid: v.divider || 'rgba(255,255,255,0.10)',
    axis: v['text-muted'] || '#71717a',
    label: v['text-secondary'] || '#a1a1aa',
    line: v.primary || '#ccf200',
    point: v.primary || '#ccf200',
    areaTop: 'rgba(204,242,0,0.15)',
    areaBottom: 'rgba(204,242,0,0.02)',
    secondary: v['text-muted'] || '#71717a',
  };
}

// ───────────────────────────── 绘制 ─────────────────────────────

/**
 * 画整张图(卡片预览 / 全屏视图共用)
 *
 * 坐标系: offset 是"窗口左边缘落在第几个点"(浮点), span 是窗口覆盖几个点。
 * 两边都连续, 平移才不会有台阶感。
 *
 * @param {object} ctx    Canvas 2D 上下文
 * @param {object} opts
 *   width, height   逻辑尺寸(px)
 *   series          buildChartSeries() 的结果
 *   colors          buildColors() 的结果
 *   scale, offset   缩放/平移状态
 *   activeIndex     选中的点(全局索引), 没有就 -1
 *   showValueLabels 放大后, 在点上方标数值
 *   maxLabels       X 轴最多几个日期标签
 * @returns {object} 布局信息(给 tooltip 定位用)
 */
function drawChart(ctx, opts) {
  const o = opts || {};
  const series = o.series;
  const points = (series && series.points) || [];
  const width = num(o.width);
  const height = num(o.height);
  if (!ctx || !points.length || width <= 0 || height <= 0) {
    return { empty: true, plotLeft: 0, plotTop: 0, plotW: 0, plotH: 0, points: [] };
  }

  const colors = o.colors || buildColors(null);
  const metric = series.metric || 'weight';
  const scale = clampScale(o.scale);
  const pad = { t: 18, r: 16, b: 30, l: 44 };
  const plotW = Math.max(10, width - pad.l - pad.r);
  const plotH = Math.max(10, height - pad.t - pad.b);

  const total = points.length;
  const span = spanFor(total, scale);
  const offset = clampOffset(o.offset, total, span);

  // 可见的点(闭区间 [offset, offset+span])
  const firstIdx = Math.max(0, Math.ceil(offset));
  const lastIdx = Math.min(total - 1, Math.floor(offset + span));
  const visible = [];
  for (let i = firstIdx; i <= lastIdx; i++) visible.push(points[i]);

  const allP = primaryValues(series);
  const pVals = [];
  for (let i = firstIdx; i <= lastIdx; i++) pVals.push(allP[i]);

  const allS = secondaryValues(series);
  const sVals = metric === 'weight' && series.hasBodyweightDay
    ? allS.slice(firstIdx, lastIdx + 1)
    : null;

  const yRange = computeYRange(pVals, { tickCount: 4 });
  const sRange = sVals ? computeYRange(sVals, { tickCount: 4 }) : null;

  const stepX = plotW / span;
  const xOf = (localIndex) => pad.l + (firstIdx + localIndex - offset) * stepX;
  const yOf = (v) => pad.t + plotH - ((v - yRange.min) / (yRange.max - yRange.min)) * plotH;
  const ysOf = (v) => pad.t + plotH - ((v - sRange.min) / (sRange.max - sRange.min)) * plotH;

  // ── 背景 ──
  if (colors.bg) {
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, width, height);
  }

  // ── 网格 + Y 轴刻度 ──
  ctx.strokeStyle = colors.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = colors.axis;
  ctx.font = '9px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  yRange.ticks.forEach((v) => {
    const y = Math.round(yOf(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(pad.l + plotW, y);
    ctx.stroke();
    ctx.fillText(String(v), pad.l - 6, y);
  });

  // 右轴(副曲线) —— 混合场景才有
  if (sRange) {
    ctx.textAlign = 'left';
    ctx.fillStyle = colors.secondary;
    sRange.ticks.forEach((v) => {
      ctx.fillText(String(v), pad.l + plotW + 4, ysOf(v));
    });
  }

  // ── X 轴日期标签 ──
  const maxLabels = o.maxLabels || Math.max(2, Math.floor(plotW / 58));
  const ticks = pickDateTicks(visible, maxLabels);
  ctx.fillStyle = colors.label;
  ctx.font = '9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ticks.forEach((tk) => {
    const x = xOf(tk.index);
    if (x < pad.l - 4 || x > pad.l + plotW + 4) return;
    ctx.fillText(tk.label, x, pad.t + plotH + 8);
  });

  // ── 主曲线(含渐变填充) ──
  const segments = [];
  let cur = [];
  pVals.forEach((v, i) => {
    if (v === null) {
      if (cur.length) segments.push(cur);
      cur = [];
    } else {
      cur.push({ x: xOf(i), y: yOf(v), v });
    }
  });
  if (cur.length) segments.push(cur);

  segments.forEach((seg) => {
    if (seg.length < 2) {
      // 单点也要画出来(只有一个训练日时)
      ctx.beginPath();
      ctx.arc(seg[0].x, seg[0].y, 3, 0, Math.PI * 2);
      ctx.fillStyle = colors.line;
      ctx.fill();
      return;
    }
    // 填充
    const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + plotH);
    grad.addColorStop(0, colors.areaTop);
    grad.addColorStop(1, colors.areaBottom);
    ctx.beginPath();
    ctx.moveTo(seg[0].x, pad.t + plotH);
    seg.forEach((p, i) => {
      if (i === 0) ctx.lineTo(p.x, p.y);
      else {
        const prev = seg[i - 1];
        const mx = (prev.x + p.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, mx, (prev.y + p.y) / 2);
        ctx.quadraticCurveTo(mx, (prev.y + p.y) / 2, p.x, p.y);
      }
    });
    ctx.lineTo(seg[seg.length - 1].x, pad.t + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 描线
    ctx.beginPath();
    seg.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x, p.y);
      else {
        const prev = seg[i - 1];
        const mx = (prev.x + p.x) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, mx, (prev.y + p.y) / 2);
        ctx.quadraticCurveTo(mx, (prev.y + p.y) / 2, p.x, p.y);
      }
    });
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  });

  // ── 副曲线(次数, 虚线) ──
  if (sVals) {
    const segs = [];
    let curS = [];
    sVals.forEach((v, i) => {
      if (v === null) {
        if (curS.length) segs.push(curS);
        curS = [];
      } else {
        curS.push({ x: xOf(i), y: ysOf(v) });
      }
    });
    if (curS.length) segs.push(curS);
    ctx.save();
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([4, 3]);
    ctx.strokeStyle = colors.secondary;
    ctx.lineWidth = 1.5;
    segs.forEach((seg) => {
      if (seg.length < 2) return;
      ctx.beginPath();
      seg.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();
    });
    ctx.restore();
  }

  // ── 数据点 ──
  pVals.forEach((v, i) => {
    if (v === null) return;
    const globalIndex = firstIdx + i;
    const x = xOf(i);
    const y = yOf(v);
    const isActive = o.activeIndex === globalIndex;
    ctx.beginPath();
    ctx.arc(x, y, isActive ? 5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = colors.point;
    ctx.fill();
    if (isActive) {
      ctx.strokeStyle = colors.bg || '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  });

  // 放大后标数值 —— 让用户不用点也能读到每个点的数字
  if (o.showValueLabels) {
    ctx.fillStyle = colors.label;
    ctx.font = '9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    pVals.forEach((v, i) => {
      if (v === null) return;
      const x = xOf(i);
      if (x < pad.l || x > pad.l + plotW) return;
      ctx.fillText(String(Math.round(v * 100) / 100), x, yOf(v) - 6);
    });
  }

  return {
    empty: false,
    plotLeft: pad.l,
    plotTop: pad.t,
    plotW,
    plotH,
    firstIdx,
    lastIdx,
    span,
    offset,
    scale,
    stepX,
    total,
    // 全局索引 → 画布坐标
    xOfGlobal: (globalIndex) => xOf(globalIndex - firstIdx),
    yOfGlobal: (globalIndex) => {
      const v = allP[globalIndex];
      return v === null || v === undefined ? null : yOf(v);
    },
    points,
  };
}

/**
 * 命中测试: 找离触点最近的数据点
 *
 * @param {object} layout  drawChart() 的返回值
 * @param {number} x,y     画布坐标
 * @param {number} radius  命中半径(px)
 * @returns {number} 点的全局索引, 没命中返回 -1
 */
function hitTest(layout, x, y, radius) {
  if (!layout || layout.empty) return -1;
  const r = num(radius) || 24;
  let best = -1;
  let bestDist = r * r;
  for (let i = layout.firstIdx; i <= layout.lastIdx; i++) {
    const px = layout.xOfGlobal(i);
    if (px === null || px === undefined) continue;
    const py = layout.yOfGlobal(i);
    if (py === null || py === undefined) continue;
    const dx = px - x;
    const dy = py - y;
    const dist = dx * dx + dy * dy;
    if (dist <= bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

module.exports = {
  SCALE_MIN,
  SCALE_MAX,
  SCALE_FACTOR,
  fillTemplate,
  buildChartSeries,
  primaryValues,
  secondaryValues,
  prevComparableIndex,
  clampScale,
  zoomScale,
  spanFor,
  clampOffset,
  zoomAround,
  computeYRange,
  pickDateTicks,
  formatDateLabel,
  formatTooltip,
  buildColors,
  drawChart,
  hitTest,
};
