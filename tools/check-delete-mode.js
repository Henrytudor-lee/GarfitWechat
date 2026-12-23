/**
 * 校验「首页动作卡片删除模式」
 *
 * 覆盖四层:
 *   1) 静态接线层: index.wxml / index.wxss / index.js / locales
 *      —— 头部垃圾桶按钮在「+」右侧且 catchtap 不冒泡; 每组最右删除 X 用 catchtap;
 *         透明遮罩承接点外面/滑动退出; 删除模式保持两列、元素尺寸不变只压缩留白; 中英文词条齐全
 *   2) 纯状态层(页面级用例, mock wx/api 驱动真实 pages/index/index.js):
 *        进入 → 再点退出 → 进入另一个卡片自动互斥 → 遮罩退出 → onPageScroll/onHide 退出;
 *        删除模式下 onExerciseTap/onSetTap 不打开弹框/不进入行内编辑
 *   3) 先落库再进入: 行内编辑中(editingSetId 非空)点垃圾桶 → 先 exercise.update 保存,
 *      再进入删除模式(输入不丢失)
 *   4) 真删除链路: 点每组 X → 点击即删(无 wx.showModal 二次确认) →
 *      直接调 exercise.delete(id, session_id) → 重新拉 exercise.list →
 *      组号按 index+1 连续重排、组数/卡路里合计刷新、顺序不变、
 *      成功 toast「已删除/Deleted」、动作删空时自动退出删除模式;
 *      删除失败保留删除模式并提示, 不假删除
 *
 * 用法: node tools/check-delete-mode.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

const wxmlRaw = fs.readFileSync(path.join(MINI, 'pages/index/index.wxml'), 'utf8');
const wxml = wxmlRaw.replace(/<!--[\s\S]*?-->/g, ' ');
const wxss = fs.readFileSync(path.join(MINI, 'pages/index/index.wxss'), 'utf8');
const indexJs = fs.readFileSync(path.join(MINI, 'pages/index/index.js'), 'utf8');
const zh = require(path.join(MINI, 'locales/zh.js'));
const en = require(path.join(MINI, 'locales/en.js'));
const zhSrc = fs.readFileSync(path.join(MINI, 'locales/zh.js'), 'utf8');
const enSrc = fs.readFileSync(path.join(MINI, 'locales/en.js'), 'utf8');

const cssRule = (css, selector) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`);
  const m = css.match(re);
  return m ? m[1] : '';
};
const cssProp = (body, name) => {
  const re = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`);
  const m = String(body || '').match(re);
  return m ? m[1].trim() : '';
};

// ════════════════════════════════════════════════════════════════
console.log('\n════ 1) WXML 接线: 头部垃圾桶按钮 / 每组 X / 遮罩 ════');
{
  const addIdx = wxml.indexOf('class="ec-add-set"');
  const delIdx = wxml.indexOf('class="ec-delete-set');
  const volIdx = wxml.indexOf('class="ec-volume"');
  ck('卡片头部删除按钮在「+」右侧、卡路里左侧',
    addIdx > -1 && delIdx > addIdx && volIdx > delIdx);
  ck('头部删除按钮用 catchtap(不冒泡到整卡编辑弹框) 并带 exercise_id',
    /class="ec-delete-set[^"]*"\s+catchtap="onDeleteModeTap"\s+data-exid="\{\{item\.exercise_id\}\}"/.test(wxml));
  ck('头部删除按钮改用红色垃圾桶图标 delete-red.png(原 delete1.png 本身是纯灰 #707070)',
    /<view class="ec-delete-set[\s\S]{0,260}<image class="ec-delete-set-icon" src="\/images\/icons\/delete-red\.png"/.test(wxml)
    && fs.existsSync(path.join(MINI, 'images/icons/delete-red.png')));
  ck('删除模式中头部按钮有 is-active 状态类(退出后恢复原外观)',
    /class="ec-delete-set \{\{deleteExerciseId === item\.exercise_id \? 'is-active' : ''\}\}"/.test(wxml));

  ck('每组最右侧的删除区只在对应动作删除模式中出现',
    /wx:if="\{\{deleteExerciseId === item\.exercise_id\}\}"\s+class="ec-set-del"\s+catchtap="onDeleteSetTap"/.test(wxml));
  ck('每组删除区带 setid/exid/setindex 且用 catchtap(不触发行内编辑/卡片)',
    /catchtap="onDeleteSetTap"[\s\S]{0,240}data-setid="\{\{s\.id\}\}"[\s\S]{0,120}data-exid="\{\{item\.exercise_id\}\}"[\s\S]{0,120}data-setindex="\{\{index \+ 1\}\}"/.test(wxml));
  ck('每组红底内的白叉由两条斜线 view 组成(不再使用 delete.png 小图标)',
    /class="ec-set-del"[\s\S]{0,420}<view class="ec-set-del-bg">[\s\S]{0,200}<view class="ec-set-del-line ec-set-del-line-a"><\/view>[\s\S]{0,120}<view class="ec-set-del-line ec-set-del-line-b"><\/view>/.test(wxml)
    && !/ec-set-del-icon/.test(wxml) && !/\.ec-set-del-icon\s*\{/.test(wxss));
  ck('卡片轨道带 is-delete-mode 类(浮在遮罩上方)',
    /class="exercise-card-track[^"]*\{\{deleteExerciseId === item\.exercise_id \? 'is-delete-mode' : ''\}\}"/.test(wxml));
  ck('sets grid 在删除模式加 is-delete-mode(保持两列, 只压缩留白)',
    /class="ec-sets-grid \{\{deleteExerciseId === item\.exercise_id \? 'is-delete-mode' : ''\}\}"/.test(wxml));
  ck('透明遮罩在 deleteExerciseId 非空时出现, catchtap/catchtouchmove 都退出',
    /wx:if="\{\{deleteExerciseId != null\}\}"\s+class="delete-mode-mask"\s+catchtap="onDeleteModeExit"\s+catchtouchmove="onDeleteModeExit"/.test(wxml));
  ck('遮罩在活动卡片之外仍保留卡片点击(卡片 bindtap 未被移除)',
    /class="exercise-card" data-item="\{\{item\}\}" bindtap="onExerciseTap"/.test(wxml));

  // 新增标签内不能硬编码中文文案(注释已剥离)
  const blocks = [
    wxml.match(/<view class="ec-delete-set[\s\S]*?<\/view>/),
    wxml.match(/<view\s+wx:if="\{\{deleteExerciseId === item\.exercise_id\}\}"\s+class="ec-set-del"[\s\S]*?<\/view>/),
    wxml.match(/<view\s+wx:if="\{\{deleteExerciseId != null\}\}"[\s\S]*?<\/view>/),
  ];
  ck('新增 WXML 标签内无硬编码中文(文案走 locale)',
    blocks.every((m) => m && !/[\u4e00-\u9fa5]/.test(m[0])));
  ck('卡片稳定 key 未改: 模块 exercise_id / 组 id',
    /wx:for="\{\{exerciseGroups\}\}" wx:key="exercise_id"/.test(wxml)
    && /wx:for="\{\{item\.sets\}\}"[\s\S]{0,160}wx:key="id"/.test(wxml));
  ck('组号按 sets 数组下标实时渲染(index + 1, 删组后自动连续重排)',
    /class="ec-set-num[\s\S]{0,180}\{\{index \+ 1\}\}/.test(wxml));
  ck('卡片组数按 item.sets.length 实时渲染',
    /class="ec-sets-count">\{\{item\.sets\.length\}\}/.test(wxml));
}

console.log('\n════ 2) WXSS: 按钮/热区/层级/深色与日间主题 ════');
{
  const delBtn = cssRule(wxss, '.ec-delete-set');
  const addBtn = cssRule(wxss, '.ec-add-set');
  ck('头部删除按钮尺寸(52rpx)与「+」按钮一致',
    /width:\s*52rpx/.test(delBtn) && /height:\s*52rpx/.test(delBtn)
    && /width:\s*52rpx/.test(addBtn) && /height:\s*52rpx/.test(addBtn));
  ck('头部删除按钮有普通态 + is-active 强调态(退出恢复原外观)',
    /border-radius:\s*50%/.test(delBtn) && /\.ec-delete-set\.is-active\s*\{[^}]*border-color:\s*#ef4444/.test(wxss));
  ck('头部删除按钮未激活态为红系且无 filter/opacity/mask(不灰化)',
    /background:\s*rgba\(\s*239\s*,\s*68\s*,\s*68\s*,/.test(delBtn)
    && /border:\s*1rpx solid rgba\(\s*220\s*,\s*38\s*,\s*38\s*,/.test(delBtn)
    && !/filter\s*:/.test(delBtn) && !/opacity\s*:/.test(delBtn) && !/mask\s*:/.test(delBtn)
    && !/filter\s*|opacity\s*:|mix-blend/.test(cssRule(wxss, '.ec-delete-set-icon')));
  const dayDel = cssRule(wxss, '.page.theme-day .ec-delete-set');
  ck('日间主题为头部删除按钮提供红系覆盖样式(非灰底灰边)',
    /background:\s*rgba\(\s*239\s*,\s*68\s*,\s*68\s*,/.test(dayDel)
    && /border-color:\s*rgba\(\s*220\s*,\s*38\s*,\s*38\s*,/.test(dayDel)
    && !/rgba\(\s*0\s*,\s*0\s*,\s*0\s*,/.test(dayDel)
    && /\.page\.theme-day \.ec-delete-set\.is-active\s*\{/.test(wxss));

  const gridDel = cssRule(wxss, '.ec-sets-grid.is-delete-mode');
  ck('删除模式网格保持两列(与正常态一致, 不再退化成单列)',
    /grid-template-columns:\s*1fr 1fr/.test(gridDel));
  ck('删除模式只收窄列间距(column-gap: 8rpx), 不覆盖 gap 行距',
    /column-gap:\s*8rpx/.test(gridDel) && !/(?:^|;)\s*gap\s*:/.test(gridDel));
  ck('非删除模式网格仍为 1fr 1fr(未改正常布局)',
    /grid-template-columns:\s*1fr 1fr/.test(cssRule(wxss, '.ec-sets-grid')));

  const hit = cssRule(wxss, '.ec-set-del');
  const w = parseFloat((hit.match(/width:\s*([\d.]+)rpx/) || [])[1] || '0');
  const h = parseFloat((hit.match(/(?:min-)?height:\s*([\d.]+)rpx/) || [])[1] || '0');
  ck('每组删除区点击热区 ≥ 64rpx(32px), 由透明外框绝对定位撑开',
    w >= 64 && w <= 80 && h >= 64, `${w}×${h}rpx`);
  ck('删除热区是组块右侧整高透明外框(覆盖视觉红底, 不占 flex 流宽度)',
    /position:\s*absolute/.test(hit) && /top:\s*0/.test(hit) && /right:\s*0/.test(hit) && /bottom:\s*0/.test(hit)
    && !/background\s*:/.test(hit) && !/border-radius\s*:/.test(hit));
  const delBg = cssRule(wxss, '.ec-set-del-bg');
  const bgW = parseFloat((delBg.match(/width:\s*([\d.]+)rpx/) || [])[1] || '0');
  ck('视觉红底收窄到 52rpx(原 72rpx), 贴组块右侧, 右端圆角跟随组块并裁切',
    bgW >= 44 && bgW <= 56 && bgW < w
    && /position:\s*absolute/.test(delBg) && /right:\s*0/.test(delBg)
    && /background:\s*#ef4444/.test(delBg)
    && /border-radius:\s*0\s+16rpx\s+16rpx\s+0/.test(delBg)
    && /overflow:\s*hidden/.test(delBg));
  const line = cssRule(wxss, '.ec-set-del-line');
  const lineW = parseFloat((line.match(/width:\s*([\d.]+)rpx/) || [])[1] || '0');
  const lineH = parseFloat((line.match(/height:\s*([\d.]+)rpx/) || [])[1] || '0');
  const lineR = parseFloat((line.match(/border-radius:\s*([\d.]+)rpx/) || [])[1] || '0');
  const xSpan = (lineW + lineH) / Math.SQRT2;
  const lineA = cssRule(wxss, '.ec-set-del-line-a');
  const lineB = cssRule(wxss, '.ec-set-del-line-b');
  ck('白叉保持小巧: 两条白色斜线交叉(30×4rpx, 线宽 3–5rpx, 视觉 20–28rpx, 居中视觉红底)',
    /background:\s*#fff(?:fff)?\b/.test(line)
    && lineW >= 28 && lineW <= 32 && lineH >= 3 && lineH <= 5 && lineR >= 1 && lineR <= 3
    && /top:\s*50%/.test(line) && /left:\s*50%/.test(line)
    && /translate\(\s*-50%\s*,\s*-50%\s*\)\s*rotate\(\s*45deg\s*\)/.test(lineA)
    && /translate\(\s*-50%\s*,\s*-50%\s*\)\s*rotate\(\s*-45deg\s*\)/.test(lineB)
    && /display:\s*flex/.test(delBg) && /align-items:\s*center/.test(delBg) && /justify-content:\s*center/.test(delBg)
    && xSpan >= 20 && xSpan <= 28, `${lineW}×${lineH}rpx → 视觉${xSpan.toFixed(1)}rpx`);
  const itemBase = cssRule(wxss, '.ec-set-item');
  const basePadMatch = itemBase.match(/padding:\s*([\d.]+)rpx\s+([\d.]+)rpx\s+([\d.]+)rpx\s+([\d.]+)rpx/);
  const basePadL = basePadMatch ? parseFloat(basePadMatch[4]) : 0;
  const itemDel = cssRule(wxss, '.ec-set-item.is-delete-mode');
  const padMatch = itemDel.match(/padding:\s*([\d.]+)rpx\s+([\d.]+)rpx\s+([\d.]+)rpx\s+([\d.]+)rpx/);
  const padT = padMatch ? parseFloat(padMatch[1]) : 0;
  const padR = padMatch ? parseFloat(padMatch[2]) : 0;
  const padB = padMatch ? parseFloat(padMatch[3]) : 0;
  const padL = padMatch ? parseFloat(padMatch[4]) : 0;
  ck('删除模式组块: 相对定位 + 只压缩留白(padding/列距/行高锁定/overflow 裁切)',
    /position:\s*relative/.test(itemDel)
    && /padding:\s*8rpx 78rpx 8rpx 8rpx/.test(itemDel)
    && /column-gap:\s*8rpx/.test(itemDel)
    && /min-height:\s*68rpx/.test(itemDel)
    && /box-sizing:\s*border-box/.test(itemDel)
    && /overflow:\s*hidden/.test(itemDel));
  ck('组块右侧 padding 78rpx 不变(热区 72rpx + 6rpx 文字间隙; 红底 52rpx 收窄不挤压文字)',
    padR >= w + 6 && padR >= bgW, `padding-right=${padR}rpx 热区=${w}rpx 红底=${bgW}rpx`);
  ck('组号色块贴组块内侧左边缘 6–10rpx(正常态与删除态一致)',
    basePadL >= 6 && basePadL <= 10 && padL >= 6 && padL <= 10,
    `正常态 ${basePadL}rpx / 删除态 ${padL}rpx`);
  const sepDel = cssRule(wxss, '.ec-set-item.is-delete-mode .ec-set-sep');
  const sepBase = cssRule(wxss, '.ec-set-sep');
  ck('删除模式 × 分隔符仍显示(不隐藏), 仅用负 margin 收紧两侧留白',
    /margin:\s*0\s*-6rpx/.test(sepDel)
    && !/display:\s*none/.test(sepDel)
    && !/display:\s*none/.test(sepBase));

  // 组号徽标: 从绿色圆球改为与删除按钮同语言的圆角矩形小竖牌
  const numDel = cssRule(wxss, '.ec-set-item.is-delete-mode .ec-set-num');
  const numBase = cssRule(wxss, '.ec-set-num');
  const numW = parseFloat((numBase.match(/width:\s*([\d.]+)rpx/) || [])[1] || '0');
  const numH = parseFloat((numBase.match(/height:\s*([\d.]+)rpx/) || [])[1] || '0');
  const numFont = parseFloat((numBase.match(/font-size:\s*([\d.]+)rpx/) || [])[1] || '0');
  const numRadiusRaw = ((numBase.match(/border-radius:\s*([^;]+)/) || [])[1] || '').trim();
  const radii = numRadiusRaw.split(/\s+/).filter(Boolean).map((v) => parseFloat(v));
  const latestNum = cssRule(wxss, '.ec-set-num.latest-set-num');
  ck('组号徽标为圆角矩形色块(不再圆形): 宽 44rpx(40–48)、左端圆角 10rpx(8–12)、右端更小 4rpx',
    numDel === ''
    && numW >= 40 && numW <= 48
    && !/border-radius:\s*50%/.test(numBase)
    && radii.length === 4
    && radii[0] >= 8 && radii[0] <= 12 && radii[3] >= 8 && radii[3] <= 12
    && radii[1] >= 0 && radii[2] >= 0 && radii[1] < radii[0] && radii[2] < radii[3]
    && radii[1] <= 6 && radii[2] <= 6,
    `宽${numW}rpx 高${numH}rpx radius=${numRadiusRaw}`);
  ck('组号徽标为规整小竖牌: 高 52rpx > 宽 44rpx, 上下 padding 8rpx + 52rpx = 行高 68rpx(两态不跳动)',
    numH > numW && numH >= 44 && numH <= 56
    && padT === (68 - numH) / 2 && padB === padT,
    `高${numH}rpx 宽${numW}rpx 上下padding=${padT}/${padB}rpx`);
  ck('组号数字 1–2 位完整显示: 字号 20rpx/700、水平垂直居中、nowrap 不换行不裁切',
    numFont === 20 && /font-weight:\s*700/.test(numBase)
    && /display:\s*flex/.test(numBase) && /align-items:\s*center/.test(numBase)
    && /justify-content:\s*center/.test(numBase)
    && /white-space:\s*nowrap/.test(numBase)
    && !/overflow\s*:\s*hidden/.test(numBase)
    && numW >= numFont * 1.7,
    `字号${numFont}rpx 宽度${numW}rpx(2位需约${(numFont * 1.1).toFixed(1)}rpx)`);
  ck('组号徽标沿用现有配色: 普通态 var(--primary) 底+深色数字, latest 红底白字+淡红光晕不变',
    /background:\s*var\(--primary\)/.test(numBase) && /color:\s*#131313/.test(numBase)
    && /background:\s*#ff4b3e/.test(latestNum) && /color:\s*#fff/.test(latestNum)
    && /box-shadow:\s*0\s+0\s+0\s+2rpx\s+rgba\(\s*255\s*,\s*75\s*,\s*62\s*,\s*0\.25\s*\)/.test(latestNum));
  ck('删除态不覆盖组号色块(正常态/删除态同一套圆角矩形尺寸与配色)',
    numDel === '' && !/\.is-delete-mode\s+\.ec-set-num\b/.test(wxss));
  ck('其它组件 .ec-set-num 有独立 WXSS 且样式隔离(本页改动不会波及 session-detail-modal)',
    /"component":\s*true/.test(fs.readFileSync(path.join(MINI, 'components/session-detail-modal/index.json'), 'utf8'))
    && /(?:^|\n)\s*\.ec-set-num\s*\{/.test(fs.readFileSync(path.join(MINI, 'components/session-detail-modal/index.wxss'), 'utf8')));
  ck('删除模式不改数值/单位/分隔符字号(元素尺寸与正常态一致)',
    !/\.is-delete-mode\s+\.ec-set-val\b/.test(wxss)
    && !/\.is-delete-mode\s+\.ec-set-unit\b/.test(wxss)
    && !/font-size\s*:/.test(sepDel)
    && !/font-size\s*:/.test(itemDel)
    && /font-size:\s*26rpx/.test(cssRule(wxss, '.ec-set-val'))
    && /font-size:\s*20rpx/.test(cssRule(wxss, '.ec-set-unit'))
    && /font-size:\s*22rpx/.test(sepBase));
  ck('删除模式不隐藏 WXML 中的 × 分隔符节点',
    /class="ec-set-sep">×<\/view>/.test(wxml));
  ck('日间主题仍覆盖组块/数值/单位配色(删除模式沿用)',
    /\.page\.theme-day \.ec-set-item\s*\{/.test(wxss)
    && /\.page\.theme-day \.ec-set-val\s*\{/.test(wxss)
    && /\.page\.theme-day \.ec-set-unit\s*\{/.test(wxss));

  const mask = cssRule(wxss, '.delete-mode-mask');
  const maskZ = parseFloat(cssProp(mask, 'z-index'));
  const track = cssRule(wxss, '.exercise-card-track.is-delete-mode');
  const trackZ = parseFloat(cssProp(track, 'z-index'));
  ck('遮罩 position: fixed 铺满视口',
    /position:\s*fixed/.test(mask) && /top:\s*0/.test(mask) && /bottom:\s*0/.test(mask)
    && /left:\s*0/.test(mask) && /right:\s*0/.test(mask));
  ck('活动卡片 z-index 高于遮罩(卡片内按钮仍可点)',
    Number.isFinite(trackZ) && Number.isFinite(maskZ) && trackZ > maskZ,
    `track=${trackZ} mask=${maskZ}`);
  ck('遮罩层级高于固定顶栏/底栏(999), 点它们也先退出删除模式', maskZ > 999);
  ck('卡片轨道仍是 position: relative(z-index 生效前提)',
    /position:\s*relative/.test(cssRule(wxss, '.exercise-card-track')));
}

console.log('\n════ 3) 文案 i18n 与交互口径: 点击即删无确认弹框 ════');
{
  for (const k of ['DELETE_SET_FAILED', 'DELETE_SET_DONE']) {
    ck(`zh/en 都有 ${k}`, typeof zh[k] === 'string' && zh[k].length > 0
      && typeof en[k] === 'string' && en[k].length > 0);
  }
  ck('中英文词条 key 集合一致(无漏翻)',
    Object.keys(zh).sort().join(',') === Object.keys(en).sort().join(','));
  ck('index.js 删除链路不再使用确认框词条 DELETE_SET_CONFIRM / DELETE_SET_TITLE',
    !/DELETE_SET_CONFIRM|DELETE_SET_TITLE/.test(indexJs));
  ck('确认框词条已从 zh/en locale 彻底清理(不再留死词条)',
    !/DELETE_SET_CONFIRM|DELETE_SET_TITLE/.test(zhSrc) && !/DELETE_SET_CONFIRM|DELETE_SET_TITLE/.test(enSrc));
  ck('成功/失败 toast 词条区分清楚(已删除 ≠ 删除失败)',
    zh.DELETE_SET_DONE !== zh.DELETE_SET_FAILED && en.DELETE_SET_DONE !== en.DELETE_SET_FAILED);
  ck('index.wxml 新增标签不使用中文硬编码', !/delete-mode-mask[\s\S]{0,120}[\u4e00-\u9fa5]/.test(wxml));
}

console.log('\n════ 4) 静态 JS 接线 ════');
{
  ck('data 里有 deleteExerciseId 初始为 null(单值状态)',
    /deleteExerciseId:\s*null/.test(indexJs));
  ck('进入删除模式前先 await _flushSetEdit(行内编辑先落库)',
    /async onDeleteModeTap\(e\)[\s\S]{0,700}if \(this\.data\.editingSetId != null\) \{\s*await this\._flushSetEdit\(\);/.test(indexJs));
  ck('再次点击同一个垃圾桶退出删除模式',
    /async onDeleteModeTap\(e\)[\s\S]{0,400}Number\(this\.data\.deleteExerciseId\) === exerciseId[\s\S]{0,120}_exitDeleteMode\(\)/.test(indexJs));
  const onDeleteSetTapBody = ((indexJs.match(/onDeleteSetTap\(e\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '')
    .replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  ck('点击即删: onDeleteSetTap 不调用 wx.showModal, 直接 return this._doDeleteSet(...)',
    !!onDeleteSetTapBody && !/showModal/.test(onDeleteSetTapBody)
    && /return this\._doDeleteSet\(setId, exId, sessionId\);/.test(onDeleteSetTapBody));
  ck('删除链路中没有 delete-set 确认弹框拦截(wx.showModal 不再用于删除确认)',
    !/wx\.showModal\(\{[\s\S]{0,260}DELETE_SET_TITLE/.test(indexJs));
  ck('删除调用走真实后端 exercise.delete(id, session_id)',
    /api\.callCloud\('exercise\.delete',\s*\{\s*id:\s*setId,\s*session_id:\s*sessionId\s*\}\)/.test(indexJs));
  ck('删除后重新拉列表 _loadExerciseGroups(刷新组数/卡路里合计)',
    /_doDeleteSet[\s\S]{0,1600}await this\._loadExerciseGroups\(sessionId\)/.test(indexJs));
  ck('删除成功后先乐观本地移除(_removeSetLocally), 再拉权威列表 → 即时重排/即时刷新',
    /_removeSetLocally\(exerciseId, setId\);[\s\S]{0,400}await this\._loadExerciseGroups\(sessionId\)/.test(indexJs));
  const removeLocalBody = (indexJs.match(/_removeSetLocally\(exerciseId, setId\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  ck('乐观移除: 只动被点的那一组(按 setId 过滤), 不误删同组其它记录',
    /filter\(\(s\) => Number\(s\.id\) !== Number\(setId\)\)/.test(removeLocalBody)
    && /Number\(g\.exercise_id\) !== Number\(exerciseId\)/.test(removeLocalBody));
  ck('乐观移除: 按剩余 set 重算组内卡路里与体积(口径与列表加载一致)',
    /calcSetsCalories\(sets, userWeight\)/.test(removeLocalBody)
    && /setVolume\(s\)/.test(removeLocalBody));
  ck('乐观移除: 同步刷新组数/整场卡路里并写回数据',
    /exerciseCount:\s*next\.length/.test(removeLocalBody)
    && /totalCaloriesStr:\s*formatCalories\(totalCal\)/.test(removeLocalBody));
  const doDeleteBody = (indexJs.match(/_doDeleteSet\(setId, exerciseId, sessionId\)\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
  ck('删除成功后给轻量 toast 反馈(DELETE_SET_DONE / 已删除 / Deleted)',
    /await this\._loadExerciseGroups\(sessionId\);[\s\S]{0,320}wx\.showToast\(\{[\s\S]{0,200}DELETE_SET_DONE[\s\S]{0,160}icon:\s*'success'/.test(doDeleteBody));
  ck('删除失败只 toast, 不乐观假删除',
    /_doDeleteSet[\s\S]{0,1200}catch \(err\)[\s\S]{0,220}showToast[\s\S]{0,120}DELETE_SET_FAILED/.test(indexJs));
  ck('删除模式下 onExerciseTap / onSetTap 有守卫(不弹框/不编辑)',
    /onExerciseTap\(e\) \{\s*\/\/[^\n]*\n\s*if \(this\.data\.deleteExerciseId != null\) return;/.test(indexJs)
    && /onSetTap\(e\) \{\s*\/\/[^\n]*\n\s*if \(this\.data\.deleteExerciseId != null\) return;/.test(indexJs));
  ck('onPageScroll / onHide 都会退出删除模式',
    /onPageScroll\(\) \{\s*if \(this\.data\.deleteExerciseId != null\) this\._exitDeleteMode\(\);\s*\}/.test(indexJs)
    && /onHide\(\) \{[\s\S]{0,260}_exitDeleteMode\(\)/.test(indexJs));
  ck('_loadExerciseGroups 在动作被删空时清掉残留 deleteExerciseId',
    /payload\.deleteExerciseId = null;/.test(indexJs));
}

// ════════════════════════════════════════════════════════════════
// 页面级用例: mock wx / api 驱动真实 pages/index/index.js
// ════════════════════════════════════════════════════════════════
const indexPath = path.join(MINI, 'pages/index/index.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.parse('2026-12-22T10:00:00.000Z');
const makeRow = (exerciseId, setId, offset) => ({
  id: setId,
  exercise_id: exerciseId,
  name_zh: `动作${exerciseId}`,
  name_en: `Exercise ${exerciseId}`,
  image_name: '',
  video_name: '',
  weight: 20,
  reps: 10,
  weight_unit: 'kg',
  duration_sec: 0,
  distance_km: 0,
  count_mode: 'weight_reps',
  met: null,
  sec_per_rep: null,
  create_time: new Date(T0 + offset * 60000).toISOString(),
});

function createPageHarness(rows) {
  const runtime = {
    rows: rows.map((r) => ({ ...r })),
    apiCalls: [],
    patches: [],
    modals: [],
    toasts: [],
    failDelete: false,
    failUpdate: false,
    // holdList=true → exercise.list 的回包被扣住不返回, 用来验证"即时刷新"
    // (本地乐观移除先于服务端列表回包生效)
    holdList: false,
    pendingList: [],
  };
  const clone = (v) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  };
  const session = { _id: 'sess1', start_time: '2026-12-22T09:00:00.000Z' };
  const fakeApp = {
    globalData: {
      userWeight: 60,
      videoPrefix: '',
      imagePrefix: '',
      language: 'zh',
      theme: 'night',
      t: zh,
      runningSession: session,
    },
    setRunningSession(s) { fakeApp.globalData.runningSession = s || null; },
  };
  const wxMock = {
    getStorageSync: () => '',
    setStorageSync: () => {},
    removeStorageSync: () => {},
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20 }),
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 24, bottom: 56, left: 300, right: 368, width: 68, height: 32 }),
    nextTick: (cb) => setTimeout(cb, 0),
    showToast: (o) => { runtime.toasts.push(clone(o)); },
    showLoading: () => {},
    hideLoading: () => {},
    createVideoContext: () => ({ stop() {}, play() {}, pause() {} }),
    showModal: (o) => {
      runtime.modals.push(o);
      // 不自动确认: 由用例手动调用 success 模拟取消/确认
    },
    createSelectorQuery: () => {
      const query = {
        in() { return query; },
        selectAll() { return { boundingClientRect() { return this; } }; },
        exec(cb) { setTimeout(() => { if (typeof cb === 'function') cb([[], []]); }, 0); },
      };
      return query;
    },
    request: (req) => {
      const body = req && req.data ? req.data : {};
      const action = body.action;
      runtime.apiCalls.push({ action, data: clone(body) });
      let data = { success: true };
      const finish = () => {
        if (req && typeof req.success === 'function') {
          req.success({ statusCode: 200, data });
        }
      };
      if (action === 'exercise.list') {
        data = { success: true, exercises: runtime.rows.map((r) => ({ ...r })) };
        if (runtime.holdList) {
          // 扣住回包: 用来验证删除后的"即时刷新"不依赖列表回包
          runtime.pendingList.push(finish);
          return;
        }
        finish();
      } else if (action === 'exercise.delete') {
        if (runtime.failDelete) {
          data = { success: false, error: 'boom' };
          finish();
          return;
        }
        runtime.rows = runtime.rows.filter((r) => Number(r.id) !== Number(body.id));
        finish();
      } else if (action === 'exercise.update') {
        if (runtime.failUpdate) {
          data = { success: false, error: 'boom' };
          finish();
          return;
        }
        runtime.rows = runtime.rows.map((r) => {
          if (Number(r.id) !== Number(body.id)) return r;
          return {
            ...r,
            weight: body.weight != null ? body.weight : r.weight,
            reps: body.reps != null ? body.reps : r.reps,
            weight_unit: body.weight_unit || r.weight_unit,
            duration_sec: body.duration_sec != null ? body.duration_sec : r.duration_sec,
            distance_km: body.distance_km != null ? body.distance_km : r.distance_km,
          };
        });
        finish();
      } else if (action === 'exercise.add') {
        const last = [...runtime.rows].reverse().find((r) => Number(r.exercise_id) === Number(body.exercise_id));
        const maxTime = runtime.rows.reduce((m, r) => Math.max(m, Date.parse(r.create_time) || 0), 0);
        runtime.rows.push({
          ...(last || makeRow(body.exercise_id, 0, 0)),
          id: 9000 + runtime.rows.length,
          weight: body.weight,
          reps: body.reps,
          weight_unit: body.weight_unit,
          duration_sec: body.duration_sec || 0,
          distance_km: body.distance_km || 0,
          create_time: new Date(maxTime + 60000).toISOString(),
        });
        finish();
      } else if (action === 'library.detail') {
        data = { success: true, item: null };
        finish();
      } else {
        finish();
      }
    },
  };
  let def = null;
  global.wx = wxMock;
  global.getApp = () => fakeApp;
  global.Page = (opts) => { def = opts; };
  delete require.cache[require.resolve(indexPath)];
  delete require.cache[require.resolve(path.join(MINI, 'utils/api.js'))];
  require(indexPath);
  if (!def) throw new Error('index.js 未通过 Page() 注册');
  const inst = {};
  Object.keys(def).forEach((k) => {
    if (k === 'data') inst.data = clone(def.data || {});
    else if (typeof def[k] === 'function') inst[k] = def[k];
    else inst[k] = def[k];
  });
  inst.setData = function (patch, cb) {
    runtime.patches.push({ keys: Object.keys(patch || {}), data: clone(patch || {}) });
    const p = patch || {};
    Object.keys(p).forEach((key) => {
      if (key.indexOf('.') >= 0) {
        const parts = key.split('.');
        let cur = inst.data;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur[parts[i]]) cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = p[key];
      } else {
        inst.data[key] = p[key];
      }
    });
    if (typeof cb === 'function') cb();
  };
  inst.data.runningSession = session;
  inst.data.currentSessionId = 'sess1';
  inst.data.locale = 'zh';
  inst.data.t = zh;
  return { inst, runtime, fakeApp };
}

const tapEvent = (dataset) => ({ currentTarget: { dataset } });

async function initHarness(rows) {
  const h = createPageHarness(rows);
  await h.inst._loadExerciseGroups('sess1');
  await sleep(15);
  h.inst._stopTimers();
  h.runtime.apiCalls.length = 0;
  h.runtime.patches.length = 0;
  return h;
}

(async () => {
  console.log('\n════ 5) 页面级: 进入/再点退出/互斥/点外面/滚动/页面隐藏 ════');
  {
    const h = await initHarness([
      makeRow(1, 101, 0), makeRow(1, 102, 1),
      makeRow(2, 201, 2),
    ]);
    const { inst } = h;
    ck('初始不在删除模式', inst.data.deleteExerciseId === null);

    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    ck('点卡片 A 垃圾桶 → 进入删除模式(deleteExerciseId=1)',
      inst.data.deleteExerciseId === 1);

    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    ck('再次点同一个垃圾桶 → 退出删除模式',
      inst.data.deleteExerciseId === null);

    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    await inst.onDeleteModeTap(tapEvent({ exid: 2 }));
    ck('进入卡片 B 删除模式时 A 自动退出(同一时刻只有一个)',
      inst.data.deleteExerciseId === 2);
    const activeCount = (inst.data.exerciseGroups || [])
      .filter((g) => g.exercise_id === inst.data.deleteExerciseId).length;
    ck('状态只有一个 exid → 不可能两个卡片同时 active', activeCount === 1);

    inst.onDeleteModeExit(tapEvent({}));
    ck('点模块外(遮罩) → 退出删除模式', inst.data.deleteExerciseId === null);
    const patchCountBefore = h.runtime.patches.length;
    inst.onDeleteModeExit(tapEvent({}));
    ck('退出幂等: 已退出后再触发不再 setData',
      h.runtime.patches.length === patchCountBefore && inst.data.deleteExerciseId === null);

    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    inst.onPageScroll();
    ck('滚动 onPageScroll → 退出删除模式', inst.data.deleteExerciseId === null);

    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    inst.onHide();
    ck('切走 onHide → 退出删除模式', inst.data.deleteExerciseId === null);

    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    inst.onExerciseTap(tapEvent({ item: inst.data.exerciseGroups[0] }));
    ck('删除模式下点卡片本体 → 不打开编辑弹框, 也不退出删除模式',
      inst.data.showEditModal === false && inst.data.deleteExerciseId === 1);
    inst.onSetTap(tapEvent({ setid: 101 }));
    ck('删除模式下点某组本体 → 不进入行内编辑',
      inst.data.editingSetId == null && inst.data.deleteExerciseId === 1);
    inst._stopTimers();
  }

  console.log('\n════ 6) 页面级: 行内编辑先落库再进入删除模式 ════');
  {
    const h = await initHarness([
      makeRow(1, 101, 0), makeRow(1, 102, 1),
      makeRow(2, 201, 2),
    ]);
    const { inst, runtime } = h;
    // 模拟用户点了 A 的第 1 组进入编辑, 改了重量还没失焦保存
    inst.onSetTap(tapEvent({ setid: 101 }));
    ck('前置: 进入行内编辑态', inst.data.editingSetId === 101);
    inst.onSetFieldInput({ currentTarget: { dataset: { field: 'weight' } }, detail: { value: '35' } });
    await inst.onDeleteModeTap(tapEvent({ exid: 2 }));
    const upd = runtime.apiCalls.find((c) => c.action === 'exercise.update');
    const updIdx = runtime.apiCalls.findIndex((c) => c.action === 'exercise.update');
    const listIdx = runtime.apiCalls.findIndex((c, i) => i > updIdx && c.action === 'exercise.list');
    ck('进入删除模式前先调 exercise.update 保存草稿',
      !!upd && Number(upd.data.id) === 101 && Number(upd.data.weight) === 35,
      upd ? JSON.stringify(upd.data) : '无 update 调用');
    ck('保存后重新拉列表, 编辑态清空, 再进入 B 的删除模式',
      listIdx > updIdx && inst.data.editingSetId === null
      && inst.data.deleteExerciseId === 2);
    const row101 = runtime.rows.find((r) => Number(r.id) === 101);
    ck('草稿重量已真实落库(35 未丢失)', row101 && Number(row101.weight) === 35);
    ck('刷新后的列表里该组重量为 35(不是旧值 20)',
      inst.data.exerciseGroups.some((g) => g.sets.some((s) => Number(s.id) === 101 && Number(s.weight) === 35)));
    inst._stopTimers();
  }

  console.log('\n════ 7) 页面级: 点 X 即删(无确认框) → 重排组号/刷新组数卡路里/成功 toast ════');
  {
    const h = await initHarness([
      makeRow(1, 101, 0), makeRow(1, 102, 1), makeRow(1, 103, 2),
      makeRow(2, 201, 3),
    ]);
    const { inst, runtime } = h;
    const beforeA = inst.data.exerciseGroups.find((g) => g.exercise_id === 1);
    const beforeCalA = beforeA.totalCalories;
    const beforeTotalStr = inst.data.totalCaloriesStr;
    const beforeOrder = inst.data.exerciseGroups.map((g) => g.exercise_id);
    ck('前置: 进入 A 删除模式', (await inst.onDeleteModeTap(tapEvent({ exid: 1 })), inst.data.deleteExerciseId === 1));
    runtime.modals.length = 0;
    runtime.toasts.length = 0;
    runtime.apiCalls.length = 0;

    // 点中间第 2 组 X → 不再弹确认框, 直接删除当前点击的这一组
    await inst.onDeleteSetTap(tapEvent({ exid: 1, setid: 102, setindex: 2 }));
    ck('点第 2 组的 X → 不弹二次确认框(wx.showModal 0 次)', runtime.modals.length === 0);
    const delCalls = runtime.apiCalls.filter((c) => c.action === 'exercise.delete');
    ck('点击即调后端 exercise.delete, 参数 id=102 + session_id=sess1(只删当前组)',
      delCalls.length === 1 && Number(delCalls[0].data.id) === 102
      && delCalls[0].data.session_id === 'sess1',
      delCalls.length ? JSON.stringify(delCalls[0].data) : '无 delete 调用');
    const delIdx = runtime.apiCalls.findIndex((c) => c.action === 'exercise.delete');
    const listIdx = runtime.apiCalls.findIndex((c, i) => i > delIdx && c.action === 'exercise.list');
    ck('删除后重新拉 exercise.list 刷新界面', listIdx > delIdx);
    ck('删除成功给轻量 toast「已删除」+ success 图标',
      runtime.toasts.some((t) => t.title === (zh.DELETE_SET_DONE || '已删除') && t.icon === 'success'));
    const afterA = inst.data.exerciseGroups.find((g) => g.exercise_id === 1);
    ck('只删第 2 组: 相邻的第 1/3 组不受影响(剩 101,103)',
      afterA && afterA.sets.map((s) => Number(s.id)).join(',') === '101,103');
    const nums = afterA ? afterA.sets.map((s, i) => `${i + 1}:${Number(s.id)}`).join(',') : '';
    ck('组号连续重排(WXML index+1): 原第 3 组顶到第 2 组 → 1:101,2:103',
      nums === '1:101,2:103', nums);
    ck('组数刷新: A 从 3 组变 2 组(页面上 item.sets.length 驱动)',
      afterA && afterA.sets.length === 2);
    ck('单组卡路里合计刷新: A 的 totalCalories 变小',
      afterA && afterA.totalCalories < beforeCalA,
      `${beforeCalA} → ${afterA && afterA.totalCalories}`);
    ck('会话卡路里合计 totalCaloriesStr 跟着更新',
      inst.data.totalCaloriesStr !== beforeTotalStr,
      `${beforeTotalStr} → ${inst.data.totalCaloriesStr}`);
    ck('列表顺序不变(重排口径未被删除影响)',
      inst.data.exerciseGroups.map((g) => g.exercise_id).join(',') === beforeOrder.join(','));
    ck('删完还有记录 → 删除模式保持(可继续删), 被删组已从数据消失',
      inst.data.deleteExerciseId === 1 && !afterA.sets.some((s) => Number(s.id) === 102));
    ck('被删的记录确实只从数据源移除了 102',
      runtime.rows.map((r) => Number(r.id)).join(',') === '101,103,201');

    // 继续删 A 的第 1 组(101) → 剩原第 3 组(103), 组号顶到 1
    await inst.onDeleteSetTap(tapEvent({ exid: 1, setid: 101, setindex: 1 }));
    const afterA2 = inst.data.exerciseGroups.find((g) => g.exercise_id === 1);
    ck('再删 101 → A 剩 1 组(103), 组号重排为 1:103',
      afterA2 && afterA2.sets.map((s, i) => `${i + 1}:${Number(s.id)}`).join(',') === '1:103');
    ck('仍有剩余组 → 删除模式保持', inst.data.deleteExerciseId === 1);

    // 删掉 A 的最后一条(103) → 整张卡片消失 → 自动退出删除模式
    await inst.onDeleteSetTap(tapEvent({ exid: 1, setid: 103, setindex: 1 }));
    ck('删掉某动作最后一条记录 → 该动作卡片消失',
      !inst.data.exerciseGroups.some((g) => g.exercise_id === 1));
    ck('卡片消失后自动退出删除模式(无残留遮罩/X 状态)',
      inst.data.deleteExerciseId === null);
    ck('动作数 exerciseCount 刷新为 1',
      inst.data.exerciseCount === 1 && inst.data.exerciseGroups.length === 1);
    const totalCal = inst.data.exerciseGroups.reduce((s, g) => s + (g.totalCalories || 0), 0);
    ck('删除后总卡路里与剩余动作卡路里合计一致',
      String(inst.data.totalCaloriesStr) === String(Math.round(totalCal * 10) / 10).replace(/\.0$/, '')
      || inst.data.totalCaloriesStr === require(path.join(MINI, 'utils/unit.js')).formatCalories(totalCal));
    ck('整段删除链路始终没有弹过确认框', runtime.modals.length === 0);
    ck('每次成功删除都给「已删除」toast(3 次)',
      runtime.toasts.filter((t) => t.title === (zh.DELETE_SET_DONE || '已删除') && t.icon === 'success').length === 3);

    // 失败分支: 后端报错 → 不删界面, 留在删除模式并 toast 失败, 无确认框
    await inst.onDeleteModeTap(tapEvent({ exid: 2 }));
    runtime.failDelete = true;
    runtime.toasts.length = 0;
    await inst.onDeleteSetTap(tapEvent({ exid: 2, setid: 201, setindex: 1 }));
    ck('删除失败 → 点击同样不弹确认框', runtime.modals.length === 0);
    ck('删除失败 → 列表不变(不假删除)',
      inst.data.exerciseGroups.some((g) => g.exercise_id === 2 && g.sets.length === 1)
      && runtime.rows.some((r) => Number(r.id) === 201));
    ck('删除失败 → 保留删除模式并 toast 失败提示',
      inst.data.deleteExerciseId === 2
      && runtime.toasts.some((t) => t.title === zh.DELETE_SET_FAILED));
    ck('删除失败 → 不显示成功 toast',
      !runtime.toasts.some((t) => t.title === (zh.DELETE_SET_DONE || '已删除') || t.icon === 'success'));
    inst._stopTimers();
  }

  console.log('\n════ 8) 页面级: 英文 locale 点击即删文案 + 「+」先退出删除模式 ════');
  {
    const h = await initHarness([makeRow(1, 101, 0), makeRow(1, 102, 1)]);
    const { inst, runtime } = h;
    inst.data.locale = 'en';
    inst.data.t = en;
    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    runtime.toasts.length = 0;
    runtime.modals.length = 0;
    await inst.onDeleteSetTap(tapEvent({ exid: 1, setid: 101, setindex: 1 }));
    ck('英文 locale: 点 X 同样不弹确认框', runtime.modals.length === 0);
    ck('英文 locale: 删除成功 toast 用英文「Deleted」+ success 图标',
      runtime.toasts.some((t) => t.title === (en.DELETE_SET_DONE || 'Deleted') && t.icon === 'success'));
    ck('英文 locale 删除只删当前组: 剩第 2 组(id=102), 删除模式保持',
      inst.data.exerciseGroups.some((g) => g.exercise_id === 1
        && g.sets.length === 1 && Number(g.sets[0].id) === 102)
      && inst.data.deleteExerciseId === 1);
    // 「+」在删除模式下点击 → 先退出删除模式再新增(重排动画按正常双列布局量)
    await inst.onAddSetTap(tapEvent({ exid: 1 }));
    ck('删除模式下点「+」新增一组 → 先退出删除模式',
      inst.data.deleteExerciseId === null);
    ck('「+」正常新增并刷新列表(组数 1→2)',
      runtime.apiCalls.some((c) => c.action === 'exercise.add')
      && inst.data.exerciseGroups.find((g) => g.exercise_id === 1).sets.length === 2);
    inst._stopTimers();
  }

  console.log('\n════ 9) 即时刷新: 列表回包未到时, 组号已重排 / 计数已刷新 ════');
  {
    const h = await initHarness([
      makeRow(1, 101, 0), makeRow(1, 102, 1), makeRow(1, 103, 2),
      makeRow(2, 201, 3),
    ]);
    const { inst, runtime } = h;
    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    const beforeCalStr = inst.data.totalCaloriesStr;
    const beforeCal = inst.data.exerciseGroups.find((g) => g.exercise_id === 1).totalCalories;
    // 扣住 exercise.list 回包 → 只剩后端 delete 的回包会到
    runtime.holdList = true;
    runtime.toasts.length = 0;
    inst.onDeleteSetTap(tapEvent({ exid: 1, setid: 102, setindex: 2 }));
    await sleep(15);
    const mid = inst.data.exerciseGroups.find((g) => g.exercise_id === 1);
    ck('列表回包未到 → 该组已从本地数据消失(乐观移除, 不等回包)',
      !!mid && mid.sets.map((s) => Number(s.id)).join(',') === '101,103',
      mid ? mid.sets.map((s) => Number(s.id)).join(',') : '无');
    ck('列表回包未到 → 组号已连续重排(1:101, 2:103)',
      !!mid && mid.sets.map((s, i) => `${i + 1}:${Number(s.id)}`).join(',') === '1:101,2:103');
    ck('列表回包未到 → 组数已减 1(3→2, 页面 item.sets.length 直接驱动)',
      !!mid && mid.sets.length === 2);
    ck('列表回包未到 → 单组卡路里已按剩余 set 重算(变小)',
      !!mid && mid.totalCalories < beforeCal,
      `${beforeCal} → ${mid && mid.totalCalories}`);
    ck('列表回包未到 → 整场卡路里 totalCaloriesStr 已刷新',
      inst.data.totalCaloriesStr !== beforeCalStr,
      `${beforeCalStr} → ${inst.data.totalCaloriesStr}`);
    ck('列表回包未到 → 动作数不变(只删了一组, 卡片还在)', inst.data.exerciseCount === 2);
    ck('列表回包未到 → 删除模式保持(还能继续删下一组)', inst.data.deleteExerciseId === 1);

    // 放行被扣住的列表回包 → 权威数据覆盖后仍一致
    runtime.holdList = false;
    const pending = runtime.pendingList.splice(0);
    pending.forEach((fn) => fn());
    await sleep(20);
    const after = inst.data.exerciseGroups.find((g) => g.exercise_id === 1);
    ck('列表回包到达 → 权威数据与服务端一致(101,103)',
      !!after && after.sets.map((s) => Number(s.id)).join(',') === '101,103');
    ck('列表回包到达 → 组号仍连续(1:101, 2:103)',
      !!after && after.sets.map((s, i) => `${i + 1}:${Number(s.id)}`).join(',') === '1:101,2:103');
    ck('列表回包到达 → 成功 toast 已给出',
      runtime.toasts.some((t) => t.title === (zh.DELETE_SET_DONE || '已删除') && t.icon === 'success'));
    inst._stopTimers();
  }

  console.log('\n════ 10) 即时刷新: 删掉最后一组 → 卡片消失 + 退出删除模式(不回包也生效) ════');
  {
    const h = await initHarness([makeRow(1, 101, 0), makeRow(2, 201, 1)]);
    const { inst, runtime } = h;
    await inst.onDeleteModeTap(tapEvent({ exid: 1 }));
    runtime.holdList = true;
    inst.onDeleteSetTap(tapEvent({ exid: 1, setid: 101, setindex: 1 }));
    await sleep(15);
    ck('最后一组被删 → 列表回包未到时卡片已消失',
      !inst.data.exerciseGroups.some((g) => g.exercise_id === 1));
    ck('最后一组被删 → 列表回包未到时已退出删除模式(不留遮罩残留)',
      inst.data.deleteExerciseId === null);
    ck('最后一组被删 → 动作数同步减 1', inst.data.exerciseCount === 1);
    runtime.holdList = false;
    runtime.pendingList.splice(0).forEach((fn) => fn());
    await sleep(20);
    ck('列表回包到达 → 仍是同一结果(不反弹)', inst.data.exerciseCount === 1
      && inst.data.deleteExerciseId === null);
    inst._stopTimers();
  }

  console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((err) => {
  console.error('check-delete-mode crashed:', err);
  process.exit(1);
});
