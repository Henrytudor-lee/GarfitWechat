// utils/recommend.js — 首页「开始训练」推荐动作的前端调用层
//
// 口径来源: docs/feature_design_recommendation_20261212.md 的 A 部分(定稿)
//   · 候选来自自有动作库, 排除无演示视频的动作(后端过滤)
//   · 7 因子打分, 权重: R 0.30 / C 0.16 / F 0.16 / S 0.12 / B 0.12 / V 0.08 / Q 0.06
//   · 冷启动分层: L0 零记录(策展) / L1 轻度(各半) / L2 成型(纯个性化)
//   · 理由文案: 后端给「文案 key + 参数」, 前端按 i18n 字典渲染(§A6)
//
// ⚠️ 为什么文案不在后端拼好:
//   后端不知道用户当前语言(小程序可切中英), 拼字符串就得把语言塞进请求参数,
//   后端再维护两份模板 —— 容易不同步。本项目既有口径就是「模板在前端 locales」。
//   后端只给 key + 参数(数字全部来自真实记录), 前端填模板。

const api = require('./api.js');
const { BODY_PART_MAP, BODY_PART_MAP_ZH, EQUIP_MAP, EQUIP_MAP_ZH } = require('./maps.js');
const i18n = require('./i18n.js');

/**
 * 全量部位字典
 *
 * ⚠️ utils/maps.js 只覆盖 1-10,12,17-20, 缺 11,13,14,15,16,21
 *    (实测涉及 882 行动作, 占 13%)。推荐池**不排除**这些部位的动作
 *    (后端字典是全的), 所以前端必须自己认得这些部位名, 否则卡片上会出现
 *    "未知部位"。这里在本地补齐, 不去改 maps.js —— 它不在本次任务的改动范围内。
 */
const PART_ZH = Object.assign({}, BODY_PART_MAP_ZH, {
  '11': '身体图示', '13': '爆发/功能', '14': '杠铃力量',
  '15': '瑜伽姿势', '16': '瑜伽/静态', '21': '其它部位',
});
const PART_EN = Object.assign({}, BODY_PART_MAP, {
  '11': 'Body Illustration', '13': 'Explosive / Functional', '14': 'Barbell Strength',
  '15': 'Yoga Pose', '16': 'Yoga / Static', '21': 'Other',
});

/** 部位 id → 名称(认不出来就退回 id, 不显示空白) */
function partName(partId, isZh) {
  const id = String(partId == null ? '' : partId).trim();
  if (!id) return '';
  const map = isZh ? PART_ZH : PART_EN;
  return map[id] || id;
}

/** 器械 id → 名称(取第一个原子; 库里 12 条是逗号串) */
function equipmentName(equipmentId, isZh) {
  const first = String(equipmentId || '').split(',')[0].trim();
  if (!first) return '';
  const map = isZh ? EQUIP_MAP_ZH : EQUIP_MAP;
  return map[first] || first;
}

/** 模板插值(与 utils/exercise-history.js 的 fillTemplate 同口径) */
function fillTemplate(tpl, vars) {
  if (!tpl) return '';
  let s = String(tpl);
  Object.keys(vars || {}).forEach((k) => {
    s = s.split(`{${k}}`).join(String(vars[k]));
  });
  return s;
}

/** 理由 key → locales key */
const REASON_LOCALE_KEY = {
  R: 'RECOMMEND_REASON_R',
  F: 'RECOMMEND_REASON_F',
  L: 'RECOMMEND_REASON_L',
  S: 'RECOMMEND_REASON_S',
  C: 'RECOMMEND_REASON_C',
  Q: 'RECOMMEND_REASON_Q',
  H: 'RECOMMEND_REASON_H',
  SEED: 'RECOMMEND_REASON_SEED',
  FALLBACK: 'RECOMMEND_REASON_FALLBACK',
};

/**
 * 把后端的 { key, params } 渲染成一句人话。
 *
 * @param {object} reason  后端返回的 reason
 * @param {object} t       i18n 字典
 * @param {boolean} isZh   是否中文
 */
function reasonText(reason, t, isZh) {
  if (!reason || !reason.key) return '';
  const localeKey = REASON_LOCALE_KEY[reason.key] || 'RECOMMEND_REASON_FALLBACK';
  const tpl = (t && t[localeKey]) || localeKey;
  const params = Object.assign({}, reason.params || {});
  if (params.partId !== undefined) params.part = partName(params.partId, isZh);
  if (params.unit === undefined) params.unit = '';
  if (params.w === undefined) params.w = '';
  if (params.note === undefined) params.note = '';
  return fillTemplate(tpl, params);
}

/**
 * 取一批推荐。
 *
 * @param {object} opts
 *   limit      要几条(后端上限 20)
 *   excludeIds 换一批时传上一批的 id
 *   sessionId  当前训练 session(后端会剔除本 session 已练过的动作)
 */
function fetchRecommend(opts) {
  const o = opts || {};
  return api.call('recommend.forYou', {
    limit: o.limit || 6,
    excludeIds: Array.isArray(o.excludeIds) ? o.excludeIds.slice(0, 100) : [],
    sessionId: o.sessionId || 0,
  });
}

/**
 * 写反馈。
 *
 * @param {number} exerciseId
 * @param {string} op      dismiss | like | add  ← **不叫 action**
 * @param {string} source  home | home_sheet | recommend_page
 *
 * ⚠️ 业务子动作必须用 `op`, 不能用 `action`:
 *    utils/api.js 的请求体是 `{ action, ...data }` —— 展开顺序让**内层** action
 *    覆盖了 RPC 路由键, 于是 'recommend.feedback' 被冲成 'dismiss',
 *    后端连路由都进不去 → 稳定 400「缺少 action 字段」(线上 P0)。
 *    `op` 与路由键不冲突, 后端 `payload.op ?? payload.action` 两种写法都认。
 */
function sendFeedback(exerciseId, op, source) {
  return api.call('recommend.feedback', {
    exercise_id: exerciseId,
    op: op,
    source: source || 'home',
  });
}

/** 读/写用户画像(屏蔽部位) —— 子动作同样用 op */
function getProfile() {
  return api.call('recommend.profile', { op: 'get' });
}
function blockPart(partId, block) {
  return api.call('recommend.profile', {
    op: block ? 'block' : 'unblock',
    part_id: String(partId),
  });
}

/**
 * 后端 item → 前端视图模型
 *
 * @param {object} item    后端返回的推荐条目
 * @param {object} t       i18n 字典
 * @param {boolean} isZh
 */
function buildItem(item, t, isZh) {
  const partId = item.primary_part_id || '';
  const partLabel = partName(partId, isZh);
  const equipLabel = equipmentName(item.equipment_id, isZh);
  const title = isZh ? (item.name_zh || item.name || '') : (item.name || item.name_zh || '');

  const tags = [];
  if (partLabel) tags.push({ key: 'part', text: partLabel, kind: 'accent' });
  if (equipLabel) tags.push({ key: 'equip', text: equipLabel, kind: 'neutral' });

  return {
    id: item.id,
    title: title,
    enName: item.name || '',
    imageName: item.image_name || '',
    videoName: item.video_name || '',
    imageUrl: item.image_name ? `${api.BASE_URL}/exer_images/${item.image_name}` : '',
    partId: partId,
    partLabel: partLabel,
    equipmentId: item.equipment_id || '',
    bodyPartId: item.body_part_id || '',
    exerciseType: item.exercise_type || '',
    tags: tags,
    score: item.score,
    factors: item.factors || {},
    reason: item.reason || null,
    reasonText: reasonText(item.reason, t, isZh),
    reasonSecondary: item.reason_secondary || null,
    reasonSecondaryText: reasonText(item.reason_secondary, t, isZh),
    seedNote: item.seed && item.seed.note ? item.seed.note : '',
    // 给 add-exercise-modal 的 preselectedExercise 用的原始动作数据
    exercise: {
      id: item.id,
      name: item.name || '',
      name_zh: item.name_zh || '',
      image_name: item.image_name || '',
      video_name: item.video_name || '',
      equipment_id: item.equipment_id || '',
      body_part_id: item.body_part_id || '',
      exercise_type: item.exercise_type || '',
    },
  };
}

/** 整批 → 视图模型 */
function buildList(payload, t, isZh) {
  const list = (payload && payload.list) || [];
  return list.map((item) => buildItem(item, t, isZh));
}

/** 因子 key → 显示名 */
function factorLabel(key, t, isZh) {
  const map = {
    R: 'RECOMMEND_FACTOR_R',
    C: 'RECOMMEND_FACTOR_C',
    F: 'RECOMMEND_FACTOR_F',
    S: 'RECOMMEND_FACTOR_S',
    B: 'RECOMMEND_FACTOR_B',
    V: 'RECOMMEND_FACTOR_V',
    Q: 'RECOMMEND_FACTOR_Q',
    H: 'RECOMMEND_FACTOR_H',
  };
  const localeKey = map[key];
  if (!localeKey) return key;
  return (t && t[localeKey]) || localeKey;
}

module.exports = {
  partName,
  equipmentName,
  fillTemplate,
  reasonText,
  fetchRecommend,
  sendFeedback,
  getProfile,
  blockPart,
  buildItem,
  buildList,
  factorLabel,
  REASON_LOCALE_KEY,
  PART_ZH,
  PART_EN,
};
