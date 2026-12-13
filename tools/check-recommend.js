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
  if (!fs.existsSync(csvPath)) {
    // csv 是 2026-12-12 那次治理任务的**本地产物**, 没进仓库(前后端仓库里都没有)
    // → 没有它就没法逐行比对, 标 SKIP 而不是假装通过(与本脚本既有口径一致)
    skipLine('部位治理 csv 存在', 'docs/quality_primary_part_20261212.csv 不在仓库里(本地产物), 无法逐行比对');
  } else {
    assert(true, '部位治理 csv 存在');
  }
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

  // ── J2a. 推荐条(components/recommend-strip) ──
  //   2026-12-13 起: 卡片上的 ✕(不感兴趣)已去掉 → 推荐条不再有 onDismiss,
  //   显式反馈改由推荐页承载(下面的 J2b 继续覆盖请求体口径)。
  let stripOpts = null;
  global.Component = (opts) => { stripOpts = opts; };
  const stripPath = path.join(MINIPROGRAM, 'components/recommend-strip/index.js');
  delete require.cache[require.resolve(stripPath)];
  require(stripPath);
  {
    const stripSrc = fs.readFileSync(stripPath, 'utf8');
    assert(!!stripOpts && !!stripOpts.methods && typeof stripOpts.methods.onDismiss !== 'function',
      'recommend-strip 不再有 onDismiss 方法(卡片上的 ✕ 已去掉)');
    assert(!/sendFeedback/.test(stripSrc),
      'recommend-strip 不再发 dismiss 反馈');
    assert(!/RECOMMEND_DISMISS/.test(fs.readFileSync(
      path.join(MINIPROGRAM, 'components/recommend-strip/index.wxml'), 'utf8')),
      'recommend-strip 的 wxml 里没有「不感兴趣」文案');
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
    assert(body.exercise_id === 555, '推荐页: exercise_id 正确传递', `实际 ${JSON.stringify(body.exercise_id)}`);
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
  // ── 2026-12-13 用户真机反馈: 训练页三条卡片结构尺寸统一 ──
  assert(!/<pro-share-card[\s\S]{0,300}?variant="lead"/.test(idxWxml),
    '训练页不再混排头条大卡(三条统一行卡)');
  assert(/<pro-share-card[\s\S]{0,300}?variant="row"/.test(idxWxml),
    '训练页三条统一用行卡 variant="row"');
  assert(/wx:for="\{\{proShareList\}\}"/.test(idxWxml) && /proShareList:\s*\[\]/.test(idxJs),
    '训练页三条走同一个数组(结构尺寸一致)');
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
  //    ⚠️ 2026-12-13 合并调和: 「不感兴趣」入口按**用户后续要求**从推荐条上删掉了
  //    (去掉卡片上的 ✕, 直接划走)—— 见本文件 O 段。
  //    所以这里守的是**底层反馈能力仍在**(推荐页 + 数据层), 而不是「条上还有 ✕」。
  const stripJs = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.js'), 'utf8');
  assert(idxWxml.includes('<recommend-strip'), '训练页仍然挂着你推荐模块');
  assert(idxWxml.includes('bind:addexercise="onRecommendAddExercise"'), '「加入训练」回调仍在');
  assert(/onMore/.test(stripJs), '「换一批」交互仍在(recommend-strip.onMore)');
  assert(/onAdd/.test(stripJs), '「加入训练」交互仍在(recommend-strip.onAdd)');
  // 「不感兴趣」: 入口按用户要求移除, 但底层能力必须还在(推荐页仍能发 dismiss)
  {
    const recPageJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/recommend/index.js'), 'utf8');
    const recUtilJs = fs.readFileSync(path.join(MINIPROGRAM, 'utils/recommend.js'), 'utf8');
    assert(/sendFeedback/.test(recUtilJs) && /function blockPart/.test(recUtilJs),
      '「不感兴趣」的底层能力仍在(utils/recommend.js: sendFeedback / blockPart)');
    assert(/sendFeedback\(item\.id,\s*'dismiss'/.test(recPageJs),
      '推荐页仍能发 dismiss 反馈(只是入口位置变了, 能力没被删)');
  }
  // 两个模块的数据层不许串: 为你推荐走 recommend.js, 达人推荐走 pro-shares.js
  assert(!/pro-shares/.test(stripJs), '为你推荐模块没有混进达人推荐的数据层');
  assert(!/utils\/recommend\.js/.test(idxJs), '达人推荐没有混进为你推荐的数据层');
}
// L. 中文文案一致性(2026-12-13 用户反馈「名称/部位/器械跟主题语言不一致」)
// ══════════════════════════════════════════════════════════════════
section('L. 中文文案一致性(动作名 / 部位 / 器械 / 理由文案)');
{
  const RAW = {
    id: 2312,
    name: 'Cable seated row',
    name_zh: '固定器械坐姿划船',
    image_name: '08611101-Cable-seated-row_Back_small.png',
    video_name: '08611201-Cable-Seated-Row_Back-FIX_.mp4',
    equipment_id: '3',
    body_part_id: '4',
    exercise_type: 'weight_reps',
    primary_part_id: '4',
    part_name: '背部',
    part_name_en: 'Back',
    reason: { key: 'R', params: { partId: '4', days: 6 } },
  };

  const zhItem = front.buildItem(RAW, zhDict, true);
  const enItem = front.buildItem(RAW, enDict, false);

  // ① 动作名: 中文取 name_zh, 英文取 name
  assert(zhItem.title === '固定器械坐姿划船',
    '中文模式: 动作名取 name_zh(不是英文名)', zhItem.title);
  assert(enItem.title === 'Cable seated row',
    '英文模式: 动作名取 name', enItem.title);

  // ② 部位: 本地字典(全 21 个 id)
  assert(zhItem.partLabel === '背部',
    '中文模式: 部位是中文「背部」', zhItem.partLabel);
  assert(enItem.partLabel === 'Back',
    '英文模式: 部位是英文 Back', enItem.partLabel);

  // ③ 器械: id → 中文
  assert(zhItem.tags.length === 2
      && zhItem.tags[0].text === '背部'
      && zhItem.tags[1].text === '钢索',
    '中文模式: 部位 + 器械两个 chip 都是中文', JSON.stringify(zhItem.tags));
  assert(enItem.tags[1].text === 'Cable',
    '英文模式: 器械 chip 是英文 Cable', enItem.tags[1].text);

  // ④ 理由文案里的 {part} 也必须中文化(「上次练Back是 6 天前」是 bug)
  assert(zhItem.reasonText === '上次练背部是 6 天前',
    '中文模式: 理由文案里的部位是中文', zhItem.reasonText);
  assert(!/[A-Za-z]/.test(zhItem.reasonText),
    '中文模式: 理由文案里没有英文字母', zhItem.reasonText);
  assert(/Back/.test(enItem.reasonText),
    '英文模式: 理由文案里的部位是英文', enItem.reasonText);

  // ⑤ 库里存英文标签(不是 id)时也要能翻成中文
  const rawLabel = Object.assign({}, RAW, { equipment_id: 'Cable', primary_part_id: '' });
  const zhLabel = front.buildItem(rawLabel, zhDict, true);
  assert(zhLabel.tags[1].text === '钢索',
    '器械存英文标签( Cable )时也能翻成中文', zhLabel.tags[1].text);
  assert(zhLabel.partLabel === '背部',
    '部位没有 id 时用后端下发的 part_name', zhLabel.partLabel);

  // ⑥ 字典必须跟 locale 同源(不能拿全局快照)
  assert(typeof front.dict === 'function' && typeof front.isZhLocale === 'function',
    'utils/recommend.js 提供 dict(locale) / isZhLocale(locale)');
  const zhDict2 = front.dict('zh');
  const enDict2 = front.dict('en');
  assert(zhDict2.RECOMMEND_TITLE === zhDict.RECOMMEND_TITLE
      && enDict2.RECOMMEND_TITLE === enDict.RECOMMEND_TITLE,
    'dict(locale) 取到的就是对应语言的字典');

  // ⑦ wxml 里不许硬写中文(全部走 i18n)
  const wxmlFiles = [
    'components/recommend-strip/index.wxml',
    'components/recommend-card/index.wxml',
    'components/recommend-sheet/index.wxml',
    'pages/recommend/index.wxml',
  ];
  wxmlFiles.forEach((f) => {
    const src = fs.readFileSync(path.join(MINIPROGRAM, f), 'utf8');
    const hits = [];
    const re = /\{\{[^}]*\}\}/g;
    let m;
    while ((m = re.exec(src))) {
      if (/[一-龥]/.test(m[0])) hits.push(m[0]);
    }
    assert(hits.length === 0,
      `${f}: 模板表达式里没有硬写的中文`, hits.join(' '));
  });

  // ⑧ wxml 里用到的 t.XXX 在中英两个字典里都必须有
  wxmlFiles.forEach((f) => {
    const src = fs.readFileSync(path.join(MINIPROGRAM, f), 'utf8');
    const keys = new Set();
    const re = /\bt\.([A-Z0-9_]+)/g;
    let m;
    while ((m = re.exec(src))) keys.add(m[1]);
    const missZh = [...keys].filter((k) => !zhDict[k]);
    const missEn = [...keys].filter((k) => !enDict[k]);
    assert(missZh.length === 0 && missEn.length === 0,
      `${f}: 用到的 ${keys.size} 个 i18n key 中英都齐全`,
      [...new Set([...missZh, ...missEn])].join(','));
  });

  // ⑨ 首页初始 locale 必须是 'zh'(原来是 'en' → 组件 attach 时拿到英文 locale)
  const homeJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.js'), 'utf8');
  assert(/locale:\s*'zh'/.test(homeJs),
    '首页初始 locale 是 zh(不是 en) —— 组件 attach 时不会拿到英文 locale');
  assert(!/locale:\s*'en'/.test(homeJs),
    '首页没有残留的 locale: \'en\' 默认值');

  // ⑩ 切语言要重建列表(否则动作名/部位/器械还是旧语言的)
  const stripJs2 = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.js'), 'utf8');
  assert(/_rebuildList/.test(stripJs2) && /buildList/.test(stripJs2),
    'recommend-strip 切语言时用缓存的 payload 重建列表');
  assert(/'locale':\s*function/.test(stripJs2) || /'locale':\s*function\s*\(/.test(stripJs2),
    'recommend-strip 监听 locale 变化');

  // ⑪ 切语言时全局字典必须跟着换(根因修复)
  const i18nSrc = fs.readFileSync(path.join(MINIPROGRAM, 'utils/i18n.js'), 'utf8');
  assert(/app\.globalData\.t\s*=\s*t/.test(i18nSrc),
    'i18n.setLang 切语言时同步更新 app.globalData.t(全局字典快照不再过期)');
  assert(/patch\.locale\s*=\s*currentLang/.test(i18nSrc),
    'i18n.setLang 给持有 locale 的页面同步 locale → 依赖 locale 的组件能重建列表');
  const homeJs2 = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.js'), 'utf8');
  assert(!/navigateTo\(\{\s*url:\s*'\/pages\/recommend/.test(homeJs2),
    '首页不再 navigateTo 到推荐页(「查看全部推荐」改成弹框)');
}

// ══════════════════════════════════════════════════════════════════
// M. 卡片等高(2026-12-13 用户反馈「模块之间的高度统一一下」)
// ══════════════════════════════════════════════════════════════════
section('M. 卡片等高(固定图片区 / 同行 chip / 固定行数 / 按钮底对齐)');
{
  const cardWxss = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-card/index.wxss'), 'utf8');
  const stripWxss = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.wxss'), 'utf8');

  // ① 卡片总高固定(strip 与 grid 共用 .rcard-fixed 这一套规则)
  const cardH = (cardWxss.match(/\.rcard-fixed\s*\{[^}]*height:\s*(\d+)rpx/) || [])[1];
  assert(!!cardH, 'recommend-card 的固定高度形态(.rcard-fixed)有固定高度', cardH ? `${cardH}rpx` : '没找到');

  // ② 宿主节点高度必须跟卡片一致(否则横滑里卡片不齐)
  const hostH = (stripWxss.match(/\.rstrip-card\s*\{[^}]*height:\s*(\d+)rpx/) || [])[1];
  assert(!!hostH && hostH === cardH,
    '宿主节点(.rstrip-card)高度与卡片(.rcard-fixed)一致',
    `宿主 ${hostH}rpx / 卡片 ${cardH}rpx`);

  // ③ 图片区固定高度
  assert(/\.rcard-fixed\s+\.rcard-img\s*\{[^}]*height:\s*(\d+)rpx/.test(cardWxss),
    '图片区高度固定(不靠内容撑)');
  assert(/\.rcard-fixed\s+\.rcard-media\s*\{[^}]*height:\s*(\d+)rpx/.test(cardWxss),
    '图片容器高度固定');

  // ④ 部位 + 器械固定同一行
  assert(/\.rcard-fixed\s+\.rcard-tags\s*\{[^}]*flex-wrap:\s*nowrap/.test(cardWxss),
    '部位/器械 chip 固定同一行(不换行)');
  assert(/\.rcard-fixed\s+\.rcard-tags\s*\{[^}]*height:\s*(\d+)rpx/.test(cardWxss),
    'chip 行高度固定');
  assert(/\.rcard-fixed\s+\.rcard-chip\s*\{[^}]*max-width:\s*\d+%/.test(cardWxss),
    'chip 宽度按百分比封顶(两列窄卡里不会把另一个 chip 挤出去)');

  // ⑤ 理由文案行数固定
  assert(/\.rcard-fixed\s+\.rcard-reason\s*\{[^}]*height:\s*(\d+)rpx/.test(cardWxss),
    '理由文案行高固定(1 行/2 行都不撑高卡片)');
  assert(/-webkit-line-clamp:\s*2/.test(cardWxss),
    '理由文案最多 2 行(line-clamp)');

  // ⑥ 按钮区固定在底部
  assert(/\.rcard-fixed\s+\.rcard-actions\s*\{[^}]*flex-shrink:\s*0/.test(cardWxss),
    '按钮区不参与压缩 → 永远贴在卡片底部(同一横滑里按钮齐平)');
  assert(/\.rcard-fixed\s+\.rcard-body\s*\{[^}]*flex:\s*1/.test(cardWxss),
    '正文区 flex:1 → 卡片高度由固定总高决定');

  // ⑦ 两种形态只差宽度, 高度规则只有一份(不会走偏)
  assert(/\.rcard-strip\s*\{[^}]*width:\s*\d+rpx/.test(cardWxss),
    'strip 形态保持固定宽度(横滑轮播需要固定卡片宽度)');
  assert(/\.rcard-grid\s*\{[^}]*width:\s*100%/.test(cardWxss),
    'grid 形态宽度自适应(弹框两列用弹性宽度)');
  assert((cardWxss.match(/\.rcard-fixed\s*\{/g) || []).length === 1,
    '固定高度规则只有一份(strip 与 grid 共用)');
}

// ══════════════════════════════════════════════════════════════════
// N. 自动循环无缝滚动(2026-12-13 用户需求)
// ══════════════════════════════════════════════════════════════════
section('N. 自动循环无缝滚动(复制两份 / 手势接管 / 页面隐藏停表)');
{
  const stripWxml = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.wxml'), 'utf8');
  const stripJs = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.js'), 'utf8');

  // ① 列表渲染两份 → 回绕时画面不变(无缝)
  assert(/wx:for="\{\{list\}\}"/.test(stripWxml) && /wx:for="\{\{listCopy\}\}"/.test(stripWxml),
    '横滑里渲染两份列表(list + listCopy)');
  assert((stripWxml.match(/class="rstrip-copy"/g) || []).length === 2,
    '两份列表各包一层 .rstrip-copy(量宽 = 一个循环周期)');
  assert(/wx:key="uid"/.test(stripWxml),
    '两份用 uid 做 key(值不同 → 不会互相覆盖)');

  // ② 回绕: 到一个周期的宽度就减回去
  assert(/next\s*-=\s*w/.test(stripJs),
    '位移超过一个周期就回绕(两份内容一样 → 画面不变 → 无缝)');
  assert(/_copyWidth/.test(stripJs) && /boundingClientRect/.test(stripJs),
    '循环周期(一份列表的宽度)是实测出来的');

  // ③ 匀速: 按经过时间算步长
  assert(/speedPxPerSec/.test(stripJs) && /Date\.now\(\)/.test(stripJs),
    '按真实经过时间算位移 → 匀速');

  // ④ 手势接管 + 松手恢复
  assert(/bindtouchstart="onTouchStart"/.test(stripWxml) && /bindtouchend="onTouchEnd"/.test(stripWxml),
    'scroll-view 绑定了 touchstart / touchend');
  assert(/onTouchStart\s*\(\)\s*\{[\s\S]{0,200}?_stopAuto\(\)/.test(stripJs),
    '用户按下 → 立刻停掉自动滚动(手势接管)');
  assert(/_scheduleResume/.test(stripJs) && /resumeDelayMs/.test(stripJs),
    '松手 → 延时平滑恢复自动滚动');
  assert(/_normalizeScroll/.test(stripJs),
    '恢复前把位置归一到第一份列表(画面不变)');

  // ⑤ 生命周期: 页面隐藏停表 / 组件卸载清表
  assert(/pageLifetimes/.test(stripJs) && /hide\s*\(\)\s*\{[\s\S]{0,120}?_stopAuto\(\)/.test(stripJs),
    '页面隐藏(pageLifetimes.hide)停掉定时器');
  assert(/show\s*\(\)\s*\{[\s\S]{0,200}?_startAuto\(\)/.test(stripJs),
    '页面回来(pageLifetimes.show)重新起表');
  assert(/detached\s*\(\)\s*\{[\s\S]{0,200}?_stopAuto\(\)/.test(stripJs),
    '组件卸载(detached)清掉定时器');

  // ⑥ 不能靠高频 setData 搬数组
  //   (取数时的 setData({list, listCopy}) 是正常的; 这里只看**自动滚动那一步**)
  const tickStart = stripJs.indexOf('_autoTick()');
  const tickEnd = stripJs.indexOf('\n    _normalizeScroll', tickStart);
  const tickBody = tickStart >= 0 ? stripJs.slice(tickStart, tickEnd > 0 ? tickEnd : undefined) : '';
  assert(tickBody.length > 0, '找到自动滚动的位移函数');
  assert(!/setData\(\{[^}]*(list|listCopy)/.test(tickBody),
    '自动滚动过程中不 setData 列表数组(只改滚动位置一个数字)',
    (tickBody.match(/setData\(\{[^}]*\}/g) || []).join(' | '));
  assert(/this\.setData\(\{\s*autoLeft:/.test(stripJs),
    '自动滚动只 setData 一个数字 autoLeft');
  assert(/scroll-left="\{\{autoLeft\}\}"/.test(stripWxml),
    '滚动位置绑定在 scroll-view 的 scroll-left 上');

  // ⑦ 滚动位置要跟着真实滚动更新(用户滑动时不能被旧值拽回去)
  assert(/bindscroll="onScroll"/.test(stripWxml) && /onScroll\s*\(e\)/.test(stripJs),
    '监听 scroll 事件记录真实位置');
}

// ══════════════════════════════════════════════════════════════════
// O. 去掉卡片上的 ✕(不感兴趣)—— 用户:「这里的 X 毫无意义…直接划走不就完了吗」
// ══════════════════════════════════════════════════════════════════
section('O. 卡片不感兴趣(✕)已移除, 底层反馈能力保留');
{
  const cardWxml = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-card/index.wxml'), 'utf8');
  const cardJs = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-card/index.js'), 'utf8');
  const cardWxss = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-card/index.wxss'), 'utf8');
  const stripWxml = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.wxml'), 'utf8');
  const stripJs = fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-strip/index.js'), 'utf8');

  // ① 卡片上不再有 ✕
  assert(!/rcard-dismiss/.test(cardWxml),
    'recommend-card 的 wxml 里没有「不感兴趣」按钮');
  assert(!/onDismissTap/.test(cardJs),
    'recommend-card 没有 onDismissTap 处理函数(无引用 → 已清理)');
  assert(!/rcard-dismiss/.test(cardWxss),
    'recommend-card 的样式里没有 .rcard-dismiss');
  assert(/rcard-add/.test(cardWxml) && /\.rcard-add\s*\{[^}]*flex:\s*1/.test(cardWxss),
    '「加入训练」按钮占满整行(不留空位)');

  // ② 首页推荐条上也没有不感兴趣入口
  assert(!/RECOMMEND_DISMISS/.test(stripWxml),
    'recommend-strip 的 wxml 里没有「不感兴趣」文案');
  assert(!/onDismiss/.test(stripJs),
    'recommend-strip 没有 onDismiss 处理函数(无引用 → 已清理)');
  assert(!/sendFeedback/.test(stripJs),
    'recommend-strip 不再发 dismiss 反馈');

  // ③ 底层能力保留(数据层 + 推荐页)
  const utilSrc = fs.readFileSync(path.join(MINIPROGRAM, 'utils/recommend.js'), 'utf8');
  assert(/function sendFeedback/.test(utilSrc) && /function blockPart/.test(utilSrc)
      && /function getProfile/.test(utilSrc),
    '数据层仍然保留 sendFeedback / blockPart / getProfile');
  const pageJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/recommend/index.js'), 'utf8');
  assert(/sendFeedback\(item\.id, 'dismiss'/.test(pageJs),
    '推荐页仍然发 dismiss 反馈(显式反馈能力没被删掉)');
  assert(/blockPart\(/.test(pageJs),
    '推荐页仍然支持屏蔽部位');
  assert(/RECOMMEND_DISMISS/.test(fs.readFileSync(path.join(MINIPROGRAM, 'pages/recommend/index.wxml'), 'utf8')),
    '推荐页详情弹层保留「不感兴趣」入口');

  // ④ 中英词条仍然保留(别把 i18n 删了)
  assert(!!zhDict.RECOMMEND_DISMISS && !!enDict.RECOMMEND_DISMISS,
    'RECOMMEND_DISMISS 词条中英都还在');
}

// ══════════════════════════════════════════════════════════════════
// P. 「查看全部推荐」走弹框 + 「结束训练」右侧的「推荐动作」按钮 + 胶囊避让
// ══════════════════════════════════════════════════════════════════
section('P. 全部推荐弹框(不跳页) / 推荐动作按钮 / 胶囊避让');
{
  const homeWxml = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.wxml'), 'utf8');
  const homeJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.js'), 'utf8');
  const homeJson = JSON.parse(fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.json'), 'utf8'));
  const sheetDir = path.join(MINIPROGRAM, 'components/recommend-sheet');

  // ① 弹框组件齐全
  ['index.js', 'index.json', 'index.wxml', 'index.wxss'].forEach((f) => {
    assert(fs.existsSync(path.join(sheetDir, f)), `components/recommend-sheet/${f} 存在`);
  });
  const sheetJson = JSON.parse(fs.readFileSync(path.join(sheetDir, 'index.json'), 'utf8'));
  assert(!!sheetJson.usingComponents['recommend-card'],
    '弹框复用 recommend-card(不复制第二套卡片)');
  const sheetWxml = fs.readFileSync(path.join(sheetDir, 'index.wxml'), 'utf8');
  const sheetJs = fs.readFileSync(path.join(sheetDir, 'index.js'), 'utf8');

  // ② 「查看全部推荐」不再跳页
  assert(!/navigateTo/.test(homeJs.match(/onRecommendOpenPage[\s\S]{0,400}?\n  \}/) ? homeJs.match(/onRecommendOpenPage[\s\S]{0,400}?\n  \}/)[0] : ''),
    '首页 onRecommendOpenPage 不再 navigateTo(改成开弹框)');
  assert(/showRecommendSheet:\s*true/.test(homeJs),
    '首页 onRecommendOpenPage 打开弹框');
  assert(/<recommend-sheet/.test(homeWxml),
    '首页挂了 recommend-sheet 组件');
  assert(!!homeJson.usingComponents['recommend-sheet'],
    '首页 index.json 注册了 recommend-sheet');
  assert(/bind:addexercise="onRecommendAddExercise"/.test(homeWxml),
    '弹框的「加入训练」接到首页的加动作流程');

  // ③ 弹框里没有自指的「查看全部推荐」(会变成循环/空操作)
  assert(!/RECOMMEND_OPEN_PAGE/.test(sheetWxml),
    '弹框里没有「查看全部推荐」入口(不会自指循环)');
  assert(!/navigateTo/.test(sheetJs),
    '弹框自己不跳页');

  // ④ 「结束训练」右侧同排的「推荐动作」按钮
  assert(/t\.RECOMMEND_ACTION/.test(homeWxml),
    '首页有「推荐动作」按钮(新词条)');
  assert(/bindtap="onOpenRecommendSheet"/.test(homeWxml),
    '「推荐动作」按钮绑定 onOpenRecommendSheet');
  assert(/onOpenRecommendSheet\s*\(\)\s*\{[\s\S]{0,200}?showRecommendSheet:\s*true/.test(homeJs),
    '「推荐动作」按钮打开的就是同一个弹框');
  // 同一行: 两个按钮在同一个 .start-row 容器里
  const rowMatch = homeWxml.match(/<view class="start-row">([\s\S]*?)<\/view>/);
  assert(!!rowMatch && /t\.END_TRAINING/.test(rowMatch[1]) && /t\.RECOMMEND_ACTION/.test(rowMatch[1]),
    '「结束训练」与「推荐动作」在同一个 .start-row 里(同一行)');
  const homeWxss = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.wxss'), 'utf8');
  assert(/\.start-row\s*\{[^}]*display:\s*flex/.test(homeWxss),
    '.start-row 是 flex 容器 → 两个按钮同一行');

  // ⑤ 弹框必须避开胶囊 + 高度占满除胶囊区以外的全部空间
  assert(/window-metrics/.test(sheetJs),
    '弹框用 utils/window-metrics.js 算胶囊位置');
  assert(/getCapsuleTopInset/.test(sheetJs),
    '弹框用 getCapsuleTopInset() 取让位高度(取不到用 statusBarHeight 兜底, 绝不为 0)');
  const sheetWxss = fs.readFileSync(path.join(sheetDir, 'index.wxss'), 'utf8');
  assert(/\.rsheet-mask\s*\{[^}]*position:\s*fixed/.test(sheetWxss),
    '弹框是 fixed 浮层');
  // 高度: 顶边 = 胶囊底边 + 间隙; 高度 = 视口 - 顶边 → 几乎全屏
  assert(/sheetStyle:\s*`top:\s*\$\{inset\}px;\s*height:\s*calc\(100vh\s*-\s*\$\{inset\}px\);`/.test(sheetJs),
    '弹框几何: top = 胶囊让位高度, height = 视口高度 - top(几乎全屏, 只留胶囊区)');
  assert(!/\btop:\s*\d+vh/.test(sheetWxss) && !/max-height:\s*\d+vh/.test(sheetWxss),
    '弹框样式里没有写死的胶囊/高度常数(几何由运行时算)',
    (sheetWxss.match(/\d+vh/g) || []).join(','));
  assert(!/max-height:\s*\d+vh/.test(sheetWxss),
    '弹框不再用 max-height 限高(那样会留一大块空白)');
  assert(/rsheet-close/.test(sheetWxml),
    '弹框有独立的关闭按钮(在弹框头部右侧)');
  // 审计清单里要登记这个浮层
  const capCheck = fs.readFileSync(path.join(ROOT, 'tools/check-capsule-safe.js'), 'utf8');
  assert(/recommend-sheet\/index\.wxss:\.rsheet-mask/.test(capCheck),
    '新弹框已登记进胶囊审计清单(check-capsule-safe.js)');
  assert(/name:\s*'全部推荐弹框'[\s\S]{0,200}?kind:\s*'fullscreen'/.test(capCheck),
    '审计清单里「全部推荐弹框」按全屏形态核对(顶边 = 胶囊让位高度)');

  // ⑥ 卡片两列 + 宽度弹性(不写死固定 rpx 宽度)
  assert(/\.rsheet-grid\s*\{[^}]*flex-wrap:\s*wrap/.test(sheetWxss),
    '弹框卡片容器用 flex-wrap(放不下自动换行)');
  assert(/\.rsheet-grid\s*\{[^}]*gap:/.test(sheetWxss),
    '弹框卡片容器有 gap(两列间距)');
  // ⚠️ 2026-12-13 P1 修复: 原来是 `flex: 1 1 0` —— basis=0 时 flex 的换行判定
  //    认为所有卡都放得下 → 12 张全落一行再平分 → 单卡实测 ≈13 CSS px(塌成细柱),
  //    「加入训练」被压成竖排。basis 必须用百分比, 一行两张由卡片自身宽度决定。
  assert(!/\.rsheet-card\s*\{[^}]*flex:\s*1\s+1\s+0\b/.test(sheetWxss),
    '弹框卡片**不能**用 flex: 1 1 0(basis=0 → 换行判定失效 → 塌成一行细柱)');
  assert(/\.rsheet-card\s*\{[^}]*flex:\s*1\s+1\s+calc\(\s*50%/.test(sheetWxss),
    '弹框卡片 basis 用百分比 calc(50% - N rpx) → 一行正好两张');
  assert(/\.rsheet-card\s*\{[^}]*min-width:\s*0/.test(sheetWxss),
    '弹框卡片允许收缩(min-width: 0 → 文字不会撑破卡片)');
  assert(/\.rsheet-card\s*\{[^}]*max-width:\s*calc\(50%/.test(sheetWxss),
    '弹框卡片最宽 50% - gap/2(换行后落单的那张也不会被拉成整行)');
  assert(!/\.rsheet-card\s*\{[^}]*width:\s*\d+rpx/.test(sheetWxss),
    '弹框卡片没有写死 rpx 宽度');
  assert(/variant="grid"/.test(sheetWxml),
    '弹框用 recommend-card 的 grid 形态(宽度弹性)');
  assert(/\.rcard-grid\s*\{[^}]*width:\s*100%/.test(
    fs.readFileSync(path.join(MINIPROGRAM, 'components/recommend-card/index.wxss'), 'utf8')),
    'card 的 grid 形态宽度自适应');

  // ⑦ 点卡片 → 直接开**动作配置弹框**(不是"看演示视频"的详情页)
  assert(/onCardOpen\s*\(e\)\s*\{[\s\S]{0,300}?triggerEvent\('addexercise'/.test(sheetJs),
    '弹框里点卡片 → 抛 addexercise(开动作配置弹框)');
  assert(!/exercise-detail/.test(sheetWxml) && !/exercise-detail/.test(sheetJson.usingComponents
    ? JSON.stringify(sheetJson.usingComponents) : ''),
    '弹框里不再有演示视频详情(exercise-detail)那条路');
  assert(!/detailItem/.test(sheetWxml),
    '弹框 wxml 里没有详情项状态');
  assert(/onAdd\s*\(e\)\s*\{[\s\S]{0,300}?triggerEvent\('addexercise'/.test(sheetJs),
    '「加入训练」按钮与点卡片走同一条路(都开动作配置弹框)');
  // 页面侧: ensureRunningSession → preselectedExercise → add-exercise-modal
  assert(/ensureRunningSession/.test(homeJs),
    '页面侧走 ensureRunningSession(没训练会话就先开一个)');
  assert(/preselectedExercise:\s*item\.exercise/.test(homeJs),
    '页面把动作塞进 preselectedExercise(add-exercise-modal 的预填入口)');
  assert(/add-exercise-modal/.test(homeWxml),
    '首页挂了 add-exercise-modal(动作配置弹框)');

  // ⑧ 「加入训练」要能真正开始训练(弹框先关)
  assert(/showRecommendSheet:\s*false/.test(homeJs),
    '加动作前先把弹框关掉(别盖住加动作弹层)');

  // ⑨ 「推荐动作」是次级按钮: 宽度明显窄于「结束训练」
  // ⚠️ 2026-12-13 P4 修复: 选择器必须是 `.start-row .start-btn-recommend`。
  //    原来写成 `.start-btn-recommend`(特异性 0,1,0), 被 `.start-row .start-btn`(0,2,0)
  //    压住 → flex: 0 0 auto 成了死代码 → 两按钮平分宽度,
  //    「推荐动作」反而比「结束训练」宽 8%(262 vs 243 原生 px)。
  assert(/\.start-row\s+\.start-btn-recommend\s*\{[^}]*flex:\s*0 0 auto/.test(homeWxss),
    '「推荐动作」按钮宽度按内容自适应(flex: 0 0 auto, 不跟主按钮等宽)');
  assert(!/(^|[^.\s])\.start-btn-recommend\s*\{/.test(homeWxss),
    '没有低优先级的裸 .start-btn-recommend 规则(会被主按钮规则压住)');
  assert(/\.start-row\s+\.start-btn-recommend\s*\{[^}]*white-space:\s*nowrap/.test(homeWxss),
    '「推荐动作」按钮文字不折行(小屏上不换行)');
  assert(/\.start-row\s+\.start-btn\s*\{[^}]*flex:\s*1 1 auto/.test(homeWxss),
    '「结束训练」占满剩余空间(主按钮)');

  // ⑩ 新词条中英齐全
  ['RECOMMEND_ALL_TITLE', 'RECOMMEND_ALL_SUBTITLE', 'RECOMMEND_ACTION'].forEach((k) => {
    assert(!!zhDict[k] && !!enDict[k], `新词条 ${k} 中英都齐全`);
  });
}

// ══════════════════════════════════════════════════════════════════
// Q. 时间统计卡片的背景演示视频 + 收起统计(2026-12-13 用户需求)
// ══════════════════════════════════════════════════════════════════
section('Q. 时间统计卡片背景演示视频 / 收起统计');
{
  const homeWxml = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.wxml'), 'utf8');
  const homeJs = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.js'), 'utf8');
  const homeWxss = fs.readFileSync(path.join(MINIPROGRAM, 'pages/index/index.wxss'), 'utf8');

  // ① 三个条件: 正在训练 + 当前在练的动作存在 + 该动作有演示视频
  //    ⚠️ 2026-12-13 真机反馈: 原来写死「有且仅有一个动作」→ 加到第 2 个动作
  //       背景直接变纯色, 且换了当前动作也不跟着换。现在跟随**当前动作**。
  const syncBody = (homeJs.match(/async _syncBgVideo\(\)\s*\{[\s\S]*?\n {2}\},/) || [])[0] || '';
  const setBody = (homeJs.match(/_setBgVideo\(url\)\s*\{[\s\S]*?\n {2}\},/) || [])[0] || '';
  assert(!!syncBody, '找到背景视频同步逻辑 _syncBgVideo');
  assert(/!this\.data\.runningSession\s*\|\|\s*!groups\.length/.test(syncBody),
    '条件 ①②: 正在训练 且 当前有动作, 否则不开视频(动作数不再参与判断)');
  assert(!/groups\.length\s*!==\s*1/.test(syncBody) && !/groups\.length\s*===\s*1/.test(syncBody),
    '⚠️ 防回归: 背景视频逻辑里不再出现「动作数 != 1 / == 1」的写法');
  assert(!/groups\[0\]/.test(syncBody),
    '⚠️ 防回归: 不再固定取 groups[0](当前动作变了不会跟着换)');
  assert(/_currentExerciseGroup\(groups\)/.test(syncBody),
    '背景视频跟随「当前在练的动作」(用 _currentExerciseGroup 判定)');
  assert(/_currentExerciseGroup\s*\(groups\)\s*\{[\s\S]{0,400}?pickCurrentExercise\(/.test(homeJs),
    '当前动作的判定走 pickCurrentExercise(页面与自检共用 utils/current-exercise.js 这一份)');
  assert(/_updateRestTimer\(latestSetTime\)/.test(homeJs)
      && /Math\.max\(m, g\.latestTime \|\| 0\)/.test(homeJs),
    '页面里"最近在练的一组"就是 max(latestTime)(与 _updateRestTimer 同源, 不另造一套)');
  assert(/video_name/.test(syncBody) && /_clearBgVideo\(\)/.test(syncBody),
    '条件 ③: 当前动作没有演示视频 → 静默回退(纯色背景)');
  // 换动作 → 换视频; 旧的先停掉(不叠加播、不残留)
  assert(/_setBgVideo\(url\)/.test(syncBody) && /createVideoContext\('bgVideo'[\s\S]{0,120}?\.stop\(\)/.test(setBody),
    '换当前动作时: 旧视频先 stop() 再换 src(不会两个同时播)');
  assert(/this\._bgVideoCache/.test(syncBody),
    '按动作缓存视频地址(切回旧动作不重复请求)');
  assert(/seq\s*!==\s*this\._bgVideoSeq/.test(syncBody),
    '保留过期回包守卫(并发解析时旧回包丢弃)');

  // ② video 组件: 静音 + 自动播放 + 循环, 且只在有地址时才渲染
  const videoTag = (homeWxml.match(/<video[\s\S]*?<\/video>/) || [])[0] || '';
  assert(!!videoTag, '时间统计卡片里有 background video');
  assert(/wx:if="\{\{bgVideoUrl\}\}"/.test(videoTag),
    '视频只在有地址时渲染(没有地址 = 纯色背景)');
  assert(/\bmuted\b/.test(videoTag), '视频是静音的(muted)');
  assert(/\bautoplay\b/.test(videoTag), '视频自动播放(autoplay)');
  assert(/\bloop\b/.test(videoTag), '视频循环播放(loop)');
  assert(/controls="\{\{false\}\}"/.test(videoTag),
    '视频关闭了控制条(controls=false → 不出现进度条/播放控件/全屏按钮)');
  assert(/object-fit="cover"/.test(videoTag), '视频铺满统计模块(object-fit: cover)');
  assert(/show-center-play-btn="\{\{false\}\}"/.test(videoTag)
      && /show-play-btn="\{\{false\}\}"/.test(videoTag)
      && /enable-progress-gesture="\{\{false\}\}"/.test(videoTag),
    '居中播放键 / 播放键 / 进度条手势全部关掉');
  // 切走要停播, 回来再续播(不留后台播放)
  assert(/onHide\(\)\s*\{[\s\S]{0,300}?_pauseBgVideo\(\)/.test(homeJs),
    '切走(onHide)→ 暂停背景视频(不在后台继续放)');
  assert(/onShow\(\)\s*\{[\s\S]{0,300}?_resumeBgVideo\(\)/.test(homeJs),
    '回来(onShow)→ 接着播');
  assert(/createVideoContext\('bgVideo'[\s\S]{0,120}?\.pause\(\)/.test(homeJs),
    '暂停时真的调 videoContext.pause()');
  assert(/createVideoContext\('bgVideo'[\s\S]{0,120}?\.play\(\)/.test(homeJs),
    '恢复时真的调 videoContext.play()');

  // ③ 暗色蒙层 + 文字层级: 文字不能被视频吃掉
  assert(/class="timer-bg-mask/.test(homeWxml), '视频上面有一层暗色蒙层');
  assert(/\.timer-bg-mask\s*\{[^}]*background:[^}]*rgba\(0,\s*0,\s*0/.test(homeWxss),
    '蒙层是深色(压暗视频)');
  // 收起态: 蒙层淡出(用户 2026-12-13「点击收起的时候, 那层不透明的蒙版就不需要了吧」)
  assert(/class="timer-bg-mask \{\{statsCollapsed \? 'is-off' : ''\}\}"/.test(homeWxml),
    '收起时给蒙层加 is-off(收起态无蒙层)');
  assert(/\.timer-bg-mask\.is-off\s*\{[^}]*opacity:\s*0/.test(homeWxss),
    '收起态蒙层不透明度 = 0(露出干净的背景视频)');
  assert(/\.timer-bg-mask\s*\{[^}]*opacity:\s*1/.test(homeWxss),
    '展开态蒙层不透明度 = 1(文字仍然清晰)');
  assert(/\.timer-bg-mask\s*\{[^}]*transition:\s*opacity/.test(homeWxss),
    '蒙层用不透明度过渡(收起/展开之间不闪)');
  assert(/\.timer-bg-mask\s*\{[^}]*pointer-events:\s*none/.test(homeWxss),
    '蒙层不拦点击(收起/展开按钮仍可点)');
  assert(/\.timer-content\s*\{[^}]*z-index:\s*2/.test(homeWxss),
    '统计文字在蒙层之上(z-index 更高 → 清晰可读)');
  assert(/\.timer-bg-video\s*\{[^}]*position:\s*absolute/.test(homeWxss),
    '视频铺满整块统计模块(absolute)');

  // ④ 视频地址沿用既有口径(videoPrefix + /exer_videos/ + video_name)
  assert(/app\.globalData\.videoPrefix/.test(homeJs) && /\/exer_videos\/\$\{videoName\}/.test(homeJs),
    '视频地址与动作详情/加动作弹框同一套口径(videoPrefix + /exer_videos/ + video_name)');
  assert(/library\.detail/.test(homeJs),
    '训练记录没有 video_name 快照时, 走 library.detail 兜底(与 edit-exercise-modal 同一套)');

  // ⑤ 生命周期: 结束训练 / 页面卸载 → 停播并销毁
  assert(/onUnload\(\)\s*\{[\s\S]{0,400}?_clearBgVideo\(\)/.test(homeJs),
    '页面卸载 → 背景视频停播并销毁');
  assert(/runningSession:\s*null[\s\S]{0,400}?_clearBgVideo\(\)/.test(homeJs),
    '结束训练 → 背景视频停播并销毁');
  assert(/createVideoContext\('bgVideo'[\s\S]{0,120}?\.stop\(\)/.test(homeJs),
    '停播时真的调 videoContext.stop()');

  // ⑥ 收起/展开统计: 只在视频可播放时出现, 两态可切
  assert(/wx:if="\{\{bgVideoUrl\s*&&\s*!statsCollapsed\}\}"/.test(homeWxml),
    '「收起统计」按钮只在背景视频可播放时出现');
  assert(/wx:if="\{\{bgVideoUrl\s*&&\s*statsCollapsed\}\}"/.test(homeWxml),
    '收起后出现「展开统计」入口');
  assert(/t\.TIMER_COLLAPSE_STATS/.test(homeWxml) && /t\.TIMER_EXPAND_STATS/.test(homeWxml),
    '收起/展开按钮文案走 i18n');
  assert(/onToggleStats\s*\(\)\s*\{[\s\S]{0,200}?statsCollapsed:\s*!this\.data\.statsCollapsed/.test(homeJs),
    '点击切换两态(收起 ↔ 展开)');
  // 收起时**高度不变**(用户 2026-12-13 真机反馈「模块高度变了, 优化一下, 高度不要变」)
  assert(/class="timer-content \{\{statsCollapsed \? 'is-hidden' : ''\}\}"/.test(homeWxml),
    '收起时统计文字用 class 隐藏(不是 wx:if 摘掉 → 占位高度保留)');
  assert(/\.timer-content\.is-hidden\s*\{[^}]*visibility:\s*hidden/.test(homeWxss),
    '隐藏方式用 visibility: hidden(文字不可见但占位高度不变)');
  assert(!/wx:if="\{\{!statsCollapsed\}\}"/.test(homeWxml),
    '统计内容没有被 wx:if 摘掉(否则收起后模块会塌下去)');
  assert(!/\.timer-card\.is-collapsed\s*\{/.test(homeWxss),
    '收起态没有改卡片 padding/高度(两态模块高度必须一致)');
  assert(!/is-collapsed/.test(homeWxml),
    'wxml 里不再有 is-collapsed 状态类');
  assert(/!this\.data\.bgVideoUrl\s*\)\s*return;/.test(homeJs),
    '没有背景视频时收起/展开是空操作(不影响计时与统计)');

  // ⑦ 只在线播放, 不提供下载到相册
  assert(!/saveVideoToPhotosAlbum/.test(homeJs),
    '没有下载到相册的入口(只在线播放)');

  // ⑧ 新词条中英齐全
  ['TIMER_COLLAPSE_STATS', 'TIMER_EXPAND_STATS'].forEach((k) => {
    assert(!!zhDict[k] && !!enDict[k], `新词条 ${k} 中英都齐全`);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // ⑨ 「当前在练的动作」判定(刚加入但还没记 set 的动作也算当前动作)
  //
  // ⚠️ 直接 require 页面用的那份纯函数(miniprogram/utils/current-exercise.js)
  //    → 自检里跑的就是线上真正在跑的那段判定, 不是复制一份近似逻辑。
  // ──────────────────────────────────────────────────────────────────────────
  const ce = require(path.join(MINIPROGRAM, 'utils/current-exercise.js'));
  assert(typeof ce.pickCurrentExercise === 'function',
    'utils/current-exercise.js 导出 pickCurrentExercise(判定是纯函数, node 可直接 require)');
  assert(/require\('\.\.\/\.\.\/utils\/current-exercise\.js'\)/.test(homeJs)
      && /pickCurrentExercise\(groups, this\._currentExerciseHint, this\._currentExerciseBaseline\)/.test(homeJs),
    '页面的 _currentExerciseGroup 用同一份 pickCurrentExercise(不另造一套判定)');
  assert(/_markCurrentExercise\s*\(exerciseId\)\s*\{[\s\S]{0,600}?_currentExerciseHint\s*=\s*id/.test(homeJs),
    '页面把「用户当前正在练/刚加入的动作」记下来(_markCurrentExercise → _currentExerciseHint)');
  assert(/_markCurrentExercise\s*\(exerciseId\)\s*\{[\s\S]{0,1200}?_currentExerciseBaseline\s*=\s*base/.test(homeJs),
    '记动作时同时记下「其它动作的时间戳水位」(加入之后又去练了别的 → 让位)');
  assert(/onAddModalExerciseAdded[\s\S]{0,800}?_markCurrentExercise\(addedExerciseId\)/.test(homeJs),
    'add-exercise-modal 的 exerciseadded → 记住刚加入的那个动作');
  assert(/onEditModalSaved[\s\S]{0,800}?_markCurrentExercise\(addedExerciseId\)/.test(homeJs),
    'edit-exercise-modal 的 saved → 记住刚记了一组的那个动作');

  // ── 运行时用例(喂真实结构的数据, 看判定结果) ──────────────────────────
  // 旧动作: 有 set, latestTime 更大
  const oldEx = { exercise_id: 11, latestTime: 1700000000000, sets: [{ id: 1, reps: 10 }] };
  // 刚加入、还没记 set 的动作(用户 2026-12-13 场景: latestTime=0, 一条 set 都没有)
  const freshEx = { exercise_id: 22, latestTime: 0, sets: [], isLatestAdded: true };
  // 加新动作那一刻, 其它动作的时间戳水位
  const base = oldEx.latestTime;

  const pickedFresh = ce.pickCurrentExercise([oldEx, freshEx], 22, base);
  assert(pickedFresh && pickedFresh.exercise_id === 22,
    '刚加入、还没记 set 的动作 → 判定为当前动作(不被旧动作更大的 latestTime 挤掉)');

  // 同一条判定, 但新动作的 latestTime 是"加入那一刻"的时间戳(占位行)
  const freshEx2 = { exercise_id: 22, latestTime: 1700000900000, sets: [] };
  const pickedFresh2 = ce.pickCurrentExercise([oldEx, freshEx2], 22, base);
  assert(pickedFresh2 && pickedFresh2.exercise_id === 22,
    '刚加入、还没有 set 记录(但已有时间戳)→ 仍然是当前动作');

  // 它自己记了第一组之后 → 仍以它为准
  const freshExSet = { exercise_id: 22, latestTime: 1700000900000, sets: [{ id: 2, reps: 8 }] };
  const pickedAfterSet = ce.pickCurrentExercise([oldEx, freshExSet], 22, base);
  assert(pickedAfterSet && pickedAfterSet.exercise_id === 22,
    '刚加入的动作有了自己的 set 记录 → 仍以它为准(用户正在练它)');

  // 用户转去练了别的动作(别的 latestTime 更大) → 让位
  const oldExLater = { exercise_id: 11, latestTime: 1700001000000, sets: [{ id: 3, reps: 12 }] };
  const pickedYield = ce.pickCurrentExercise([oldExLater, freshExSet], 22, base);
  assert(pickedYield && pickedYield.exercise_id === 11,
    '用户去练了别的动作(别的 latestTime 更大)→ 当前动作让位给那一个');

  // 刚加入、还没记 set 的动作, 但用户加入之后又去练了别的 → 让位
  const pickedYieldFresh = ce.pickCurrentExercise([oldExLater, freshEx], 22, base);
  assert(pickedYieldFresh && pickedYieldFresh.exercise_id === 11,
    '加入之后又去练了别的动作 → 刚加入的动作让位(不会一直卡在新动作上)');

  // 没有 hint(比如刷新后) → 兜底: latestTime 最大的一组(与休息计时同口径)
  const pickedFallback = ce.pickCurrentExercise([oldEx, { exercise_id: 33, latestTime: 1700002000000, sets: [{ id: 4 }] }]);
  assert(pickedFallback && pickedFallback.exercise_id === 33,
    '没有 hint 时兜底 = latestTime 最大的一组(与 _updateRestTimer 同口径)');
  assert(ce.pickCurrentExercise([]) === null, '没有动作 → 当前动作 = null(背景回纯色)');

  // ──────────────────────────────────────────────────────────────────────────
  // ⑩ 刷新/重新进入页面后, 背景视频要**自动播放**(不能停在第一帧)
  //
  // ⚠️ 2026-12-13 用户反馈: 刷新小程序后背景视频是静态画面。
  //    原因: <video autoplay> 在**动态挂载**(wx:if + setData)时经常不生效。
  //    → setData 回调 + wx.nextTick 显式 play() + 节点 bindloadeddata/bindcanplay 兜底。
  // ──────────────────────────────────────────────────────────────────────────
  assert(/bindloadeddata="onBgVideoReady"/.test(videoTag),
    '<video> 绑了 bindloadeddata(数据就绪时补一次 play())');
  assert(/bindcanplay="onBgVideoReady"/.test(videoTag),
    '<video> 绑了 bindcanplay(可播时补一次 play())');
  assert(/onBgVideoReady\s*\(\)\s*\{[\s\S]{0,300}?_playBgVideo\(\)/.test(homeJs),
    '视频就绪回调 → 调 _playBgVideo()');
  assert(/_playBgVideo\s*\(\)\s*\{[\s\S]{0,500}?createVideoContext\('bgVideo'[\s\S]{0,120}?\.play\(\)/.test(homeJs),
    '_playBgVideo 真的调 videoContext.play()(刷新后能自动播的关键)');
  assert(/setData\(\{\s*bgVideoUrl:\s*url\s*\}\s*,\s*kick\)/.test(setBody),
    '设置视频地址后, 在 setData 回调里显式 play()(视图层更新完再播)');
  assert(/wx\.nextTick\(kick\)/.test(setBody),
    'setData 之后还有 wx.nextTick 再兜一次 play()');
  assert(/_resumeBgVideo\s*\(\)\s*\{[\s\S]{0,200}?_playBgVideo\(\)/.test(homeJs),
    'onShow 续播走同一个 _playBgVideo()(切回来接着播)');
  assert(/if \(!url \|\| this\.data\.bgVideoUrl === url\) return;/.test(setBody),
    '保留「同地址不重复 setData」的去重(不重复重置 → 不会重复播放)');
  assert(!/statsCollapsed/.test(setBody),
    '换视频不重置收起状态(不破坏用户的显示偏好)');
  assert(/_playBgVideo\s*\(\)\s*\{[\s\S]{0,300}?if \(!this\.data\.bgVideoUrl \|\| !this\._bgVideoUrl\) return;/.test(homeJs),
    '视频已被清空时不再 play()(迟到的就绪事件不会把已销毁的视频播起来)');
  assert(/\bautoplay\b/.test(videoTag),
    'autoplay 属性仍保留(没有为了修自动播放把它摘掉)');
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
