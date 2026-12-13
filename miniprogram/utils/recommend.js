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

/**
 * 部位/器械的「反向字典」: 英文标签 → 中文标签
 *
 * ⚠️ 为什么需要:
 *   库里 equipment_id / body_part_id 有两种形态 ——
 *   绝大多数是 id('3' / '4'), 但也有一批直接存了英文名('Cable' / 'Back')。
 *   正向字典查不到时, 用反向字典把英文标签翻成中文,
 *   免得卡片上冒出 "Cable" 这种中英混写。
 */
const PART_EN_TO_ZH = {};
const PART_ZH_TO_EN = {};
Object.keys(PART_ZH).forEach((id) => {
  PART_EN_TO_ZH[PART_EN[id]] = PART_ZH[id];
  PART_ZH_TO_EN[PART_ZH[id]] = PART_EN[id];
});

/**
 * 器械 id → 中文名(**本地补齐 + 覆盖**)
 *
 * ⚠️ 2026-12-13 用户反馈「器械名兜底文案漏出『器械』二字」:
 *   maps.js 的 EQUIP_MAP_ZH 里 '6'(Leverage machine) 的中文名就是「器械」——
 *   「坐姿反飞鸟」这类动作的 equipment_id=6 → 卡上就冒出「器械」,
 *   一个没有信息量的词(不是"解析不到", 是"解析到了但没信息")。
 *   这里把能确认的条目补齐:
 *     '6'  Leverage machine → 固定器械(器械架那类固定器械)
 *     '13' BOSU ball        → 波速球(原来是中英混写 "Bosu球")
 *     '26' Trap bar         → 六角杠铃(原来是中英混写 "Trap bar")
 */
const EQUIP_ZH_OVERRIDE = {
  '6': '固定器械',
  '13': '波速球',
  '26': '六角杠铃',
};
const EQUIP_ZH = Object.assign({}, EQUIP_MAP_ZH, EQUIP_ZH_OVERRIDE);
const EQUIP_EN = Object.assign({}, EQUIP_MAP);

/**
 * 没有信息量的器械名 —— 解析到这种词等于没解析出来。
 * 命中时按"解析不到"处理(不显示该 chip), 绝不让「器械」这种词漏到界面上。
 */
const EQUIP_PLACEHOLDER_NAMES = ['器械', 'equipment', 'Equipment'];

const EQUIP_EN_TO_ZH = {};
const EQUIP_ZH_TO_EN = {};
Object.keys(EQUIP_EN).forEach((id) => {
  const en = EQUIP_EN[id];
  const zh = EQUIP_ZH[id];
  if (!en || !zh) return;
  EQUIP_EN_TO_ZH[en] = zh;
  EQUIP_ZH_TO_EN[zh] = en;
});

/** 部位 id → 名称(认不出来就退回 id, 不显示空白) */
function partName(partId, isZh) {
  const id = String(partId == null ? '' : partId).trim();
  if (!id) return '';
  const map = isZh ? PART_ZH : PART_EN;
  return map[id] || id;
}

/**
 * 部位标签本地化(后端偶尔直接给英文标签而不是 id)
 *
 * @param {string} label  原始标签
 * @param {boolean} isZh
 */
function localizePartLabel(label, isZh) {
  const s = String(label || '').trim();
  if (!s) return '';
  if (isZh) return PART_EN_TO_ZH[s] || s;
  return PART_ZH_TO_EN[s] || s;
}

/**
 * 取条目的部位名。
 *
 * 口径(按优先级):
 *   1. 本地字典(全 21 个 id, 与后端 primary-part.ts 的字典一致)
 *   2. 后端已经本地化好的 part_name / part_name_en
 *   3. 原始 id(宁可显示 id, 也不留空白)
 *
 * @param {object} item  后端推荐条目
 * @param {boolean} isZh
 */
function resolvePartLabel(item, isZh) {
  const it = item || {};
  const partId = String(it.primary_part_id == null ? '' : it.primary_part_id).trim();
  const map = isZh ? PART_ZH : PART_EN;
  if (partId && map[partId]) return map[partId];
  const backendLabel = isZh ? (it.part_name || '') : (it.part_name_en || '');
  if (backendLabel) return localizePartLabel(backendLabel, isZh);
  if (partId) return partId;
  return '';
}

/**
 * 器械 id → 名称(取第一个原子; 库里 12 条是逗号串)
 *
 * ⚠️ 2026-12-13 P5: 解析不到真实名称时**返回空串**, 不再回退到原始 id,
 *   也不让「器械」这种没有信息量的词漏出去:
 *   · 原始 id(比如 '29')当名字显示 = 界面上冒出「29」→ 更看不懂
 *   · 「器械」= 没有信息量的占位词(用户 2026-12-13 反馈)
 *   → 一律当"没有器械名"处理: buildItem 不 push 这个 chip → 界面上不显示。
 *
 * @param {string} equipmentId
 * @param {boolean} isZh
 * @returns {string} 器械名; 解析不到时是空串
 */
function equipmentName(equipmentId, isZh) {
  const first = String(equipmentId || '').split(',')[0].trim();
  if (!first) return '';
  const map = isZh ? EQUIP_ZH : EQUIP_EN;
  let name = map[first] || '';
  if (!name) {
    // 库里存的是英文标签('Cable')而不是 id('3') → 反查中文
    const rev = isZh ? EQUIP_EN_TO_ZH : EQUIP_ZH_TO_EN;
    name = rev[first] || '';
  }
  if (!name) return '';
  // 占位词(「器械」之类)等于没解析出来 → 按空处理
  if (EQUIP_PLACEHOLDER_NAMES.indexOf(name) >= 0) return '';
  return name;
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
  // {part} 必须是**当前语言**的部位名 —— 否则会出现「上次练Back是 6 天前」这种中英混写
  if (params.partId !== undefined) params.part = partName(params.partId, isZh);
  else if (params.part) params.part = localizePartLabel(params.part, isZh);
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
 * ⚠️ 语言口径(2026-12-13 用户反馈「名称/部位/器械跟主题语言不一致」后定稿):
 *   · 动作名  → `name_zh`(中文库, 候选池 6054 条 100% 有值; 缺值时退回英文名, 不编造)
 *   · 部位    → 本地部位字典(全 21 个 id) → 后端 `part_name` → 原始 id
 *   · 器械    → 本地器械字典(全 28 个 id, 含 3 条本地补齐) → 英文标签反查
 *              → **解析不到就是空串**(不显示该 chip; 绝不显示「器械」/原始 id)
 *   三者必须跟 isZh 同源, 否则就是「中文文案 + 英文动作名」的混写。
 *
 * @param {object} item    后端返回的推荐条目
 * @param {object} t       i18n 字典
 * @param {boolean} isZh
 */
function buildItem(item, t, isZh) {
  const it = item || {};
  const partId = it.primary_part_id || '';
  const partLabel = resolvePartLabel(it, isZh);
  const equipLabel = equipmentName(it.equipment_id, isZh);
  const title = isZh ? (it.name_zh || it.name || '') : (it.name || it.name_zh || '');

  const tags = [];
  if (partLabel) tags.push({ key: 'part', text: partLabel, kind: 'accent' });
  if (equipLabel) tags.push({ key: 'equip', text: equipLabel, kind: 'neutral' });

  return {
    id: it.id,
    // wx:key 用它: 无缝滚动要渲染两份一样的列表, 两份的 key 必须不同
    uid: 'u' + it.id,
    title: title,
    enName: it.name || '',
    zhName: it.name_zh || '',
    imageName: it.image_name || '',
    videoName: it.video_name || '',
    imageUrl: it.image_name ? `${api.BASE_URL}/exer_images/${it.image_name}` : '',
    partId: partId,
    partLabel: partLabel,
    equipmentId: it.equipment_id || '',
    bodyPartId: it.body_part_id || '',
    exerciseType: it.exercise_type || '',
    tags: tags,
    score: it.score,
    factors: it.factors || {},
    reason: it.reason || null,
    reasonText: reasonText(it.reason, t, isZh),
    reasonSecondary: it.reason_secondary || null,
    reasonSecondaryText: reasonText(it.reason_secondary, t, isZh),
    seedNote: it.seed && it.seed.note ? it.seed.note : '',
    // 给 add-exercise-modal 的 preselectedExercise 用的原始动作数据
    exercise: {
      id: it.id,
      name: it.name || '',
      name_zh: it.name_zh || '',
      image_name: it.image_name || '',
      video_name: it.video_name || '',
      equipment_id: it.equipment_id || '',
      body_part_id: it.body_part_id || '',
      exercise_type: it.exercise_type || '',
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

/**
 * 取与 locale 配套的 i18n 字典。
 *
 * ⚠️ 为什么不用 app.globalData.t:
 *   全局字典是 onLaunch 时的快照, 和页面/组件手上的 locale 可能不同步
 *   (组件 attach 时拿到的 locale 还是旧值) → 就会出现
 *   「文案是中文、动作名是英文」的混写。
 *   这里按 locale **现取**字典, 文案和数据永远同一套语言。
 *
 * @param {string} locale  'zh' | 'en'
 */
function dict(locale) {
  const lang = locale === 'en' ? 'en' : 'zh';
  return Object.assign({}, i18n.getTranslations(lang));
}

/** locale → 是否中文 */
function isZhLocale(locale) {
  return (locale || 'zh') !== 'en';
}

module.exports = {
  partName,
  localizePartLabel,
  resolvePartLabel,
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
  dict,
  isZhLocale,
  REASON_LOCALE_KEY,
  PART_ZH,
  PART_EN,
  PART_EN_TO_ZH,
  EQUIP_ZH,
  EQUIP_EN,
  EQUIP_ZH_OVERRIDE,
  EQUIP_EN_TO_ZH,
};
