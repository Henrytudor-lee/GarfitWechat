// components/recommend-sheet/index.js — 「全部推荐」弹框
//
// 2026-12-13 用户要求:
//   「查看全部推荐点击后不应该是跳新页面, 而是一个弹框页面」
//   「当用户开始训练后, 在结束训练右侧新增一个推荐动作按钮, 点击显示全部推荐弹框」
//
// 设计要点:
//   · 卡片外观与首页「为你推荐」区**完全一致** —— 复用同一个 recommend-card
//     组件(strip 形态), 不复制第二套卡片样式
//   · 胶囊避让: 底部抽屉, 顶边默认在 14vh; 运行时用 utils/window-metrics.js
//     实时算胶囊底边, 必要时把抽屉往下压(绝不让关闭按钮落到胶囊底下)
//   · 「加入训练」把动作抛给页面(首页) → 页面开 add-exercise-modal;
//     抛事件前先把弹框关掉, 避免弹框盖住加动作弹层
//   · 上一轮去掉的 ✕(不感兴趣)不在这里加回来
//   · 弹框里**没有**「查看全部推荐」入口(会自指 → 循环/空操作)

const app = getApp();
const { fetchRecommend, buildList, dict, isZhLocale } = require('../../utils/recommend.js');
const metrics = require('../../utils/window-metrics.js');

/** 抽屉默认最大高度(占屏高) —— 与 tools/check-capsule-safe.js 的审计表一致 */
const SHEET_MAX_VH = 86;

Component({
  properties: {
    isOpen: { type: Boolean, value: false },
    locale: { type: String, value: 'zh' },
    theme: { type: String, value: 'night' },
    // 当前训练 session —— 后端会剔除本 session 已练过的动作
    sessionId: { type: [String, Number], value: 0 },
    // 弹框里一次给多少条
    limit: { type: Number, value: 12 },
  },

  data: {
    list: [],
    loading: true,
    failed: false,
    t: {},
    sheetStyle: '',
    imgPrefix: '',
    vidPrefix: '',
    // 动作详情(点卡片进来)
    detailItem: null,
  },

  observers: {
    'isOpen': function (isOpen) {
      if (isOpen) {
        this.setData({
          t: dict(this.data.locale),
          imgPrefix: app.globalData.imagePrefix || '',
          vidPrefix: app.globalData.videoPrefix || '',
          detailItem: null,
        });
        this._applySheetStyle();
        this.load();
      }
    },
    'locale': function (locale) {
      this.setData({ t: dict(locale) });
      // 语言变了 → 列表重建(用缓存的 payload, 不重新请求)
      if (this._raw) this._applyPayload(this._raw);
    },
  },

  lifetimes: {
    attached() {
      this.setData({
        t: dict(this.data.locale),
        imgPrefix: app.globalData.imagePrefix || '',
        vidPrefix: app.globalData.videoPrefix || '',
      });
      this._applySheetStyle();
    },
  },

  methods: {
    noop() {},

    /**
     * 抽屉的顶部让位: 胶囊底边之下。
     * 胶囊取不到时用 statusBarHeight 兜底(utils/window-metrics.js 保证不为 0)。
     */
    _applySheetStyle() {
      const info = metrics.getWindowMetrics();
      const h = (info && info.windowHeight) || 0;
      const inset = metrics.getCapsuleTopInset();
      let style = '';
      if (h > 0) {
        const defaultTop = h * (1 - SHEET_MAX_VH / 100);
        const safeTop = Math.max(defaultTop, inset + 8);
        if (safeTop > defaultTop + 0.5) {
          const maxVh = Math.max(40, Math.round(((h - safeTop) / h) * 1000) / 10);
          style = `top: ${Math.round(safeTop)}px; max-height: ${maxVh}vh;`;
        }
      }
      this.setData({ sheetStyle: style });
    },

    async load(excludeIds) {
      this.setData({ loading: true, failed: false });
      try {
        const payload = await fetchRecommend({
          limit: this.data.limit || 12,
          excludeIds: excludeIds || [],
          sessionId: this.data.sessionId || 0,
        });
        this._raw = payload;
        this._applyPayload(payload);
      } catch (err) {
        console.warn('[recommend-sheet] load failed:', err);
        this.setData({ loading: false, failed: true });
      }
    },

    _applyPayload(payload) {
      const isZh = isZhLocale(this.data.locale);
      const list = buildList(payload, this.data.t || dict(this.data.locale), isZh);
      this.setData({ list: list, loading: false, failed: false });
    },

    onRetry() {
      this.load();
    },

    /** 换一批 */
    onMore() {
      const ids = (this.data.list || []).map((i) => i.id);
      this.load(ids);
    },

    onMaskTap(e) {
      if (e.target === e.currentTarget) this.onClose();
    },

    onSheetTap() {
      // catchtap 用来阻止点击冒泡到遮罩
    },

    onClose() {
      this.triggerEvent('close', {});
    },

    /** 点卡片 → 看动作详情(同一套 exercise-detail 组件) */
    onCardOpen(e) {
      const item = e.detail && e.detail.item;
      if (!item) return;
      this.setData({ detailItem: item });
    },

    onDetailBack() {
      this.setData({ detailItem: null });
    },

    /** 加入训练: 先关弹框, 再把动作交给页面 */
    onAdd(e) {
      const item = (e.detail && e.detail.item) || this.data.detailItem;
      if (!item) return;
      this.setData({ detailItem: null });
      this.triggerEvent('addexercise', { item: item });
    },
  },
});
