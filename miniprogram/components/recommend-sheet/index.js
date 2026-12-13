// components/recommend-sheet/index.js — 「全部推荐」弹框
//
// 2026-12-13 用户要求(第 1 轮):
//   「查看全部推荐点击后不应该是跳新页面, 而是一个弹框页面」
//   「当用户开始训练后, 在结束训练右侧新增一个推荐动作按钮, 点击显示全部推荐弹框」
//
// 2026-12-13 用户要求(第 2 轮, 真机验过之后):
//   ① 高度增大一些, 只需要保留顶部的关闭小程序高度(胶囊避让) → 几乎全屏
//   ② 里面的动作模块宽度不要写死, 弹性设计, 一行显示两个
//   ③ 点动作模块不要跳"看演示视频"的详情页 → 直接开**动作配置弹框**
//      (add-exercise-modal: 填重量/次数那一步, 走 ensureRunningSession →
//       preselectedExercise → exercise.add, 与达人推荐详情页同一套流程)
//
// 设计要点:
//   · 卡片复用 recommend-card(variant="grid", 弹性两列), 与首页「为你推荐」
//     同一套卡片组件与固定高度规则, 不复制第二套样式
//   · 胶囊避让: utils/window-metrics.js 实时算胶囊底边 → 弹框顶边落在它下面,
//     取不到时用 statusBarHeight 兜底(绝不为 0), **不写死常数**
//   · 点卡片 = 点「加入训练」= 开动作配置弹框; 详情/演示视频那条路在这里不再出现
//   · 弹框里**没有**「查看全部推荐」入口(会自指 → 循环/空操作)

const app = getApp();
const { fetchRecommend, buildList, dict, isZhLocale } = require('../../utils/recommend.js');
const metrics = require('../../utils/window-metrics.js');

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
    // 弹框几何(运行时按胶囊位置算, 不写死常数)
    sheetStyle: '',
    imgPrefix: '',
    vidPrefix: '',
  },

  observers: {
    'isOpen': function (isOpen) {
      if (isOpen) {
        this.setData({
          t: dict(this.data.locale),
          imgPrefix: app.globalData.imagePrefix || '',
          vidPrefix: app.globalData.videoPrefix || '',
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
     * 弹框几何: **几乎全屏**, 顶部只留「胶囊避让」那一段。
     *
     * · top    = 胶囊底边 + 间隙(getMenuButtonBoundingClientRect 实时取)
     * · height = 视口高度 - top → 正好铺满胶囊区以下的所有空间
     *
     * ⚠️ 胶囊取不到时用 statusBarHeight + 胶囊带兜底(utils/window-metrics.js
     *   保证**绝不为 0**)—— 这里不写死任何常数。
     */
    _applySheetStyle() {
      const inset = metrics.getCapsuleTopInset();
      this.setData({
        sheetStyle: `top: ${inset}px; height: calc(100vh - ${inset}px);`,
      });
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

    /**
     * 点卡片 → 直接开**动作配置弹框**(add-exercise-modal)
     *
     * ⚠️ 2026-12-13 用户原话:
     *   「点击动作模块显示的是个什么玩意儿, 显示不完全, 而且除了看个视频其他啥也干不了?
     *     你还不如直接显示动作配置弹框界面」
     * → 详情/演示视频那条路在弹框场景里取消, 卡片与「加入训练」走同一条路:
     *   抛 addexercise → 页面 ensureRunningSession → preselectedExercise →
     *   add-exercise-modal(填重量/次数)→ exercise.add
     */
    onCardOpen(e) {
      const item = e.detail && e.detail.item;
      if (!item) return;
      this.triggerEvent('addexercise', { item: item });
    },

    /** 「加入训练」按钮: 与点卡片完全一致 */
    onAdd(e) {
      const item = e.detail && e.detail.item;
      if (!item) return;
      this.triggerEvent('addexercise', { item: item });
    },
  },
});
