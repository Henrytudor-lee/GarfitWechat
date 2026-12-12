/**
 * 校验统计页「重量进步」曲线的可缩放交互改造
 *
 * ⚠️ 为什么要写这个脚本(2026-12-12 用户提的需求 #3):
 *   改造前那张图有三个硬伤:
 *     1) X 轴画的是记录序号 1,2,3… —— 用户根本看不出每个点对应哪段时间
 *     2) Y 轴从 0 起算 —— 40~60kg 的数据全被压在下面, 曲线看不出"进步"
 *     3) canvas 被 wx.canvasToTempFilePath 转成静态图 —— 点不动、缩不了
 *   这三样肉眼在开发者工具里也未必一眼看出来(尤其 1/2), 所以写成断言跑一遍。
 *
 * 断言口径:
 *   A) X 轴标签用**日期**, 不是序号; 标签密度按可用宽度自适应
 *   B) tooltip 同时含**日期**和**数值**(重量×次数), 以及组号/当天训练次数/较上次增量
 *   C) 自重记录(weight=0)不会让图表变空 —— 降级成"次数"曲线
 *   D) 缩放/复位状态机存在且边界正确(最小/最大倍率、锚点稳定、平移不越界)
 *   E) 静态结构: 卡片里是真实 canvas 节点(不再转静态图), 全屏视图已注册
 *   F) i18n 中英 key 一一对应
 *   G) 后端 SQL 口径: 按天聚合、不再过滤 weight>0、重量与次数严格配套
 *
 * 用法: node tools/check-stats-chart.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const BACKEND = '/Volumes/world/program/gfit-backend';

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

const chart = require(path.join(MP, 'utils/stats-chart.js'));

// ───────────────────────────── 测试数据 ─────────────────────────────

/** 按天聚合的记录(后端返回结构) */
function rec(date, weight, reps, setNo = 1, setsCount = 1, sessionCount = 1) {
  return {
    date,
    weight,
    weight_raw: weight,
    weight_unit: 'kg',
    reps,
    set_no: setNo,
    sets_count: setsCount,
    session_count: sessionCount,
  };
}

/** 30 天的负重记录: 重量缓慢上升 */
function weightedRecords(n = 30) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 9, 1 + i * 2));
    const date = d.toISOString().slice(0, 10);
    out.push(rec(date, 40 + i * 0.5, 8 + (i % 3), (i % 4) + 1, 4, 1));
  }
  return out;
}

/** 纯自重记录: weight 全 0 */
function bodyweightRecords(n = 12) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 9, 1 + i * 2));
    out.push(rec(d.toISOString().slice(0, 10), 0, 15 + i, 1, 3, 1));
  }
  return out;
}

/**
 * 去掉 JS 注释 —— 只给静态断言用。
 * 不去掉的话, 注释里写一句"这里不再用 canvasToTempFilePath"就会把断言判成失败。
 */
function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

/** 最小可用的 Canvas 2D 上下文桩 —— 只记录调用, 不真画 */function fakeCtx() {
  const calls = { texts: [], strokes: 0, fills: 0 };
  const noop = () => {};
  return {
    calls,
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
    textAlign: '', textBaseline: '', lineCap: '', lineJoin: '',
    fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, arc: noop, closePath: noop,
    fill: () => { calls.fills++; }, stroke: () => { calls.strokes++; },
    save: noop, restore: noop, setLineDash: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    fillText: (txt) => { calls.texts.push(String(txt)); },
  };
}

// ───────────────────────────── 1) X 轴用日期 ─────────────────────────────

console.log('\n════ 1) X 轴标签必须是日期, 不能是序号 ════');
{
  const series = chart.buildChartSeries(weightedRecords(30));
  const ticks = chart.pickDateTicks(series.points, 6);

  const dateRe = /^(\d{4}-\d{2}-\d{2}|\d{2}-\d{2})$/;
  ck('所有 X 轴标签都是日期格式', ticks.every((t) => dateRe.test(t.label)),
    ticks.map((t) => t.label).join(' '));

  ck('没有标签是纯序号(1/2/3…)', ticks.every((t) => !/^\d+$/.test(t.label)));

  const firstDate = series.points[0].date;
  const lastDate = series.points[series.points.length - 1].date;
  ck('首尾标签用完整 YYYY-MM-DD',
    ticks[0].label === firstDate && ticks[ticks.length - 1].label === lastDate,
    `${ticks[0].label} … ${ticks[ticks.length - 1].label}`);

  ck('中间标签用 MM-DD(短格式, 避免挤在一起)',
    ticks.slice(1, -1).every((t) => /^\d{2}-\d{2}$/.test(t.label)),
    ticks.slice(1, -1).map((t) => t.label).join(' '));

  // 密度自适应: 点数多 → 标签数被预算压住
  ck('标签数不超过预算(maxLabels)', ticks.length <= 6, `实际 ${ticks.length} 个`);

  const dense = chart.pickDateTicks(chart.buildChartSeries(weightedRecords(120)).points, 4);
  ck('数据更密时自动降采样(120 点 → ≤4 个标签)', dense.length <= 4, `实际 ${dense.length} 个`);

  const sparse = chart.pickDateTicks(chart.buildChartSeries(weightedRecords(3)).points, 6);
  ck('数据少时每个点都标日期', sparse.length === 3, `实际 ${sparse.length} 个`);

  // 标签不许重叠: 相邻标签至少隔 1 个点
  const idxs = ticks.map((t) => t.index);
  const minGap = Math.min(...idxs.slice(1).map((v, i) => v - idxs[i]));
  ck('相邻标签至少隔开 1 个点(不叠字)', minGap >= 1, `最小间隔 ${minGap} 个点`);

  // 日期标签不受时区影响(不走 new Date('YYYY-MM-DD'))
  ck('日期标签与时区无关(字符串切片解析)',
    chart.formatDateLabel('2026-10-02', false) === '10-02'
    && chart.formatDateLabel('2026-10-02', true) === '2026-10-02');
}

// ───────────────────────────── 2) tooltip ─────────────────────────────

console.log('\n════ 2) tooltip 要同时给出日期和数值 ════');
{
  const zh = require(path.join(MP, 'locales/zh.js'));
  const series = chart.buildChartSeries(weightedRecords(30));
  const point = series.points[3];
  const prev = series.points[2];
  const lines = chart.formatTooltip(point, prev, { t: zh, metric: series.metric });

  ck('tooltip 返回标题行 + 详情行', lines.length === 2, JSON.stringify(lines));
  ck('标题行含真实日期', lines[0].includes(point.date), lines[0]);
  ck('标题行含重量×次数', /\d+(\.\d+)?kg × \d+/.test(lines[0]), lines[0]);
  ck('详情行含组号', lines[1].includes('第 4 组'), lines[1]);  ck('详情行含当天训练次数', lines[1].includes('当天 1 次训练'), lines[1]);
  ck('详情行含较上次增量', /较上次 \+\d/.test(lines[1]), lines[1]);

  // 第一个点没有"上一个" → 不该冒出增量
  const first = chart.formatTooltip(series.points[0], null, { t: zh, metric: series.metric });
  ck('第一个点不显示"较上次"', !first[1].includes('较上次'), first[1]);

  // 自重模式: 显示次数而不是重量
  const bw = chart.buildChartSeries(bodyweightRecords(5));
  const bwLines = chart.formatTooltip(bw.points[2], bw.points[1], { t: zh, metric: bw.metric });
  ck('自重模式 tooltip 显示次数', /\d+ 次/.test(bwLines[0]), bwLines[0]);
  ck('自重模式 tooltip 不显示重量', !bwLines[0].includes('kg'), bwLines[0]);
}

// ───────────────────────────── 3) 自重记录不会让图表为空 ─────────────────────────────

console.log('\n════ 3) 自重记录(weight=0)也要有曲线 ════');
{
  const bw = chart.buildChartSeries(bodyweightRecords(12));
  ck('纯自重 → metric 降级为 reps', bw.metric === 'reps', `metric=${bw.metric}`);
  ck('纯自重 → hasData 为真(图表不为空)', bw.hasData === true);
  ck('纯自重 → 点数保留', bw.points.length === 12, `${bw.points.length} 个点`);
  ck('纯自重 → 标记 hasBodyweightDay', bw.hasBodyweightDay === true);

  const ctx = fakeCtx();
  const layout = chart.drawChart(ctx, {
    width: 320, height: 200, series: bw,
    colors: chart.buildColors(null), scale: 1, offset: 0,
  });
  ck('纯自重 → drawChart 画出实体图', layout.empty === false);
  ck('纯自重 → 副曲线(次数)有值', chart.secondaryValues(bw).filter((v) => v !== null).length === 12);

  // 混合场景: 既有负重又有自重
  const mixed = chart.buildChartSeries([
    ...weightedRecords(5),
    ...bodyweightRecords(3),
  ]);
  ck('混合场景 → metric 仍是 weight', mixed.metric === 'weight');
  ck('混合场景 → 标记 hasBodyweightDay', mixed.hasBodyweightDay === true);

  const ctx2 = fakeCtx();
  const layout2 = chart.drawChart(ctx2, {
    width: 320, height: 200, series: mixed,
    colors: chart.buildColors(null), scale: 1, offset: 0,
  });
  ck('混合场景 → 画出实体图', layout2.empty === false);

  // 极端情况: 一条都没有 → 必须是空图(而不是画出 NaN 折线)
  const empty = chart.buildChartSeries([]);
  ck('无记录 → hasData 为假', empty.hasData === false);
  const ctx3 = fakeCtx();
  const layout3 = chart.drawChart(ctx3, {
    width: 320, height: 200, series: empty,
    colors: chart.buildColors(null), scale: 1, offset: 0,
  });
  ck('无记录 → drawChart 返回 empty', layout3.empty === true);
}

// ───────────────────────────── 4) 缩放/复位状态机 ─────────────────────────────

console.log('\n════ 4) 缩放/复位: 边界与锚点稳定性 ════');
{
  ck('最小倍率常量 = 0.8', chart.SCALE_MIN === 0.8, `SCALE_MIN=${chart.SCALE_MIN}`);
  ck('最大倍率常量 = 8', chart.SCALE_MAX === 8, `SCALE_MAX=${chart.SCALE_MAX}`);
  ck('按钮步进 = ×1.2', chart.SCALE_FACTOR === 1.2, `SCALE_FACTOR=${chart.SCALE_FACTOR}`);

  ck('clampScale 夹住下界', chart.clampScale(0.01) === chart.SCALE_MIN);
  ck('clampScale 夹住上界', chart.clampScale(999) === chart.SCALE_MAX);
  ck('clampScale 正常值原样返回', chart.clampScale(2.4) === 2.4);

  // 连续放大 → 贴到上限, 不越界
  let s = 1;
  for (let i = 0; i < 40; i++) s = chart.zoomScale(s, 'in');
  ck('连续放大 40 次后贴住上限', s === chart.SCALE_MAX, `scale=${s}`);

  // 连续缩小 → 贴到下限, 不越界
  let s2 = 1;
  for (let i = 0; i < 40; i++) s2 = chart.zoomScale(s2, 'out');
  ck('连续缩小 40 次后贴住下限', s2 === chart.SCALE_MIN, `scale=${s2}`);

  ck('放大一次 = ×1.2', Math.abs(chart.zoomScale(1, 'in') - 1.2) < 1e-9);
  ck('缩小一次 = ÷1.2', Math.abs(chart.zoomScale(1, 'out') - 1 / 1.2) < 1e-9);

  // span: 缩放越大看到的点越少
  ck('scale=1 看到全部点', chart.spanFor(30, 1) === 30);
  ck('scale=2 只看到一半点', Math.abs(chart.spanFor(30, 2) - 15) < 1e-9);
  ck('span 至少 2 个点(不会缩到看不见)', chart.spanFor(30, chart.SCALE_MAX) >= 2);

  // 平移不许把图拖出画布
  // 方向: offset 越大 = 看到越晚的数据; 放大后(span ≤ total)合法区间是 [0, total-span]
  const span = chart.spanFor(30, 2);
  ck('平移上界 = total - span', chart.clampOffset(999, 30, span) === 30 - span);
  ck('平移下界 = 0', chart.clampOffset(-999, 30, span) === 0);
  ck('平移夹在合法区间内', chart.clampOffset(-999, 30, span) >= 0
    && chart.clampOffset(999, 30, span) <= 30 - span);

  // 缩到 0.8 倍时图比数据宽 → 允许两侧留白
  const wideSpan = chart.spanFor(30, chart.SCALE_MIN);
  ck('缩小到 0.8 倍时允许两侧留白', chart.clampOffset(-999, 30, wideSpan) === 30 - wideSpan,
    `${30 - wideSpan} … 0`);
  ck('缩小到 0.8 倍时右侧也不越界', chart.clampOffset(999, 30, wideSpan) === 0);

  // 锚点稳定性: 缩放前后, 锚点下的点 x 坐标不动
  const total = 30, plotW = 300;
  const xOf = (offset, sp, idx) => ((idx - offset) / sp) * plotW;
  const before = { scale: 1, offset: 0 };
  const anchorIdx = 15;
  const xBefore = xOf(0, chart.spanFor(total, 1), anchorIdx);
  const next = chart.zoomAround(before, 2, plotW / 2, { plotW, total });
  const xAfter = xOf(next.offset, chart.spanFor(total, next.scale), anchorIdx);
  ck('缩放后锚点下的点位置不变', Math.abs(xBefore - xAfter) < 1e-6,
    `${xBefore.toFixed(2)} → ${xAfter.toFixed(2)}`);

  // 缩到最大倍率时 offset 仍被夹紧
  const zmax = chart.zoomAround(before, 999, plotW / 2, { plotW, total });
  ck('缩到超上限时倍率被夹到 SCALE_MAX', zmax.scale === chart.SCALE_MAX);
  ck('缩到超上限时 offset 仍合法', zmax.offset >= 0
    && zmax.offset <= total - chart.spanFor(total, chart.SCALE_MAX) + 1e-9,
    `offset=${zmax.offset}`);

  // 复位: scale=1 / offset=0 → 全部点可见
  const reset = { scale: 1, offset: 0 };
  ck('复位后 span = 总点数(全部可见)', chart.spanFor(total, reset.scale) === total);
  ck('复位后 offset = 0', chart.clampOffset(reset.offset, total, chart.spanFor(total, 1)) === 0);

  // Y 轴不从 0 起算(40~60kg 的数据要看得出进步)
  const yr = chart.computeYRange([40, 45, 50, 55, 60], { tickCount: 4 });
  ck('Y 轴不从 0 起算', yr.min > 0, `min=${yr.min} max=${yr.max}`);
  ck('Y 轴范围包住全部数据', yr.min <= 40 && yr.max >= 60);
  ck('Y 轴刻度是整齐的整数步长', yr.ticks.every((v) => Math.abs(v / yr.step - Math.round(v / yr.step)) < 1e-9),
    `step=${yr.step}`);
}

// ───────────────────────────── 5) 静态结构 ─────────────────────────────

console.log('\n════ 5) 页面/组件结构: 真实 canvas + 全屏视图 ════');
{
  const wxml = fs.readFileSync(path.join(MP, 'pages/stats/index.wxml'), 'utf8');
  const js = fs.readFileSync(path.join(MP, 'pages/stats/index.js'), 'utf8');
  const json = JSON.parse(fs.readFileSync(path.join(MP, 'pages/stats/index.json'), 'utf8'));
  const wxss = fs.readFileSync(path.join(MP, 'pages/stats/index.wxss'), 'utf8');

  ck('统计页 WXML 里有真实 canvas 节点 <canvas id="weightChart" type="2d">',
    /<canvas[^>]*id="weightChart"[^>]*type="2d"/.test(wxml) ||
    /<canvas[^>]*type="2d"[^>]*id="weightChart"/.test(wxml));

  ck('统计页不再有 weightChartImage(不再转静态图片)',
    !wxml.includes('weightChartImage') && !js.includes('weightChartImage'));

  // 重量曲线的绘制路径里不能再有 canvasToTempFilePath
  // ⚠️ 肌肉分布饼图(muscleChartImage)本来就转图片, 那是另一张图, 不在本次改造范围
  const jsCode = stripComments(js);
  const wStart = jsCode.indexOf('_renderWeightChart');
  const wEnd = jsCode.indexOf('onOpenChartViewer');
  const weightBody = wStart >= 0 && wEnd > wStart ? jsCode.slice(wStart, wEnd) : '';
  ck('重量曲线路径不再调 wx.canvasToTempFilePath(不转静态图)',
    weightBody.length > 0 && !weightBody.includes('canvasToTempFilePath'));
  ck('旧的 _drawCurveChart(序号轴/0 起算)已删除', !jsCode.includes('_drawCurveChart'));

  ck('统计页改用共用绘制算法 buildChartSeries/drawChart',
    js.includes('chart.buildChartSeries') && js.includes('chart.drawChart'));

  ck('统计页用真实尺寸画(不再写死 320×200)',
    js.includes('fields({ node: true, size: true })') && !/width:\s*320\s*[,}]/.test(js));

  ck('统计页注册了 stats-chart-viewer 组件',
    !!(json.usingComponents && json.usingComponents['stats-chart-viewer']));

  ck('统计页 WXML 挂了全屏视图并绑定 close',
    /<stats-chart-viewer/.test(wxml) && /bind:close="onCloseChartViewer"/.test(wxml));

  ck('统计页有打开/关闭全屏视图的处理函数',
    js.includes('onOpenChartViewer') && js.includes('onCloseChartViewer'));

  ck('统计页 WXML 给小图绑了点击放大',
    /weight-chart-hit[^>]*bindtap="onOpenChartViewer"|bindtap="onOpenChartViewer"/.test(wxml));

  ck('统计页 wxss 补了点击热区/放大角标样式',
    wxss.includes('.weight-chart-hit') && wxss.includes('.weight-chart-badge'));

  // 全屏组件
  const cdir = path.join(MP, 'components/stats-chart-viewer');
  const cjs = fs.readFileSync(path.join(cdir, 'index.js'), 'utf8');
  const cwxml = fs.readFileSync(path.join(cdir, 'index.wxml'), 'utf8');
  const cwxss = fs.readFileSync(path.join(cdir, 'index.wxss'), 'utf8');
  const cjson = JSON.parse(fs.readFileSync(path.join(cdir, 'index.json'), 'utf8'));

  ck('全屏组件有真实 canvas(type="2d")',
    /<canvas[^>]*type="2d"/.test(cwxml));
  ck('全屏组件绑了 touch 事件',
    ['bindtouchstart', 'bindtouchmove', 'bindtouchend'].every((e) => cwxml.includes(e)));
  ck('全屏组件实现了捏合缩放(双指距离比)',
    cjs.includes('touches.length >= 2') && cjs.includes('_distance'));
  ck('全屏组件实现了按钮缩放(+/−)',
    cjs.includes('onZoomIn') && cjs.includes('onZoomOut'));
  ck('全屏组件实现了复位', cjs.includes('onReset'));
  ck('全屏组件实现了双击复位(300ms/10px 判定)',
    /_lastTap/.test(cjs) && cjs.includes('< 300') && cjs.includes('< 10'));
  ck('全屏组件实现了点选出 tooltip',
    cjs.includes('hitTest') && cjs.includes('formatTooltip'));
  ck('全屏组件 tooltip 抬手后才显示',
    cjs.includes('tooltipVisible'));
  ck('全屏组件 z-index 高于页面其他浮层(>1500)',
    /z-index:\s*2000/.test(cwxss), 'session-orb=1500');
  ck('全屏组件 json 合法且声明了 component', !!(cjson.component || cjson.usingComponents));

  // stats-chart.js 必须是纯函数(不能引用 wx/getApp), 否则 node 自检脚本跑不了
  const libCode = stripComments(fs.readFileSync(path.join(MP, 'utils/stats-chart.js'), 'utf8'));
  ck('stats-chart.js 不引用 wx / getApp(可在 node 里跑断言)',
    !/\bwx\./.test(libCode) && !/getApp\s*\(/.test(libCode),
    '注释里提到 wx/getApp 不算');
}

// ───────────────────────────── 6) i18n ─────────────────────────────

console.log('\n════ 6) i18n: 中英 key 一一对应 ════');
{
  const zh = require(path.join(MP, 'locales/zh.js'));
  const en = require(path.join(MP, 'locales/en.js'));
  const zhKeys = Object.keys(zh).sort();
  const enKeys = Object.keys(en).sort();

  const onlyZh = zhKeys.filter((k) => !(k in en));
  const onlyEn = enKeys.filter((k) => !(k in zh));
  ck('中英 key 完全一一对应', onlyZh.length === 0 && onlyEn.length === 0,
    onlyZh.length ? `zh 多: ${onlyZh.join(',')}` : (onlyEn.length ? `en 多: ${onlyEn.join(',')}` : `共 ${zhKeys.length} 个`));

  const NEW_KEYS = [
    'CHART_TITLE', 'CHART_HINT', 'CHART_TAP_TO_EXPAND', 'CHART_TRAINING_DAYS',
    'CHART_METRIC_REPS', 'CHART_TOOLTIP_SET', 'CHART_TOOLTIP_SESSIONS',
    'CHART_TOOLTIP_DELTA', 'CHART_ZOOM_IN', 'CHART_ZOOM_OUT', 'CHART_RESET', 'CHART_CLOSE',
  ];
  const missingZh = NEW_KEYS.filter((k) => !(k in zh));
  const missingEn = NEW_KEYS.filter((k) => !(k in en));
  ck('新增的曲线文案 key 中英都补齐了',
    missingZh.length === 0 && missingEn.length === 0,
    missingZh.length ? `zh 缺: ${missingZh.join(',')}` : (missingEn.length ? `en 缺: ${missingEn.join(',')}` : `${NEW_KEYS.length} 个`));

  // 占位符必须一致, 否则 fillTemplate 在另一种语言会漏替换
  const ph = (s) => (String(s || '').match(/\{[a-z_]+\}/g) || []).sort().join(',');
  const badPh = NEW_KEYS.filter((k) => ph(zh[k]) !== ph(en[k]));
  ck('新增文案的中英占位符一致', badPh.length === 0, badPh.join(','));

  ck('tooltip 组号文案可被 fillTemplate 填成"当天第 3 组"',
    chart.fillTemplate(zh.CHART_TOOLTIP_SET, { n: 3 }) === '当天第 3 组',
    chart.fillTemplate(zh.CHART_TOOLTIP_SET, { n: 3 }));
  ck('训练日天数文案可被 fillTemplate 填成"共 12 个训练日"',
    chart.fillTemplate(zh.CHART_TRAINING_DAYS, { n: 12 }) === '共 12 个训练日',
    chart.fillTemplate(zh.CHART_TRAINING_DAYS, { n: 12 }));

  // 既有 key 不能被删/改: 抽查几个老 key 还在
  ['WEIGHT_PROGRESS', 'RECORDS', 'REPS_UNIT', 'KG', 'SET', 'TOTAL_SETS'].forEach((k) => {
    ck(`既有 locale key 未被删: ${k}`, k in zh && k in en);
  });
}

// ───────────────────────────── 7) 后端 SQL 口径 ─────────────────────────────

console.log('\n════ 7) 后端 stats.exerciseRecords 的聚合口径 ════');
{
  const svcPath = path.join(BACKEND, 'src/modules/stats/stats.service.ts');
  const exists = fs.existsSync(svcPath);
  ck('后端 stats.service.ts 存在', exists);
  if (exists) {
    const svc = fs.readFileSync(svcPath, 'utf8');
    const start = svc.indexOf('async exerciseRecords');
    const end = svc.indexOf('async monthDates');
    const block = start >= 0 && end > start ? svc.slice(start, end) : '';

    ck('按天聚合: 用 DATE_FORMAT(start_time, \'%Y-%m-%d\')',
      /DATE_FORMAT\(s\.start_time,\s*'%Y-%m-%d'\)/.test(block));
    ck('不再过滤 weight > 0(自重也要出现在曲线上)',
      !/weight\s*>\s*0/.test(block));
    ck('重量与次数严格配套(同一行取 rn=1)',
      /ORDER BY ds\.weight_kg DESC, ds\.reps DESC, ds\.set_id ASC/.test(block) && /WHERE r\.rn = 1/.test(block));
    ck('返回组号 set_no', /set_no/.test(block) && /ROW_NUMBER\(\) OVER/.test(block));
    ck('返回当天总组数 sets_count', /sets_count/.test(block));
    ck('返回当天训练次数 session_count', /session_count/.test(block) && /COUNT\(DISTINCT session_id\)/.test(block));
    ck('返回日期字段 date', /\br\.d AS date/.test(block));
    ck('返回结构映射成 camelCase 前端字段',
      /date:\s*String\(r\.date/.test(block) && /session_count:\s*Number\(r\.session_count\)/.test(block));
  }
}

// ───────────────────────────── 汇总 ─────────────────────────────

console.log('\n════════════════════════════════════════');
console.log(`  通过 ${pass} 项, 失败 ${fail} 项`);
console.log('════════════════════════════════════════');
process.exit(fail === 0 ? 0 : 1);
