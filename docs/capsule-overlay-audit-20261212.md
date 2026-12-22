# 全局弹框 × 微信胶囊 避让审计(2026-12-12)

> 起因: 用户反馈「统计页重量进步曲线点击放大后, 右上角的关闭按钮跟小程序的关闭按钮重叠了, 无法点击」,
> 并定下标准: **以后所有弹框都要考虑右上角胶囊**。
>
> 背景: 本小程序页面用 `navigationStyle: custom`(见 `miniprogram/pages/stats/index.json` 等),
> 微信右上角的胶囊按钮(··· + ⊙)**浮在页面内容之上**, 不是原生导航栏的一部分。
> 任何"铺满/大块"的浮层只要自己不做避让, 右上角的 ✕ 就会被胶囊压住 → 用户点不到 → 退不出去。

## 口径(全项目统一)

| 项 | 值 | 来源 |
|---|---|---|
| 让位高度 | `胶囊底边 + 4px` | `utils/window-metrics.js` → `getCapsuleTopInset()` |
| 胶囊取不到时的兜底 | `statusBarHeight + 40px`(40 = 标准胶囊 32 + 间隙 4 + 余量 4) | 同上, `CAPSULE_BAND` |
| 兜底的兜底 | `40px`, **绝不为 0** | 同上, `MIN_TOP_INSET` |
| 关闭按钮热区 | `≥ 44px`(88rpx + `min-width/min-height: 44px`) | iOS 最小可点尺寸 |
| 原生导航栏页面 | `windowTop > 0` → 不用让位(WebView 本来就在胶囊下面) | 同上 |

标准胶囊几何(微信官方布局): `top = 状态栏高度 + 4`, `bottom = 状态栏高度 + 36`, `width = 87`, `right = 屏宽 - 7`。

## 审计清单

**冲突** = 浮层右上角(或跟随浮层顶边移动的右上角元素)在竖直方向会落进胶囊矩形 `[胶囊顶, 胶囊底]`。
**已修** = 已按上面的口径处理。

| # | 弹框名称 | 代码位置 | 形态 | 右上角元素 | 与胶囊冲突 | 是否已修 | 说明 |
|---|---|---|---|---|---|---|---|
| 1 | 动作编辑全屏层 | `components/edit-exercise-modal` | **弹层顶边 = 胶囊底边**(内联 `top`/`height`, 其余铺满) | 头部右上 ✕(旁有 + / ♥) | 是 | 是 | 2026-12-18 重做: 让位从"头部 padding"改成"**整层下移 + 变矮**", ✕ 落在弹层右上角 = 屏幕右上角、胶囊正下方 |
| 2 | 重量进步曲线放大层 | `components/stats-chart-viewer` | 全屏铺满(`fixed` top/right/bottom/left) | 标题栏右上 ✕ | 是 | 是 | 本次修: 让位高度改由胶囊算, ✕ 落到胶囊下方 |
| 3 | 训练完成弹框 | `components/workout-summary-modal` | 居中卡片(`fixed` 遮罩 + `align-items:center`) | 卡片右上 ✕ | 是 | 是 | 本次修: 遮罩按胶囊让位 + 卡片 `max-height:100%` + ✕ 热区提到 44px |
| 4 | 资料/注册弹框 | `components/profile-modal` | 居中卡片 | 头部右侧是**空占位**(`.header-right`, 无可点元素) | 否 | 否 | 不动 |
| 5 | 结束确认弹框 | `components/custom-end-confirm-modal` | 居中卡片 | 无右上元素 | 否 | 否 | 不动 |
| 6 | 训练详情抽屉 | `components/session-detail-modal` | 底部抽屉(≤85vh) | ✕ 在抽屉头**左侧** | 否 | 否 | 不动 |
| 7 | 添加动作弹层 | `components/add-exercise-modal` | 底部抽屉(85vh) | 抽屉头右上 ✕(图标 36rpx) | 否 | 否 | 2026-12-18: 抽屉顶边在 15vh 处, 正常机型本就够不着胶囊; 另外给它加了一道**胶囊推导出来的 max-height 上限**, 极矮视口下顶边也不会钻进胶囊区 |
| 8 | 动作库详情抽屉 | `pages/library` | 底部抽屉(≤90vh) | 抽屉头右上 ✕ | 否 | 否 | 抽屉顶边 10vh + 48rpx 手柄, 最紧的一台也还差 26px |
| 9 | 推荐详情抽屉 | `pages/recommend` | 底部抽屉(≤82vh) | 抽屉头右上 ✕ | 否 | 否 | 抽屉顶边 18vh, 不动 |
| 10 | 首页推荐条详情抽屉 | `components/recommend-strip` | 底部抽屉(≤82vh) | 抽屉头右上 ✕ | 否 | 否 | 抽屉顶边 18vh, 不动 |
| 11 | 分享页动作详情抽屉 | `pages/share` | 底部抽屉(≤78vh) | ✕ 在滚动区内(不是顶边) | 否 | 否 | 抽屉顶边 22vh, 不动 |
| 12 | 牛人板块详情抽屉 | `pages/pro/board` | 底部抽屉(≤86vh) | 无右上 ✕ | 否 | 否 | 抽屉顶边 14vh, 不动 |
| 13 | 首页自定义日期选择 | `pages/index` (`.picker-overlay`) | 居中 | 头部两端是上/下箭头(整体垂直居中) | 否 | 否 | 不动 |
| 14 | 我的页昵称编辑弹窗 | `pages/profile` (`.edit-modal-mask`) | 居中 | 无右上元素 | 否 | 否 | 不动 |
| 15 | 顶部 appbar | `components/appbar` | 固定顶栏(非浮层) | 右侧无元素(只有左侧 logo) | 否 | 否 | 不动 |
| 16 | 底部自定义 tabbar | `components/custom-tabbar` | 固定底栏(非浮层) | 不在顶部 | 否 | 否 | 不动 |
| 17 | 首页 FAB / 训练悬浮球 | `pages/index` `.fab` / `components/session-orb` | 固定悬浮球(非浮层) | 不在顶部 | 否 | 否 | 不动 |
| 18 | 海报离屏画布 | `components/workout-summary-modal` / `pages/share` `.poster-canvas` | 固定离屏(`left:-9999px`) | 不在可视区 | 否 | 否 | 不动 |
| 19 | 分享页底栏 | `pages/share` `.foot` | 固定底栏(非浮层) | 不在顶部 | 否 | 否 | 不动 |
| 20 | 视频下载按钮 / 动作详情组件 / 计时器 | `components/video-download-btn` / `components/exercise-detail` / `components/set-timer` | 内嵌元素(非浮层) | 不在顶部 | 否 | 否 | 不动 |
| 21 | 全部推荐弹框 | `components/recommend-sheet` | 几乎全屏(顶边 = 胶囊底边 + 4px, 其余高度全给内容) | 弹框头右上 ✕ | 否 | 否 | 新增(2026-12-13): 首页「查看全部推荐」与「结束训练」右侧「推荐动作」按钮开的是这一个弹框; 顶边由 `utils/window-metrics.js` **实时算**(`getMenuButtonBoundingClientRect` 取胶囊矩形, 取不到用 `statusBarHeight` 兜底, 绝不为 0), **不写死常数**; ✕ 在弹框头右侧(距顶边 24rpx), 始终在胶囊下方 |
| 22 | 饮食添加食物弹层 | `pages/diet` (`.diet-sheet-mask`) | 几乎全屏(顶边 = 胶囊底边 + 4px, 高 = 视口 - 让位) | 弹框头右侧相机入口 + ✕ | 否 | 否 | 新增(2026-12-21): 顶边/高度由 `utils/window-metrics.js` 的 `getCapsuleTopInset()` 实时算, `top` 与 `height` 内联给遮罩, **不写死常数**; 弹层头整个落在胶囊下方 |
| 23 | 饮食页悬浮「+」 | `pages/diet` (`.diet-fab`) | 固定悬浮球(非浮层) | 不在顶部 | 否 | 否 | 新增(2026-12-21): 右下角悬浮「+」, 在底部 tabbar 之上, 不涉及顶部胶囊 |

仓库里**没有**图片预览浮层(`wx.previewImage` 未被调用), 也没有原生视频全屏(走内置 `<video>` 组件, 关闭键由系统管)。

## 本次改了什么

### ① 曲线放大层(`components/stats-chart-viewer`)

- **改动前**: 顶部标题栏写死 `padding: 96rpx 48rpx 16rpx` → 顶部让位 **96rpx(375 屏宽 = 48px, 写死常数)**;
  关闭入口在**左侧竖排工具条**最下面(`.scv-tool-close`), 跟胶囊不冲突但离胶囊很远。
- **改动后**:
  - 顶部让位高度改由 `utils/window-metrics.js` 的 `getCapsuleTopInset()` 实时算, 内联给 `padding-top`;
  - 关闭入口 ✕ 移到**标题栏右侧**(用户截图里的位置), 整个落在胶囊下方;
  - 左侧工具条只留缩放/复位(+/−/⟲);
  - ✕ 热区 88rpx + `min-width/min-height: 44px`。

各机型实测让位高度(胶囊底边 + 4):

| 机型 | 状态栏 | 胶囊底边 | 改动前让位 | 改动后让位 |
|---|---|---|---|---|
| iPhone SE(375×667) | 20 | 56 | 48px(写死) | **60px** |
| iPhone 14(390×844) | 47 | 83 | 49.9px(写死) | **87px** |
| iPhone 14 Pro Max(430×932) | 59 | 95 | 55px(写死) | **99px** |
| 小屏 Android(360×640) | 24 | 60 | 46px(写死) | **64px** |

关闭按钮最终位置(375 屏宽): 横向 x = 307..351(右侧留 48rpx=24px 边距), 纵向 y = 让位高度起(60~99px, 视机型),
尺寸 44×44 → 胶囊矩形 [281,24]-[368,56](SE 机型)与之**不相交**:
按钮横向正好落在胶囊的横向范围内, 靠**竖直**方向让开 —— 这正是"落到胶囊下方"的口径。

### ② 训练完成弹框(`components/workout-summary-modal`)

- **改动前**: 遮罩 `padding: 40rpx`, 卡片居中。矮屏 + 明细列表长时卡片顶边会顶到屏幕最上面,
  卡片右上角 ✕(56rpx = 28px 热区)落进胶囊区 → 点不到(SE 机型实测重叠 ~10px)。
- **改动后**: 遮罩 `padding-top` 由同一个公共封装算(胶囊底边 + 4), 卡片加 `max-height: 100%`
  (否则 `align-items:center` 会让超高卡片上下各溢出一半, 顶边又跑回让位高度之上),
  明细区 `min-height: 0` 让它在自己块内滚; ✕ 热区提到 88rpx + `min-*: 44px`。

### ③ 公共封装

新增 `miniprogram/utils/window-metrics.js`(唯一一份胶囊取值/让位算法):
`getWindowMetrics()` / `getCapsuleRect()` / `getCapsuleTopInset()` / `getCapsuleTopStyle()` / `rectsIntersect()`。

> **遗留(2026-12-18 已收口)**: `components/edit-exercise-modal` 里那份胶囊算法原先是写在组件内的私有实现,
> 与公共封装公式一致但**存在两份**。2026-12-18 这一轮把它删掉, 统一走 `utils/window-metrics.js`:
> 组件里不再有任何 `getMenuButtonBoundingClientRect` 调用, 也不再自己算让位高度。

## 2026-12-18 改动(用户真机反馈: 动作编辑界面顶部被胶囊压住)

> 反馈原文: "动作编辑界面-高度稍微减少一些, 把顶部的那个小程序关闭的高度留出来, 要保证界面关闭按钮在右上角"

### 问题

上一版(2026-12-12)的做法是: 弹层**照样铺满整屏**, 靠头部的 `padding-top`
把**整行内容**(图片 + 动作名 + 三个按钮)一起顶到胶囊底边之下。

这样有两个毛病:

1. 弹层的深色背景仍然盖住胶囊那一块 —— 视觉上"顶部被小程序压住"的感觉没消除;
2. ✕ 被整行内容一起推离屏幕右上角, 落在胶囊**下方一行**的位置, 不是"右上角"。

### 改法(动作编辑全屏层 `components/edit-exercise-modal`)

让位从"头部 padding"改成"**弹层整层下移 + 变矮**":

| 项 | 值 | 来源 |
|---|---|---|
| 弹层顶边 `top` | 胶囊底边 + 4px | `utils/window-metrics.js` → `getCapsuleTopInset()` |
| 弹层高度 `height` | `calc(100vh - top)` | 同上(视口高度减去让位高度) |
| 胶囊取不到时 | `statusBarHeight` + 胶囊带(40px) | 同上, `CAPSULE_BAND` |
| 兜底的兜底 | 40px, **绝不为 0** | 同上, `MIN_TOP_INSET` |

几何上: 弹层顶边 = 胶囊底边 → 头部就坐在弹层顶边 → 头右上角的 ✕
**在屏幕右上角、胶囊的正下方**, 不可能重叠(不是靠"算得准"来保证, 是几何上就不可能)。

内容区的可用高度**没变**: 原来 = `100vh - 让位高度 - 头部`, 现在 = `(100vh - 让位高度) - 头部`,
四块 + 底部按钮的预算与之前完全一致(见 `tools/check-edit-modal-history.js` 第 9.7 节)。

同时把组件内的私有胶囊算法**删掉**, 统一走 `utils/window-metrics.js`(全项目只有一份口径)。

### 另一个动作编辑界面(添加动作弹层 `components/add-exercise-modal`)

这是**动作库**里点动作 → "加入训练" 走到的配置弹层(训练页同一个组件), 形态是
底部抽屉(85vh), 不与编辑全屏层共用头部。

- 正常机型上抽屉顶边在 15vh 处, 离胶囊很远, 本来就碰不到;
- 但"离得远"是**算出来的**, 不是**保证的** —— 极矮视口(横屏 / 分屏 / 小窗)下 15vh
  可能小于胶囊带, 抽屉顶边就会钻进胶囊区;
- 2026-12-18 给它加了一道**胶囊推导出来的 max-height 上限**:
  `max-height = 视口高度 - 让位高度`(由同一个 `getCapsuleTopInset()` 算)。
  正常机型上这个上限大于 85vh, 抽屉高度**不变**; 只有真要钻进胶囊区时才收紧。

## 自检

`node tools/check-capsule-safe.js` —— 断言:

1. 胶囊矩形与曲线放大层关闭按钮矩形**不相交**(4 款机型逐个算, 矩形相交判定);
2. 顶部让位高度来自胶囊实时位置(胶囊一动让位就跟着变), 且**不是写死常数**;
3. 胶囊取不到时的兜底不为 0, 且仍不与胶囊矩形相交;
4. 关闭按钮热区 ≥ 44px;
5. 训练完成弹框的几何(卡片顶边 ≥ 胶囊底边)与样式;
6. 动作编辑全屏层仍符合新标准, 且**本次提交没有改动它**;
7. 审计清单: 仓库里每个 `position: fixed` 的浮层/固定元素都在清单里, 清单与文档逐行一致,
   且"冲突=是"的条目**全部已修**。
