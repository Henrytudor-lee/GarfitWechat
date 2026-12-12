// components/recommend-card/index.js — 推荐卡片(横向卡片条 / 列表两种形态共用)
//
// 口径来源: docs/feature_design_recommendation_20261212.md §A6(可解释性) / §A7(交互落点)
//
// 卡片上只放三样东西(刻意克制):
//   1. 动作本身(图 + 名字 + 部位/器械)
//   2. **为什么推荐它**(主文案, 必现) —— 后端算好的因子驱动, 不是随便贴标签
//   3. 两个动作: 加入训练 / 不感兴趣
//
// ⚠️ 卡片自己不发请求, 只渲染父级给的 item —— 这样首页的推荐条和推荐页
//    用的是同一套渲染, 不会出现"两个地方文案不一样"。

const app = getApp();

Component({
  properties: {
    // utils/recommend.js buildItem() 产出的视图模型
    item: { type: Object, value: null },
    locale: { type: String, value: 'zh' },
    theme: { type: String, value: 'night' },
    // strip = 首页横向卡片(窄) / list = 推荐页列表(宽, 带次级文案)
    variant: { type: String, value: 'strip' },
    showActions: { type: Boolean, value: true },
  },

  data: {
    t: {},
  },

  observers: {
    'locale': function () {
      // 语言切换后字典要跟着换(i18n 字典是 app.globalData.t 里的快照)
      this.setData({ t: Object.assign({}, app.globalData.t || {}) });
    },
  },

  lifetimes: {
    attached() {
      this.setData({ t: Object.assign({}, app.globalData.t || {}) });
    },
  },

  methods: {
    onCardTap() {
      if (!this.data.item) return;
      this.triggerEvent('open', { item: this.data.item });
    },
    onAddTap() {
      if (!this.data.item) return;
      this.triggerEvent('add', { item: this.data.item });
    },
    onDismissTap() {
      if (!this.data.item) return;
      this.triggerEvent('dismiss', { item: this.data.item });
    },
  },
});
