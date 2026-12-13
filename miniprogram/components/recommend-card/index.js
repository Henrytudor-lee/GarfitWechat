// components/recommend-card/index.js — 推荐卡片(横向卡片条 / 列表两种形态共用)
//
// 口径来源: docs/feature_design_recommendation_20261212.md §A6(可解释性) / §A7(交互落点)
//
// 卡片上只放三样东西(刻意克制):
//   1. 动作本身(图 + 名字 + 部位/器械)
//   2. **为什么推荐它**(主文案, 必现) —— 后端算好的因子驱动, 不是随便贴标签
//   3. 一个动作: 加入训练
//
// ⚠️ 卡片自己不发请求, 只渲染父级给的 item —— 这样首页的推荐条和推荐页
//    用的是同一套渲染, 不会出现"两个地方文案不一样"。
//
// ⚠️ 2026-12-13 去掉「不感兴趣」(✕):
//    用户原话「这里的 X 毫无意义啊, 点击就不推荐, 用户直接划走不就完了吗」
//    → 卡片上只留「加入训练」; 显式反馈(不感兴趣/屏蔽部位)仍在
//    推荐页(查看全部推荐)与 utils/recommend.js 的数据层里可用。

const { dict } = require('../../utils/recommend.js');

Component({
  properties: {
    // utils/recommend.js buildItem() 产出的视图模型
    item: { type: Object, value: null },
    locale: { type: String, value: 'zh' },
    theme: { type: String, value: 'night' },
    // strip = 首页横向卡片(窄, 固定宽度) / grid = 「全部推荐」弹框里的两列卡片(宽度弹性)
    // / list = 推荐页列表(宽, 带次级文案, 高度自适应)
    variant: { type: String, value: 'strip' },
    showActions: { type: Boolean, value: true },
  },

  data: {
    t: {},
  },

  observers: {
    'locale': function (locale) {
      // 字典按 locale 现取: 文案语言必须跟卡片里的动作名/部位/器械同一套
      this.setData({ t: dict(locale) });
    },
  },

  lifetimes: {
    attached() {
      this.setData({ t: dict(this.data.locale) });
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
  },
});
