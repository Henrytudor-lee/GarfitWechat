/**
 * 校验「首页动作模块重排平滑上移动画」
 *
 * 覆盖四层:
 *   1) 位移计算层: utils/reorder-anim.js 的 computePlan
 *      —— 在中间/靠后模块点「+」新增一组后, 该模块必须算出"向上位移",
 *         其它受影响模块同时算出位移; 顺序没变 / 新模块插入不白播动画
 *   2) 样式生命周期层: 初始反向偏移(transition:none) → 回零过渡 → 清理干净无残留
 *   3) 状态机层: idle → primed → running → idle / cancel 换 token 作废旧回调
 *   4) 接线层: index.js / index.wxml / index.wxss
 *      —— 稳定 wx:key、selector query、触发条件、真实 CSS 过渡、onUnload 清理、
 *         不滚动页面、不改排序口径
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

const setsOf = (g) => g.setsCount;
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
  { exercise_id: 3, setsCount: 2, isLatestAdded: true },   // C 在最顶
  { exercise_id: 2, setsCount: 2, isLatestAdded: false },  // B 在中间
  { exercise_id: 1, setsCount: 2, isLatestAdded: false },  // A 在最后
];

console.log('\n════ 1) 在中间模块 B 点「+」新增一组: B 平滑上移, 其它模块同时位移 ════');
{
  const oldRects = layout(oldCBA);
  const newGroups = [
    { exercise_id: 2, setsCount: 3, isLatestAdded: true },   // B 多了一组(1行→2行), 变成最新
    { exercise_id: 3, setsCount: 2, isLatestAdded: false },  // C 失去最新内边距
    { exercise_id: 1, setsCount: 2, isLatestAdded: false },  // A 不变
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
    { exercise_id: 1, setsCount: 3, isLatestAdded: true },
    { exercise_id: 3, setsCount: 2, isLatestAdded: false },
    { exercise_id: 2, setsCount: 2, isLatestAdded: false },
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
    { exercise_id: 1, setsCount: 2, isLatestAdded: true },
    { exercise_id: 2, setsCount: 2, isLatestAdded: false },
    { exercise_id: 3, setsCount: 2, isLatestAdded: false },
  ];
  const newGroups = [
    { exercise_id: 1, setsCount: 3, isLatestAdded: true },
    { exercise_id: 2, setsCount: 2, isLatestAdded: false },
    { exercise_id: 3, setsCount: 2, isLatestAdded: false },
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
      { exercise_id: 9, setsCount: 1, isLatestAdded: true },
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

  const newB = { exercise_id: 2, setsCount: 3, isLatestAdded: true };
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
    { exercise_id: 1, setsCount: 2, isLatestAdded: false },
    { exercise_id: 2, setsCount: 2, isLatestAdded: false },
    { exercise_id: 3, setsCount: 2, isLatestAdded: true },
  ];
  const newGroups = [
    { exercise_id: 2, setsCount: 2, isLatestAdded: false },
    { exercise_id: 1, setsCount: 2, isLatestAdded: false },
    { exercise_id: 3, setsCount: 2, isLatestAdded: true },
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
    { exercise_id: 2, setsCount: 3, isLatestAdded: true },
    { exercise_id: 3, setsCount: 2, isLatestAdded: false },
    { exercise_id: 1, setsCount: 2, isLatestAdded: false },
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
  ck('新增一组引起的行高变化优先用 DOM 实测(中位数)',
    /rowHeight: reorderAnim\.pickRowHeight\(geo\.setItems\)/.test(indexJs));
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

console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
process.exit(fail === 0 ? 0 : 1);
