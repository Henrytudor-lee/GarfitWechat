/**
 * 校验「动作库页 + 添加动作弹框」的筛选按钮与练过徽标
 *
 * 覆盖三层:
 *   1) i18n 层: 「练过」「喜爱」中英文词条都在, 且中英词条表对齐
 *   2) 模板层: 徽标走 {{t.TRAINED}}(不是硬编码中文)、筛选按钮是**文字按钮**(不是 ♥ / ☑ 图标)
 *   3) 样式层: 文字按钮放得下文字(flex-shrink:0 / white-space:nowrap / 有内边距),
 *              选中态保留(有 .active 规则), 并且**两个界面样式一致**
 *
 * 另外锁死「肌群面板点外部收起」这条新交互:
 *   · 弹框 sheet 上要有 catchtouchstart + catchtap 两个入口(触摸/点击都要生效)
 *   · 面板本身要 catch 掉事件(点面板不收起)
 *   · 收起逻辑只改 selectedMuscleOpen, 不能顺带关掉整个弹框
 *
 * 用法: node tools/check-library-ui.js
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

const zh = require(path.join(MINI, 'locales/zh.js'));
const en = require(path.join(MINI, 'locales/en.js'));

const read = (p) => fs.readFileSync(path.join(MINI, p), 'utf8');

const LIB_WXML = read('pages/library/index.wxml');
const LIB_WXSS = read('pages/library/index.wxss');
const MOD_WXML = read('components/add-exercise-modal/index.wxml');
const MOD_WXSS = read('components/add-exercise-modal/index.wxss');
const MOD_WJS = read('components/add-exercise-modal/index.js');

// 两个界面都改, 行为/样式必须一致 → 同一套断言跑两遍
const TARGETS = [
  { name: '动作库页', wxml: LIB_WXML, wxss: LIB_WXSS },
  { name: '添加动作弹框', wxml: MOD_WXML, wxss: MOD_WXSS },
];

console.log('\n════ 1) i18n 词条 ════');
ck('zh 有 TRAINED = 练过', zh.TRAINED === '练过', zh.TRAINED);
ck('en 有 TRAINED = Trained', en.TRAINED === 'Trained', en.TRAINED);
ck('zh 有 FAVORITES = 喜爱', zh.FAVORITES === '喜爱', zh.FAVORITES);
ck('en 有 FAVORITES = Favorites', en.FAVORITES === 'Favorites', en.FAVORITES);
const zhKeys = Object.keys(zh).sort();
const enKeys = Object.keys(en).sort();
ck('zh / en 词条完全对齐', JSON.stringify(zhKeys) === JSON.stringify(enKeys),
  `zh=${zhKeys.length} en=${enKeys.length}`);

console.log('\n════ 2) 「练过」徽标(走 i18n, 不硬编码) ════');
for (const t of TARGETS) {
  ck(`${t.name}: 徽标用 {{t.TRAINED}}`, /class="done-badge"[^>]*>\{\{t\.TRAINED\}\}</.test(t.wxml));
  ck(`${t.name}: 不再用 {{t.DONE}}(已完成)`, !/t\.DONE/.test(t.wxml));
  ck(`${t.name}: 模板里没有硬编码「已完成」`, !/已完成/.test(t.wxml));
}

console.log('\n════ 3) 筛选按钮改成文字按钮 ════');
for (const t of TARGETS) {
  ck(`${t.name}: 喜爱按钮是文字 {{t.FAVORITES}}`, /\{\{t\.FAVORITES\}\}/.test(t.wxml));
  ck(`${t.name}: 练过按钮是文字 {{t.TRAINED}}`, /\{\{t\.TRAINED\}\}/.test(t.wxml));
  ck(`${t.name}: 没有 ♥ 图标`, !/♥/.test(t.wxml));
  ck(`${t.name}: 没有 ☑ 图标`, !/[☑✓✔]/.test(t.wxml));
  ck(`${t.name}: 两个按钮各自绑了筛选事件`,
    /bindtap="onFavorFilterTap"/.test(t.wxml) && /bindtap="onPracticedFilterTap"/.test(t.wxml));
  ck(`${t.name}: 沿用 filterFavor / filterPracticed 选中态判断`,
    /filterFavor \? 'active'/.test(t.wxml) && /filterPracticed \? 'active'/.test(t.wxml));
}

console.log('\n════ 4) 文字按钮的样式(放得下文字 + 保留选中态) ════');
// 只取**基础规则**(行首的 .filter-text-btn {...}), 不能误取 .page.theme-day .filter-text-btn {...}
const baseRule = (src, sel) => (src.match(new RegExp(`^${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]*\\}`, 'm')) || [''])[0];
for (const t of TARGETS) {
  const rule = baseRule(t.wxss, '.filter-text-btn');
  ck(`${t.name}: 有 .filter-text-btn 基础规则`, !!rule);
  ck(`${t.name}: 按钮不被压缩(flex-shrink: 0)`, /flex-shrink:\s*0/.test(rule));
  ck(`${t.name}: 文字不换行(white-space: nowrap)`, /white-space:\s*nowrap/.test(rule));
  ck(`${t.name}: 有左右内边距(文字放得下)`, /padding:\s*0\s+\d+rpx/.test(rule));
  ck(`${t.name}: 有最小宽度(短文案也不塌)`, /min-width:\s*\d+rpx/.test(rule));
  ck(`${t.name}: 有固定高度(不错位)`, /height:\s*\d+rpx/.test(rule));
  ck(`${t.name}: 有 .filter-text-btn.active 选中态规则`,
    !!baseRule(t.wxss, '.filter-text-btn.active'));
  ck(`${t.name}: 选中态用高亮底色 + 主色文字`,
    /background/.test(baseRule(t.wxss, '.filter-text-btn.active'))
    && /var\(--primary-text\)/.test(baseRule(t.wxss, '.filter-text-btn.active')));
  ck(`${t.name}: 搜索框可压缩(窄机型不溢出)`, /\.search-input\s*\{[^}]*min-width:\s*0/.test(t.wxss));
  ck(`${t.name}: 旧的图标按钮样式已清掉`, !/filter-icon-btn/.test(t.wxss));
}

console.log('\n════ 5) 两个界面的按钮样式一致 ════');
const libBtn = baseRule(LIB_WXSS, '.filter-text-btn');
const modBtn = baseRule(MOD_WXSS, '.filter-text-btn');
const pick = (src, re) => (src.match(re) || [''])[0];
// ⚠️ 2026-12-13 P3: 原来只比 4 个属性 → 底色/内边距/字重各写一套也没人发现
//   (模拟器实测常态底色 库页 rgb(56,56,56) vs 弹框 rgb(43,43,43))
['height', 'font-size', 'border-radius', 'min-width', 'background', 'color', 'padding', 'font-weight', 'line-height']
  .forEach((prop) => {
    const a = pick(libBtn, new RegExp(`${prop}:\\s*[^;]+;`));
    const b = pick(modBtn, new RegExp(`${prop}:\\s*[^;]+;`));
    ck(`两处 ${prop} 相同`, a && a === b, `库=${a || '无'} 弹框=${b || '无'}`);
  });
const libActiveBtn = baseRule(LIB_WXSS, '.filter-text-btn.active');
const modActiveBtn = baseRule(MOD_WXSS, '.filter-text-btn.active');
ck('两处都有 .filter-text-btn.active 规则',
  !!libActiveBtn && !!modActiveBtn);
['background', 'color', 'border-color'].forEach((prop) => {
  const a = pick(libActiveBtn, new RegExp(`${prop}:\\s*[^;]+;`));
  const b = pick(modActiveBtn, new RegExp(`${prop}:\\s*[^;]+;`));
  ck(`两处选中态 ${prop} 相同`, a && a === b, `库=${a || '无'} 弹框=${b || '无'}`);
});
// ⚠️ 2026-12-13 P2: 选中态的 background 必须压得住夜间主题规则
ck('两处选中态的 background 都带 !important(否则只剩绿字没底色)',
  /background:[^;]*!important/.test(libActiveBtn) && /background:[^;]*!important/.test(modActiveBtn));

console.log('\n════ 6) 肌群面板: 点外部收起(2026-12-13 P0 修复后的结构) ════');
// ⚠️ 2026-12-13: 原来这里断言的是「.modal-sheet 挂 catchtap + catchtouchstart」,
//    而那正是 P0 回归的根因 —— 祖先 catch 掉 touchstart 后, tap 的派发目标被上提,
//    弹框内所有子元素都收不到 tap(模拟器实测: 弹框内全部点不动)。
//    现在改成「同级的两层」: 遮罩点击层(.modal-dismiss) + 肌群面板拦截层(.muscle-backdrop),
//    .modal-sheet 上不再挂任何 catchtouchstart / catchtap。
ck('弹框 sheet 不再挂 catchtouchstart(会吞掉子元素 tap 的元凶)',
  !/class="modal-sheet"[^>]*catchtouchstart/.test(MOD_WXML));
ck('弹框 sheet 不再挂 catchtap(改用同级的点击拦截层)',
  !/class="modal-sheet"[^>]*catchtap/.test(MOD_WXML));
ck('遮罩点击层(.modal-dismiss)用 bindtap 关闭弹框',
  /class="modal-dismiss"[^>]*bindtap="onMaskTap"/.test(MOD_WXML));
ck('.modal-mask 本身不再直接绑 onMaskTap(否则弹框内点击会冒泡关弹框)',
  !/class="modal-mask"[^>]*bindtap="onMaskTap"/.test(MOD_WXML));
ck('肌群面板外部有独立拦截层(.muscle-backdrop)',
  /class="muscle-backdrop"[^>]*bindtap="onMuscleBackdropTap"/.test(MOD_WXML));
ck('肌群面板自身 catch 掉事件(点面板不收起)',
  /class="muscle-sidebar"[^>]*catchtap="stopTap"/.test(MOD_WXML));
ck('「肌群」按钮用 catchtap(展开/收起)',
  /class="header-btn"[^>]*catchtap="toggleMuscleMenu"/.test(MOD_WXML));
ck('JS 有 onMuscleBackdropTap 收起入口',
  /onMuscleBackdropTap\(\)\s*\{[^}]*_collapseMuscleMenu\(\)/.test(MOD_WJS));
ck('JS 不再有 onSheetTouchStart / onSheetTap(容器兜底已删)',
  !/onSheetTouchStart\s*\(/.test(MOD_WJS) && !/onSheetTap\s*\(/.test(MOD_WJS));
ck('JS 有 stopTap 空实现(只拦事件)', /stopTap\(\)\s*\{\s*\}/.test(MOD_WJS));
ck('收起逻辑只改 selectedMuscleOpen',
  /_collapseMuscleMenu\(\)\s*\{[^}]*selectedMuscleOpen:\s*false/.test(MOD_WJS));
ck('收起逻辑不会顺带关掉整个弹框',
  !/_collapseMuscleMenu[\s\S]{0,200}(closeModal|triggerEvent\('close'\))/.test(MOD_WJS));
ck('收起逻辑有幂等保护(不在展开时不 setData)',
  /if \(!this\.data\.selectedMuscleOpen\) return;/.test(MOD_WJS));
ck('点遮罩仍然关闭整个弹框(老行为不回归)', /onMaskTap\(\)\s*\{\s*this\.closeModal\(\);/.test(MOD_WJS));
ck('原有 closeMuscleMenu / toggleMuscleMenu 仍在',
  /closeMuscleMenu\(\)/.test(MOD_WJS) && /toggleMuscleMenu\(\)/.test(MOD_WJS));

console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
process.exit(fail === 0 ? 0 : 1);
