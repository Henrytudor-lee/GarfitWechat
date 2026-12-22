/**
 * 校验「首页动作模块重排平滑上移动画」
 *
 * 覆盖五层:
 *   1) 位移计算层: utils/reorder-anim.js 的 computePlan
 *      —— 在中间/靠后模块点「+」新增一组后, 该模块必须算出"向上位移",
 *         其它受影响模块同时算出位移; 顺序没变 / 新模块插入不白播动画
 *   2) 样式生命周期层: 初始反向偏移(transition:none) → 回零过渡 → 清理干净无残留
 *   3) 状态机层: idle → primed → running → idle / cancel 换 token 作废旧回调
 *   4) 接线层: index.js / index.wxml / index.wxss
 *      —— 稳定 wx:key、selector query、触发条件、真实 CSS 过渡、onUnload 清理、
 *         不滚动页面、不改排序口径
 *   5) 加固层:
 *      - 跨文件对账: 解析 index.wxss 的 gap / grid-template-columns / padding 与动画常量比对
 *      - 行高按卡片分组采集, 优先目标卡自身, 取不到退回全页中位数
 *      - 页面级用例: 用 mock wx / api / Page 驱动真实 pages/index/index.js
 *        走「在靠后模块点 + 新增一组 → _loadExerciseGroups → 动画 → 收尾清理」链路
 *
 * 用法: node tools/check-reorder-anim.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

const anim = require(path.join(MINI, 'utils/reorder-anim.js'));
const indexJs = fs.readFileSync(path.join(MINI, 'pages/index/index.js'), 'utf8');
const wxml = fs.readFileSync(path.join(MINI, 'pages/index/index.wxml'), 'utf8');
const wxss = fs.readFileSync(path.join(MINI, 'pages/index/index.wxss'), 'utf8');

// 与 check 里模拟布局的常量(与 wxss 口径一致: 375px 屏 → 1rpx = 0.5px)
const WIN_W = 375;
const RPX = WIN_W / 750;
const ROW_H = 34;
const GRID_GAP = 16 * RPX;
const CARD_GAP = 12 * RPX;
const LATEST_PAD = 2 * RPX;
const BASE_H = 96;

// 夹具使用线上真实结构: group.sets 数组(页面 _loadExerciseGroups 永远产出 sets, 没有 setsCount)
const makeSets = (n, idBase = 0) => Array.from({ length: n }, (_, i) => ({
  id: idBase + i + 1,
  weight: 20,
  reps: 10,
  weight_unit: 'kg',
  duration_sec: 0,
  distance_km: 0,
}));
const makeGroup = (exerciseId, setCount, isLatestAdded = false) => ({
  exercise_id: exerciseId,
  sets: makeSets(setCount, exerciseId * 100),
  isLatestAdded,
});
const setsOf = (g) => (Array.isArray(g && g.sets) ? g.sets.length : 0);
const rowsOf = (g) => Math.ceil(setsOf(g) / 2);
const heightOf = (g) => {
  const rows = rowsOf(g);
  const gridH = rows > 0 ? rows * ROW_H + (rows - 1) * GRID_GAP : 0;
  return BASE_H + gridH + (g.isLatestAdded ? LATEST_PAD : 0);
};
const layout = (groups, topStart = 200) => {
  let top = topStart;
  return groups.map((g) => {
    const rect = { top, height: heightOf(g) };
    top += rect.height + CARD_GAP;
    return rect;
  });
};
const findItem = (plan, id) => plan.items.find((it) => Number(it.exerciseId) === Number(id));
const findGroup = (groups, id) => groups.find((g) => Number(g.exercise_id) === Number(id));
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

// ── 场景数据: 用户原话 [A, B, C] 依次新增 → 列表顺序 [C, B, A] ──
const oldCBA = [
  makeGroup(3, 2, true),   // C 在最顶
  makeGroup(2, 2, false),  // B 在中间
  makeGroup(1, 2, false),  // A 在最后
];

console.log('\n════ 1) 在中间模块 B 点「+」新增一组: B 平滑上移, 其它模块同时位移 ════');
{
  ck('夹具使用真实的 group.sets 结构(不含真实数据里不存在的 setsCount)',
    oldCBA.every((g) => Array.isArray(g.sets) && g.sets.length === 2 && !('setsCount' in g)));
  const oldRects = layout(oldCBA);
  const newGroups = [
    makeGroup(2, 3, true),   // B 多了一组(1行→2行), 变成最新
    makeGroup(3, 2, false),  // C 失去最新内边距
    makeGroup(1, 2, false),  // A 不变
  ];
  const plan = anim.computePlan({
    oldGroups: oldCBA, newGroups, oldRects, rowHeight: ROW_H, windowWidth: WIN_W,
  });
  ck('触发动画(animate=true)', plan.animate === true, `reason=${plan.reason}`);
  ck('item 顺序与新列表一致 [B, C, A]',
    plan.items.map((it) => it.exerciseId).join(',') === '2,3,1');
  // 旧 tops: C=200, B=337, A=473; 新 tops: B=200, C=379, A=515
  const b = findItem(plan, 2);
  const c = findItem(plan, 3);
  const a = findItem(plan, 1);
  ck('B(原中间) delta = +137px(向上移动)', b && b.delta === 137 && b.movedUp === true, b && `delta=${b.delta}`);
  ck('B 旧索引 1 → 新索引 0', b && b.oldIndex === 1 && b.newIndex === 0);
  ck('C(原顶部) delta = -179px(被挤下去)', c && c.delta === -179 && c.movedUp === false, c && `delta=${c.delta}`);
  ck('A(原底部) delta = -42px(随 B 新增的一行下移)', a && a.delta === -42, a && `delta=${a.delta}`);
  ck('三个模块同时位移, 不是只动 B 一个',
    plan.items.filter((it) => it.delta !== 0).length === 3);
  const actualNew = layout(newGroups);
  const allExact = plan.items.every((it) => {
    const oldTop = oldRects[oldCBA.findIndex((g) => g.exercise_id === it.exerciseId)].top;
    const newTop = actualNew[newGroups.findIndex((g) => g.exercise_id === it.exerciseId)].top;
    return near(oldTop - newTop, it.delta);
  });
  ck('每个 delta 都等于 旧top - 预测新top(反向偏移后正好落在旧位置)', allExact);
}

console.log('\n════ 2) 在最靠后模块 A 点「+」: A 从底部平滑上移, 其它两个同时下移 ════');
{
  const oldRects = layout(oldCBA);
  const newGroups = [
    makeGroup(1, 3, true),
    makeGroup(3, 2, false),
    makeGroup(2, 2, false),
  ];
  const plan = anim.computePlan({
    oldGroups: oldCBA, newGroups, oldRects, rowHeight: ROW_H, windowWidth: WIN_W,
  });
  const a = findItem(plan, 1);
  const c = findItem(plan, 3);
  const b = findItem(plan, 2);
  ck('触发动画(底部模块也能触发)', plan.animate === true, `reason=${plan.reason}`);
  ck('A 从索引 2 上移到 0, delta 为正(向上过渡)', a && a.oldIndex === 2 && a.newIndex === 0 && a.delta > 0,
    a && `delta=${a.delta}`);
  ck('C / B 都被挤下去(delta < 0)', c && b && c.delta < 0 && b.delta < 0,
    c && b && `C=${c.delta} B=${b.delta}`);
}

console.log('\n════ 3) 顺序没变不白播动画 ════');
{
  // A 本就在最前, 再点「+」→ order 仍为 [A, B, C]
  const oldGroups = [
    makeGroup(1, 2, true),
    makeGroup(2, 2, false),
    makeGroup(3, 2, false),
  ];
  const newGroups = [
    makeGroup(1, 3, true),
    makeGroup(2, 2, false),
    makeGroup(3, 2, false),
  ];
  const plan = anim.computePlan({
    oldGroups, newGroups, oldRects: layout(oldGroups), rowHeight: ROW_H, windowWidth: WIN_W,
  });
  ck('顺序没变 → animate=false', plan.animate === false && plan.reason === 'order-unchanged',
    `reason=${plan.reason}`);
  const initial = anim.applyInitialStyles(newGroups, plan);
  ck('顺序没变 → 不产生任何 reorderStyle', !anim.hasStyles(initial));
  const st = anim.start(anim.createState(), plan);
  ck('顺序没变 → 状态机保持 idle', st.phase === anim.PHASE.IDLE && st.ids.length === 0, `phase=${st.phase}`);
}

console.log('\n════ 4) 其它不该触发的情况 ════');
{
  const oldGroups = oldCBA;
  const oldRects = layout(oldGroups);
  // 新模块插入(旧列表 2 → 新列表 3): 长度变了 → 不硬算位移
  const pNew = anim.computePlan({
    oldGroups: oldGroups.slice(0, 2),
    newGroups: [
      makeGroup(9, 1, true),
      oldGroups[0], oldGroups[1],
    ],
    oldRects: oldRects.slice(0, 2), rowHeight: ROW_H, windowWidth: WIN_W,
  });
  ck('新模块插入(数量变化) → animate=false(set-changed)',
    pNew.animate === false && pNew.reason === 'set-changed', `reason=${pNew.reason}`);

  const pEmpty = anim.computePlan({
    oldGroups: [], newGroups: [oldGroups[0]], oldRects: [], rowHeight: ROW_H, windowWidth: WIN_W,
  });
  ck('空列表首次出现 → animate=false(empty)', pEmpty.animate === false && pEmpty.reason === 'empty');

  const pGeo = anim.computePlan({
    oldGroups, newGroups: [oldGroups[1], oldGroups[0], oldGroups[2]],
    oldRects: oldRects.slice(0, 2), rowHeight: ROW_H, windowWidth: WIN_W,
  });
  ck('DOM rect 数量对不上(数据/视图不同步) → animate=false(geometry-missing)',
    pGeo.animate === false && pGeo.reason === 'geometry-missing');

  const newB = makeGroup(2, 3, true);
  const pRowH = anim.computePlan({
    oldGroups: oldCBA,
    newGroups: [newB, oldCBA[0], oldCBA[2]],
    oldRects: layout(oldCBA), rowHeight: 0, windowWidth: WIN_W,
  });
  ck('量不到记录行高又需要新增一行 → animate=false(bad-row-height)',
    pRowH.animate === false && pRowH.reason === 'bad-row-height');

  const pBadWin = anim.computePlan({
    oldGroups: oldCBA,
    newGroups: [newB, oldCBA[0], oldCBA[2]],
    oldRects: layout(oldCBA), rowHeight: ROW_H, windowWidth: 0,
  });
  ck('窗口宽度取不到 → animate=false(bad-metrics)',
    pBadWin.animate === false && pBadWin.reason === 'bad-metrics');
}

console.log('\n════ 5) 只有真正位移的模块才加动画样式(静止模块不白套 transform) ════');
{
  // A/B 互换, C 留在第 3 位且高度不变 → C 位移为 0
  const oldGroups = [
    makeGroup(1, 2, false),
    makeGroup(2, 2, false),
    makeGroup(3, 2, true),
  ];
  const newGroups = [
    makeGroup(2, 2, false),
    makeGroup(1, 2, false),
    makeGroup(3, 2, true),
  ];
  const plan = anim.computePlan({
    oldGroups, newGroups, oldRects: layout(oldGroups), rowHeight: ROW_H, windowWidth: WIN_W,
  });
  ck('A/B 互换触发动画', plan.animate === true);
  ck('C 位置没变 → delta=0', findItem(plan, 3).delta === 0);
  ck('A/B 都算出位移(B 上移 delta>0, A 下移 delta<0)',
    findItem(plan, 2).delta > 0 && findItem(plan, 1).delta < 0,
    `B=${findItem(plan, 2).delta} A=${findItem(plan, 1).delta}`);
  const initial = anim.applyInitialStyles(newGroups, plan);
  ck('C 没有被套 reorderStyle', !findGroup(initial, 3).reorderStyle);
  ck('A / B 都有 reorderStyle', !!findGroup(initial, 1).reorderStyle && !!findGroup(initial, 2).reorderStyle);
}

console.log('\n════ 6) 样式生命周期: 反向偏移 → 过渡回零 → 清理无残留 ════');
{
  const oldRects = layout(oldCBA);
  const newGroups = [
    makeGroup(2, 3, true),
    makeGroup(3, 2, false),
    makeGroup(1, 2, false),
  ];
  const plan = anim.computePlan({
    oldGroups: oldCBA, newGroups, oldRects, rowHeight: ROW_H, windowWidth: WIN_W,
  });

  ck('时长在 iOS 观感的 250–350ms 区间',
    anim.DURATION_MS >= 250 && anim.DURATION_MS <= 350, `${anim.DURATION_MS}ms`);
  ck('缓动是 ease-out 的 cubic-bezier',
    /^cubic-bezier\(0\.\d+,\s*0\.\d+,\s*0\.\d+,\s*1\)$/.test(anim.EASING), anim.EASING);

  const snapshotBefore = JSON.stringify(newGroups);
  const initial = anim.applyInitialStyles(newGroups, plan);
  ck('applyInitialStyles 不修改传入的原数组对象', JSON.stringify(newGroups) === snapshotBefore);
  const bInit = findGroup(initial, 2).reorderStyle;
  const cInit = findGroup(initial, 3).reorderStyle;
  ck('初始样式: B 反向偏移到旧位置 translate3d(0, 137px, 0)',
    bInit.includes('transform: translate3d(0, 137px, 0)'), bInit);
  ck('初始样式: 禁用过渡 transition: none(第一帧不能提前动)',
    bInit.includes('transition: none'));
  ck('初始样式: 上移模块 z-index 3, 下移模块 z-index 2(交叉不穿模)',
    bInit.includes('z-index: 3') && cInit.includes('z-index: 2'));
  ck('初始样式: 三个位移模块都带 reorderStyle', initial.every((g) => !!g.reorderStyle));

  const settled = anim.applySettleStyles(initial, plan);
  const bSet = findGroup(settled, 2).reorderStyle;
  ck('过渡样式: 回到 translate3d(0, 0, 0)',
    bSet.includes('transform: translate3d(0, 0, 0)'));
  ck('过渡样式: 只过渡 transform, 不走 transition:all',
    bSet.includes(`transition: transform ${anim.DURATION_MS}ms ${anim.EASING}`)
    && !/transition:\s*all/.test(bSet), bSet);
  ck('过渡样式: 真实 CSS transition(不是靠 setTimeout 改顺序假装)',
    /transition:\s*transform\s+\d+ms\s+cubic-bezier/.test(bSet));

  // 上一轮残留样式: 不应带到新方案里
  const dirty = initial.map((g) => ({ ...g, reorderStyle: 'transform: translate3d(0, 999px, 0);' }));
  const restyled = anim.applyInitialStyles(dirty, plan);
  ck('重新套样式时旧 reorderStyle 被覆盖/移除(不残留上一轮偏移)',
    restyled.every((g) => !g.reorderStyle || g.reorderStyle.includes('137px') || g.reorderStyle.includes('-179px') || g.reorderStyle.includes('-42px')));

  ck('hasStyles(过渡态)=true', anim.hasStyles(settled) === true);
  const cleared = anim.clearStyles(settled);
  ck('clearStyles 后没有任何 reorderStyle key',
    cleared.every((g) => !Object.prototype.hasOwnProperty.call(g, 'reorderStyle')));
  ck('clearStyles 后 hasStyles=false', anim.hasStyles(cleared) === false);
  const serialized = JSON.stringify(cleared);
  ck('清理后数据里无 transform / transition / will-change / z-index 残留',
    !/transform|transition|will-change|z-index/.test(serialized));
  ck('clearStyles 不修改传入对象(settled 仍保持样式)', anim.hasStyles(settled) === true);
  const clearedAgain = anim.clearStyles(cleared);
  ck('clearStyles 幂等', JSON.stringify(clearedAgain) === JSON.stringify(cleared));
}

console.log('\n════ 7) 动画状态机: token 串行、取消、收尾不残留 ════');
{
  const mkPlan = (id) => ({
    animate: true,
    reason: 'reorder',
    durationMs: anim.DURATION_MS,
    easing: anim.EASING,
    items: [
      { exerciseId: id, delta: 120, movedUp: true, oldIndex: 1, newIndex: 0 },
      { exerciseId: 9, delta: -80, movedUp: false, oldIndex: 0, newIndex: 1 },
    ],
  });

  let st = anim.createState();
  ck('初始 idle / token 0 / ids 空',
    st.phase === anim.PHASE.IDLE && st.token === 0 && st.ids.length === 0);
  ck('idle 时 isCurrent 为 false', anim.isCurrent(st, 0) === false);

  st = anim.start(st, mkPlan(2));
  ck('start → primed, token+1, ids 记录位移模块',
    st.phase === anim.PHASE.PRIMED && st.token === 1
    && st.ids.slice().sort().join(',') === '2,9', JSON.stringify(st));
  ck('新 token 有效', anim.isCurrent(st, st.token) === true);
  ck('旧 token 已失效', anim.isCurrent(st, 0) === false);

  const staleToken = st.token;
  st = anim.markRunning(st);
  ck('markRunning → running, token 不变 / ids 不变',
    st.phase === anim.PHASE.RUNNING && st.token === staleToken && st.ids.length === 2);
  ck('running 时有效 token 仍为 current', anim.isCurrent(st, st.token) === true);

  // 新动画顶掉旧动画: token 必须变化, 旧回调作废
  const newer = anim.start(st, mkPlan(5));
  ck('running 中再次 start → token+1, ids 换成新模块(不混入旧 ids)',
    newer.token === staleToken + 1 && newer.phase === anim.PHASE.PRIMED
    && newer.ids.join(',') === '5,9', JSON.stringify(newer));
  ck('旧动画的 token 在新动画里 isCurrent=false(旧 nextTick/定时器自动作废)',
    anim.isCurrent(newer, staleToken) === false);

  // 取消
  const cancelled = anim.cancel(newer);
  ck('cancel → idle 且 token+1',
    cancelled.phase === anim.PHASE.IDLE && cancelled.token === newer.token + 1
    && cancelled.ids.length === 0);
  ck('cancel 后原 token 失效', anim.isCurrent(cancelled, newer.token) === false);

  // 正常收尾
  const finishing = anim.markRunning(newer);
  const token = finishing.token;
  const done = anim.finish(finishing);
  ck('finish → idle, ids 清空, isCurrent=false',
    done.phase === anim.PHASE.IDLE && done.ids.length === 0 && anim.isCurrent(done, token) === false);
  ck('finish 后不会留下残留 ids(下一轮不会被旧模块污染)', done.ids.length === 0);

  // 非动画方案 start 不应停在 primed
  const idleStart = anim.start(done, { animate: false, items: [], durationMs: 300 });
  ck('非动画方案 start → 保持 idle',
    idleStart.phase === anim.PHASE.IDLE && idleStart.ids.length === 0);
  ck('markRunning 对非 primed 状态安全(不会变成 running)',
    anim.markRunning(idleStart).phase === anim.PHASE.IDLE);
  ck('CLEANUP_BUFFER_MS 为正数', anim.CLEANUP_BUFFER_MS > 0, `${anim.CLEANUP_BUFFER_MS}ms`);
}

console.log('\n════ 8) 接线: index.js / index.wxml / index.wxss ════');
{
  ck('引入 utils/reorder-anim.js', /require\('\.\.\/\.\.\/utils\/reorder-anim\.js'\)/.test(indexJs));
  ck('引入 window-metrics(窗口宽度)',
    /require\('\.\.\/\.\.\/utils\/window-metrics\.js'\)/.test(indexJs));

  // 排序口径没改
  ck('排序口径不变: addedExerciseId 仍然 prepend 到 _exerciseOrder',
    /this\._exerciseOrder = \[\s*Number\(addedExerciseId\),\s*\.\.\.existingOrder\.filter/.test(indexJs));
  ck('重排仍按 _exerciseOrder 排序(groups.sort 保留)',
    /const orderIndex = new Map\(this\._exerciseOrder\.map/.test(indexJs));

  // 触发条件
  ck('触发入口限定在"刚新增记录/动作 + 已有旧列表"',
    /if \(addedExerciseId != null && oldGroups\.length > 0\)/.test(indexJs));
  ck('调用了 reorderAnim.computePlan', /reorderAnim\.computePlan\(\{/.test(indexJs));
  ck('plan.animate 才启动动画', /if \(plan\.animate\) \{\s*this\._startReorderAnim\(plan, groups, payload\);/.test(indexJs));
  ck('「+」入口仍走 onAddSetTap 并带 exercise_id',
    /catchtap="onAddSetTap" data-exid="\{\{item\.exercise_id\}\}"/.test(wxml));
  ck('onAddSetTap 在 exercise.add 成功后先标 _pendingAddedExerciseId 再刷新列表',
    /exercise\.add'[\s\S]{0,1400}this\._pendingAddedExerciseId = group\.exercise_id;[\s\S]{0,160}await this\._loadExerciseGroups\(sessionId\)/.test(indexJs));
  ck('新增一组引起的行高优先取目标卡自身、取不到退回全页中位数',
    /rowHeight:\s*reorderAnim\.pickRowHeight\(\s*geo\.setItems\s*,\s*targetSetItems\s*\)/.test(indexJs));
  ck('扁平 .ec-set-item 按卡片分组采集',
    /groupSetItemsByTracks\(tracks, setItems\)/.test(indexJs));
  ck('网格行距/列数实测值传给 computePlan(量不到退回 wxss 对账常量)',
    /gridGap:\s*grid\.gridGap > 0 \? grid\.gridGap : undefined/.test(indexJs)
    && /gridColumns:\s*grid\.gridColumns > 0 \? grid\.gridColumns : undefined/.test(indexJs));
  ck('非动画路径显式取消残留动画状态',
    /if \(!reorderStarted\) \{\s*this\._cancelReorderAnim\(\);\s*this\.setData\(\{ exerciseGroups: groups, \.\.\.payload \}\)/.test(indexJs));

  // 测量 & 动画流程
  ck('selector query 量 .exercise-card-track',
    /selectAll\('\.exercise-card-track'\)\.boundingClientRect\(\)/.test(indexJs));
  ck('selector query 量 .ec-set-item(行高)',
    /selectAll\('\.ec-set-item'\)\.boundingClientRect\(\)/.test(indexJs));
  ck('第一帧套初始偏移 applyInitialStyles',
    /applyInitialStyles\(groups, plan\)/.test(indexJs));
  ck('第二帧用 _nextFrame 后套过渡样式 applySettleStyles',
    /_nextFrame\(\)\.then\(\(\) =>[\s\S]{0,400}applySettleStyles\(/.test(indexJs));
  ck('_nextFrame 优先 wx.nextTick',
    /_nextFrame\(\)[\s\S]{0,400}wx\.nextTick/.test(indexJs));
  ck('过渡期间不滚动页面(动画代码段里没有 pageScrollTo)',
    !/pageScrollTo/.test(indexJs.slice(indexJs.indexOf('动作模块重排平滑上移动画'), indexJs.indexOf('_startTimer(startTime)'))));
  ck('过渡用真实 CSS transition(settle 样式带 transition: transform)',
    /transition: transform \$\{dur\}ms \$\{ease\}/.test(
      fs.readFileSync(path.join(MINI, 'utils/reorder-anim.js'), 'utf8')
    ));
  ck('清理定时器按动画时长 + 缓冲触发(不是 setTimeout 假装动画)',
    /setTimeout\(\(\) => \{[\s\S]{0,400}durationMs \+ reorderAnim\.CLEANUP_BUFFER_MS/.test(indexJs));
  ck('_finishReorderAnim 用 reorderAnim.clearStyles 清理样式',
    /_finishReorderAnim\(token\)[\s\S]{0,600}reorderAnim\.clearStyles\(current\)/.test(indexJs));
  ck('_cancelReorderAnim 自己清理数据层+视图层样式(不依赖调用方顺手 setData)',
    /_cancelReorderAnim\(\) \{[\s\S]{0,500}_clearReorderStylesInData\(\)/.test(indexJs));
  ck('_clearReorderStylesInData active 时 setData, 卸载后只清数据层',
    /_clearReorderStylesInData\(\) \{[\s\S]{0,500}if \(this\._unloaded\) this\.data\.exerciseGroups = cleared;[\s\S]{0,120}else this\.setData\(\{ exerciseGroups: cleared \}\)/.test(indexJs));
  ck('_finishReorderAnim 卸载提前返回时也清掉数据层 reorderStyle',
    /_finishReorderAnim\(token\) \{[\s\S]{0,260}if \(this\._unloaded\) this\._clearReorderStylesInData\(\)/.test(indexJs));
  ck('onUnload 调用 _cancelReorderAnim',
    /onUnload\(\) \{[\s\S]{0,300}_cancelReorderAnim\(\)/.test(indexJs));
  ck('结束训练时清掉可能残留的动画样式再传总结',
    /if \(reorderAnim\.hasStyles\(this\.data\.exerciseGroups \|\| \[\]\)\) \{\s*this\.setData\(\{ exerciseGroups: reorderAnim\.clearStyles/.test(indexJs));

  // WXML: 稳定 key + 临时 style 绑定
  ck('exerciseGroups 仍用稳定 wx:key="exercise_id"',
    /wx:for="\{\{exerciseGroups\}\}"\s+wx:key="exercise_id"/.test(wxml));
  ck('exerciseGroups 没有改为 index 作 key',
    !/wx:for="\{\{exerciseGroups\}\}"[^>]*wx:key="index"/.test(wxml));
  ck('卡片轨道绑定了 reorderStyle', /style="\{\{item\.reorderStyle \|\| ''\}\}"/.test(wxml));
  ck('内部记录 wx:for="{{item.sets}}" 仍用稳定 wx:key="id"',
    /wx:for="\{\{item\.sets\}\}"[\s\S]{0,160}wx:key="id"/.test(wxml));
  ck('行内编辑态按 set id 匹配(不是按 index)',
    /editingSetId === s\.id/.test(wxml) && /data-setid="\{\{s\.id\}\}"/.test(wxml));
  ck('.exercise-card-track 仍是 position: relative(z-index 才生效)',
    /\.exercise-card-track \{[^}]*position: relative;/.test(wxss));
}

console.log('\n════ 9) 跨文件对账: index.wxss 布局口径 ↔ reorder-anim 常量/算位 ════');
{
  const ruleBody = (css, selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`);
    const m = css.match(re);
    return m ? m[1] : null;
  };
  const propOf = (body, name) => {
    if (!body) return null;
    const re = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`);
    const m = body.match(re);
    return m ? m[1].trim() : null;
  };
  const firstRpx = (v) => {
    const m = String(v || '').match(/(-?\d+(?:\.\d+)?)rpx/);
    return m ? Number(m[1]) : NaN;
  };
  const parsePaddingVerticalTotal = (v) => {
    const nums = (String(v || '').match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (!nums.length) return NaN;
    if (nums.length === 1) return nums[0] * 2;
    if (nums.length === 2) return nums[0] * 2;
    return nums[0] + nums[2];   // 3/4 值写法: top + bottom
  };
  const gridColumnCount = (v) => {
    const s = String(v || '').trim();
    const repeat = s.match(/^repeat\(\s*(\d+)\s*,/);
    if (repeat) return Number(repeat[1]);
    return s.split(/\s+/).filter(Boolean).length;
  };

  const listBody = ruleBody(wxss, '.exercise-list');
  const gridBody = ruleBody(wxss, '.ec-sets-grid');
  const latestBody = ruleBody(wxss, '.exercise-card-track.latest-added');
  ck('解析到 .exercise-list 规则', !!listBody);
  ck('解析到 .ec-sets-grid 规则', !!gridBody);
  ck('解析到 .exercise-card-track.latest-added 规则', !!latestBody);

  const wxssCardGap = firstRpx(propOf(listBody, 'gap'));
  const wxssGridGap = firstRpx(propOf(gridBody, 'gap'));
  const wxssCols = gridColumnCount(propOf(gridBody, 'grid-template-columns'));
  const wxssPadSide = firstRpx(propOf(latestBody, 'padding'));
  const wxssPadTotal = parsePaddingVerticalTotal(propOf(latestBody, 'padding'));
  const M = anim.LAYOUT_METRICS;

  ck('卡片间距对账: index.wxss .exercise-list gap ↔ 动画兜底常量',
    wxssCardGap === M.cardGapRpx, `wxss=${wxssCardGap}rpx 动画=${M.cardGapRpx}rpx`);
  ck('网格间距对账: index.wxss .ec-sets-grid gap ↔ 动画兜底常量',
    wxssGridGap === M.gridGapRpx, `wxss=${wxssGridGap}rpx 动画=${M.gridGapRpx}rpx`);
  ck('列数对账: index.wxss grid-template-columns ↔ 动画兜底列数',
    wxssCols === M.gridColumns, `wxss=${wxssCols}列 动画=${M.gridColumns}列`);
  ck('latest-added 内边距对账: index.wxss padding 单边/垂直合计 ↔ 动画兜底常量',
    wxssPadSide === M.latestPadSideRpx && wxssPadTotal === M.latestPadRpx,
    `wxss 单边=${wxssPadSide}rpx 合计=${wxssPadTotal}rpx / 动画 单边=${M.latestPadSideRpx}rpx 合计=${M.latestPadRpx}rpx`);

  // 用 wxss 解析出来的值手算一遍 750 宽(windowWidth=750 → 1rpx=1px)的布局,
  // 与 computePlan 不传任何 DOM 实测值时的兜底算位逐项比对:
  // 以后只改 index.wxss 不改动画常量(或反过来), 这里就会失败。
  const gOld = [makeGroup(3, 2, true), makeGroup(2, 2, false), makeGroup(1, 2, false)];
  const gNew = [makeGroup(2, 3, true), makeGroup(3, 2, false), makeGroup(1, 2, false)];
  const rowH = 40;
  const base = 100;
  const rowsOfWxss = (g) => Math.ceil(setsOf(g) / wxssCols);
  const heightWxss = (g) => base
    + rowsOfWxss(g) * rowH
    + Math.max(rowsOfWxss(g) - 1, 0) * wxssGridGap
    + (g.isLatestAdded ? wxssPadTotal : 0);
  const layoutWxss = (groups) => {
    let top = 100;
    return groups.map((g) => {
      const rect = { top, height: heightWxss(g) };
      top += rect.height + wxssCardGap;
      return rect;
    });
  };
  const planWxss = anim.computePlan({
    oldGroups: gOld,
    newGroups: gNew,
    oldRects: layoutWxss(gOld),
    rowHeight: rowH,
    windowWidth: 750,
  });
  const oldTopWxss = new Map(gOld.map((g, i) => [g.exercise_id, layoutWxss(gOld)[i].top]));
  const newTopWxss = new Map(gNew.map((g, i) => [g.exercise_id, layoutWxss(gNew)[i].top]));
  const planMatchesWxss = planWxss.animate === true && planWxss.items.every((it) =>
    near(it.delta, oldTopWxss.get(it.exerciseId) - newTopWxss.get(it.exerciseId)));
  ck('computePlan 无实测值时的兜底算位与 wxss 解析出的布局完全一致',
    planMatchesWxss, planWxss.items.map((it) => `${it.exerciseId}:${it.delta}`).join(' / '));
}

console.log('\n════ 10) 行高按卡片分组采集: 优先目标卡自身, 取不到退回全页中位数 ════');
{
  const tracks = [
    { top: 100, height: 120 },
    { top: 240, height: 120 },
    { top: 380, height: 160 },
  ];
  const setItems = [
    // 卡 0: 2 条 34px
    { top: 130, height: 34, left: 10 }, { top: 130, height: 34, left: 80 },
    // 卡 1: 2 条 34px
    { top: 270, height: 34, left: 10 }, { top: 270, height: 34, left: 80 },
    // 卡 2(目标卡): 3 条 46px, 2 列 2 行, 行距 8px
    { top: 410, height: 46, left: 10 }, { top: 410, height: 46, left: 80 },
    { top: 464, height: 46, left: 10 },
  ];
  const grouped = anim.groupSetItemsByTracks(tracks, setItems);
  ck('groupSetItemsByTracks 按所属卡片分成 3 组(2/2/3)',
    grouped.length === 3 && grouped[0].length === 2 && grouped[1].length === 2 && grouped[2].length === 3,
    grouped.map((g) => g.length).join('/'));
  ck('全页 .ec-set-item 中位数是 34(目标卡之外的卡片占多数)',
    anim.pickRowHeight(setItems) === 34, `${anim.pickRowHeight(setItems)}`);
  ck('行高优先取目标卡自己的 46px(不是全页中位数 34px)',
    anim.pickRowHeight(setItems, grouped[2]) === 46, `${anim.pickRowHeight(setItems, grouped[2])}`);
  ck('目标卡量不到行高时退回全页中位数 34px',
    anim.pickRowHeight(setItems, []) === 34
    && anim.pickRowHeight(setItems, null) === 34
    && anim.pickRowHeight(setItems, undefined) === 34);
  ck('目标卡内部取中位数(容忍单条编辑态残留偏高)',
    anim.pickRowHeight(setItems, [{ height: 46 }, { height: 46 }, { height: 70 }]) === 46);

  const gm = anim.measureGridMetrics(grouped);
  ck('从 DOM 分组实测网格: 列数=2, 垂直行距=8px',
    gm.gridColumns === 2 && gm.gridGap === 8, JSON.stringify(gm));
  ck('量不到网格时返回 0(由 computePlan 退回 wxss 对账常量)',
    anim.measureGridMetrics([[]]).gridColumns === 0
    && anim.measureGridMetrics([[]]).gridGap === 0
    && anim.measureGridMetrics(null).gridColumns === 0);

  // 实测网格行距覆盖兜底常量: 行距 20px 时下方卡片位移应按 20px 算
  const gOld = [makeGroup(3, 2, true), makeGroup(2, 2, false), makeGroup(1, 2, false)];
  const gNew = [makeGroup(2, 3, true), makeGroup(3, 2, false), makeGroup(1, 2, false)];
  const rects = layout(gOld);
  const pDefault = anim.computePlan({
    oldGroups: gOld, newGroups: gNew, oldRects: rects, rowHeight: ROW_H, windowWidth: WIN_W,
  });
  const pMeasured = anim.computePlan({
    oldGroups: gOld, newGroups: gNew, oldRects: rects, rowHeight: ROW_H, windowWidth: WIN_W,
    gridGap: 20, gridColumns: 2,
  });
  ck('computePlan 的实测 gridGap 覆盖兜底常量(行距 20px → 下方卡片 delta -54, 默认 -42)',
    findItem(pDefault, 1).delta === -42 && findItem(pMeasured, 1).delta === -54,
    `默认=${findItem(pDefault, 1).delta} 实测=${findItem(pMeasured, 1).delta}`);
}

// ── 页面级用例: 用 mock 的 wx / api / Page 驱动真实 pages/index/index.js ──
const indexPath = path.join(MINI, 'pages/index/index.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const T0 = Date.parse('2026-12-21T10:00:00.000Z');
function makeExerciseRow(exerciseId, setId, minuteOffset) {
  return {
    id: setId,
    exercise_id: exerciseId,
    name_zh: `动作${exerciseId}`,
    name_en: `Exercise ${exerciseId}`,
    image_name: '',
    video_name: '',
    weight: 20,
    reps: 10,
    weight_unit: 'kg',
    duration_sec: 0,
    distance_km: 0,
    count_mode: 'weight_reps',
    met: null,
    sec_per_rep: null,
    create_time: new Date(T0 + minuteOffset * 60000).toISOString(),
  };
}
function makeOldRows() {
  // 旧列表按 latestTime 倒序 = [C(ex3), B(ex2), A(ex1)]; C 最新
  return [
    makeExerciseRow(1, 101, 0), makeExerciseRow(1, 102, 1),
    makeExerciseRow(2, 201, 2), makeExerciseRow(2, 202, 3),
    makeExerciseRow(3, 301, 4), makeExerciseRow(3, 302, 5),
  ];
}
function buildPageGeometry(groups, rowHeightOf) {
  const rhOf = typeof rowHeightOf === 'function' ? rowHeightOf : () => ROW_H;
  let top = 200;
  const tracks = [];
  const setItems = [];
  (groups || []).forEach((g) => {
    const n = setsOf(g);
    const rh = rhOf(g);
    const rows = Math.ceil(n / 2);
    const gridH = rows > 0 ? rows * rh + (rows - 1) * GRID_GAP : 0;
    const height = BASE_H + gridH + (g.isLatestAdded ? LATEST_PAD : 0);
    tracks.push({ top, height });
    for (let k = 0; k < n; k++) {
      const row = Math.floor(k / 2);
      const col = k % 2;
      setItems.push({
        top: top + 30 + row * (rh + GRID_GAP),
        height: rh,
        left: 20 + col * 170,
        width: 160,
      });
    }
    top += height + CARD_GAP;
  });
  return { tracks, setItems };
}

function createPageHarness(initialRows) {
  const runtime = {
    rows: initialRows.map((r) => ({ ...r })),
    apiCalls: [],
    patches: [],
    geom: { tracks: [], setItems: [] },
    addCalls: [],
    nextSetId: 9000,
  };
  const clone = (v) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  };
  const session = { _id: 'sess1', start_time: '2026-12-21T09:00:00.000Z' };
  const fakeApp = {
    globalData: {
      userWeight: 60,
      videoPrefix: '',
      imagePrefix: '',
      language: 'zh',
      theme: 'night',
      t: {},
      runningSession: session,
    },
    setRunningSession(s) { fakeApp.globalData.runningSession = s || null; },
  };
  const wxMock = {
    getStorageSync: () => '',
    setStorageSync: () => {},
    removeStorageSync: () => {},
    getWindowInfo: () => ({ windowWidth: WIN_W, windowHeight: 667, statusBarHeight: 20 }),
    getSystemInfoSync: () => ({ windowWidth: WIN_W, windowHeight: 667, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 24, bottom: 56, left: 300, right: 368, width: 68, height: 32 }),
    nextTick: (cb) => setTimeout(cb, 0),
    showToast: () => {},
    showLoading: () => {},
    hideLoading: () => {},
    createVideoContext: () => ({ stop() {}, play() {}, pause() {} }),
    request: (req) => {
      const body = req && req.data ? req.data : {};
      const action = body.action;
      runtime.apiCalls.push({ action, data: clone(body) });
      let data = { success: true };
      if (action === 'exercise.list') {
        data = { success: true, exercises: runtime.rows.map((r) => ({ ...r })) };
      } else if (action === 'exercise.add') {
        runtime.addCalls.push(clone(body));
        const last = [...runtime.rows].reverse().find((r) => Number(r.exercise_id) === Number(body.exercise_id));
        const maxTime = runtime.rows.reduce((m, r) => Math.max(m, Date.parse(r.create_time) || 0), 0);
        runtime.rows.push({
          id: runtime.nextSetId++,
          exercise_id: Number(body.exercise_id),
          name_zh: last ? last.name_zh : `动作${body.exercise_id}`,
          name_en: last ? last.name_en : '',
          image_name: last ? last.image_name : '',
          video_name: last ? last.video_name : '',
          weight: Number(body.weight) || 0,
          reps: Number(body.reps) || 0,
          weight_unit: body.weight_unit || 'kg',
          duration_sec: body.duration_sec > 0 ? Number(body.duration_sec) : 0,
          distance_km: body.distance_km > 0 ? Number(body.distance_km) : 0,
          count_mode: (last && last.count_mode) || 'weight_reps',
          met: null,
          sec_per_rep: null,
          create_time: new Date(maxTime + 60000).toISOString(),
        });
      } else if (action === 'library.detail') {
        data = { success: true, item: null };
      }
      if (req && typeof req.success === 'function') {
        req.success({ statusCode: 200, data });
      }
    },
    createSelectorQuery: () => {
      let selectors = [];
      const query = {
        in() { return query; },
        selectAll(sel) {
          selectors.push(sel);
          return { boundingClientRect() { return this; } };
        },
        exec(cb) {
          const list = selectors.slice();
          selectors = [];
          const res = list.map((sel) => {
            if (sel === '.exercise-card-track') return runtime.geom.tracks.map((r) => ({ ...r }));
            if (sel === '.ec-set-item') return runtime.geom.setItems.map((r) => ({ ...r }));
            return [];
          });
          setTimeout(() => { if (typeof cb === 'function') cb(res); }, 0);
        },
      };
      return query;
    },
  };
  let def = null;
  global.wx = wxMock;
  global.getApp = () => fakeApp;
  global.Page = (opts) => { def = opts; };
  delete require.cache[require.resolve(indexPath)];
  require(indexPath);
  if (!def) throw new Error('index.js 未通过 Page() 注册');
  const inst = {};
  Object.keys(def).forEach((k) => {
    if (k === 'data') inst.data = clone(def.data || {});
    else if (typeof def[k] === 'function') inst[k] = def[k];
    else inst[k] = def[k];
  });
  inst.setData = function (patch, cb) {
    runtime.patches.push({ keys: Object.keys(patch || {}), data: clone(patch || {}) });
    const p = patch || {};
    Object.keys(p).forEach((key) => {
      if (key.indexOf('.') >= 0) {
        const parts = key.split('.');
        let cur = inst.data;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur[parts[i]]) cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = p[key];
      } else {
        inst.data[key] = p[key];
      }
    });
    if (typeof cb === 'function') cb();
  };
  inst.data.runningSession = session;
  inst.data.currentSessionId = 'sess1';
  return { inst, runtime, fakeApp };
}

async function initPageWithOldRows() {
  const h = createPageHarness(makeOldRows());
  await h.inst._loadExerciseGroups('sess1');
  await sleep(15);           // 让 _syncBgVideo 的后续微任务走完
  h.inst._stopTimers();
  h.runtime.patches.length = 0;
  h.runtime.apiCalls.length = 0;
  return h;
}

async function runPageLevelChecks() {
  console.log('\n════ 11) 页面级用例: 驱动真实 index.js(在靠后模块点 + → 动画 → 收尾) ════');

  // 11.1 在靠后模块 A 点「+」新增一组: 第一次更新就是新顺序 + 反向偏移 → 收尾清空
  {
    const { inst, runtime } = await initPageWithOldRows();
    ck('页面级: 初始加载按 latestTime 倒序得到 [C,B,A] 且无样式',
      inst.data.exerciseGroups.map((g) => g.exercise_id).join(',') === '3,2,1'
      && !anim.hasStyles(inst.data.exerciseGroups));

    runtime.geom = buildPageGeometry(inst.data.exerciseGroups);
    runtime.patches.length = 0;
    runtime.addCalls.length = 0;
    await inst.onAddSetTap({ currentTarget: { dataset: { exid: 1 } } });
    const groupUpdates = runtime.patches.filter((p) => p.data && p.data.exerciseGroups);
    ck('页面级: 点「+」走真实 exercise.add → _loadExerciseGroups 链路',
      runtime.addCalls.length === 1
      && runtime.addCalls[0].action === 'exercise.add'
      && Number(runtime.addCalls[0].exercise_id) === 1
      && runtime.apiCalls.some((c) => c.action === 'exercise.list'));

    const first = groupUpdates[0] && groupUpdates[0].data.exerciseGroups;
    ck('页面级: 第一次列表更新就是新顺序 [A,C,B]',
      !!first && first.map((g) => g.exercise_id).join(',') === '1,3,2',
      first && first.map((g) => g.exercise_id).join(','));
    const aFirst = first && first.find((g) => g.exercise_id === 1);
    const cFirst = first && first.find((g) => g.exercise_id === 3);
    const bFirst = first && first.find((g) => g.exercise_id === 2);
    ck('页面级: 第一次更新就带反向偏移(不是先按新位置闪一帧)',
      !!aFirst && !!cFirst && !!bFirst
      && aFirst.reorderStyle.includes('transition: none')
      && aFirst.reorderStyle.includes('transform: translate3d(0, 273px, 0)')
      && cFirst.reorderStyle.includes('transform: translate3d(0, -179px, 0)')
      && bFirst.reorderStyle.includes('transform: translate3d(0, -178px, 0)'),
      aFirst ? aFirst.reorderStyle : 'missing');

    await sleep(25);   // 等 wx.nextTick → settle setData → 挂收尾定时器
    const settled = [...runtime.patches].reverse().find((p) => p.data && p.data.exerciseGroups);
    const settledA = settled && settled.data.exerciseGroups.find((g) => g.exercise_id === 1);
    ck('页面级: 第二帧切到 translate3d(0,0,0) + transition',
      !!settledA && settledA.reorderStyle.includes('transform: translate3d(0, 0, 0)')
      && new RegExp(`transition: transform \\d+ms`).test(settledA.reorderStyle)
      && !!inst._reorderAnimTimer,
      settledA ? settledA.reorderStyle : 'missing');

    await sleep(anim.DURATION_MS + anim.CLEANUP_BUFFER_MS + 70);
    ck('页面级: 动画收尾后样式清空(无 reorderStyle / transform / transition 残留)',
      !anim.hasStyles(inst.data.exerciseGroups)
      && inst.data.exerciseGroups.every((g) => !Object.prototype.hasOwnProperty.call(g, 'reorderStyle')));
    ck('页面级: 收尾后顺序仍是 [A,C,B], 状态机回到 idle 且定时器已清',
      inst.data.exerciseGroups.map((g) => g.exercise_id).join(',') === '1,3,2'
      && inst._reorderAnimState.phase === anim.PHASE.IDLE
      && !inst._reorderAnimTimer);
    inst._stopTimers();
  }

  // 11.2 顺序未变(点当前最顶模块 C) → 不播动画
  {
    const { inst, runtime } = await initPageWithOldRows();
    runtime.geom = buildPageGeometry(inst.data.exerciseGroups);
    runtime.patches.length = 0;
    await inst.onAddSetTap({ currentTarget: { dataset: { exid: 3 } } });
    await sleep(25);
    const groupUpdates = runtime.patches.filter((p) => p.data && p.data.exerciseGroups);
    const anyStyle = groupUpdates.some((p) =>
      p.data.exerciseGroups.some((g) => typeof g.reorderStyle === 'string' && g.reorderStyle));
    ck('页面级: 顺序未变时不播动画(无 reorderStyle、无定时器、状态 idle)',
      groupUpdates.length > 0
      && !anyStyle
      && !inst._reorderAnimTimer
      && inst._reorderAnimState.phase === anim.PHASE.IDLE
      && inst._reorderAnimState.ids.length === 0,
      `setData ${groupUpdates.length} 次, styles=${anyStyle}`);
    ck('页面级: 顺序未变时列表仍是 [C,B,A] 且 C 多了一组',
      inst.data.exerciseGroups.map((g) => g.exercise_id).join(',') === '3,2,1'
      && inst.data.exerciseGroups[0].sets.length === 3);
    inst._stopTimers();
  }

  // 11.3 连续两次触发: 第二次取消第一次并换 token, 旧回调作废
  {
    const { inst, runtime } = await initPageWithOldRows();
    runtime.geom = buildPageGeometry(inst.data.exerciseGroups);
    runtime.patches.length = 0;
    await inst.onAddSetTap({ currentTarget: { dataset: { exid: 1 } } });
    await sleep(25);
    const token1 = inst._reorderAnimState.token;
    ck('页面级: 第一次动画已进入 running 且挂上收尾定时器',
      inst._reorderAnimState.phase === anim.PHASE.RUNNING
      && !!inst._reorderAnimTimer && token1 > 0,
      `phase=${inst._reorderAnimState.phase} token=${token1}`);

    // 第二次: 当前数据顺序 [A,C,B]; 模拟样式清掉后 DOM 的几何位置
    runtime.geom = buildPageGeometry(inst.data.exerciseGroups);
    runtime.patches.length = 0;
    await inst.onAddSetTap({ currentTarget: { dataset: { exid: 2 } } });
    const state2 = inst._reorderAnimState;
    ck('页面级: 连续两次触发 token 递增, 旧 token 立即失效',
      state2.token > token1
      && anim.isCurrent(state2, state2.token)
      && !anim.isCurrent(state2, token1),
      `token ${token1} → ${state2.token} phase=${state2.phase}`);
    const hasNewStyles = anim.hasStyles(inst.data.exerciseGroups);
    inst._finishReorderAnim(token1);   // 手动模拟旧定时器/旧回调迟到
    ck('页面级: 旧动画回调被作废, 不会清掉新动画的样式',
      hasNewStyles && anim.hasStyles(inst.data.exerciseGroups));
    await sleep(anim.DURATION_MS + anim.CLEANUP_BUFFER_MS + 80);
    ck('页面级: 第二次动画正常收尾, 最终顺序 [B,A,C] 且样式清空',
      inst.data.exerciseGroups.map((g) => g.exercise_id).join(',') === '2,1,3'
      && !anim.hasStyles(inst.data.exerciseGroups)
      && inst._reorderAnimState.phase === anim.PHASE.IDLE);
    inst._stopTimers();
  }

  // 11.4 只 cancel 不 setData 的调用点: 取消本身把数据层+视图层样式清干净
  {
    const { inst, runtime } = createPageHarness(makeOldRows());
    inst.data.exerciseGroups = [
      { ...makeGroup(3, 2, true), reorderStyle: 'transform: translate3d(0, 120px, 0); transition: none;' },
      makeGroup(2, 2, false),
    ];
    runtime.patches.length = 0;
    inst._cancelReorderAnim();
    ck('页面级: _cancelReorderAnim 清掉数据层 reorderStyle',
      !anim.hasStyles(inst.data.exerciseGroups)
      && inst.data.exerciseGroups.every((g) => !Object.prototype.hasOwnProperty.call(g, 'reorderStyle')));
    const clearedPatch = runtime.patches.find((p) => p.data && p.data.exerciseGroups);
    ck('页面级: _cancelReorderAnim 自己 setData 清视图层(调用方无需补 setData)',
      !!clearedPatch
      && clearedPatch.data.exerciseGroups.every((g) => !g.reorderStyle)
      && inst._reorderAnimState.phase === anim.PHASE.IDLE);
  }

  // 11.5 页面卸载: onUnload / 提前返回的 _finishReorderAnim 都不留数据层样式
  {
    const { inst, runtime } = createPageHarness(makeOldRows());
    inst.data.exerciseGroups = [
      { ...makeGroup(3, 2, true), reorderStyle: 'transform: translate3d(0, 88px, 0); transition: none;' },
    ];
    inst._reorderAnimState = anim.start(anim.createState(), {
      animate: true,
      items: [{ exerciseId: 3, delta: 88 }],
      durationMs: anim.DURATION_MS,
    });
    inst._reorderAnimTimer = setTimeout(() => {}, 10000);
    runtime.patches.length = 0;
    inst.onUnload();
    ck('页面级: onUnload 后 this.data.exerciseGroups 不残留 reorderStyle',
      !anim.hasStyles(inst.data.exerciseGroups)
      && inst.data.exerciseGroups.every((g) => !Object.prototype.hasOwnProperty.call(g, 'reorderStyle')));
    ck('页面级: onUnload 取消动画后定时器已清、状态 idle',
      !inst._reorderAnimTimer && inst._reorderAnimState.phase === anim.PHASE.IDLE);
    // 卸载后迟到的 _finishReorderAnim 提前返回路径: 不再 setData, 但数据层也要清
    inst.data.exerciseGroups = [
      { ...makeGroup(3, 2, true), reorderStyle: 'transform: translate3d(0, 40px, 0);' },
    ];
    runtime.patches.length = 0;
    inst._finishReorderAnim(1);
    ck('页面级: 卸载后 _finishReorderAnim 提前返回仍清掉数据层 reorderStyle(不 setData)',
      !anim.hasStyles(inst.data.exerciseGroups) && runtime.patches.length === 0,
      `patches=${runtime.patches.length}`);
  }

  // 11.6 目标卡行高与其它卡不同: 位移按目标卡自己的行高算(不是全页中位数)
  {
    const { inst, runtime } = await initPageWithOldRows();
    // 目标卡 A(ex1, 压在最底)行高 42px, 其它卡 34px(如行内编辑残留/文本换行导致偏高)
    runtime.geom = buildPageGeometry(inst.data.exerciseGroups, (g) => (g.exercise_id === 1 ? 42 : 34));
    runtime.patches.length = 0;
    await inst.onAddSetTap({ currentTarget: { dataset: { exid: 1 } } });
    const first = runtime.patches.find((p) => p.data && p.data.exerciseGroups);
    const groups = first && first.data.exerciseGroups;
    const cFirst = groups && groups.find((g) => g.exercise_id === 3);
    const bFirst = groups && groups.find((g) => g.exercise_id === 2);
    const aFirst = groups && groups.find((g) => g.exercise_id === 1);
    ck('页面级: 行高优先取目标卡自身(42px) → 下方卡片 C 位移 -195(按中位数 34px 会算成 -187)',
      !!cFirst && !!bFirst && !!aFirst
      && cFirst.reorderStyle.includes('transform: translate3d(0, -195px, 0)')
      && bFirst.reorderStyle.includes('transform: translate3d(0, -194px, 0)')
      && aFirst.reorderStyle.includes('transform: translate3d(0, 273px, 0)'),
      cFirst ? cFirst.reorderStyle : 'missing');
    await sleep(anim.DURATION_MS + anim.CLEANUP_BUFFER_MS + 70);
    ck('页面级: 目标卡行高场景收尾后同样清空样式',
      !anim.hasStyles(inst.data.exerciseGroups));
    inst._stopTimers();
  }
}

(async () => {
  try {
    await runPageLevelChecks();
  } catch (err) {
    fail++;
    console.log(`  ❌ 页面级用例执行抛错: ${err && err.stack ? err.stack : err}`);
  }
  console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
