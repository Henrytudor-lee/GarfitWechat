// components/recommend-strip/index.js — 首页「开始训练」下方的横向推荐卡片条
//
// 口径来源: docs/feature_design_recommendation_20261212.md
//   §A4 冷启动(L0 走种子, 标题写「从{部位}开始」而不是「为你推荐」—— 诚实性优先)
//   §A7 交互落点(横向滚动卡片, 一屏 2.5 张, 共 6~8 条; 点卡片看详情, 快速加入训练)
//   §A8 用户可控性(换一批 / 加入训练)
//
// ⚠️ 这个组件是**自足**的: 自己取数、自己渲染、自己处理反馈,
//    首页只需要放一个标签 + 注册组件(接入片段见交付报告)。
//    真正需要首页配合的只有两件事:
//      · bind:addexercise  → 首页用 preselectedExercise 打开 add-exercise-modal
//      · bind:openpage     → 首页跳推荐页(可选)
//
// ────────────────────────────────────────────────────────────────────────────
// 【2026-12-13 三处改动】
//   1. 中文口径: 动作名/部位/器械全部走中文来源, 字典按 locale 现取
//      (原来字典取 app.globalData.t 快照、locale 取组件属性, 两者不同步 →
//       出现过「为你推荐 / 按你的训练习惯排的」配英文动作名 + 英文部位的混写)
//   2. 卡片等高: 固定图片区 / 部位器械同行 / 理由固定行数 / 按钮底对齐
//      (统一高度写在 recommend-card/index.wxss, 这里只放宿主节点高度)
//   3. 自动循环无缝滚动: 列表渲染两份 + scroll-view 按固定速度位移,
//      到一份的宽度就回绕(两份内容一样 → 画面不变 → 无缝);
//      手势滑动时立刻停, 松手后平滑恢复; 页面隐藏(onHide)时停表。
//
// 【2026-12-13 去掉卡片上的 ✕】
//   用户原话:「这里的 X 毫无意义啊, 点击就不推荐, 用户直接划走不就完了吗」
//   → 卡片上只留「加入训练」; 显式反馈(不感兴趣/屏蔽部位)的接口与数据层
//     保留在 utils/recommend.js 与推荐页里, 这里不再暴露入口。

const app = getApp();
const { fetchRecommend, buildList, fillTemplate, dict, isZhLocale } = require('../../utils/recommend.js');

/**
 * 自动滚动参数
 *
 * · speedPxPerSec: 匀速速度(px/秒) —— 约 36px/s ≈ 每 4.5 秒换一张卡
 * · tickMs:        位移步进间隔(≈30fps) —— 只 setData 一个数字, 不搬数组
 * · resumeDelayMs: 松手后多久恢复自动滚动(给用户留一点时间继续滑)
 */
const AUTO_SCROLL = {
  speedPxPerSec: 36,
  tickMs: 32,
  resumeDelayMs: 1200,
};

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
    // 无缝循环用的第二份(内容与 list 一样, 只是 uid 不同 → wx:key 不打架)
    listCopy: [],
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
    // scroll-view 的滚动位置(px) —— 自动滚动只改这一个数字
    autoLeft: 0,
  },

  observers: {
    'locale': function (locale) {
      // 字典必须跟 locale 一起换: 文案语言和数据语言必须同源
      this.setData({ t: dict(locale) });
      this._applyTitle();
      // 语言变了 → 列表里的动作名/部位/器械要跟着重建
      // (用缓存的原始 payload 重算, 不重新请求)
      this._rebuildList();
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
        t: dict(this.data.locale),
        imgPrefix: app.globalData.imagePrefix || '',
        vidPrefix: app.globalData.videoPrefix || '',
      });
      this.load();
    },
    detached() {
      // 组件被卸载(首页隐藏推荐区) → 定时器必须停, 否则后台空转
      this._stopAuto();
      this._clearResumeTimer();
    },
  },

  /**
   * 页面生命周期: 切后台/onHide 时停表, 回来再起
   * (小程序里组件的 pageLifetimes 跟着页面走, 不用首页配合)
   */
  pageLifetimes: {
    show() {
      if (!this.data.visible) return;
      if (this._autoEnabled === undefined) {
        this._measure();
        return;
      }
      this._startAuto();
    },
    hide() {
      this._stopAuto();
    },
  },

  methods: {
    /** 弹层拦截 touchmove 用的空实现 */
    noop() {},

    async load(excludeIds) {
      // 隐藏时不取数(首页有训练进行中时推荐区是隐藏的)
      if (!this.data.visible) return;
      this.setData({ loading: true, failed: false });
      try {
        const payload = await fetchRecommend({
          limit: this.data.limit || 6,
          excludeIds: excludeIds || [],
          sessionId: this.data.sessionId || 0,
        });
        // 缓存原始 payload: 切语言时用它重建列表, 不用再请求一次
        this._raw = payload;
        this._applyPayload(payload);
        this._loaded = true;
      } catch (err) {
        console.warn('[recommend-strip] load failed:', err);
        this.setData({ loading: false, failed: true });
        this._loaded = true;
      }
    },

    /** 原始 payload → 视图模型(第二份用于无缝循环) */
    _applyPayload(payload) {
      const isZh = isZhLocale(this.data.locale);
      const t = this.data.t || dict(this.data.locale);
      const list = buildList(payload, t, isZh);
      this.setData({
        list: list,
        listCopy: list.map((item) => Object.assign({}, item, { uid: item.uid + '_c' })),
        loading: false,
        failed: false,
        strategy: payload.strategy || '',
        tier: payload.tier || '',
      }, () => {
        this._applyTitle();
        // 布局变了 → 重新量宽度并从头开始滚
        this._resetAutoScroll();
      });
    },

    /** 切语言后重建列表(不重新请求) */
    _rebuildList() {
      if (!this._raw) return;
      this._applyPayload(this._raw);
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

    onOpenPage() {
      this.triggerEvent('openpage', {});
    },

    // ══════════════════════════════════════════════════════════════════
    // 自动循环无缝滚动
    // ══════════════════════════════════════════════════════════════════

    /** 列表换了 → 回到起点重新滚 */
    _resetAutoScroll() {
      this._stopAuto();
      this._clearResumeTimer();
      this._scrollLeft = 0;
      this.setData({ autoLeft: 0 });
      this._measure();
    },

    /**
     * 量「一份列表」的宽度(循环周期) + 视口宽度。
     * 一份的宽度必须明显超过视口, 否则横滑本身就滚不动 → 不做自动滚动。
     */
    _measure() {
      const q = this.createSelectorQuery();
      q.select('.rstrip-copy').boundingClientRect();
      q.select('.rstrip-scroll').boundingClientRect();
      q.exec((res) => {
        const copy = (res && res[0] && res[0].width) || 0;
        const view = (res && res[1] && res[1].width) || 0;
        this._copyWidth = copy;
        this._viewportWidth = view;
        this._autoEnabled = copy > view + 24;
        if (this._autoEnabled) this._startAuto();
      });
    },

    _startAuto() {
      if (this._autoTimer) return;
      if (!this._autoEnabled) return;
      this._lastTick = Date.now();
      this._autoTimer = setInterval(() => this._autoTick(), AUTO_SCROLL.tickMs);
    },

    _stopAuto() {
      if (this._autoTimer) {
        clearInterval(this._autoTimer);
        this._autoTimer = null;
      }
      this._lastTick = 0;
    },

    _clearResumeTimer() {
      if (this._resumeTimer) {
        clearTimeout(this._resumeTimer);
        this._resumeTimer = null;
      }
    },

    /** 走一步: 匀速位移, 到一份的宽度就回绕 */
    _autoTick() {
      if (!this._autoEnabled) return;
      if (this._userTouching) return;
      const now = Date.now();
      const dt = this._lastTick ? Math.min(now - this._lastTick, 120) : AUTO_SCROLL.tickMs;
      this._lastTick = now;
      let next = (this._scrollLeft || 0) + (AUTO_SCROLL.speedPxPerSec * dt / 1000);
      const w = this._copyWidth || 0;
      if (w > 0 && next >= w) {
        // 两份内容一模一样 → 减去一份的宽度, 画面完全不变(无缝回绕)
        next -= w;
        if (next < 0) next += w;
      }
      this._scrollLeft = next;
      // 只 setData 一个数字, 不搬数组
      this.setData({ autoLeft: Math.round(next) });
    },

    /** 滚动事件: 记住真实位置(用户手势滑动时也走这里) */
    onScroll(e) {
      const left = e.detail && e.detail.scrollLeft;
      if (typeof left === 'number') this._scrollLeft = left;
    },

    /** 用户按下: 立刻接管, 停掉自动滚动 */
    onTouchStart() {
      this._userTouching = true;
      this._stopAuto();
      this._clearResumeTimer();
    },

    /** 用户松手: 平滑恢复自动滚动 */
    onTouchEnd() {
      this._userTouching = false;
      this._scheduleResume();
    },

    _scheduleResume() {
      this._clearResumeTimer();
      this._resumeTimer = setTimeout(() => {
        this._resumeTimer = null;
        this._normalizeScroll();
        this._startAuto();
      }, AUTO_SCROLL.resumeDelayMs);
    },

    /** 把位置归一到第一份列表里(第二份画面与第一份一样 → 归一化不改变视觉) */
    _normalizeScroll() {
      const w = this._copyWidth || 0;
      let left = this._scrollLeft || 0;
      if (w > 0 && left >= w) {
        left -= w;
        this._scrollLeft = left;
        this.setData({ autoLeft: Math.round(left) });
      }
    },
  },
});
