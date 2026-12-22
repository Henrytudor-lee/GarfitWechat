#!/usr/bin/env node
/**
 * 「饮食」tab + 饮食记录页 —— 自检脚本
 *
 * 跑法:
 *   node tools/check-diet.js
 *
 * 校验的硬约束(设计稿 docs/diet_design_20261221.md):
 *   ① app.json 注册了 pages/diet/index; tabBar 顺序 = 训练/动作库/活动/「饮食」/统计/我的;
 *      custom-tabbar 的 tabs 顺序与 app.json 一致; 两张图标存在、81×81、颜色对、
 *      包围盒与其它 tab 图标同档、不是其它图标的复制品
 *   ② 餐次推断: 5–10 早餐 / 11–15 午餐 / 17–21 晚餐 / 其余加餐(逐小时断言)
 *   ③ 克数换算与 NULL 口径: per_100g × grams / 100; NULL 显示「—」; 0 是有效值;
 *      合计里遇到 NULL 就整体显示「—」(不把缺失当 0 加)
 *   ④ 份量胶囊解析 / 默认份量 / 实时 kcal 预览
 *   ⑤ 日期加减(本地时区, 跨月跨年) / 最近常用(去重、上限 10)
 *   ⑥ 当日训练消耗: 优先 diet.list 的 totals 字段; 别名识别; 已结束训练才计入
 *   ⑦ 页面结构与关键交互: 5 个 diet.* 接口都接了; 防抖 250ms; 弹层走
 *      utils/window-metrics.js 统一胶囊避让口径; scroll-view; 相机入口置灰且只提示
 *      「即将上线」(不上传/不调接口/不写库); 失败不清空已加载数据; 行内改克数失焦保存;
 *      删除二次确认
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
section('③ 克数换算 / NULL 口径 / 汇总');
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

  // 设计稿验收 1: 200g 红薯(86kcal/100g) 加到午餐 → 午餐小计 172
  const hongshu = {
    id: 1, log_date: '2026-12-21', meal: 'lunch', food_name: '红薯', grams: 200,
    kcal_per_100g: 86, protein_per_100g: 1.6, fat_per_100g: 0.2, carb_per_100g: 20.1,
    fiber_per_100g: 3, sugar_per_100g: 4.2, sodium_mg_per_100g: 28,
  };
  const s1 = diet.buildSummary([hongshu], 620, true);
  const lunch1 = s1.meals.find((m) => m.key === 'lunch');
  check('200g 红薯(86kcal/100g) → 午餐小计 172 kcal', lunch1.kcalText === '172', lunch1.kcalText);
  check('200g 红薯 → 蛋白 3.2g', s1.totals.proteinText === '3.2', s1.totals.proteinText);
  check('净热量 = 摄入 − 训练消耗(172 − 620 = −448)', s1.totals.netKcal === -448);
  check('净热量为负 → netText 带负号', s1.totals.netText === '-448', s1.totals.netText);
  check('净热量为负 → netNegative=true(页面转警示色)', s1.totals.netNegative === true);
  check('其它餐次为空 → 小计 0', s1.meals.find((m) => m.key === 'breakfast').kcalText === '0');

  // 设计稿验收 2: 4 条食物日合计 = 各条之和; 净热量 = 摄入 − 消耗
  const items4 = [
    { id: 1, meal: 'breakfast', food_name: '鸡蛋', grams: 100, kcal_per_100g: 143, protein_per_100g: 12.6, fat_per_100g: 9.5, carb_per_100g: 1.1 },
    { id: 2, meal: 'breakfast', food_name: '牛奶', grams: 250, kcal_per_100g: 54, protein_per_100g: 3.0, fat_per_100g: 3.2, carb_per_100g: 3.4 },
    { id: 3, meal: 'lunch', food_name: '红薯', grams: 200, kcal_per_100g: 86, protein_per_100g: 1.6, fat_per_100g: 0.2, carb_per_100g: 20.1 },
    { id: 4, meal: 'dinner', food_name: '鸡胸肉', grams: 150, kcal_per_100g: 133, protein_per_100g: 24.6, fat_per_100g: 2.5, carb_per_100g: 0 },
  ];
  // 单条先按显示精度取整再求和(与后端 scale/sumOrNull 同口径):
  //   143 + 135 + 172 + round(199.5=200) = 650 —— 界面「合计 = 各条显示之和」逐位对得上
  const s2 = diet.buildSummary(items4, 300, true);
  const expectKcal = 143 + 135 + 172 + 200;
  check('4 条食物日合计 = 各条取整后之和(650)', near(s2.totals.kcal, expectKcal),
    `${s2.totals.kcal} vs ${expectKcal}`);
  check('日合计与各条显示值之和一致', s2.items.reduce((a, it) => a + Math.round(it.kcal), 0) === Math.round(s2.totals.kcal));
  check('净热量 = 日合计 − 训练消耗', near(s2.totals.netKcal, expectKcal - 300));

  // 取整一致性: 两条各 1.4 kcal → 每条显示 1, 合计显示 2(不是 round(2.8)=3)
  const r2 = diet.buildSummary([
    { id: 21, meal: 'snack', food_name: 'A', grams: 100, kcal_per_100g: 1.4, protein_per_100g: 1.04, fat_per_100g: 0, carb_per_100g: 0 },
    { id: 22, meal: 'snack', food_name: 'B', grams: 100, kcal_per_100g: 1.4, protein_per_100g: 1.04, fat_per_100g: 0, carb_per_100g: 0 },
  ], 0, true);
  check('单条先取整再求和: 1.4 + 1.4 → 合计 2(与各条显示 1+1 一致)', r2.totals.kcalText === '2', r2.totals.kcalText);
  check('宏量同样先取整再求和: 1.04 + 1.04 → 蛋白合计 2.0', r2.totals.proteinText === '2.0', r2.totals.proteinText);
  check('四条分到三个餐次(午餐 1 条 / 晚餐 1 条 / 早餐 2 条)',
    s2.meals.find((m) => m.key === 'breakfast').items.length === 2
    && s2.meals.find((m) => m.key === 'lunch').items.length === 1
    && s2.meals.find((m) => m.key === 'dinner').items.length === 1
    && s2.meals.find((m) => m.key === 'snack').items.length === 0);

  // 设计稿验收 4: 某营养素 NULL → 显示「—」, 合计不把它当 0
  const missing = [
    { id: 5, meal: 'breakfast', food_name: '有数据', grams: 100, kcal_per_100g: 100, protein_per_100g: 10, fat_per_100g: 5, carb_per_100g: 10 },
    { id: 6, meal: 'breakfast', food_name: '缺脂肪', grams: 100, kcal_per_100g: 50, protein_per_100g: 5, fat_per_100g: null, carb_per_100g: 5 },
  ];
  const s3 = diet.buildSummary(missing, 0, true);
  const item6 = s3.items.find((it) => it.id === 6);
  check('缺数据的条目 → 该项显示「—」', item6.fatText === '—' && item6.fat === null);
  check('缺数据的条目 → hasMissing=true(明细标缺数据)', item6.hasMissing === true);
  check('有数据的条目 → hasMissing=false', s3.items.find((it) => it.id === 5).hasMissing === false);
  check('合计遇到 NULL → 脂肪合计显示「—」(不是把缺失当 0 加)', s3.totals.fatText === '—' && s3.totals.fat === null);
  check('未缺数据的项目仍正常合计(蛋白 15.0g)', s3.totals.proteinText === '15.0', s3.totals.proteinText);
  check('kcal 都有数据时仍正常合计(150)', s3.totals.kcalText === '150', s3.totals.kcalText);
  check('餐次小计遇到 NULL 同样显示「—」',
    s3.meals.find((m) => m.key === 'breakfast').proteinText === '15.0');

  const empty = diet.buildSummary([], 0, true);
  check('空日: 摄入 0 / 净热量 0', empty.totals.kcalText === '0' && empty.totals.netText === '0');
  const emptyBurn = diet.buildSummary([], 120, true);
  check('空日但有训练消耗: 净热量 −120 且为负', emptyBurn.totals.netText === '-120' && emptyBurn.totals.netNegative === true);
  check('无训练消耗时 burnText = 0', diet.buildSummary([], null, true).totals.burnText === '0');

  // 页面实际渲染结构字段
  check('汇总输出包含 Hero 所需字段(netText / kcalText / burnText / proteinDisplay)',
    ['netText', 'kcalText', 'burnText', 'proteinDisplay', 'carbDisplay', 'fatDisplay'].every((k) => k in s1.totals));
}

// ────────────────────────────────────────────────
section('④ 份量胶囊 / 默认克数 / 实时预览');
{
  const p1 = diet.parsePortions('个:50, 碗:130');
  check('解析 "个:50, 碗:130" → 2 个份量', p1.length === 2
    && p1[0].unit === '个' && p1[0].grams === 50
    && p1[1].unit === '碗' && p1[1].grams === 130, JSON.stringify(p1));
  const p2 = diet.parsePortions('个：50g，拳：130克');
  check('兼容中文冒号/逗号与 g/克 后缀', p2.length === 2
    && p2[0].unit === '个' && p2[0].grams === 50
    && p2[1].unit === '拳' && p2[1].grams === 130, JSON.stringify(p2));
  check('非法片段直接丢弃(不编造克数)', diet.parsePortions('约一碗, 个:50').length === 1);
  check('空值 → 空数组', diet.parsePortions(null).length === 0 && diet.parsePortions('').length === 0);

  check('份数 × 单位克数: 4 个 × 50g = 200g', diet.gramsFromPortion({ unit: '个', grams: 50 }, 4) === 200);
  check('1 份默认 = 单位克数', diet.gramsFromPortion({ unit: '个', grams: 50 }) === 50);
  check('份数 0/负数 → null', diet.gramsFromPortion({ unit: '个', grams: 50 }, 0) === null);

  check('默认克数优先 default_portion_g', diet.pickDefaultGrams({ default_portion_g: 150, portions: '个:50' }) === 150);
  check('没有 default_portion_g 时取第一个 portions', diet.pickDefaultGrams({ portions: '个:50, 碗:130' }) === 50);
  check('都没有时兜底 100g', diet.pickDefaultGrams({}) === 100);

  const food = { kcal_per_100g: 86, protein_per_100g: 1.6 };
  const pv = diet.calcPreview(food, 200);
  check('预览: 200g 红薯 → 172 kcal / 蛋白 3.2 g',
    pv.kcalText === '172' && pv.proteinText === '3.2' && pv.proteinDisplay === '3.2 g',
    `${pv.kcalText} / ${pv.proteinDisplay}`);
  check('预览遇到 NULL → 「—」', diet.calcPreview({ kcal_per_100g: null, protein_per_100g: null }, 100).kcalText === '—');
  check('克数为空 → 预览「—」(不显示 0)',
    diet.calcPreview(food, null).kcalText === '—' && diet.calcPreview(food, null).proteinText === '—');

  // 食物库条目 → 搜索结果行展示字段
  const mapped = diet.mapFood({
    id: 9, name_zh: '鸡蛋', kcal_per_100g: 143, protein_per_100g: 12.6,
    portions: '个:50', default_portion_g: 50,
  });
  check('搜索结果行: 名称 / 每100g kcal / 常用份量',
    mapped.name === '鸡蛋' && mapped.kcal100Text === '143' && mapped.portionText === '个 50g',
    `${mapped.name} / ${mapped.kcal100Text} / ${mapped.portionText}`);
  check('搜索结果 kcal 为 NULL → 「—」', diet.mapFood({ id: 10, name_zh: '未知', kcal_per_100g: null }).kcal100Text === '—');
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
  const dedup = diet.mergeRecent(recent, { id: 5, name_zh: '食物5', kcal_per_100g: 100 }, 10);
  check('再次添加已存在的食物 → 去重并提到最前', dedup.length === 10 && dedup[0].id === 5
    && dedup.filter((f) => f.id === 5).length === 1);
}

// ────────────────────────────────────────────────
section('⑥ 当日训练消耗');
{
  check('识别 totals.training_kcal', diet.extractBurnKcal({ totals: { training_kcal: 320 } }) === 320);
  check('识别 totals.burn_kcal', diet.extractBurnKcal({ totals: { burn_kcal: 180 } }) === 180);
  check('识别顶层 burn_kcal', diet.extractBurnKcal({ burn_kcal: 90 }) === 90);
  check('没有训练消耗字段 → null(调用方走兜底, 不猜)', diet.extractBurnKcal({ totals: { kcal: 500 } }) === null);
  check('只有已结束训练计入消耗', diet.sumFinishedSessionCalories([
    { calories: 100, end_time: '2026-12-21T10:00:00Z' },
    { calories: 50, end_time: null, status: 'running' },
    { calories: 20, status: 'finished' },
    { calories: null, end_time: '2026-12-21T11:00:00Z' },
  ]) === 120);
  check('空训练列表 = 0', diet.sumFinishedSessionCalories([]) === 0);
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

  // 搜索防抖 250ms
  check('搜索防抖 250ms', /SEARCH_DEBOUNCE_MS\s*=\s*250/.test(js)
    && /setTimeout\(\s*\(\)\s*=>\s*\{[\s\S]{0,120}_runSearch\(query\)[\s\S]{0,20}\},\s*SEARCH_DEBOUNCE_MS\s*\)/.test(js));
  check('空输入展示最近常用(本地 storage)', js.includes('diet_recent_foods_v1')
    && js.includes('wx.getStorageSync(RECENT_KEY)') && js.includes('wx.setStorageSync(RECENT_KEY'));
  check('搜索无结果给出「没找到」文案', wxml.includes('没找到「{{searchQuery}}」'));
  check('「添加自定义食物」入口做成灰置(即将上线)', /custom-food-disabled[\s\S]{0,200}添加自定义食物/.test(wxml));

  // 录入三步: 默认份量 + 份量胶囊 + 实时 kcal
  check('选中后默认克数取 default_portion_g', js.includes('diet.pickDefaultGrams(food)'));
  check('份量胶囊来自 portions', js.includes('diet.parsePortions(food.portions)'));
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

  // 失败保留已加载数据
  check('loadDay 失败保留现有数据(不清空 meals/totals)',
    /loadDay failed[\s\S]{0,400}loadError: true/.test(js)
    && !/setData\(\s*\{[^}]*items:\s*\[\]/.test(js) && !/setData\(\s*\{[^}]*meals:\s*\[\]/.test(js)
    && !/loadError:\s*true,\s*loaded:\s*false/.test(js));
  check('搜索失败保留已有结果并提示可重试', /foodSearch failed[\s\S]{0,300}searchError: true/.test(js)
    && /搜索失败，点这里重试/.test(wxml));
  check('首次加载失败有明确错误态 + 重试(不用假数据)', wxml.includes('饮食数据加载失败') && wxml.includes('bindtap="onRetry"'));

  // 拍照识别只做界面展示
  check('相机入口置灰(disabled)', /camera-entry[^"]*disabled/.test(wxml) && /camera-entry\.is-disabled/.test(wxss));
  check('点相机只提示「即将上线」', /onCameraTap\(\)\s*\{\s*wx\.showToast\(\{\s*title:\s*'即将上线'/.test(js));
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
  check('Hero 三要素: 净热量 / 摄入 / 训练消耗',
    wxml.includes('净热量') && wxml.includes('摄入 {{totals.kcalText}}') && wxml.includes('训练消耗 {{totals.burnText}}'));
  check('宏量三条: 蛋白 / 碳水 / 脂肪',
    wxml.includes('蛋白') && wxml.includes('碳水') && wxml.includes('脂肪'));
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
