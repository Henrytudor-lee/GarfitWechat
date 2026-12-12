// utils/pro-shares.js —— 「达人推荐」训练分享的**数据层**
//
// ══════════════════════════════════════════════════════════════════
//  契约(与后端 gfit-backend/src/modules/pro/pro.service.ts 一字不差)
// ══════════════════════════════════════════════════════════════════
//   fetchShares({ page, pageSize })          → { list, total, page, pageSize }
//   fetchShareDetail({ id | sourceVideoId }) → { share, groups:[{ key, title, itemCount, items[] }] }
//
// 页面**只认这两个函数的返回结构**, 不关心数据是 mock 还是真接口 ——
// 所以接口上线时, 页面逻辑一行都不用改。
//
// ══════════════════════════════════════════════════════════════════
//  ⚠️ 现状(2026-12-12)
// ══════════════════════════════════════════════════════════════════
//   后端 pro.shares / pro.shareDetail 的**代码已经写好**(pro.service.ts 的 case 'shares' /
//   case 'shareDetail'), 但**生产库 pro_shares 表还是空的**(迁移已执行, 数据没导入)
//   → 直接调接口只会拿到空列表, 界面只剩空态。
//
//   所以默认走**同源 mock 数据**(utils/pro-shares-mock.js):
//   · 动作条目 / 分享元信息 ← gfit-backend/docs/pro_tan_chengyi_back_import_20261212.json
//     (谭成义 B站数据集 · 2026-12-12 抓取 · 17 支源视频 / 86 条动作)
//   · 库内动作字段 ← 生产库 exercises_library 的只读快照(2026-12-12)
//
// 🔁 替换点(接口有数据后, 两步):
//   ① 把下面 USE_REMOTE 改成 true
//   ② 删掉 utils/pro-shares-mock.js
//   —— 页面逻辑一行都不用动。
//
// ══════════════════════════════════════════════════════════════════
//  口径(用户 2026-12-12 拍板)
// ══════════════════════════════════════════════════════════════════
//   · 一支源视频 = 一次分享(17 支视频 = 17 条分享)
//   · 分享主题默认取视频标题(运营可改)
//   · 类别面板 = 这一支视频内的动作按功能类别分组, **默认只展开第一个**
//   · **置信度是内部数据**(match_level / match_confidence)—— 不下发前端, 界面一律不展示
//   · 只有被运营**勾选**的动作才出现在分享里(is_recommended)
//   · 未匹配库内动作的条目照样出现, 但标「暂无匹配动作」(不做徽标)
//   · 达人视频只在线播放(自有域名代理), **不提供下载入口**
const api = require('./api.js');

/**
 * 是否走真接口
 *
 * ⚠️ 现在是 false —— 后端代码已就绪, 但生产库 pro_shares 还是空表。
 *    等运营把数据导入生产库, 这里改成 true 即可(见文件头的「替换点」)。
 */
const USE_REMOTE = false;

/** mock 数据(接口模式下不会加载, 省主包体积) */
const mock = USE_REMOTE ? null : require('./pro-shares-mock.js');

/** mock 数据层的来源文件(界面调试/排查时用) */
const MOCK_SOURCE = mock ? mock.source : '';

/** 列表页默认每页条数 */
const DEFAULT_PAGE_SIZE = 20;

// ────────────────────────────────────────────────
// 展示用的格式化(活动页 / 详情页 / 弹框共用一套口径)
// ────────────────────────────────────────────────

/** 秒 → 26:12 / 1:02:03 */
function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss2 = String(ss).padStart(2, '0');
  return h ? `${h}:${mm}:${ss2}` : `${m}:${ss2}`;
}

/** 大数字 → 31.2万 / 1.2亿 */
function formatCount(n) {
  const v = Number(n || 0);
  if (!v) return '0';
  if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return String(v);
}

/** 平台代号 → 展示名(bilibili → B站) */
function platformLabel(platform) {
  const p = String(platform || '').toLowerCase();
  if (p === 'bilibili') return 'B站';
  if (p === 'douyin') return '抖音';
  if (p === 'xiaohongshu') return '小红书';
  if (p === 'youtube') return 'YouTube';
  return platform || '';
}

// ────────────────────────────────────────────────
// 归一化(mock 与真接口的字段结构完全一致, 这里只做兜底)
// ────────────────────────────────────────────────

function normalizeCurator(raw) {
  const c = raw || {};
  return {
    id: c.id ?? null,
    name: c.name || '',
    nameEn: c.nameEn || '',
    platform: c.platform || '',
    platformLabel: platformLabel(c.platform),
    avatarUrl: c.avatarUrl || '',
    subscriberCount: c.subscriberCount || 0,
    attributionText: c.attributionText || '',
  };
}

function normalizeShare(raw) {
  const s = raw || {};
  const categories = (s.categories || []).map((c) => ({
    key: c.key || '',
    title: c.title || '',
    itemCount: c.itemCount || 0,
  }));
  return {
    id: s.id ?? null,
    curatorId: s.curatorId ?? null,
    title: s.title || '',
    description: s.description || '',
    coverUrl: s.coverUrl || '',
    durationSec: s.durationSec ?? null,
    durationText: formatDuration(s.durationSec),
    viewCount: s.viewCount ?? null,
    likeCount: s.likeCount ?? null,
    sourceVideoId: s.sourceVideoId || s.source_video_id || '',
    platform: s.platform || '',
    sourceUrl: s.sourceUrl || '',
    itemCount: s.itemCount || 0,
    totalItemCount: s.totalItemCount ?? s.itemCount ?? 0,
    categories,
    categoryTags: (s.categoryTags || categories.map((c) => c.title)).filter(Boolean),
    curator: normalizeCurator(s.curator),
  };
}

function normalizeItem(raw) {
  const it = raw || {};
  return {
    id: it.id ?? null,
    itemSeq: it.itemSeq || 0,
    title: it.title || '',
    reason: it.reason || '',
    categoryKey: it.categoryKey || '',
    categoryTitle: it.categoryTitle || '',
    // 已匹配 / 未匹配 —— 界面只呈现这两种状态, **不出现置信度**
    matched: !!(it.matched || it.matchedExerciseId),
    matchedExerciseId: it.matchedExerciseId ?? null,
    // 库内动作字段(与 library.detail 字段名一致)
    name: it.name || '',
    nameZh: it.name_zh || it.nameZh || '',
    bodyPartId: it.body_part_id || '',
    equipmentId: it.equipment_id || '',
    exerciseType: it.exercise_type || '',
    imageName: it.image_name || '',
    videoName: it.video_name || '',
    // 达人视频
    sourceVideoId: it.sourceVideoId || it.source_video_id || '',
    platform: it.platform || '',
    playUrl: it.playUrl || '',
    thumbnailUrl: it.thumbnailUrl || '',
    durationSec: it.durationSec ?? null,
    durationText: formatDuration(it.durationSec),
    sourceTimeText: it.sourceTimeText || '',
  };
}

function normalizeGroup(raw) {
  const g = raw || {};
  const items = (g.items || []).map(normalizeItem);
  return {
    key: g.key || '',
    title: g.title || '',
    itemCount: g.itemCount ?? items.length,
    items,
  };
}

/** 只有被运营勾选的动作才进分享(源数据里没有这个字段, mock 层显式建模) */
function isRecommended(item) {
  return !item || item.isRecommended !== false;
}

// ────────────────────────────────────────────────
// 对外接口
// ────────────────────────────────────────────────

/**
 * 分享列表(活动页「达人推荐」模块用)
 *
 * @param {object} [opts]
 * @param {number} [opts.page=1]
 * @param {number} [opts.pageSize=20]
 * @returns {Promise<{list:Array,total:number,page:number,pageSize:number}>}
 */
async function fetchShares(opts) {
  const o = opts || {};
  const page = Math.max(1, Number(o.page) || 1);
  const pageSize = Math.max(1, Number(o.pageSize) || DEFAULT_PAGE_SIZE);

  if (USE_REMOTE) {
    // 🔁 替换点: 真接口
    const res = await api.callCloud('pro.shares', { page, pageSize });
    const result = (res && res.result) || {};
    return {
      list: (result.list || []).map(normalizeShare),
      total: result.total || 0,
      page: result.page || page,
      pageSize: result.pageSize || pageSize,
    };
  }

  // mock: 只返回**有被勾选动作**的分享(口径与后端一致)
  const all = (mock && mock.shares ? mock.shares : [])
    .map((s) => {
      const groups = (s.groups || [])
        .map((g) => ({
          ...g,
          items: (g.items || []).filter(isRecommended),
        }))
        .filter((g) => g.items.length > 0);
      return { ...s, groups };
    })
    .filter((s) => s.groups.length > 0);

  const start = (page - 1) * pageSize;
  const list = all.slice(start, start + pageSize).map(normalizeShare);
  return { list, total: all.length, page, pageSize };
}

/**
 * 分享详情(训练分享详情页用)
 *
 * @param {object} [opts]
 * @param {number|string} [opts.id]        分享 id
 * @param {string} [opts.sourceVideoId]    纯 BV 号(与 id 二选一)
 * @returns {Promise<{share:Object,groups:Array}>}
 */
async function fetchShareDetail(opts) {
  const o = opts || {};

  if (USE_REMOTE) {
    // 🔁 替换点: 真接口
    const res = await api.callCloud('pro.shareDetail', {
      id: o.id,
      sourceVideoId: o.sourceVideoId,
    });
    const result = (res && res.result) || {};
    return {
      share: normalizeShare(result.share),
      groups: (result.groups || []).map(normalizeGroup),
    };
  }

  // mock: 按 id 或 BV 号找那一条分享
  const shares = (mock && mock.shares) || [];
  const found = shares.find((s) => (
    (o.id !== undefined && o.id !== null && Number(s.id) === Number(o.id))
    || (o.sourceVideoId && s.sourceVideoId === o.sourceVideoId)
  ));
  if (!found) throw new Error('分享不存在');

  const groups = (found.groups || [])
    .map((g) => ({ ...g, items: (g.items || []).filter(isRecommended) }))
    .filter((g) => g.items.length > 0)
    .map(normalizeGroup);

  return { share: normalizeShare(found), groups };
}

module.exports = {
  USE_REMOTE,
  MOCK_SOURCE,
  DEFAULT_PAGE_SIZE,
  fetchShares,
  fetchShareDetail,
  formatDuration,
  formatCount,
  platformLabel,
  normalizeShare,
  normalizeItem,
  normalizeGroup,
};
