// pages/pro/share/index.js — 训练分享详情页(达人推荐)
//
// 数据: utils/pro-shares.js 的 fetchShareDetail({ id | sourceVideoId })
//   → { share, groups:[{ key, title, itemCount, items[] }] }
//   · groups 已经按**功能类别**分好组(后端聚合, 小程序端不做分组)
//   · 默认**只展开第一个面板**, 点面板头收起/展开
//   · 点动作 → 弹框(达人视频 + 训练要点 + 库内动作卡 + 开始训练)
//
// ⚠️ 达人视频只在线播放, 本页**没有任何下载入口**
// ⚠️ 界面**不出现置信度**(match_level / match_confidence 是内部数据)
const app = getApp();
const { fetchShareDetail, formatCount } = require('../../../utils/pro-shares.js');

Page({
  data: {
    loading: true,
    loadError: false,
    share: null,
    groups: [],
    followerText: '0',
    // ── 动作弹框 ──
    sheetOpen: false,
    sheetItem: null,
    // ── 记录训练: 复用现有的"添加动作"弹层(它负责填重量/次数 + exercise.add) ──
    showAddModal: false,
    sessionId: null,
    preselectedExercise: null,
    locale: 'zh',
    theme: 'night',
    t: {},
  },

  onLoad(opts) {
    this.shareId = opts && opts.id ? Number(opts.id) : 0;
    this.sourceVideoId = (opts && opts.sourceVideoId) || '';
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
    });
    if (!this.shareId && !this.sourceVideoId) {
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

  async load() {
    this.setData({ loading: true, loadError: false });
    try {
      const { share, groups } = await fetchShareDetail({
        id: this.shareId,
        sourceVideoId: this.sourceVideoId,
      });
      this.setData({
        loading: false,
        share,
        // 默认只展开第一个面板
        groups: (groups || []).map((g, idx) => ({ ...g, open: idx === 0 })),
        followerText: formatCount(share && share.curator ? share.curator.subscriberCount : 0),
      });
      if (share && share.title) {
        // 导航栏标题取分享主题(太长就截断, 免得挤爆导航栏)
        wx.setNavigationBarTitle({ title: share.title.slice(0, 12) });
      }
    } catch (err) {
      console.error('[pro-share] shareDetail load failed', err);
      this.setData({ loading: false, loadError: true });
    }
  },

  /** 折叠面板: 点面板头收起 / 展开 */
  onGroupTap(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    this.setData({
      groups: this.data.groups.map((g) => (g.key === key ? { ...g, open: !g.open } : g)),
    });
  },

  /** 点动作 → 打开弹框 */
  onItemTap(e) {
    const gIdx = Number(e.currentTarget.dataset.groupIndex);
    const iIdx = Number(e.currentTarget.dataset.itemIndex);
    const group = this.data.groups[gIdx];
    const item = group && group.items ? group.items[iIdx] : null;
    if (!item) return;
    this.setData({ sheetOpen: true, sheetItem: item });
  },

  onSheetClose() {
    this.setData({ sheetOpen: false, sheetItem: null });
  },

  /** 弹框里的「开始训练」 → 打开现有的"添加动作"弹层 */
  async onStartTraining(e) {
    const item = (e && e.detail && e.detail.item) || this.data.sheetItem;
    if (!item || !item.matchedExerciseId) {
      wx.showToast({ title: this._t('PRO_SHARE_NO_MATCH', '暂无匹配动作'), icon: 'none' });
      return;
    }
    await this._openAddModal({
      id: item.matchedExerciseId,
      name: item.name,
      name_zh: item.nameZh,
      image_name: item.imageName || null,
      video_name: item.videoName || null,
      exercise_type: item.exerciseType || null,
    });
  },

  async _openAddModal(preselected) {
    try {
      const session = await app.ensureRunningSession();
      if (!session || !session.id) {
        wx.showToast({ title: 'START FAILED', icon: 'none' });
        return;
      }
      this.setData({
        sheetOpen: false,
        sheetItem: null,
        showAddModal: true,
        sessionId: session.id,
        preselectedExercise: preselected,
      });
    } catch (e) {
      console.error('[pro-share] ensureRunningSession failed', e);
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
