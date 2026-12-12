// utils/exercise-history.js — 动作历史配置的纯函数格式化
//
// 为什么单独抽出来:
//   1) 「历史配置」模块要按日期分组、每组把 set 渲染成一句文本,
//      这段逻辑有分支(次数类/计时类/距离类)+ 日期本地化, 混在组件里不好测。
//   2) 可以被 node 脚本直接 require 跑断言(见 tools/check-exercise-history.js),
//      不依赖小程序运行时。
//
// ⚠️ 日期绝不能走 `new Date('2026-10-02')`:
//    那个字符串会被 JS 解析成 **UTC 零点**, 在 UTC-8 的机器上 getDate() 拿到的是 1 号
//    → 日期整体前移一天。这里一律**按字符串切片**解析, 与时区无关。

// set 的构造统一收口在 utils/set-model.js(见那里的说明: 漏掉显示模式标记
// 会导致"新增组"标签走错分支)。依赖方向是单向的:
//   exercise-history.js → set-model.js → numberInput.js
// set-model.js **不**反向依赖本文件 → 不会循环引用。
const { newSetFrom } = require('./set-model.js');

const MONTH_NAMES_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * 'YYYY-MM-DD' → 展示文本(不经过 Date, 不受时区影响)
 * @param {string} dateStr 例如 '2026-10-02'
 * @param {boolean} isZh
 */
function formatHistoryDate(dateStr, isZh) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return String(dateStr || '');
  const y = m[1];
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (isZh) return `${y}年${mo}月${d}日`;
  return `${MONTH_NAMES_EN[mo - 1] || mo} ${d}, ${y}`;
}

/**
 * 单个 set → 一句文本
 *
 * 按**数据本身**决定显示什么, 不按当前动作的计量方式猜:
 *   有公里数 → "5.2公里 · 90秒 · 12kg"
 *   有秒数   → "90秒 · 12kg"
 *   否则     → "50kg × 10"
 *
 * 为什么按数据判断: 动作的计量方式可能改过(老记录是次数类, 现在是计时类),
 * 按当前 mode 渲染会把老数据显示成 "0kg × 0"。
 *
 * ⚠️ 次数**不写单位**(只写 "50kg × 10"):
 *   同一个弹层上方的 LAST 徽章就是 "50kg × 8"(没有"次"),
 *   同一个模块里两种写法会让人以为是两套口径。
 *   用户要参考的也是"上次用了多少重量×多少次", 数字已经够了。
 */
function formatSetText(set, opts) {
  const t = opts.t || {};
  const unit = set.weight_unit || 'kg';
  const weight = Number(set.weight) || 0;
  const reps = Number(set.reps) || 0;
  const duration = Number(set.duration_sec) || 0;
  const distance = Number(set.distance_km) || 0;

  const durUnit = t.DURATION_UNIT || '秒';
  const kmUnit = t.KM || 'km';

  if (distance > 0) {
    let s = `${distance}${kmUnit}`;
    if (duration > 0) s += ` · ${duration}${durUnit}`;
    if (weight > 0) s += ` · ${weight}${unit}`;
    return s;
  }
  if (duration > 0) {
    let s = `${duration}${durUnit}`;
    if (weight > 0) s += ` · ${weight}${unit}`;
    return s;
  }
  return `${weight}${unit} × ${reps}`;
}

/**
 * 模板填空: '共 {n} 天' + {n: 30} → '共 30 天'
 * (i18n 字典只是 key→字符串, 没有插值机制, 这里自己补一个)
 */
function fillTemplate(tpl, vars) {
  if (!tpl) return '';
  let s = String(tpl);
  Object.keys(vars || {}).forEach((k) => {
    s = s.split(`{${k}}`).join(String(vars[k]));
  });
  return s;
}

/**
 * 后端返回的 { dates: [...], total_days, truncated } → 前端直接可渲染的结构
 *
 * @param {object} payload 后端 data 字段
 * @param {object} opts { isZh, t }
 * @returns {Array} [{ date, dateText, sets:[{idx, text}], totalSets, moreSets, moreText }]
 */
function buildHistoryGroups(payload, opts) {
  const t = opts.t || {};
  const isZh = !!opts.isZh;
  const dates = (payload && payload.dates) || [];
  const out = [];

  dates.forEach((d) => {
    const sets = (d && d.sets) || [];
    if (!sets.length) return;
    const total = typeof d.total_sets === 'number' ? d.total_sets : sets.length;
    const moreSets = Math.max(0, total - sets.length);
    out.push({
      date: d.date,
      dateText: formatHistoryDate(d.date, isZh),
      sets: sets.map((s, i) => ({
        idx: i,
        text: formatSetText(s, { t }),
        // 原始值一起带出去 —— chip 要能点击回填, 回填时需要拿到真实数值,
        // 不能从展示文本里反解(单位/时长/距离三种形态都不一样)
        weight: Number(s.weight) || 0,
        weight_unit: s.weight_unit || 'kg',
        reps: Number(s.reps) || 0,
        duration_sec: s.duration_sec == null ? null : Number(s.duration_sec),
        distance_km: s.distance_km == null ? null : Number(s.distance_km),
      })),
      totalSets: total,
      // 该天实际组数 > 返回组数 → 还有没显示出来的(不静默丢)
      moreSets,
      moreText: moreSets > 0 ? fillTemplate(t.EXERCISE_HISTORY_MORE_SETS || '还有 {n} 组', { n: moreSets }) : '',
    });
  });

  return out;
}

/**
 * 底部说明: "共 30 天 · 仅显示最近 10 天"
 */
function buildHistoryFootText(payload, t) {
  const data = payload || {};
  if (!data.truncated) return '';
  return fillTemplate(t.EXERCISE_HISTORY_DAYS || '共 {n} 天 · 仅显示最近 {m} 天', {
    n: data.total_days || 0,
    m: data.shown_days || 0,
  });
}

/**
 * 点击历史里的某一组 → 算出要写进当前配置的字段
 *
 * 返回 setData 的部分对象; 空对象 = 这条记录在当前计量方式下没有可填的内容。
 *
 * ⚠️ 单位必须一起带上:
 *   setUnit() 只改单位字符串、**不做数值换算** —— 输入框里的数字永远按当前
 *   选中的单位解释。只填数字 50 而当前单位是 lb → 变成「50 lb」= 静默填错。
 *
 * ⚠️ 填不上的字段**不动**, 绝不写 0:
 *   0 会被当成"用户真的想填 0"(提交时又会被当成有效值)。
 *
 * @param {object} set      历史里的一条(带 weight/weight_unit/reps/duration_sec/distance_km)
 * @param {object} opts     { isDuration, isDistance, formatNumber }
 */
function buildApplyPatch(set, opts) {
  const s = set || {};
  const isDuration = !!opts.isDuration;
  const isDistance = !!opts.isDistance;
  const fmt = opts.formatNumber || ((n) => String(n));
  const patch = {};

  const weight = Number(s.weight) || 0;
  const reps = Number(s.reps) || 0;
  const duration = Number(s.duration_sec) || 0;
  const distance = Number(s.distance_km) || 0;

  const applyWeight = () => {
    if (weight > 0) {
      patch.weight = weight;
      patch.weightStr = fmt(weight);
      patch.weight_unit = s.weight_unit || 'kg';
    }
  };

  if (isDuration) {
    if (duration > 0) patch.durationSec = duration;
    applyWeight();
  } else if (isDistance) {
    if (distance > 0) {
      patch.distanceKm = distance;
      patch.distanceStr = fmt(distance);
    }
    applyWeight();
  } else {
    applyWeight();
    if (reps > 0) {
      patch.reps = reps;
      patch.repsStr = String(reps);
    }
  }

  return patch;
}

/**
 * buildApplyPatch 的**编辑弹层适配版** —— 把 add 弹层的扁平命名映射成 edit 弹层的 per-set 命名
 *
 * ⚠️ 为什么必须有这一层(2026-12-12, 静默回填失败的根因):
 *   buildApplyPatch() 返回的 key 是 **add 弹层**的扁平配置命名:
 *       { weight, weightStr, reps, repsStr, durationSec, distanceKm, distanceStr, weight_unit }
 *   而 **edit 弹层**的每个 set 用的是 **per-set 命名**(见 utils/set-model.js 的 buildSets):
 *       { weight, weightStr, reps, repsStr, duration_sec, durationStr, distance_km, distanceStr, weight_unit }
 *   两边只有 duration / distance 两个字段的名字对不上:
 *       durationSec → duration_sec
 *       distanceKm  → distance_km
 *   直接 setData(patch) 的话这两个值**写不进 set** → 界面纹丝不动,
 *   而 setData 不报错 → 静默失败(用户点了 chip 什么都没发生)。
 *
 * ⚠️ duration 还要多补一个 durationStr:
 *   buildApplyPatch 只产出数字 durationSec, 没有配套的字符串;
 *   而 edit 弹层的输入框绑的是 **item.durationStr**(字符串),
 *   只写 duration_sec 的话数字变了、输入框里的字还是旧的 → 看着像没生效。
 *   (input.value 必须绑字符串字段, 同 utils/numberInput.js 的约定)
 *
 * ⚠️ 不改 buildApplyPatch 本身:
 *   add 弹层正在用它, 改了会波及那边的行为。这里新增一个独立函数, 两边各取所需。
 *
 * @param {object} set   历史里的一条(带 weight/weight_unit/reps/duration_sec/distance_km)
 * @param {object} opts  { isDuration, isDistance, formatNumber } —— 语义同 buildApplyPatch
 * @returns {object} 可以直接 setData 到某个 set 上的补丁(per-set 命名)
 */
function buildApplyPatchToSet(set, opts) {
  const flat = buildApplyPatch(set, opts);
  const patch = {};

  // ── 同名字段: 直接搬过来 ──
  if (flat.weight !== undefined) patch.weight = flat.weight;
  if (flat.weightStr !== undefined) patch.weightStr = flat.weightStr;
  if (flat.reps !== undefined) patch.reps = flat.reps;
  if (flat.repsStr !== undefined) patch.repsStr = flat.repsStr;
  if (flat.weight_unit !== undefined) patch.weight_unit = flat.weight_unit;
  if (flat.distanceStr !== undefined) patch.distanceStr = flat.distanceStr;

  // ── 改名: add 弹层扁平命名 → edit 弹层 per-set 命名 ──
  if (flat.durationSec !== undefined) {
    patch.duration_sec = flat.durationSec;
    // 配套的输入框字符串(edit 弹层的 input 绑的是 durationStr)
    const fmt = (opts && opts.formatNumber) || ((n) => String(n));
    patch.durationStr = fmt(flat.durationSec);
  }
  if (flat.distanceKm !== undefined) {
    patch.distance_km = flat.distanceKm;
  }

  return patch;
}

/**
 * 点击历史里的某一组 → **新增一条组**(2026-12-12 定的口径)
 *
 * ⚠️ 为什么是"新增"而不是"回填到最后一组":
 *   最开始的口径是"回填/覆盖到最后一组"(设计文档 D7 的 ①),
 *   后来被改掉了 —— **覆盖是不可逆的数据丢失**:
 *   用户在训练里点历史, 多半是想"照着上次那样再来一组",
 *   结果把刚练完的那一组直接改掉了, 而且用户根本不知道被改了。
 *   现在的口径: 点 chip = **新增一条组**, 插在末尾, 原有任何一组都不动。
 *
 * ⚠️ 为什么用 newSetFrom 建壳(而不是手工拼对象):
 *   手工拼会漏掉 countMode / isDuration / isDistance / isRepsMode 标记
 *   → 新增行显示错列(历史上真踩过: 新增组漏标记 → 标签走成「负重」+ 缺「次数」列)。
 *   统一走 utils/set-model.js 的 newSetFrom。
 *
 * ⚠️ 返回 null = 这条历史在当前计量方式下**没有任何可填的内容** → 不新增、不提示。
 *   (比如次数类动作的历史记录只有时长、没有重量/次数 → 新增一条全空的组没意义)
 *
 * ⚠️ 字段继承顺序: 历史值优先, newSetFrom 的继承值兜底。
 *   newSetFrom 会继承上一组的重量/次数/时长(和右上角"+"的行为一致),
 *   历史里有的字段由 patch 覆盖; 历史里没有的(比如历史没记重量)保持继承值,
 *   **不写 0** —— 0 会被当成"用户真的想填 0"。
 *
 * @param {object} historySet 历史里的一条(带 weight/weight_unit/reps/duration_sec/distance_km)
 * @param {object} opts { mode, last, index, tempId, formatNumber }
 *        mode     动作的计量方式(countMode)—— 决定这一行显示哪几列
 *        last     上一组 set(继承源, 可为 null)
 *        index    新组在列表里的序号(写进 sequence)
 *        tempId   临时 id(真实 id 要等入库才有)
 * @returns {object|null} 新的 set(per-set 命名) / null(没有可填内容)
 */
function buildNewSetFromHistory(historySet, opts) {
  const o = opts || {};
  const mode = o.mode || 'weight_reps';

  // ⚠️ 用**新组自己的**计量方式决定填哪些字段:
  //    新组的 countMode = mode, 而这一行显示哪几列由它自己的标记决定
  //    (见 utils/set-model.js 的 withModeFlags) —— 填了但这一行不显示 = 白填。
  const patch = buildApplyPatchToSet(historySet, {
    isDuration: mode === 'duration',
    isDistance: mode === 'distance_duration',
    formatNumber: o.formatNumber,
  });

  // 一条都没填上 → 不新增(新增一条全空的组没意义, 也不提示)
  if (!Object.keys(patch).length) return null;

  const base = newSetFrom(o.last || null, mode, o.index || 0, o.tempId || 0);
  // patch 覆盖 newSetFrom 的继承值 —— 历史值优先
  return { ...base, ...patch };
}

module.exports = {
  formatHistoryDate,
  formatSetText,
  fillTemplate,
  buildHistoryGroups,
  buildHistoryFootText,
  buildApplyPatch,
  buildApplyPatchToSet,
  buildNewSetFromHistory,
};
