// components/stats-chart-viewer — 重量进步曲线的全屏可缩放视图
//
// 用途: 统计页那张小图只有一行, 看不清每个点对应哪段时间。
//       点一下小图 → 打开这个全屏视图, 可以捏合缩放 / 按钮缩放 / 双击复位,
//       点任意一个点看 tooltip(日期 + 重量×次数 + 组号 + 当天训练次数)。
//
// 为什么自己画不用图表库:
//   项目里没有 ECharts 之类的依赖, 也不打算为一个页面引入 ~1MB 的库。
//   Canvas 2d 自绘能完全控制手势, 包体零增量, 离线可用。
//
// ⚠️ 画布节点必须留在页面里(不能 wx.canvasToTempFilePath 转图片):
//   转成图片后就没有任何交互了 —— 这正是改造前的病根。
//   统计页里没有 video/map 这类原生组件, 不会触发原生层遮挡问题。
const chart = require('../../utils/stats-chart.js');
// 顶部让位高度统一走公共封装(全屏弹框同一套胶囊口径, 别再各写一份公式)
const metrics = require('../../utils/window-metrics.js');

Component({
  properties: {
    // 后端 stats.exerciseRecords 返回的按天聚合记录
    records: {
      type: Array,
      value: [],
    },
    // 主题: 'day' | 'night'
    theme: {
      type: String,
      value: 'night',
    },
    // i18n 字典
    dict: {
      type: Object,
      value: null,
    },
  },

  data: {
    // 当前选中的点(全局索引), -1 = 没选
    activeIndex: -1,
    // tooltip 文案(两行)
    tooltipTitle: '',
    tooltipDetail: '',
    tooltipVisible: false,
    // 缩放状态放在 data 里, 便于 wxss/逻辑共享
    scale: 1,
    offset: 0,
    // 顶部让位高度(px) —— 按微信胶囊的**真实底边**算, 不是写死常数。
    // 页面是 navigationStyle: custom, 胶囊浮在内容之上; 全屏层不避让的话,
    // 右上角的 ✕ 会被胶囊压住 → 点不到 → 退不出去(2026-12-12 用户反馈)。
    topInset: 0,
  },

  observers: {
    records: function () {
      // 数据换了 → 重置缩放, 重新画
      this.setData({ scale: 1, offset: 0, activeIndex: -1, tooltipVisible: false });
      this._render();
    },
    theme: function () {
      this._render();
    },
    dict: function () {
      // 语言换了 → 已经显示的 tooltip 要按新语言重写
      if (this.data.activeIndex >= 0) this._setActive(this.data.activeIndex);
      else this._render();
    },
  },

  lifetimes: {
    attached: function () {
      // 组件刚挂上, canvas 节点还拿不到, 等 ready。
      // 顶部让位在这里算一次(胶囊位置在这一刻就是最终位置)。
      this.setData({ topInset: metrics.getCapsuleTopInset() });
    },
    ready: function () {
      this._initCanvas();
    },
  },

  methods: {
    _initCanvas() {
      const self = this;
      const query = wx.createSelectorQuery().in(this);
      query.select('#chartCanvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const item = res && res[0];
          if (!item || !item.node) return;
          const canvas = item.node;
          const ctx = canvas.getContext('2d');
          const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio)
            || wx.getSystemInfoSync().pixelRatio
            || 2;
          const w = Math.round(item.width || 320);
          const h = Math.round(item.height || 400);
          canvas.width = w * dpr;
          canvas.height = h * dpr;
          ctx.scale(dpr, dpr);
          self._canvas = canvas;
          self._ctx = ctx;
          self._size = { w, h };
          self._render();
        });
    },

    _colors() {
      const theme = this.data.theme || 'night';
      // theme.js 顶层会调 getApp(), 这里直接 require 是安全的(小程序运行时)
      const themeVars = (require('../../utils/theme.js').THEMES || {})[theme] || {};
      return chart.buildColors(themeVars);
    },

    _series() {
      return chart.buildChartSeries(this.data.records || []);
    },

    _render() {
      if (!this._ctx) return;
      const series = this._series();
      if (!series.hasData) {
        this._ctx.clearRect(0, 0, this._size.w, this._size.h);
        this._layout = null;
        return;
      }
      this._layout = chart.drawChart(this._ctx, {
        width: this._size.w,
        height: this._size.h,
        series,
        colors: this._colors(),
        scale: this.data.scale,
        offset: this.data.offset,
        activeIndex: this.data.activeIndex,
        // 放大到 2 倍以上才开始标数值, 否则小图上挤成一团
        showValueLabels: this.data.scale >= 2,
      });
    },

    // ─────────────────── 缩放按钮 ───────────────────

    onZoomIn() {
      this._applyZoom(chart.zoomScale(this.data.scale, 'in'));
    },

    onZoomOut() {
      this._applyZoom(chart.zoomScale(this.data.scale, 'out'));
    },

    onReset() {
      this.setData({ scale: 1, offset: 0, activeIndex: -1, tooltipVisible: false });
      this._render();
    },

    onClose() {
      this.triggerEvent('close');
    },

    /**
     * 按钮缩放 —— 以视图中心为锚, 中心那个点缩放前后不动
     */
    _applyZoom(newScale) {
      const layout = this._layout;
      if (!layout || layout.empty) return;
      const anchorX = layout.plotW / 2;
      const next = chart.zoomAround(
        { scale: this.data.scale, offset: this.data.offset },
        newScale,
        anchorX,
        { plotW: layout.plotW, total: layout.total }
      );
      this.setData({ scale: next.scale, offset: next.offset });
      this._render();
    },

    // ─────────────────── 手势 ───────────────────

    onTouchStart(e) {
      const touches = e.touches || [];
      this._touch = {
        startX: touches[0] ? touches[0].x : 0,
        startY: touches[0] ? touches[0].y : 0,
        lastX: touches[0] ? touches[0].x : 0,
        lastY: touches[0] ? touches[0].y : 0,
        startTime: Date.now(),
        moved: false,
        // 双指捏合的基准
        pinchDist: touches.length >= 2 ? this._distance(touches[0], touches[1]) : 0,
        pinchScale: this.data.scale,
        pinchOffset: this.data.offset,
      };
    },

    onTouchMove(e) {
      const touches = e.touches || [];
      const t = this._touch;
      if (!t) return;

      // 双指捏合 → 缩放
      if (touches.length >= 2 && t.pinchDist > 0) {
        const dist = this._distance(touches[0], touches[1]);
        if (dist > 0) {
          const layout = this._layout;
          if (layout && !layout.empty) {
            const midX = (touches[0].x + touches[1].x) / 2;
            const anchorX = midX - layout.plotLeft;
            const next = chart.zoomAround(
              { scale: t.pinchScale, offset: t.pinchOffset },
              t.pinchScale * (dist / t.pinchDist),
              anchorX,
              { plotW: layout.plotW, total: layout.total }
            );
            this.setData({ scale: next.scale, offset: next.offset });
            this._render();
          }
        }
        t.moved = true;
        return;
      }

      // 单指拖动 → 平移
      if (touches.length === 1) {
        const dx = touches[0].x - t.lastX;
        const dy = touches[0].y - t.lastY;
        if (Math.abs(touches[0].x - t.startX) > 4 || Math.abs(touches[0].y - t.startY) > 4) {
          t.moved = true;
        }
        const layout = this._layout;
        if (layout && !layout.empty && t.moved) {
          // 横向拖动 → 沿时间轴平移; 纵向拖动没有意义(只有一条曲线)
          const span = layout.span;
          const delta = -(dx / layout.plotW) * span;
          const offset = chart.clampOffset(
            this.data.offset + delta,
            layout.total,
            span
          );
          this.setData({ offset });
          this._render();
        }
        t.lastX = touches[0].x;
        t.lastY = touches[0].y;
      }
    },

    onTouchEnd(e) {
      const t = this._touch;
      this._touch = null;
      if (!t) return;

      const changed = (e.changedTouches && e.changedTouches[0]) || null;
      const x = changed ? changed.x : t.startX;
      const y = changed ? changed.y : t.startY;

      // 拖动过 → 不算点击
      if (t.moved) return;

      const dt = Date.now() - t.startTime;
      // 超过 300ms 视为长按, 不弹 tooltip
      if (dt > 300) return;

      // 双击 → 复位(两次点击间隔 <300ms 且位移 <10px)
      const now = Date.now();
      if (this._lastTap && now - this._lastTap.time < 300
        && Math.abs(this._lastTap.x - x) < 10 && Math.abs(this._lastTap.y - y) < 10) {
        this._lastTap = null;
        this.onReset();
        return;
      }
      this._lastTap = { time: now, x, y };

      this._selectPoint(x, y);
    },

    _distance(a, b) {
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      return Math.sqrt(dx * dx + dy * dy);
    },

    /**
     * 点选数据点 → 显示 tooltip
     */
    _selectPoint(x, y) {
      const layout = this._layout;
      if (!layout || layout.empty) return;
      const idx = chart.hitTest(layout, x, y, 30);
      if (idx < 0) {
        this.setData({ activeIndex: -1, tooltipVisible: false });
        this._render();
        return;
      }
      this._setActive(idx);
    },

    /**
     * 选中某个点并生成 tooltip 文案(不依赖触点坐标, 语言切换时可以复用)
     */
    _setActive(idx) {
      const series = this._series();
      const point = series.points[idx];
      if (!point) return;
      const prevIdx = chart.prevComparableIndex(series, idx);
      const prev = prevIdx >= 0 ? series.points[prevIdx] : null;
      const lines = chart.formatTooltip(point, prev, {
        t: this.data.dict || {},
        metric: series.metric,
      });
      this.setData({
        activeIndex: idx,
        tooltipTitle: lines[0] || '',
        tooltipDetail: lines[1] || '',
        tooltipVisible: true,
      });
      this._render();
    },
  },
});
