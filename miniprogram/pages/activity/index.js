// pages/activity/index.js — 活动页
//
// 目前页内只有一个板块: **牛人推荐**(达人列表)。
// 数据: RPC action=pro.curators → { success, list:[达人], total }
//
// 链路: 活动 tab → 牛人推荐板块 → 点某个达人 → pages/pro/curator/index?id=xxx
//       → 达人档案 + 板块列表 → pages/pro/board/index → 条目详情
// (curator / board 两层页面是**复用**已有实现, 本页不重写)
//
// ⚠️ 本页是**只读**的: 不写库、不提供任何视频下载入口(达人视频只在线播放)。
const app = getApp();
const api = require('../../utils/api.js');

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
    // 回到本页时同步一次语言/主题(用户在"我的"里切了语言也走这条)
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
      console.error('[activity] curators load failed', err);
      this.setData({ loading: false, loadError: true });
    }
  },

  /** 触底加载更多 */
  onReachBottom() {
    if (this.data.loading || !this.data.hasMore) return;
    this.setData({ page: this.data.page + 1 });
    this.load(false);
  },

  /** 点达人 → 复用已有的达人页(达人档案 + 板块列表) */
  onCuratorTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/pro/curator/index?id=${id}` });
  },

  /** 加载失败后重试 */
  onRetry() {
    this.load(true);
  },
});
