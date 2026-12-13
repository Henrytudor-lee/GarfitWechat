// utils/i18n.js — 国际化工具，支持中英文切换
const app = getApp();

const LOCALES = {
  zh: require('../locales/zh.js'),
  en: require('../locales/en.js'),
};

// 默认语言
let currentLang = 'zh';

/**
 * 初始化语言，从 storage 恢复
 */
function initLang() {
  const saved = wx.getStorageSync('language');
  currentLang = saved === 'zh' || saved === 'en' ? saved : 'zh';
  return currentLang;
}

/**
 * 设置语言
 * @param {string} lang - 'zh' | 'en'
 *
 * ⚠️ 2026-12-13 修: 原来这里只改了 currentLang 和 app.globalData.language,
 *    **没有改 app.globalData.t** —— 于是:
 *      · 组件从 app.globalData.t 拿到的还是旧语言的字典
 *      · 组件从 locale 属性判断语言 → 新的语言
 *    两边对不上 → 首页「为你推荐」出现「中文文案 + 英文动作名/部位/器械」的混写。
 *    现在三处一起改: currentLang / app.globalData.language / app.globalData.t。
 */
function setLang(lang) {
  if (lang !== 'zh' && lang !== 'en') return;
  currentLang = lang;
  wx.setStorageSync('language', lang);
  const t = getTranslations();
  // 通知所有页面更新(getCurrentPages 只在小程序里有 → 兜一下, 便于自检脚本 require)
  const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
  pages.forEach(page => {
    if (page && page.setData) {
      const patch = { t: t, lang: currentLang };
      // 页面若持有 locale 字段(首页/推荐页), 一起换 → 依赖 locale 的组件能重建数据
      if (page.data && Object.prototype.hasOwnProperty.call(page.data, 'locale')) {
        patch.locale = currentLang;
      }
      page.setData(patch);
      // 页面若自带「语言变了要重建数据」的钩子, 调一下
      if (typeof page.onLocaleChange === 'function') {
        try { page.onLocaleChange(currentLang); } catch (e) { /* 钩子失败不影响切语言 */ }
      }
    }
  });
  if (app && app.globalData) {
    app.globalData.language = currentLang;
    // 全局字典快照必须一起换(组件直接读它)
    app.globalData.t = t;
  }
}

/**
 * 获取当前语言
 */
function getLang() {
  return currentLang;
}

/**
 * 获取翻译函数
 * @param {string} lang - 可选，默认当前语言
 */
function getTranslations(lang) {
  lang = lang || currentLang;
  return LOCALES[lang] || LOCALES['en'];
}

/**
 * 翻译函数
 * @param {string} key - locales 文件中的 key
 * @param {string} lang - 可选，默认当前语言
 */
function t(key, lang) {
  lang = lang || currentLang;
  const translations = LOCALES[lang] || LOCALES['en'];
  return translations[key] || key;
}

module.exports = {
  initLang,
  setLang,
  getLang,
  t,
  getTranslations,
};
