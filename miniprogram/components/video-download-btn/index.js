// components/video-download-btn — 视频播放器上的悬浮下载按钮
//
// 用途: 把动作演示视频下载到用户本地相册, 离线也能看。
//
// 为什么用普通 view 而不是 cover-view:
//   video 是原生组件, 老基础库上只有 cover-view 能盖住它。
//   但本项目最低基础库是 2.20.1, 而 video 的同层渲染(普通 view 可以盖在视频上)
//   从 2.4.0 就支持了 —— 用普通 view 才能拿到完整的样式能力(圆角/阴影/hover 反馈),
//   而且在 scroll-view 里能正确跟随滚动(cover-view 在滚动容器里对不齐)。
//   代价: 万一遇到极老的基础库, 按钮会被视频盖住 —— 但那种设备基本已经进不来这个项目了。
//
// 位置: 绝对定位贴在视频右上角(视频自己的控制条在底部, 不打架)。
const app = getApp();
const videoSave = require('../../utils/video-save.js');
const privacy = require('../../utils/privacy.js');

// 组件自带的兜底文案
//
// ⚠️ 为什么不能直接在 WXML 里写 {{t.DOWNLOAD_VIDEO}}:
//   app.globalData.t 是**启动时的快照**(i18n.js 里 require 进来的静态字典)。
//   如果新加的 key 还没重新编译/重新启动, t.DOWNLOAD_VIDEO 就是 undefined,
//   WXML 会把 undefined 渲染成**空白** —— 按钮上什么都不显示。
//   所以文案一律走组件自己的 _t(): 字典里没有就退回这里的内置文案。
const FALLBACK_I18N = {
  zh: {
    DOWNLOAD_VIDEO: '下载',
    DOWNLOADING_VIDEO: '下载中',
    VIDEO_SAVED: '已保存到相册',
    VIDEO_SAVE_FAILED: '视频保存失败',
    VIDEO_SAVE_NOT_VIDEO: '服务器返回的不是视频文件(可能是链接失效), 请换个动作再试',
    VIDEO_SAVE_TIP: '保存视频',
    VIDEO_SAVE_AUTH: '需要相册权限才能保存视频, 请在设置里允许',
    VIDEO_PRIVACY_DENIED: '需要同意《用户隐私保护指引》才能保存视频, 请在弹窗中点击允许',
    PRIVACY_TITLE: '隐私授权',
    PRIVACY_NOT_DECLARED: '小程序后台还没声明「使用你的相册(仅写入)权限」, 请到「设置 → 服务内容声明 → 用户隐私保护指引」更新后重试',
    GO_SETTINGS: '去设置',
  },
  en: {
    DOWNLOAD_VIDEO: 'Download',
    DOWNLOADING_VIDEO: 'Downloading',
    VIDEO_SAVED: 'Saved to album',
    VIDEO_SAVE_FAILED: 'Failed to save video',
    VIDEO_SAVE_NOT_VIDEO: 'The server did not return a video file (the link may be broken). Try another exercise.',
    VIDEO_SAVE_TIP: 'Save video',
    VIDEO_SAVE_AUTH: 'Album permission is required to save the video. Enable it in Settings.',
    VIDEO_PRIVACY_DENIED: 'You need to accept the User Privacy Protection Guidelines to save the video. Tap Allow in the popup.',
    PRIVACY_TITLE: 'Privacy authorization',
    PRIVACY_NOT_DECLARED: 'The mini program hasn\'t declared "Access your album (write only)" yet. Update it under Settings → Service Content Declaration → User Privacy Protection Guidelines, then retry.',
    GO_SETTINGS: 'Settings',
  },
};

Component({
  properties: {
    // 视频完整地址
    src: {
      type: String,
      value: '',
    },
    locale: {
      type: String,
      value: 'zh',
    },
  },

  data: {
    t: app.globalData.t || {},
    // 下载中 —— 防连点
    _busy: false,
    // 下载进度(0~100), -1 表示不显示百分比
    // ⚠️ 初值必须是 -1 而不是 0: 0 表示"刚开始下载、进度未知",
    //    而 WXML 里 `_progress >= 0` 的分支会把它渲染成 "下载中 0%"。
    //    真正拿到 downloadFile 的第一回调之前, 应该走 -1 分支(只显示"下载中")。
    _progress: -1,
    // 已经保存成功 —— 防止用户再点一次重复下载(相册里会出现 "(1)" 副本)
    _saved: false,
    // 按钮文案 —— 在 JS 里算好给 WXML 用(WXML 不能直接调组件方法)
    _label: '',
  },

  observers: {
    // 切语言时按钮文案要跟着变(i18n 字典挂在 app.globalData.t 上)
    locale: function () {
      this.setData({ t: app.globalData.t || {} });
      this._refreshLabel();
    },
    // 换了视频 → 之前的"已保存"状态作废, 允许重新下载
    src: function (newVal, oldVal) {
      if (newVal !== oldVal) {
        this.setData({ _saved: false, _progress: -1 });
        this._refreshLabel();
      }
    },
  },

  lifetimes: {
    /**
     * 组件销毁
     *
     * ⚠️ 下载是异步的: 用户可能等视频下载到一半就关掉弹层/退出页面。
     *    这时候 promise 的 then/catch 照样会回调 —— 如果照常 setData / 弹 toast,
     *    轻则"组件已销毁"的告警, 重则给已经关掉的弹层弹了个框。
     *    所以销毁后一律不再 setData、不再弹提示。
     */
    detached: function () {
      this._disposed = true;
    },

    attached: function () {
      this._disposed = false;
      this._refreshLabel();
    },
  },

  methods: {
    /**
     * 取文案
     *
     * 三级兜底: i18n 字典 → 组件内置文案 → key 本身。
     * 中间那级是为了应对"字典是启动快照、新 key 还没编译进来"的情况。
     */
    _t(key, fallback) {
      const dict = this.data.t || {};
      if (dict[key]) return dict[key];

      const lang = (this.data.locale || 'zh') === 'en' ? 'en' : 'zh';
      const local = FALLBACK_I18N[lang] || FALLBACK_I18N.zh;
      if (local[key]) return local[key];

      return fallback || key;
    },

    /**
     * 算按钮文案
     *
     * ⚠️ 必须在 JS 里算 —— WXML 表达式不支持调组件方法,
     *    也不能在模板里写 `t.DOWNLOAD_VIDEO`(取不到就是空白)。
     *
     * 状态用参数传进来, 不读 this.data ——
     *   setData 对 this.data 是同步的、对视图是异步的, 但没必要依赖这个细节。
     */
    _refreshLabel(state) {
      const st = state || this.data;
      const busy = !!st._busy;
      const progress = st._progress;
      let label;
      if (!busy) {
        label = this._t('DOWNLOAD_VIDEO');
      } else if (progress >= 0) {
        label = this._t('DOWNLOADING_VIDEO') + ' ' + progress + '%';
      } else {
        label = this._t('DOWNLOADING_VIDEO');
      }
      if (label !== this.data._label) {
        this.setData({ _label: label });
      }
    },

    onTap() {
      // 组件已经销毁 → 什么都不做(不再 setData / 不再弹 toast)
      if (this._disposed) return;
      if (this.data._busy) return;

      const src = this.data.src;
      if (!src) {
        wx.showToast({ title: this._t('VIDEO_SAVE_FAILED'), icon: 'none' });
        return;
      }

      // 已经存过了 —— 别再走一遍下载+保存, 相册里会多一个 "(1)" 副本
      if (this.data._saved) {
        wx.showToast({ title: this._t('VIDEO_SAVED'), icon: 'none' });
        return;
      }

      // 老基础库没有存视频接口 —— 早失败好过下载完几十 MB 才发现存不进去
      if (typeof wx.saveVideoToPhotosAlbum !== 'function') {
        wx.showToast({ title: this._t('VIDEO_SAVE_FAILED'), icon: 'none' });
        return;
      }

      this.setData({ _busy: true, _progress: -1 });
      this._refreshLabel({ _busy: true, _progress: -1 });

      videoSave.saveRemoteVideoToAlbum(src, {
        onProgress: (progress) => {
          if (this._disposed) return;
          this.setData({ _progress: progress });
          this._refreshLabel({ _busy: true, _progress: progress });
        },
      }).then(() => {
        if (this._disposed) return;
        this.setData({ _busy: false, _progress: -1, _saved: true });
        this._refreshLabel({ _busy: false, _progress: -1 });
        wx.showToast({ title: this._t('VIDEO_SAVED'), icon: 'success' });
      }).catch((err) => {
        if (this._disposed) return;
        this.setData({ _busy: false, _progress: -1 });
        this._refreshLabel({ _busy: false, _progress: -1 });
        this._showError(err);
      });
    },

    /**
     * 错误分五类提示 —— 用户该做的事完全不同, 不能一句"保存失败"打发
     */
    _showError(err) {
      const msg = String((err && err.errMsg) || (err && err.message) || '');

      // 1) 用户在官方隐私弹窗里点了拒绝 —— 要再弹一次说明
      //    ⚠️ 必须排在 isPrivacyScopeError 前面: 那边的正则 /privacy/i
      //    也会命中 "privacy denied", 排后面会被误判成"后台没声明"
      if (/privacy denied/i.test(msg)) {
        wx.showModal({
          title: this._t('PRIVACY_TITLE'),
          content: this._t('VIDEO_PRIVACY_DENIED'),
          showCancel: false,
        });
        return;
      }

      // 2) 后台《用户隐私保护指引》没声明「相册(仅写入)」→ errno 112
      //    这不是用户权限问题, 弹"去设置"没用, 得让开发者去后台补声明
      if (privacy.isPrivacyScopeError(err)) {
        wx.showModal({
          title: this._t('VIDEO_SAVE_FAILED'),
          content: this._t('PRIVACY_NOT_DECLARED'),
          showCancel: false,
        });
        return;
      }

      // 3) 服务端返回的不是视频(HTML 错误页 / 未知容器)
      //    ⚠️ 必须排在 auth deny 那条前面:
      //    "not a video file" 里没有 deny/auth 字样, 但保险起见排前面更稳。
    if (/not a video|not video file|unknown video/i.test(msg)) {
      wx.showModal({
        title: this._t('VIDEO_SAVE_FAILED'),
        content: this._t('VIDEO_SAVE_NOT_VIDEO'),
        showCancel: false,
      });
      return;
    }

      // 4) 用户拒了相册权限 → 引导去设置里开
      if (/auth deny|authorize|deny/i.test(msg)) {
        wx.showModal({
          title: this._t('VIDEO_SAVE_TIP'),
          content: this._t('VIDEO_SAVE_AUTH'),
          confirmText: this._t('GO_SETTINGS'),
          success: (r) => { if (r.confirm) wx.openSetting({}); },
        });
        return;
      }

      // 5) 网络/文件等其它问题
      wx.showToast({ title: this._t('VIDEO_SAVE_FAILED'), icon: 'none' });
    },
  },
});
