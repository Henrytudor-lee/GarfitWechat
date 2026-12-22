// pages/index/index.js — garcia-fitness-new style with bento stats, date picker, rest timer
const app = getApp();
const api = require('../../utils/api.js');
const { setVolume, formatCalories, toKg } = require('../../utils/unit.js');
const { calcSetsCalories, rowVolumeKg } = require('../../utils/calories.js');
// 「当前在练的动作」判定 —— 抽成纯函数, 页面与自检(check-recommend.js)共用同一份
// 逻辑, 自检里跑的就是线上真正在跑的那段判定。
const { pickCurrentExercise } = require('../../utils/current-exercise.js');
const { formatNumberForInput } = require('../../utils/numberInput.js');
// 动作模块重排位移过渡(FLIP) —— 纯函数/状态机在 utils/reorder-anim.js, 自检可 node 直跑
const reorderAnim = require('../../utils/reorder-anim.js');
const { getWindowMetrics } = require('../../utils/window-metrics.js');
// 达人推荐数据层 —— 与活动页**完全同源**(utils/pro-shares.js → 真接口 pro.shares)
const { fetchShares } = require('../../utils/pro-shares.js');

/** 训练页内嵌的达人分享卡片条数(用户 2026-12-13 拍板: 3 条) */
const PRO_SHARE_LIMIT = 3;

const DAY_NAMES_EN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES_ZH = ['一', '二', '三', '四', '五', '六', '日'];
// 把本地时区的 Date 转成 YYYY-MM-DD 字符串 (避免 toISOString() 跨日)
function localYmd(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}


const MONTH_NAMES_ZH = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

Page({
  data: {
    runningSession: null,
    elapsedTime: '00:00:00',
    totalVolume: 0,
    totalCaloriesStr: '0',
    exerciseCount: 0,
    restTime: '--:--',
    exerciseGroups: [],
    // 行内编辑: 正在编辑的那条动作记录 id + 草稿值(字符串, 直接绑 input.value)
    editingSetId: null,
    editingDraft: { weight: '', reps: '', duration: '', distance: '' },
    // 删除模式: 当前处于删除模式的动作 exercise_id(null = 未进入)
    // 单值字段 → 同一时刻只允许一个动作卡片处于删除模式
    deleteExerciseId: null,
    recentSessions: [],
    imgPrefix: '',

    // i18n + theme
    // ⚠️ 默认必须是 'zh'(与 app.globalData.language 的默认值一致):
    //    首页把 locale 传给 recommend-strip, 组件 attach 时就用它建列表。
    //    这里原来是 'en' → 首帧拿到英文 locale → 列表里是英文动作名/部位/器械,
    //    之后 locale 更新成中文也不会重建列表 → 「中文文案 + 英文动作名」的混写。
    locale: 'zh',
    theme: 'night',

    // History / Bento
    historyDate: '',        // ISO date string YYYY-MM-DD
    displayDate: '',         // formatted display string
    historySessions: [],     // sessions for historyDate
    tappedDayDateStr: '',    // 当前脉冲高亮的日期 (动画触发)
    showDatePicker: false,
    pickerYear: new Date().getFullYear(),
    pickerMonth: new Date().getMonth(),  // 0-indexed
    pickerYearLabel: '',
    calendarDays: [],   // 迷你日历(结构含 worked/today/dateStr)
    pickerDays: [],     // 日期选择器(结构含 empty/isSelected/isToday) —— 与迷你日历**必须分开**

    dayNames: DAY_NAMES_EN,

    // Calendar mini
    calendarYear: new Date().getFullYear(),
    calendarMonth: new Date().getMonth(),  // 0-indexed
    calendarWorkedDays: [],  // String[] like ['2026-05-03','2026-05-07']
    calMonthLabelEN: '',
    calMonthLabelZH: '',
    weekdays: DAY_NAMES_EN,

    // Bento data
    todayDay: '',
    todayMonth: '',
    todayProgress: 0,
    todayVolume: 0,
    todayCaloriesStr: '0',
    yesterdayDay: '',
    yesterdayMonth: '',
    yesterdayProgress: 0,
    yesterdayVolume: 0,
    yesterdayCaloriesStr: '0',
    monthlyCaloriesStr: '0',

    // Modal state
    showEditModal: false,
    editingGroup: null,
    showSessionDetailModal: false,
    viewingSession: null,
    viewingSessionId: null,
    showWorkoutSummary: false,
    workoutSummarySession: null,
    currentSessionId: null,
    showAddModal: false,
    preselectedExercise: null,   // 从动作库带回来的预选动作(打开添加弹框时带上)
    // 「全部推荐」弹框(2026-12-13: 不跳页, 改弹框; 首页「查看全部推荐」与
    // 「结束训练」右侧的「推荐动作」按钮开的是同一个)
    showRecommendSheet: false,

    // 加载失败态: 与"今天还没训练"区分开(否则用户看到的是一片空白 + 无提示)
    loadError: false,

    // ── 达人推荐(2026-12-13: 训练页直接内嵌活动页的达人分享卡片, 取 3 条) ──
    proSharesLoading: false,
    proSharesError: false,
    // ⚠️ 2026-12-13 用户真机反馈: 「第一条是大图大卡、后两条是小卡, 三条结构尺寸不统一」
    // → 训练页统一成**同一种行卡**, 三条一样大一样高
    //   (活动页的头条大卡是它自己的版式, 这次不动)
    proShareList: [],

    // ── 时间统计卡片的背景演示视频(2026-12-13 用户需求) ──
    //   正在训练 + 有且仅有一个动作 + 该动作有演示视频 → 背景自动循环播演示视频
    //   任一条件不满足 → 纯色背景(静默回退)
    bgVideoUrl: '',
    // 收起统计: 只在背景视频可播放时出现(点一下把时长/卡路里/动作数/休息全隐藏)
    statsCollapsed: false,

    // End confirm modal
    showEndConfirm: false,
  },

  onLoad: async function() {
    this.setData({
      imgPrefix: app.globalData.imagePrefix,
      locale: app.globalData.language || 'zh',
      theme: app.globalData.theme || 'night',
      t: app.globalData.t,  // 注入 i18n 字典, WXML 用 {{t.KEY}}
    });
    const today = new Date();
    const iso = localYmd(today);
    this.setData({
      historyDate: iso,
      displayDate: this._formatDisplayDate(iso),
      pickerYear: today.getFullYear(),
      pickerMonth: today.getMonth(),
      pickerYearLabel: this._getPickerYearLabel(today.getFullYear(), today.getMonth()),
      todayDay: String(today.getDate()),
      todayMonth: this._monthName(today.getMonth()),
      weekdays: this.data.locale === 'zh' ? DAY_NAMES_ZH : DAY_NAMES_EN,
    });
    this._initCalendar();
    const yesterday = new Date(Date.now() - 86400000);
    this.setData({
      yesterdayDay: String(yesterday.getDate()),
      yesterdayMonth: this._monthName(yesterday.getMonth()),
    });

    // 单一加载入口: 等鉴权就绪后拉数据。
    // 原来是 setTimeout 轮询 globalData.openid —— 不可取消、openid 永不到达就永远空转,
    // 而且 onLoad 和 onShow 各写了一份。
    this._bootstrap();
  },

  /**
   * 等鉴权就绪 → 拉数据。onLoad / onShow-from-background 共用这一条路径。
   * - _booting: 防止 onLoad 和 onShow 同时触发两次加载
   * - _dataLoaded: 真正的"数据已就绪"标记（修复前它在 onLoad 里被立刻置 true，语义是假的）
   */
  async _bootstrap() {
    if (this._booting) return;
    this._booting = true;
    try {
      const openid = await app.whenAuthReady();
      if (this._unloaded) return;                 // 页面已卸载, 别再 setData
      if (!openid) {
        // 登录失败: 显式进入错误态 —— 原来只写日志, 用户看到的是一片空白,
        // 既不像"没有训练数据", 也没有任何重试入口。
        console.warn('[index] auth not ready');
        this._dataLoaded = false;
        this.setData({ loadError: true });
        return;
      }
      await this._loadData();
      if (this._unloaded) return;
      this._dataLoaded = true;
      this.setData({ loadError: false });
      // 鉴权就绪后再补一次日历圆点 (onLoad 时可能还没登录)
      this._initCalendar();
      // 达人推荐卡片(与活动页同源) —— 鉴权就绪后再拉, 不阻塞训练数据
      this._loadProShares();
      // 新用户 → 展示一次 5 步引导页(纯教程, 可跳过)
      // is_new 的判断在 app 层(app.openGuideOnce), 首页不碰这个字段
      app.openGuideOnce();
    } catch (err) {
      console.error('[index] _bootstrap failed:', err);
      this._dataLoaded = false;
      this.setData({ loadError: true });
    } finally {
      this._booting = false;
    }
  },

  onHide() {
    // 切后台 / 跳走。回来时数据可能已过期, onShow 据此决定重新拉取
    this._wasHidden = true;
    // 离开页面 → 退出删除模式(避免回来时残留遮罩与 X 按钮)
    this._exitDeleteMode();
    // 背景视频: 切走就停播(不让它在后台继续放), 回来再接着播
    this._pauseBgVideo();
  },

  // 页面滚动 → 退出删除模式(与点外面等价; 遮罩拦截不到从活动卡片上开始的滑动)
  onPageScroll() {
    if (this.data.deleteExerciseId != null) this._exitDeleteMode();
  },

  onShow() {
    // 背景视频: 切走时暂停了, 回来接着播(条件不满足就没有视频, 什么都不做)
    this._resumeBgVideo();

    // Refresh theme and locale from global app state
    const theme = app.getTheme ? app.getTheme() : (app.globalData.theme || 'night');
    const locale = app.globalData.language || 'zh';
    if (this.data.theme !== theme || this.data.locale !== locale) {
      this.setData({ theme, locale });
      // 切语言: 重新计算依赖 locale 的日期显示
      const t = new Date();
      const y = new Date(Date.now() - 86400000);
      this.setData({
        todayMonth: this._monthName(t.getMonth()),
        yesterdayMonth: this._monthName(y.getMonth()),
        weekdays: locale === 'zh' ? DAY_NAMES_ZH : DAY_NAMES_EN,
        pickerYearLabel: this._getPickerYearLabel(this.data.pickerYear, this.data.pickerMonth),
        displayDate: this._formatDisplayDate(this.data.historyDate),
      });
    }

    const chosen = getApp().globalData.chosenExercise;
    if (chosen) {
      // 先消费掉, 避免脏值挂到下一次 onShow 才被误消费
      getApp().globalData.chosenExercise = null;
      if (!this.data.runningSession) {
        wx.showToast({ title: this._t('NO_SESSION_HINT') || '请先开始训练', icon: 'none' });
        return;
      }
      this.addExerciseToSession(chosen);
      return;
    }

    // 从其他页面点 orb 创建 session 后, globalData 已更新; 同步到本页
    this._syncRunningSessionFromGlobal();

    // 从后台切回来 → 一定要重新拉一次。
    // 修复前这里被 `if (this.data._dataLoaded) return` 直接挡掉, 而那个标记在 onLoad
    // 里就被置成了 true, 于是切后台回来既不刷新、又被 _syncRunningSessionFromGlobal
    // 清空 UI → 一片空白。
    if (this._wasHidden) {
      this._wasHidden = false;
      this._bootstrap();
      return;
    }

    if (this._dataLoaded) return;

    // 首次进入且还没加载完 → 继续走同一条加载路径
    this._bootstrap();
  },

  onUnload() {
    this._unloaded = true;
    // timer 句柄在实例属性上, 直接清; 不再走 setData
    this._stopTimers();
    // 重排动画的收尾定时器也清掉, 避免卸载后回调还在跑
    this._cancelReorderAnim();
    // 定时器也要清 —— 原来这个 setTimeout 没清:
    //   · onDayTap 的 400ms 脉冲清除 → 页面卸载后还在 setData
    if (this._pulseTimer) { clearTimeout(this._pulseTimer); this._pulseTimer = null; }
    // 背景演示视频: 页面卸载 → 停播并销毁
    this._clearBgVideo();
  },

  // No-op: 给 .picker-overlay 的 catchtouchmove 用 ——
  // 光有 catchtap 拦不住 touchmove, 在弹层上滑动会带动背景页面滚动(滚动穿透)。
  noop() {},

  async _loadData() {
    wx.showLoading({ title: 'LOADING...', mask: true });

    // 修复: 用 allSettled 避免单个接口失败导致整个流程中断.
    // (比如某个接口 401/403, 之前 Promise.all 会立刻 throw,
    //  runningSession / exerciseGroups / recentSessions 全部丢失, 页面停在初始状态.)
    const results = await Promise.allSettled([
      api.callCloud('session.getRunning'),
      api.callCloud('session.list', { page: 1, pageSize: 5 }),
      api.callCloud('session.monthlyStats'),
    ]);

    const runRes = results[0].status === 'fulfilled' ? results[0].value : null;
    const recentRes = results[1].status === 'fulfilled' ? results[1].value : null;
    const monthRes = results[2].status === 'fulfilled' ? results[2].value : null;

    // 请求期间页面可能已卸载（切 tab 走 reLaunch 会销毁页面实例）。
    // 此时若继续往下走, _startTimer 会重新挂上定时器而 onUnload 已经清过一次 → 泄漏。
    if (this._unloaded) return;

    try {
      if (runRes && runRes.result && runRes.result.session) {
        const session = runRes.result.session;
        const sessionId = session._id || session.id;
        // 回写 global —— 不回写会让 global 与 local 脱节,
        // 之后每次 onShow 的 _syncRunningSessionFromGlobal 都会误判成"外部结束 session"
        app.setRunningSession(session);
        this.setData({ runningSession: session, currentSessionId: sessionId });
        this._startTimer(session.start_time);
        // 不在这里调 _startRestTimer: rest timer 由 _loadExerciseGroups
        // 根据最新 create_time 计算, 这样切 tab / 切后台回来后
        // timer 仍能反映真实休息时长
        this._loadExerciseGroups(sessionId);
      } else if (runRes) {
        // ── 请求成功, 确实没有 running session → 两边一起清空, 保持一致 ──
        app.setRunningSession(null);
        this._cancelReorderAnim();
        this.setData({ runningSession: null, currentSessionId: null, exerciseGroups: [], restTime: '--:--', deleteExerciseId: null, editingSetId: null });
        this._stopTimers();
        this._syncBgVideo();   // 没有训练 → 背景视频停掉(纯色背景)
      } else {
        // ★★★ 请求**失败**(401/网络错误) —— 绝不能清空!
        //   2026-11-04 修复: 原来"失败"和"没有 session"都走 else 分支,
        //   于是切后台回来只要 getRunning 恰好失败, 就把 runningSession 和
        //   exerciseGroups 全清掉 → 页面变成初始化状态, 训练动作全没了。
        //   失败时保留现有 UI, 等重试成功再更新。
        console.warn('[index] session.getRunning failed, keep current UI (不当作"没有 session")');
      }

      if (recentRes && recentRes.result && recentRes.result.sessions) {
        const sessions = recentRes.result.sessions.map(s => {
          const d = new Date(s.start_time);
          const dateStr = `${d.getMonth()+1}/${d.getDate()}`;
          const secs = Number(s.duration) || 0;
          // 不足 1 分钟原来显示 "0 MIN", 看着像没数据
          const mins = Math.floor(secs / 60);
          const durationStr = secs < 60 ? '<1 MIN' : `${mins} MIN`;
          return { ...s, dateStr, durationStr };
        });
        this.setData({ recentSessions: sessions });
      }

      // Bento: 月度数据 (todayProgress, yesterdayProgress, monthlyVolume, todayVolume, yesterdayVolume)
      if (monthRes && monthRes.result && monthRes.result.success) {
        this._applyMonthlyStats(monthRes.result);
      }

      // 即使上面某个接口失败, history 也独立加载 (不再被前面 reject 阻断)
      this._loadHistorySessions();
    } catch (err) {
      console.error('_loadData failed:', err);
    } finally {
      wx.hideLoading();
    }
  },

  async _loadMonthlyStats() {
    try {
      const res = await api.callCloud('session.monthlyStats');
      if (res.result && res.result.success) this._applyMonthlyStats(res.result);
    } catch (err) {
      // 失败只记日志 —— 绝不能把异常抛给调用方(原来这里会变成 unhandled rejection)
      console.warn('[index] _loadMonthlyStats failed:', err);
    }
  },

  _applyMonthlyStats(stats) {
    const todayVol = stats.todayVolume || 0;
    const yesterdayVol = stats.yesterdayVolume || 0;
    const monthlyKg = stats.totalKg || 0;
    this.setData({
      todayProgress: stats.todayProgress || 0,
      yesterdayProgress: stats.yesterdayProgress || 0,
      // 卡路里 v1: 用后端给的真实值(按 session.calories 聚合),
      // 不再从体积反推 —— 计时/距离动作的卡路里不在体积里。
      todayCaloriesStr: formatCalories(stats.todayCalories || 0),
      yesterdayCaloriesStr: formatCalories(stats.yesterdayCalories || 0),
      monthlyCaloriesStr: formatCalories(stats.monthlyCalories || 0),
      todayVolume: todayVol,
      yesterdayVolume: yesterdayVol,
    });
  },

  async _loadExerciseGroups(sessionId) {
    // 请求序号守卫 —— 5 个调用点(切后台/外部建 session/弹框保存/加动作/库页选择)
    // 可能并发, 旧响应后到会覆盖新数据(刚加的动作从列表里消失)。
    const reqId = (this._groupsReqId || 0) + 1;
    this._groupsReqId = reqId;
    let res;
    try {
      res = await api.callCloud('exercise.list', { session_id: sessionId });
    } catch (err) {
      // 请求失败 → 保留现有 groups, 不清空(训练动作不能因为一次失败就没了)
      console.warn('[index] _loadExerciseGroups failed:', err);
      return;
    }
    if (reqId !== this._groupsReqId) return;      // 已有更新的请求, 丢弃这次响应
    if (this._unloaded) return;
    if (res.result && res.result.success) {
      if (this._exerciseOrderSessionId !== sessionId) {
        this._exerciseOrderSessionId = sessionId;
        this._exerciseOrder = null;
      }
      const map = {};
      for (const ex of res.result.exercises || []) {
        if (!map[ex.exercise_id]) {
          map[ex.exercise_id] = { ...ex, sets: [], totalVolume: 0, _latestTime: 0, _latestId: 0, _latestSetId: 0 };
        }
        const t = ex.create_time ? new Date(ex.create_time).getTime() : 0;
        if (t > map[ex.exercise_id]._latestTime) {
          map[ex.exercise_id]._latestTime = t;
        }
        if (ex.id != null && ex.id > map[ex.exercise_id]._latestId) {
          map[ex.exercise_id]._latestId = ex.id;
        }
        // 计时类/距离类动作: weight=0 且 reps=0, 只有 duration_sec / distance_km
        // —— 必须放行, 否则平板支撑、跑步这类记录会整组不显示。
        const isDurationSet = Number(ex.duration_sec) > 0;
        const isDistanceSet = Number(ex.distance_km) > 0;
        if (ex.weight > 0 || ex.reps > 0 || isDurationSet || isDistanceSet) {
          if (ex.id != null && ex.id > map[ex.exercise_id]._latestSetId) {
            map[ex.exercise_id]._latestSetId = ex.id;
          }
          const vol = setVolume(ex);
          map[ex.exercise_id].sets.push({
            id: ex.id,
            weight: ex.weight,
            weight_unit: ex.weight_unit,
            // 该 set 记录的重量(kg, 已换算):
            //   次数类 → 举起的重量
            //   计时/距离类 → 额外负重(手握哑铃 / 背负重物) → 卡路里按等效体重折算
            weightKg: toKg(ex.weight, ex.weight_unit),
            reps: ex.reps,
            duration_sec: isDurationSet ? Number(ex.duration_sec) : 0,
            distance_km: isDistanceSet ? Number(ex.distance_km) : 0,
            // 计量方式 —— 卡路里按这个分档算(见 utils/calories.js)
            countMode: ex.count_mode || 'weight_reps',
            volumeKg: rowVolumeKg(ex),
            // 卡路里 v3-met: 动作库的 MET 与单次动作耗时。
            // 来源: exercise.list 把 exercises_library 的 met / sec_per_rep JOIN 出来了
            //       (字段名就是库里的列名, 所以是下划线)。
            // ⚠️ 迁移(docs/db_migration_exercises_met_20261212.sql)没执行时, 这两列不存在
            //    → 后端探测不到, 返回 NULL → 这里传 null → 算法自动走兜底档
            //    (MET 5.0 / 3 秒/次), 结果照样非 0, 不报错。
            // 带过来是为了: 训练中的实时卡路里与训练结束时后端落库的值**用同一个 MET**,
            // 否则回填完会出现"结束瞬间数字跳一次"。
            met: ex.met != null ? Number(ex.met) : null,
            sec_per_rep: ex.sec_per_rep != null ? Number(ex.sec_per_rep) : null,
          });
          map[ex.exercise_id].totalVolume += vol;
        }
      }
      const userWeight = app.globalData.userWeight || 60;
      const groups = Object.values(map).map((g) => {
        // 剔除下划线开头的内部字段(_latestTime/_latestId/_latestSetId) ——
        // 它们只是构造过程中的中间量, 留在 setData 载荷里纯属浪费(每个动作一份)。
        const { _latestTime, _latestId, _latestSetId, ...rest } = g;
        return {
          ...rest,
          countMode: g.count_mode || 'weight_reps',
          totalVolume: Math.round(g.totalVolume),
          // 卡路里 v1: 按组的计量方式算, 不再是整个 session 一个公式
          totalCalories: calcSetsCalories(g.sets, userWeight),
          latestTime: _latestTime || 0,  // 该组最后一次 set 的 create_time 戳
          latestId: _latestId,
          latestSetId: _latestSetId,
        };
      });
      const latestSetId = groups.reduce((latest, group) => Math.max(latest, group.latestSetId || 0), 0);
      groups.forEach(group => {
        group.isLatestAdded = latestSetId > 0 && group.latestSetId === latestSetId;
      });
      const existingOrder = this._exerciseOrder || [];
      const addedExerciseId = this._pendingAddedExerciseId;
      if (addedExerciseId != null) {
        this._exerciseOrder = [
          Number(addedExerciseId),
          ...existingOrder.filter(id => Number(id) !== Number(addedExerciseId)),
        ];
        this._pendingAddedExerciseId = null;
      } else if (!this._exerciseOrder) {
        // Fresh page load (e.g. custom-tabbar 用 wx.reLaunch 切 tab 时 Page 实例被销毁,
        // _exerciseOrder 被清空). 此时不能直接用 groups.map(...) — 因为 API 返回顺序是
        // create_time ASC, Object.values(map) 顺序 = 首次出现的顺序 = 最早的动作在前.
        // groups[0] 一旦不是最新动作, 配合下面 groups[0].isLatestAdded = true,
        // "最新动作" 高亮就会同时打在两个 group 上 (forEach 标的最新 set + groups[0]).
        // 用 latestTime DESC 兜底, 保证 groups[0] === 最新动作.
        this._exerciseOrder = groups
          .slice()
          .sort((a, b) => b.latestTime - a.latestTime)
          .map(g => g.exercise_id);
      }
      const orderIndex = new Map(this._exerciseOrder.map((id, index) => [Number(id), index]));
      groups.sort((a, b) => {
        const aIndex = orderIndex.has(Number(a.exercise_id)) ? orderIndex.get(Number(a.exercise_id)) : Number.MAX_SAFE_INTEGER;
        const bIndex = orderIndex.has(Number(b.exercise_id)) ? orderIndex.get(Number(b.exercise_id)) : Number.MAX_SAFE_INTEGER;
        return aIndex - bIndex;
      });
      if (groups.length > 0) groups[0].isLatestAdded = true;
      // 全局 totalVolume 从各 group.totalVolume 求和 (避免重复 reduce 算 set 体积)
      const volume = groups.reduce((sum, g) => sum + g.totalVolume, 0);
      // 卡路里 v1: 各组按自己的计量方式算完再求和
      const totalCal = groups.reduce((sum, g) => sum + (g.totalCalories || 0), 0);
      const payload = {
        exerciseCount: groups.length,
        totalVolume: volume,
        totalCaloriesStr: formatCalories(totalCal),
      };
      // 删除模式指向的动作如果整张卡片都消失了(最后一条记录被删) → 自动退出删除模式,
      // 不留下残留的 deleteExerciseId/遮罩状态(幂等: 已是 null 时不动)
      if (this.data.deleteExerciseId != null
        && !groups.some((g) => Number(g.exercise_id) === Number(this.data.deleteExerciseId))) {
        payload.deleteExerciseId = null;
      }

      // ── 重排平滑上移动画(FLIP) ──────────────────────────────────
      // 只有"刚新增了记录/动作, 导致 _exerciseOrder 重新 prepend 了某个模块"且页面已有旧列表
      // 才可能发生重排位移; 其它刷新(行内编辑保存、切后台回来等)不白播动画。
      // 具体算不算位移(顺序是否变化/顺序没变)由 reorderAnim.computePlan 判断。
      const oldGroups = this.data.exerciseGroups || [];
      let reorderStarted = false;
      if (addedExerciseId != null && oldGroups.length > 0) {
        let baseGroups = oldGroups;
        if (reorderAnim.hasStyles(baseGroups)) {
          // 上一轮动画还没收尾 → 先落回最终位置并等一帧, 避免测到被 transform 偏移的 rect
          this._cancelReorderAnim();
          baseGroups = reorderAnim.clearStyles(baseGroups);
          await new Promise((resolve) => this.setData({ exerciseGroups: baseGroups }, resolve));
          await this._nextFrame();
          baseGroups = this.data.exerciseGroups || baseGroups;
        }
        const sameLoad = () => reqId === this._groupsReqId
          && !this._unloaded
          && this.data.runningSession
          && this.data.currentSessionId === sessionId
          && this.data.exerciseGroups === baseGroups;
        if (!sameLoad()) return;
        const geo = await this._measureExerciseReorderGeometry();
        if (!sameLoad()) return;
        if (geo) {
          // 行高优先取"本次发生位移的那张卡"(刚点了 + 的动作卡)自己的 .ec-set-item 实测值,
          // 取不到再退回全页 .ec-set-item 的中位数。
          const targetIndex = baseGroups.findIndex((g) => g && Number(g.exercise_id) === Number(addedExerciseId));
          const targetSetItems = targetIndex >= 0 && Array.isArray(geo.setItemsByTrack)
            ? geo.setItemsByTrack[targetIndex]
            : null;
          const grid = geo.gridMetrics || {};
          const win = getWindowMetrics();
          const plan = reorderAnim.computePlan({
            oldGroups: baseGroups,
            newGroups: groups,
            oldRects: geo.tracks,
            rowHeight: reorderAnim.pickRowHeight(geo.setItems, targetSetItems),
            windowWidth: win && win.windowWidth ? win.windowWidth : 0,
            // 网格行距/列数同样优先用 DOM 实测, 量不到由 reorder-anim 用与 index.wxss 对账过的常量兜底
            gridGap: grid.gridGap > 0 ? grid.gridGap : undefined,
            gridColumns: grid.gridColumns > 0 ? grid.gridColumns : undefined,
          });
          if (plan.animate) {
            this._startReorderAnim(plan, groups, payload);
            reorderStarted = true;
          }
        }
      }
      if (!reorderStarted) {
        this._cancelReorderAnim();
        this.setData({ exerciseGroups: groups, ...payload });
      }
      // 动作数变了 → 重新判断"能不能播背景视频"(只有恰好 1 个动作时才播)
      this._syncBgVideo();
      // 用最新一条 set 的 create_time 作为休息时间起点.
      // 这样: 切 tab / 切后台回来后, timer 仍能从 create_time 正确计时.
      // 没有 sets 时, _updateRestTimer 内部回退到 session.start_time.
      const latestSetTime = groups.reduce((m, g) => Math.max(m, g.latestTime || 0), 0);
      this._updateRestTimer(latestSetTime);
    }
  },

  // ══════════════════════════════════════════════════════════
  //  动作模块重排平滑上移动画(FLIP) —— 纯计算/状态机在 utils/reorder-anim.js
  //    第一帧: 新顺序 + 反向 transform 偏移(transition:none) → 视觉上仍在旧位置
  //    下一帧: 改成 translate3d(0,0,0) + transition → 真实 CSS 过渡到新位置
  //    过渡结束: 清掉所有 reorderStyle(不留 transform/transition/z-index)
  // ══════════════════════════════════════════════════════════

  /** 等下一帧(优先 wx.nextTick; 不可用时退到 0ms 任务, 仅作为下一帧调度, 不用于伪造动画) */
  _nextFrame() {
    return new Promise((resolve) => {
      let done = false;
      const fire = () => { if (!done) { done = true; resolve(); } };
      try {
        if (typeof wx !== 'undefined' && typeof wx.nextTick === 'function') {
          wx.nextTick(fire);
          return;
        }
      } catch (e) { /* fall through */ }
      setTimeout(fire, 0);
    });
  },

  /** 量重排前各模块 rect + 每条记录行高 */
  _measureExerciseReorderGeometry() {
    return new Promise((resolve) => {
      if (typeof wx === 'undefined' || typeof wx.createSelectorQuery !== 'function') {
        resolve(null);
        return;
      }
      try {
        const query = wx.createSelectorQuery().in(this);
        query.selectAll('.exercise-card-track').boundingClientRect();
        query.selectAll('.ec-set-item').boundingClientRect();
        query.exec((res) => {
          if (!Array.isArray(res)) { resolve(null); return; }
          const tracks = Array.isArray(res[0]) ? res[0] : [];
          const setItems = Array.isArray(res[1]) ? res[1] : [];
          // 扁平 rect → 按卡片分组(目标卡行高优先取自己那一组), 并实测网格列数/行距
          const setItemsByTrack = reorderAnim.groupSetItemsByTracks(tracks, setItems);
          const gridMetrics = reorderAnim.measureGridMetrics(setItemsByTrack);
          resolve({
            tracks,
            setItems,
            setItemsByTrack,
            gridMetrics,
          });
        });
      } catch (err) {
        console.warn('[index] measure reorder geometry failed:', err);
        resolve(null);
      }
    });
  },

  _isReorderAnimLive(token) {
    return !this._unloaded && reorderAnim.isCurrent(this._reorderAnimState, token);
  },

  _cancelReorderAnim() {
    if (this._reorderAnimTimer) {
      clearTimeout(this._reorderAnimTimer);
      this._reorderAnimTimer = null;
    }
    this._reorderAnimState = reorderAnim.cancel(this._reorderAnimState);
    // 取消本身就把卡片上的行内样式清干净(数据层 + 视图层) ——
    // 不能依赖调用方顺手 setData(exerciseGroups), 否则将来新增一个只 cancel 不 setData
    // 的调用点, 卡片会被永久留在偏移位置。
    this._clearReorderStylesInData();
  },

  _finishReorderAnim(token) {
    if (token !== undefined && !this._isReorderAnimLive(token)) {
      if (this._unloaded) this._clearReorderStylesInData();
      return;
    }
    if (this._reorderAnimTimer) { clearTimeout(this._reorderAnimTimer); this._reorderAnimTimer = null; }
    this._reorderAnimState = reorderAnim.finish(this._reorderAnimState);
    this._clearReorderStylesInData();
  },

  _clearReorderStylesInData() {
    const current = (this.data && this.data.exerciseGroups) || [];
    if (!reorderAnim.hasStyles(current)) return false;
    const cleared = reorderAnim.clearStyles(current);
    if (this._unloaded) this.data.exerciseGroups = cleared;  // 卸载后只清数据层, 不再 setData
    else this.setData({ exerciseGroups: cleared });
    return true;
  },

  _startReorderAnim(plan, groups, payload) {
    if (this._reorderAnimTimer) {
      clearTimeout(this._reorderAnimTimer);
      this._reorderAnimTimer = null;
    }
    const state = reorderAnim.start(this._reorderAnimState, plan);
    this._reorderAnimState = state;
    const token = state.token;
    const durationMs = state.durationMs || plan.durationMs;
    const initialGroups = reorderAnim.applyInitialStyles(groups, plan);
    this.setData({ ...payload, exerciseGroups: initialGroups }, () => {
      if (!this._isReorderAnimLive(token)) return;
      this._nextFrame().then(() => {
        if (!this._isReorderAnimLive(token)) return;
        this._reorderAnimState = reorderAnim.markRunning(this._reorderAnimState);
        const settleGroups = reorderAnim.applySettleStyles(this.data.exerciseGroups || [], plan);
        this.setData({ exerciseGroups: settleGroups }, () => {
          if (!this._isReorderAnimLive(token)) return;
          this._reorderAnimTimer = setTimeout(() => {
            this._reorderAnimTimer = null;
            if (!this._isReorderAnimLive(token)) return;
            this._finishReorderAnim(token);
          }, durationMs + reorderAnim.CLEANUP_BUFFER_MS);
        });
      });
    });
  },

  _startTimer(startTime) {
    if (this._timer) clearInterval(this._timer);
    const startMs = new Date(startTime).getTime();
    this._sessionStartMs = startMs;
    const update = () => {
      const diff = Math.floor((Date.now() - startMs) / 1000);
      const h = Math.floor(diff / 3600);
      const m = Math.floor((diff % 3600) / 60);
      const s = diff % 60;
      this.setData({
        elapsedTime: `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`,
      });
    };
    update();
    // timer 句柄存实例属性而不是 data: 它不参与渲染,
    // 放 data 里每次读写都要跨逻辑层→视图层序列化, 纯属浪费
    this._timer = setInterval(update, 500);
  },

  _updateRestTimer(latestTime) {
    // 决定休息计时起点:
    //   1. latestTime > 0 -> 最新一条 set 的 create_time (DB 写入时间)
    //   2. 否则          -> 当前 session 的 start_time
    //   3. 否则          -> 当前时间 (兜底)
    // 关键: 不再用 Date.now(), 否则切 tab / 切后台回来后 timer 会被重置.
    let startMs = 0;
    if (latestTime && latestTime > 0) {
      startMs = latestTime;
    } else if (this.data.runningSession && this.data.runningSession.start_time) {
      startMs = new Date(this.data.runningSession.start_time).getTime();
    } else {
      startMs = Date.now();
    }

    // 起点没变 + timer 已在跑 -> 跳过, 避免无谓重置
    if (this._restTimer && this._restStartMs === startMs) return;

    if (this._restTimer) clearInterval(this._restTimer);
    this._restStartMs = startMs;
    const update = () => {
      const diff = Math.floor((Date.now() - startMs) / 1000);
      if (diff < 0) return;  // 时钟回拨保护
      const m = Math.floor(diff / 60);
      const s = diff % 60;
      this.setData({
        restTime: `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`,
      });
    };
    update();
    this._restTimer = setInterval(update, 500);
  },

  _stopTimers() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
    if (this._restTimer) { clearInterval(this._restTimer); this._restTimer = null; }
  },

  // i18n 取值: data.t 在 onLoad 注入, 语言切换后由 app 统一刷新
  _t(key, fallback) {
    const dict = this.data.t || {};
    return dict[key] || fallback || key;
  },

  // ---- Date picker helpers ----
  _monthName(idx) {
    const isZh = (this.data.locale || 'zh') === 'zh';
    return isZh ? MONTH_NAMES_ZH[idx] : MONTH_NAMES_EN[idx];
  },

  _formatDisplayDate(iso) {
    const d = new Date(iso + 'T00:00:00');
    const isZh = (this.data.locale || 'zh') === 'zh';
    if (isZh) {
      return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    }
    return `${MONTH_NAMES_EN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  },

  _getPickerYearLabel(year, month) {
    const isZh = (this.data.locale || 'zh') === 'zh';
    if (isZh) {
      return `${year}年${month + 1}月`;
    }
    return `${MONTH_NAMES_EN[month]} ${year}`;
  },

  _getCalendarDays(year, month) {
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const days = [];
    // k 是唯一 key —— 原来用 wx:key="index", 但 wx:for-item 里根本没有 index 字段
    // (wx:for-item 改名后 index 不再自动注入), key 恒为 undefined → 微信告警。
    for (let i = 0; i < firstDay; i++) days.push({ empty: true, k: `e${i}` });
    const today = localYmd(new Date());
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = localYmd(new Date(year, month, i));
      days.push({
        day: i,
        k: `d${i}`,
        empty: false,
        isSelected: dateStr === this.data.historyDate,
        isToday: dateStr === today,
      });
    }
    return days;
  },

  openDatePicker() {
    const { pickerYear, pickerMonth } = this.data;
    this.setData({
      showDatePicker: true,
      pickerDays: this._getCalendarDays(pickerYear, pickerMonth),
      pickerYearLabel: this._getPickerYearLabel(pickerYear, pickerMonth),
    });
  },

  closeDatePicker() {
    this.setData({ showDatePicker: false });
    // ★ 恢复迷你日历的数据结构。
    //   之前两个组件共用 calendarDays 这个 key, 但结构完全不同:
    //     迷你日历   需要 item.worked / item.today / item.dateStr
    //     日期选择器 需要 item.empty / item.isSelected / item.isToday
    //   打开一次选择器就把 calendarDays 换成了选择器结构 →
    //   迷你日历的"练过"圆点全消失, 而且 onDayTap 因为 !dayObj.worked 直接 return → 点不动。
    this._buildCalendarDays();
  },

  // No-op: 仅用于让 .picker-modal 上的 catchtap 注册成功,
  // 阻止内部点击事件穿透到 overlay 的 bindtap="closeDatePicker"
  onPickerModalTap() {},


  prevMonth() {
    let { pickerYear, pickerMonth } = this.data;
    if (pickerMonth === 0) { pickerMonth = 11; pickerYear -= 1; }
    else pickerMonth -= 1;
    this.setData({
      pickerYear,
      pickerMonth,
      pickerDays: this._getCalendarDays(pickerYear, pickerMonth),
      pickerYearLabel: this._getPickerYearLabel(pickerYear, pickerMonth),
    });
  },

  nextMonth() {
    let { pickerYear, pickerMonth } = this.data;
    if (pickerMonth === 11) { pickerMonth = 0; pickerYear += 1; }
    else pickerMonth += 1;
    this.setData({
      pickerYear,
      pickerMonth,
      pickerDays: this._getCalendarDays(pickerYear, pickerMonth),
      pickerYearLabel: this._getPickerYearLabel(pickerYear, pickerMonth),
    });
  },

  selectDay(e) {
    const day = e.currentTarget.dataset.day;
    if (!day) return;
    const { pickerYear, pickerMonth } = this.data;
    const d = new Date(pickerYear, pickerMonth, day);
    const iso = localYmd(d);
    this.setData({
      historyDate: iso,
      displayDate: this._formatDisplayDate(iso),
      showDatePicker: false,
      pickerDays: this._getCalendarDays(pickerYear, pickerMonth),
    });
    this._loadHistorySessions();
  },

  goToToday() {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth();
    const iso = localYmd(today);
    this.setData({
      historyDate: iso,
      displayDate: this._formatDisplayDate(iso),
      showDatePicker: false,
      pickerYear: year,
      pickerMonth: month,
      pickerYearLabel: this._getPickerYearLabel(year, month),
      pickerDays: this._getCalendarDays(year, month),
    });
    this._loadHistorySessions();
  },

  _initCalendar() {
    const { calendarYear, calendarMonth } = this.data;
    const calMonthLabelEN = `${MONTH_NAMES_EN[calendarMonth]} ${calendarYear}`;
    const calMonthLabelZH = `${calendarYear}年${MONTH_NAMES_ZH[calendarMonth]}`;
    this.setData({ calMonthLabelEN, calMonthLabelZH });
    // 日历格子是纯本地计算, 随时可画; 但"哪天练过"的圆点要调接口,
    // 必须等鉴权就绪 —— 否则冷启动未登录时会发一个注定 401 的请求.
    if (app.globalData.openid) this._loadCalendarMonth(calendarYear, calendarMonth);
    this._buildCalendarDays();
  },

  async _loadCalendarMonth(year, month) {
    // 请求序号守卫 —— 快速翻月时, 先发的请求后到会把圆点换成别的月份
    const reqId = (this._calReqId || 0) + 1;
    this._calReqId = reqId;
    try {
      const res = await api.callCloud('stats.monthDates', { year, month: month + 1 });
      if (reqId !== this._calReqId) return;
      if (this._unloaded) return;
      if (res.result && res.result.dates && Array.isArray(res.result.dates)) {
        this.setData({ calendarWorkedDays: res.result.dates });
        this._buildCalendarDays();
      }
    } catch (err) {
      // 静默失败: 日历圆点只是锦上添花, 不该让整页报错
      console.warn('[index] _loadCalendarMonth failed:', err);
    }
  },

  _buildCalendarDays() {
    const { calendarYear, calendarMonth, calendarWorkedDays } = this.data;
    const firstDay = new Date(calendarYear, calendarMonth, 1).getDay();
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const today = new Date();
    const todayY = today.getFullYear();
    const todayM = today.getMonth();
    const todayD = today.getDate();
    const days = [];
    // Add empty cells for days before month starts (week starts Monday)
    const startOffset = firstDay === 0 ? 6 : firstDay - 1;
    for (let i = 0; i < startOffset; i++) days.push({ empty: true });
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      days.push({
        day: i,
        dateStr,
        empty: false,
        worked: calendarWorkedDays.includes(dateStr),
        today: i === todayD && calendarMonth === todayM && calendarYear === todayY,
      });
    }
    this.setData({ calendarDays: days });
  },

  _prevMonth() {
    let { calendarYear, calendarMonth } = this.data;
    if (calendarMonth === 0) { calendarMonth = 11; calendarYear -= 1; }
    else calendarMonth -= 1;
    this.setData({
      calendarYear,
      calendarMonth,
      calMonthLabelEN: `${MONTH_NAMES_EN[calendarMonth]} ${calendarYear}`,
      calMonthLabelZH: `${calendarYear}年${MONTH_NAMES_ZH[calendarMonth]}`,
    });
    if (app.globalData.openid) this._loadCalendarMonth(calendarYear, calendarMonth);
    this._buildCalendarDays();
  },

  _nextMonth() {
    let { calendarYear, calendarMonth } = this.data;
    if (calendarMonth === 11) { calendarMonth = 0; calendarYear += 1; }
    else calendarMonth += 1;
    this.setData({
      calendarYear,
      calendarMonth,
      calMonthLabelEN: `${MONTH_NAMES_EN[calendarMonth]} ${calendarYear}`,
      calMonthLabelZH: `${calendarYear}年${MONTH_NAMES_ZH[calendarMonth]}`,
    });
    if (app.globalData.openid) this._loadCalendarMonth(calendarYear, calendarMonth);
    this._buildCalendarDays();
  },

  onDayTap(e) {
    const dayObj = e.currentTarget.dataset.day;
    if (!dayObj || dayObj.empty) return;
    if (!dayObj.worked) return;
    const iso = dayObj.dateStr;
    this.setData({
      historyDate: iso,
      displayDate: this._formatDisplayDate(iso),
      tappedDayDateStr: iso,  // 触发脉冲动画
    });
    this._loadHistorySessions();
    // 400ms 后清掉, 让动画可以再次触发
    if (this._pulseTimer) clearTimeout(this._pulseTimer);
    this._pulseTimer = setTimeout(() => {
      this._pulseTimer = null;
      if (this._unloaded) return;
      this.setData({ tappedDayDateStr: '' });
    }, 400);
  },

  async _loadHistorySessions() {
    const { historyDate } = this.data;
    if (!historyDate) return;
    // 请求序号守卫 —— 快速切日期时, 旧日期的响应后到会把列表覆盖成别的日期
    const reqId = (this._historyReqId || 0) + 1;
    this._historyReqId = reqId;
    try {
      // Fetch sessions for the given date
      const res = await api.callCloud('session.list', { date: historyDate });
      if (reqId !== this._historyReqId) return;  // 已有更新的请求
      if (this._unloaded) return;
      if (res.result && res.result.sessions) {
        const sessions = res.result.sessions.map(s => {
          const d = new Date(s.start_time);
          const timeStr = d.toLocaleTimeString(this.data.locale === 'zh' ? 'zh-CN' : 'en-US', { hour: '2-digit', minute: '2-digit' });
          const secs = Number(s.duration) || 0;
          // 不足 1 分钟的训练原来显示 "0 MIN" / "0分钟" —— 看起来像没数据
          const mins = Math.floor(secs / 60);
          const durationStr = this.data.locale === 'zh'
            ? (secs < 60 ? '不足1分钟' : `${mins}分钟`)
            : (secs < 60 ? '<1 MIN' : `${mins} MIN`);
          return { ...s, timeStr, durationStr };
        });
        this.setData({ historySessions: sessions });
      } else {
        this.setData({ historySessions: [] });
      }
    } catch (err) {
      // 请求失败 ≠ 那天没有训练 → 保留现有列表, 不清空
      console.warn('[index] _loadHistorySessions failed:', err);
    }
  },

  // ---- Workout controls ----
  async startWorkout() {
    const session = await app.ensureRunningSession();
    if (!session) return;
    const sessionId = session._id || session.id;
    this._cancelReorderAnim();
    this.setData({ runningSession: session, currentSessionId: sessionId, exerciseGroups: [], exerciseCount: 0, totalVolume: 0, totalCaloriesStr: '0' });
    this._syncBgVideo();   // 刚开始训练还没有动作 → 纯色背景
    this._startTimer(session.start_time || new Date().toISOString());
    // 没有 sets: 用 session.start_time 作为休息时间起点 (兜底)
    this._updateRestTimer(0);
  },

  // 从其他页面 (library/profile/stats) 点 orb 创建 session 后, globalData.runningSession 已更新,
  // onShow 时同步到本页, 避免 reload 整个 _loadData
  _syncRunningSessionFromGlobal() {
    const g = app.globalData.runningSession;
    const l = this.data.runningSession;
    const gId = g ? (g._id || g.id) : null;
    const lId = l ? (l._id || l.id) : null;
    if (gId === lId) return;

    if (gId) {
      // global 有 session 且与本地不同 → global 是权威来源(其他页面刚创建/切换过)
      this._cancelReorderAnim();
      this.setData({ runningSession: g, currentSessionId: gId, exerciseGroups: [], exerciseCount: 0, totalVolume: 0, totalCaloriesStr: '0', deleteExerciseId: null, editingSetId: null });
      this._syncBgVideo();   // 恢复训练中 → 重新判断背景视频
      if (g.start_time) this._startTimer(g.start_time);
      this._loadExerciseGroups(gId);  // rest timer 由 _loadExerciseGroups 基于最新 create_time 设置
      return;
    }

    if (lId) {
      // global 空、本地有 → 绝不能当成"session 被外部结束"而清空 UI。
      // 这正是切后台回来变空白的根因: _loadData 以前从不回写 global,
      // 导致每次 onShow 都判定"global 空 / local 有" = 外部结束, 于是清空并停表。
      // 正确处理: 把本地状态回写 global, 让两边重新一致。
      app.setRunningSession(l);
    }
  },

  async requestStopWorkout() {
    this.setData({ showEndConfirm: true });
  },

  onEndConfirmCancel() {
    this.setData({ showEndConfirm: false });
  },

  async stopWorkout() {
    // 防重复提交 —— 原来没有这个守卫, 在"结束训练"确认弹窗上快速双击"确认":
    // 第二次调用时 sessionId 已经是 null → 后端抛"缺少 sessionId" →
    // 用户明明已经成功结束训练,却又看到一个"结束失败"的提示。
    if (this._finishing) return;
    this._finishing = true;
    this.setData({ showEndConfirm: false });
    const sessionId = this.data.currentSessionId || (this.data.runningSession ? (this.data.runningSession._id || this.data.runningSession.id) : null);
    const locale = app.globalData.language || 'zh';
    wx.showLoading({ title: locale === 'zh' ? '结束中...' : 'ENDING...', mask: true });
    // Gather summary data first
    const totalVolume = this.data.totalVolume;
    const exerciseCount = this.data.exerciseCount;
    let elapsedMs = 0;
    if (this.data.runningSession && this.data.runningSession.start_time) {
      elapsedMs = Date.now() - new Date(this.data.runningSession.start_time).getTime();
    }

    // try/finally: finish 失败时也必须解除 mask, 否则页面被全屏遮罩锁死
    let r = null;
    try {
      r = await api.callCloud('session.finish', { session_id: sessionId });
    } catch (err) {
      console.error('[index] stopWorkout failed:', err);
      wx.showToast({ title: this._t('FINISH_FAILED') || 'Failed', icon: 'none' });
      return;
    } finally {
      wx.hideLoading();
      this._finishing = false;
    }

    if (r.result && r.result.success) {
      app.setRunningSession(null);  // 关键: 清掉全局, 否则后续 orb tap 会拿到过期数据
      this._stopTimers();
      this._cancelReorderAnim();
      // 结束训练时如果恰好还在重排动画里, 先把临时动画样式清掉再传给总结弹框
      if (reorderAnim.hasStyles(this.data.exerciseGroups || [])) {
        this.setData({ exerciseGroups: reorderAnim.clearStyles(this.data.exerciseGroups || []) });
      }
      // Show workout summary modal
      // ⚠️ session.duration 的语义是**秒**(后端 TIMESTAMPDIFF(SECOND, ...)),
      //    而 workout-summary-modal 内部也是按秒换算成分钟 —— 这里传秒, 别传毫秒。
      this.setData({
        showWorkoutSummary: true,
        workoutSummarySession: {
          ...this.data.runningSession,
          duration: Math.max(0, Math.round(elapsedMs / 1000)),
          totalVolume,
          exerciseCount,
          exercises: this.data.exerciseGroups,
          calories: r.result.calories || 0,
        },
        // 只传一份 —— 原来同一个 exerciseGroups 数组同时塞进
        // workoutSummarySession.exercises 和 workoutSummaryExercises, 载荷翻倍。
        // 总结弹框自己从 session.exercises 取数据, 不需要第二个副本。
        runningSession: null,
        currentSessionId: null,
        exerciseGroups: [],
        exerciseCount: 0,
        totalCaloriesStr: '0',
        totalVolume: 0,
        elapsedTime: '00:00:00',
        restTime: '--:--',
        deleteExerciseId: null,
        editingSetId: null,
      });
      // 结束训练 → 背景视频停播并销毁(纯色背景)
      this._clearBgVideo();
      // 刷新当日训练列表 + 月度统计 (DB 已写入 end_time/duration, 但内存 historySessions 还是旧的)
      // 否则点进 session-detail-modal 会看到 '--:--' 因为 session.duration/end_time 不存在
      this._loadHistorySessions();
      this._loadMonthlyStats().catch((err) => {
        console.warn('[index] _loadMonthlyStats failed:', err);
      });
    }
  },

  goToLibrary() {
    wx.navigateTo({ url: '/pages/library/index?select=true' });
  },

  onExerciseTap(e) {
    // 删除模式下点卡片本体 = 不打开编辑弹框, 也不退出删除模式(属于模块内部点击)
    if (this.data.deleteExerciseId != null) return;
    // 行内编辑中点到卡片空白处 = 先保存这条记录, 不打开编辑弹框
    if (this.data.editingSetId != null) {
      this._flushSetEdit();
      return;
    }
    const item = e.currentTarget.dataset.item;
    if (!item) return;
    // Open edit modal for this exercise group
    this.setData({
      showEditModal: true,
      editingGroup: item,
      currentSessionId: this.data.runningSession ? (this.data.runningSession._id || this.data.runningSession.id) : null,
    });
  },

  // ══════════════════════════════════════════════════════════
  //  动作记录: 卡片上的「+」新增一条 + 行内编辑(点数值 → 输入框 → 失焦保存)
  // ══════════════════════════════════════════════════════════

  _sessionId() {
    return this.data.currentSessionId
      || (this.data.runningSession && (this.data.runningSession._id || this.data.runningSession.id))
      || null;
  },

  /** 在 exerciseGroups 里按 set id 找到 { group, set } */
  _findSet(setId) {
    const groups = this.data.exerciseGroups || [];
    for (const group of groups) {
      const set = (group.sets || []).find(s => Number(s.id) === Number(setId));
      if (set) return { group, set };
    }
    return null;
  },

  /**
   * 「+」: 给这个动作再记一条(继承上一条的数值), 不弹框。
   * ⚠️ 没有可继承的记录(该动作一条都没有)时, 不能凭空写一条全 0 的记录 ——
   *    列表按 weight/reps/时长/距离 > 0 才显示, 全 0 写进去也看不见。
   *    这种情况下退回编辑弹框, 让用户自己填。
   */
  async onAddSetTap(e) {
    const exerciseId = Number(e.currentTarget.dataset.exid);
    const sessionId = this._sessionId();
    if (!sessionId) return;
    if (this._addingSet) return;
    // 「+」是新增操作 → 若在删除模式先退出(恢复双列网格, 重排动画按正常布局量几何)
    if (this.data.deleteExerciseId != null) this._exitDeleteMode();
    // 有正在编辑的记录 → 先落库, 免得新增后的刷新把它冲掉
    await this._flushSetEdit();

    const group = (this.data.exerciseGroups || []).find(g => Number(g.exercise_id) === exerciseId);
    if (!group) return;
    const sets = group.sets || [];
    if (sets.length === 0) {
      this.setData({
        showEditModal: true,
        editingGroup: group,
        currentSessionId: sessionId,
      });
      return;
    }

    const last = sets[sets.length - 1];
    this._addingSet = true;
    try {
      await api.callCloud('exercise.add', {
        session_id: sessionId,
        exercise_id: group.exercise_id,
        name_zh: group.name_zh,
        name_en: group.name_en || null,
        image_name: group.image_name || null,
        video_name: group.video_name || null,
        weight: last.weight || 0,
        reps: last.reps || 0,
        weight_unit: last.weight_unit || 'kg',
        duration_sec: last.duration_sec > 0 ? last.duration_sec : null,
        distance_km: last.distance_km > 0 ? last.distance_km : null,
      });
      // 刚记了一条 → 它就是"当前在练的动作"
      this._pendingAddedExerciseId = group.exercise_id;
      this._markCurrentExercise(group.exercise_id);
      await this._loadExerciseGroups(sessionId);
    } catch (err) {
      console.warn('[index] onAddSetTap failed:', err);
      wx.showToast({ title: '添加失败', icon: 'none' });
    } finally {
      this._addingSet = false;
    }
  },

  // ══════════════════════════════════════════════════════════
  //  动作卡片「删除模式」: 点卡片头部垃圾桶 → 每组最右侧出现 X
  //    · 点 X 确认后删该组(exercise.delete → 重新拉列表刷新组数/卡路里)
  //    · 点模块外任意处/滚动/再点垃圾桶 → 退出并恢复按钮外观
  //    · 状态只有 deleteExerciseId 一个字段 → 天然互斥(同一时刻只有一个卡片)
  // ══════════════════════════════════════════════════════════

  /** 卡片头部「垃圾桶」按钮: 进入/退出该动作的删除模式 */
  async onDeleteModeTap(e) {
    const exerciseId = Number(e.currentTarget.dataset.exid);
    if (!Number.isFinite(exerciseId)) return;
    // 再次点击当前删除模式的按钮 → 退出(与点外面等价)
    if (this.data.deleteExerciseId != null
      && Number(this.data.deleteExerciseId) === exerciseId) {
      this._exitDeleteMode();
      return;
    }
    if (this._deleteModeBusy) return;
    this._deleteModeBusy = true;
    try {
      // 正在行内编辑某一组 → 先把草稿落库保存, 再进入删除模式, 避免输入丢失
      if (this.data.editingSetId != null) {
        await this._flushSetEdit();
      }
      // 保存/刷新期间该动作可能已被删空或训练已结束 → 不进入
      const exists = (this.data.exerciseGroups || [])
        .some(g => Number(g.exercise_id) === exerciseId);
      if (!exists) return;
      // 重排位移动画若还在跑 → 先收尾(清掉行内 transform), 再提升卡片层级
      this._cancelReorderAnim();
      // 单值字段: 直接覆盖 → 进入另一个卡片的删除模式时前一个自动退出
      this.setData({ deleteExerciseId: exerciseId });
    } finally {
      this._deleteModeBusy = false;
    }
  },

  /** 退出删除模式(清干净状态; 幂等, 重复调用安全) */
  _exitDeleteMode() {
    if (this.data.deleteExerciseId == null) return;
    this.setData({ deleteExerciseId: null });
  },

  /** 删除模式透明遮罩: 点模块外任意处 / 在遮罩上滑动 → 退出删除模式 */
  onDeleteModeExit() {
    this._exitDeleteMode();
  },

  /** 删除模式下点某组右侧的 X → 弹确认框(写明删的是哪个动作、第几组) */
  onDeleteSetTap(e) {
    const exId = Number(e.currentTarget.dataset.exid);
    const setId = Number(e.currentTarget.dataset.setid);
    if (this.data.deleteExerciseId == null
      || Number(this.data.deleteExerciseId) !== exId) return;
    if (!Number.isFinite(setId) || this._deletingSetId != null) return;
    const found = this._findSet(setId);
    if (!found) return;
    const sessionId = this._sessionId();
    if (!sessionId) return;
    const group = found.group;
    const locale = this.data.locale || 'zh';
    const name = locale === 'en' ? (group.name_en || group.name_zh) : group.name_zh;
    const rawIndex = Number(e.currentTarget.dataset.setindex);
    const setNo = Number.isFinite(rawIndex) && rawIndex > 0
      ? rawIndex
      : (group.sets || []).indexOf(found.set) + 1;
    const content = this._t('DELETE_SET_CONFIRM', 'Delete set {n} of "{name}"? This cannot be undone.')
      .replace(/\{name\}/g, name || '')
      .replace(/\{n\}/g, String(setNo));
    wx.showModal({
      title: this._t('DELETE_SET_TITLE', 'Delete Set'),
      content,
      confirmText: this._t('DELETE', 'Delete'),
      cancelText: this._t('CANCEL', 'Cancel'),
      confirmColor: '#ef4444',
      success: (res) => {
        if (res && res.confirm) {
          this._doDeleteSet(setId, exId, sessionId);
        }
      },
    });
  },

  /** 真删: 调后端 exercise.delete → 重新拉列表(组数/卡路里/顺序随之刷新) */
  async _doDeleteSet(setId, exerciseId, sessionId) {
    if (this._deletingSetId != null) return;
    this._deletingSetId = setId;
    try {
      await api.callCloud('exercise.delete', { id: setId, session_id: sessionId });
      if (Number(this.data.editingSetId) === Number(setId)) {
        this.setData({ editingSetId: null });
      }
      // 重新拉列表: 组数(ec-sets-count)、每组卡路里/合计算法都在 _loadExerciseGroups 里重算;
      // 若该动作最后一条被删空, _loadExerciseGroups 会把 deleteExerciseId 清掉
      await this._loadExerciseGroups(sessionId);
    } catch (err) {
      console.warn('[index] delete set failed:', err);
      wx.showToast({ title: this._t('DELETE_SET_FAILED', 'Delete failed'), icon: 'none' });
    } finally {
      this._deletingSetId = null;
    }
  },

  /** 点一条记录 → 数值换成输入框(默认带当前值) */
  onSetTap(e) {
    // 删除模式下点击记录本体不进入行内编辑(避免和每组右侧的删除 X 打架)
    if (this.data.deleteExerciseId != null) return;
    const setId = e.currentTarget.dataset.setid;
    if (setId == null) return;
    if (Number(this.data.editingSetId) === Number(setId)) return;   // 已在编辑这一条
    const found = this._findSet(setId);
    if (!found) return;
    // 上一条还没保存 → 先落库
    this._flushSetEdit();
    const s = found.set;
    this.setData({
      editingSetId: s.id,
      editingDraft: {
        weight: formatNumberForInput(s.weight),
        reps: s.reps != null ? String(s.reps) : '0',
        duration: s.duration_sec > 0 ? String(s.duration_sec) : '',
        distance: s.distance_km > 0 ? formatNumberForInput(s.distance_km) : '',
      },
    });
  },

  onSetFieldInput(e) {
    const field = e.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [`editingDraft.${field}`]: e.detail.value });
  },

  onSetFieldFocus() {
    // 从一个输入框点到同一条记录的另一个输入框 → 不算"点到空白处", 撤销退出计时
    if (this._editExitTimer) {
      clearTimeout(this._editExitTimer);
      this._editExitTimer = null;
    }
  },

  onSetFieldBlur() {
    // 失焦 = 用户点到别处 → 稍等一下(留给"切到另一个输入框"的机会)再保存
    if (this._editExitTimer) clearTimeout(this._editExitTimer);
    this._editExitTimer = setTimeout(() => {
      this._editExitTimer = null;
      this._commitSetEdit();
    }, 220);
  },

  /** 立即保存正在编辑的记录(有挂起的失焦计时也一并清掉) */
  async _flushSetEdit() {
    if (this._editExitTimer) {
      clearTimeout(this._editExitTimer);
      this._editExitTimer = null;
    }
    await this._commitSetEdit();
  },

  async _commitSetEdit() {
    const setId = this.data.editingSetId;
    if (setId == null) return;
    const draft = this.data.editingDraft || {};
    const found = this._findSet(setId);
    // 先退出编辑态(避免保存过程中的刷新把输入框留在半路)
    this.setData({ editingSetId: null });
    if (!found) return;
    const { set } = found;
    const sessionId = this._sessionId();
    if (!sessionId) return;

    const num = (v) => {
      const n = parseFloat(v);
      return isFinite(n) ? n : 0;
    };
    const next = {
      weight: num(draft.weight),
      reps: Math.round(num(draft.reps)),
      duration_sec: num(draft.duration),
      distance_km: num(draft.distance),
    };
    const isDuration = set.duration_sec > 0;
    const isDistance = set.distance_km > 0;
    const changed = next.weight !== (set.weight || 0)
      || next.reps !== (set.reps || 0)
      || (isDuration && next.duration_sec !== set.duration_sec)
      || (isDistance && next.distance_km !== set.distance_km);
    if (!changed) return;

    try {
      await api.callCloud('exercise.update', {
        id: set.id,
        session_id: sessionId,
        weight: next.weight,
        reps: next.reps,
        weight_unit: set.weight_unit || 'kg',
        // 不适用的字段传 undefined → JSON 序列化省略 → 后端不动这一列
        duration_sec: isDuration ? next.duration_sec : undefined,
        distance_km: isDistance ? next.distance_km : undefined,
      });
      await this._loadExerciseGroups(sessionId);
    } catch (err) {
      console.warn('[index] _commitSetEdit failed:', err);
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  onEditModalClose() {
    this.setData({ showEditModal: false, editingGroup: null });
  },

  onEditModalSaved(e) {
    this.setData({ showEditModal: false, editingGroup: null });
    const addedExerciseId = e && e.detail && e.detail.addedExerciseId;
    if (addedExerciseId != null) {
      this._pendingAddedExerciseId = addedExerciseId;
      // 刚给这个动作记了一组 → 它就是"当前在练的动作"(背景视频跟着换)
      this._markCurrentExercise(addedExerciseId);
    }
    const sessionId = this.data.currentSessionId || (this.data.runningSession && (this.data.runningSession._id || this.data.runningSession.id));
    if (sessionId) {
      this._loadExerciseGroups(sessionId);  // rest timer 会在 _loadExerciseGroups 内基于最新 create_time 设置
    }
  },

  onHistorySessionTap(e) {
    const session = e.currentTarget.dataset.session;
    if (!session) return;
    // Open session detail modal
    this.setData({
      showSessionDetailModal: true,
      viewingSession: session,
      viewingSessionId: session._id || session.id,
    });
  },

  onSessionDetailClose() {
    this.setData({ showSessionDetailModal: false, viewingSession: null, viewingSessionId: null });
  },

  onWorkoutSummaryClose() {
    this.setData({ showWorkoutSummary: false, workoutSummarySession: null });
  },

  openAddModal() {
    this.setData({ showAddModal: true });
  },

  onAddModalClose() {
    this.setData({ showAddModal: false, preselectedExercise: null });
  },

  onAddModalExerciseAdded(e) {
    this.setData({ showAddModal: false, preselectedExercise: null });
    const addedExerciseId = e && e.detail && e.detail.addedExerciseId;
    if (addedExerciseId != null) {
      this._pendingAddedExerciseId = addedExerciseId;
      // 刚加入这个动作 → 它就是"当前在练的动作"
      // (它还没有任何 set 记录, latestTime=0 → 光看时间戳会判成旧动作)
      this._markCurrentExercise(addedExerciseId);
    }
    const sessionId = this.data.currentSessionId || (this.data.runningSession && (this.data.runningSession._id || this.data.runningSession.id));
    if (sessionId) {
      this._loadExerciseGroups(sessionId);  // rest timer 会在 _loadExerciseGroups 内基于最新 create_time 设置
    }
  },

  onOrbTap() {
    // 若有 running session, 滚到顶部 (timer card 在顶部)
    if (this.data.runningSession) {
      wx.pageScrollTo({ scrollTop: 0, duration: 200 });
    } else {
      // 无 session, 启动
      this.startWorkout();
    }
  },

  /**
   * 从动作库选了一个动作 → 打开"添加动作"弹框(预选该动作), 让用户填计量值。
   *
   * ⚠️ 原来这里是直接 `exercise.add({weight:0, reps:0})` —— 而首页的显示过滤是
   *    `weight>0 || reps>0 || duration>0 || distance>0`,
   *    所以这条空 set **整组不显示** → 用户"选完动作什么都没发生"。
   *    (不只计时/距离类, 次数类也一样: weight=0 reps=0 同样被过滤掉。)
   *    而且更糟的是这条空记录已经写进库了, 训练量/卡路里口径也跟着脏。
   *
   *    现在改成走添加弹框: 预选该动作 → 用户填重量/次数/秒数/公里数 → 正常入库。
   *    这与动作库页自己的"加入训练"按钮是同一条路径, 行为一致。
   */
  addExerciseToSession(item) {
    if (!item) return;
    if (!this.data.runningSession) return;
    this.setData({
      showAddModal: true,
      preselectedExercise: item,
    });
  },

  /**
   * 达人推荐: 训练分享卡片(取前 3 条)
   *
   * 数据源与活动页**完全同源**: utils/pro-shares.js 的 fetchShares() → 真接口 pro.shares。
   *   · 后端 pro.shares 支持 pageSize(1~100), 所以这里 pageSize=3 一次取回前 3 条;
   *   · 后端排序是 sort_weight DESC, id DESC —— 稳定, 与活动页拿到的前 3 条一致。
   * 渲染用共用组件 pro-share-card(活动页同一个组件) → 外观天然一致。
   */
  async _loadProShares() {
    this.setData({ proSharesLoading: true, proSharesError: false });
    try {
      const result = await fetchShares({ page: 1, pageSize: PRO_SHARE_LIMIT });
      if (this._unloaded) return;              // 页面已卸载, 别再 setData
      const list = result.list || [];
      this.setData({
        proSharesLoading: false,
        proSharesError: false,
        // ⚠️ 三条**统一用行卡**(2026-12-13 用户: 三条结构尺寸要一样, 不要大卡+小卡混排)
        proShareList: list,
      });
    } catch (err) {
      console.warn('[index] pro shares load failed:', err);
      if (this._unloaded) return;
      this.setData({ proSharesLoading: false, proSharesError: true });
    }
  },

  /**
   * 「去看看」→ 活动 tab 的「达人推荐」板块
   *
   * ⚠️ 2026-12-13 修复的根因: 原来这个位置的「去看看」是**一行纯文字**,
   *    `<text class="section-link">{{t.PRO_ENTRY_GO}} ›</text>` —— **没有绑任何事件**,
   *    所以点它什么都不会发生(用户报"点击没有响应")。
   *    真正绑了事件的只有下面那张入口卡, 而它跳的是 pages/pro/index(达人列表页),
   *    不是用户要的活动页达人推荐。
   * 现在: 文字自己 bindtap → 跳活动页并带 ?focus=pro → 活动页滚到「达人推荐」板块。
   * (活动页的达人推荐本来就是它的**第一个板块**, 定位失败也落在对的地方。)
   */
  onProEntryGo() {
    if (app.globalData) app.globalData.activityFocus = 'pro';
    wx.reLaunch({ url: '/pages/activity/index?focus=pro' });
  },

  /** 点达人分享卡片 → 训练分享详情页(与活动页同一条路径) */
  onProShareTap(e) {
    const id = (e.detail && e.detail.id)
      || (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id);
    if (!id) return;
    wx.navigateTo({ url: `/pages/pro/share/index?id=${id}` });
  },

  // ══════════════════════════════════════════════════════════════════
  // 时间统计卡片的背景演示视频(2026-12-13 用户需求)
  //
  //   「当用户开始训练, 并且有一个动作, 并且这个动作的视频是可播放的,
  //     则顶部的这个时间统计模块的背景自动播放这个动作的演示视频」
  //
  // ⚠️ 2026-12-13 真机反馈修正(原实现把条件写死成"有且仅有一个动作" +
  //    固定取 groups[0] → 加到第 2 个动作后背景直接变成纯色, 且换了当前
  //    动作也不跟着换):
  //   现在背景视频**跟随当前在练的那个动作**, 动作数不再参与判断。
  //
  // 现在的三个条件:
  //   ① 正在训练                    (this.data.runningSession)
  //   ② 当前在练的动作存在          (_currentExerciseGroup → groups 非空)
  //   ③ 当前动作有演示视频          (group.video_name)
  // 任一不满足 → 静默回退成纯色背景(不报错、不留空框、不影响计时与其它统计)。
  //
  // 视频地址沿用既有口径(和 exercise-detail / add-exercise-modal 完全一致):
  //   ${app.globalData.videoPrefix}/exer_videos/${video_name}
  // 视频来源沿用既有口径:
  //   ① 训练记录自带 video_name 快照(exercises 表有这一列, exercise.list 是 SELECT e.*)
  //      → 零请求
  //   ② 没有快照 → 查一次 library.detail 兜底(和 edit-exercise-modal 同一套)
  //
  // 只在线播放, 不提供下载到相册(沿用既有约束)。
  // ══════════════════════════════════════════════════════════════════

  /**
   * 取「当前在练的动作」(训练动作组)
   *
   * ⚠️ 判定逻辑放在 utils/current-exercise.js(纯函数)——
   *    页面与自检(check-recommend.js)**共用同一份**, 自检里跑的就是线上这段。
   *    判定顺序(该文件顶部有完整说明), 简版:
   *      ① 用户当前正在练 / 刚加入的那个动作(事件带来的 hint)优先:
   *         ①a 它还没记任何一组 → 就是它(哪怕旧动作的时间戳更大)
   *         ①b 它已经记了组   → 仍以它为准, 直到别的动作 latestTime 更大
   *      ② 页面标记的「刚加入、还没记组」那一组(isLatestAdded)
   *      ③ 兜底: latestTime 最大的一组(与休息计时 / 高亮同一口径)
   *
   * @param {Array} groups  this.data.exerciseGroups
   * @returns {object|null} 当前动作组
   */
  _currentExerciseGroup(groups) {
    return pickCurrentExercise(groups, this._currentExerciseHint, this._currentExerciseBaseline);
  },

  /**
   * 标记「用户当前正在练 / 刚加入的动作」(hint)
   *
   * ⚠️ 为什么需要它(2026-12-13 用户反馈):
   *   「当前动作」原先只看 max(g.latestTime), 而 latestTime 来自该动作的 set 记录
   *   → 用户**刚加入、还没记任何一组**的新动作 latestTime=0,
   *     旧动作的时间戳更大 → 判定仍落在旧动作上, 背景视频继续放旧动作的演示。
   *   用户心里"当前在练的"明明是新加入的那个 → 背景必须立刻切过去。
   *
   * 两个事件都会更新 hint(都自带 addedExerciseId, 不用新增事件):
   *   · add-exercise-modal 的 exerciseadded → 刚加入这个动作
   *   · edit-exercise-modal 的 saved        → 刚给这个动作记了一组
   *
   * @param {number} exerciseId
   */
  _markCurrentExercise(exerciseId) {
    const id = Number(exerciseId);
    if (!id) return;
    this._currentExerciseHint = id;
    // 水位: 设 hint 这一刻, 其它动作的 latestTime 最大值。
    //   之后别的动作 latestTime 超过它 → 说明用户是在加入之后才去练了别的
    //   → 刚加入的那个动作就该让位(否则会一直卡在它身上)。
    const groups = this.data.exerciseGroups || [];
    let base = 0;
    groups.forEach((g) => {
      if (Number(g && g.exercise_id) === id) return;
      const t = Number(g && g.latestTime) || 0;
      if (t > base) base = t;
    });
    this._currentExerciseBaseline = base;
  },

  /** 同步背景视频(条件变化时调用; 内部自带去重与过期回包守卫) */
  async _syncBgVideo() {
    const groups = this.data.exerciseGroups || [];
    // 条件 ①: 正在训练
    if (!this.data.runningSession || !groups.length) {
      this._clearBgVideo();
      return;
    }
    // 条件 ②: 当前在练的那个动作(动作数不再参与判断)
    const g = this._currentExerciseGroup(groups);
    const exId = g && g.exercise_id;
    if (!exId) {
      this._clearBgVideo();
      return;
    }
    // 这个动作解析过了 → 直接用缓存(零重复请求)
    const cache = this._bgVideoCache || {};
    if (cache[exId] !== undefined) {
      this._bgVideoExId = exId;
      if (cache[exId]) this._setBgVideo(cache[exId]);
      else this._clearBgVideo();          // 这个动作没有演示视频 → 纯色背景
      return;
    }
    const seq = (this._bgVideoSeq || 0) + 1;
    this._bgVideoSeq = seq;

    let videoName = g.video_name || '';
    if (!videoName) {
      // 兜底: 查一次动作库(和 edit-exercise-modal 同一套)
      try {
        const res = await api.callCloud('library.detail', { id: exId });
        if (seq !== this._bgVideoSeq) return;          // 过期回包 → 丢弃
        const item = (res && res.result && res.result.item) || null;
        videoName = (item && item.video_name) || '';
      } catch (err) {
        console.warn('[index] bg video resolve failed:', err);
        videoName = '';
      }
    }
    if (seq !== this._bgVideoSeq) return;              // 过期回包 → 丢弃
    const prefix = app.globalData.videoPrefix || '';
    if (!videoName || !prefix) {
      // 条件 ③ 不满足 → 静默回退纯色背景(不留空框、不报错)
      //   记进缓存 → 这个动作不再重复请求
      this._bgVideoCache = Object.assign({}, cache, { [exId]: '' });
      this._bgVideoExId = exId;
      this._clearBgVideo();
      return;
    }
    const url = `${prefix}/exer_videos/${videoName}`;
    this._bgVideoCache = Object.assign({}, cache, { [exId]: url });
    this._bgVideoExId = exId;
    this._setBgVideo(url);
  },

  /** 设背景视频(同一个地址不重复 setData) */
  _setBgVideo(url) {
    if (!url || this.data.bgVideoUrl === url) return;
    this._bgVideoUrl = url;
    // 换视频前先把旧的停掉 → 不会出现两个同时播 / 旧画面残留
    try {
      if (typeof wx.createVideoContext === 'function') {
        wx.createVideoContext('bgVideo', this).stop();
      }
    } catch (e) { /* 视频还没渲染出来时忽略 */ }
    // 收起状态是用户的显示偏好 → 换视频不重置(统计该藏还是藏)
    //
    // ⚠️ autoplay 在**动态挂载**时经常不生效(wx:if + setData 才把 <video> 插进 DOM):
    //   用户刷新小程序重新进页面 → 背景视频定格在第一帧, 不会自己动(2026-12-13 反馈)。
    //   → setData 回调(视图层更新完) + wx.nextTick 之后**显式补一次 play()**。
    //   play() 本身是幂等的(已经在播就继续播), 不会造成重复播放。
    const kick = () => this._playBgVideo();
    this.setData({ bgVideoUrl: url }, kick);
    try {
      if (typeof wx.nextTick === 'function') wx.nextTick(kick);
    } catch (e) { /* nextTick 不可用时忽略 */ }
  },

  /**
   * 显式播放背景视频(幂等)
   *
   * 三个调用点:
   *   ① _setBgVideo 的 setData 回调 / wx.nextTick —— 节点刚挂上时补播
   *   ② <video bindloadeddata / bindcanplay> —— 视频数据真的就绪后再补播一次
   *      (动态挂载 + 弱网时, ① 可能早于数据就绪)
   *   ③ _resumeBgVideo —— 页面切回来续播
   */
  _playBgVideo() {
    // 没有视频(或已清空) → 不碰视频节点(避免播一个已经被销毁的地址)
    //   _bgVideoUrl 是内部镜像: _clearBgVideo 会**同步**把它清空 →
    //   视频刚被销毁时迟到的 loadeddata/canplay 事件不会把旧视频又播起来。
    if (!this.data.bgVideoUrl || !this._bgVideoUrl) return;
    try {
      if (typeof wx.createVideoContext === 'function') {
        wx.createVideoContext('bgVideo', this).play();
      }
    } catch (e) { /* 视频还没渲染出来时忽略 */ }
  },

  /**
   * <video> 的 bindloadeddata / bindcanplay 回调
   * → 视频数据就绪时确保它真的在播(刷新后静态画面的兜底)
   */
  onBgVideoReady() {
    this._playBgVideo();
  },

  /** 清背景视频: 停播 + 销毁(video 用 wx:if 渲染, 地址置空即销毁) */
  _clearBgVideo() {
    this._bgVideoUrl = '';
    this._bgVideoExId = null;
    try {
      if (typeof wx.createVideoContext === 'function') {
        wx.createVideoContext('bgVideo', this).stop();
      }
    } catch (e) { /* 视频还没渲染出来时忽略 */ }
    if (this.data.bgVideoUrl || this.data.statsCollapsed) {
      this.setData({ bgVideoUrl: '', statsCollapsed: false });
    }
  },

  /** 切走: 暂停背景视频(不让它在后台继续放) */
  _pauseBgVideo() {
    if (!this.data.bgVideoUrl) return;
    try {
      if (typeof wx.createVideoContext === 'function') {
        wx.createVideoContext('bgVideo', this).pause();
      }
    } catch (e) { /* 视频还没渲染出来时忽略 */ }
  },

  /** 回来: 接着播 */
  _resumeBgVideo() {
    this._playBgVideo();
  },

  /** 收起/展开统计文字(只在背景视频可播放时有意义; 不影响计时与数值) */
  onToggleStats() {
    if (!this.data.bgVideoUrl) return;
    this.setData({ statsCollapsed: !this.data.statsCollapsed });
  },

  // ── 首页推荐区: 加入训练 ──
  // 推荐条自己取数/渲染, 首页只负责"把动作塞进 add-exercise-modal"。
  async onRecommendAddExercise(e) {
    const item = e && e.detail && e.detail.item;
    if (!item) return;
    // 从「全部推荐」弹框进来时先把弹框关掉(别盖住加动作弹层)
    if (this.data.showRecommendSheet) this.setData({ showRecommendSheet: false });
    let session = this.data.runningSession || (app.globalData && app.globalData.runningSession);
    if (!session) {
      session = await app.ensureRunningSession();
      if (!session) {
        wx.showToast({ title: this._t('RECOMMEND_START_FAILED') || '训练开启失败, 请稍后再试', icon: 'none' });
        return;
      }
      this._cancelReorderAnim();
      this.setData({
        runningSession: session,
        currentSessionId: session._id || session.id,
        exerciseGroups: [], exerciseCount: 0, totalVolume: 0, totalCaloriesStr: '0',
      });
      this._syncBgVideo();   // 新开的训练还没有动作 → 纯色背景
      this._startTimer(session.start_time || new Date().toISOString());
    }
    this.setData({ showAddModal: true, preselectedExercise: item.exercise });
  },

  // ── 首页推荐区: 查看全部推荐 ──
  // 2026-12-13 用户要求: 不再跳 pages/recommend 新页面, 改成「全部推荐」弹框
  onRecommendOpenPage() {
    this.setData({ showRecommendSheet: true });
  },

  // ── 训练进行中: 「结束训练」右侧的「推荐动作」按钮 ──
  onOpenRecommendSheet() {
    this.setData({ showRecommendSheet: true });
  },

  onCloseRecommendSheet() {
    this.setData({ showRecommendSheet: false });
  },
});
