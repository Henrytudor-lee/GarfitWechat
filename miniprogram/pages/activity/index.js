// pages/activity/index.js — 活动页
//
// 页内两个板块:
//   ① **达人推荐**(训练分享卡片流) —— 一支源视频 = 一次分享
//      数据: utils/pro-shares.js 的 fetchShares() → { list, total, page, pageSize }
//      链路: 活动 tab → 达人推荐卡片(整卡可点) → pages/pro/share/index?id=xxx
//            → 类别折叠面板 → 点动作 → 动作弹框
//   ② 达人列表(谁在分享) —— RPC action=pro.curators → { success, list:[达人], total }
//      链路: 活动 tab → 达人 → pages/pro/curator/index?id=xxx
//      (curator 两层页面是**复用**已有实现, 本页不重写)
//
// ⚠️ 本页是**只读**的: 不写库、不提供任何视频下载入口(达人视频只在线播放)。
const app = getApp();
const api = require('../../utils/api.js');
const { fetchShares } = require('../../utils/pro-shares.js');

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
    // ── 达人推荐(训练分享) ──
    sharesLoading: true,
    sharesError: false,
    shares: [],
    shareLead: null,
    shareRest: [],
    shareTotal: 0,
    sharePage: 1,
    shareHasMore: false,
    locale: 'zh',
    theme: 'night',
    t: {},
  },

  onLoad(options) {
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
    });
    // 外部定位: 训练页「去看看」跳过来时带 ?focus=pro → 滚到达人推荐板块
    const focus = (options && options.focus) || app.globalData.activityFocus || '';
    if (app.globalData.activityFocus) app.globalData.activityFocus = '';
    this._focus = focus === 'pro' ? 'pro' : '';
    this.load(true);
    this.loadShares(true);
  },

  onShow() {
    // 回到本页时同步一次语言/主题(用户在"我的"里切了语言也走这条)
    this.setData({
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t || {},
    });
    // 兜底: 走 globalData 的定位请求(页面已在栈里时 query 不会重新触发 onLoad)
    if (app.globalData.activityFocus === 'pro') {
      app.globalData.activityFocus = '';
      this._focus = 'pro';
      if (this._ready) this._scrollToProBoard();
    }
  },

  onReady() {
    this._ready = true;
    if (this._focus === 'pro') this._scrollToProBoard();
  },

  /**
   * 滚到「达人推荐」板块
   *
   * 达人推荐本来就是活动页的**第一个板块**(页面标题之下), 所以即使定位失败,
   * 用户看到的也已经是达人推荐 —— 定位只是让它更准。
   */
  _scrollToProBoard() {
    this._focus = '';
    if (typeof wx === 'undefined' || !wx.createSelectorQuery) return;
    try {
      wx.createSelectorQuery()
        .select('#activity-pro-board')
        .boundingClientRect()
        .selectViewport()
        .scrollOffset()
        .exec((res) => {
          const rect = res && res[0];
          const scroll = res && res[1];
          if (!rect) return;
          const top = (rect.top || 0) + ((scroll && scroll.scrollTop) || 0);
          if (typeof wx.pageScrollTo === 'function') {
            wx.pageScrollTo({ scrollTop: Math.max(0, top - 12), duration: 200 });
          }
        });
    } catch (e) {
      console.warn('[activity] scroll to pro board failed', e);
    }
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

  /**
   * 达人推荐: 训练分享列表
   *
   * 数据走 utils/pro-shares.js 的数据层(现在是同源 mock, 接口有数据后只换那一层)。
   */
  async loadShares(reset) {
    const page = reset ? 1 : this.data.sharePage;
    this.setData({ sharesLoading: true, sharesError: false });
    try {
      const result = await fetchShares({ page, pageSize: PAGE_SIZE });
      const list = result.list || [];
      const merged = reset ? list : this.data.shares.concat(list);
      this.setData({
        sharesLoading: false,
        sharesError: false,
        shares: merged,
        // 第一条做头条大卡, 其余做行卡
        shareLead: merged[0] || null,
        shareRest: merged.slice(1),
        shareTotal: result.total || 0,
        sharePage: page,
        shareHasMore: merged.length < (result.total || 0),
      });
    } catch (err) {
      console.error('[activity] shares load failed', err);
      this.setData({ sharesLoading: false, sharesError: true });
    }
  },

  /** 触底加载更多(达人列表) */
  onReachBottom() {
    if (this.data.loading || !this.data.hasMore) return;
    this.setData({ page: this.data.page + 1 });
    this.load(false);
  },

  /** 触底加载更多(训练分享) */
  onReachBottomShare() {
    if (this.data.sharesLoading || !this.data.shareHasMore) return;
    this.setData({ sharePage: this.data.sharePage + 1 });
    this.loadShares(false);
  },

  /** 点达人 → 复用已有的达人页(达人档案 + 板块列表) */
  onCuratorTap(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/pro/curator/index?id=${id}` });
  },

  /** 点训练分享卡片(整卡可点) → 训练分享详情页
   *  卡片是共用组件 pro-share-card → 它抛的是自定义事件 cardtap(detail.id)
   */
  onShareTap(e) {
    const id = (e.detail && e.detail.id)
      || (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id);
    if (!id) return;
    wx.navigateTo({ url: `/pages/pro/share/index?id=${id}` });
  },

  /** 加载失败后重试 */
  onRetry() {
    this.load(true);
  },

  /** 训练分享加载失败后重试 */
  onRetryShare() {
    this.loadShares(true);
  },
});
