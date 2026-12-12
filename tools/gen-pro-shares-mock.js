#!/usr/bin/env node
/**
 * 生成小程序端的「达人推荐」mock 数据层
 *
 * 跑法:
 *   node tools/gen-pro-shares-mock.js
 *
 * ⚠️ **唯一数据来源**(不许自己编动作名):
 *   ① 动作条目 / 分享元信息 ← /Volumes/world/program/gfit-backend/docs/
 *      pro_tan_chengyi_back_import_20261212.json
 *      (谭成义 B站数据集 · 2026-12-12 抓取 · 17 支视频 / 86 条动作)
 *   ② 库内动作字段(name / name_zh / body_part_id / equipment_id /
 *      image_name / video_name) ← 生产库 exercises_library 的**只读快照**,
 *      已导出成 tools/pro-library-snapshot-20261212.json(程序导出, 不手抄)
 *
 * 输出:
 *   miniprogram/utils/pro-shares-mock.js
 *
 * 🔁 接口就绪后: 本文件整体作废 —— 把 utils/pro-shares.js 的 USE_REMOTE
 *    改成 true, 走后端 pro.shares / pro.shareDetail, 页面逻辑一行不动。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATASET = '/Volumes/world/program/gfit-backend/docs/pro_tan_chengyi_back_import_20261212.json';
const SNAPSHOT = path.join(__dirname, 'pro-library-snapshot-20261212.json');
const OUT = path.join(ROOT, 'miniprogram', 'utils', 'pro-shares-mock.js');

/** section → 功能类别(与后端 pro-share-import.ts 的 SECTION_CATEGORY 一致) */
const SECTION_CATEGORY = {
  warmup: { key: 'warmup', title: '热身' },
  formal: { key: 'training', title: '背部动作' },
  rear_delt: { key: 'rear_delt', title: '肩后束动作' },
  stretch: { key: 'stretch', title: '拉伸' },
};

function main() {
  const raw = JSON.parse(fs.readFileSync(DATASET, 'utf8'));
  const snap = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  const curator = raw.curators[0];
  const items = raw.items;

  // 库内动作: id → 字段(查不到就是查不到, 不猜)
  const lib = new Map();
  for (const r of snap.rows) {
    lib.set(Number(r.id), r);
  }

  // ── 按源视频分组(一支视频 = 一次分享) ──
  const videos = new Map();
  for (const it of items) {
    if (!videos.has(it.sourceVideoId)) videos.set(it.sourceVideoId, []);
    videos.get(it.sourceVideoId).push(it);
  }

  const shares = [];
  let shareId = 0;
  let itemId = 1000;

  for (const [bvid, list] of videos) {
    // 组内顺序: 视频内的时间点(源数据的 sourceTimeSec)
    const ordered = [...list].sort((a, b) => (a.sourceTimeSec || 0) - (b.sourceTimeSec || 0));
    shareId += 1;

    // 类别分组: 按动作首次出现的顺序(与后端 groupByCategory 一致)
    const groups = [];
    const groupMap = new Map();
    ordered.forEach((it, idx) => {
      const cat = SECTION_CATEGORY[it.section] || { key: 'other', title: '其他' };
      let g = groupMap.get(cat.key);
      if (!g) {
        g = { key: cat.key, title: cat.title, itemCount: 0, items: [] };
        groupMap.set(cat.key, g);
        groups.push(g);
      }
      const row = it.matchedExerciseId ? lib.get(Number(it.matchedExerciseId)) : null;
      const matched = !!(it.matchedExerciseId && row);
      itemId += 1;
      g.items.push({
        id: itemId,
        itemSeq: idx + 1,
        title: it.title,
        reason: it.reason || null,
        categoryKey: cat.key,
        categoryTitle: cat.title,
        matched,
        matchStatus: matched ? 'matched' : 'unmatched',
        matchedExerciseId: matched ? Number(it.matchedExerciseId) : null,
        // ⚠️ 库内动作字段(字段名与 library.detail 一字不差)
        name: matched ? row.name : null,
        name_zh: matched ? row.name_zh : null,
        body_part_id: matched ? row.body_part_id : null,
        equipment_id: matched ? row.equipment_id : null,
        exercise_type: matched ? row.exercise_type : null,
        image_name: matched ? row.image_name : null,
        video_name: matched ? row.video_name : null,
        // ── 达人视频 ──
        sourceVideoId: bvid,
        source_video_id: bvid,
        platform: it.platform || 'bilibili',
        // 播放地址由后端实时签名下发, mock 下没有 → 走封面占位
        playUrl: null,
        thumbnailUrl: it.thumbnailUrl || null,
        durationSec: it.durationSec === undefined ? null : it.durationSec,
        sourceTimeText: it.sourceTimeText || null,
        sourceTimeSec: it.sourceTimeSec === undefined ? null : it.sourceTimeSec,
        // ── 运营勾选位 ──
        // 源 JSON **没有**这个字段 —— 它来自后台的人工勾选(pro_items.is_recommended),
        // mock 层显式建模: 本批 86 条全部勾选(与设计稿"全量动作都在"一致)。
        isRecommended: true,
      });
      g.itemCount = g.items.length;
    });

    const first = ordered[0];
    const itemCount = ordered.length;
    const categories = groups.map((g) => ({ key: g.key, title: g.title, itemCount: g.itemCount }));
    shares.push({
      id: shareId,
      curatorId: 1,
      title: first.sourceVideoTitle,
      description: null,
      coverUrl: first.thumbnailUrl || null,
      durationSec: first.durationSec === undefined ? null : first.durationSec,
      viewCount: first.viewCount === undefined ? null : first.viewCount,
      likeCount: first.likeCount === undefined ? null : first.likeCount,
      sourceVideoId: bvid,
      source_video_id: bvid,
      platform: first.platform || 'bilibili',
      sourceUrl: first.sourceUrl || null,
      itemCount,
      totalItemCount: itemCount,
      categories,
      categoryTags: categories.map((c) => c.title),
      curator: {
        id: 1,
        name: curator.name,
        nameEn: curator.nameEn || '',
        platform: curator.platform,
        avatarUrl: curator.avatarUrl || '',
        subscriberCount: curator.subscriberCount || 0,
        attributionText: curator.attributionText || '',
      },
      groups,
    });
  }

  // ── 输出 JS 模块 ──
  // 动作条目(items)一行一个 —— 86 条全展开的话文件会大一倍, 看不动
  const fmt = (value, indent, key) => {
    const pad = ' '.repeat(indent);
    if (Array.isArray(value)) {
      if (!value.length) return '[]';
      if (key === 'items') {
        return '[\n' + value.map((v) => `${pad}  ${JSON.stringify(v)}`).join(',\n') + `\n${pad}]`;
      }
      return '[\n' + value.map((v) => `${pad}  ${fmt(v, indent + 2)}`).join(',\n') + `\n${pad}]`;
    }
    if (value && typeof value === 'object') {
      const keys = Object.keys(value);
      if (!keys.length) return '{}';
      const parts = keys.map((k) => `${pad}  ${JSON.stringify(k)}: ${fmt(value[k], indent + 2, k)}`);
      return '{\n' + parts.join(',\n') + `\n${pad}}`;
    }
    return JSON.stringify(value);
  };

  const header = [
    '// utils/pro-shares-mock.js —— 「达人推荐」训练分享的 **mock 数据层**',
    '//',
    '// ⚠️ 这是**临时数据**, 不是真数据源。接口就绪后本文件整体作废。',
    '//',
    '// 数据来源(唯一, 不许自己编动作名):',
    '//   ① 动作条目 / 分享元信息 ← ' + DATASET,
    '//      (谭成义 B站数据集 · 2026-12-12 抓取 · 17 支源视频 / 86 条动作)',
    '//   ② 库内动作字段 ← 生产库 exercises_library 的只读快照(2026-12-12)',
    '//      → tools/pro-library-snapshot-20261212.json',
    '//',
    '// 口径(用户 2026-12-12 拍板):',
    '//   · **一支源视频 = 一次分享** → 17 支视频 = 17 条分享',
    '//   · 分享主题默认取视频标题(运营可改)',
    '//   · 类别面板 = 这一支视频内的动作按功能类别分组, 默认只展开第一个',
    '//   · **置信度(match_level / match_confidence)是内部数据, 不下发前端也不展示**',
    '//     —— 所以本文件里根本没有这两个字段',
    '//   · isRecommended = 后台人工勾选位(源 JSON 无此字段, mock 层显式建模)',
    '//',
    '// 🔁 替换点: 后端 pro.shares / pro.shareDetail 拿到数据后, 把',
    '//    utils/pro-shares.js 的 USE_REMOTE 改成 true, 本文件即可整体删除。',
    '',
    'module.exports = {',
    '  source: ' + JSON.stringify(DATASET) + ',',
    '  shares: ' + fmt(shares, 2) + ',',
    '};',
    '',
  ];
  fs.writeFileSync(OUT, header.join('\n'), 'utf8');

  const totalItems = shares.reduce((s, x) => s + x.itemCount, 0);
  const totalGroups = shares.reduce((s, x) => s + x.groups.length, 0);
  const unmatched = shares.reduce(
    (s, x) => s + x.groups.reduce((n, g) => n + g.items.filter((i) => !i.matched).length, 0), 0);
  console.log('written:', OUT);
  console.log(`  分享 ${shares.length} 条 / 动作 ${totalItems} 条 / 类别面板 ${totalGroups} 个 / 未匹配 ${unmatched} 条`);
  for (const s of shares) {
    console.log(`  #${s.id} ${s.sourceVideoId} ${s.itemCount} 条 [${s.groups.map((g) => `${g.title}${g.itemCount}`).join(' / ')}] ${s.title}`);
  }
}

main();
