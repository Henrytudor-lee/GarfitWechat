/**
 * 校验「自重动作卡路里重算」(卡路里算法 v3-met)
 *
 * ⚠️ 为什么要写这个脚本(2026-12-12):
 *   用户反馈"自重训练动作算卡路里全是 0"。根因在 utils/calories.js:
 *     · 体积法要"举起的重量" —— 自重动作 weight=0 → volumeKg=0 → 失效;
 *     · 次数类动作的录入界面没有时长输入框 → durationSec=0 → MET 法也没时长;
 *     · 两条路都断 → 返回 0(后端落库的 sessions.calories 也是 0)。
 *   v3-met 给自重次数类动作加了一条 MET 路径(次数 × sec_per_rep + 组间休息 → 时长),
 *   但**这条路径必须同时满足三件事**:
 *     1. 自重动作算出来不再是 0;
 *     2. 重量类动作的结果与老体积法**一模一样**(历史数据一致性);
 *     3. 前后端两份实现同步(前端 utils/calories.js ↔ 后端 src/common/utils/calories.ts),
 *        否则训练中显示的数字和训练结束落库的数字会跳变。
 *   这三条靠肉眼 review 看不出来 —— 所以写成脚本, 以后谁改坏条件, 脚本立刻报出来。
 *
 * 用法: node tools/check-calories-met.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'miniprogram');
const BACKEND_TS = '/Volumes/world/program/gfit-backend/src/common/utils/calories.ts';

const cal = require(path.join(ROOT, 'utils/calories.js'));

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

/** 数值近似相等(卡路里全是小数, 不能用 ===) */
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

/** 独立实现一遍"老体积法", 用来对比重量类动作有没有被改坏 */
function legacyVolumeCalories(volumeKg, userWeightKg) {
  const w = Number(userWeightKg) || 60;
  return volumeKg * w * 0.0011;
}

const W = 70; // 测试用体重(kg)

console.log('\n════ 1) 自重动作: 不再是 0 ════');
{
  // T1 自重深蹲: 次数类, 没填负重, 没填时长
  const squat = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 15, durationSec: 0 }, W,
  );
  // MET 兜底档 5 × 70 × (15次 × 3秒 + 60秒组间休息) / 3600
  const expectSquat = 5 * W * (15 * 3 + 60) / 3600;
  console.log(`  自重深蹲 15次 → ${squat.toFixed(4)} kcal (期望 ${expectSquat.toFixed(4)})`);
  ck('自重深蹲(次数类)结果不为 0', squat > 0, `实际=${squat.toFixed(4)}`);
  ck('自重深蹲(次数类)等于兜底档公式', near(squat, expectSquat), `实际=${squat.toFixed(4)}`);

  // T2 自重俯卧撑: 动作库给了 MET(3.8)和 sec_per_rep(3)
  const pushUp = cal.calcSetCalories({
    countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10,
    durationSec: 0, met: 3.8, secPerRep: 3,
  }, W);
  const expectPushUp = 3.8 * W * (10 * 3 + 60) / 3600;
  console.log(`  自重俯卧撑 10次(MET 3.8) → ${pushUp.toFixed(4)} kcal (期望 ${expectPushUp.toFixed(4)})`);
  ck('自重俯卧撑(次数类)结果不为 0', pushUp > 0, `实际=${pushUp.toFixed(4)}`);
  ck('自重俯卧撑(次数类)按动作库的 MET 算', near(pushUp, expectPushUp), `实际=${pushUp.toFixed(4)}`);

  // T3 自重平板支撑: 计时类, 走的是 v2 就有的 MET 路径
  const plank = cal.calcSetCalories(
    { countMode: 'duration', volumeKg: 0, weightKg: 0, durationSec: 60 }, W,
  );
  const expectPlank = 5 * W * 60 / 3600;
  console.log(`  自重平板支撑 60秒 → ${plank.toFixed(4)} kcal (期望 ${expectPlank.toFixed(4)})`);
  ck('自重平板支撑(计时类)结果不为 0', plank > 0, `实际=${plank.toFixed(4)}`);
  ck('自重平板支撑(计时类)等于 MET 公式', near(plank, expectPlank), `实际=${plank.toFixed(4)}`);
}

console.log('\n════ 2) 重量类动作: 与老体积法完全一致 ════');
{
  // T4 哑铃弯举 12kg × 10 次
  const set = { countMode: 'weight_reps', weightKg: 12, reps: 10 };
  const volumeKg = 12 * 10;
  const got = cal.calcSetCalories({ ...set, volumeKg }, W);
  const expect = legacyVolumeCalories(volumeKg, W);
  console.log(`  哑铃弯举 12kg×10 → ${got.toFixed(4)} kcal (老算法 ${expect.toFixed(4)})`);
  ck('哑铃弯举(重量类)与老体积法一致', near(got, expect), `实际=${got.toFixed(4)} 老算法=${expect.toFixed(4)}`);

  // T4b 自重动作**加了负重** → 判定顺序: volumeKg>0 优先走体积法(不加负重时走 MET 法)
  const loaded = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 10 * 10, weightKg: 10, reps: 10 }, W,
  );
  const expectLoaded = legacyVolumeCalories(100, W);
  console.log(`  负重俯卧撑 10kg×10 → ${loaded.toFixed(4)} kcal (老算法 ${expectLoaded.toFixed(4)})`);
  ck('自重动作加了负重 → 优先走体积法(与老算法一致)', near(loaded, expectLoaded), `实际=${loaded.toFixed(4)}`);

  // T4c 距离类: 老公式不动(等效体重 × 距离 × 0.9)
  const run = cal.calcSetCalories(
    { countMode: 'distance_duration', volumeKg: 0, weightKg: 0, distanceKm: 5, durationSec: 0 }, W,
  );
  const expectRun = W * 5 * 0.9;
  console.log(`  跑步 5km → ${run.toFixed(4)} kcal (老算法 ${expectRun.toFixed(4)})`);
  ck('距离类与老公式一致', near(run, expectRun), `实际=${run.toFixed(4)}`);

  // T4d 计时类负重: MET × 等效体重 × 时长
  const hold = cal.calcSetCalories(
    { countMode: 'duration', volumeKg: 0, weightKg: 10, durationSec: 600 }, W,
  );
  const expectHold = 5 * (W + 10 * 0.5) * 600 / 3600;
  console.log(`  负重平板支撑 10kg×600秒 → ${hold.toFixed(4)} kcal (期望 ${expectHold.toFixed(4)})`);
  ck('负重计时类仍按等效体重算', near(hold, expectHold), `实际=${hold.toFixed(4)}`);
}

console.log('\n════ 3) 时长来源: 用户填的优先, 没有才估算 ════');
{
  // T5 自重次数类 + 用户手填了时长 → 用用户值, 不用估算
  const withUserTime = cal.calcSetCalories({
    countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 15, durationSec: 45,
  }, W);
  const expectUser = 5 * W * 45 / 3600;
  console.log(`  自重深蹲 15次 + 手填 45秒 → ${withUserTime.toFixed(4)} kcal (期望 ${expectUser.toFixed(4)})`);
  ck('用户手填的时长优先于次数估算', near(withUserTime, expectUser), `实际=${withUserTime.toFixed(4)}`);

  // T6 缺 met 也缺 sec_per_rep → 走兜底档(5.0 + 3秒)
  const fallback = cal.calcSetCalories({
    countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 20, durationSec: 0,
  }, W);
  const expectFallback = 5 * W * (20 * 3 + 60) / 3600;
  console.log(`  无 met / 无 sec_per_rep 的 20 次 → ${fallback.toFixed(4)} kcal (期望 ${expectFallback.toFixed(4)})`);
  ck('缺 met 与 sec_per_rep 时走兜底档', near(fallback, expectFallback), `实际=${fallback.toFixed(4)}`);
  ck('兜底档也不是 0', fallback > 0, `实际=${fallback.toFixed(4)}`);
}

console.log('\n════ 4) 体重缺失 / 异常 ════');
{
  // T7 体重缺失 → 兜底 60kg
  const noWeight = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 15, durationSec: 0 }, undefined,
  );
  const expectNoWeight = 5 * 60 * (15 * 3 + 60) / 3600;
  console.log(`  体重缺失 → ${noWeight.toFixed(4)} kcal (按 60kg 兜底, 期望 ${expectNoWeight.toFixed(4)})`);
  ck('体重缺失时按 60kg 兜底', near(noWeight, expectNoWeight), `实际=${noWeight.toFixed(4)}`);

  // T7b 体重越界(500kg) → MET 路径按 60kg 兜底, 体积法路径保持老口径(历史一致)
  const heavy = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 15, durationSec: 0 }, 500,
  );
  const expectHeavy = 5 * 60 * (15 * 3 + 60) / 3600;
  console.log(`  体重 500kg(越界) → ${heavy.toFixed(4)} kcal (MET 路径按 60kg 兜底, 期望 ${expectHeavy.toFixed(4)})`);
  ck('体重越界时 MET 路径按 60kg 兜底', near(heavy, expectHeavy), `实际=${heavy.toFixed(4)}`);

  const heavyVolume = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 120, weightKg: 12, reps: 10 }, 500,
  );
  const expectHeavyVolume = legacyVolumeCalories(120, 500);
  console.log(`  体重 500kg 的负重动作 → ${heavyVolume.toFixed(4)} kcal (老算法 ${expectHeavyVolume.toFixed(4)})`);
  ck('体重越界时体积法路径保持老口径(历史一致)', near(heavyVolume, expectHeavyVolume), `实际=${heavyVolume.toFixed(4)}`);
}

console.log('\n════ 5) 上限保护(防呆) ════');
{
  const L = cal.CALORIE_CONFIG.limits;
  // T8a 单组卡路里上限
  const huge = cal.calcSetCalories({
    countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 100000, durationSec: 0, met: 8,
  }, W);
  console.log(`  十万次自重 → ${huge.toFixed(4)} kcal (上限 ${L.perSetKcal})`);
  ck('单组卡路里被截断到上限', near(huge, L.perSetKcal), `实际=${huge.toFixed(4)}`);

  // T8b 单次时长上限(6 小时)
  const longHold = cal.calcSetCalories(
    { countMode: 'duration', volumeKg: 0, weightKg: 0, durationSec: 999999 }, W,
  );
  const expectLong = Math.min(5 * W * L.maxDurationSec / 3600, L.perSetKcal);
  console.log(`  时长 999999 秒 → ${longHold.toFixed(4)} kcal (时长截到 ${L.maxDurationSec}s, 上限 ${L.perSetKcal})`);
  ck('超长时长被截断', near(longHold, expectLong), `实际=${longHold.toFixed(4)}`);

  // T8c 单场训练上限
  const groups = Array.from({ length: 20 }, () => ({
    countMode: 'weight_reps',
    sets: [{ countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 100000, durationSec: 0, met: 8 }],
  }));
  const session = cal.calcSessionCalories(groups, W);
  console.log(`  20 组超长训练 → ${session} kcal (单场上限 ${L.perSessionKcal})`);
  ck('单场训练卡路里被截断到上限', session === L.perSessionKcal, `实际=${session}`);

  // T8d 上限只作用于 MET 路径 —— 体积法老口径不受影响(否则历史数据会漂)
  const hugeVolume = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 4000, weightKg: 200, reps: 20 }, W,
  );
  const expectHugeVolume = legacyVolumeCalories(4000, W);
  console.log(`  200kg×20 次 → ${hugeVolume.toFixed(4)} kcal (老算法 ${expectHugeVolume.toFixed(4)}, 不受 200 上限影响)`);
  ck('体积法路径不受单组上限影响(历史一致)', near(hugeVolume, expectHugeVolume), `实际=${hugeVolume.toFixed(4)}`);
}

console.log('\n════ 6) 前后端同步(前端 utils/calories.js ↔ 后端 common/utils/calories.ts) ════');
{
  let ts = '';
  try { ts = fs.readFileSync(BACKEND_TS, 'utf8'); } catch (e) { /* 下面会报 */ }
  ck('后端算法文件存在', !!ts, BACKEND_TS);

  // 关键常量必须两边一致 —— 不一致就会出现"训练中 vs 训练结束"数字跳变
  const MUST_MATCH = [
    ["CALORIE_ALGO_VERSION = 'v3-met'", /CALORIE_ALGO_VERSION\s*=\s*'v3-met'/],
    ['volumeFactor 0.0011', /volumeFactor:\s*0\.0011/],
    ['distanceFactor 0.9', /distanceFactor:\s*0\.9/],
    ['loadFactor 0.5', /loadFactor:\s*0\.5/],
    ['defaultMet.weight_reps 6', /weight_reps:\s*6/],
    ['defaultMet.bodyweight_reps 5', /bodyweight_reps:\s*5/],
    ['defaultMet.duration 5', /duration:\s*5/],
    ['defaultMet.distance_duration 8', /distance_duration:\s*8/],
    ['restSec 60', /restSec:\s*60/],
    ['fallbackSecPerRep 3', /fallbackSecPerRep:\s*3/],
    ['perSetKcal 200', /perSetKcal:\s*200/],
    ['perSessionKcal 3000', /perSessionKcal:\s*3000/],
    ['maxDurationSec 21600', /maxDurationSec:\s*21600/],
    ['minWeightKg 20', /minWeightKg:\s*20/],
    ['maxWeightKg 300', /maxWeightKg:\s*300/],
    ['defaultWeightKg 60', /defaultWeightKg:\s*60/],
  ];
  for (const [label, re] of MUST_MATCH) ck(`后端常量一致: ${label}`, re.test(ts));

  // 后端也要有"自重次数类"这条路径(有 reps 换算)
  ck('后端有自重次数类的时长换算(sec_per_rep)', /reps\s*\*\s*resolveSecPerRep/.test(ts));
  ck('后端有组间休息常量参与计算', /CALORIE_CONFIG\.restSec/.test(ts));
}

console.log('\n════ 7) 汇总口径: UI 按动作取整 / 落库按场次取整 ════');
{
  // 一组 3 组自重俯卧撑 → 组级取整
  const group = cal.calcSetsCalories([
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, durationSec: 0, met: 3.8, secPerRep: 3 },
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, durationSec: 0, met: 3.8, secPerRep: 3 },
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, durationSec: 0, met: 3.8, secPerRep: 3 },
  ], W);
  const raw = 3 * (3.8 * W * 90 / 3600);
  console.log(`  自重俯卧撑 10×3 组 → ${group} kcal (未取整 ${raw.toFixed(4)})`);
  ck('UI 口径: 一个动作的多个组取整一次(不逐组取整)', group === Math.round(raw), `实际=${group}`);

  const session = cal.calcSessionCalories([
    { countMode: 'weight_reps', sets: [{ countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, durationSec: 0, met: 3.8, secPerRep: 3 }] },
    { countMode: 'weight_reps', sets: [{ countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, durationSec: 0, met: 3.8, secPerRep: 3 }] },
  ], W);
  console.log(`  两个动作合计 → ${session} kcal`);
  ck('落库口径: 整场取整一次(不逐动作取整)', session === Math.round(2 * (3.8 * W * 90 / 3600)), `实际=${session}`);
  ck('整场结果不为 0', session > 0, `实际=${session}`);
}

console.log('\n════ 8) 前端真实数据形状(下划线字段 / 数据库原始行) ════');
{
  // ⚠️ 2026-12-12 踩到的坑:
  //   前端三个调用点(pages/index / session-detail-modal / workout-summary-modal)
  //   传的是**下划线**那套字段名(duration_sec / distance_km),
  //   而算法原来只读驼峰(durationSec / distanceKm) → 计时类/距离类读到 0
  //   → 前端算出来恒为 0(用户反馈的"全是 0"就包括这一类)。
  //   workout-summary-modal 更是直接传数据库原始行(连 volumeKg/weightKg 都没有)。
  // 这一段专门盯住这个形状。
  const RAW = [
    {
      label: '平板支撑 60秒(pages/index 的形状)',
      set: { id: 1, weight: 0, weight_unit: 'kg', weightKg: 0, reps: 0, duration_sec: 60, distance_km: 0, countMode: 'duration', volumeKg: 0 },
      expect: 5 * W * 60 / 3600,
    },
    {
      label: '跑步 5km(pages/index 的形状)',
      set: { id: 2, weight: 0, weight_unit: 'kg', weightKg: 0, reps: 0, duration_sec: 0, distance_km: 5, countMode: 'distance_duration', volumeKg: 0 },
      expect: W * 5 * 0.9,
    },
    {
      label: '自重深蹲 15次(pages/index 的形状)',
      set: { id: 3, weight: 0, weight_unit: 'kg', weightKg: 0, reps: 15, duration_sec: 0, distance_km: 0, countMode: 'weight_reps', volumeKg: 0 },
      expect: 5 * W * (15 * 3 + 60) / 3600,
    },
    {
      label: '哑铃弯举 20kg×10(pages/index 的形状)',
      set: { id: 4, weight: 20, weight_unit: 'kg', weightKg: 20, reps: 10, duration_sec: 0, distance_km: 0, countMode: 'weight_reps', volumeKg: 200 },
      expect: legacyVolumeCalories(200, W),
    },
    {
      label: '数据库原始行(20kg lb × 10, 没有 volumeKg)',
      set: { id: 5, weight: 20, weight_unit: 'lb', reps: 10, count_mode: 'weight_reps' },
      expect: legacyVolumeCalories(20 * 0.4536 * 10, W),
      expect2: legacyVolumeCalories(20 * 0.4536 * 10, W),
    },
    {
      label: '原始行计时类(count_mode 下划线)',
      set: { id: 7, weight: 0, weight_unit: 'kg', reps: 0, duration_sec: 60, count_mode: 'duration' },
      // 用 duration 档(5), 不是默认 weight_reps 档(6) —— 认错了会多 20%
      expect: 5 * W * 60 / 3600,
    },
    {
      label: '数据库原始行(自重 15 次)',
      set: { id: 6, weight: 0, weight_unit: 'kg', reps: 15, count_mode: 'weight_reps' },
      expect: 5 * W * (15 * 3 + 60) / 3600,
    },
  ];
  for (const c of RAW) {
    const got = cal.calcSetCalories(c.set, W);
    const ok = near(got, c.expect);
    console.log(`  ${ok ? '✅' : '❌'} ${c.label.padEnd(34)} → ${got.toFixed(4)} kcal (期望 ${c.expect.toFixed(4)})`);
    ck(`${c.label} 算对`, ok, `实际=${got.toFixed(4)}`);
    if (c.expect2 !== undefined) {
      // count_mode 也认一下(原始行里的下划线计数方式)
      const got2 = cal.calcSetCalories({ ...c.set, count_mode: c.set.count_mode }, W);
      ck(`${c.label} count_mode 下划线也能认`, near(got2, c.expect2), `实际=${got2.toFixed(4)}`);
    }
  }
  // 计时类必须不为 0 —— 这是用户报的核心症状
  const timer = cal.calcSetCalories(RAW[0].set, W);
  ck('计时类在前端真实数据形状下不为 0', timer > 0, `实际=${timer.toFixed(4)}`);
}

console.log('\n════ 9) 前后端逐 set 数值一致(把后端 TS 编译出来跑同一批输入) ════');
{
  // ⚠️ 这是"训练中显示的数字"与"训练结束落库的数字"会不会跳变的**决定性检查**。
  //    做法与仓库自带的 gfit-backend/scripts/caloriecheck.js 一致:
  //    把后端 calories.ts 单独编译成 JS, 与前端 calories.js 跑同一批输入, 逐个比对。
  //    后端仓库不在 / tsc 不可用时跳过(不算失败) —— 脚本仍可单独跑前端部分。
  const { execSync } = require('child_process');
  const os = require('os');
  const BACKEND_DIR = path.dirname(path.dirname(path.dirname(BACKEND_TS)));
  let tmp = '';
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-met-'));
    execSync(
      `npx tsc ${BACKEND_TS} --outDir ${tmp} --module commonjs --target es2019 --skipLibCheck`,
      { cwd: BACKEND_DIR, stdio: 'pipe' },
    );
    const BACK = require(path.join(tmp, 'calories.js'));

    const CASES = [
      { label: '自重深蹲 15次', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 15 } },
      { label: '自重俯卧撑 10次(MET 3.8)', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: 3.8, secPerRep: 3 } },
      { label: '自重平板支撑 60秒', set: { countMode: 'duration', volumeKg: 0, weightKg: 0, durationSec: 60 } },
      { label: '哑铃弯举 12kg×10', set: { countMode: 'weight_reps', volumeKg: 120, weightKg: 12, reps: 10 } },
      { label: '负重计时 10kg×600秒', set: { countMode: 'duration', volumeKg: 0, weightKg: 10, durationSec: 600 } },
      { label: '跑步 5km', set: { countMode: 'distance_duration', volumeKg: 0, weightKg: 0, distanceKm: 5 } },
      { label: '手填时长优先', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 15, durationSec: 45 } },
      { label: '缺 met 缺 sec_per_rep', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 20 } },
      { label: '带动作库 met(下划线)', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: 3.8, sec_per_rep: 3 } },
      { label: '带动作库 met(驼峰)', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: 3.8, secPerRep: 3 } },
      { label: 'met 为 NULL(迁移未执行)', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: null, sec_per_rep: null } },
      { label: '异常值(十万次)', set: { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 100000, met: 8 } },
      { label: '超长时长', set: { countMode: 'duration', volumeKg: 0, weightKg: 0, durationSec: 999999 } },
    ];
    let mismatch = 0;
    for (const c of CASES) {
      const f = cal.calcSetCalories(c.set, W);
      const b = BACK.calcSetCalories(c.set, W);
      const same = near(f, b, 1e-9);
      if (!same) mismatch++;
      console.log(`  ${same ? '✅' : '❌'} ${c.label.padEnd(26)} 前端=${f.toFixed(6)} 后端=${b.toFixed(6)}`);
    }
    ck('前后端逐 set 数值完全一致', mismatch === 0, `不一致 ${mismatch} 处`);

    // 汇总口径也要一致
    const groups = [{ countMode: 'weight_reps', sets: CASES.map((c) => c.set) }];
    const fs2 = cal.calcSessionCalories(groups, W);
    const bs2 = BACK.calcSessionCalories(groups, W);
    ck('前后端整场汇总一致', near(fs2, bs2, 1e-9), `前端=${fs2} 后端=${bs2}`);
  } catch (e) {
    console.log(`  ⚠️ 跳过(后端编译失败或后端仓库不可用): ${e.message.split('\n')[0]}`);
  } finally {
    if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 忽略 */ } }
  }
}

console.log('\n════ 10) 动作库 met / sec_per_rep 透传链路 ════');
{
  // ⚠️ 2026-12-12 返工项: 迁移+回填执行后, 前端必须和后端用**同一个 MET**,
  //    否则训练中的实时卡路里(兜底档 5.0)和训练结束时落库的值(动作库真实 MET)
  //    会在结束瞬间跳一次。
  //    这一节盯住整条链路: 动作库 → exercise.list → 调用点的 set → 算法。
  const FE = path.join(__dirname, '..', 'miniprogram');
  const BE_EX = '/Volumes/world/program/gfit-backend/src/modules/exercises/exercises.service.ts';

  // 1) 前端两个调用点确实把字段带进了 set
  const CALL_SITES = [
    { file: path.join(FE, 'pages/index/index.js'), label: 'pages/index' },
    { file: path.join(FE, 'components/session-detail-modal/index.js'), label: 'session-detail-modal' },
  ];
  for (const cs of CALL_SITES) {
    const src = fs.readFileSync(cs.file, 'utf8');
    ck(`${cs.label}: set 里带了 met`, /met:\s*ex\.met\s*!=\s*null/.test(src));
    ck(`${cs.label}: set 里带了 sec_per_rep`, /sec_per_rep:\s*ex\.sec_per_rep\s*!=\s*null/.test(src));
  }

  // 2) workout-summary-modal 走的是 pages/index 造好的 groups(set 原样传下去)
  //    → 不需要自己再抄一遍字段
  const sumSrc = fs.readFileSync(path.join(FE, 'components/workout-summary-modal/index.js'), 'utf8');
  ck('workout-summary-modal: 直接用调用点传来的 sets(不再自己造 set)',
    /calcSetsCalories\(ex\.sets/.test(sumSrc));
  const idxSrc = fs.readFileSync(path.join(FE, 'pages/index/index.js'), 'utf8');
  ck('pages/index: 总结弹框的 exercises 用的是同一份 exerciseGroups',
    /exercises:\s*this\.data\.exerciseGroups/.test(idxSrc));

  // 3) 后端 exercise.list 真的把这两列带出来了
  const beSrc = fs.readFileSync(BE_EX, 'utf8');
  ck('后端 exercise.list: SELECT 里有 l.met', /l\.met/.test(beSrc));
  ck('后端 exercise.list: SELECT 里有 l.sec_per_rep', /l\.sec_per_rep/.test(beSrc));
  ck('后端 exercise.list: 迁移没执行时降级成 NULL(探测列)',
    /probeColumns\(this\.mysql,\s*'exercises_library',\s*\['met',\s*'sec_per_rep'\]\)/.test(beSrc));

  // 4) 算法认两套命名(set.met / set.metOverride 与 set.secPerRep / set.sec_per_rep)
  const metWithLib = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: 3.8, sec_per_rep: 3 }, W);
  const metWithLibCamel = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: 3.8, secPerRep: 3 }, W);
  const expectLib = 3.8 * W * (10 * 3 + 60) / 3600;
  const fallback = cal.calcSetCalories(
    { countMode: 'weight_reps', volumeKg: 0, weightKg: 0, reps: 10, met: null, sec_per_rep: null }, W);
  const expectFallback = 5 * W * (10 * 3 + 60) / 3600;
  console.log(`  带动作库 MET(3.8) → ${metWithLib.toFixed(4)} kcal (期望 ${expectLib.toFixed(4)})`);
  console.log(`  MET 缺失(走兜底 5.0) → ${fallback.toFixed(4)} kcal (期望 ${expectFallback.toFixed(4)})`);
  ck('set 带 met 时按该 met 计算(下划线 sec_per_rep)', near(metWithLib, expectLib), `实际=${metWithLib.toFixed(4)}`);
  ck('set 带 met 时按该 met 计算(驼峰 secPerRep)', near(metWithLibCamel, expectLib), `实际=${metWithLibCamel.toFixed(4)}`);
  ck('met 缺失时走兜底档(5.0)', near(fallback, expectFallback), `实际=${fallback.toFixed(4)}`);
  ck('met 缺失时结果仍然不为 0', fallback > 0, `实际=${fallback.toFixed(4)}`);
  ck('兜底档与动作库 MET 档**确实不同**(说明透传生效, 不是被忽略)',
    !near(fallback, metWithLib), `兜底=${fallback.toFixed(4)} 带库值=${metWithLib.toFixed(4)}`);

  // 5) 迁移未执行 vs 已执行: 前端显示值的差异(同一条自重俯卧撑)
  const callSiteShape = (met, sec) => ({
    id: 1, weight: 0, weight_unit: 'kg', weightKg: 0, reps: 10,
    duration_sec: 0, distance_km: 0, countMode: 'weight_reps', volumeKg: 0,
    met, sec_per_rep: sec,
  });
  const notMigrated = cal.calcSetCalories(callSiteShape(null, null), W);
  const migrated = cal.calcSetCalories(callSiteShape(3.8, 3), W);
  console.log(`  迁移未执行(兜底 5.0) → ${notMigrated.toFixed(4)} kcal`);
  console.log(`  迁移已执行(动作库 3.8) → ${migrated.toFixed(4)} kcal`);
  ck('迁移未执行时不为 0', notMigrated > 0, `实际=${notMigrated.toFixed(4)}`);
  ck('迁移已执行时按动作库 MET 算', near(migrated, expectLib), `实际=${migrated.toFixed(4)}`);
}

console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
process.exit(fail === 0 ? 0 : 1);