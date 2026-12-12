// components/edit-exercise-modal/index.js
const app = getApp();
const api = require('../../utils/api.js');
const { syncDecimalValue, formatNumberForInput } = require('../../utils/numberInput.js');
// set 的构造与'显示模式'标记统一收口到这里 ——
// 两条路径(buildSets 已有组 / newSetFrom 新增组)各写一遍标记, 迟早还会漏
// (2026-11-07 实测: 新增组漏了标记 → 标签走成「负重」+ 缺「次数」列)。
const { buildSets, newSetFrom } = require('../../utils/set-model.js');
// 历史配置: buildHistoryGroups 分组渲染 / buildNewSetFromHistory 新增一组
// ⚠️ 新增组走 buildNewSetFromHistory 而不是直接用 buildApplyPatch:
//    后者是 add 弹层的扁平命名(durationSec/distanceKm), 直接 setData 到 set 上
//    会静默失败(详见 utils/exercise-history.js 的说明)。
const {
  buildHistoryGroups,
  buildHistoryFootText,
  buildNewSetFromHistory,
  fillTemplate,
} = require('../../utils/exercise-history.js');

/**
 * 取 i18n 字典, 并补齐可能缺失的 key。
 *
 * ⚠️ i18n 字典是**启动时的快照**(app.onLaunch 里取的)——
 *    开发者新增 key 后如果没重新编译就取不到, 标签会渲染成**空白**。
 *    实测(2026-11-07): "负重"标签空白 → 那一列比旁边矮一截 →
 *    被 .set-item 的 align-items:center 居中后, 时长组比负重组低 8px, 整行错位。
 *    这里兜底成 WEIGHT, 至少不空白(重新编译后正常显示"负重")。
 *
 * 用模块级函数而不是实例方法 —— data 的初始值可能在 methods 挂载前求值。
 */
function pickDict() {
  const dict = { ...(app.globalData.t || {}) };
  if (!dict.LOAD) dict.LOAD = dict.WEIGHT;
  // 折叠段相关的 key 同样兜底(没重新编译时不能渲染成空白)
  if (!dict.EDIT_HISTORY_TITLE) dict.EDIT_HISTORY_TITLE = '训练历史';
  if (!dict.EDIT_HISTORY_DAYS) dict.EDIT_HISTORY_DAYS = '共 {n} 天';
  if (!dict.EDIT_HISTORY_NONE) dict.EDIT_HISTORY_NONE = '暂无记录';
  if (!dict.EDIT_HISTORY_EMPTY) dict.EDIT_HISTORY_EMPTY = '还没有这个动作的记录';
  if (!dict.EDIT_HISTORY_ADDED) dict.EDIT_HISTORY_ADDED = '已新增第 {n} 组';
  if (!dict.EDIT_VIDEO_TITLE) dict.EDIT_VIDEO_TITLE = '演示视频';
  if (!dict.EDIT_VIDEO_ERROR) dict.EDIT_VIDEO_ERROR = '视频加载失败，点击重试';
  if (!dict.EDIT_FOLD_EXPAND) dict.EDIT_FOLD_EXPAND = '展开';
  if (!dict.EDIT_FOLD_COLLAPSE) dict.EDIT_FOLD_COLLAPSE = '收起';
  // 底部取消按钮(全屏后遮罩点不到了, 取消是唯一的第二个退出入口)
  if (!dict.CANCEL) dict.CANCEL = '取消';
  return dict;
}

/**
 * 取窗口信息(状态栏高度 / 窗口宽度)
 *
 * ⚠️ getWindowInfo 是新接口, 老基础库没有 → 退回 getSystemInfoSync,
 *    两个都拿不到就返回 null(下面的样式全部走 CSS 兜底)。
 */
function getWindowMetrics() {
  try {
    if (typeof wx.getWindowInfo === 'function') {
      const info = wx.getWindowInfo();
      if (info && info.windowWidth) return info;
    }
  } catch (e) { /* 换下一个接口 */ }
  try {
    if (typeof wx.getSystemInfoSync === 'function') {
      return wx.getSystemInfoSync();
    }
  } catch (e) { /* 拿不到就算了 */ }
  return null;
}

/**
 * 历史日期 → '2026/12/31' 斜杠格式(年/月/日, 月日补零到两位)
 *
 * ⚠️ 为什么不在 utils/exercise-history.js 里改 formatHistoryDate:
 *    那个工具是**共享**的 —— add 弹层(新增动作)也在用它, 历史详情页 / 统计页
 *    也各有一份自己的日期显示。用户只要求改**编辑弹层**的训练历史区,
 *    所以这里在组件内单独覆盖 dateText, 共享工具一个字不动
 *    → 别的页面的日期显示不会被波及。
 *
 * ⚠️ 排序/分组不受影响:
 *    分组键与 wx:key 用的仍然是原始的 'YYYY-MM-DD' 字段(date),
 *    这里只换**展示文案**(dateText); 且前端本来就不排序
 *    (沿用后端返回的日期顺序), 所以格式变了也不会打乱先后。
 *
 * ⚠️ 不经过 new Date(): 那个字符串会被解析成 UTC 零点, 在 UTC-8 的机器上
 *    getDate() 拿到的是 1 号 → 日期整体前移一天。一律按字符串切片。
 *
 * @param {string} dateStr 例如 '2026-12-31'(也兼容 '2026-1-5')
 * @returns {string} '2026/12/31'; 认不出来就原样返回(不吞数据)
 */
function formatSlashDate(dateStr) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(dateStr || ''));
  if (!m) return String(dateStr || '');
  const mo = String(parseInt(m[2], 10)).padStart(2, '0');
  const d = String(parseInt(m[3], 10)).padStart(2, '0');
  return `${m[1]}/${mo}/${d}`;
}

/**
 * 取微信胶囊按钮的位置
 *
 * ⚠️ 页面是 navigationStyle: custom —— 胶囊按钮**浮在页面内容之上**,
 *    不是原生导航栏的一部分。弹层改成全屏后, 胶囊会盖住
 *    头部右上角的 ✕ → 用户点不到 → 退不出去。所以要按它的真实位置避让。
 */
function getCapsuleRect() {
  try {
    if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
      const r = wx.getMenuButtonBoundingClientRect();
      if (r && r.width > 0 && r.left > 0) return r;
    }
  } catch (e) { /* 拿不到就靠 CSS 兜底 */ }
  return null;
}

/**
 * 算全屏头部的避让样式(内联 style)
 *
 * ⚠️ 为什么要算: 弹层全屏铺满之后, 头部就在屏幕最上面 ——
 *    页面是 navigationStyle: custom, 微信胶囊按钮**浮在页面内容之上**
 *    (不是原生导航栏的一部分), 会压住右上角的 ✕ → 用户点不到 → 退不出去。
 *
 * ⚠️ 口径(2026-12-12): 头部内容整体落到胶囊**底边之下**
 *    (cap.bottom + 4px) —— 不是"跟胶囊并排"。
 *    这样 ✕ 既不会被胶囊压住, 也不会贴在状态栏区域里, 热区完整可点。
 *
 * ⚠️ 胶囊位置取不到时的兜底: "状态栏高度 + 40px"
 *    (标准胶囊 32px 高 + 4px 间隙 + 4px 余量), **绝不写 0** ——
 *    写 0 就等于没让位, ✕ 还是会撞上胶囊/状态栏。
 *
 * ⚠️ windowTop > 0 说明页面用的是原生导航栏(WebView 已经在导航栏下面),
 *    胶囊和状态栏都不在内容区里 → 不用让位。
 */
function computeHeaderStyle() {
  const info = getWindowMetrics();
  const windowTop = (info && typeof info.windowTop === 'number') ? info.windowTop : 0;
  if (windowTop > 0) return '';   // 原生导航栏: 内容区本来就在胶囊下面, 不用让位

  const statusBarHeight = (info && info.statusBarHeight) || 0;
  const cap = getCapsuleRect();

  let topInset = 0;
  if (cap && cap.bottom > 0) {
    topInset = Math.round(cap.bottom + 4);
  } else {
    topInset = Math.round((statusBarHeight || 20) + 40);
  }
  if (topInset <= 0) topInset = 40;   // 兜底的兜底: 绝不写 0

  return `padding-top: ${topInset}px;`;
}


/**
 * 取这组动作的计量方式
 *
 * group 来自训练页的 exerciseGroups, 里面:
 *   group.count_mode          动作的计量方式(后端 JOIN library 带出)
 *   group.sets[i].countMode   每组 set 自己的计量方式
 */
function pickCountMode(group) {
  if (!group) return 'weight_reps';
  if (group.count_mode) return group.count_mode;
  const fromSet = (group.sets || [])[0]?.countMode;
  return fromSet || 'weight_reps';
}

Component({
  properties: {
    isOpen: {
      type: Boolean,
      value: false,
    },
    group: {
      type: Object,
      value: null,
    },
    sessionId: {
      // ⚠️ 父组件传进来的是**数字**(session id 是 int 自增主键),
      //    属性却声明成 String → 微信框架类型不匹配会报警告,
      //    某些基础库版本会直接丢成默认值 null → session_id 传不上去。
      //    两个类型都声明, 兼容数字和字符串。
      type: [String, Number],
      value: null,
    },
    locale: {
      type: String,
      value: 'en',
    },
    theme: {
      type: String,
      value: 'night',
    },
  },

  data: {
    sets: [],
    // ⚠️ 2026-12-12: 删除改成"真的从 sets 里摘掉"(编号要连续)，
    //    被摘掉的组放这里 —— 保存时照着它发 exercise.delete。
    //    每次打开弹层都会重置(见 observers)→ 关掉不保存再重开,
    //    不会把上一次没保存的删除带去删库。
    removedSets: [],
    countMode: 'weight_reps',   // 计量方式: weight_reps | duration | distance_duration
    activeSetsCount: 0,
    saving: false,
    imgPrefix: '',
    locale: 'zh',
    t: {},
    isFavorite: false,
    // ── 折叠段①: 训练历史(2026-12-12 起**默认展开**, 打开即请求) ──
    historyExpanded: true,
    historyLoading: false,
    historyLoaded: false,
    historyError: false,
    historyGroups: [],
    historyTotalDays: 0,
    historyDaysText: '',
    historyTruncated: false,
    historyFootText: '',
    // ── 折叠段②: 演示视频(2026-12-12 起**默认展开**, 打开即解析地址) ──
    videoExpanded: true,
    videoLoading: false,
    videoResolved: false,
    videoError: false,
    videoName: '',        // 演示视频文件名(来自 group.video_name 或 library.detail 兜底)
    vidPrefix: '',        // 视频域名(app.globalData.videoPrefix)
    // ── 回填反馈: 让"生效了"看得见(高亮 + 滚动到目标组) ──
    flashIndex: -1,
    scrollIntoView: '',
    // ── 全屏头部的避让样式(状态栏 + 微信胶囊), 每次打开重算 ──
    headerStyle: '',
  },

  observers: {
    'isOpen': function(isOpen) {
      if (isOpen && this.data.group) {
        const countMode = pickCountMode(this.data.group);
        const sets = buildSets(this.data.group.sets, countMode);
        // 同步 favor 状态
        const favorExercises = app.globalData.favorExercises || [];
        const isFavorite = favorExercises.includes(this.data.group.exercise_id);
        // 记住当前动作: 换动作时 group 观察者靠它判断"是不是同一个动作"
        this._activeExerciseId = this.data.group.exercise_id;
        this.setData({
          imgPrefix: app.globalData.imagePrefix || '',
          locale: app.globalData.language || 'zh',
          t: pickDict(),
          countMode,
          sets,
          // ⚠️ 打开弹层 = 一次新的编辑会话 → 上一次没保存的删除**不带过来**
          //    (否则关掉不保存再重开, 保存时会把上次删的组真删了)
          removedSets: [],
          activeSetsCount: sets.filter(s => !s.deleted).length,
          isFavorite,
          flashIndex: -1,
          scrollIntoView: '',
          // 全屏头部避让(状态栏 / 微信胶囊)—— 每次打开都重算
          headerStyle: computeHeaderStyle(),
        });
        // 两个折叠段: 默认展开 + 打开就把内容拉出来(见 initFoldSections)
        this.initFoldSections();
      }
    },
    'group': function(group) {
      if (group && this.data.isOpen) {
        // ⚠️ 父组件一次 setData 同时设了 showEditModal + editingGroup,
        //    所以**打开弹层时 isOpen 和 group 两个观察者都会触发**。
        //    同一个动作 → 直接返回:
        //      ① 不重复发请求(否则一次打开会打两次 exercise.getHistory);
        //      ② 不作废 isOpen 观察者刚发出去的历史请求
        //         (作废了就等于把 seq 递增, 回包会被当成过期丢掉)。
        const sameExercise = this._activeExerciseId !== undefined
          && this._activeExerciseId !== null
          && Number(this._activeExerciseId) === Number(group.exercise_id);
        if (sameExercise) return;

        // ⚠️ 作废在飞的历史/视频请求: 换了动作之后, 上一个动作的回包不能写进来
        this._historySeq = (this._historySeq || 0) + 1;
        this._videoSeq = (this._videoSeq || 0) + 1;
        this._activeExerciseId = group.exercise_id;
        const countMode = pickCountMode(group);
        const sets = buildSets(group.sets, countMode);
        const favorExercises = app.globalData.favorExercises || [];
        const isFavorite = favorExercises.includes(group.exercise_id);
        this.setData({
          countMode,
          sets,
          // ⚠️ 换动作 = 新的编辑对象 → 上一个动作的删除记录不带过来
          removedSets: [],
          activeSetsCount: sets.filter(s => !s.deleted).length,
          isFavorite,
          flashIndex: -1,
          scrollIntoView: '',
          // 全屏头部避让(状态栏 / 微信胶囊)—— 换动作时同样要重算
          headerStyle: computeHeaderStyle(),
        });
        // 换动作 → 折叠段按**默认展开**处理 + 重新拉内容
        this.initFoldSections();
      }
    },
  },

  methods: {

    onMaskTap(e) {
      if (e.target === e.currentTarget) {
        this.closeModal();
      }
    },

    onSheetTap() {
      // Empty — catchtap on modal-sheet stops event bubbling so child taps don't reach mask
    },

    /**
     * 两个折叠段的默认态: **展开**
     *
     * ⚠️ 2026-12-12 用户要求: 打开弹层就直接看到训练历史和演示视频,
     *    不用再点一下"展开"。
     *    代价是打开弹层会多打一次 exercise.getHistory(+ 一次视频地址解析),
     *    这正是用户要的 —— 不为了"打开零请求"把内容藏起来。
     *
     * ⚠️ 幂等: isOpen / group 两个观察者**同一次打开里可能都触发**
     *    (父组件一次 setData 同时设了 showEditModal 和 editingGroup),
     *    所以"要不要真的发请求"的判断放在 loadHistory / loadVideo 里
     *    (它们知道"这个动作是不是已经在拉了"), 这里只负责把状态重置到位。
     *
     * ⚠️ 用户手动收起后不会被自动展开回来:
     *    只有"打开弹层"和"换动作"这两个入口会调本方法,
     *    折叠头 toggle 只改自己的状态, 不会反向把这里的状态顶回去。
     *
     * ⚠️⚠️ 2026-12-12 bug 修复(用户报: 第 2 次打开编辑弹层, 演示视频和训练历史**都不显示**,
     *    而且"偶数次打开必现": 第 1 次正常、第 2 次空白、第 3 次正常、第 4 次又空白):
     *    原来的写法是"**先判断要不要拉, 再把状态清空**":
     *        const needHistory = !this.data.historyLoaded && !this.data.historyLoading;
     *        const needVideo   = !this.data.videoResolved && !this.data.videoLoading;
     *        this.setData({ historyLoaded:false, historyGroups:[], videoResolved:false, videoName:'', ... });
     *        if (needHistory) this.loadHistory();
     *        if (needVideo)   this.loadVideo();
     *    第 1 次打开: historyLoaded=false → needHistory=true → 正常加载 ✓
     *    关闭(closeModal 只作废在飞请求, **不清** historyLoaded/videoResolved)
     *      → 第 2 次打开: historyLoaded 还是**true** → needHistory=false
     *        → **不发请求**, 但紧接着下面又把历史/视频状态清空了
     *        → 两个区块都空白(连空态文案都不显示: 它也挂在 historyLoaded/videoResolved 上)
     *    第 3 次打开: historyLoaded 已被上一次"清空但没加载"变成 false → 又能加载 ✓
     *    → 所以表现为"**偶数次打开必现**"。
     *    改法: **清空之后无条件交给 loadHistory/loadVideo**,
     *    由它们内部的闸门(按"动作 + 请求是否还有效"判)决定要不要真的发。
     */
    initFoldSections() {
      this.setData({
        // 默认展开
        historyExpanded: true,
        videoExpanded: true,
        // 清掉上一个动作的残留
        // ⚠️ 不动 loading 标志: 正在飞的那个请求还在, 不能把它擦掉
        historyLoaded: false,
        historyError: false,
        historyGroups: [],
        historyTotalDays: 0,
        historyDaysText: '',
        historyTruncated: false,
        historyFootText: '',
        videoResolved: false,
        videoError: false,
        videoName: '',
      });
      // ⚠️ 无条件重新拉(不是"没加载过才拉"):
      //    上面刚把内容清空了, 不拉就是空白 —— 这就是第二次打开空白的老 bug。
      this.loadHistory();
      this.loadVideo();
    },

    onFavoriteTap() {
      const group = this.data.group;
      if (!group || !group.exercise_id) return;
      const id = group.exercise_id;
      const wasFav = !!this.data.isFavorite;
      // optimistic update
      this.setData({ isFavorite: !wasFav });
      // toast
      wx.showToast({
        title: (this.data.t || {})[wasFav ? 'FAV_REMOVED' : 'FAV_ADDED'] || (wasFav ? 'Unfavorited' : 'Favorited'),
        icon: 'none',
        duration: 1200
      });
      // sync global favorExercises
      const favorExercises = (app.globalData && app.globalData.favorExercises) || [];
      const oldFav = favorExercises;   // 回滚用快照
      const newFav = wasFav
        ? favorExercises.filter(fid => fid !== id)
        : [...favorExercises, id];
      // ⚠️ 之前是 app.globalData.favorExercises = newFav —— 绕过了 applyExerciseFlags,
      //    storage 没写 → 重启后收藏状态回退。统一走 applyExerciseFlags。
      app.applyExerciseFlags({ favor_exercises: newFav });
      // cloud call
      api.callCloud('exercise.toggleFavorite', { exercise_id: id })
        .then((r) => {
          const list = r && r.result && r.result.favor_exercises;
          if (Array.isArray(list)) {
            app.applyExerciseFlags({ favor_exercises: list });
            // 服务端才是事实来源 → 用服务端列表重算, 纠正乐观值
            this.setData({ isFavorite: list.includes(id) });
          }
        })
        .catch((err) => {
          console.error('toggleFavorite failed', err);
          // ⚠️ 之前是 .catch(() => {}) → 服务器拒绝后心形一直保持翻转, 既不回滚也不提示
          app.applyExerciseFlags({ favor_exercises: oldFav });
          this.setData({ isFavorite: wasFav });
          wx.showToast({ title: '操作失败', icon: 'none' });
        });
    },

    closeModal() {
      // ⚠️ 作废在飞的历史/视频请求: 弹层关了之后回包再回来,
      //    会把数据写进一个已经关掉的弹层(下次打开就是旧数据)。
      this._historySeq = (this._historySeq || 0) + 1;
      this._videoSeq = (this._videoSeq || 0) + 1;
      if (this._flashTimer) {
        clearTimeout(this._flashTimer);
        this._flashTimer = null;
      }
      // ⚠️ 2026-12-12 bug 修复: 连"加载中"标志一起清掉 ——
      //    关闭时在飞的请求回包会被上面的 seq 作废丢弃,
      //    如果 historyLoading/videoLoading 停在 true,
      //    下次打开会被"还在加载"挡住 → 历史/视频空白。
      this.setData({
        sets: [],
        historyLoading: false,
        videoLoading: false,
      });
      this.triggerEvent('close');
    },

    // ══════════════════════════════════════════════════════════
    //  折叠段①: 训练历史
    // ══════════════════════════════════════════════════════════

    /**
     * 展开/收起「训练历史」
     *
     * ⚠️ 展开才请求: 弹层打开本身零额外请求(见设计文档 C6)。
     *    收起时不销毁已加载的数据 —— 用户反复展开收起不该每次都打后端。
     */
    toggleHistory() {
      const open = !this.data.historyExpanded;
      this.setData({ historyExpanded: open });
      if (open && !this.data.historyLoaded && !this.data.historyLoading) {
        this.loadHistory();
      }
    },

    /**
     * 拉这个动作的训练历史(按天分组)
     *
     * 口径与 add 弹层完全一致(同一个后端接口 + 同一套格式化):
     *   - exercise.getHistory → { dates:[{date, sets:[...], total_sets}], total_days, truncated }
     *   - buildHistoryGroups 负责按天分组 + 每组的展示文本
     *   - buildHistoryFootText 负责封顶提示("共 30 天 · 仅显示最近 10 天")
     *
     * ⚠️ 归属校验: 回包到达时弹层可能已经关了/换了动作 →
     *    对不上就直接丢掉, 否则上一个动作的历史会贴到这个动作上。
     */
    async loadHistory() {
      const group = this.data.group;
      if (!group || !group.exercise_id) return;
      const reqId = group.exercise_id;

      // ⚠️ 去重闸门(2026-12-12 修复):
      //    原来是无条件"有请求在飞就跳过"(一个全局布尔在飞标志) →
      //      ① 换动作时: 上一个动作的请求还在飞 → 新动作的请求被挡住 → 新动作永远空白
      //      ② 关闭后立刻重开: 旧请求(已被 closeModal 作废)还在飞 → 新请求被挡住 → 空白
      //    现在只在"**同一个动作** 且 这个请求**还有效**(seq 没被 closeModal/换动作作废)"时跳过。
      const pending = this._historyPending;
      if (pending
        && pending.seq === this._historySeq
        && Number(pending.exerciseId) === Number(reqId)) {
        return;
      }

      // 请求序号守卫 —— 用**自增序号**而不是 exercise_id:
      // 同一个动作可能反复打开弹层(exercise_id 不变), 用 id 当守卫会让
      // "上一次还没回来的回包"被当成当前请求写进来。
      const seq = (this._historySeq || 0) + 1;
      this._historySeq = seq;
      // 记住"当前在飞的是哪个请求的哪一次" —— 闸门和收尾都靠它
      this._historyPending = { seq, exerciseId: reqId };
      this.setData({ historyLoading: true, historyError: false });

      try {
        const res = await api.callCloud('exercise.getHistory', { exercise_id: reqId });

        // 归属校验: 请求过期 / 动作换了 → 丢掉这份回包
        if (this._historySeq !== seq) return;
        const cur = this.data.group;
        if (!cur || Number(cur.exercise_id) !== Number(reqId)) return;

        const data = (res && res.result && res.result.data) || {};
        const t = this.data.t || {};
        // ⚠️ 展示文案换成斜杠日期('2026/12/31'), 但**原始 date 字段保持 'YYYY-MM-DD'**:
        //    分组键 / wx:key / 先后顺序都靠它, 只换 dateText 不动 date。
        const groups = buildHistoryGroups(data, { isZh: this.data.locale === 'zh', t })
          .map((g) => ({ ...g, dateText: formatSlashDate(g.date) || g.dateText }));

        this.setData({
          historyLoading: false,
          historyLoaded: true,
          historyGroups: groups,
          historyTotalDays: data.total_days || 0,
          historyTruncated: !!data.truncated,
          historyFootText: buildHistoryFootText(data, t),
          // 折叠标题上的"共 N 天"
          historyDaysText: fillTemplate(t.EDIT_HISTORY_DAYS || '共 {n} 天', { n: data.total_days || 0 }),
        });
      } catch (err) {
        console.error('Failed to load exercise history', err);
        if (this._historySeq !== seq) return;
        this.setData({ historyLoading: false, historyError: true, historyLoaded: false });
      } finally {
        if (this._historyPending && this._historyPending.seq === seq) this._historyPending = null;
        // ⚠️ 过期回包被丢弃时, 一定要把"加载中"擦掉:
        //    否则 historyLoading 永远停在 true → 下次打开会被"还在加载"挡住 → 历史空白。
        //    (有更新的请求在飞时不能擦 —— 那会让新请求的转圈消失)
        if (this._historySeq !== seq && !this._historyPending) {
          this.setData({ historyLoading: false });
        }
      }
    },

    /** 历史加载失败 → 重试 */
    retryHistory() {
      this.setData({ historyError: false, historyLoaded: false });
      this.loadHistory();
    },

    /**
     * 点历史里的某一组 → **新增一条组**
     *
     * ⚠️ 口径(2026-12-12 改): 原来是"回填/覆盖到最后一组", 现在是"新增"。
     *    覆盖是**不可逆的数据丢失**: 用户点历史多半是想"照着上次那样再来一组",
     *    结果把刚练完的那一组改掉了, 而且用户根本不知道被改了。
     *    现在的行为: 原有任何一组都不动, 新组插在**末尾**。
     *
     * ⚠️ 字段名必须走 buildNewSetFromHistory(内部是 buildApplyPatchToSet):
     *    buildApplyPatch 返回的是 add 弹层的扁平命名(durationSec/distanceKm),
     *    直接 setData 到 set 上会**静默失败**(值写不进 per-set 的
     *    duration_sec/distance_km, 界面上什么都没变)。详见 utils/exercise-history.js。
     */
    addSetFromHistory(e) {
      const s = e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.set;
      if (!s) return;

      const sets = [...this.data.sets];
      const mode = this.data.countMode || 'weight_reps';

      // 继承源 = 最后一个**未删除**的组(没有就 null, 新组从零开始)
      let last = null;
      for (let i = sets.length - 1; i >= 0; i--) {
        if (!sets[i].deleted) { last = sets[i]; break; }
      }

      const index = sets.length;
      const created = buildNewSetFromHistory(s, {
        mode,
        last,
        index,
        tempId: this.nextTempId(),
        formatNumber: formatNumberForInput,
      });

      // 这条历史在当前计量方式下没内容 → 不新增, 也不提示(免得误导)
      if (!created) return;

      // ⚠️ 只 push, **绝不写已有的 set** —— 新增语义的前提就是"原有组不动"
      sets.push(created);
      const newIndex = sets.length - 1;

      // ⚠️ 先清空再设置:
      //    连续两次点**同一个** chip 时, 如果直接设成同一个值,
      //    setData 不会认为它变了 → 高亮动画不重新触发、滚动也不重新滚,
      //    用户会觉得"点了没反应"。用回调分两步走, 强制重新触发。
      this.setData({
        sets,
        activeSetsCount: sets.filter(x => !x.deleted).length,
        flashIndex: -1,
        scrollIntoView: '',
      }, () => {
        this.setData({
          // 让"生效了"看得见: 高亮新组 + 滚动到它
          flashIndex: newIndex,
          scrollIntoView: `set-${newIndex}`,
        });
      });

      // 1.6 秒后撤掉高亮
      if (this._flashTimer) clearTimeout(this._flashTimer);
      this._flashTimer = setTimeout(() => {
        this.setData({ flashIndex: -1 });
      }, 1600);

      const t = this.data.t || {};
      wx.showToast({
        // {n} 用新组在列表里的位置(和行首显示的序号一致)
        title: fillTemplate(t.EDIT_HISTORY_ADDED || '已新增第 {n} 组', { n: newIndex + 1 }),
        icon: 'none',
        duration: 1600,
      });
    },

    /**
     * 临时 id(新增组还没入库时的 id)
     *
     * ⚠️ 必须唯一: WXML 的 wx:for 用的是 wx:key="id" —— id 撞了会出现
     *    "重复 key"警告, 列表渲染错乱。Date.now() 单独用不够安全
     *    (同一毫秒里点两次 chip / 点两次"+"会撞), 所以加一个自增序列。
     */
    nextTempId() {
      this._tempSeq = (this._tempSeq || 0) + 1;
      return Date.now() * 1000 + (this._tempSeq % 1000);
    },

    // ══════════════════════════════════════════════════════════
    //  折叠段②: 演示视频
    // ══════════════════════════════════════════════════════════

    /**
     * 展开/收起「演示视频」
     *
     * ⚠️ <video> 是**原生组件**, 会盖住同层的普通 view。
     *    所以收起时**绝对不能**渲染 <video>(wx:if 控制), 展开时才创建。
     *    见设计文档 C4。
     */
    toggleVideo() {
      const open = !this.data.videoExpanded;
      this.setData({ videoExpanded: open });
      if (open && !this.data.videoResolved && !this.data.videoLoading) {
        this.loadVideo();
      }
    },

    /**
     * 解析演示视频地址
     *
     * 首选 group.video_name —— 后端 exercise.list 是 SELECT e.*,
     * 视频字段**已经在弹层数据里** → 零请求。
     * 只有 group.video_name 为空(老数据没写快照)才调一次 library.detail 兜底。
     */
    async loadVideo() {
      const group = this.data.group;
      if (!group) return;
      const reqId = group.exercise_id;

      // ⚠️ 去重闸门(同 loadHistory): 只有"同一个动作 + 请求还有效"才跳过,
      //    不能再用全局布尔 —— 那会把换动作/重开时的请求挡掉(内容永远空白)。
      const pending = this._videoPending;
      if (pending
        && pending.seq === this._videoSeq
        && Number(pending.exerciseId) === Number(reqId)) {
        return;
      }

      // 请求序号守卫(同 loadHistory: 用自增序号, 不用 exercise_id)
      const seq = (this._videoSeq || 0) + 1;
      this._videoSeq = seq;
      this._videoPending = { seq, exerciseId: reqId };
      this.setData({ videoLoading: true, videoError: false });

      try {
        // ① 零请求路径: group.video_name 已经在数据里
        let name = group.video_name || '';
        if (!name) {
          // ② 兜底: 查一次动作库(仅当展开时, 且仅一次)
          const res = await api.callCloud('library.detail', { id: group.exercise_id });
          if (this._videoSeq !== seq) return;
          const cur = this.data.group;
          if (!cur || Number(cur.exercise_id) !== Number(reqId)) return;
          const item = (res && res.result && res.result.item) || null;
          name = (item && item.video_name) || '';
        }

        this.setData({
          videoLoading: false,
          videoResolved: true,
          videoName: name || '',
          vidPrefix: app.globalData.videoPrefix || '',
        });
      } catch (err) {
        console.error('Failed to load exercise video', err);
        if (this._videoSeq !== seq) return;
        this.setData({ videoLoading: false, videoError: true, videoResolved: true });
      } finally {
        if (this._videoPending && this._videoPending.seq === seq) this._videoPending = null;
        // ⚠️ 过期回包被丢弃 → 擦掉"加载中"(否则 videoLoading 卡在 true, 下次打开空白)
        if (this._videoSeq !== seq && !this._videoPending) {
          this.setData({ videoLoading: false });
        }
      }
    },

    /** 视频加载失败 → 重试(重新解析一次地址) */
    retryVideo() {
      this.setData({ videoError: false, videoResolved: false, videoName: '' });
      this.loadVideo();
    },

    /** <video> 组件自身的加载失败(文件损坏/网络断) */
    onVideoError() {
      this.setData({ videoError: true });
    },

    updateSet(index, field, value) {
      const sets = [...this.data.sets];
      sets[index] = { ...sets[index], [field]: value };
      this.setData({ sets });
    },

    deleteSet(event) {
      // ⚠️⚠️ 2026-12-12 用户报"删除按钮**有时**删不掉"(点了没反应):
      //    根因在这里取的是 **event.target** ——
      //    target 是"实际被点到的那个元素", 点在图标(<image class="delete-btn">)上时
      //    target 就是那个 image, 而 image 上**没有 data-index** → index = undefined
      //    → sets[undefined] = {...} 只是给数组挂了个叫 "undefined" 的属性,
      //      数组长度不变 → 界面毫无反应(看起来就是"点了没反应")。
      //    点在图标外围那圈透明热区(.del-hit 自己)上时, target 才是 .del-hit,
      //    才有 data-index → 偶尔又能删成功 → 所以用户感觉是"**有时**删不掉"。
      //    修法: 用 **currentTarget**(绑事件的这个元素, 它永远带 data-index)。
      const index = Number(event.currentTarget.dataset.index);
      const sets = [...this.data.sets];
      if (!Number.isInteger(index) || index < 0 || index >= sets.length) return;
      const removed = sets[index];
      // ⚠️ 2026-12-12 用户报"删完编号不重排"(删掉第 2 组, 第 3 组还显示 3):
      //    根因是删除只**打 deleted 标记**(为了保存时知道要删哪些),
      //    被标记的行仍然留在数组里(靠 CSS display:none 藏起来)
      //    → 数组下标不连续 → 左边编号按 index 渲染就跳号了。
      //    现在改成**真的从数组里摘掉**:
      //      ① 数组长度减 1(组数真的少了);
      //      ② 下标连续 → 编号 {{index + 1}} 自动连续, 不会跳号/重复;
      //      ③ 行内各控件的 data-index 仍然对得上(它们用的就是数组下标)。
      //    被摘掉的那组记到 removedSets —— 保存时照样要发 exercise.delete,
      //    后端交互完全不变(同样的 exercise.delete + 同样的 id)。
      sets.splice(index, 1);
      this.setData({
        sets,
        removedSets: [...(this.data.removedSets || []), removed],
        activeSetsCount: sets.length,
      });
    },

    addSet() {
      const last = this.data.sets[this.data.sets.length - 1];
      const mode = this.data.countMode || 'weight_reps';
      // 临时 id 走 nextTempId: 与"从历史新增"那条路共用一个序列, 两条路不会撞 id
      const newSet = newSetFrom(last, mode, this.data.sets.length, this.nextTempId());
      const sets = [...this.data.sets, newSet];
      const newIndex = sets.length - 1;
      // ⚠️ 新行可能加在**可视区外**(组多了看不见)→ 必须滚过去。
      //    走的是和"从历史新增一组"完全同一套机制:
      //    先清空再设置(连点也能重新触发), 再 scroll-into-view + 闪一下。
      this.setData({
        sets,
        activeSetsCount: sets.filter(s => !s.deleted).length,
        flashIndex: -1,
        scrollIntoView: '',
      }, () => {
        this.setData({
          flashIndex: newIndex,
          scrollIntoView: `set-${newIndex}`,
        });
      });
      // 1.6 秒后撤掉高亮
      if (this._flashTimer) clearTimeout(this._flashTimer);
      this._flashTimer = setTimeout(() => {
        this.setData({ flashIndex: -1 });
      }, 1600);
    },

    incWeight(e) {
      const index = e.currentTarget.dataset.index;
      const s = this.data.sets[index];
      const w = s.weight + 2.5;
      this.updateSet(index, 'weight', w);
      this.updateSet(index, 'weightStr', formatNumberForInput(w));
    },

    decWeight(e) {
      const index = e.currentTarget.dataset.index;
      const s = this.data.sets[index];
      const w = Math.max(0, s.weight - 2.5);
      this.updateSet(index, 'weight', w);
      this.updateSet(index, 'weightStr', formatNumberForInput(w));
    },

    onWeightInput(e) {
      const index = e.currentTarget.dataset.index;
      const patch = syncDecimalValue('weight', e.detail.value);
      if (patch) {
        // patch has { weight, weightStr } — apply to this set
        const sets = [...this.data.sets];
        sets[index] = { ...sets[index], ...patch };
        this.setData({ sets });
      }
    },

    incReps(e) {
      const index = e.currentTarget.dataset.index;
      const s = this.data.sets[index];
      const v = (s.reps || 0) + 1;
      this.updateSet(index, 'reps', v);
      this.updateSet(index, 'repsStr', String(v));
    },

    decReps(e) {
      const index = e.currentTarget.dataset.index;
      const s = this.data.sets[index];
      // 下限改成 0: reps=0 的组按"−"反而变成 1, 用户没法减到 0。
      // "reps 必须 > 0"应该在保存时校验, 不是用步进器夹逼。
      const v = Math.max(0, (s.reps || 0) - 1);
      this.updateSet(index, 'reps', v);
      this.updateSet(index, 'repsStr', String(v));
    },

    // ── 计时类: 秒数(步进 ±5 秒) ──
    onDurationInput(e) {
      const index = Number(e.currentTarget.dataset.index);
      const raw = e.detail.value;
      // 保留用户正在输入的原始字符串(数字会丢小数位且无法正常编辑)
      this.updateSet(index, 'durationStr', raw);
      this.updateSet(index, 'duration_sec', Number(raw) || 0);
    },

    incDuration(e) {
      const index = Number(e.currentTarget.dataset.index);
      const s = this.data.sets[index];
      const sec = (s.duration_sec || 0) + 5;
      this.updateSet(index, 'duration_sec', sec);
      this.updateSet(index, 'durationStr', String(sec));
    },

    decDuration(e) {
      const index = Number(e.currentTarget.dataset.index);
      const s = this.data.sets[index];
      const sec = Math.max(0, (s.duration_sec || 0) - 5);
      this.updateSet(index, 'duration_sec', sec);
      this.updateSet(index, 'durationStr', String(sec));
    },

    // ── 距离类: 公里(步进 ±0.5, 允许小数) ──
    onDistanceInput(e) {
      const index = Number(e.currentTarget.dataset.index);
      const raw = e.detail.value;
      this.updateSet(index, 'distanceStr', raw);
      this.updateSet(index, 'distance_km', Number(raw) || 0);
    },

    incDistance(e) {
      const index = Number(e.currentTarget.dataset.index);
      const s = this.data.sets[index];
      const km = Math.round(((s.distance_km || 0) + 0.5) * 100) / 100;
      this.updateSet(index, 'distance_km', km);
      this.updateSet(index, 'distanceStr', String(km));
    },

    decDistance(e) {
      const index = Number(e.currentTarget.dataset.index);
      const s = this.data.sets[index];
      const km = Math.max(0, Math.round(((s.distance_km || 0) - 0.5) * 100) / 100);
      this.updateSet(index, 'distance_km', km);
      this.updateSet(index, 'distanceStr', String(km));
    },

    onRepsInput(e) {
      const index = e.currentTarget.dataset.index;
      // ⚠️ input.value 必须绑字符串字段: 用户全选删除时 e.detail.value = '',
      //    直接 parseInt('')||0 → 0 → setData 把 0 写回输入框 → 框里立刻显示 "0",
      //    还得再删一次; 而且"空串"被当成 0 提交。
      const raw = e.detail.value;
      const num = parseInt(raw, 10);
      const sets = [...this.data.sets];
      sets[index] = { ...sets[index], repsStr: raw, reps: isNaN(num) ? 0 : num };
      this.setData({ sets });
    },

    setUnit(e) {
      const index = e.currentTarget.dataset.index;
      const u = e.currentTarget.dataset.weightUnit;
      this.updateSet(index, 'weight_unit', u);
    },

    async saveAll() {
      if (!this.data.sessionId || this.data.saving) return;

      this.setData({ saving: true });

      try {
        const { group, sets } = this.data;
        let addedExerciseId = null;

        for (let i = 0; i < sets.length; i++) {
          const s = sets[i];
          if (s.deleted) continue;

          const original = (group.sets || []).find(os => os.id === s.id);

          // ★ 判定"这组有没有被改过"时**必须**包含时长/距离,
          //   否则计时类(duration)/距离类(distance_duration)的 set
          //   三个字段天然不变 → 条件恒为 false → update 一次都不会发,
          //   用户改了秒数却"保存成功"但数据没变。
          const durChanged = original
            && s.countMode === 'duration'
            && (original.duration_sec || 0) !== (s.duration_sec || 0);
          const distChanged = original
            && s.countMode === 'distance_duration'
            && (original.distance_km || 0) !== (s.distance_km || 0);

          if (original && (original.weight !== s.weight || original.reps !== s.reps
                           || original.weight_unit !== s.weight_unit
                           || durChanged || distChanged)) {
            await api.callCloud('exercise.update', { id: s.id,
                session_id: this.data.sessionId,
                weight: s.weight,
                reps: s.reps,
                weight_unit: s.weight_unit,
                // 计时/距离类的 set 要带上对应字段; 不适用时传 undefined,
                // JSON 序列化会省略该 key → 后端**不动**这一列。
                // ⚠️ 2026-11-05 修正: 原来这条注释写的是"后端写 NULL(不会误清已有值)",
                //    而后端当时的实现恰恰相反 —— 没传的字段一律 push(null) 写成 NULL,
                //    "改个重量就把已有的秒数抹掉"。后端已改成只写显式传入的字段。
                duration_sec: s.countMode === 'duration' ? s.duration_sec : undefined,
                distance_km: s.countMode === 'distance_duration' ? s.distance_km : undefined });
          }

          // 用 isNew 判断, 不用时间戳猜(见 addSet 里的说明)
          if (!original && s.isNew) {
            await api.callCloud('exercise.add', { session_id: this.data.sessionId,
                exercise_id: group.exercise_id,
                name_zh: group.name_zh,
                name_en: group.name_en || null,
                image_name: group.image_name || null,
                video_name: group.video_name || null,
                weight: s.weight,
                reps: s.reps,
                weight_unit: s.weight_unit,
                duration_sec: s.countMode === 'duration' ? (s.duration_sec || 0) : null,
                distance_km: s.countMode === 'distance_duration' ? (s.distance_km || 0) : null });
            addedExerciseId = group.exercise_id;
          }
        }

        const toDelete = (this.data.removedSets || []).filter(s => {
          // ★ 新增的组还没入库, 从来不需要发 delete
          //   (原来会拿临时 id 去调 delete → 后端报 500 → 整个保存中断)
          if (s.isNew) return false;
          // DB records have small integer ids — always delete
          if (s.id < 1e12) return true;
          return true;
        });
        for (const s of toDelete) {
          await api.callCloud('exercise.delete', { id: s.id,
              session_id: this.data.sessionId });
        }

        this.triggerEvent('saved', { addedExerciseId });
        this.closeModal();
      } catch (err) {
        console.error('Save failed:', err);
        wx.showToast({ title: 'SAVE FAILED', icon: 'none' });
      } finally {
        this.setData({ saving: false });
      }
    },
  },
});
