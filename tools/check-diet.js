#!/usr/bin/env node
/**
 * 「饮食」tab + 饮食记录页 —— 自检脚本
 *
 * 跑法:
 *   node tools/check-diet.js
 *
 * 校验的硬约束(按后端实际返回结构 gfit-backend/docs/diet_api_20261221.md):
 *   ① app.json 注册了 pages/diet/index; tabBar 顺序 = 训练/动作库/活动/「饮食」/统计/我的;
 *      custom-tabbar 的 tabs 顺序与 app.json 一致; 两张图标存在、81×81、颜色对、
 *      包围盒与其它 tab 图标同档、不是其它图标的复制品
 *   ② 餐次推断: 5–10 早餐 / 11–15 午餐 / 17–21 晚餐 / 其余加餐(逐小时断言)
 *   ③ 克数换算与 NULL 口径: per_100g × grams / 100(预览); 列表条目直接用后端
 *      kcal/protein_g/fat_g/carb_g/...; NULL 显示「—」; 0 是有效值;
 *      meals 按四个固定 key 渲染(不遍历 items 自己分餐); totals/net_kcal 取后端算好的值
 *   ④ 份量胶囊直接用 portion_list(不自己拆 portions 字符串) / 默认份量 / 实时 kcal 预览
 *   ⑤ 日期加减(本地时区, 跨月跨年) / 最近常用(去重、上限 10、保留 portion_list)
 *   ⑥ 错误分类:「饮食功能尚未启用（数据表未创建）」可识别; training_calories /
 *      training_sessions / net_kcal 直接取后端字段
 *   ⑦ 页面结构与关键交互: 5 个 diet.* 接口都接了; 防抖 250ms; 弹层走
 *      utils/window-metrics.js 统一胶囊避让口径; scroll-view; 相机入口置灰且只提示
 *      「拍照识别尚未开放，本期请用搜索添加食物」(不上传/不调接口/不写库);
 *      表未建错误态明确展示且与搜索空结果区分; 失败不清空已加载数据;
 *      行内改克数失焦保存; 删除二次确认
 *   ⑧ 本次提交没有碰 miniprogram/pages/index/(并行任务的未提交改动)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { measureIcon, decodePNG } = require('./measure-tab-icons.js');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const diet = require(path.join(MP, 'utils/diet.js'));

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log(`  ✅ ${name}${detail ? `  ${detail}` : ''}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ❌ ${name}${detail ? `  ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n── ${title} ──`);
}

function read(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return null;
  }
}

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

/** 统计 PNG 里非透明像素用到的颜色集合 */
function iconColors(file) {
  const img = decodePNG(file);
  const colors = new Set();
  let opaque = 0;
  for (let i = 0; i < img.w * img.h; i += 1) {
    const o = i * img.channels;
    const a = img.channels === 4 ? img.data[o + 3] : 255;
    if (a === 0) continue;
    opaque += 1;
    colors.add(`${img.data[o]},${img.data[o + 1]},${img.data[o + 2]}`);
  }
  return { colors: [...colors], opaque };
}

/** 造一条后端 diet.list 的 item(字段名与真实接口一致) */
function mkItem(over) {
  return {
    id: 1,
    log_date: '2026-12-21',
    meal: 'lunch',
    food_id: 1,
    food_name: '食物',
    grams: 100,
    source: 'search',
    kcal: 100,
    protein_g: 10.0,
    fat_g: 5.0,
    carb_g: 10.0,
    fiber_g: 1.0,
    sugar_g: 2.0,
    sodium_mg: 50,
    kcal_per_100g: 100,
    protein_per_100g: 10,
    fat_per_100g: 5,
    carb_per_100g: 10,
    fiber_per_100g: 1,
    sugar_per_100g: 2,
    sodium_mg_per_100g: 50,
    ...over,
  };
}

/** 造一份后端 diet.list 的完整响应 */
function mkList(over) {
  const zero = { kcal: 0, protein_g: 0, fat_g: 0, carb_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0 };
  const meals = {
    breakfast: { items: [], totals: { ...zero } },
    lunch: { items: [], totals: { ...zero } },
    dinner: { items: [], totals: { ...zero } },
    snack: { items: [], totals: { ...zero } },
  };
  if (over && over.meals) {
    Object.keys(over.meals).forEach((k) => { meals[k] = over.meals[k]; });
  }
  return {
    success: true,
    log_date: '2026-12-21',
    items: (over && over.items) || [],
    meals,
    totals: (over && over.totals) || { ...zero },
    training_calories: (over && over.training_calories) || 0,
    training_sessions: (over && over.training_sessions) || 0,
    net_kcal: over && over.net_kcal !== undefined ? over.net_kcal : 0,
  };
}

console.log('「饮食」tab + 饮食记录页 —— 自检');
console.log('='.repeat(64));

// ────────────────────────────────────────────────
section('① app.json / custom-tabbar / 图标');
{
  const appJson = JSON.parse(read(path.join(MP, 'app.json')) || '{}');
  const pages = appJson.pages || [];
  check('注册了 pages/diet/index', pages.includes('pages/diet/index'), pages.join(', '));

  const tb = appJson.tabBar || {};
  check('tabBar 仍是自定义(custom: true)', tb.custom === true, `custom=${tb.custom}`);
  const list = tb.list || [];
  const paths = list.map((x) => x.pagePath);
  const expect = [
    'pages/index/index',
    'pages/library/index',
    'pages/activity/index',
    'pages/diet/index',
    'pages/stats/index',
    'pages/profile/index',
  ];
  check(
    'tabBar.list 顺序 = 训练/动作库/活动/饮食/统计/我的',
    JSON.stringify(paths) === JSON.stringify(expect),
    paths.join(' → '),
  );
  const dietTab = list.find((x) => x.pagePath === 'pages/diet/index');
  check('饮食 tab 指向新图标', !!dietTab
    && dietTab.iconPath === 'images/icons/diet.png'
    && dietTab.selectedIconPath === 'images/icons/diet-active.png',
    dietTab && `${dietTab.iconPath} / ${dietTab.selectedIconPath}`);

  const tabSrc = read(path.join(MP, 'components/custom-tabbar/index.js')) || '';
  const ids = [...tabSrc.matchAll(/\{\s*id:\s*'([a-z]+)'/g)].map((m) => m[1]);
  check('custom-tabbar 的 tabs 顺序与 app.json 一致',
    JSON.stringify(ids) === JSON.stringify(['training', 'library', 'activity', 'diet', 'stats', 'profile']),
    ids.join(' → '));
  check('diet tab 中文文案是「饮食」',
    /id:\s*'diet'[^}]*labelZh:\s*'饮食'/.test(tabSrc));
  check('diet tab 指向 /pages/diet/index',
    /id:\s*'diet'[^}]*url:\s*'\/pages\/diet\/index'/.test(tabSrc));
  check('diet tab 图标路径正确',
    /id:\s*'diet'[^}]*icon:\s*'\/images\/icons\/diet\.png'/.test(tabSrc)
    && /id:\s*'diet'[^}]*iconActive:\s*'\/images\/icons\/diet-active\.png'/.test(tabSrc));

  const iconsDir = path.join(MP, 'images', 'icons');
  const normal = path.join(iconsDir, 'diet.png');
  const active = path.join(iconsDir, 'diet-active.png');
  check('diet.png 存在', fs.existsSync(normal));
  check('diet-active.png 存在', fs.existsSync(active));
  if (fs.existsSync(normal) && fs.existsSync(active)) {
    const mN = measureIcon(normal);
    const mA = measureIcon(active);
    const cN = iconColors(normal);
    const cA = iconColors(active);
    check('diet.png 是 81×81', mN.w === 81 && mN.h === 81, `${mN.w}×${mN.h}`);
    check('diet-active.png 是 81×81', mA.w === 81 && mA.h === 81, `${mA.w}×${mA.h}`);
    check('diet.png 颜色是 #52525b', cN.colors.join('|') === '82,82,91', cN.colors.join('|'));
    check('diet-active.png 颜色是 #ccf200', cA.colors.join('|') === '204,242,0', cA.colors.join('|'));
    check('diet.png 包围盒与其它 tab 同档(≥0.85 画布)', mN.ratioW >= 0.85 && mN.ratioH >= 0.85,
      `${mN.bbox.w}×${mN.bbox.h} (${mN.ratioW}/${mN.ratioH})`);
    check('diet-active.png 包围盒与其它 tab 同档(≥0.85 画布)', mA.ratioW >= 0.85 && mA.ratioH >= 0.85,
      `${mA.bbox.w}×${mA.bbox.h} (${mA.ratioW}/${mA.ratioH})`);
    check('diet.png 墨量与其它 tab 同档(≥1500)', mN.ink >= 1500, `ink=${mN.ink}`);

    const files = fs.readdirSync(iconsDir).filter((f) => f.endsWith('.png') && !f.startsWith('.'));
    const hashOf = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(iconsDir, f))).digest('hex');
    const hN = hashOf('diet.png');
    const hA = hashOf('diet-active.png');
    check('diet.png 不是其它图标的复制品',
      files.filter((f) => f !== 'diet.png' && hashOf(f) === hN).length === 0);
    check('diet-active.png 不是其它图标的复制品',
      files.filter((f) => f !== 'diet-active.png' && hashOf(f) === hA).length === 0);
    check('普通态与选中态不是同一份文件', hN !== hA);
  }
}

// ────────────────────────────────────────────────
section('② 餐次推断(按当前时间猜, 可改)');
{
  const expected = (h) => {
    if (h >= 5 && h <= 10) return 'breakfast';
    if (h >= 11 && h <= 15) return 'lunch';
    if (h >= 17 && h <= 21) return 'dinner';
    return 'snack';
  };
  const bad = [];
  for (let h = 0; h < 24; h += 1) {
    if (diet.guessMeal(h) !== expected(h)) bad.push(`${h}→${diet.guessMeal(h)}`);
  }
  check('0–23 每个小时都符合口径(5–10 早/11–15 午/17–21 晚/其余加餐)', bad.length === 0, bad.join(', '));
  check('5 点 = 早餐', diet.guessMeal(5) === 'breakfast');
  check('10 点 = 早餐', diet.guessMeal(10) === 'breakfast');
  check('11 点 = 午餐', diet.guessMeal(11) === 'lunch');
  check('15 点 = 午餐', diet.guessMeal(15) === 'lunch');
  check('16 点 = 加餐(边界: 不属于午/晚)', diet.guessMeal(16) === 'snack');
  check('17 点 = 晚餐', diet.guessMeal(17) === 'dinner');
  check('21 点 = 晚餐', diet.guessMeal(21) === 'dinner');
  check('22 点 = 加餐', diet.guessMeal(22) === 'snack');
  check('凌晨 4 点 = 加餐', diet.guessMeal(4) === 'snack');
  const d = new Date(2026, 11, 21, 8, 30);
  check('传 Date 对象也能猜(8:30 → 早餐)', diet.guessMeal(d) === 'breakfast');
  check('四个餐次选项齐全', JSON.stringify(diet.mealOptions(true).map((m) => m.key))
    === JSON.stringify(['breakfast', 'lunch', 'dinner', 'snack']));
  check('餐次中文名正确',
    diet.mealLabel('breakfast', true) === '早餐' && diet.mealLabel('snack', true) === '加餐');
}

// ────────────────────────────────────────────────
section('③ 克数换算 / NULL 口径 / 按后端实际结构汇总');
{
  check('per_100g × grams / 100: 红薯 86kcal/100g × 200g = 172', near(diet.nutrientFor(86, 200), 172));
  check('字符串数字也能换算(86.5 × 100g → 86.5)', near(diet.nutrientFor('86.5', 100), 86.5));
  check('per_100g 为 NULL → null(不当 0)', diet.nutrientFor(null, 200) === null);
  check('grams 为 NULL → null', diet.nutrientFor(86, null) === null);
  check('per_100g 是真 0 → 0(不是缺失)', diet.nutrientFor(0, 200) === 0);
  check('空串按缺失处理', diet.nutrientFor('', 200) === null);

  check('formatKcal(NULL) → 「—」', diet.formatKcal(null) === '—');
  check('formatKcal(0) → 「0」', diet.formatKcal(0) === '0');
  check('formatKcal 取整 + 千分位(1240 → 1,240)', diet.formatKcal(1240) === '1,240');
  check('formatMacro(NULL) → 「—」', diet.formatMacro(null) === '—');
  check('formatMacro(0) → 「0.0」(真 0 不被吞)', diet.formatMacro(0) === '0.0');
  check('formatMacro 保留 1 位小数', diet.formatMacro(12.345) === '12.3');

  // 设计稿验收 1: 200g 红薯(86kcal/100g) 加到午餐 → 午餐小计 172, net_kcal = -448
  const hongshu = mkItem({
    id: 1, meal: 'lunch', food_name: '红薯', grams: 200,
    kcal: 172, protein_g: 3.2, fat_g: 0.4, carb_g: 40.2,
    fiber_g: 6.0, sugar_g: 8.4, sodium_mg: 56,
    kcal_per_100g: 86, protein_per_100g: 1.6, fat_per_100g: 0.2, carb_per_100g: 20.1,
    fiber_per_100g: 3, sugar_per_100g: 4.2, sodium_mg_per_100g: 28,
  });
  const hongshuTotals = {
    kcal: 172, protein_g: 3.2, fat_g: 0.4, carb_g: 40.2, fiber_g: 6.0, sugar_g: 8.4, sodium_mg: 56,
  };
  const s1 = diet.buildSummary(mkList({
    meals: { lunch: { items: [hongshu], totals: hongshuTotals } },
    totals: hongshuTotals,
    training_calories: 620,
    training_sessions: 1,
    net_kcal: -448,
  }), true);
  const lunch1 = s1.meals.find((m) => m.key === 'lunch');
  check('200g 红薯(86kcal/100g) → 午餐小计 172 kcal', lunch1.kcalText === '172', lunch1.kcalText);
  check('200g 红薯 → 蛋白 3.2g', s1.totals.proteinDisplay === '3.2g', s1.totals.proteinDisplay);
  check('净热量直接用后端 net_kcal(-448)', s1.totals.netText === '-448', s1.totals.netText);
  check('净热量为负 → netText 带负号且 netNegative=true', s1.totals.netNegative === true);
  check('训练消耗用 training_calories(620)', s1.totals.burnText === '620', s1.totals.burnText);
  check('训练场次用 training_sessions(1 场)', s1.totals.trainingSessions === 1
    && s1.totals.burnDisplay === '620 kcal · 1 场', s1.totals.burnDisplay);
  check('其它餐次为空 → 后端空餐 totals 全 0 显示 0(不是「—」)',
    s1.meals.find((m) => m.key === 'breakfast').kcalText === '0'
    && s1.meals.find((m) => m.key === 'snack').proteinDisplay === '0.0g');
  // 文档示例里空餐 totals 写成 {}: 空餐也应按全 0 显示, 不能变成「—」
  const sEmptyObj = diet.buildSummary({
    success: true,
    meals: { breakfast: { items: [], totals: {} }, lunch: { items: [], totals: {} }, dinner: { items: [], totals: {} }, snack: { items: [], totals: {} } },
    totals: { kcal: 0, protein_g: 0, fat_g: 0, carb_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0 },
    training_calories: 0, training_sessions: 0, net_kcal: 0,
  }, true);
  check('空餐 totals 为 {} 时按全 0 显示(不误报「—」)',
    sEmptyObj.meals.find((m) => m.key === 'lunch').kcalText === '0'
    && sEmptyObj.meals.find((m) => m.key === 'lunch').proteinDisplay === '0.0g');

  // 四餐固定按 meals 的四个 key 渲染(顶层 items 故意给空, 证明不靠遍历 items 分餐)
  const b1 = mkItem({ id: 11, meal: 'breakfast', food_name: '鸡蛋', grams: 100, kcal: 143, protein_g: 12.6, fat_g: 9.5, carb_g: 1.1, fiber_g: 0, sugar_g: 0.4, sodium_mg: 142 });
  const b2 = mkItem({ id: 12, meal: 'breakfast', food_name: '牛奶', grams: 250, kcal: 135, protein_g: 7.5, fat_g: 8.0, carb_g: 8.5, fiber_g: 0, sugar_g: 8.5, sodium_mg: 108 });
  const l1 = mkItem({ id: 13, meal: 'lunch', food_name: '红薯', grams: 200, kcal: 172, protein_g: 3.2, fat_g: 0.4, carb_g: 40.2, fiber_g: 6.0, sugar_g: 8.4, sodium_mg: 56 });
  const d1 = mkItem({ id: 14, meal: 'dinner', food_name: '鸡胸肉', grams: 150, kcal: 200, protein_g: 36.9, fat_g: 3.8, carb_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 110 });
  const meals4Totals = {
    breakfast: { kcal: 278, protein_g: 20.1, fat_g: 17.5, carb_g: 9.6, fiber_g: 0, sugar_g: 8.9, sodium_mg: 250 },
    lunch: { kcal: 172, protein_g: 3.2, fat_g: 0.4, carb_g: 40.2, fiber_g: 6.0, sugar_g: 8.4, sodium_mg: 56 },
    dinner: { kcal: 200, protein_g: 36.9, fat_g: 3.8, carb_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 110 },
    snack: { kcal: 0, protein_g: 0, fat_g: 0, carb_g: 0, fiber_g: 0, sugar_g: 0, sodium_mg: 0 },
  };
  const total4 = { kcal: 650, protein_g: 60.2, fat_g: 21.7, carb_g: 49.8, fiber_g: 6.0, sugar_g: 17.3, sodium_mg: 416 };
  const s2 = diet.buildSummary(mkList({
    items: [],
    meals: {
      breakfast: { items: [b1, b2], totals: meals4Totals.breakfast },
      lunch: { items: [l1], totals: meals4Totals.lunch },
      dinner: { items: [d1], totals: meals4Totals.dinner },
      snack: { items: [], totals: meals4Totals.snack },
    },
    totals: total4,
    training_calories: 300,
    training_sessions: 2,
    net_kcal: 350,
  }), true);
  check('四餐按 meals 的四个固定 key 渲染(不遍历顶层 items)',
    s2.meals.length === 4
    && s2.meals.map((m) => m.key).join(',') === 'breakfast,lunch,dinner,snack');
  check('各餐条目数来自 meals[key].items',
    s2.meals.find((m) => m.key === 'breakfast').items.length === 2
    && s2.meals.find((m) => m.key === 'lunch').items.length === 1
    && s2.meals.find((m) => m.key === 'dinner').items.length === 1
    && s2.meals.find((m) => m.key === 'snack').items.length === 0);
  check('各餐小计直接用 meals[key].totals',
    s2.meals.find((m) => m.key === 'breakfast').kcalText === '278'
    && s2.meals.find((m) => m.key === 'breakfast').proteinDisplay === '20.1g');
  check('日合计直接用 totals(650)', s2.totals.kcalText === '650', s2.totals.kcalText);
  check('净热量直接用 net_kcal(350)', s2.totals.netText === '350', s2.totals.netText);
  check('训练消耗/场次来自 training_calories(300) / training_sessions(2)',
    s2.totals.burnText === '300' && s2.totals.trainingSessions === 2);

  // 条目营养值直接用后端 kcal/protein_g/... 而不是拿快照重算
  const backendFieldWang = mkItem({
    id: 20, meal: 'lunch', food_name: '字段优先', grams: 100,
    kcal: 999, protein_g: 88.8, fat_g: 7.7, carb_g: 6.6,
    kcal_per_100g: 1, protein_per_100g: 1, fat_per_100g: 1, carb_per_100g: 1,
  });
  const sField = diet.buildSummary(mkList({
    meals: { lunch: { items: [backendFieldWang], totals: { kcal: 999, protein_g: 88.8, fat_g: 7.7, carb_g: 6.6, fiber_g: 0, sugar_g: 0, sodium_mg: 0 } } },
    totals: { kcal: 999, protein_g: 88.8, fat_g: 7.7, carb_g: 6.6, fiber_g: 0, sugar_g: 0, sodium_mg: 0 },
    net_kcal: 999,
  }), true);
  const wangItem = sField.meals.find((m) => m.key === 'lunch').items[0];
  check('条目营养值直接用后端字段 kcal/protein_g/...', wangItem.kcal === 999 && wangItem.protein === 88.8
    && wangItem.kcalText === '999' && wangItem.proteinText === '88.8');

  // NULL 口径: 后端字段为 null 时绝不回退成快照/0
  const nullItem = mkItem({
    id: 21, meal: 'breakfast', food_name: '缺脂肪', grams: 100,
    kcal: 100, protein_g: 10, fat_g: null, carb_g: 10, fiber_g: 1, sugar_g: null, sodium_mg: 20,
    kcal_per_100g: 100, protein_per_100g: 10, fat_per_100g: 5, carb_per_100g: 10,
  });
  const goodItem = mkItem({
    id: 22, meal: 'breakfast', food_name: '有数据', grams: 100,
    kcal: 50, protein_g: 5, fat_g: 2, carb_g: 5, fiber_g: null, sugar_g: null, sodium_mg: null,
  });
  const nullRes = mkList({
    meals: {
      breakfast: {
        items: [nullItem, goodItem],
        totals: { kcal: 150, protein_g: 15, fat_g: null, carb_g: 15, fiber_g: null, sugar_g: null, sodium_mg: null },
      },
    },
    totals: { kcal: 150, protein_g: 15, fat_g: null, carb_g: 15, fiber_g: null, sugar_g: null, sodium_mg: null },
    net_kcal: 150,
  });
  const s3 = diet.buildSummary(nullRes, true);
  const badItem = s3.meals.find((m) => m.key === 'breakfast').items.find((it) => it.id === 21);
  const okItem = s3.items.find((it) => it.id === 22);
  check('条目缺数据(fat_g=null) → fat=null 且显示「—」(不回退快照)',
    badItem.fat === null && badItem.fatText === '—');
  check('条目缺数据 → hasMissing=true', badItem.hasMissing === true);
  check('核心四项都有数据(sugar/sodium 可缺) → hasMissing=false', okItem.hasMissing === false);
  check('合计遇到 NULL → 脂肪合计「—」(后端 null 不按 0 加)',
    s3.totals.fat === null && s3.totals.fatText === '—');
  check('餐次小计遇到 NULL → 脂肪小计「—」',
    s3.meals.find((m) => m.key === 'breakfast').totals.fatText === '—');
  check('未缺数据的项目仍正常显示(蛋白 15.0g)', s3.totals.proteinText === '15.0', s3.totals.proteinText);

  // totals.kcal 为 null → net_kcal 也是 null → 净热量显示「—」
  const sNullKcal = diet.buildSummary(mkList({
    totals: { kcal: null, protein_g: null, fat_g: null, carb_g: null, fiber_g: null, sugar_g: null, sodium_mg: null },
    net_kcal: null,
  }), true);
  check('totals.kcal 为 null → 摄入「—」、净热量「—」且不标负值',
    sNullKcal.totals.kcalText === '—' && sNullKcal.totals.netText === '—'
    && sNullKcal.totals.netNegative === false);
  const sNetZero = diet.buildSummary(mkList({
    totals: { kcal: 100, protein_g: 10, fat_g: 5, carb_g: 10, fiber_g: 1, sugar_g: 1, sodium_mg: 10 },
    training_calories: 100, training_sessions: 1, net_kcal: 0,
  }), true);
  check('net_kcal=0 时显示 0(不被当缺失)', sNetZero.totals.netText === '0' && sNetZero.totals.netNegative === false);

  // 无训练消耗时显示 0 kcal(不拼「0 场」)
  const sNoBurn = diet.buildSummary(mkList({ training_calories: 0, training_sessions: 0, net_kcal: 0 }), true);
  check('无训练场次时 burnDisplay 只显示 0 kcal', sNoBurn.totals.burnDisplay === '0 kcal', sNoBurn.totals.burnDisplay);

  check('汇总输出包含 Hero 所需字段(netText / kcalText / burnDisplay / proteinDisplay / carbDisplay / fatDisplay)',
    ['netText', 'kcalText', 'burnDisplay', 'proteinDisplay', 'carbDisplay', 'fatDisplay'].every((k) => k in s1.totals));
}

// ────────────────────────────────────────────────
section('④ 份量胶囊直接用 portion_list / 默认克数 / 实时预览');
{
  const pl = diet.normalizePortionList([{ unit: '个', grams: 50 }, { unit: '碗', grams: 130 }]);
  check('portion_list 结构化直接使用 → 2 个份量', pl.length === 2
    && pl[0].unit === '个' && pl[0].grams === 50
    && pl[1].unit === '碗' && pl[1].grams === 130, JSON.stringify(pl));
  check('非法项直接丢弃(不编造克数)', diet.normalizePortionList([
    { unit: '约一碗', grams: 'abc' }, { unit: '个', grams: 50 }, { unit: '', grams: 80 }, { unit: '拳', grams: -1 },
  ]).length === 1);
  check('空值 → 空数组', diet.normalizePortionList(null).length === 0 && diet.normalizePortionList(undefined).length === 0);

  check('份数 × 单位克数: 4 个 × 50g = 200g', diet.gramsFromPortion({ unit: '个', grams: 50 }, 4) === 200);
  check('1 份默认 = 单位克数', diet.gramsFromPortion({ unit: '个', grams: 50 }) === 50);
  check('份数 0/负数 → null', diet.gramsFromPortion({ unit: '个', grams: 50 }, 0) === null);

  check('默认克数优先 default_portion_g', diet.pickDefaultGrams({
    default_portion_g: 150, portion_list: [{ unit: '个', grams: 50 }],
  }) === 150);
  check('没有 default_portion_g 时取 portion_list 第一项', diet.pickDefaultGrams({
    portion_list: [{ unit: '个', grams: 50 }, { unit: '碗', grams: 130 }],
  }) === 50);
  check('都没有时兜底 100g', diet.pickDefaultGrams({}) === 100);
  check('只有 portions 原始字符串时**不自己拆**(没有 portion_list → 兜底 100g)', diet.pickDefaultGrams({
    portions: '个:50, 碗:130',
  }) === 100);

  const food = { kcal_per_100g: 86, protein_per_100g: 1.6 };
  const pv = diet.calcPreview(food, 200);
  check('预览: 200g 红薯 → 172 kcal / 蛋白 3.2 g',
    pv.kcalText === '172' && pv.proteinText === '3.2' && pv.proteinDisplay === '3.2 g',
    `${pv.kcalText} / ${pv.proteinDisplay}`);
  check('预览遇到 NULL → 「—」', diet.calcPreview({ kcal_per_100g: null, protein_per_100g: null }, 100).kcalText === '—');
  check('克数为空 → 预览「—」(不显示 0)',
    diet.calcPreview(food, null).kcalText === '—' && diet.calcPreview(food, null).proteinText === '—');

  // 食物库条目 → 搜索结果行展示字段(用后端真实字段名)
  const mapped = diet.mapFood({
    id: 9, name_zh: '鸡蛋', kcal_per_100g: 143, protein_per_100g: 12.6,
    portions: '个:50', portion_list: [{ unit: '个', grams: 50 }], default_portion_g: 50,
  });
  check('搜索结果行: 名称 / 每100g kcal / 常用份量',
    mapped.name === '鸡蛋' && mapped.kcal100Text === '143' && mapped.portionText === '个 50g',
    `${mapped.name} / ${mapped.kcal100Text} / ${mapped.portionText}`);
  check('搜索结果行份量胶囊直接取 portion_list',
    mapped.portionList.length === 1 && mapped.portionList[0].unit === '个' && mapped.portionList[0].grams === 50);
  const mappedNoList = diet.mapFood({ id: 10, name_zh: '未知', kcal_per_100g: null, portions: '个:50' });
  check('结果 kcal 为 NULL → 「—」', mappedNoList.kcal100Text === '—');
  check('没有 portion_list 时不拆 portions 字符串(portionList 为空)',
    mappedNoList.portionList.length === 0 && mappedNoList.portionText === '按克数填写');
}

// ────────────────────────────────────────────────
section('⑤ 日期切换 / 最近常用');
{
  check('本地时区 YYYY-MM-DD', diet.localYmd(new Date(2026, 11, 21, 23, 59)) === '2026-12-21');
  check('跨月: 12-31 +1 → 01-01', diet.shiftDate('2026-12-31', 1) === '2027-01-01');
  check('跨月: 03-01 −1 → 02-28', diet.shiftDate('2026-03-01', -1) === '2026-02-28');
  check('跨年: 01-01 −1 → 12-31', diet.shiftDate('2027-01-01', -1) === '2026-12-31');
  check('日期标题: 中文 12月21日 周一', diet.formatDateTitle('2026-12-21', true) === '12月21日 周一',
    diet.formatDateTitle('2026-12-21', true));
  check('非法日期字符串原样返回', diet.formatDateTitle('bad', true) === 'bad');

  let recent = [];
  for (let i = 1; i <= 12; i += 1) {
    recent = diet.mergeRecent(recent, { id: i, name_zh: `食物${i}`, kcal_per_100g: 100 }, 10);
  }
  check('最近常用上限 10 条', recent.length === 10, `${recent.length}`);
  check('最近常用是最近加入的在前', recent[0].id === 12 && recent[9].id === 3);
  const dedup = diet.mergeRecent(recent, {
    id: 5, name_zh: '食物5', kcal_per_100g: 100, portion_list: [{ unit: '个', grams: 50 }],
  }, 10);
  check('再次添加已存在的食物 → 去重并提到最前', dedup.length === 10 && dedup[0].id === 5
    && dedup.filter((f) => f.id === 5).length === 1);
  check('最近常用保留结构化 portion_list(重开弹层胶囊仍在)',
    Array.isArray(dedup[0].portion_list) && dedup[0].portion_list[0].grams === 50);
}

// ────────────────────────────────────────────────
section('⑥ 表未建错误识别 / 后端训练消耗与净热量字段');
{
  check('识别「饮食功能尚未启用（数据表未创建）」错误',
    diet.isFeatureDisabledError(new Error('饮食功能尚未启用（数据表未创建），请稍后再试')) === true);
  check('识别 400 文案变体(数据表尚未创建)', diet.isFeatureDisabledError(new Error('数据表尚未创建')) === true);
  check('普通网络错误不被误判为表未建',
    diet.isFeatureDisabledError(new Error('request failed')) === false
    && diet.isFeatureDisabledError(new Error('network error')) === false);

  // 后端字段名核对: training_calories / training_sessions / net_kcal
  const s = diet.buildSummary(mkList({
    totals: { kcal: 500, protein_g: 20, fat_g: 10, carb_g: 60, fiber_g: 5, sugar_g: 10, sodium_mg: 300 },
    training_calories: 320, training_sessions: 2, net_kcal: 180,
  }), true);
  check('消耗取 training_calories(320)', s.totals.burn === 320 && s.totals.burnText === '320');
  check('场次取 training_sessions(2)', s.totals.trainingSessions === 2);
  check('净热量取 net_kcal(180)', s.totals.netKcal === 180 && s.totals.netText === '180');
  check('负净热量标记 netNegative(net_kcal=-40)',
    diet.buildSummary(mkList({
      totals: { kcal: 100, protein_g: 1, fat_g: 1, carb_g: 1, fiber_g: 0, sugar_g: 0, sodium_mg: 0 },
      training_calories: 140, training_sessions: 1, net_kcal: -40,
    }), true).totals.netNegative === true);
}

// ────────────────────────────────────────────────
section('⑦ 页面结构与关键交互');
{
  const pageDir = path.join(MP, 'pages', 'diet');
  const js = read(path.join(pageDir, 'index.js')) || '';
  const wxml = read(path.join(pageDir, 'index.wxml')) || '';
  const wxss = read(path.join(pageDir, 'index.wxss')) || '';
  const json = read(path.join(pageDir, 'index.json')) || '';

  check('pages/diet/index.{js,wxml,wxss,json} 齐全',
    ['index.js', 'index.wxml', 'index.wxss', 'index.json']
      .every((f) => fs.existsSync(path.join(pageDir, f))));
  check('页面注册 appbar + custom-tabbar', json.includes('/components/appbar/index')
    && json.includes('/components/custom-tabbar/index'));
  check('tabbar 高亮 active="diet"', /<custom-tabbar[^>]*active="diet"/.test(wxml));

  // 5 个 diet.* 接口
  for (const action of ['diet.foodSearch', 'diet.add', 'diet.list', 'diet.update', 'diet.delete']) {
    check(`调用了 api.call('${action}')`, js.includes(`api.call('${action}'`));
  }
  check('页面只走 utils/api.js(不直接 wx.request)', !/wx\.request\s*\(/.test(js));
  check('消耗/场次不用 session.list 兜底(直接用后端 training_calories/training_sessions)',
    !js.includes("'session.list'"));

  // 按真实返回结构渲染
  check('diet.list 响应整体交给 buildSummary(按 meals 四个 key + totals)',
    /diet\.buildSummary\(body, isZh\)/.test(js));
  check('utils 按 meals 的四个固定 key 渲染(读 r.meals / mealsObj[m.key])',
    /r\.meals/.test(read(path.join(MP, 'utils/diet.js')) || '') && /mealsObj\[m\.key\]/.test(read(path.join(MP, 'utils/diet.js')) || ''));
  check('utils 条目字段用后端 kcal / protein_g / ...', (() => {
    const src = read(path.join(MP, 'utils/diet.js')) || '';
    return /listField:\s*'kcal'/.test(src) && /listField:\s*'protein_g'/.test(src)
      && /listField:\s*'fat_g'/.test(src) && /listField:\s*'carb_g'/.test(src);
  })());

  // 搜索防抖 250ms
  check('搜索防抖 250ms', /SEARCH_DEBOUNCE_MS\s*=\s*250/.test(js)
    && /setTimeout\(\s*\(\)\s*=>\s*\{[\s\S]{0,120}_runSearch\(query\)[\s\S]{0,20}\},\s*SEARCH_DEBOUNCE_MS\s*\)/.test(js));
  check('空输入展示最近常用(本地 storage)', js.includes('diet_recent_foods_v1')
    && js.includes('wx.getStorageSync(RECENT_KEY)') && js.includes('wx.setStorageSync(RECENT_KEY'));
  check('搜索空结果给出「没找到」文案', wxml.includes('没找到「{{searchQuery}}」'));
  check('搜索空结果与表未建分开提示(非错误时才有「没找到」; 表未建显示后端文案)',
    /!searching && !searchError && searchResults\.length === 0[\s\S]{0,300}没找到/.test(wxml)
    && /searchErrorKind === 'disabled' \? searchErrorText/.test(wxml)
    && wxml.includes('食物库正在补充中'));
  check('「添加自定义食物」入口做成灰置(即将上线)', /custom-food-disabled[\s\S]{0,200}添加自定义食物/.test(wxml));

  // 录入三步: 默认份量 + 份量胶囊 + 实时 kcal
  check('选中后默认克数取 default_portion_g', js.includes('diet.pickDefaultGrams(food)'));
  check('份量胶囊直接用 food.portionList(不再自己拆 portions 字符串)',
    js.includes('food.portionList') && !js.includes('diet.parsePortions') && !/food\.portions/.test(js));
  check('输入时实时显示 kcal / 蛋白', js.includes('diet.calcPreview(') && wxml.includes('= {{preview.kcalText}} kcal / 蛋白 {{preview.proteinDisplay}}'));
  check('弹层顶部有 4 个餐次切换', wxml.includes('meal-switch') && js.includes('diet.mealOptions('));
  check('悬浮「+」按当前时间猜餐次', js.includes('diet.guessMeal(new Date())'));
  check('添加成功后弹层保持打开(不调 onCloseSheet), 回搜索步', /diet\.add[\s\S]{0,1200}?\.\.\.this\._resetPickingState\(\)[\s\S]{0,800}?await this\.loadDay\(\)/.test(js));
  check('「完成」关闭弹层', wxml.includes('sheet-done') && /bindtap="onCloseSheet">完成</.test(wxml));

  // 行内编辑 + 删除
  check('点克数进入行内编辑(输入框)', wxml.includes('editingId === entry.id') && wxml.includes('entry-grams-input'));
  check('失焦保存 diet.update(220ms 延时)', /EDIT_BLUR_DELAY_MS\s*=\s*220/.test(js)
    && /onEditBlur[\s\S]{0,300}_commitEdit\(\)/.test(js)
    && /diet\.update'[\s\S]{0,60}grams/.test(js));
  check('删除二次确认(wx.showModal)', /wx\.showModal\([\s\S]{0,240}confirmText:\s*'删除'/.test(js));
  check('删除走 diet.delete', js.includes("api.call('diet.delete'"));

  // 弹层几何: 统一胶囊口径
  check('弹层用 utils/window-metrics.js 统一胶囊避让', /require\('\.\.\/\.\.\/utils\/window-metrics\.js'\)/.test(js)
    && js.includes('getCapsuleTopInset()') && js.includes('sheetStyle'));
  check('WXML 把让位高度内联给弹层', /class="diet-sheet[^"]*"[^>]*style="\{\{sheetStyle\}\}"/.test(wxml));
  check('弹层 CSS 没有写死 top 常量(由内联 style 给)', !/\.diet-sheet-mask\s*\{[^}]*\btop\s*:/.test(wxss));
  check('弹层列表用 scroll-view(键盘弹起仍可滚)', /<scroll-view[^>]*class="sheet-scroll"[^>]*scroll-y/.test(wxml));
  check('scroll-view 在 flex 里高度可收缩(flex:1 + height:0 + min-height:0)',
    /\.sheet-scroll\s*\{[^}]*flex:\s*1/.test(wxss) && /\.sheet-scroll\s*\{[^}]*min-height:\s*0/.test(wxss));

  // 表未建专用错误态 + 失败保留已加载数据
  check('页面识别表未建错误(diet.isFeatureDisabledError)',
    /diet\.isFeatureDisabledError\(err\)/.test(js)
    && /errorKind:\s*disabled\s*\?\s*'disabled'\s*:\s*'generic'/.test(js)
    && /searchErrorKind:\s*disabled\s*\?\s*'disabled'\s*:\s*'generic'/.test(js));
  check('首次表未建: 明确提示「饮食功能尚未启用」+ 后端原文(不是空态)',
    wxml.includes("errorKind === 'disabled' ? '饮食功能尚未启用'")
    && wxml.includes("errorKind === 'disabled' ? loadErrorText")
    && wxml.includes('bindtap="onRetry"'));
  check('已有数据时遇到表未建: 顶部条显示后端原文且不清空数据',
    /loadError && loaded[\s\S]{0,400}errorKind === 'disabled' \? loadErrorText/.test(wxml));
  check('loadDay 失败保留现有数据(不清空 meals/totals)',
    /loadDay failed[\s\S]{0,700}loadError: true/.test(js)
    && !/setData\(\s*\{[^}]*items:\s*\[\]/.test(js) && !/setData\(\s*\{[^}]*meals:\s*\[\]/.test(js)
    && !/loadError:\s*true,\s*loaded:\s*false/.test(js));
  check('搜索失败保留已有结果并提示可重试', /foodSearch failed[\s\S]{0,600}searchError: true/.test(js));
  check('首次加载失败有明确错误态 + 重试(不用假数据)', wxml.includes('饮食数据加载失败') && wxml.includes('bindtap="onRetry"'));

  // 拍照识别只做界面展示
  check('相机入口置灰(disabled)', /camera-entry[^"]*disabled/.test(wxml) && /camera-entry\.is-disabled/.test(wxss));
  check('点相机只提示与后端一致的文案(不调接口/不写库)',
    /onCameraTap\(\)\s*\{\s*wx\.showToast\(\{\s*title:\s*'拍照识别尚未开放，本期请用搜索添加食物'/.test(js));
  check('不接拍照功能(不上传/不选图/不调 photoAnalyze)',
    !/chooseImage|chooseMedia|uploadFile|photoAnalyze/.test(js));

  // 主题沿用现有
  check('主题沿用 theme-day / theme-night 与 --primary',
    wxss.includes('.page.theme-day') && wxss.includes('.page.theme-night') && wxss.includes('--primary'));
  check('净热量为负用警示色(--red 现有变量)', /\.hero-number\.is-negative\s+\.hero-num-text\s*\{[^}]*var\(--red\)/.test(wxss));

  // 页面区块顺序: 日期条 → Hero → 宏量 → 四餐 → FAB
  const iDate = wxml.indexOf('class="date-bar"');
  const iHero = wxml.indexOf('class="hero-card"');
  const iMacro = wxml.indexOf('class="macro-row"');
  const iMeal = wxml.indexOf('class="meal-card"');
  const iFab = wxml.indexOf('class="diet-fab"');
  check('页面自上而下: 日期条 → Hero → 宏量三条 → 四餐卡片 → 悬浮「+」',
    iDate >= 0 && iHero > iDate && iMacro > iHero && iMeal > iMacro && iFab > iMeal,
    `${iDate}/${iHero}/${iMacro}/${iMeal}/${iFab}`);
  check('Hero 三要素: 净热量 / 摄入 / 训练消耗(含场次)',
    wxml.includes('净热量') && wxml.includes('摄入 {{totals.kcalText}}')
    && wxml.includes('训练消耗 {{totals.burnDisplay}}'));
  check('宏量三条: 蛋白 / 碳水 / 脂肪',
    wxml.includes('蛋白') && wxml.includes('碳水') && wxml.includes('脂肪'));
  check('四餐卡片由 meals 的固定四项渲染(meal-card wx:for)', /wx:for="\{\{meals\}\}"/.test(wxml));
}

// ────────────────────────────────────────────────
section('⑧ 文件边界: 没碰 pages/index/ 与后端');
{
  let files = [];
  try {
    const commit = execSync(
      'git log --diff-filter=A --format=%H -- miniprogram/pages/diet/index.js',
      { cwd: ROOT, encoding: 'utf8' },
    ).split('\n').filter(Boolean).pop();
    if (!commit) throw new Error('饮食页还没提交');
    files = execSync(`git show --name-only --format= ${commit}`, { cwd: ROOT, encoding: 'utf8' })
      .split('\n').map((s) => s.trim()).filter(Boolean);
  } catch (e) {
    console.log(`  ⚠️  取不到饮食页提交信息(${e.message}), 跳过该节`);
  }
  if (files.length) {
    const touchedIndex = files.filter((f) => /^miniprogram\/pages\/index\//.test(f));
    check('饮食页提交没有碰 miniprogram/pages/index/', touchedIndex.length === 0, touchedIndex.join(', '));
    check('提交包含饮食页面文件', files.some((f) => f.startsWith('miniprogram/pages/diet/')));
    check('提交包含饮食图标', files.some((f) => f.endsWith('images/icons/diet.png')));
  }
}

console.log('\n' + '='.repeat(64));
console.log(`结果: ${pass} 项通过, ${fail} 项失败`);
if (fail) {
  console.log('\n失败明细:');
  for (const f of failures) console.log(`  · ${f}`);
  process.exitCode = 1;
} else {
  console.log('全部通过 ✅');
}
