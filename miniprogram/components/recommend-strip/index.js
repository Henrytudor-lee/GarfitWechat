// components/recommend-strip/index.js — 首页「开始训练」下方的横向推荐卡片条
//
// 口径来源: docs/feature_design_recommendation_20261212.md
//   §A4 冷启动(L0 走种子, 标题写「从{部位}开始」而不是「为你推荐」—— 诚实性优先)
//   §A7 交互落点(横向滚动卡片, 一屏 2.5 张, 共 6~8 条; 点卡片看详情, 快速加入训练)
//   §A8 用户可控性(换一批 / 不感兴趣 / 加入训练)
//
// ⚠️ 这个组件是**自足**的: 自己取数、自己渲染、自己处理反馈,
//    首页只需要放一个标签 + 注册组件(接入片段见交付报告)。
//    真正需要首页配合的只有两件事:
//      · bind:addexercise  → 首页用 preselectedExercise 打开 add-exercise-modal
//      · bind:openpage     → 首页跳推荐页(可选)

const app = getApp();
const { fetchRecommend, buildList, sendFeedback, fillTemplate } = require('../../utils/recommend.js');

Component({
  properties: {
    locale: { type: String, value: 'zh' },
    theme: { type: String, value: 'night' },
    // 当前训练 session —— 后端会剔除本 session 已练过的动作
    sessionId: { type: [String, Number], value: 0 },
    limit: { type: Number, value: 6 },
    // 首页在"当前训练"进行中时会把推荐区隐藏(§A7)
    visible: { type: Boolean, value: true },
  },

  data: {
    list: [],
    loading: true,
    failed: false,
    strategy: '',
    tier: '',
    title: '',
    subtitle: '',
    t: {},
    // 详情弹层
    showDetail: false,
    detailItem: null,
    imgPrefix: '',
    vidPrefix: '',
  },

  observers: {
    'locale': function () {
      this.setData({ t: Object.assign({}, app.globalData.t || {}) });
      this._applyTitle();
    },
    'sessionId': function () {
      // 首次不重复加载(attached 里已经 load 过一次)
      if (!this._loaded) return;
      this.load();
    },
    'visible': function (v) {
      // 首页在"当前训练"进行中时隐藏推荐区; 重新显示且还没数据时再拉一次
      if (v && !(this.data.list || []).length && !this._loaded) this.load();
    },
  },

  lifetimes: {
    attached() {
      this.setData({
        t: Object.assign({}, app.globalData.t || {}),
        imgPrefix: app.globalData.imagePrefix || '',
        vidPrefix: app.globalData.videoPrefix || '',
      });
      this.load();
    },
  },

  methods: {
    /** 弹层拦截 touchmove 用的空实现 */
    noop() {},

    async load(excludeIds) {
      // 隐藏时不取数(首页有训练进行中时推荐区是隐藏的)
      if (!this.data.visible) return;
      const isZh = (this.data.locale || 'zh') === 'zh';
      this.setData({ loading: true, failed: false });
      try {
        const payload = await fetchRecommend({
          limit: this.data.limit || 6,
          excludeIds: excludeIds || [],
          sessionId: this.data.sessionId || 0,
        });
        const list = buildList(payload, this.data.t, isZh);
        this.setData({
          list: list,
          loading: false,
          failed: false,
          strategy: payload.strategy || '',
          tier: payload.tier || '',
        });
        this._applyTitle();
        this._loaded = true;
      } catch (err) {
        console.warn('[recommend-strip] load failed:', err);
        this.setData({ loading: false, failed: true });
        this._loaded = true;
      }
    },

    /** 标题: L0(零记录)不承诺"个性化", 写「从{部位}开始」 */
    _applyTitle() {
      const t = this.data.t || {};
      const list = this.data.list || [];
      if (this.data.strategy === 'CURATED') {
        const part = list.length ? list[0].partLabel : '';
        this.setData({
          title: fillTemplate(t.RECOMMEND_TITLE_CURATED || '从{part}开始', { part: part }),
          subtitle: t.RECOMMEND_SUBTITLE_CURATED || '',
        });
      } else {
        this.setData({
          title: t.RECOMMEND_TITLE || '为你推荐',
          subtitle: this.data.strategy === 'MIXED'
            ? (t.RECOMMEND_SUBTITLE_MIXED || '')
            : (t.RECOMMEND_SUBTITLE_PERSONALIZED || ''),
        });
      }
    },

    onRetry() {
      this.load();
    },

    /** 换一批: 把上一批的 id 传回去, 服务端重排 */
    onMore() {
      const ids = (this.data.list || []).map((i) => i.id);
      this.load(ids);
    },

    onCardOpen(e) {
      const item = e.detail && e.detail.item;
      if (!item) return;
      this.setData({ showDetail: true, detailItem: item });
    },

    onCloseDetail() {
      this.setData({ showDetail: false });
    },

    /** 加入训练: 交给首页(首页才有 add-exercise-modal) */
    onAdd(e) {
      const item = (e.detail && e.detail.item) || this.data.detailItem;
      if (!item) return;
      this.triggerEvent('addexercise', { item: item });
      this.setData({ showDetail: false });
    },

    /** 不感兴趣: 落库 + 从当前列表里拿掉 */
    async onDismiss(e) {
      const item = (e.detail && e.detail.item) || this.data.detailItem;
      if (!item) return;
      const list = (this.data.list || []).filter((i) => i.id !== item.id);
      this.setData({ list: list, showDetail: false });
      try {
        await sendFeedback(item.id, 'dismiss', 'home');
        wx.showToast({ title: this.data.t.RECOMMEND_DISMISSED || '已不再推荐', icon: 'none' });
      } catch (err) {
        console.warn('[recommend-strip] dismiss failed:', err);
      }
    },

    onOpenPage() {
      this.triggerEvent('openpage', {});
    },
  },
});
