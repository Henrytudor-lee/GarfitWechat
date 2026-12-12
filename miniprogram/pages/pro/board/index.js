// pages/pro/board/index.js — 板块页: 条目列表 + 条目详情底部弹层
//
// 数据:
//   · 列表: RPC action=pro.boardItems { id: boardId } → { board, curator, items }
//     items 里**内联了自有动作库的字段**(name/name_zh/image_name/video_name/...),
//     字段名与 library.detail 一字不差 —— 不用再请求一次动作库。
//   · 详情: RPC action=pro.itemDetail { id } → { item, matches }
//     matches 是后端按动作名对**自有动作库**做的模糊匹配(不依赖部位字段 —— 那个字段脏)
//
// ⚠️ 达人视频**只在线播放, 不提供下载**:
//   · 不引入 video-download-btn 组件
//   · 不 require utils/video-save.js
//   · 不调 wx.downloadFile / wx.saveVideoToPhotosAlbum
//   · 自有动作库的演示视频在本页也只做**播放**(下载入口在动作库页, 那里原样保留)
const app = getApp();
const api = require('../../../utils/api.js');
const { buildTags, titleOf, enNameOf } = require('../../../utils/exerciseMeta.js');

function formatCount(n) {
  const v = Number(n || 0);
  if (!v) return '0';
  if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return String(v);
}

function durationText(sec) {
  const s = Number(sec || 0);
  if (!s) return '';
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

Page({
  data: {
    loading: true,
    loadError: false,
    board: null,
    curator: null,
    items: [],
    // ── 条目详情弹层 ──
    sheetOpen: false,
    sheetLoading: false,
    sheetItem: null,
    sheetMatches: [],
    videoError: false,
    // ── 记录训练: 复用现有的"添加动作"弹层(它负责填重量/次数 + exercise.add) ──
    showAddModal: false,
    sessionId: null,
    preselectedExercise: null,
    imgPrefix: '',
    locale: 'zh',
    theme: 'night',
    t: {},
  },

  onLoad(opts) {
    this.boardId = Number(opts.id || 0);
    this.curatorId = Number(opts.curatorId || 0);
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
      imgPrefix: app.globalData.imagePrefix || '',
    });
    if (!this.boardId) {
      this.setData({ loading: false, loadError: true });
      return;
    }
    this.load();
  },

  onShow() {
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
    });
  },

  _t(key, fallback) {
    const dict = this.data.t || {};
    return dict[key] || fallback || key;
  },

  /** 自有动作库字段 → 展示用(图片要拼 CDN 前缀, 库里存的是裸文件名) */
  _mapExercise(src, isZh) {
    const ex = src || {};
    return {
      id: ex.id ?? ex.exercise_id ?? null,
      name: ex.name || '',
      nameZh: ex.name_zh || '',
      imageName: ex.image_name || '',
      imageUrl: ex.image_name ? `${this.data.imgPrefix}/exer_images/${ex.image_name}` : '',
      videoName: ex.video_name || '',
      videoUrl: ex.video_name ? `${this.data.imgPrefix}/exer_videos/${ex.video_name}` : '',
      tags: buildTags(ex, this.data.t || {}, isZh),
      titleText: titleOf(ex, isZh),
      enText: enNameOf(ex),
      exerciseType: ex.exercise_type || null,
    };
  },

  async load() {
    this.setData({ loading: true, loadError: false });
    const isZh = (this.data.locale || 'zh') !== 'en';
    try {
      const res = await api.callCloud('pro.boardItems', { id: this.boardId });
      const result = (res && res.result) || {};
      const board = result.board || null;
      const curator = result.curator || null;
      const items = result.items || [];
      this.setData({
        loading: false,
        board: board
          ? {
              id: board.id,
              title: board.title,
              subtitle: board.subtitle || '',
              description: board.description || '',
              coverUrl: board.coverUrl || '',
              itemCount: board.itemCount || items.length,
            }
          : null,
        curator: curator
          ? {
              id: curator.id,
              name: curator.name || '',
              platform: curator.platform || '',
              avatarUrl: curator.avatarUrl || '',
              attributionText: curator.attributionText || '',
            }
          : null,
        items: items.map((it) => ({
          id: it.id,
          title: it.title,
          reason: it.reason || '',
          thumbnailUrl: it.thumbnail_url || '',
          playText: formatCount(it.view_count),
          likeText: formatCount(it.like_count),
          durationText: durationText(it.duration_sec),
          hasVideo: !!it.playUrl,
          exercise: this._mapExercise(
            {
              id: it.exercise_id,
              name: it.name,
              name_zh: it.name_zh,
              image_name: it.image_name,
              video_name: it.video_name,
              equipment_id: it.equipment_id,
              body_part_id: it.body_part_id,
              exercise_type: it.exercise_type,
            },
            isZh,
          ),
        })),
      });
      if (board && board.title) {
        wx.setNavigationBarTitle({ title: board.title });
      }
    } catch (err) {
      console.error('[pro] boardItems load failed', err);
      this.setData({ loading: false, loadError: true });
    }
  },

  // ── 条目详情弹层 ──
  async onItemTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const isZh = (this.data.locale || 'zh') !== 'en';
    this.setData({
      sheetOpen: true,
      sheetLoading: true,
      sheetItem: null,
      sheetMatches: [],
      videoError: false,
    });
    try {
      const res = await api.callCloud('pro.itemDetail', { id });
      const result = (res && res.result) || {};
      const item = result.item || null;
      const matches = result.matches || [];
      this.setData({
        sheetLoading: false,
        sheetItem: item
          ? {
              id: item.id,
              title: item.title,
              reason: item.reason || '',
              playUrl: item.playUrl || '',
              thumbnailUrl: item.thumbnail_url || '',
              platform: item.platform || '',
              sourceAuthor: item.source_author || '',
              attributionText: item.attribution_text || '',
              playText: formatCount(item.view_count),
              likeText: formatCount(item.like_count),
              durationText: durationText(item.duration_sec),
              exercise: this._mapExercise(
                {
                  id: item.exercise_id,
                  name: item.name,
                  name_zh: item.name_zh,
                  image_name: item.image_name,
                  video_name: item.video_name,
                  equipment_id: item.equipment_id,
                  body_part_id: item.body_part_id,
                  exercise_type: item.exercise_type,
                },
                isZh,
              ),
            }
          : null,
        // 匹配不到也要能正常用 → 列表为空也不报错
        sheetMatches: matches.map((m) => ({
          exerciseId: m.exerciseId,
          name: m.name,
          nameZh: m.nameZh,
          imageName: m.imageName || '',
          matchImg: m.imageName ? `${this.data.imgPrefix}/exer_images/${m.imageName}` : '',
          videoName: m.videoName || '',
          exerciseType: m.exerciseType || '',
          score: m.score,
          reason: m.reason,
        })),
      });
    } catch (err) {
      // ⚠️ 匹配失败 / 接口异常 → 不抛错, 弹层里展示占位, 用户仍可手动挑动作
      console.error('[pro] itemDetail load failed', err);
      this.setData({ sheetLoading: false });
    }
  },

  onSheetClose() {
    this.setData({ sheetOpen: false, sheetItem: null, sheetMatches: [], videoError: false });
  },

  /** 弹层内部点击不冒泡到遮罩 */
  noop() {},

  onVideoError() {
    this.setData({ videoError: true });
  },

  // ── 记录训练 ──
  async onRecordCurrent() {
    const item = this.data.sheetItem;
    if (!item || !item.exercise || !item.exercise.id) {
      wx.showToast({ title: this._t('PRO_NO_MATCH', '没匹配到动作，可手动选择'), icon: 'none' });
      return;
    }
    await this._openAddModal({
      id: item.exercise.id,
      name: item.exercise.name,
      name_zh: item.exercise.nameZh,
      image_name: item.exercise.imageName || null,
      video_name: item.exercise.videoName || null,
      exercise_type: item.exercise.exerciseType || null,
    });
  },

  async onRecordTap(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const m = this.data.sheetMatches[idx];
    if (!m) return;
    await this._openAddModal({
      id: m.exerciseId,
      name: m.name,
      name_zh: m.nameZh,
      image_name: m.imageName || null,
      video_name: m.videoName || null,
      exercise_type: m.exerciseType || null,
    });
  },

  /** 匹配不到 / 想换一个 → 手动挑动作(弹层停在"选动作"那一步) */
  async onManualPick() {
    await this._openAddModal(null);
  },

  async _openAddModal(preselected) {
    try {
      const session = await app.ensureRunningSession();
      if (!session || !session.id) {
        wx.showToast({ title: 'START FAILED', icon: 'none' });
        return;
      }
      this.setData({
        showAddModal: true,
        sessionId: session.id,
        preselectedExercise: preselected,
      });
    } catch (e) {
      console.error('[pro] ensureRunningSession failed', e);
      wx.showToast({ title: 'START FAILED', icon: 'none' });
    }
  },

  onAddModalClose() {
    this.setData({ showAddModal: false, preselectedExercise: null });
  },

  onAddModalExerciseAdded() {
    wx.showToast({
      title: this._t('PRO_RECORDED', '已加入本次训练'),
      icon: 'success',
    });
  },

  onRetry() {
    this.load();
  },
});
