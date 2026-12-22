// utils/diet.js —— 饮食记录纯函数层(餐次推断 / 克数换算 / NULL 口径 / 汇总)
//
// 为什么单独抽出来:
//   1) 「NULL 显示 — 而不是 0」「合计里遇到 NULL 就整体显示 —」「克数换算」
//      「按时间猜餐次」「份量胶囊解析」这些口径分支多, 混在页面里很难一眼看出对错;
//   2) node 自检脚本 tools/check-diet.js 可以直接 require 本文件跑断言,
//      不依赖小程序运行时。
//
// ⚠️ 这个文件**不能**在模块顶层碰 wx(getApp / getStorageSync 等),
//    自检脚本在 node 里 require 它。
//
// 口径(设计稿 docs/diet_design_20261221.md §2):
//   · 单条营养 = per_100g × grams / 100; per_100g 为 NULL → 结果为 NULL
//     (0 是"确实为 0", NULL 是"来源没这项数据", 两者绝不能混)。
//   · 餐次小计 / 日合计: 每条求和; **只要有一条缺数据, 合计就显示「—」**,
//     不把缺失当 0 加起来。
//   · 净热量 = 日摄入 kcal − 当日训练消耗。
//   · kcal 取整, 宏量营养素保留 1 位小数; 缺失一律显示 '—'。

const DASH = '—';

const MEALS = [
  { key: 'breakfast', labelZh: '早餐', labelEn: 'Breakfast' },
  { key: 'lunch', labelZh: '午餐', labelEn: 'Lunch' },
  { key: 'dinner', labelZh: '晚餐', labelEn: 'Dinner' },
  { key: 'snack', labelZh: '加餐', labelEn: 'Snack' },
];

const MEAL_KEYS = MEALS.map((m) => m.key);

/** 营养字段 → 每 100g 快照字段 + 显示精度 */
const NUTRIENTS = [
  { key: 'kcal', per100: 'kcal_per_100g', unit: 'kcal', decimals: 0 },
  { key: 'protein', per100: 'protein_per_100g', unit: 'g', decimals: 1 },
  { key: 'fat', per100: 'fat_per_100g', unit: 'g', decimals: 1 },
  { key: 'carb', per100: 'carb_per_100g', unit: 'g', decimals: 1 },
  { key: 'fiber', per100: 'fiber_per_100g', unit: 'g', decimals: 1 },
  { key: 'sugar', per100: 'sugar_per_100g', unit: 'g', decimals: 1 },
  { key: 'sodium', per100: 'sodium_mg_per_100g', unit: 'mg', decimals: 0 },
];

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

/** 按小数位取整(与后端 roundTo / 展示精度一致); NULL 透传 */
function roundTo(n, decimals) {
  if (n === null || n === undefined) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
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
  // 统一到 0–23(允许传入 24 → 0)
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
 * 解析 foods.portions: "个:50, 碗:130" → [{ unit:'个', grams:50 }, ...]
 * 支持中英文逗号/冒号与可选 g/克 后缀; 非法片段直接丢弃(不编造克数)。
 */
function parsePortions(str) {
  if (!str) return [];
  return String(str)
    .split(/[,，;；]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const m = /^(.+?)[:：]\s*([\d.]+)\s*(?:g|克)?$/i.exec(pair);
      if (!m) return null;
      const unit = m[1].trim();
      const grams = Number(m[2]);
      if (!unit || !Number.isFinite(grams) || grams <= 0) return null;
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
 * 单条营养 = per_100g × grams / 100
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
 * 一条记录的营养值
 * 优先按写入时的 per_100g 快照换算; 若后端只给了已算好的值(没有快照列),
 * 退到同名字段(kcal / protein / protein_g ...), 仍缺失 → null。
 */
function itemNutrient(item, key) {
  const meta = NUTRIENTS.find((n) => n.key === key);
  if (!meta || !item) return null;
  const grams = toNum(item.grams);
  const per100 = per100Field(item, meta.per100);
  if (per100 !== null) return nutrientFor(per100, grams);
  const directKey = meta.unit === 'g' ? [`${key}_g`, key] : [key, `${key}_mg`];
  for (const k of directKey) {
    if (item[k] !== undefined && !isMissing(item[k])) return toNum(item[k]);
  }
  return null;
}

/** 食物库条目 → 页面直接可用的展示结构 */
function mapFood(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const name = f.name_zh || f.name || f.name_en || '';
  const kcal100 = toNum(f.kcal_per_100g);
  const protein100 = toNum(f.protein_per_100g);
  const portions = parsePortions(f.portions);
  const defaultG = toNum(f.default_portion_g);
  let portionText;
  if (portions.length) {
    portionText = portions.map((p) => `${p.unit} ${formatGrams(p.grams)}g`).join(' · ');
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
    portionList: portions,
    portionText,
    defaultGrams: pickDefaultGrams(f),
  };
}

/** 不填克数时的默认份量: default_portion_g → 第一个 portion → 100g */
function pickDefaultGrams(food) {
  const f = food || {};
  const d = toNum(f.default_portion_g);
  if (d !== null && d > 0) return d;
  const list = parsePortions(f.portions);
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
// 条目归一 + 汇总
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
    // 单条先按显示精度取整(kcal/sodium 取整, 宏量 1 位小数)再参与求和 ——
    // 与后端 diet.service.ts 的 scale/sumOrNull 同口径, 保证界面「合计 = 各条之和」逐位对得上。
    values[n.key] = roundTo(itemNutrient(base, n.key), n.decimals);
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

/**
 * 一组条目的某项营养合计: 空组 = 0; 任一缺失 → null(不把缺失当 0)。
 * 若条目已归一(normalizeItem)则直接用其已取整的值求和, 不重复换算。
 */
function sumNutrient(items, key) {
  const list = items || [];
  if (!list.length) return 0;
  const meta = NUTRIENTS.find((n) => n.key === key);
  const decimals = meta ? meta.decimals : 1;
  const f = 10 ** decimals;
  let acc = 0;
  for (const item of list) {
    let v;
    if (item && item[key] !== undefined) {
      v = isMissing(item[key]) ? null : Number(item[key]);
    } else {
      v = itemNutrient(item, key);
    }
    if (v === null) return null;
    acc += Math.round(v * f);
  }
  return acc / f;
}

/**
 * 整日汇总(页面渲染的唯一入口)
 *
 * @param {Array} rawItems diet.list 返回的 items(已归一或原始行均可)
 * @param {number} burnKcal 当日训练消耗 kcal
 * @param {boolean} [isZh] 餐次文案语言
 */
function buildSummary(rawItems, burnKcal, isZh) {
  const list = (rawItems || []).map(normalizeItem);
  const burnNum = toNum(burnKcal);
  const burn = burnNum === null ? 0 : burnNum;

  const sums = {};
  NUTRIENTS.forEach((n) => { sums[n.key] = sumNutrient(list, n.key); });

  // 三条宏量营养的能量占比(无目标值时只展示构成比例; 缺数据不画条)
  const pE = sums.protein === null ? null : sums.protein * 4;
  const cE = sums.carb === null ? null : sums.carb * 4;
  const fE = sums.fat === null ? null : sums.fat * 9;
  const energyTotal = (pE !== null && cE !== null && fE !== null) ? pE + cE + fE : null;
  const pct = (e) => {
    if (energyTotal === null || energyTotal <= 0 || e === null) return 0;
    return Math.round((e / energyTotal) * 100);
  };

  const netKcal = sums.kcal === null ? null : sums.kcal - burn;
  const netText = formatKcal(netKcal);

  const meals = MEALS.map((m) => {
    const mealItems = list.filter((it) => it.meal === m.key);
    const mKcal = sumNutrient(mealItems, 'kcal');
    const mProtein = sumNutrient(mealItems, 'protein');
    return {
      key: m.key,
      label: mealLabel(m.key, isZh),
      items: mealItems,
      kcal: mKcal,
      kcalText: formatKcal(mKcal),
      protein: mProtein,
      proteinText: formatMacro(mProtein),
      proteinDisplay: withUnit(formatMacro(mProtein), 'g'),
    };
  });

  return {
    items: list,
    meals,
    totals: {
      kcal: sums.kcal,
      kcalText: formatKcal(sums.kcal),
      protein: sums.protein,
      proteinText: formatMacro(sums.protein),
      proteinDisplay: withUnit(formatMacro(sums.protein), 'g'),
      fat: sums.fat,
      fatText: formatMacro(sums.fat),
      fatDisplay: withUnit(formatMacro(sums.fat), 'g'),
      carb: sums.carb,
      carbText: formatMacro(sums.carb),
      carbDisplay: withUnit(formatMacro(sums.carb), 'g'),
      fiber: sums.fiber,
      sugar: sums.sugar,
      sodium: sums.sodium,
      proteinPct: pct(pE),
      carbPct: pct(cE),
      fatPct: pct(fE),
      burn,
      burnText: formatKcal(burn),
      netKcal,
      netText,
      netNegative: netKcal !== null && netKcal < 0,
    },
  };
}

// ────────────────────────────────────────────────
// 当日训练消耗
// ────────────────────────────────────────────────

const BURN_KEYS = [
  'burn_kcal', 'training_kcal', 'exercise_kcal', 'workout_kcal',
  'training_burn_kcal', 'burned_kcal',
  'trainingBurnKcal', 'burnKcal', 'trainingCalories', 'burnCalories',
  'training_calories', 'burn_calories', 'exercise_calories', 'burn',
];

/**
 * 从 diet.list 响应里找「当日训练消耗」字段。
 * 契约没钉死字段名 → 按已知别名在 totals 与顶层找; 找不到返回 null,
 * 调用方再用 session.list 兜底(不猜、不编造)。
 */
function extractBurnKcal(res) {
  if (!res || typeof res !== 'object') return null;
  const scopes = [res.totals, res];
  for (const scope of scopes) {
    if (!scope || typeof scope !== 'object') continue;
    for (const k of BURN_KEYS) {
      if (scope[k] !== undefined && !isMissing(scope[k])) return Number(scope[k]);
    }
  }
  return null;
}

/** 只汇总"已结束"的训练: 有 end_time 或 status=finished */
function sumFinishedSessionCalories(sessions) {
  const list = Array.isArray(sessions) ? sessions : [];
  return list.reduce((sum, s) => {
    if (!s) return sum;
    const finished = !!s.end_time || s.status === 'finished' || s.status === 'completed';
    if (!finished) return sum;
    const c = toNum(s.calories);
    return c === null ? sum : sum + c;
  }, 0);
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
    portions: food.portions !== undefined ? food.portions : null,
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
  groupThousands,
  formatKcal,
  formatMacro,
  formatGrams,
  roundTo,
  localYmd,
  parseYmd,
  shiftDate,
  formatDateTitle,
  guessMeal,
  mealLabel,
  mealOptions,
  parsePortions,
  gramsFromPortion,
  nutrientFor,
  itemNutrient,
  mapFood,
  pickDefaultGrams,
  calcPreview,
  normalizeItem,
  sumNutrient,
  buildSummary,
  extractBurnKcal,
  sumFinishedSessionCalories,
  mergeRecent,
};
