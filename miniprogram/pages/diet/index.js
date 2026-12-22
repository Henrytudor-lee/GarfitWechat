// pages/diet/index.js —— 饮食记录 tab 页(搜索食物 + 填克数)
//
// 设计稿: docs/diet_design_20261221.md(§2 计算口径 / §3 接口契约 / §4 页面与交互)
//
// 页面自上而下: 日期条 → Hero(净热量/摄入/训练消耗) → 宏量三条 → 四餐卡片 → 悬浮「+」
// 录入三步: 点某餐「+ 添加食物」或悬浮「+」→ 搜索弹层 → 选食物填克数 → 添加写库后
//           该餐卡片与 Hero 立即刷新, 弹层保持打开(可连续添加),「完成」关闭。
// 条目编辑: 点克数 → 变输入框 → 失焦保存(diet.update); 删除二次确认后 diet.delete。
//
// 约定:
//   · 所有口径(克数换算 / NULL 显「—」/ 合计遇 NULL 显「—」/ 餐次推断)走 utils/diet.js,
//     页面只做数据请求与展示 —— node 自检 tools/check-diet.js 测的就是线上这一份。
//   · 网络/接口失败**不清空已加载数据**(沿用训练页 _loadExerciseGroups 的失败保留策略):
//     保留 meals/totals, 只亮 loadError 提示 + toast。
//   · 拍照识别本期只做界面展示: 弹层顶部相机图标置灰, 点击提示「即将上线」,
//     不上传、不调接口、不写库。
//   · 弹层顶部让位/高度走 utils/window-metrics.js 的统一胶囊避让口径, 不写死常数。

const app = getApp();
const api = require('../../utils/api.js');
const metrics = require('../../utils/window-metrics.js');
const diet = require('../../utils/diet.js');

const RECENT_KEY = 'diet_recent_foods_v1';
const RECENT_MAX = 10;
const SEARCH_DEBOUNCE_MS = 250;
const EDIT_BLUR_DELAY_MS = 220;

const EMPTY_TOTALS = diet.buildSummary(null, true).totals;

Page({
  data: {
    theme: 'night',
    locale: 'zh',
    t: {},

    // 日期条
    dateStr: '',
    dateTitle: '',
    isToday: true,

    // 当日数据(失败时保留)
    loaded: false,
    loading: false,
    loadError: false,
    // 错误分类: 'disabled' = 数据表未建(饮食功能尚未启用) | 'generic' = 网络/其他
    errorKind: '',
    loadErrorText: '',
    items: [],
    meals: [],
    totals: EMPTY_TOTALS,
    mealOptions: diet.mealOptions(true),

    // 搜索/录入弹层
    sheetOpen: false,
    sheetStyle: '',
    sheetMeal: 'lunch',
    pickingFood: null,
    searchQuery: '',
    searchResults: [],
    searching: false,
    searchError: false,
    searchErrorKind: '',
    searchErrorText: '',
    recentFoods: [],
    gramsInput: '',
    gramsFocus: false,
    portionChips: [],
    selectedChip: '',
    preview: { kcalText: '—', proteinText: '—', proteinDisplay: '—' },
    adding: false,

    // 条目行内编辑
    editingId: null,
    editingDraft: '',
    editingFocus: false,
  },

  onLoad() {
    const locale = app.globalData.language || 'zh';
    const theme = app.globalData.theme || 'night';
    const isZh = locale === 'zh';
    const today = diet.localYmd(new Date());
    this._unloaded = false;
    this._recentRaw = this._readRecentRaw();

    this.setData({
      theme,
      locale,
      t: app.globalData.t || {},
      dateStr: today,
      dateTitle: diet.formatDateTitle(today, isZh),
      isToday: true,
      mealOptions: diet.mealOptions(isZh),
      recentFoods: this._recentRaw.map(diet.mapFood),
      totals: diet.buildSummary(null, isZh).totals,
    });

    this._applySheetStyle();
    this._didLoad = true;
    this._skipNextShowLoad = true;   // onLoad 后紧跟 onShow, 别重复拉一次
    this.loadDay();
  },

  onShow() {
    const locale = app.globalData.language || 'zh';
    const theme = app.globalData.theme || 'night';
    const isZh = locale === 'zh';
    if (theme !== this.data.theme || locale !== this.data.locale) {
      this.setData({
        theme,
        locale,
        t: app.globalData.t || {},
        mealOptions: diet.mealOptions(isZh),
        dateTitle: diet.formatDateTitle(this.data.dateStr, isZh),
      });
      // 语言变了 → 用上次拿到的原始响应重算一遍餐次文案, 不重新请求
      if (this.data.loaded && this._lastListRaw) {
        const summary = diet.buildSummary(this._lastListRaw, isZh);
        this.setData({ items: summary.items, meals: summary.meals, totals: summary.totals });
      }
    }
    if (this._skipNextShowLoad) {
      this._skipNextShowLoad = false;
      return;
    }
    // 回到本页时同步一次(切 tab 回来数值一致, 不依赖内存态)
    if (this._didLoad) this.loadDay();
  },

  onUnload() {
    this._unloaded = true;
    this._clearSearchTimer();
    if (this._editExitTimer) {
      clearTimeout(this._editExitTimer);
      this._editExitTimer = null;
    }
  },

  // ══════════════════════════════════════════════
  //  弹层几何(统一胶囊避让口径)
  // ══════════════════════════════════════════════

  _applySheetStyle() {
    // 顶边 = 胶囊底边 + 4px; 高度 = 视口 - 顶边 → 铺满胶囊以下的全部空间
    const inset = metrics.getCapsuleTopInset();
    this.setData({
      sheetStyle: `top: ${inset}px; height: calc(100vh - ${inset}px);`,
    });
  },

  // ══════════════════════════════════════════════
  //  日期条
  // ══════════════════════════════════════════════

  async _changeDate(ymd) {
    if (!diet.parseYmd(ymd)) return;
    if (this.data.editingId != null) await this._flushEdit();
    const today = diet.localYmd(new Date());
    const isZh = this.data.locale === 'zh';
    this.setData({
      dateStr: ymd,
      dateTitle: diet.formatDateTitle(ymd, isZh),
      isToday: ymd === today,
    });
    this.loadDay();
  },

  onPrevDay() {
    this._changeDate(diet.shiftDate(this.data.dateStr, -1));
  },

  onNextDay() {
    this._changeDate(diet.shiftDate(this.data.dateStr, 1));
  },

  onDatePick(e) {
    const value = e && e.detail && e.detail.value;
    if (value) this._changeDate(value);
  },

  onTodayTap() {
    const today = diet.localYmd(new Date());
    if (today !== this.data.dateStr) this._changeDate(today);
  },

  // ══════════════════════════════════════════════
  //  当日数据
  // ══════════════════════════════════════════════

  async loadDay() {
    const date = this.data.dateStr;
    const reqId = (this._loadReqId || 0) + 1;
    this._loadReqId = reqId;
    this.setData({ loading: true, loadError: false, errorKind: '', loadErrorText: '' });

    let res;
    try {
      res = await api.call('diet.list', { log_date: date });
    } catch (err) {
      if (reqId !== this._loadReqId) return;
      if (this._unloaded) return;
      console.warn('[diet] loadDay failed:', err);
      // ⚠️ 失败保留现有 meals/totals/items, 不清空(训练页 _loadExerciseGroups 同款策略)
      // 区分「数据表还没建(400 饮食功能尚未启用)」与普通网络失败, 给明确提示而不是当空数据
      const disabled = diet.isFeatureDisabledError(err);
      const msg = (err && err.message) || '';
      this.setData({
        loading: false,
        loadError: true,
        errorKind: disabled ? 'disabled' : 'generic',
        loadErrorText: disabled
          ? (msg || '饮食功能尚未启用（数据表未创建），请稍后再试')
          : (msg || '请检查网络或稍后再试'),
      });
      wx.showToast({
        title: disabled ? '饮食功能尚未启用' : '加载失败，请重试',
        icon: 'none',
      });
      return;
    }
    if (reqId !== this._loadReqId || this._unloaded) return;

    const body = (res && res.result) ? res.result : res;
    this._lastListRaw = body;

    // 按后端实际结构渲染: 四餐固定用 body.meals 的四个 key,
    // 合计/小计/净热量/训练消耗全部取后端已算好的字段。
    const isZh = this.data.locale === 'zh';
    const summary = diet.buildSummary(body, isZh);
    this.setData({
      loading: false,
      loadError: false,
      errorKind: '',
      loadErrorText: '',
      loaded: true,
      items: summary.items,
      meals: summary.meals,
      totals: summary.totals,
    });
  },

  onRetry() {
    this.loadDay();
  },

  // ══════════════════════════════════════════════
  //  弹层开关 / 餐次
  // ══════════════════════════════════════════════

  _resetPickingState() {
    return {
      pickingFood: null,
      gramsInput: '',
      gramsFocus: false,
      portionChips: [],
      selectedChip: '',
      preview: { kcalText: '—', proteinText: '—', proteinDisplay: '—' },
    };
  },

  /** 打开「添加食物」弹层; meal 为空时按当前时间猜餐次 */
  openSheet(meal) {
    this._applySheetStyle();
    const isZh = this.data.locale === 'zh';
    const chosen = diet.MEAL_KEYS.includes(meal) ? meal : diet.guessMeal(new Date());
    this.setData({
      sheetOpen: true,
      sheetMeal: chosen,
      mealOptions: diet.mealOptions(isZh),
      searchQuery: '',
      searchResults: [],
      searching: false,
      searchError: false,
      searchErrorKind: '',
      searchErrorText: '',
      recentFoods: (this._recentRaw || []).map(diet.mapFood),
      ...this._resetPickingState(),
    });
  },

  onMealAddTap(e) {
    const meal = e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.meal;
    this.openSheet(meal);
  },

  onFabTap() {
    // 悬浮「+」: 按当前时间猜餐次(可改)
    this.openSheet('');
  },

  onMealSwitch(e) {
    const meal = e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.meal;
    if (!diet.MEAL_KEYS.includes(meal)) return;
    this.setData({ sheetMeal: meal });
  },

  onMaskTap(e) {
    if (e.target === e.currentTarget) this.onCloseSheet();
  },

  onSheetTap() {
    // catchtap: 阻止点击弹层内容冒泡到遮罩
  },

  onCloseSheet() {
    this._clearSearchTimer();
    this._searchSeq = (this._searchSeq || 0) + 1;   // 作废在途搜索
    this.setData({
      sheetOpen: false,
      searchQuery: '',
      searchResults: [],
      searching: false,
      searchError: false,
      searchErrorKind: '',
      searchErrorText: '',
      ...this._resetPickingState(),
    });
  },

  /** 拍照识别本期未实现(后端返回 501 尚未开放): 置灰入口 + 与后端一致的提示文案 */
  onCameraTap() {
    wx.showToast({ title: '拍照识别尚未开放，本期请用搜索添加食物', icon: 'none' });
  },

  // ══════════════════════════════════════════════
  //  搜索(防抖 250ms)
  // ══════════════════════════════════════════════

  _clearSearchTimer() {
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
  },

  onSearchInput(e) {
    const q = (e && e.detail && e.detail.value) || '';
    this.setData({ searchQuery: q, searchError: false, searchErrorKind: '', searchErrorText: '' });
    this._clearSearchTimer();
    // 新输入作废在途请求(旧响应晚到不能覆盖新结果)
    this._searchSeq = (this._searchSeq || 0) + 1;

    const query = q.trim();
    if (!query) {
      // 空输入: 展示最近常用(本地 storage)
      this.setData({
        searchResults: [],
        searching: false,
        searchError: false,
        searchErrorKind: '',
        searchErrorText: '',
        recentFoods: (this._recentRaw || []).map(diet.mapFood),
      });
      return;
    }
    this.setData({ searching: true });
    this._searchTimer = setTimeout(() => {
      this._searchTimer = null;
      this._runSearch(query);
    }, SEARCH_DEBOUNCE_MS);
  },

  onSearchConfirm(e) {
    const q = ((e && e.detail && e.detail.value) || this.data.searchQuery || '').trim();
    if (!q) return;
    this._clearSearchTimer();
    this._runSearch(q);
  },

  onSearchRetry() {
    const q = String(this.data.searchQuery || '').trim();
    if (!q) return;
    this._runSearch(q);
  },

  onClearSearch() {
    this._clearSearchTimer();
    this._searchSeq = (this._searchSeq || 0) + 1;
    this.setData({
      searchQuery: '',
      searchResults: [],
      searching: false,
      searchError: false,
      searchErrorKind: '',
      searchErrorText: '',
      recentFoods: (this._recentRaw || []).map(diet.mapFood),
    });
  },

  async _runSearch(q) {
    const seq = (this._searchSeq = (this._searchSeq || 0) + 1);
    this.setData({ searching: true, searchError: false, searchErrorKind: '', searchErrorText: '' });
    try {
      const res = await api.call('diet.foodSearch', { q, limit: 20 });
      if (seq !== this._searchSeq || this._unloaded) return;
      const body = (res && res.result) ? res.result : res;
      const list = Array.isArray(body.list) ? body.list : [];
      this.setData({
        searching: false,
        searchError: false,
        searchErrorKind: '',
        searchErrorText: '',
        searchResults: list.map(diet.mapFood),
      });
    } catch (err) {
      if (seq !== this._searchSeq || this._unloaded) return;
      console.warn('[diet] foodSearch failed:', err);
      // 搜索失败保留已有结果(不清空)。区分「表未建」与普通失败:
      // 表未建要显示明确提示, 不能当成「没找到」(空结果与表未建必须在界面上区分开)
      const disabled = diet.isFeatureDisabledError(err);
      const msg = (err && err.message) || '';
      this.setData({
        searching: false,
        searchError: true,
        searchErrorKind: disabled ? 'disabled' : 'generic',
        searchErrorText: disabled
          ? (msg || '饮食功能尚未启用（数据表未创建），请稍后再试')
          : '搜索失败，点这里重试',
      });
      wx.showToast({
        title: disabled ? '饮食功能尚未启用' : '搜索失败，请重试',
        icon: 'none',
      });
    }
  },

  // ══════════════════════════════════════════════
  //  选中食物 → 填克数
  // ══════════════════════════════════════════════

  onFoodPick(e) {
    const id = e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (id == null) return;
    const pool = this.data.searchResults.concat(this.data.recentFoods);
    const food = pool.find((f) => String(f.id) === String(id));
    if (!food) return;
    const defaultGrams = diet.pickDefaultGrams(food);
    const gramsInput = String(defaultGrams);
    const preview = diet.calcPreview(food, defaultGrams);
    this.setData({
      pickingFood: food,
      gramsInput,
      gramsFocus: true,
      // 份量胶囊直接用后端给的结构化 portion_list(不自己拆 portions 字符串)
      portionChips: Array.isArray(food.portionList) ? food.portionList : [],
      selectedChip: '',
      preview,
    });
  },

  onBackToSearch() {
    this.setData({ ...this._resetPickingState() });
  },

  onGramsInput(e) {
    const value = (e && e.detail && e.detail.value) || '';
    const grams = parseFloat(value);
    const preview = diet.calcPreview(this.data.pickingFood, Number.isFinite(grams) ? grams : null);
    this.setData({
      gramsInput: value,
      selectedChip: '',
      preview,
    });
  },

  onPortionChip(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const grams = diet.toNum(ds.grams);
    if (grams === null || grams <= 0) return;
    const food = this.data.pickingFood;
    const preview = diet.calcPreview(food, grams);
    this.setData({
      gramsInput: String(grams),
      selectedChip: ds.unit || '',
      preview,
    });
  },

  async onAddFood() {
    if (this._adding) return;
    const food = this.data.pickingFood;
    if (!food || food.id == null) return;
    const grams = parseFloat(this.data.gramsInput);
    if (!Number.isFinite(grams) || grams <= 0) {
      wx.showToast({ title: '请输入大于 0 的克数', icon: 'none' });
      return;
    }
    if (!diet.MEAL_KEYS.includes(this.data.sheetMeal)) return;

    this._adding = true;
    this.setData({ adding: true });
    try {
      await api.call('diet.add', {
        log_date: this.data.dateStr,
        meal: this.data.sheetMeal,
        food_id: food.id,
        grams,
      });
      if (this._unloaded) return;
      // 记录最近常用(本地 storage, 最多 10 条)
      this._saveRecent(food);
      // 弹层保持打开, 回到搜索步骤以便连续添加下一个食物
      this.setData({
        ...this._resetPickingState(),
        searchQuery: '',
        searchResults: [],
        searching: false,
        searchError: false,
        searchErrorKind: '',
        searchErrorText: '',
        recentFoods: (this._recentRaw || []).map(diet.mapFood),
      });
      // 写库后立即刷新该餐卡片 + Hero
      await this.loadDay();
      if (!this._unloaded) wx.showToast({ title: '已添加', icon: 'none' });
    } catch (err) {
      if (this._unloaded) return;
      console.warn('[diet] diet.add failed:', err);
      // 失败不清空输入/已加载数据, 用户可重试; 表未建时给出与页面一致的明确提示
      const disabled = diet.isFeatureDisabledError(err);
      wx.showToast({
        title: disabled ? '饮食功能尚未启用（数据表未创建），请稍后再试' : '添加失败，请重试',
        icon: 'none',
      });
    } finally {
      this._adding = false;
      if (!this._unloaded) this.setData({ adding: false });
    }
  },

  // ══════════════════════════════════════════════
  //  最近常用(本地 storage)
  // ══════════════════════════════════════════════

  _readRecentRaw() {
    try {
      const raw = wx.getStorageSync(RECENT_KEY);
      return Array.isArray(raw) ? raw : [];
    } catch (e) {
      return [];
    }
  },

  _saveRecent(food) {
    try {
      const next = diet.mergeRecent(this._recentRaw || [], food, RECENT_MAX);
      this._recentRaw = next;
      wx.setStorageSync(RECENT_KEY, next);
    } catch (e) {
      console.warn('[diet] save recent failed:', e);
    }
  },

  // ══════════════════════════════════════════════
  //  条目行内编辑(点克数 → 输入框 → 失焦保存)
  // ══════════════════════════════════════════════

  _findItem(id) {
    return (this.data.items || []).find((it) => String(it.id) === String(id));
  },

  onEntryTap(e) {
    const id = e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (id == null) return;
    if (this.data.editingId != null && String(this.data.editingId) === String(id)) return;
    if (this.data.editingId != null) {
      // 上一条还没保存 → 先落库, 再打开新条目
      this._flushEdit().then(() => this._openEntryEdit(id));
      return;
    }
    this._openEntryEdit(id);
  },

  _openEntryEdit(id) {
    const found = this._findItem(id);
    if (!found) return;
    this.setData({
      editingId: found.id,
      editingDraft: found.grams != null ? String(found.grams) : '',
      editingFocus: true,
    });
  },

  onEditInput(e) {
    this.setData({ editingDraft: (e && e.detail && e.detail.value) || '' });
  },

  onEditFocus() {
    if (this._editExitTimer) {
      clearTimeout(this._editExitTimer);
      this._editExitTimer = null;
    }
  },

  onEditBlur() {
    // 失焦 = 点到别处 → 稍等 220ms(与训练页行内编辑一致)再保存
    if (this._editExitTimer) clearTimeout(this._editExitTimer);
    this._editExitTimer = setTimeout(() => {
      this._editExitTimer = null;
      this._commitEdit();
    }, EDIT_BLUR_DELAY_MS);
  },

  onEditConfirm() {
    this._flushEdit();
  },

  async _flushEdit() {
    if (this._editExitTimer) {
      clearTimeout(this._editExitTimer);
      this._editExitTimer = null;
    }
    await this._commitEdit();
  },

  async _commitEdit() {
    const id = this.data.editingId;
    if (id == null) return;
    const draft = this.data.editingDraft;
    const found = this._findItem(id);
    // 先退出编辑态, 避免刷新把输入框留在半路
    this.setData({ editingId: null, editingDraft: '', editingFocus: false });
    if (!found) return;

    const grams = parseFloat(draft);
    if (!Number.isFinite(grams) || grams <= 0) {
      wx.showToast({ title: '克数需大于 0', icon: 'none' });
      return;   // 保留旧数据, 不写库
    }
    if (found.grams != null && Math.abs(grams - found.grams) < 1e-9) return;

    try {
      await api.call('diet.update', { id: found.id, grams });
      if (this._unloaded) return;
      await this.loadDay();
    } catch (err) {
      if (this._unloaded) return;
      console.warn('[diet] diet.update failed:', err);
      // 失败保留现有数据(页面仍显示旧值), toast 可重试
      const disabled = diet.isFeatureDisabledError(err);
      wx.showToast({
        title: disabled ? '饮食功能尚未启用（数据表未创建），请稍后再试' : '保存失败，请重试',
        icon: 'none',
      });
    }
  },

  // ══════════════════════════════════════════════
  //  删除(二次确认)
  // ══════════════════════════════════════════════

  onDeleteTap(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    this._confirmDelete(ds.id, ds.name);
  },

  onEntryLongPress(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    this._confirmDelete(ds.id, ds.name);
  },

  _confirmDelete(id, name) {
    if (id == null) return;
    wx.showModal({
      title: '删除记录',
      content: `确定删除「${name || '这条记录'}」吗？`,
      confirmText: '删除',
      confirmColor: '#ef4444',
      success: (res) => {
        if (res && res.confirm) this._doDelete(id);
      },
    });
  },

  async _doDelete(id) {
    try {
      await api.call('diet.delete', { id });
      if (this._unloaded) return;
      await this.loadDay();
      if (!this._unloaded) wx.showToast({ title: '已删除', icon: 'none' });
    } catch (err) {
      if (this._unloaded) return;
      console.warn('[diet] diet.delete failed:', err);
      // 失败保留现有数据
      const disabled = diet.isFeatureDisabledError(err);
      wx.showToast({
        title: disabled ? '饮食功能尚未启用（数据表未创建），请稍后再试' : '删除失败，请重试',
        icon: 'none',
      });
    }
  },
});
