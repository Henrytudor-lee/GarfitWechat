// pages/pro/curator/index.js — 达人页: 达人档案 + 板块列表
//
// 数据: RPC action=pro.creatorDetail { id } → { success, curator, boards:[板块] }
//   · 达人必须 active(隐藏的达人不下发)
//   · 板块**只含下面有已通过条目**的板块(避免出现空板块)
//   · 板块是纯分类容器 —— 没有审核状态, 不参与过滤
//
// ⚠️ 达人视频只有在线播放, 本页不出现任何下载入口。
const app = getApp();
const api = require('../../../utils/api.js');

function formatCount(n) {
  const v = Number(n || 0);
  if (!v) return '0';
  if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return String(v);
}

Page({
  data: {
    loading: true,
    loadError: false,
    curator: null,
    boards: [],
    locale: 'zh',
    theme: 'night',
    t: {},
  },

  onLoad(opts) {
    this.curatorId = Number(opts.id || 0);
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
    });
    if (!this.curatorId) {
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
      const res = await api.callCloud('pro.creatorDetail', { id: this.curatorId });
      const result = (res && res.result) || {};
      const curator = result.curator || null;
      const boards = result.boards || [];
      this.setData({
        loading: false,
        curator: curator
          ? {
              id: curator.id,
              name: curator.name,
              nameEn: curator.nameEn || '',
              platform: curator.platform || '',
              avatarUrl: curator.avatarUrl || '',
              bio: curator.bio || '',
              attributionText: curator.attributionText || '',
              followerText: formatCount(curator.subscriberCount),
              playText: formatCount(curator.viewCount),
              itemCount: curator.itemCount || 0,
            }
          : null,
        boards: boards.map((b) => ({
          id: b.id,
          title: b.title,
          subtitle: b.subtitle || '',
          description: b.description || '',
          coverUrl: b.coverUrl || '',
          bodyPartId: b.bodyPartId || '',
          itemCount: b.itemCount || 0,
        })),
      });
      if (curator && curator.name) {
        wx.setNavigationBarTitle({ title: curator.name });
      }
    } catch (err) {
      console.error('[pro] creatorDetail load failed', err);
      this.setData({ loading: false, loadError: true });
    }
  },

  onBoardTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/pro/board/index?id=${id}&curatorId=${this.curatorId}` });
  },

  onRetry() {
    this.load();
  },
});
