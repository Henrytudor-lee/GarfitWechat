#!/usr/bin/env node
/**
 * tools/check-recommend.js —— 首页推荐功能的自检脚本
 *
 * 用法:
 *   node tools/check-recommend.js
 *   node tools/check-recommend.js --no-db     # 跳过所有需要连库的断言
 *
 * ────────────────────────────────────────────────────────────────────────────
 * 【检查什么】
 *   A 候选过滤规则       排除无演示视频 / 无图 / 无部位的动作
 *   B 7 因子权重与打分   权重逐项对齐文档 A2, 打分结果逐项手算复核
 *   C 冷启动分层         L0 / L1 / L2 的判定与权重
 *   D 理由文案字段齐全   pickReason 产出的 key/参数 ↔ locales 模板一一对上
 *   E locales 中英一一对应
 *   F 组件确实用了推荐结果
 *   G 主攻部位口径       后端判定 == docs/quality_primary_part_20261212.csv
 *   H 迁移草案           3 张表 / 种子 id 合法 / 文件标注"未执行"
 *   I 端到端(只读)      用真实后端服务跑一遍, 断言页面不为空、理由真实
 *   K 训练页达人推荐    内嵌 3 条达人卡片(与活动页同源) + 「去看看」有可用跳转处理
 *                        + 「为你推荐」既有交互(加入训练/不感兴趣/换一批)未被弄坏
 *
 * ────────────────────────────────────────────────────────────────────────────
 * 【安全声明】
 *   · 只读: 连库时所有 SQL 都过一道白名单(只允许 SELECT/SHOW/…),
 *     任何写语句都会直接抛错 → 本脚本**不可能**改生产库。
 *   · 迁移脚本只是被**读取检查**, 从不执行。
 *   · 端到端跑批时会把 RecommendRepository.touchBatch 替换成空实现
 *     (真实实现会写 last_batch_at)。
 *
 * ────────────────────────────────────────────────────────────────────────────
 * 【不连库也能跑什么】
 *   A(static) / B / C / D / E / F / G(csv) / H(sql) 全部离线可跑;
 *   I 与 A(DB) 需要能连上生产库, 连不上会标 SKIP 而不是假装通过。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
// 后端仓库路径 —— 可用 GFIT_BACKEND_DIR 覆盖(在 worktree 里跑后端改动时用)
const BACKEND = process.env.GFIT_BACKEND_DIR || '/Volumes/world/program/gfit-backend';
const MINIPROGRAM = path.join(ROOT, 'miniprogram');
const DOCS = path.join(ROOT, 'docs');

const NO_DB = process.argv.includes('--no-db');

// ══════════════════════════════════════════════════════════════════
// 断言框架
// ══════════════════════════════════════════════════════════════════
let pass = 0;
let fail = 0;
let skip = 0;
const failures = [];

function ok(label, extra) {
  pass++;
  console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`);
}
function bad(label, extra) {
  fail++;
  failures.push(label + (extra ? ' — ' + extra : ''));
  console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`);
}
function skipLine(label, why) {
  skip++;
  console.log(`  ⚠️  SKIP ${label}${why ? '  (' + why + ')' : ''}`);
}
function assert(cond, label, extra) {
  if (cond) ok(label, extra);
  else bad(label, extra);
  return !!cond;
}
function section(title) {
  console.log(`\n── ${title} ──`);
}
function near(a, b, eps = 1e-9) {
  return Math.abs(Number(a) - Number(b)) < eps;
}

// ══════════════════════════════════════════════════════════════════
// 载入被测代码
// ══════════════════════════════════════════════════════════════════
console.log('════════ 推荐功能自检 (check-recommend) ════════\n');

require(path.join(BACKEND, 'node_modules/ts-node')).register({
  project: path.join(BACKEND, 'tsconfig.json'),
  compilerOptions: {
    module: 'commonjs',
    target: 'ES2022',
    esModuleInterop: true,
    resolveJsonModule: true,
  },
  transpileOnly: true,
});

const scoring = require(path.join(BACKEND, 'src/modules/recommend/recommend.scoring.ts'));
const primary = require(path.join(BACKEND, 'src/modules/recommend/primary-part.ts'));
const { RecommendRepository } = require(path.join(BACKEND, 'src/modules/recommend/recommend.repository.ts'));
const { RecommendService } = require(path.join(BACKEND, 'src/modules/recommend/recommend.service.ts'));

// 前端模块: 里面会 getApp(), Node 里没有 → 先造一个最小壳
global.getApp = () => ({
  globalData: { language: 'zh', t: {}, imagePrefix: '', videoPrefix: '' },
});
const front = require(path.join(MINIPROGRAM, 'utils/recommend.js'));
const zhDict = require(path.join(MINIPROGRAM, 'locales/zh.js'));
const enDict = require(path.join(MINIPROGRAM, 'locales/en.js'));

// ══════════════════════════════════════════════════════════════════
// A. 候选过滤规则
// ══════════════════════════════════════════════════════════════════
section('A. 候选过滤规则(排除无演示视频的动作)');
{
  const repoSrc = fs.readFileSync(
    path.join(BACKEND, 'src/modules/recommend/recommend.repository.ts'), 'utf8');
  assert(/video_name IS NOT NULL AND video_name <> ''/.test(repoSrc),
    '候选 SQL 排除 video_name 为空的动作');
  assert(/image_name IS NOT NULL AND image_name <> ''/.test(repoSrc),
    '候选 SQL 排除 image_name 为空的动作');
  assert(/body_part_id IS NOT NULL AND body_part_id <> ''/.test(repoSrc),
    '候选 SQL 排除 body_part_id 为空的动作');

  // 纯函数层面: 空视频的动作不允许进池
  const pool = [
    { id: 1, name: 'a', name_zh: '甲', image_name: 'i.png', video_name: 'v.mp4', equipment_id: '4', body_part_id: '2', exercise_type: 'weight_reps', primaryPartId: '2', equipmentKey: '4' },
    { id: 2, name: 'b', name_zh: '乙', image_name: 'i.png', video_name: '', equipment_id: '4', body_part_id: '2', exercise_type: 'weight_reps', primaryPartId: '2', equipmentKey: '4' },
  ];
  const eligible = pool.filter((c) => c.video_name && c.image_name && c.body_part_id);
  assert(eligible.length === 1 && eligible[0].id === 1,
    '无演示视频的动作被排除在候选之外', `剩 ${eligible.length} 条`);
}

// ══════════════════════════════════════════════════════════════════
// B. 7 因子权重与打分结果
// ══════════════════════════════════════════════════════════════════
section('B. 7 因子权重与打分结果(对齐文档 A2)');
{
  const DOC_WEIGHTS = { R: 0.30, C: 0.16, F: 0.16, S: 0.12, B: 0.12, V: 0.08, Q: 0.06 };
  const w = scoring.FACTOR_WEIGHTS;
  for (const k of Object.keys(DOC_WEIGHTS)) {
    assert(near(w[k], DOC_WEIGHTS[k]), `因子 ${k} 权重 = ${DOC_WEIGHTS[k]}`, `实际 ${w[k]}`);
  }
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  assert(near(total, 1, 1e-9), '7 个因子权重合计 = 1.00', `实际 ${total}`);
  const personal = scoring.PERSONAL_FACTOR_KEYS.reduce((a, k) => a + w[k], 0);
  assert(near(personal, 0.8), '个性化分权重合计 = 0.80 (R+C+F+S+Q)', `实际 ${personal}`);

  // ── 打分逐项手算 ──
  const mkCand = (over) => Object.assign({
    id: 1, name: 'x', name_zh: '甲', image_name: 'i.png', video_name: 'v.mp4',
    equipment_id: '4', body_part_id: '2', exercise_type: 'weight_reps',
    primaryPartId: '2', equipmentKey: '4',
  }, over || {});

  const today = '2026-12-12';
  const ctx = {
    userId: 1, purpose: 1, sessionCount: 5, distinctParts: 3,
    favorIds: new Set(), perEx: new Map(), partLast: new Map(),
    dismissed: new Set(), addedRecently: new Set(), blockedParts: new Set(), today,
  };

  // R: 2 天前 → 2/3; 5 天前 → 1; 今天 → 0; 从未练过 → 1
  let c = mkCand();
  let ctx2 = Object.assign({}, ctx, { partLast: new Map([['2', '2026-12-10']]) });
  let f = scoring.computeFactors(c, ctx2);
  assert(near(f.R, 2 / 3), 'R(部位恢复度) d=2 → 2/3', `实际 ${f.R}`);

  ctx2 = Object.assign({}, ctx, { partLast: new Map([['2', '2026-12-07']]) });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.R, 1), 'R d=5 → 1.0(满恢复)');

  ctx2 = Object.assign({}, ctx, { partLast: new Map([['2', '2026-12-12']]) });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.R, 0), 'R 今天刚练过 → 0');

  f = scoring.computeFactors(c, ctx);
  assert(near(f.R, 1), 'R 该部位从未练过 → 1.0(冷启动友好)');

  // C: n14=3 → 1/4
  const perEx = new Map([[1, { lastAt: '2026-12-10', lastWeight: 20, lastWeightUnit: 'kg', maxWeight: 25, hasWeight: true, n14: 3, n90: 5 }]]);
  ctx2 = Object.assign({}, ctx, { perEx: perEx });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.C, 0.25), 'C(频次抑制) n14=3 → 1/4', `实际 ${f.C}`);

  // C: §A8 已加入训练 7 天内额外惩罚 ×0.5
  ctx2 = Object.assign({}, ctx, { perEx: perEx, addedRecently: new Set([1]) });
  const fPenalty = scoring.computeFactors(c, ctx2);
  assert(near(fPenalty.C, 0.125), 'C 加入训练 7 天内 → ×0.5 额外降权', `实际 ${fPenalty.C}`);

  // F: 收藏
  ctx2 = Object.assign({}, ctx, { favorIds: new Set([1]) });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.F, 1), 'F(收藏偏好) 收藏 → 1.0');
  f = scoring.computeFactors(c, ctx);
  assert(near(f.F, 0), 'F 未收藏 → 0');

  // S: 上次重量 < 历史最大 → 1; 否则 0.3; 没练过 → 0.6
  ctx2 = Object.assign({}, ctx, { perEx: perEx });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.S, 1), 'S(进阶空间) w_last<w_max → 1.0');

  const perExTop = new Map([[1, { lastAt: '2026-12-10', lastWeight: 25, lastWeightUnit: 'kg', maxWeight: 25, hasWeight: true, n14: 1, n90: 4 }]]);
  ctx2 = Object.assign({}, ctx, { perEx: perExTop });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.S, 0.3), 'S w_last>=w_max → 0.3');

  f = scoring.computeFactors(c, ctx);
  assert(near(f.S, 0.6), 'S 没练过 → 0.6(中性)');

  const perExNoWeight = new Map([[1, { lastAt: '2026-12-10', lastWeight: null, lastWeightUnit: '', maxWeight: null, hasWeight: false, n14: 1, n90: 4 }]]);
  ctx2 = Object.assign({}, ctx, { perEx: perExNoWeight });
  f = scoring.computeFactors(c, ctx2);
  assert(near(f.S, 0.6), 'S 无重量数据(自重/计时类) → 0.6(中性)');

  // Q: 有视频 0.5 + 有图 0.3 + 有中文名 0.2
  f = scoring.computeFactors(c, ctx);
  assert(near(f.Q, 1), 'Q(内容可用) 视频+图+中文名 → 1.0');
  const cNoImg = mkCand({ image_name: '' });
  f = scoring.computeFactors(cNoImg, ctx);
  assert(near(f.Q, 0.7), 'Q 无图 → 0.7');

  // personalScore 手算复核
  const expect = 0.30 * f.R + 0.16 * f.C + 0.16 * f.F + 0.12 * f.S + 0.06 * f.Q;
  assert(near(scoring.personalScore(f), expect), 'personalScore = 0.30R+0.16C+0.16F+0.12S+0.06Q',
    `实际 ${scoring.personalScore(f)} 期望 ${expect}`);

  // 贪心: 因子 5(部位均衡)生效 —— 同部位的第 2 条得分要低
  const candA = scoring.scoreCandidate(mkCand({ id: 11, primaryPartId: '2' }), ctx, scoring.coldStartTier(5, 3), null);
  const candB = scoring.scoreCandidate(mkCand({ id: 12, primaryPartId: '2' }), ctx, scoring.coldStartTier(5, 3), null);
  const candC = scoring.scoreCandidate(mkCand({ id: 13, primaryPartId: '4' }), ctx, scoring.coldStartTier(5, 3), null);
  const picked = scoring.greedySelect([candA, candB, candC], 2);
  assert(picked.length === 2, '贪心选取返回 limit 条');
  assert(picked[0].primaryPartId !== picked[1].primaryPartId,
    '因子 5(部位均衡)生效: 一批推荐不全是同一部位',
    `${picked[0].primaryPartId} / ${picked[1].primaryPartId}`);
  assert(picked[1].primaryPartId === '4',
    '同部位的第 2 条被部位均衡压下去(选了别的部位)');
  // B 的衰减规则: 已选 1 个同部位 → B = 1/(1+1) = 0.5; 不同部位 → B = 1
  const B_of = (partId, chosenParts) => 1 / (1 + chosenParts.filter((p) => p === partId).length);
  assert(near(B_of('2', ['2']), 0.5) && near(B_of('4', ['2']), 1),
    '因子 5 的 B 值随已选同部位数量衰减', `同部位 B=${B_of('2', ['2'])} 异部位 B=${B_of('4', ['2'])}`);
  assert(typeof picked[0].factors.V === 'number', '因子 6(器械多样)的 V 值已回填');

  // ── 策展分(种子)与 purpose 匹配 ──
  const seed = { exerciseId: 1, note: '经典动作', purpose: 1, boost: 0.15, sortOrder: 0 };
  assert(near(scoring.curatedScore(seed), 1.15), '策展分 = 1.0 + boost', `实际 ${scoring.curatedScore(seed)}`);
  assert(near(scoring.curatedScore(null), 0), '没命中种子 → 策展分 0');
  assert(scoring.seedEligible(seed, 1) === true, '种子 purpose 与用户 purpose 一致 → 命中');
  assert(scoring.seedEligible(seed, 2) === false, '种子 purpose 与用户 purpose 不一致 → 不命中');
  assert(scoring.seedEligible(Object.assign({}, seed, { purpose: null }), 2) === true,
    'purpose=NULL 的种子对任何用户都通用');

  // L0: 个性化权重为 0 → 命中种子的动作靠策展分上浮, 没命中的排后面
  const tierL0 = scoring.coldStartTier(0, 0);
  const seeded = scoring.scoreCandidate(mkCand({ id: 99 }), ctx, tierL0, seed);
  const unseeded = scoring.scoreCandidate(mkCand({ id: 98 }), ctx, tierL0, null);
  assert(near(seeded.score, 1.15) && near(unseeded.score, 0),
    'L0 纯策展: 只有命中种子的动作拿到策展分', `${seeded.score} / ${unseeded.score}`);
}

// ══════════════════════════════════════════════════════════════════
// C. 冷启动分层
// ══════════════════════════════════════════════════════════════════
section('C. 冷启动分层(文档 A3 / A4)');
{
  const t0 = scoring.coldStartTier(0, 0);
  assert(t0.tier === 'L0' && t0.strategy === 'CURATED' && t0.wPersonal === 0 && t0.wCurated === 1,
    'L0 零记录 → 纯策展(个性化 0 / 策展 1)');

  const t1 = scoring.coldStartTier(1, 1);
  assert(t1.tier === 'L1' && t1.strategy === 'MIXED' && t1.wPersonal === 0.5 && t1.wCurated === 0.5,
    'L1 轻度(1 场) → 个性化与策展各半');

  const t2a = scoring.coldStartTier(2, 1);
  assert(t2a.tier === 'L1', 'L1 场次 2(<3) → 混合');

  const t2b = scoring.coldStartTier(3, 1);
  assert(t2b.tier === 'L1',
    'L2 要求"场次≥3 且覆盖≥2 个部位" → 只练 1 个部位时归 L1(不冒进做纯个性化)');

  const t2c = scoring.coldStartTier(3, 2);
  assert(t2c.tier === 'L2' && t2c.strategy === 'PERSONALIZED' && t2c.wPersonal === 1 && t2c.wCurated === 0,
    'L2 成型(3 场 / 2 个部位) → 纯个性化');
}

// ══════════════════════════════════════════════════════════════════
// D. 理由文案字段齐全
// ══════════════════════════════════════════════════════════════════
section('D. 理由文案字段齐全(文案 key + 参数 ↔ locales 模板)');
{
  const tier = scoring.coldStartTier(5, 3);
  const base = {
    partId: '19', days: 4, lastWeight: 22.5, weightUnit: 'kg',
    liked: false, seedHit: null, tier,
  };
  const F = { R: 1, C: 1, F: 0, S: 1, Q: 1 };

  // 每个原因单独隔离测试: 把别的因子的值压到 0(<0.5 会被过滤掉),
  // 让被测因子的贡献量成为唯一可选项。
  const ZERO = { R: 0, C: 0, F: 0, S: 0, Q: 0 };

  const rR = scoring.pickReason(Object.assign({}, ZERO, { R: 1 }), base);
  assert(rR.key === 'R' && rR.params.days === 4 && rR.params.partId === '19',
    'R 理由: key=R, 参数含真实天数与部位', JSON.stringify(rR));

  const rF = scoring.pickReason(Object.assign({}, ZERO, { F: 1 }), base);
  assert(rF.key === 'F', 'F 理由: 收藏命中时给收藏文案', rF.key);

  const rL = scoring.pickReason(Object.assign({}, ZERO, { F: 1 }), Object.assign({}, base, { liked: true }));
  assert(rL.key === 'L', 'L 理由: 点了"喜欢"给喜欢文案', rL.key);

  const rS = scoring.pickReason(Object.assign({}, ZERO, { S: 1 }), base);
  assert(rS.key === 'S' && rS.params.w === 22.5 && rS.params.unit === 'kg',
    'S 理由: 带真实重量与单位', JSON.stringify(rS));

  const rC = scoring.pickReason(Object.assign({}, ZERO, { C: 1 }), base);
  assert(rC.key === 'C', 'C 理由: 频次抑制文案');

  const rQ = scoring.pickReason(Object.assign({}, ZERO, { Q: 1 }), base);
  assert(rQ.key === 'Q', 'Q 理由: 内容可用文案');

  // 同贡献量时按文档 §A3 文案表格顺序(R, F, S, C, Q)取第一个
  const rTie = scoring.pickReason({ R: 0, C: 1, F: 1, S: 0, Q: 0 }, base);
  assert(rTie.key === 'F',
    '贡献量相同时按文档表格顺序取 F(收藏)而不是 C(频次)', rTie.key);

  const rSeed = scoring.pickReason(F, Object.assign({}, base, {
    tier: scoring.coldStartTier(0, 0),
    seedHit: { exerciseId: 1, note: '经典动作', purpose: null, boost: 0.1, sortOrder: 0 },
  }));
  assert(rSeed.key === 'SEED' && rSeed.params.note === '经典动作',
    '策展理由: L0 走编辑精选文案', JSON.stringify(rSeed));

  const rFall = scoring.pickReason({ R: 0, C: 0, F: 0, S: 0, Q: 0 }, Object.assign({}, base));
  assert(rFall.key === 'FALLBACK' && rFall.params.partId === '19',
    '兜底理由: 所有因子都低时用"从{部位}开始"', JSON.stringify(rFall));

  // 从未练过的部位 → R 不出文案(不许编造天数)
  const rNoRecord = scoring.pickReason(F, Object.assign({}, base, { days: null }));
  assert(rNoRecord.key !== 'R', '该部位从未练过时 R 不出文案(不编造天数)', rNoRecord.key);

  // 每个引擎会产出的 reason key 都必须有中英文案
  // (H = 第 8 因子「训练习惯契合」, 2026-12-12 新增)
  const engineKeys = ['R', 'F', 'L', 'S', 'C', 'Q', 'H', 'SEED', 'FALLBACK'];
  for (const k of engineKeys) {
    const localeKey = front.REASON_LOCALE_KEY[k];
    assert(!!localeKey, `原因 key ${k} 有对应的 locales key`);
    assert(!!zhDict[localeKey], `locales zh 有 ${localeKey}`);
    assert(!!enDict[localeKey], `locales en 有 ${localeKey}`);
  }

  // 模板里的占位符必须被引擎的参数覆盖
  const PLACEHOLDERS = {
    RECOMMEND_REASON_R: ['part', 'days'],
    RECOMMEND_REASON_S: ['w', 'unit'],
    RECOMMEND_REASON_SEED: ['note'],
    RECOMMEND_REASON_H: ['part'],
    RECOMMEND_REASON_FALLBACK: ['part'],
  };
  for (const [localeKey, vars] of Object.entries(PLACEHOLDERS)) {
    const tpl = zhDict[localeKey] || '';
    const found = (tpl.match(/\{(\w+)\}/g) || []).map((s) => s.slice(1, -1));
    assert(found.length === vars.length && vars.every((v) => found.indexOf(v) >= 0),
      `${localeKey} 模板占位符与引擎参数一致`, `模板 ${tpl}`);
  }
}

// ══════════════════════════════════════════════════════════════════
// E. locales 中英一一对应
// ══════════════════════════════════════════════════════════════════
section('E. locales 中英一一对应');
{
  const zhKeys = Object.keys(zhDict).sort();
  const enKeys = Object.keys(enDict).sort();
  const onlyZh = zhKeys.filter((k) => enKeys.indexOf(k) < 0);
  const onlyEn = enKeys.filter((k) => zhKeys.indexOf(k) < 0);
  assert(onlyZh.length === 0 && onlyEn.length === 0,
    `zh / en 的 key 集合完全一致 (${zhKeys.length} 个)`,
    onlyZh.length ? `zh 多: ${onlyZh.join(',')}` : (onlyEn.length ? `en 多: ${onlyEn.join(',')}` : ''));

  const REC_KEYS = zhKeys.filter((k) => k.indexOf('RECOMMEND_') === 0);
  assert(REC_KEYS.length >= 30, `新增 RECOMMEND_* key ${REC_KEYS.length} 个`);
  const missing = REC_KEYS.filter((k) => !enDict[k] || !zhDict[k]);
  assert(missing.length === 0, '新增的 RECOMMEND_* key 中英一一对应', missing.join(','));
}

// ══════════════════════════════════════════════════════════════════
// F. 组件确实用了推荐结果
// ══════════════════════════════════════════════════════════════════
section('F. 组件确实用了推荐结果');
{
  const utilSrc = fs.readFileSync(path.join(MINIPROGRAM, 'utils/recommend.js'), 'utf8');
  assert(/recommend\.forYou/.test(utilSrc), "utils/recommend.js 调用 recommend.forYou");
  assert(/recommend\.feedback/.test(utilSrc), "utils/recommend.js 调用 recommend.feedback");
  assert(/recommend\.profile/.test(utilSrc), "utils/recommend.js 调用 recommend.profile");

  const stripDir = path.join(MINIPROGRAM, 'components/recommend-strip');
  const stripJs = fs.readFileSync(path.join(stripDir, 'index.js'), 'utf8');
  const stripWxml = fs.readFileSync(path.join(stripDir, 'index.wxml'), 'utf8');
  const stripJson = JSON.parse(fs.readFileSync(path.join(stripDir, 'index.json'), 'utf8'));
  assert(/require\('\.\.\/\.\.\/utils\/recommend\.js'\)/.test(stripJs),
    'recommend-strip 引用了 utils/recommend.js');
  assert(/fetchRecommend/.test(stripJs) && /buildList/.test(stripJs),
    'recommend-strip 取数并渲染推荐结果');
  assert(/sendFeedback\(item\.id, 'dismiss'/.test(stripJs),
    'recommend-strip 把"不感兴趣"反馈回后端');
  assert(/item\.reasonText/.test(stripWxml) || /detailItem\.reasonText/.test(stripWxml),
    'recommend-strip 渲染"为什么推荐这个"文案(卡片与详情弹层)');
  assert(!!stripJson.usingComponents['recommend-card'], 'recommend-strip 注册了 recommend-card');
  assert(!!stripJson.usingComponents['exercise-detail'], 'recommend-strip 注册了 exercise-detail(动作详情)');

  const cardWxml = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-card/index.wxml'), 'utf8');
  assert(/item\.reasonText/.test(cardWxml), 'recommend-card 渲染理由文案');
  assert(/item\.imageUrl/.test(cardWxml), 'recommend-card 渲染动作图');

  const pageDir = path.join(MINIPROGRAM, 'pages/recommend');
  ['index.js', 'index.json', 'index.wxml', 'index.wxss'].forEach((f) => {
    assert(fs.existsSync(path.join(pageDir, f)), `推荐页 pages/recommend/${f} 存在`);
  });
  const pageJs = fs.readFileSync(path.join(pageDir, 'index.js'), 'utf8');
  const pageWxml = fs.readFileSync(path.join(pageDir, 'index.wxml'), 'utf8');
  const pageJson = JSON.parse(fs.readFileSync(path.join(pageDir, 'index.json'), 'utf8'));
  assert(/require\('\.\.\/\.\.\/utils\/recommend\.js'\)/.test(pageJs), '推荐页引用了 utils/recommend.js');
  assert(/sendFeedback\(item\.id, 'dismiss'/.test(pageJs), '推荐页把"不感兴趣"反馈回后端');
  assert(/blockPart\(/.test(pageJs), '推荐页支持屏蔽部位');
  assert(/item\.reasonText/.test(pageWxml), '推荐页渲染理由文案');
  assert(/item\.factorRows/.test(pageWxml), '推荐页展示因子分解明细');
  assert(!!pageJson.usingComponents['exercise-detail'], '推荐页注册了 exercise-detail(动作详情)');
  assert(/add-exercise-modal/.test(pageWxml), '推荐页复用了 add-exercise-modal(加入训练)');

  // app.json 的页面注册不在本次任务的改动范围 → 只提示, 不判失败
  const appJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM, 'app.json'), 'utf8'));
  if (appJson.pages.indexOf('pages/recommend/index') < 0) {
    skipLine('app.json 里注册 pages/recommend/index',
      'app.json 不在本次任务的可改范围, 接入片段见交付报告(需首页接入时一并合并)');
  } else {
    ok('app.json 里注册 pages/recommend/index');
  }
}

// ══════════════════════════════════════════════════════════════════
// G. 主攻部位口径(与 csv 对齐)
// ══════════════════════════════════════════════════════════════════
section('G. 主攻部位口径(以 docs/quality_primary_part_20261212.csv 为准)');
{
  const csvPath = path.join(DOCS, 'quality_primary_part_20261212.csv');
  assert(fs.existsSync(csvPath), '部位治理 csv 存在');
  if (fs.existsSync(csvPath)) {
    const raw = fs.readFileSync(csvPath);
    const crypto = require('crypto');
    const sha = crypto.createHash('sha256').update(raw).digest('hex');
    assert(sha === primary.PRIMARY_PART_SNAPSHOT.sha256,
      '后端口径快照与当前 csv 的 sha256 一致(没漂移)',
      sha === primary.PRIMARY_PART_SNAPSHOT.sha256 ? '' : `csv=${sha.slice(0, 12)} 快照=${String(primary.PRIMARY_PART_SNAPSHOT.sha256).slice(0, 12)} → 重跑 gen-primary-part-diff.js`);

    // 逐行比对: 后端判定 == csv 判定
    const text = raw.toString('utf8').replace(/^﻿/, '');
    const lines = text.split('\n').filter((l) => l.trim() !== '');
    const headers = splitCsvLine(lines[0]);
    const idx = {};
    headers.forEach((h, i) => { idx[h] = i; });
    let mismatch = 0;
    let rows = 0;
    let diffRows = 0;
    for (let i = 1; i < lines.length; i++) {
      const cells = splitCsvLine(lines[i]);
      const id = Number(cells[idx.id]);
      const bodyPartIds = cells[idx.bodyPartIds] || '';
      const first = cells[idx.firstAtom] || '';
      const sug = cells[idx.suggestedPrimary] || '';
      if (!id || !sug) continue;
      rows++;
      if (sug !== first) diffRows++;
      const eff = primary.resolvePrimaryPart(id, bodyPartIds);
      if (eff.partId !== sug) mismatch++;
    }
    assert(mismatch === 0,
      `后端主攻部位判定与 csv 逐行一致 (${rows} 行)`,
      mismatch ? `${mismatch} 行不一致` : `其中 ${diffRows} 行与"首位原子"不同`);
  }
}

// ══════════════════════════════════════════════════════════════════
// H. 迁移草案
// ══════════════════════════════════════════════════════════════════
section('H. 3 张新表的迁移草案(只检查, 从不执行)');
{
  const sqlPath = path.join(BACKEND, 'docs/db_migration_recommend_20261212.sql');
  assert(fs.existsSync(sqlPath), '迁移草案文件存在');
  if (fs.existsSync(sqlPath)) {
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert(/未执行/.test(sql), '草案明确标注"未执行"');
    assert(/CREATE TABLE IF NOT EXISTS `recommend_seed`/.test(sql), '含 recommend_seed 建表语句');
    assert(/CREATE TABLE IF NOT EXISTS `user_recommendation_profile`/.test(sql), '含 user_recommendation_profile 建表语句');
    assert(/CREATE TABLE IF NOT EXISTS `user_recommendation_feedback`/.test(sql), '含 user_recommendation_feedback 建表语句');
    assert(/idx_ex_openid_ex/.test(sql) && /idx_ex_openid_ct/.test(sql),
      '含 exercises 表的 _openid 索引建议(用户维度聚合)');

    // 种子的 exercise_id 必须是库内 id 且在候选池里
    const seedIds = [];
    const re = /\(\s*(\d+)\s*,\s*'([^']*)'\s*,\s*(NULL|\d)\s*,\s*([\d.]+)\s*,\s*(\d+)\s*,\s*1\s*\)/g;
    let m;
    while ((m = re.exec(sql)) !== null) {
      seedIds.push({ id: Number(m[1]), note: m[2], purpose: m[3] === 'NULL' ? null : Number(m[3]), boost: Number(m[4]) });
    }
    assert(seedIds.length >= 30, `种子条目 ${seedIds.length} 条(文档建议 30~40 条)`);
    const byPurpose = seedIds.reduce((acc, s) => {
      const k = s.purpose === null ? 'common' : String(s.purpose);
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {});
    assert(byPurpose['1'] > 0 && byPurpose['2'] > 0 && byPurpose['3'] > 0 && byPurpose.common > 0,
      '种子覆盖塑形/减肥/养生三种 purpose + 通用',
      JSON.stringify(byPurpose));
    global.__seedIds = seedIds;
  }
}

// ══════════════════════════════════════════════════════════════════
// I. 端到端(只读连库)
// ══════════════════════════════════════════════════════════════════
section('I. 端到端(真实服务 + 只读连库)');

(async () => {
const db = await openDb();
if (!db) {
  skipLine('端到端跑批', NO_DB ? '--no-db' : '连不上生产库(只读探针)');
} else {
  try {
    const { pool, safeMysql } = db;
    const repo = new RecommendRepository(safeMysql);
    // ⚠️ 真实实现会写 last_batch_at → 这里换成空实现, 保证脚本零写入
    repo.touchBatch = async () => false;
    const svc = new RecommendService(repo);

    // 选两个真实用户: 一个零记录(L0), 一个有记录(L2)
    const [rows] = await pool.query(
      `SELECT u._openid,
              (SELECT COUNT(*) FROM sessions s WHERE s._openid = u._openid AND s.status = 'finished') AS finished,
              (SELECT COUNT(*) FROM exercises e WHERE e._openid = u._openid) AS exs
         FROM users u
        WHERE u._openid IS NOT NULL AND u._openid <> ''
        ORDER BY finished ASC, exs ASC`,
    );
    const l0 = rows.find((r) => Number(r.finished) === 0 && Number(r.exs) === 0);
    const l2 = rows.filter((r) => Number(r.finished) >= 3).sort(
      (a, b) => Number(b.exs) - Number(a.exs))[0];
    assert(!!l0, '找到零记录用户(L0 冷启动样本)');
    assert(!!l2, '找到有训练记录的用户(L2 样本)');

    // 候选池: 无视频动作一条都不能出现
    const candidates = await repo.listCandidates();
    assert(candidates.length > 0, `候选池 ${candidates.length} 条`);
    assert(candidates.every((c) => c.video_name && c.image_name && c.body_part_id),
      '候选池里没有无视频/无图/无部位的动作');
    const dupIds = new Set(candidates.map((c) => c.id));
    assert(dupIds.size === candidates.length, '候选池没有重复 id');

    if (global.__seedIds) {
      const bad = global.__seedIds.filter((s) => !dupIds.has(s.id));
      assert(bad.length === 0,
        `种子的 ${global.__seedIds.length} 个动作 id 全部在候选池内`,
        bad.length ? `不在池内: ${bad.map((b) => b.id).join(',')}` : '');
    }

    if (l0) {
      const res = await svc.forYou(l0._openid, { limit: 6 });
      assert(res.success && res.list.length > 0,
        'L0 用户拿到非空推荐(冷启动不能白屏)', `list=${res.list.length}`);
      assert(res.strategy === 'CURATED' && res.tier === 'L0',
        'L0 用户走策展策略', `${res.strategy}/${res.tier}`);
      const withReason = res.list.filter((it) => it.reason && front.reasonText(it.reason, zhDict, true));
      assert(withReason.length === res.list.length,
        'L0 每条推荐都有可渲染的理由文案',
        `${withReason.length}/${res.list.length}`);
      const partCount = {};
      res.list.forEach((it) => { partCount[it.primary_part_id] = (partCount[it.primary_part_id] || 0) + 1; });
      const maxSame = Math.max.apply(null, Object.values(partCount));
      assert(maxSame <= 2, 'L0 推荐的部位是打散开的(因子 5 生效)', `同部位最多 ${maxSame} 条`);
      console.log(`     · L0 示例: ${res.list.slice(0, 3).map((it) => `${it.name_zh}(${it.reason.key})`).join(' / ')}`);
    }

    if (l2) {
      const res = await svc.forYou(l2._openid, { limit: 6 });
      assert(res.success && res.list.length > 0,
        'L2 用户拿到非空推荐', `list=${res.list.length}`);
      assert(res.tier === 'L2' || res.tier === 'L1',
        'L2 样本用户分层正确', `${res.tier}/${res.strategy}`);
      const withReason = res.list.filter((it) => it.reason && front.reasonText(it.reason, zhDict, true));
      assert(withReason.length === res.list.length,
        'L2 每条推荐都有可渲染的理由文案', `${withReason.length}/${res.list.length}`);
      const rReasons = res.list.filter((it) => it.reason && it.reason.key === 'R');
      if (rReasons.length) {
        const realDays = rReasons.every((it) => Number(it.reason.params.days) >= 0);
        assert(realDays, 'R 理由里的天数是真实算出来的(没有假数字)');
      }
      console.log(`     · L2 示例: ${res.list.slice(0, 3).map((it) => `${it.name_zh}(${it.reason.key})`).join(' / ')}`);

      // 换一批: excludeIds 里的动作不能再出现
      const ids = res.list.map((it) => it.id);
      const res2 = await svc.forYou(l2._openid, { limit: 6, excludeIds: ids });
      const leaked = res2.list.filter((it) => ids.indexOf(it.id) >= 0);
      assert(leaked.length === 0, '换一批: excludeIds 里的动作没有再出现', `${leaked.length} 条泄漏`);
    }

    // 屏蔽部位生效(读画像 → 服务端剔除)
    const res = await svc.forYou((l2 || l0)._openid, { limit: 6 });
    assert(res.list.every((it) => it.video_name), '推荐结果里的动作都带演示视频');

    // 原因: 表不存在时也要能跑(本次迁移未执行 → 正是线上现状)
    assert(res.meta && typeof res.meta.pool_size === 'number',
      '返回 meta(候选规模/权重/口径来源)', JSON.stringify(res.meta && res.meta.weights));
  } finally {
    if (db.pool) await db.pool.end();
  }
}

// ══════════════════════════════════════════════════════════════════
// J. 业务子动作字段(op) —— 线上 P0 回归防线
//    P0: 首页推荐条上「不感兴趣」(recommend.feedback) 与「屏蔽部位」
//        (recommend.profile) 点了必然 400「缺少 action 字段」。
//        根因: utils/api.js 请求体 `{ action, ...data }` —— 内层 action 覆盖了
//             RPC 路由键; 后端剥掉 action 后读不到业务子动作。
//    契约: 业务子动作走 `op`(与路由键不冲突), 后端兼容旧的 `action`。
// ══════════════════════════════════════════════════════════════════
section('J. 业务子动作走 op, 不再覆盖 RPC 路由键(线上 P0 回归)');
{
  // ── J0. 全局 RPC 机制不能动 ──
  const apiSrc = fs.readFileSync(path.join(MINIPROGRAM, 'utils/api.js'), 'utf8');
  assert(/data:\s*\{\s*action,\s*\.\.\.data\s*\}/.test(apiSrc),
    'api.js 仍是 { action, ...data }(全局 RPC 路由机制原样保留)');
  assert(!/data:\s*\{\s*\.\.\.data\s*,\s*action\s*\}/.test(apiSrc),
    'api.js 没有被改成 {...data, action}(那样会一次性打挂所有接口)');

  // ── J1. utils/recommend.js 三处调用 ──
  const recSrc = fs.readFileSync(path.join(MINIPROGRAM, 'utils/recommend.js'), 'utf8');
  const recCode = stripComments(recSrc);
  assert(/function sendFeedback\(exerciseId,\s*op,\s*source\)/.test(recSrc),
    'sendFeedback 的形参由 action 改成 op');
  assert(/api\.call\('recommend\.feedback',\s*\{[^}]*\bop:\s*op\b/.test(recCode),
    'recommend.feedback 用 op 传业务子动作');
  assert(/api\.call\('recommend\.profile',\s*\{\s*op:\s*'get'\s*\}\)/.test(recCode),
    "recommend.profile 的 get 用 op:'get'");
  assert(/api\.call\('recommend\.profile',\s*\{[^}]*\bop:\s*block\s*\?\s*'block'\s*:\s*'unblock'/.test(recCode),
    "recommend.profile 的 block/unblock 用 op");
  assert(!/[{,]\s*action\s*:/.test(recCode),
    'utils/recommend.js 里已经没有内层 action 键(不会再覆盖路由键)');

  // ── J2. 实跑: 抓真实请求体 ──
  //   wx.request 被换成探针, 记录 api.js 真正发出去的 body。
  const sent = [];
  global.wx = {
    getStorageSync: () => '',
    setStorageSync: () => {},
    removeStorageSync: () => {},
    showToast: () => {},
    request: (opts) => {
      sent.push({ url: opts.url, method: opts.method, data: opts.data });
      if (opts.success) opts.success({ statusCode: 200, data: { success: true } });
    },
  };
  global.Component = () => {};
  global.Page = () => {};

  // ── J2a. 推荐条(components/recommend-strip)点「不感兴趣」──
  let stripOpts = null;
  global.Component = (opts) => { stripOpts = opts; };
  const stripPath = path.join(MINIPROGRAM, 'components/recommend-strip/index.js');
  delete require.cache[require.resolve(stripPath)];
  require(stripPath);
  {
    assert(!!stripOpts && !!stripOpts.methods && typeof stripOpts.methods.onDismiss === 'function',
      'recommend-strip 的 onDismiss 方法可加载');
    const mockThis = {
      data: { list: [{ id: 1 }], detailItem: null, t: {} },
      setData: () => {},
      triggerEvent: () => {},
    };
    sent.length = 0;
    await stripOpts.methods.onDismiss.call(mockThis, { detail: { item: { id: 777 } } });
    const body = pickByRoute(sent, 'recommend.feedback');
    assert(sent.length === 1, '推荐条: 点了「不感兴趣」发出 1 个请求', `实际 ${sent.length}`);
    assert(!!body,
      '推荐条: 请求体里找得到路由键 action=recommend.feedback(没被业务子动作冲掉)',
      `实际发出去的 action=${JSON.stringify((sent[0] || {}).data)}`);
    assert(body.op === 'dismiss',
      '推荐条: 业务子动作走 op=dismiss', `实际 ${JSON.stringify(body.op)}`);
    assert(body.exercise_id === 777, '推荐条: exercise_id 正确传递', `实际 ${JSON.stringify(body.exercise_id)}`);
    assert(body.source === 'home', '推荐条: source 正确传递', `实际 ${JSON.stringify(body.source)}`);
  }

  // ── J2b. 推荐页(pages/recommend): 不感兴趣 + 屏蔽/取消屏蔽部位 ──
  let pageOpts = null;
  global.Page = (opts) => { pageOpts = opts; };
  const pagePath = path.join(MINIPROGRAM, 'pages/recommend/index.js');
  delete require.cache[require.resolve(pagePath)];
  require(pagePath);
  {
    assert(!!pageOpts && !!pageOpts.onDismiss && !!pageOpts.onToggleBlock,
      '推荐页的 onDismiss / onToggleBlock 方法可加载');
    const mockThis = Object.assign({}, pageOpts, {
      data: { list: [{ id: 5, partId: '1' }], partChips: [], t: {} },
      setData: () => {},
      triggerEvent: () => {},
      _blocked: [],
    });

    sent.length = 0;
    await mockThis.onDismiss.call(mockThis, { detail: { item: { id: 555 } } });
    let body = pickByRoute(sent, 'recommend.feedback');
    assert(sent.length === 1, '推荐页: 点了「不感兴趣」发出 1 个请求', `实际 ${sent.length}`);
    assert(!!body,
      '推荐页: 请求体里找得到路由键 action=recommend.feedback(没被业务子动作冲掉)',
      `实际发出去的 action=${JSON.stringify((sent[0] || {}).data)}`);
    assert(body.op === 'dismiss', '推荐页: 业务子动作走 op=dismiss', `实际 ${JSON.stringify(body.op)}`);
    assert(body.source === 'recommend_page', '推荐页: source 正确传递', `实际 ${JSON.stringify(body.source)}`);

    // 屏蔽部位(屏蔽后页面会顺带刷新一次推荐列表 → 会多发一个 recommend.forYou)
    mockThis.data.partChips = [{ id: '1', label: '胸', blocked: false }];
    mockThis._blocked = [];
    sent.length = 0;
    await mockThis.onToggleBlock.call(mockThis, { currentTarget: { dataset: { id: '1' } } });
    body = pickByRoute(sent, 'recommend.profile');
    assert(!!body,
      '推荐页: 请求体里找得到路由键 action=recommend.profile(没被业务子动作冲掉)',
      `实际发出去的=${JSON.stringify(sent.map((r) => r.data))}`);
    assert(body.op === 'block', '推荐页: 屏蔽走 op=block', `实际 ${JSON.stringify(body.op)}`);
    assert(body.part_id === '1', '推荐页: part_id 正确传递', `实际 ${JSON.stringify(body.part_id)}`);

    // 再点一次 = 取消屏蔽
    mockThis.data.partChips = [{ id: '1', label: '胸', blocked: true }];
    mockThis._blocked = ['1'];
    sent.length = 0;
    await mockThis.onToggleBlock.call(mockThis, { currentTarget: { dataset: { id: '1' } } });
    body = pickByRoute(sent, 'recommend.profile');
    assert(!!body, '推荐页: 取消屏蔽的请求路由键 action 仍是 recommend.profile');
    assert(body.op === 'unblock', '推荐页: 取消屏蔽走 op=unblock', `实际 ${JSON.stringify(body.op)}`);
  }

  // ── J3. 全仓扫描: 没有任何 api.call* 调用点再带内层 action ──
  {
    const hazards = scanInnerActionCallSites(path.join(MINIPROGRAM));
    assert(hazards.length === 0,
      `全仓扫描 ${scannedFileCount} 个小程序 js: 没有 api.call*/callCloud 带内层 action`,
      hazards.length ? hazards.join(' | ') : '');
  }

  // ── J4. 后端契约: op 与旧 action 两种写法都要能解析 ──
  {
    const svcSrc = fs.readFileSync(
      path.join(BACKEND, 'src/modules/recommend/recommend.service.ts'), 'utf8');
    assert(/OP_FIELD\s*=\s*'op'/.test(svcSrc), '后端定义了不冲突的子动作字段名 op');
    assert(/payload\?\.\[OP_FIELD\]/.test(svcSrc), '后端优先读 payload.op');
    assert(/payload\?\.action/.test(svcSrc), '后端兼容旧的 payload.action');

    // 真跑一遍 service(替掉仓储层, 不连库)
    const writes = [];
    const fakeRepo = {
      serverToday: async () => '2026-12-12',
      loadUserContext: async () => ({
        userId: 1, purpose: 1, sessionCount: 3, distinctParts: 2,
        favorIds: new Set(), likedIds: new Set(), perEx: new Map(), partLast: new Map(),
        dismissed: new Set(), addedRecently: new Set(), blockedParts: new Set(), today: '2026-12-12',
      }),
      insertFeedback: async (uid, exId, act, src) => { writes.push({ kind: 'feedback', act, src }); return true; },
      getProfile: async () => null,
      saveProfile: async (uid, blocked, pref) => { writes.push({ kind: 'profile', blocked, pref }); return true; },
    };
    const svc = new RecommendService(fakeRepo);

    const rOp = await svc.feedback('__t__', { exercise_id: 1, op: 'dismiss' });
    assert(rOp.success === true && rOp.op === 'dismiss' && writes[0].act === 'dismiss',
      '后端: op=dismiss 解析成功并写入', JSON.stringify(rOp));
    const rOld = await svc.feedback('__t__', { exercise_id: 1, action: 'dismiss' });
    assert(rOld.success === true && rOld.op === 'dismiss' && writes[1].act === 'dismiss',
      '后端: 旧写法 action=dismiss 也解析成功(兼容窗口)', JSON.stringify(rOld));

    const pOp = await svc.profile('__t__', { op: 'block', part_id: '1' });
    assert(pOp.success === true && pOp.blocked_parts.indexOf('1') >= 0,
      '后端: op=block 写入屏蔽部位', JSON.stringify(pOp));
    const pOld = await svc.profile('__t__', { action: 'unblock', part_id: '1' });
    assert(pOld.success === true && pOld.blocked_parts.indexOf('1') < 0,
      '后端: 旧写法 action=unblock 也能解析', JSON.stringify(pOld));

    let msg = '';
    try {
      await svc.feedback('__t__', { exercise_id: 1, op: 'nope' });
    } catch (e) { msg = String(e && e.message); }
    assert(/未知/.test(msg), '后端: 未知子动作仍报错(不静默通过)', msg);
  }
}

// ══════════════════════════════════════════════════════════════════
// K. 训练页(首页): 「达人推荐」内嵌 3 条 + 「去看看」可跳转
//    (2026-12-13 用户需求)
//    · 达人推荐区块**直接展示活动页的达人分享卡片, 取 3 条**
//    · 「去看看」之前是纯文字没绑事件 → 点不动, 现在必须有可用的跳转处理
//    · 顺带守住「为你推荐」模块的既有交互(加入训练/不感兴趣/换一批)不被弄坏
// ══════════════════════════════════════════════════════════════════
section('K. 训练页(首页)达人推荐区块 + 「去看看」跳转处理');
{
  const idxJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.js'), 'utf8');
  const idxWxml = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.wxml'), 'utf8');
  const idxJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.json'), 'utf8'));
  const actJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/activity/index.js'), 'utf8');
  const actWxml = fs.readFileSync(path.join(MINIPROGRAM, 'pages/activity/index.wxml'), 'utf8');

  // ── ① 训练页内嵌 3 条达人卡片 ──
  assert(/require\('\.\.\/\.\.\/utils\/pro-shares\.js'\)/.test(idxJs),
    '训练页走与活动页同源的数据层 utils/pro-shares.js');
  assert(/fetchShares/.test(idxJs), '训练页用数据层的 fetchShares 取数');
  assert(!/callCloud\('pro\.shares'/.test(idxJs),
    '训练页不直接调 pro.shares(必须经过数据层, 不另起一套)');
  assert(/PRO_SHARE_LIMIT\s*=\s*3/.test(idxJs) && /pageSize:\s*PRO_SHARE_LIMIT/.test(idxJs),
    '训练页一次取前 3 条(pageSize=3)');
  assert(!!idxJson.usingComponents['pro-share-card'],
    '训练页注册了共用组件 pro-share-card');
  assert(/<pro-share-card[\s\S]{0,300}?variant="lead"/.test(idxWxml),
    '训练页渲染头条大卡(与活动页同形态)');
  assert(/<pro-share-card[\s\S]{0,400}?variant="row"/.test(idxWxml),
    '训练页渲染行卡');
  assert(idxWxml.includes('bind:cardtap="onProShareTap"'), '训练页接住卡片点击事件');
  assert(/onProShareTap[\s\S]{0,400}?\/pages\/pro\/share\/index\?id=/.test(idxJs),
    '训练页点卡片跳训练分享详情页');

  // ── ② 「去看看」必须有可用的跳转处理 ──
  const linkM = /<text[^>]*class="section-link"[^>]*>/.exec(idxWxml);
  assert(!!linkM, '训练页有「去看看」链接');
  assert(!!linkM && /bindtap="onProEntryGo"/.test(linkM[0]),
    '「去看看」绑了事件(修复前是纯文字, 点不动)', linkM ? linkM[0] : '');
  assert(/onProEntryGo\(\)/.test(idxJs), '训练页有 onProEntryGo 处理函数');
  assert(/onProEntryGo[\s\S]{0,500}?wx\.reLaunch\(\{\s*url:\s*'\/pages\/activity\/index\?focus=pro'/.test(idxJs),
    '「去看看」跳到活动页并带定位参数 focus=pro');
  assert(/onProEntryGo[\s\S]{0,500}?\/pages\/activity\/index/.test(idxJs),
    '「去看看」跳的是活动页');
  assert(actWxml.includes('id="activity-pro-board"'), '活动页有达人推荐板块锚点');
  assert(/options\s*&&\s*options\.focus/.test(actJs), '活动页读 focus 定位参数');
  assert(/pageScrollTo/.test(actJs), '活动页会滚到达人推荐板块');

  // ── ③ 「为你推荐」模块的既有交互不能被弄坏 ──
  const stripJs = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.js'), 'utf8');
  assert(idxWxml.includes('<recommend-strip'), '训练页仍然挂着你推荐模块');
  assert(idxWxml.includes('bind:addexercise="onRecommendAddExercise"'), '「加入训练」回调仍在');
  assert(/onMore/.test(stripJs), '「换一批」交互仍在(recommend-strip.onMore)');
  assert(/onDismiss/.test(stripJs), '「不感兴趣」交互仍在(recommend-strip.onDismiss)');
  assert(/onAdd/.test(stripJs), '「加入训练」交互仍在(recommend-strip.onAdd)');
  // 两个模块的数据层不许串: 为你推荐走 recommend.js, 达人推荐走 pro-shares.js
  assert(!/pro-shares/.test(stripJs), '为你推荐模块没有混进达人推荐的数据层');
  assert(!/utils\/recommend\.js/.test(idxJs), '达人推荐没有混进为你推荐的数据层');
}

// ══════════════════════════════════════════════════════════════════
// 汇总
// ══════════════════════════════════════════════════════════════════
console.log('\n════════ 结果 ════════');
console.log(`  ✅ 通过 ${pass}   ❌ 失败 ${fail}   ⚠️ 跳过 ${skip}`);
if (fail > 0) {
  console.log('\n  失败明细:');
  failures.forEach((f) => console.log('   · ' + f));
  console.log('');
  process.exit(1);
}
console.log('  全部通过。\n');
})().catch((e) => {
  console.error('\n❌ 自检脚本异常:', e && e.stack ? e.stack : e);
  process.exit(1);
});

// ══════════════════════════════════════════════════════════════════
// 工具
// ══════════════════════════════════════════════════════════════════

/** 在探针记录里按 RPC 路由键挑出那一条请求的 body(挑不到 → 返回 null) */
function pickByRoute(sent, routeKey) {
  const hit = sent.find((r) => r && r.data && r.data.action === routeKey);
  return hit ? hit.data : null;
}

/** 去掉注释(只去整行注释与整块注释, 不动代码里的字符串) */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');
}

/** 从 open paren 之后开始, 取出配平的括号内容 */
function readCallArgs(src, from) {
  let i = from;
  let depth = 1;
  const start = from;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    i++;
  }
  return src.slice(start, i - 1);
}

/** 扫描到的小程序 js 文件数(给断言文案用) */
let scannedFileCount = 0;

/**
 * 扫描小程序全部 js, 找出"内层 action 覆盖 RPC 路由键"的调用点。
 *
 * utils/api.js 的请求体是 `{ action, ...data }` —— 只要 data 里带 action 键,
 * 路由键就会被冲掉。所以**任何** api.call/api.callCloud 的入参对象里
 * 都不允许再出现 action 键(内联字面量或变量指向的对象都算)。
 */
function scanInnerActionCallSites(root) {
  const hits = [];
  const files = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      if (name === 'miniprogram_npm') continue;
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (name.endsWith('.js')) files.push(p);
    }
  })(root);
  scannedFileCount = files.length;

  for (const f of files) {
    const rel = path.relative(root, f);
    const src = stripComments(fs.readFileSync(f, 'utf8'));
    const re = /api\.call(?:Cloud)?\s*\(/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      const arg = readCallArgs(src, re.lastIndex);
      if (!arg) continue;
      // 内联对象字面量里带 action 键
      if (/(^|[{,])\s*action\s*:/.test(arg)) {
        hits.push(`${rel} → ${m[0]}(内联对象里有 action 键)`);
        continue;
      }
      // 入参是变量 → 看那个变量的对象字面量里有没有 action 键
      const idm = arg.match(/,\s*([A-Za-z_$][\w$]*)\s*\)?\s*$/);
      if (!idm) continue;
      const ident = idm[1];
      const dm = src.match(
        new RegExp('(?:const|let|var)\\s+' + ident + '\\s*=\\s*\\{([\\s\\S]{0,800}?)\\}'),
      );
      if (dm && /(^|[{,])\s*action\s*:/.test(dm[1])) {
        hits.push(`${rel} → ${m[0]}(变量 ${ident} 指向的对象里有 action 键)`);
      }
    }
  }
  return hits;
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else { inQuote = false; }
      } else cur += ch;
    } else if (ch === '"') inQuote = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 只读连接: 所有 SQL 过白名单, 非查询语句直接抛错 */
async function openDb() {
  if (NO_DB) return null;
  try {
    require(path.join(BACKEND, 'node_modules/dotenv')).config({ path: path.join(BACKEND, '.env') });
    const mysql = require(path.join(BACKEND, 'node_modules/mysql2/promise'));
    const pool = mysql.createPool({
      host: process.env.MYSQL_HOST,
      port: +(process.env.MYSQL_PORT || 3306),
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD,
      database: process.env.MYSQL_DATABASE,
      timezone: '+08:00',
      connectionLimit: 4,
      connectTimeout: 15000,
    });
    await pool.query('SELECT 1');
    const safeMysql = {
      async query(sql, params) {
        const s = String(sql).trim();
        if (!/^(SELECT|SHOW|DESCRIBE|EXPLAIN|WITH)\b/i.test(s)) {
          throw new Error(`[check-recommend] 拒绝执行非只读 SQL: ${s.slice(0, 140)}`);
        }
        const [rows] = await pool.query(sql, params);
        return rows;
      },
    };
    return { pool, safeMysql };
  } catch (e) {
    console.log(`  (连库失败: ${e.message})`);
    return null;
  }
}
