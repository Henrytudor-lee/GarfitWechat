// utils/pro-shares.js —— 「达人推荐」训练分享的**数据层**
//
// ══════════════════════════════════════════════════════════════════
//  契约(与后端 gfit-backend/src/modules/pro/pro.service.ts 一字不差)
// ══════════════════════════════════════════════════════════════════
//   fetchShares({ page, pageSize })          → { list, total, page, pageSize }
//   fetchShareDetail({ id | sourceVideoId }) → { share, groups:[{ key, title, itemCount, items[] }] }
//
// 页面**只认这两个函数的返回结构** —— 数据源换了, 页面逻辑一行都不用改。
//
// ══════════════════════════════════════════════════════════════════
//  ⚠️ 现状(2026-12-13 用户拍板: 切真接口)
// ══════════════════════════════════════════════════════════════════
//   后端 pro.shares / pro.shareDetail **已上线**(线上 build 2d4aa5b),
//   生产库 pro_shares 已导入 17 条分享 / 86 条动作(全部 approved + 已勾选)
//   → 数据层**直接走真接口**, mock 数据层已停用(文件仍留在仓库里, 方便回退)。
//
//   mock 文件: miniprogram/utils/pro-shares-mock.js
//     · 已**停用**: 本数据层不再 require 它(不占主包体积)
//     · 数据本身来自真实抓取(gfit-backend 的谭成义数据集 + 生产库 exercises_library 快照)
//     · 要回退看历史: git show d0934b5:miniprogram/utils/pro-shares.js
//
// ══════════════════════════════════════════════════════════════════
//  口径(用户 2026-12-12 拍板)
// ══════════════════════════════════════════════════════════════════
//   · 一支源视频 = 一次分享(17 支视频 = 17 条分享)
//   · 分享主题默认取视频标题(运营可改)
//   · 类别面板 = 这一支视频内的动作按功能类别分组, **默认只展开第一个**
//   · **置信度是内部数据**(match_level / match_confidence)—— 不下发前端, 界面一律不展示
//     (后端 DTO 里带 matchConfidence, 归一化时**显式丢弃**, 不让它流到页面)
//   · 只有被运营**勾选**的动作才出现在分享里(is_recommended)
//   · 未匹配库内动作的条目照样出现, 但标「暂无匹配动作」(不做徽标)
//   · 达人视频只在线播放(自有域名代理), **不提供下载入口**
const api = require('./api.js');

/**
 * 是否走真接口
 *
 * ✅ 2026-12-13: 已切到 true —— 后端接口上线 + 生产库已导入数据。
 */
const USE_REMOTE = true;

/**
 * mock 数据层(已停用)
 *
 * ⚠️ 文件还留在仓库里(miniprogram/utils/pro-shares-mock.js), 但**这里不再 require 它**:
 *    ① 不占小程序主包体积; ② 避免真接口和 mock 两套口径混用。
 *    需要回退时看历史版本: git show d0934b5:miniprogram/utils/pro-shares.js
 */
const MOCK_SOURCE = '';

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

/**
 * 分享级播放地址(整支视频一份地址)
 *
 * ⚠️ 后端**正在并行补**这个字段(设计稿 v4: share.playUrl 或
 *    GET /api/pro/stream/share/:shareId?t=), 字段名以后端最终给的说法为准。
 *    所以这里把可能的几种字段名都认一遍, 后端下发任意一种都能直接用。
 *
 * 取不到时**退回条目级地址**(现有实现 /api/pro/stream/:itemId?t=) →
 * 详情页照样能播, 不会白屏; 都没有 → '' → 页面走「视频暂不可用」降级形态。
 *
 * @param {object} share      分享(归一化后)
 * @param {Array}  [groups]   类别分组(用于取条目级地址)
 * @returns {string} 播放地址(可能为空串)
 */
function pickSharePlayUrl(share, groups) {
  const s = share || {};
  const direct = s.playUrl
    || s.sharePlayUrl
    || s.share_playUrl
    || s.videoPlayUrl
    || s.video_play_url
    || s.sourcePlayUrl
    || s.source_play_url;
  if (direct) return direct;

  // 退回条目级地址
  const list = groups || [];
  for (const g of list) {
    for (const it of (g.items || [])) {
      if (it && it.playUrl) return it.playUrl;
    }
  }
  return '';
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
    // 分享级播放地址(后端正在补; 候选字段名都认一遍, 取不到由 pickSharePlayUrl 兜底)
    playUrl: s.playUrl || s.sharePlayUrl || s.share_playUrl || s.videoPlayUrl || '',
  };
}

/**
 * 视频内时间点 → 展示文本
 *
 * ⚠️ 后端这个字段**正在补**(线上 build 2d4aa5b 的 pro.shareDetail 还没下发它),
 *    所以这里把可能的几种字段名都认一遍 —— 后端一旦下发其中任意一种,
 *    前端**不用改代码**就能显示出来。
 *    一个都没有 → 返回 '' → 页面**不显示徽标**(而不是显示 undefined)。
 */
function pickTimeText(it) {
  const text = it.sourceTimeText || it.source_time_text || it.timeText || '';
  if (text) return String(text);
  const sec = it.sourceTimeSec ?? it.source_time_sec;
  if (sec === null || sec === undefined || sec === '') return '';
  const n = Number(sec);
  if (!isFinite(n) || n <= 0) return '';
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function normalizeItem(raw) {
  const it = raw || {};
  // matched 显式给 false 时以它为准(后端: 未匹配就是 false + matchedExerciseId=null)
  const matched = it.matched !== undefined && it.matched !== null
    ? !!it.matched
    : !!it.matchedExerciseId;
  return {
    id: it.id ?? null,
    itemSeq: it.itemSeq || 0,
    title: it.title || '',
    reason: it.reason || '',
    categoryKey: it.categoryKey || '',
    categoryTitle: it.categoryTitle || '',
    // 已匹配 / 未匹配 —— 界面只呈现这两种状态, **不出现置信度**
    matched,
    matchedExerciseId: matched ? (it.matchedExerciseId ?? null) : null,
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
    // playUrl 可能是 null(视频解析不出来) → 归一成 '' → 页面走封面占位, 不报错
    playUrl: it.playUrl || '',
    thumbnailUrl: it.thumbnailUrl || '',
    durationSec: it.durationSec ?? null,
    durationText: formatDuration(it.durationSec),
    // 时间点字段可能还没有 → '' → 页面不显示徽标
    sourceTimeText: pickTimeText(it),
    // ⚠️ 后端 DTO 里带 matchConfidence / matchMethod —— **这里显式不取**:
    //    置信度是内部数据, 不允许流到页面(自检脚本会断言这一点)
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

  if (!USE_REMOTE) {
    // mock 分支已于 2026-12-13 移除(数据层不再引用 pro-shares-mock.js)。
    // 回退办法见文件头: git show d0934b5:miniprogram/utils/pro-shares.js
    throw new Error('pro-shares: mock 数据层已停用, 请走真接口');
  }

  const res = await api.callCloud('pro.shares', { page, pageSize });
  const result = (res && res.result) || {};
  return {
    list: (result.list || []).map(normalizeShare),
    total: result.total || 0,
    page: result.page || page,
    pageSize: result.pageSize || pageSize,
  };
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

  if (!USE_REMOTE) {
    // 同上: mock 分支已移除, 回退见文件头
    throw new Error('pro-shares: mock 数据层已停用, 请走真接口');
  }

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

module.exports = {
  USE_REMOTE,
  MOCK_SOURCE,
  DEFAULT_PAGE_SIZE,
  fetchShares,
  fetchShareDetail,
  formatDuration,
  formatCount,
  platformLabel,
  pickSharePlayUrl,
  normalizeShare,
  normalizeItem,
  normalizeGroup,
};
