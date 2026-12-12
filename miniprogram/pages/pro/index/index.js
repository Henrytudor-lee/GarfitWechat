// pages/pro/index/index.js — 牛人推荐首页: 达人列表
//
// 数据来源: RPC action=pro.curators → { success, list:[达人], total }
//   · 后端只返回 **active 且名下有已通过条目** 的达人
//   · 达人带 boardCount / itemCount, 板块明细在达人页(pro.creatorDetail)才拉
//
// ⚠️ 达人视频只有**在线播放**, 没有下载入口(用户 2026-12-12 拍板)。
//    本页不引入 video-download-btn / utils/video-save.js, 也不调 wx.downloadFile。
const app = getApp();
const api = require('../../../utils/api.js');

/** 大数字 → 12.8万 / 3.2亿 */
function formatCount(n) {
  const v = Number(n || 0);
  if (!v) return '0';
  if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
  return String(v);
}

const PAGE_SIZE = 20;

Page({
  data: {
    loading: true,
    loadError: false,
    curators: [],
    total: 0,
    page: 1,
    hasMore: false,
    locale: 'zh',
    theme: 'night',
    t: {},
  },

  onLoad() {
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
    });
    this.load(true);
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

  async load(reset) {
    const page = reset ? 1 : this.data.page;
    this.setData({ loading: true, loadError: false });
    try {
      const res = await api.callCloud('pro.curators', { page, pageSize: PAGE_SIZE });
      const result = (res && res.result) || {};
      const list = result.list || [];
      const mapped = list.map((c) => ({
        id: c.id,
        name: c.name,
        nameEn: c.nameEn || '',
        platform: c.platform || '',
        avatarUrl: c.avatarUrl || '',
        bio: c.bio || '',
        followerText: formatCount(c.subscriberCount),
        playText: formatCount(c.viewCount),
        boardCount: c.boardCount || 0,
        itemCount: c.itemCount || 0,
      }));
      const total = result.total || 0;
      const merged = reset ? mapped : this.data.curators.concat(mapped);
      this.setData({
        loading: false,
        curators: merged,
        total,
        page,
        hasMore: merged.length < total,
      });
    } catch (err) {
      console.error('[pro] curators load failed', err);
      this.setData({ loading: false, loadError: true });
    }
  },

  /** 触底加载更多 */
  onReachBottom() {
    if (this.data.loading || !this.data.hasMore) return;
    this.setData({ page: this.data.page + 1 });
    this.load(false);
  },

  onCuratorTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/pro/curator/index?id=${id}` });
  },

  onRetry() {
    this.load(true);
  },
});
