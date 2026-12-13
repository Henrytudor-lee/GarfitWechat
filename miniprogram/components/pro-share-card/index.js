// components/pro-share-card/index.js —— 达人训练分享卡片(**共用组件**)
//
// ══════════════════════════════════════════════════════════════════
//  被谁引用(改动这个组件 = 同时改这两个页面的卡片外观)
// ══════════════════════════════════════════════════════════════════
//   ① pages/activity/index.wxml —— 活动页「达人推荐」板块
//        variant="lead"  → 第一条做头条大卡
//        variant="row"   → 其余做行卡
//   ② pages/index/index.wxml     —— 训练页(首页)「达人推荐」区块
//        variant="lead" + variant="row" → 直接内嵌前 3 条(用户 2026-12-13 要求)
//        排版与活动页完全一致(第一条大卡 + 其余行卡)
//
// ══════════════════════════════════════════════════════════════════
//  数据同源
// ══════════════════════════════════════════════════════════════════
//   两个页面都从 utils/pro-shares.js 的 fetchShares() 取数(真接口 pro.shares),
//   组件**自己不发请求**, 只渲染传进来的 share 对象 ——
//   所以卡片长什么样只有这一份实现, 视觉永远一致。
//
// 事件: 整卡可点 → triggerEvent('cardtap', { id }) → 由页面负责跳转
//       (跳转逻辑留在页面里: 组件不关心要跳哪儿)
const app = getApp();

Component({
  properties: {
    // 一条分享(utils/pro-shares.js 的 normalizeShare 结构)
    share: { type: Object, value: null },
    // 'lead' = 头条大卡(16:9 封面) / 'row' = 行卡(左封面右信息)
    variant: { type: String, value: 'row' },
    locale: { type: String, value: 'zh' },
    theme: { type: String, value: 'night' },
  },

  data: {
    t: {},   // i18n 字典(组件自带一份, 页面不用再传一遍)
  },

  observers: {
    // 切语言 → 重新拿字典(卡片里的"时长""拆出 N 个动作"等文案)
    locale() {
      this.setData({ t: Object.assign({}, app.globalData.t || {}) });
    },
  },

  lifetimes: {
    attached() {
      this.setData({ t: Object.assign({}, app.globalData.t || {}) });
    },
  },

  methods: {
    /** 整卡可点: 把 share id 抛给页面, 由页面决定跳哪儿 */
    onCardTap() {
      const share = this.data.share;
      if (!share || !share.id) return;
      this.triggerEvent('cardtap', { id: share.id });
    },
  },
});
