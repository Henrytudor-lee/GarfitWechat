// components/pro-action-sheet/index.js —— 达人推荐「动作弹框」
//
// 弹框三块(设计稿 docs/pro_recommend_ui_mock_20261212.html §3):
//   ① 达人视频播放位(自有域名代理流式转发, **只在线播放, 不提供下载**)
//   ② 达人的训练要点(达人侧原话要点; 没有就明确写「暂无指导」, 不编)
//   ③ 我们动作库的动作卡(中文名 · 英文名 · 主攻部位 · 器械) + 「开始训练」
//      · 没匹配到库内动作 → 显示「暂无匹配动作」, 「开始训练」**置灰**(不隐藏整块)
//
// ⚠️ 界面**一律不出现置信度**(match_level / match_confidence 是内部数据, 只给运营看)
// ⚠️ 达人视频**不支持下载到相册** —— 本组件不引入 video-download-btn,
//    不 require utils/video-save.js, 不调 wx.downloadFile / wx.saveVideoToPhotosAlbum
const app = getApp();
const {
  getCapsuleRect, getCapsuleTopInset, getWindowMetrics,
} = require('../../utils/window-metrics.js');
const { EQUIP_MAP_ZH, BODY_PART_MAP_ZH } = require('../../utils/maps.js');

/** 弹层顶边 = 胶囊底边 + 8px(设计稿口径) */
const SHEET_TOP_GAP = 8;
/** 弹层最大高度占屏高的比例(上限; 实际再被胶囊让位高度卡一道) */
const SHEET_MAX_RATIO = 0.86;

Component({
  properties: {
    /** 是否打开 */
    isOpen: { type: Boolean, value: false },
    /** 分享动作(utils/pro-shares.js 归一化后的 item) */
    item: { type: Object, value: null },
    /** 达人信息(头像 / 昵称 / 平台 / 署名) */
    curator: { type: Object, value: null },
    /** 主题: day | night */
    theme: { type: String, value: 'night' },
  },

  data: {
    /** 弹层顶边(px) —— 由胶囊位置算出, 不是写死常数 */
    sheetTop: 0,
    /** 弹层最大高度(px) */
    sheetMaxHeight: 0,
    /** 内联样式(顶边/最大高度) */
    sheetStyle: '',
    videoError: false,
    // ── 展示用字段(组件里算好, wxml 只管渲染) ──
    title: '',
    sourceTimeText: '',
    durationText: '',
    platformText: '',
    curatorName: '',
    curatorAvatar: '',
    attributionText: '',
    guideText: '',
    hasGuide: false,
    hasMatch: false,
    nameZh: '',
    nameEn: '',
    bodyPartText: '',
    equipText: '',
    matchedExerciseId: '',
    libImageUrl: '',
    playUrl: '',
    thumbUrl: '',
    libVideoUrl: '',
    t: {},
  },

  observers: {
    /** 弹层打开时重新算一次几何(旋转屏幕 / 折叠屏展开后胶囊位置会变) */
    isOpen(open) {
      if (open) this._syncGeometry();
    },
    item() {
      this._syncItem();
    },
    curator() {
      this._syncItem();
    },
  },

  attached() {
    this._syncItem();
    this._syncGeometry();
  },

  methods: {
    /**
     * 弹层几何: 顶边 = 胶囊底边 + 8px
     *
     * ⚠️ 胶囊取不到时用状态栏兜底(窗口胶囊在**右上角**, 弹层从底部升起,
     *    顶边低于胶囊底边就可能被盖住) —— 兜底值来自公共封装, **绝不为 0**。
     */
    _syncGeometry() {
      const cap = getCapsuleRect();
      let top;
      if (cap && cap.bottom > 0) {
        top = cap.bottom + SHEET_TOP_GAP;
      } else {
        // 公共封装里的兜底: statusBarHeight + 胶囊带(取不到状态栏时也不会是 0)
        top = getCapsuleTopInset() + SHEET_TOP_GAP;
      }
      const info = getWindowMetrics();
      const winH = (info && info.windowHeight) || 0;
      let maxHeight = 0;
      if (winH > 0) {
        // 上限一: 不超过屏高的 86%;  上限二: 顶边不低于 capsuleBottom + 8
        maxHeight = Math.max(0, Math.min(winH * SHEET_MAX_RATIO, winH - top));
      }
      // 拿不到窗口高度时不写内联 max-height —— 交给 CSS 的 86vh 兜底, 别把弹层压扁
      const style = maxHeight > 0 ? `max-height: ${maxHeight}px;` : '';
      this.setData({ sheetTop: top, sheetMaxHeight: maxHeight, sheetStyle: style });
    },

    /** 把 item / curator 摊平成展示字段 */
    _syncItem() {
      const it = this.data.item || {};
      const cu = this.data.curator || {};
      const isZh = (app.globalData.language || 'zh') !== 'en';
      const imgPrefix = app.globalData.imagePrefix || '';

      const bodyIds = String(it.bodyPartId || '')
        .split(',').map((s) => s.trim()).filter(Boolean);
      const equipIds = String(it.equipmentId || '')
        .split(',').map((s) => s.trim()).filter(Boolean);

      const bodyPartText = bodyIds
        .map((id) => (isZh ? (BODY_PART_MAP_ZH[id] || '') : ''))
        .filter(Boolean).join(' · ');
      const equipText = equipIds
        .map((id) => (isZh ? (EQUIP_MAP_ZH[id] || '') : ''))
        .filter(Boolean).join(' · ');

      const guide = (it.reason || '').trim();

      this.setData({
        t: app.globalData.t || {},
        title: it.title || '',
        sourceTimeText: it.sourceTimeText || '',
        durationText: it.durationText || '',
        platformText: cu.platformLabel || cu.platform || '',
        curatorName: cu.name || '',
        curatorAvatar: cu.avatarUrl || '',
        attributionText: cu.attributionText || '',
        guideText: guide,
        hasGuide: !!guide,
        hasMatch: !!(it.matched && it.matchedExerciseId),
        nameZh: it.nameZh || it.name || '',
        nameEn: it.name || '',
        bodyPartText,
        equipText,
        matchedExerciseId: it.matchedExerciseId || '',
        libImageUrl: it.imageName ? `${imgPrefix}/exer_images/${it.imageName}` : '',
        libVideoUrl: it.videoName ? `${imgPrefix}/exer_videos/${it.videoName}` : '',
        playUrl: it.playUrl || '',
        thumbUrl: it.thumbnailUrl || '',
        videoError: false,
      });
    },

    /** 关闭 */
    onClose() {
      this.triggerEvent('close');
    },

    /** 弹层内部点击不冒泡到遮罩 */
    noop() {},

    onVideoError() {
      this.setData({ videoError: true });
    },

    /** 「开始训练」 → 交给页面去开"添加动作"弹层 */
    onStartTraining() {
      const it = this.data.item || {};
      if (!it.matched || !it.matchedExerciseId) {
        // 未匹配: 按钮是置灰的, 理论上点不到 —— 这里再兜一层
        wx.showToast({ title: this._t('PRO_SHARE_NO_MATCH', '暂无匹配动作'), icon: 'none' });
        return;
      }
      this.triggerEvent('starttraining', { item: it });
    },

    _t(key, fallback) {
      const dict = this.data.t || {};
      return dict[key] || fallback || key;
    },
  },
});
