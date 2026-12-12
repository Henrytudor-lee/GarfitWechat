// utils/calories.js — 卡路里计算 v3-met(与后端 src/common/utils/calories.ts 逻辑同步)
//
// ⚠️ 这份和后端那份必须保持一致 —— 前端做实时展示, 后端在 session.finish 时落库,
//    两边算出来不一样的话, 训练结束弹窗的数字会跳变。
//    改算法时两边一起改(公式/系数/兜底档/上限保护都要逐字对齐)。
//
// 2026-11-04 新建。原来只有 utils/unit.js 里的 volumeToCalories 一个公式
// (volume_kg × 体重 × 0.0011), 整个 session 一个公式, 不区分动作类型 ——
// 于是计时类(平板支撑)和距离类(跑步)的卡路里恒为 0。
//
// 2026-11-07 升级到 v2: 计时/距离类动作也可以负重(手握哑铃的交叉跳跃、
// 负重爬坡步行) → 负重按 loadFactor 折算成"等效体重"参与计算。
//
// 2026-12-12 升级到 v3-met: **自重次数类动作的卡路里恒为 0** 这个老问题修了。
//   根因(v1/v2 一直存在): 自重动作(俯卧撑/深蹲/引体…)走 weight_reps 分支,
//   而体积法要的是"举起的重量" —— 自重动作 weight=0 → volumeKg=0 → 体积法失效;
//   次数类动作的录入界面又**没有时长输入框** → durationSec=0 → MET 法也没时长;
//   两条路都断 → 返回 0。
//   v3-met 的解法: 给自重次数类动作**用次数换算时长**, 再走 MET 法。
//     动作时长(秒) = reps × sec_per_rep(动作库字段) + rest_sec(组间休息默认 60s)
//     kcal         = MET(动作) × 体重(kg) × 时长(秒) / 3600
//   时长优先用**用户手填的值**(duration_sec), 没有用户值才用上面这个估算。
//
// ── 三条算法路径(唯一入口 calcSetCalories 内部按计量方式分流) ────────────────
//   A) 体积法(负重次数类)  count_mode=weight_reps 且 volumeKg>0
//      kcal = 训练量(kg) × 体重(kg) × 0.0011
//      ⚠️ **一个字都没改** —— 保证历史数据一致(用户已拍板: 历史 sessions.calories 不回算,
//         但算法本身也不能让老口径漂移)。
//
//   B) 距离法(距离类)      count_mode=distance_duration 且 distanceKm>0
//      kcal = 等效体重(kg) × 距离(km) × 0.9
//      ⚠️ 同样是老公式, 没改。
//
//   C) MET 法(计时类 + 自重次数类)
//      kcal = MET × 体重(kg) × 时长(秒) / 3600
//      · 计时类:   时长 = 用户填的 duration_sec(实测)
//      · 自重次数类: 时长 = 用户填的 duration_sec, 没有就用
//                    reps × sec_per_rep + rest_sec 估算
//      · MET 来源: 动作库 exercises_library.met(优先) → 兜底档(见下)
//
// ── MET 兜底档(B7 分层降级, 前后端一致) ───────────────────────────────────────
//   1) set 里有 met(动作库查出来的) → 用它
//   2) 没有 met, 但知道计量方式 → defaultMet[weight_reps|duration|distance_duration]
//   3) 没有 met 且是**自重次数类** → defaultMet.bodyweight_reps = 5
//   4) 还是没有 → 同上, UI 上打"≈ 估算"角标
//
// ── 上限保护(B7) ─────────────────────────────────────────────────────────────
//   · 单组卡路里 200 kcal、单个 set 时长 6 小时、体重 20~300kg(越界按 60 兜底)
//   ⚠️ 这些保护**只作用于 MET 路径**(路径 C) —— 体积法/距离法(路径 A/B)保持老口径,
//      否则老 session 重算出来的数字会漂, 历史一致性就没了。
//
// ── met / sec_per_rep 从哪来 ─────────────────────────────────────────────────
//   动作库(exercises_library)新增两列: met、sec_per_rep(见
//   docs/db_migration_exercises_met_20261212.sql, 回填数据见
//   docs/met_backfill_proposal_20261212.csv)。
//   两列由**后端**在 exercise.list / session.finish 时带出来, 调用方塞进 set 里:
//     met        ← set.met / set.metOverride
//     sec_per_rep← set.secPerRep / set.sec_per_rep
//   调用方暂时没塞(列还没回填 / 前端还没透传)时 → 自动走上面的兜底档,
//   前后端算法本身一致, 不会因为"有没有 MET 数据"算出两个数。

const { toKg } = require('./unit.js');

/**
 * v3 系数表 —— 后续按动作类型优化时, 只改这里
 * (与后端 CALORIE_CONFIG 一一对应)
 */
const CALORIE_CONFIG = {
  // 体积法: kcal = 训练量(kg) × 体重(kg) × volumeFactor
  volumeFactor: 0.0011,
  // 各计量方式的默认 MET(代谢当量), 1 MET ≈ 1 kcal/kg/小时
  defaultMet: {
    weight_reps: 6,
    // 自重次数类(没有举起重量、只能按次数记)的默认档 —— 比负重次数类低一档
    bodyweight_reps: 5,
    duration: 5,
    distance_duration: 8,
  },
  // 距离法: kcal = 体重(kg) × 距离(km) × distanceFactor
  distanceFactor: 0.9,
  // 额外负重的等效折算: 等效体重 = 用户体重 + 负重(kg) × loadFactor
  // ⚠️ 经验系数, 非文献定值 —— 公开文献里没有公认的"哑铃负重→等效体重"比例。
  //    0.5 的含义: 举起哑铃时大约一半的外部负荷真正转化为代谢负担。
  loadFactor: 0.5,
  // 自重次数类: 组间休息默认秒数(只计组间, 不含热身/拉伸)
  restSec: 60,
  // 动作库没给 sec_per_rep 时的兜底(秒/次)
  fallbackSecPerRep: 3,
  // 防呆上限(只作用于 MET 路径)
  limits: {
    perSetKcal: 200,        // 单组卡路里上限
    perSessionKcal: 3000,   // 单场训练卡路里上限
    maxDurationSec: 21600,  // 单次时长上限(6 小时)
    minWeightKg: 20,        // 体重合理下限
    maxWeightKg: 300,       // 体重合理上限
    defaultWeightKg: 60,    // 越界/缺失时的兜底体重
  },
};

function num(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

/**
 * 把库的 exercise_type 值规范成 CountMode; 未知值一律按 weight_reps
 */
function normalizeCountMode(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (s === 'duration') return 'duration';
  if (s === 'distance_duration') return 'distance_duration';
  return 'weight_reps';
}

/** MET 法: kcal = MET × 体重(kg) × 时长(小时) —— 时长与结果都受上限保护 */
function metCalories(met, userWeightKg, durationSec) {
  if (durationSec <= 0) return 0;
  const sec = Math.min(durationSec, CALORIE_CONFIG.limits.maxDurationSec);
  const kcal = (met * userWeightKg * sec) / 3600;
  return Math.min(kcal, CALORIE_CONFIG.limits.perSetKcal);
}

/**
 * 等效体重: 用户体重 + 额外负重 × loadFactor
 *
 * 次数类的重量**不算**负重 —— 它的重量已经通过训练量(体积法)计进去了,
 * 再折一次会重复计算。
 */
function effectiveWeight(userWeightKg, loadKg, mode) {
  if (mode === 'weight_reps') return userWeightKg;
  return userWeightKg + Math.max(0, loadKg) * CALORIE_CONFIG.loadFactor;
}

/**
 * 体重兜底(MET 路径专用)
 *
 * ⚠️ 与体积法路径**故意不一样**:
 *    · 体积法/距离法沿用老口径 `num(体重) || 60` —— 越界也照用, 保证历史一致;
 *    · MET 路径按 B7 的"体重输入范围 20~300kg, 越界按 60 兜底"处理。
 *    用户体重异常时(比如 0 / 500), MET 路径不会算出一堆天文数字。
 */
function metPathWeight(userWeightKg) {
  const w = num(userWeightKg);
  if (w <= 0) return CALORIE_CONFIG.limits.defaultWeightKg;
  if (w < CALORIE_CONFIG.limits.minWeightKg || w > CALORIE_CONFIG.limits.maxWeightKg) {
    return CALORIE_CONFIG.limits.defaultWeightKg;
  }
  return w;
}

/** 体重是否越界(UI 想提示"体重数据异常"时可以问一句) */
function isWeightOutOfRange(userWeightKg) {
  const w = num(userWeightKg);
  return !(w > 0 && w >= CALORIE_CONFIG.limits.minWeightKg && w <= CALORIE_CONFIG.limits.maxWeightKg);
}

/**
 * 取 set 的计量方式 —— **兼容驼峰/下划线两套命名**(countMode / count_mode)
 *
 * ⚠️ 数据库原始行里是 count_mode, 而算法契约是 countMode ——
 *    两者混用时, 计时类动作会被当成默认的 weight_reps → 兜底 MET 档用错(6 而不是 5)。
 */
function countModeOf(set) {
  if (!set) return normalizeCountMode(null);
  return normalizeCountMode(set.countMode != null ? set.countMode : set.count_mode);
}

/**
 * 取 MET 值: 动作库的值优先, 没有就走兜底档
 * @param {Object} set       { met / metOverride }
 * @param {string} fallbackKey defaultMet 里的兜底档名
 */
function resolveMet(set, fallbackKey) {
  const raw = set && (set.met != null ? set.met : set.metOverride);
  const met = num(raw);
  if (met > 0) return met;
  return CALORIE_CONFIG.defaultMet[fallbackKey] || CALORIE_CONFIG.defaultMet.weight_reps;
}

/**
 * 取单次动作耗时(秒): 动作库的 sec_per_rep 优先, 没有走兜底
 * @param {Object} set { secPerRep / sec_per_rep }
 */
function resolveSecPerRep(set) {
  const raw = set && (set.secPerRep != null ? set.secPerRep : set.sec_per_rep);
  const v = num(raw);
  if (v > 0) return v;
  return CALORIE_CONFIG.fallbackSecPerRep;
}

/**
 * 从 set 里取一个数值字段 —— **兼容驼峰/下划线两套命名**
 *
 * ⚠️ 为什么要兼容(2026-12-12 踩到):
 *   这个项目里 set 的字段名有两套, 而且**混着用**:
 *     · 驼峰(durationSec / distanceKm / weightKg / volumeKg)—— 卡路里算法的契约
 *     · 下划线(duration_sec / distance_km / weight / weight_unit / reps)—— 数据库列名直出
 *   前端三个调用点传的是**下划线**那套(pages/index / session-detail-modal 的
 *   duration_sec、distance_km), 后端传的是驼峰那套。
 *   原来这里只认驼峰 → 前端所有计时类/距离类动作的时长/距离读到 0
 *   → 计时类卡路里恒为 0(用户反馈的"全是 0"就是这条)。
 *   现在两套都认, 谁传都能算对。
 *
 * @param {Object} set
 * @param {string[]} keys 按优先级排列的字段名
 * @param {number} fallback 都没取到时的默认值
 */
function pickNum(set, keys, fallback = 0) {
  if (!set) return fallback;
  for (const k of keys) {
    const v = set[k];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (isFinite(n)) return n;
  }
  return fallback;
}

/**
 * 计算单个 set 的卡路里
 *
 * ⚠️ 唯一入口 —— 前后端的调用方都走这里, 别在别处另写一套公式。
 *
 * @param {Object} set {
 *   countMode, volumeKg, weightKg, durationSec, distanceKm, reps,
 *   met / metOverride, secPerRep / sec_per_rep
 * }
 *   weightKg: 该 set 记录的重量(kg, 已换算)。次数类是"举起的重量",
 *             计时/距离类是"额外负重"
 *   reps:     该 set 的次数 —— 自重次数类换算时长用
 * @param {number} userWeightKg 用户体重(kg)
 * @returns {number} 卡路里(小数, 汇总后再取整)
 */
function calcSetCalories(set, userWeightKg) {
  const weight = num(userWeightKg) || 60;
  const mode = countModeOf(set);
  // ⚠️ 调用方没把体积/重量算好时, 自己用 weight + weight_unit 算一遍
  //    (前端有些调用点直接传数据库原始行)
  let volumeKg = pickNum(set, ['volumeKg', 'volume_kg'], -1);
  if (volumeKg < 0) volumeKg = rowVolumeKg(set);
  let weightKg = pickNum(set, ['weightKg', 'weight_kg'], -1);
  if (weightKg < 0) weightKg = rowWeightKg(set);
  const durationSec = pickNum(set, ['durationSec', 'duration_sec']);
  const distanceKm = pickNum(set, ['distanceKm', 'distance_km']);
  const reps = pickNum(set, ['reps']);
  const metWeight = metPathWeight(userWeightKg);
  const effWeight = effectiveWeight(metWeight, weightKg, mode);

  if (mode === 'duration') {
    // 计时类: 秒数是唯一计量维度; 有负重时按等效体重算
    if (durationSec > 0) return metCalories(resolveMet(set, 'duration'), effWeight, durationSec);
    // 退化: 没填秒数但有训练量 → 退回体积法
    if (volumeKg > 0) return volumeKg * weight * CALORIE_CONFIG.volumeFactor;
    return 0;
  }

  if (mode === 'distance_duration') {
    // 距离类: 距离必填且更准, 优先用距离法; 负重同样按等效体重折算
    if (distanceKm > 0) return effWeight * distanceKm * CALORIE_CONFIG.distanceFactor;
    // 退化: 只填了时长 → MET 法
    if (durationSec > 0) return metCalories(resolveMet(set, 'distance_duration'), effWeight, durationSec);
    if (volumeKg > 0) return volumeKg * weight * CALORIE_CONFIG.volumeFactor;
    return 0;
  }

  // ── weight_reps ──────────────────────────────────────────────────────────
  // A) 负重次数类: 体积法, **公式一个字没改**(历史数据一致性靠这一行)
  if (volumeKg > 0) return volumeKg * weight * CALORIE_CONFIG.volumeFactor;

  // C) 没有举起重量 —— 走 MET 法
  //    · 有 reps → 自重次数类(本次 v3-met 修的就是它)
  //    · 没 reps  → 只有时长(老数据里的计时类次数行), 走 MET 法
  const isBodyweightReps = reps > 0;
  const met = resolveMet(set, isBodyweightReps ? 'bodyweight_reps' : 'weight_reps');

  // 时长优先用用户手填的值
  if (durationSec > 0) return metCalories(met, metWeight, durationSec);

  if (isBodyweightReps) {
    // 没有用户时长 → 用次数换算: reps × sec_per_rep + 组间休息
    const estSec = reps * resolveSecPerRep(set) + CALORIE_CONFIG.restSec;
    return metCalories(met, metWeight, estSec);
  }

  return 0;
}

/**
 * 汇总一组 set 的卡路里(一个动作一组)
 * @param {Array} sets
 * @param {number} userWeightKg
 * @returns {number} 已取整
 */
function calcSetsCalories(sets, userWeightKg) {
  if (!Array.isArray(sets) || !sets.length) return 0;
  const total = sets.reduce((sum, s) => sum + calcSetCalories(s, userWeightKg), 0);
  return Math.round(total);
}

/**
 * 汇总整个 session 的卡路里
 *
 * ⚠️ 取整口径: **按训练场次取整, 不按单组/单动作取整**(用户 2026-12-12 拍板)。
 *    逐组取整会累积误差(3 组各舍 0.4 → 差 1.2 kcal), 所以这里先把所有 set 的
 *    小数加完, 最后统一 round 一次 —— 与后端 session.finish 落库的口径一致。
 *
 * @param {Array} groups [{ countMode, sets: [...] }] —— 一个动作一组
 * @param {number} userWeightKg
 * @returns {number} 已取整(受单场训练上限保护)
 */
function calcSessionCalories(groups, userWeightKg) {
  if (!Array.isArray(groups) || !groups.length) return 0;
  const total = groups.reduce((sum, g) => {
    const mode = countModeOf(g);
    const sets = ((g && g.sets) || []).map((s) => ({
      ...s,
      countMode: (s && s.countMode) || mode,
    }));
    // ⚠️ 这里刻意**不**调 calcSetsCalories —— 它会把每个动作先取整再相加
    return sum + sets.reduce((s2, s) => s2 + calcSetCalories(s, userWeightKg), 0);
  }, 0);
  return Math.min(Math.round(total), CALORIE_CONFIG.limits.perSessionKcal);
}

/**
 * 从一个 set 行(数据库 exercises 行)算出它的训练量(kg)
 * —— 复用 unit.js 的 toKg 做 lb→kg 换算
 * @param {Object} row { weight, weight_unit, reps }
 */
function rowVolumeKg(row) {
  if (!row) return 0;
  const reps = num(row.reps);
  return toKg(num(row.weight), row.weight_unit || 'kg') * reps;
}

/**
 * 从一个 set 行算出该 set 记录的重量(kg) —— **不乘次数**
 *
 * 语义随计量方式变:
 *   · 次数类       → 举起的重量
 *   · 计时/距离类  → 额外负重(手握哑铃 / 背负重物)
 * 卡路里算法按这个字段算等效体重。
 */
function rowWeightKg(row) {
  if (!row) return 0;
  return toKg(num(row.weight), row.weight_unit || 'kg');
}

module.exports = {
  CALORIE_CONFIG,
  normalizeCountMode,
  countModeOf,
  calcSetCalories,
  calcSetsCalories,
  calcSessionCalories,
  rowVolumeKg,
  rowWeightKg,
  // ↓ 给自检脚本用(tools/check-calories-met.js)
  resolveMet,
  resolveSecPerRep,
  metPathWeight,
  isWeightOutOfRange,
};
