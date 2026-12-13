// pages/recommend/index.js — 推荐动作页(首页推荐条点「查看全部」进来)
//
// 口径来源: docs/feature_design_recommendation_20261212.md
//   §A6 可解释性(主文案必现 / 次文案可展开 / 因子分解明细)
//   §A8 用户可控性(换一批 / 不感兴趣 / 屏蔽部位 / 加入训练)
//
// 页面自己取数、自己渲染, 不依赖首页状态 —— 首页只负责跳过来。
//
// ⚠️ 2026-12-13:
//   · 字典按 locale 现取(与推荐条同一口径) → 不会出现中英混写
//   · 首页「为你推荐」卡片上的 ✕ 已去掉, 但**显式反馈能力保留在本页**
//     (详情弹层的「不感兴趣」+ 顶部屏蔽部位), 数据层不变。

const app = getApp();
const {
  fetchRecommend, buildList, sendFeedback, blockPart, getProfile, factorLabel, fillTemplate, dict, isZhLocale,
} = require('../../utils/recommend.js');

const FACTOR_ORDER = ['R', 'C', 'F', 'S', 'B', 'V', 'Q'];

Page({
  data: {
    list: [],
    loading: true,
    failed: false,
    strategy: '',
    tier: '',
    strategyLabel: '',
    title: '',
    subtitle: '',
    t: {},
    locale: 'zh',
    theme: 'night',
    imgPrefix: '',
    vidPrefix: '',
    // 详情弹层
    showDetail: false,
    detailItem: null,
    // 展开"为什么推荐这个"
    expandedId: 0,
    // 屏蔽部位
    partChips: [],
    // 加入训练
    showAddModal: false,
    preselectedExercise: null,
    sessionId: 0,
  },

  onLoad() {
    const locale = app.globalData.language || 'zh';
    this.setData({
      locale: locale,
      theme: app.globalData.theme || 'night',
      t: dict(locale),
      imgPrefix: app.globalData.imagePrefix || '',
      vidPrefix: app.globalData.videoPrefix || '',
    });
    this.load();
    this.loadBlocked();
  },

  onShow() {
    // 从"加入训练"弹层回来时, 同步一次被屏蔽的部位
    this.loadBlocked();
  },

  async load(excludeIds) {
    this.setData({ loading: true, failed: false });
    try {
      const payload = await fetchRecommend({
        limit: 8,
        excludeIds: excludeIds || [],
        sessionId: this.data.sessionId || 0,
      });
      // 缓存原始 payload: 切语言时用它重建, 不用重新请求
      this._raw = payload;
      this._applyPayload(payload);
    } catch (err) {
      console.warn('[recommend] load failed:', err);
      this.setData({ loading: false, failed: true });
    }
  },

  /** 原始 payload → 视图模型 */
  _applyPayload(payload) {
    const isZh = isZhLocale(this.data.locale);
    const t = this.data.t || dict(this.data.locale);
    const list = buildList(payload, t, isZh).map((item) => Object.assign({}, item, {
      factorRows: this._factorRows(item.factors),
    }));
    this.setData({
      list: list,
      loading: false,
      failed: false,
      strategy: payload.strategy || '',
      tier: payload.tier || '',
      strategyLabel: this._strategyLabel(payload.strategy),
      title: this._title(payload.strategy, list),
      subtitle: this._subtitle(payload.strategy),
    });
  },

  /** 切语言: 字典 + 列表一起换(用缓存的 payload 重算, 不重新请求) */
  onLocaleChange(locale) {
    this.setData({ locale: locale, t: dict(locale) });
    if (this._raw) this._applyPayload(this._raw);
  },

  _strategyLabel(strategy) {
    const t = this.data.t || {};
    if (strategy === 'CURATED') return t.RECOMMEND_STRATEGY_CURATED || '新手起步';
    if (strategy === 'MIXED') return t.RECOMMEND_STRATEGY_MIXED || '为你调整中';
    return t.RECOMMEND_STRATEGY_PERSONALIZED || '为你推荐';
  },

  _title(strategy, list) {
    const t = this.data.t || {};
    if (strategy === 'CURATED') {
      const part = list.length ? list[0].partLabel : '';
      return fillTemplate(t.RECOMMEND_TITLE_CURATED || '从{part}开始', { part: part });
    }
    return t.RECOMMEND_TITLE || '为你推荐';
  },

  _subtitle(strategy) {
    const t = this.data.t || {};
    if (strategy === 'CURATED') return t.RECOMMEND_SUBTITLE_CURATED || '';
    if (strategy === 'MIXED') return t.RECOMMEND_SUBTITLE_MIXED || '';
    return t.RECOMMEND_SUBTITLE_PERSONALIZED || '';
  },

  _factorRows(factors) {
    const t = this.data.t || {};
    const isZh = (this.data.locale || 'zh') === 'zh';
    const f = factors || {};
    return FACTOR_ORDER.map((k) => {
      const v = Number(f[k] || 0);
      return {
        key: k,
        label: factorLabel(k, t, isZh),
        value: Math.round(v * 100) / 100,
        pct: Math.max(0, Math.min(100, Math.round(v * 100))),
      };
    });
  },

  async loadBlocked() {
    try {
      const res = await getProfile();
      this._blocked = (res && res.blocked_parts) || [];
      this._applyPartChips();
    } catch (err) {
      this._blocked = [];
    }
  },

  _applyPartChips() {
    const blocked = this._blocked || [];
    const seen = {};
    const chips = [];
    (this.data.list || []).forEach((item) => {
      if (!item.partId || seen[item.partId]) return;
      seen[item.partId] = true;
      chips.push({
        id: item.partId,
        label: item.partLabel,
        blocked: blocked.indexOf(String(item.partId)) >= 0,
      });
    });
    this.setData({ partChips: chips });
  },

  // ── 交互 ──
  noop() {},

  onMore() {
    const ids = (this.data.list || []).map((i) => i.id);
    this.load(ids);
  },

  onReload() {
    this.load();
  },

  onOpenDetail(e) {
    const item = e.detail && e.detail.item;
    if (!item) return;
    this.setData({ showDetail: true, detailItem: item });
  },

  onCloseDetail() {
    this.setData({ showDetail: false });
  },

  onToggleWhy(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedId: this.data.expandedId === id ? 0 : id });
  },

  async onDismiss(e) {
    // 卡片上的 ✕ 已去掉 → 这里只剩详情弹层的「不感兴趣」按钮触发,
    // 那个按钮是普通 tap 事件(没有 e.detail.item) → 回退到当前详情项
    const item = (e && e.detail && e.detail.item) || this.data.detailItem;
    if (!item) return;
    this.setData({
      list: (this.data.list || []).filter((i) => i.id !== item.id),
      showDetail: false,
    });
    this._applyPartChips();
    try {
      await sendFeedback(item.id, 'dismiss', 'recommend_page');
      wx.showToast({ title: this.data.t.RECOMMEND_DISMISSED || '已不再推荐', icon: 'none' });
    } catch (err) {
      console.warn('[recommend] dismiss failed:', err);
    }
  },

  /** 屏蔽部位(再点一次取消) */
  async onToggleBlock(e) {
    const partId = e.currentTarget.dataset.id;
    if (!partId) return;
    const chip = (this.data.partChips || []).find((c) => c.id === partId);
    if (!chip) return;
    const next = !chip.blocked;
    try {
      await blockPart(partId, next);
      this._blocked = next
        ? Array.from(new Set((this._blocked || []).concat([String(partId)])))
        : (this._blocked || []).filter((p) => String(p) !== String(partId));
      this._applyPartChips();
      wx.showToast({
        title: next
          ? (this.data.t.RECOMMEND_BLOCKED || '已屏蔽')
          : (this.data.t.RECOMMEND_UNBLOCKED || '已取消屏蔽'),
        icon: 'none',
      });
      this.load();
    } catch (err) {
      console.warn('[recommend] block failed:', err);
    }
  },

  /** 加入训练: 走全局 add-exercise-modal(preselectedExercise 零新增逻辑) */
  async onAdd(e) {
    const item = e.detail && e.detail.item;
    if (!item) return;
    let session = app.globalData.runningSession;
    if (!session) {
      session = await app.ensureRunningSession();
      if (!session) {
        wx.showToast({ title: this.data.t.RECOMMEND_START_FAILED || '训练开启失败', icon: 'none' });
        return;
      }
    }
    this.setData({
      showAddModal: true,
      preselectedExercise: item.exercise,
      sessionId: session._id || session.id || 0,
      showDetail: false,
    });
  },

  onAddModalClose() {
    this.setData({ showAddModal: false, preselectedExercise: null });
  },

  async onAddModalExerciseAdded(e) {
    const addedId = e && e.detail && e.detail.addedExerciseId;
    this.setData({ showAddModal: false, preselectedExercise: null });
    // §A8: 已加入训练 → 记一条 add 反馈(7 天内因子 2 额外降权)
    if (addedId) {
      try {
        await sendFeedback(addedId, 'add', 'recommend_page');
      } catch (err) {
        console.warn('[recommend] add feedback failed:', err);
      }
    }
    this.load();
  },
});
