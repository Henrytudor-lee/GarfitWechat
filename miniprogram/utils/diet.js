// utils/diet.js —— 饮食记录纯函数层(餐次推断 / 克数换算 / NULL 口径 / 汇总)
//
// 为什么单独抽出来:
//   1) 「NULL 显示 — 而不是 0」「合计遇 NULL 显 —」「克数换算」「按时间猜餐次」
//      「份量胶囊」这些口径分支多, 混在页面里很难一眼看出对错;
//   2) node 自检脚本 tools/check-diet.js 可以直接 require 本文件跑断言,
//      不依赖小程序运行时。
//
// ⚠️ 这个文件**不能**在模块顶层碰 wx(getApp / getStorageSync 等),
//    自检脚本在 node 里 require 它。
//
// 接口实际返回结构(2026-12-22 后端已上线, 详见 gfit-backend/docs/diet_api_20261221.md):
//   diet.foodSearch → { success:true, list:[{ id, name_zh, ..., kcal_per_100g, ..., portions, portion_list:[{unit,grams}], default_portion_g, ... }] }
//   diet.list { log_date } → { success:true, log_date, items:[{ id, meal, food_name, grams, kcal, protein_g, fat_g, carb_g, fiber_g, sugar_g, sodium_mg, <每100g快照原值> }],
//                             meals:{ breakfast/lunch/dinner/snack 各 { items:[], totals:{kcal,protein_g,fat_g,carb_g,fiber_g,sugar_g,sodium_mg} } },
//                             totals:{ 同 meals.totals }, training_calories, training_sessions, net_kcal }
//
// 口径:
//   · 营养值 null = 来源缺这项数据 → 显示「—」; 0 = 确实为 0(两者绝不混)。
//   · 四餐固定按 meals 里的四个 key 渲染(不遍历 items 自己分餐)。
//   · 合计/小计直接用后端算好的 totals(单条先按显示精度取整再求和), 某营养素任一为 null → 该项 null → 「—」。
//   · 净热量直接用后端算好的 net_kcal(摄入 − 当日已结束训练消耗); totals.kcal 为 null 时 net_kcal 也是 null。
//   · 消耗用 training_calories, 场次用 training_sessions。
//   · 份量胶囊直接用 portion_list(结构化), 不再自己拆 portions 字符串。

const DASH = '—';

const MEALS = [
  { key: 'breakfast', labelZh: '早餐', labelEn: 'Breakfast' },
  { key: 'lunch', labelZh: '午餐', labelEn: 'Lunch' },
  { key: 'dinner', labelZh: '晚餐', labelEn: 'Dinner' },
  { key: 'snack', labelZh: '加餐', labelEn: 'Snack' },
];

const MEAL_KEYS = MEALS.map((m) => m.key);

/** 营养字段 → diet.list 条目/合计里的字段名 + 每 100g 快照字段 + 显示精度 */
const NUTRIENTS = [
  { key: 'kcal', listField: 'kcal', per100: 'kcal_per_100g', unit: 'kcal', decimals: 0 },
  { key: 'protein', listField: 'protein_g', per100: 'protein_per_100g', unit: 'g', decimals: 1 },
  { key: 'fat', listField: 'fat_g', per100: 'fat_per_100g', unit: 'g', decimals: 1 },
  { key: 'carb', listField: 'carb_g', per100: 'carb_per_100g', unit: 'g', decimals: 1 },
  { key: 'fiber', listField: 'fiber_g', per100: 'fiber_per_100g', unit: 'g', decimals: 1 },
  { key: 'sugar', listField: 'sugar_g', per100: 'sugar_per_100g', unit: 'g', decimals: 1 },
  { key: 'sodium', listField: 'sodium_mg', per100: 'sodium_mg_per_100g', unit: 'mg', decimals: 0 },
];

/** 空餐的 totals(后端约定: 空餐 totals 全 0 —— 没吃 ≠ 缺数据) */
const ZERO_TOTALS_RAW = {
  kcal: 0, protein_g: 0, fat_g: 0, carb_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0,
};

const MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六'];

// ────────────────────────────────────────────────
// 基础数值工具: 区分 NULL / 空串 / 非数字 与 真 0
// ────────────────────────────────────────────────

/** 是否缺失(NULL / undefined / 空串 / 非数字)。注意 0 不缺失。 */
function isMissing(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === 'string' && v.trim() === '') return true;
  if (typeof v === 'number') return !Number.isFinite(v);
  if (typeof v === 'string') {
    const n = Number(v);
    return !Number.isFinite(n);
  }
  return true;
}

/** 转成数字; 缺失返回 null(绝不返回 0 冒充) */
function toNum(v) {
  if (isMissing(v)) return null;
  return Number(v);
}

/** 按小数位取整; NULL 透传 */
function roundTo(n, decimals) {
  if (n === null || n === undefined) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/** 千分位: 1240 → '1,240'; 负数保留符号 '-1,240' */
function groupThousands(n) {
  const rounded = Math.round(n);
  const neg = rounded < 0;
  const digits = String(Math.abs(rounded));
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return neg ? `-${out}` : out;
}

/** kcal 显示: 取整; NULL → '—' */
function formatKcal(v) {
  const n = toNum(v);
  return n === null ? DASH : groupThousands(n);
}

/** 宏量营养素显示: 保留 1 位小数; NULL → '—' */
function formatMacro(v) {
  const n = toNum(v);
  return n === null ? DASH : n.toFixed(1);
}

/** 克数显示: 整数不带小数点, 小数最多 1 位 */
function formatGrams(v) {
  const n = toNum(v);
  if (n === null) return DASH;
  if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n));
  return String(Math.round(n * 10) / 10);
}

/** 带单位的显示文本(缺数据时只显示 '—', 不拼 'g') */
function withUnit(text, unit) {
  return text === DASH ? DASH : `${text}${unit}`;
}

// ────────────────────────────────────────────────
// 日期(一律本地时区, 不走 new Date('YYYY-MM-DD') 以免 UTC 平移)
// ────────────────────────────────────────────────

/** Date → 'YYYY-MM-DD'(本地时区) */
function localYmd(d) {
  const date = d instanceof Date ? d : new Date();
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 'YYYY-MM-DD' → { y, m, d }，非法返回 null */
function parseYmd(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, m: mo, d };
}

/** 日期加减天数(本地时区, 跨月/跨年正确) */
function shiftDate(ymd, delta) {
  const p = parseYmd(ymd);
  if (!p) return ymd;
  const dt = new Date(p.y, p.m - 1, p.d + (Number(delta) || 0));
  return localYmd(dt);
}

/** 日期标题: 中文 '12月21日 周一' / 英文 'Dec 21 Mon' */
function formatDateTitle(ymd, isZh) {
  const p = parseYmd(ymd);
  if (!p) return String(ymd || '');
  const dt = new Date(p.y, p.m - 1, p.d);
  const wd = dt.getDay();
  if (isZh) return `${p.m}月${p.d}日 周${WEEKDAY_ZH[wd]}`;
  return `${MONTH_EN[p.m - 1]} ${p.d} ${WEEKDAY_EN[wd]}`;
}

// ────────────────────────────────────────────────
// 餐次
// ────────────────────────────────────────────────

/**
 * 按当前时间猜餐次(设计稿 4.2):
 *   5–10 早餐 / 11–15 午餐 / 17–21 晚餐 / 其余(16、22–4)加餐
 *
 * @param {Date|number} [input] Date 对象, 或直接给小时数(0–23, 自检用)
 * @returns {'breakfast'|'lunch'|'dinner'|'snack'}
 */
function guessMeal(input) {
  let hour;
  if (typeof input === 'number') hour = input;
  else {
    const d = input instanceof Date ? input : new Date();
    hour = d.getHours();
  }
  if (!Number.isFinite(hour)) hour = 0;
  hour = ((Math.floor(hour) % 24) + 24) % 24;
  if (hour >= 5 && hour <= 10) return 'breakfast';
  if (hour >= 11 && hour <= 15) return 'lunch';
  if (hour >= 17 && hour <= 21) return 'dinner';
  return 'snack';
}

/** 餐次显示名 */
function mealLabel(key, isZh) {
  const m = MEALS.find((x) => x.key === key);
  if (!m) return isZh === false ? 'Snack' : '加餐';
  return isZh === false ? m.labelEn : m.labelZh;
}

/** 餐次选项数组(弹层餐次切换用) */
function mealOptions(isZh) {
  return MEALS.map((m) => ({
    key: m.key,
    label: isZh === false ? m.labelEn : m.labelZh,
  }));
}

// ────────────────────────────────────────────────
// 份量 / 克数换算
// ────────────────────────────────────────────────

/**
 * 结构化份量胶囊: 直接用后端 foodSearch 的 portion_list([{unit, grams}]),
 * 不再自己拆 portions 字符串。非法项直接丢弃(不编造克数)。
 */
function normalizePortionList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => {
      if (!p || typeof p !== 'object') return null;
      const unit = p.unit != null ? String(p.unit).trim() : '';
      const grams = toNum(p.grams);
      if (!unit || grams === null || grams <= 0) return null;
      return { unit, grams };
    })
    .filter(Boolean);
}

/** 份数 × 单位克数 → 克数; 任何一项缺失/非正数返回 null */
function gramsFromPortion(portion, count) {
  if (!portion) return null;
  const g = toNum(portion.grams);
  const n = count === undefined ? 1 : toNum(count);
  if (g === null || g <= 0 || n === null || n <= 0) return null;
  return g * n;
}

/**
 * 单条营养 = per_100g × grams / 100(仅用于实时预览与旧数据兜底)
 * 任一为 NULL → NULL(不当作 0)
 */
function nutrientFor(per100g, grams) {
  const p = toNum(per100g);
  const g = toNum(grams);
  if (p === null || g === null) return null;
  return (p * g) / 100;
}

/** 取食物/记录条目上的每 100g 快照字段(兼容嵌套 food 对象) */
function per100Field(src, field) {
  if (!src || typeof src !== 'object') return null;
  if (src[field] !== undefined && src[field] !== null) return toNum(src[field]);
  if (src.food && typeof src.food === 'object' && src.food[field] !== undefined && src.food[field] !== null) {
    return toNum(src.food[field]);
  }
  return null;
}

/**
 * 一条记录的营养值:
 *   · 后端 diet.list 已经给了 kcal / protein_g / fat_g / carb_g / fiber_g / sugar_g / sodium_mg
 *     → **直接用这些字段**(包括 null 透传; 后端字段存在时绝不回退成快照重算);
 *   · 只有当字段完全不存在(旧结构/测试兜底)才用每 100g 快照换算。
 */
function itemNutrient(item, key) {
  const meta = NUTRIENTS.find((n) => n.key === key);
  if (!meta || !item) return null;
  if (Object.prototype.hasOwnProperty.call(item, meta.listField)) {
    return toNum(item[meta.listField]);
  }
  const grams = toNum(item.grams);
  const per100 = per100Field(item, meta.per100);
  if (per100 !== null) return nutrientFor(per100, grams);
  return null;
}

/** 读取后端 totals/小计对象(字段名: kcal / protein_g / fat_g / carb_g / fiber_g / sugar_g / sodium_mg) */
function readTotals(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  NUTRIENTS.forEach((n) => {
    out[n.key] = toNum(r[n.listField]);
  });
  return out;
}

/** 食物库条目 → 页面直接可用的展示结构 */
function mapFood(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const name = f.name_zh || f.name || f.name_en || '';
  const kcal100 = toNum(f.kcal_per_100g);
  const protein100 = toNum(f.protein_per_100g);
  // ⚠️ 份量胶囊直接用结构化 portion_list, 不自己拆 portions 字符串
  const portionList = normalizePortionList(f.portion_list);
  const defaultG = toNum(f.default_portion_g);
  let portionText;
  if (portionList.length) {
    portionText = portionList.map((p) => `${p.unit} ${formatGrams(p.grams)}g`).join(' · ');
  } else if (defaultG !== null && defaultG > 0) {
    portionText = `默认 ${formatGrams(defaultG)}g`;
  } else {
    portionText = '按克数填写';
  }
  return {
    ...f,
    id: f.id,
    name,
    name_zh: f.name_zh || name,
    kcal100,
    kcal100Text: formatKcal(kcal100),
    protein100,
    protein100Text: formatMacro(protein100),
    portionList,
    portionText,
    defaultGrams: pickDefaultGrams({ default_portion_g: f.default_portion_g, portion_list: portionList }),
  };
}

/** 不填克数时的默认份量: default_portion_g → portion_list 第一项 → 100g */
function pickDefaultGrams(food) {
  const f = food || {};
  const d = toNum(f.default_portion_g);
  if (d !== null && d > 0) return d;
  const list = normalizePortionList(f.portion_list);
  if (list.length) return list[0].grams;
  return 100;
}

/** 克数输入时的实时预览: = xxx kcal / 蛋白 xx g */
function calcPreview(food, grams) {
  const f = food || {};
  const kcal = nutrientFor(f.kcal_per_100g, grams);
  const protein = nutrientFor(f.protein_per_100g, grams);
  const kcalText = formatKcal(kcal);
  const proteinText = formatMacro(protein);
  return {
    kcal,
    kcalText,
    protein,
    proteinText,
    proteinDisplay: withUnit(proteinText, ' g'),
  };
}

// ────────────────────────────────────────────────
// 条目归一 + 整日汇总
// ────────────────────────────────────────────────

/** 后端 diet.list 的一条记录 → 归一结构(含各营养值/显示文本) */
function normalizeItem(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const grams = toNum(r.grams);
  const meal = MEAL_KEYS.includes(r.meal) ? r.meal : 'snack';
  const foodName = r.food_name || r.foodName || r.name || r.name_zh || '';
  const base = {
    ...r,
    id: r.id,
    food_name: foodName,
    grams,
    meal,
    source: r.source || 'search',
  };
  const values = {};
  const texts = {};
  NUTRIENTS.forEach((n) => {
    // 后端返回的条目值已经按显示精度取整, 直接用(字段为 null 就是缺数据 → null)
    values[n.key] = itemNutrient(base, n.key);
    texts[`${n.key}Text`] = n.decimals === 0
      ? formatKcal(values[n.key])
      : formatMacro(values[n.key]);
  });
  // 明细行只直接展示 kcal(以及餐次小计的蛋白); 缺数据标记看核心四项,
  // 不因为 sugar/sodium 这类允许缺失的项把整行都标成"缺数据"。
  const hasMissing = ['kcal', 'protein', 'fat', 'carb'].some((k) => values[k] === null);
  return {
    ...base,
    ...values,
    ...texts,
    gramsText: formatGrams(grams),
    hasMissing,
  };
}

/** 把后端 totals(字段名 kcal/protein_g/...) 转成页面展示结构 */
function buildTotalsView(rawTotals) {
  const t = readTotals(rawTotals);
  const pE = t.protein === null ? null : t.protein * 4;
  const cE = t.carb === null ? null : t.carb * 4;
  const fE = t.fat === null ? null : t.fat * 9;
  const energyTotal = (pE !== null && cE !== null && fE !== null) ? pE + cE + fE : null;
  const pct = (e) => {
    if (energyTotal === null || energyTotal <= 0 || e === null) return 0;
    return Math.round((e / energyTotal) * 100);
  };
  return {
    kcal: t.kcal,
    kcalText: formatKcal(t.kcal),
    protein: t.protein,
    proteinText: formatMacro(t.protein),
    proteinDisplay: withUnit(formatMacro(t.protein), 'g'),
    fat: t.fat,
    fatText: formatMacro(t.fat),
    fatDisplay: withUnit(formatMacro(t.fat), 'g'),
    carb: t.carb,
    carbText: formatMacro(t.carb),
    carbDisplay: withUnit(formatMacro(t.carb), 'g'),
    fiber: t.fiber,
    fiberText: formatMacro(t.fiber),
    sugar: t.sugar,
    sugarText: formatMacro(t.sugar),
    sodium: t.sodium,
    sodiumText: formatKcal(t.sodium),
    proteinPct: pct(pE),
    carbPct: pct(cE),
    fatPct: pct(fE),
  };
}

/**
 * 整日汇总(页面渲染的唯一入口) —— **按后端 diet.list 的实际返回结构**
 *
 * @param {object} res diet.list 响应体(或 result 包装里的 body)
 * @param {boolean} [isZh] 餐次文案语言
 */
function buildSummary(res, isZh) {
  const r = res && typeof res === 'object' ? res : {};
  const mealsObj = (r.meals && typeof r.meals === 'object') ? r.meals : {};

  // 四餐固定按 meals 里的四个 key 渲染(遍历 items 自己分餐是旧假设, 已弃用)
  const meals = MEALS.map((m) => {
    const rawMeal = (mealsObj[m.key] && typeof mealsObj[m.key] === 'object')
      ? mealsObj[m.key]
      : { items: [], totals: ZERO_TOTALS_RAW };
    const mealItemsRaw = Array.isArray(rawMeal.items) ? rawMeal.items : [];
    const mealItems = mealItemsRaw.map(normalizeItem);
    const rawMealTotals = (rawMeal.totals && typeof rawMeal.totals === 'object') ? rawMeal.totals : null;
    const hasTotalFields = !!rawMealTotals
      && NUTRIENTS.some((n) => Object.prototype.hasOwnProperty.call(rawMealTotals, n.listField));
    // 空餐 totals 全 0(没吃 ≠ 缺数据): 后端正常会给全 0 字段; 若文档示例里的 `{}`
    // 真的出现, 空餐也按全 0 处理, 不能显示成「—」
    const view = buildTotalsView(
      (!hasTotalFields && mealItems.length === 0) ? ZERO_TOTALS_RAW : (rawMealTotals || ZERO_TOTALS_RAW),
    );
    return {
      key: m.key,
      label: mealLabel(m.key, isZh),
      items: mealItems,
      // 小计全量字段(页面显示 kcal + 蛋白; 其余项供自检/扩展, 缺数据同样是「—」)
      totals: view,
      kcal: view.kcal,
      kcalText: view.kcalText,
      protein: view.protein,
      proteinText: view.proteinText,
      proteinDisplay: view.proteinDisplay,
    };
  });

  const allItems = meals.reduce((arr, m) => arr.concat(m.items), []);
  const totalsRaw = (r.totals && typeof r.totals === 'object') ? r.totals : ZERO_TOTALS_RAW;
  const totals = buildTotalsView(totalsRaw);

  // 训练消耗 / 场次: 用后端返回的 training_calories / training_sessions
  const burnNum = toNum(r.training_calories);
  const burn = burnNum === null ? 0 : burnNum;
  const sessionNum = toNum(r.training_sessions);
  const trainingSessions = sessionNum === null ? 0 : sessionNum;

  // 净热量: 直接用后端算好的 net_kcal(totals.kcal 为 null 时它也是 null)
  let netKcal;
  if (Object.prototype.hasOwnProperty.call(r, 'net_kcal')) {
    netKcal = toNum(r.net_kcal);
  } else {
    netKcal = totals.kcal === null ? null : totals.kcal - burn;
  }

  return {
    items: allItems,
    meals,
    totals: {
      ...totals,
      burn,
      burnText: formatKcal(burn),
      trainingSessions,
      burnDisplay: trainingSessions > 0
        ? `${formatKcal(burn)} kcal · ${trainingSessions} 场`
        : `${formatKcal(burn)} kcal`,
      netKcal,
      netText: formatKcal(netKcal),
      netNegative: netKcal !== null && netKcal < 0,
    },
  };
}

// ────────────────────────────────────────────────
// 错误分类(表未建专用提示)
// ────────────────────────────────────────────────

/**
 * 是否是「饮食功能尚未启用(数据表未创建)」这类业务错误。
 * 后端返回 400 { success:false, error:'饮食功能尚未启用（数据表未创建），请稍后再试' },
 * utils/api.js reject 出来的 Error.message 就是这句 error 文案。
 */
function isFeatureDisabledError(err) {
  const msg = typeof err === 'string' ? err : ((err && err.message) || '');
  return /尚未启用|数据表未创建|数据表尚未创建/.test(msg);
}

// ────────────────────────────────────────────────
// 最近常用(本地 storage 维护, 最多 10 条)
// ────────────────────────────────────────────────

function mergeRecent(list, food, max) {
  const limit = Number.isFinite(Number(max)) && Number(max) > 0 ? Number(max) : 10;
  const prev = Array.isArray(list) ? list.filter((f) => f && f.id != null) : [];
  if (!food || food.id == null) return prev.slice(0, limit);
  const slim = {
    id: food.id,
    name_zh: food.name_zh || food.name || '',
    name_en: food.name_en || '',
    kcal_per_100g: food.kcal_per_100g !== undefined ? food.kcal_per_100g : null,
    protein_per_100g: food.protein_per_100g !== undefined ? food.protein_per_100g : null,
    // 结构化份量原样存下(最近常用里的胶囊也要能直接用)
    portion_list: Array.isArray(food.portion_list) ? food.portion_list : null,
    default_portion_g: food.default_portion_g !== undefined ? food.default_portion_g : null,
  };
  return [slim, ...prev.filter((f) => String(f.id) !== String(food.id))].slice(0, limit);
}

module.exports = {
  DASH,
  MEALS,
  MEAL_KEYS,
  NUTRIENTS,
  isMissing,
  toNum,
  roundTo,
  groupThousands,
  formatKcal,
  formatMacro,
  formatGrams,
  localYmd,
  parseYmd,
  shiftDate,
  formatDateTitle,
  guessMeal,
  mealLabel,
  mealOptions,
  normalizePortionList,
  gramsFromPortion,
  nutrientFor,
  itemNutrient,
  mapFood,
  pickDefaultGrams,
  calcPreview,
  normalizeItem,
  buildTotalsView,
  buildSummary,
  isFeatureDisabledError,
  mergeRecent,
};
