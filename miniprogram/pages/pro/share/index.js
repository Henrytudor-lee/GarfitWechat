// pages/pro/share/index.js — 训练分享详情页(达人推荐 · v4)
//
// 数据: utils/pro-shares.js 的 fetchShareDetail({ id | sourceVideoId })
//   → { share, groups:[{ key, title, itemCount, items[] }] }
//   · groups 已经按**功能类别**分好组(后端聚合, 小程序端不做分组)
//   · 默认**只展开第一个面板**, 点面板头收起/展开
//   · 点动作行 → **就地展开**「达人的训练要点」(v4: 不跳二级页、不弹浮层)
//
// ⚠️ 达人视频只在线播放, 本页**没有任何下载入口**
// ⚠️ 界面**不出现置信度**(match_level / match_confidence 是内部数据)
// ⚠️ v4 起**不展示我们动作库的动作信息**(中文名/英文名/部位/器械/id) ——
//    用户点「开始训练」进现成的「添加动作」配置弹层就能看到
const app = getApp();
const { fetchShareDetail, formatCount, pickSharePlayUrl } = require('../../../utils/pro-shares.js');

Page({
  data: {
    loading: true,
    loadError: false,
    share: null,
    groups: [],
    followerText: '0',
    // ── 顶部播放器 ──
    playUrl: '',
    videoDead: false,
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
      const list = groups || [];
      this.setData({
        loading: false,
        share,
        // 默认只展开第一个面板; 动作行默认都不展开
        groups: list.map((g, idx) => ({
          ...g,
          open: idx === 0,
          items: (g.items || []).map((it) => ({ ...it, open: false })),
        })),
        followerText: formatCount(share && share.curator ? share.curator.subscriberCount : 0),
        // 播放地址: 分享级优先(后端正在补), 取不到退回条目级地址 → 不白屏
        playUrl: pickSharePlayUrl(share, list),
        videoDead: false,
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

  /** 点动作行 → 就地展开 / 收起「达人的训练要点」(v4: 不跳页、不弹框) */
  onItemTap(e) {
    const gIdx = Number(e.currentTarget.dataset.groupIndex);
    const iIdx = Number(e.currentTarget.dataset.itemIndex);
    const group = this.data.groups[gIdx];
    if (!group) return;
    this.setData({
      groups: this.data.groups.map((g, gi) => (
        gi !== gIdx ? g : {
          ...g,
          items: g.items.map((it, ii) => (ii === iIdx ? { ...it, open: !it.open } : it)),
        }
      )),
    });
  },

  /** 视频播不了 → 降级成封面 + 「视频暂不可用」(其余内容照常) */
  onVideoError() {
    this.setData({ videoDead: true });
  },

  /** 动作行右侧「开始训练」→ 打开现成的"添加动作"弹层 */
  async onStartTraining(e) {
    const gIdx = Number(e.currentTarget.dataset.groupIndex);
    const iIdx = Number(e.currentTarget.dataset.itemIndex);
    const group = this.data.groups[gIdx];
    const item = group && group.items ? group.items[iIdx] : null;
    if (!item) return;
    if (!item.matched || !item.matchedExerciseId) {
      // 没匹配到库内动作 → 没有可预选的目标动作, 提示一下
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
