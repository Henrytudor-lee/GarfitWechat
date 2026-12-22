/**
 * 校验「训练中悬浮球 · 能量环动效」重做
 *
 * 覆盖五层:
 *   1) WXML 图层结构: 外圈能量环(轨道 + 旋转转子 + 主环 + 柔光) / 球内单层辉光 / logo / 计时;
 *      旧的电弧层(orb-aura / orb-ripple / orb-logo-flash)彻底移除; 动画层只在 hasSession 时渲染
 *   2) WXSS 关键帧与性能: 所有 @keyframes 只允许 transform / opacity / filter / background-position;
 *      外圈是带厚度径向衰减的 conic-gradient + 多层 radial mask; 节奏统一 4.8s; 无高频闪烁;
 *      有 prefers-reduced-motion 降级
 *   3) 节拍关系: 各图层同一周期, 蓄能 → 释出(能量环自身扩散) → 回落; 静息 idle 无任何 animation
 *   4) 主题: 夜间/日间两套变量 + theme-day 覆盖(含白底上的文字/光环配色)
 *   5) 交互回归(实际执行 index.js): 拖拽阈值与吸附、tap 触发 orb-tap、计时格式化、idle/active 切换
 *
 * 用法: node tools/check-orb-motion.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'miniprogram/components/session-orb');

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

const wxmlRaw = fs.readFileSync(path.join(DIR, 'index.wxml'), 'utf8');
const wxssRaw = fs.readFileSync(path.join(DIR, 'index.wxss'), 'utf8');
const jsRaw = fs.readFileSync(path.join(DIR, 'index.js'), 'utf8');
const previewSrc = fs.readFileSync(path.join(ROOT, 'tools/preview-orb-animation.js'), 'utf8');

const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

const wxml = stripHtmlComments(wxmlRaw);
const css = stripCssComments(wxssRaw);
const jsStripped = stripJsComments(jsRaw);

/** 从 css 中按 '{' 位置取出配对花括号内的内容 */
function matchBrace(str, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

// ════════════════════════════════════════════════════════════
console.log('\n════ 1) WXML 图层结构 & 旧动效清理 ════');
{
  ck('根节点仍是 session-orb, 保留 active/idle 切换',
    /class="session-orb \{\{hasSession \? 'active' : 'idle'\}\}/.test(wxml));
  ck('根节点新增 theme-day 绑定(复用现有 theme 属性, 未改对外接口)',
    /\{\{theme === 'day' \? 'theme-day' : 'theme-night'\}\}/.test(wxml));
  ck('根节点交互事件保持原样(touchstart/move/end/cancel + hover-class)',
    ['catchtouchstart="onTouchStart"', 'catchtouchmove="onTouchMove"',
      'catchtouchend="onTouchEnd"', 'catchtouchcancel="onTouchEnd"',
      'hover-class="orb-tap"'].every((s) => wxml.includes(s)));

  ck('静态能量轨道 .orb-ring-track 始终渲染(idle 也有极淡轮廓)',
    wxml.includes('<view class="orb-ring-track"></view>'));
  ck('旋转转子 .orb-rotor 存在且内含 柔光(.orb-ring-halo) + 主环(.orb-ring)',
    /class="orb-rotor"[\s\S]*?class="orb-ring-halo"[\s\S]*?class="orb-ring"/.test(wxml));
  ck('柔光在主环下层(先 halo 再 ring, ring 更清晰)',
    wxml.indexOf('class="orb-ring-halo"') < wxml.indexOf('class="orb-ring"'));
  ck('球内仅一层辉光: .orb-clip > .orb-glow',
    /class="orb-clip">\s*<view class="orb-glow"><\/view>\s*<\/view>/.test(wxml));
  ck('logo 与计时仍在 .orb-content 内(active 态)',
    /class="orb-content"[\s\S]*?class="orb-logo"[\s\S]*?class="orb-time">\{\{durationDisplay\}\}/.test(wxml));
  ck('idle 态内容保持(仅 logo 反色图)',
    /<block wx:else>[\s\S]*?orb-logo-idle[\s\S]*?<\/block>/.test(wxml));

  ck('旧外圈旋转弧 .orb-aura 已移除', !wxml.includes('orb-aura') && !css.includes('orb-aura'));
  ck('旧双冲击波 .orb-ripple 已移除', !wxml.includes('orb-ripple') && !css.includes('orb-ripple'));
  ck('旧白闪层 .orb-logo-flash 已移除', !wxml.includes('orb-logo-flash') && !css.includes('orb-logo-flash'));

  // 动画层必须全部在 hasSession 的第一个 block 里 (idle 不渲染 → 天然无动效)
  const animBlockMatch = wxml.match(/<block wx:if="\{\{hasSession\}\}">([\s\S]*?)<\/block>/);
  const animBlock = animBlockMatch ? animBlockMatch[1] : '';
  ck('动画层(转子/主环/柔光/球内辉光)全部包在 wx:if="{{hasSession}}" 内',
    ['orb-rotor', 'orb-ring-halo', 'orb-ring', 'orb-clip', 'orb-glow'].every((c) => animBlock.includes(c)));
  ck('静态轨道在 hasSession 块之外(两种状态都存在, 靠样式区分是否动画)',
    wxml.indexOf('orb-ring-track') < wxml.indexOf('<block wx:if="{{hasSession}}">'));
  const elseBlock = (wxml.match(/<block wx:else>([\s\S]*?)<\/block>/) || ['', ''])[1];
  ck('idle 分支不含任何动画图层',
    !['orb-rotor', 'orb-ring"', 'orb-ring-halo', 'orb-clip', 'orb-glow'].some((c) => elseBlock.includes(c)));
  ck('没有新增图片资源(仍只用 /images/logo.png)',
    (wxml.match(/src="\/images\//g) || []).length === 2 && !/https?:\/\//.test(wxml));
}

// ════════════════════════════════════════════════════════════
console.log('\n════ 2) WXSS 关键帧: 只动不触发重排的属性 ════');
const keyframes = {};
{
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  let m;
  while ((m = re.exec(css))) {
    const open = css.indexOf('{', m.index);
    const close = matchBrace(css, open);
    keyframes[m[1]] = css.slice(open + 1, close);
    re.lastIndex = close + 1;
  }
}
const ALLOWED_PROPS = new Set(['transform', 'opacity', 'filter', 'background-position']);
const kfNames = Object.keys(keyframes);
{
  ck('关键帧已解析', kfNames.length >= 6, kfNames.join(', '));
  ck('旧关键帧 orb-rotate / orb-strike / orb-ripple / orb-charge 已清除',
    !['orb-rotate', 'orb-strike', 'orb-ripple', 'orb-charge'].some((n) => keyframes[n]));
  ck('新关键帧齐全: spin / ring-pulse / halo-pulse / track-pulse / glow / logo-breathe',
    ['orb-spin', 'orb-ring-pulse', 'orb-halo-pulse', 'orb-track-pulse', 'orb-glow', 'orb-logo-breathe']
      .every((n) => keyframes[n]));

  let badProps = [];
  for (const [name, body] of Object.entries(keyframes)) {
    const props = [...body.matchAll(/([a-zA-Z-]+)\s*:/g)].map((x) => x[1]);
    for (const p of props) if (!ALLOWED_PROPS.has(p)) badProps.push(`${name}:${p}`);
  }
  ck('所有 @keyframes 只声明 transform / opacity / filter / background-position',
    badProps.length === 0, badProps.join(', '));
  const kfAll = Object.values(keyframes).join('\n');
  ck('关键帧里没有 left/top/width/height/margin/padding 等布局属性',
    !/(?:^|[;{\s])(left|top|right|bottom|width|height|margin|padding|font-size|line-height)\s*:/.test(kfAll));

  // 主环: transform 同时承担旋转(转子)与自身扩张; glow 用 transform+opacity
  ck('orb-spin 是 0→360deg 纯旋转',
    /from\s*\{\s*transform:\s*rotate\(0deg\);?\s*\}/.test(keyframes['orb-spin'])
    && /to\s*\{\s*transform:\s*rotate\(360deg\);?\s*\}/.test(keyframes['orb-spin']));
  const ringKf = keyframes['orb-ring-pulse'] || '';
  const ringScales = [...ringKf.matchAll(/scale\(([\d.]+)\)/g)].map((x) => parseFloat(x[1]));
  ck('能量环自身承担冲击波式扩张(最大 scale ≥ 1.10 后回落)',
    Math.max(...ringScales) >= 1.1 && Math.min(...ringScales) <= 1.0,
    `max=${Math.max(...ringScales)} min=${Math.min(...ringScales)}`);
  ck('能量环扩张时同步淡出(在不可见处复位), 不乱飞',
    /8[0-9]%\s*\{[^}]*opacity:\s*0;[^}]*\}/.test(ringKf)
    && /8[0-9]%\s*\{[^}]*scale\(0\.98/.test(ringKf));
  const haloKf = keyframes['orb-halo-pulse'] || '';
  const haloScales = [...haloKf.matchAll(/scale\(([\d.]+)\)/g)].map((x) => parseFloat(x[1]));
  ck('外溢柔光随主环一同扩张(尺度更大更淡)',
    Math.max(...haloScales) >= Math.max(...ringScales));
  const trackKf = keyframes['orb-track-pulse'] || '';
  ck('静态轨道只做 opacity 呼吸', /opacity\s*:/.test(trackKf) && !/transform\s*:/.test(trackKf));

  const glowKf = keyframes['orb-glow'] || '';
  const glowOps = [...glowKf.matchAll(/opacity:\s*([\d.]+)/g)].map((x) => parseFloat(x[1]));
  const glowScales = [...glowKf.matchAll(/scale\(([\d.]+)\)/g)].map((x) => parseFloat(x[1]));
  ck('球内辉光只做柔和呼吸: opacity ≤ 0.7, scale ≤ 1.06 (无刺眼闪烁)',
    Math.max(...glowOps) <= 0.7 && Math.max(...glowScales) <= 1.06 && Math.min(...glowOps) >= 0.15,
    `opacity ${Math.min(...glowOps)}~${Math.max(...glowOps)}, scale ${Math.min(...glowScales)}~${Math.max(...glowScales)}`);
  ck('辉光是缓慢起落(≤7 个关键帧, 0% 与 100% 闭合)',
    (glowKf.match(/%\s*\{/g) || []).length <= 7 && /0%\s*\{\s*opacity:\s*([\d.]+);[^}]*\}/.test(glowKf)
    && /100%\s*\{\s*opacity:\s*([\d.]+);[^}]*\}/.test(glowKf));

  const logoKf = keyframes['orb-logo-breathe'] || '';
  const logoScales = [...logoKf.matchAll(/scale\(([\d.]+)\)/g)].map((x) => parseFloat(x[1]));
  ck('logo 只做极轻呼吸(0.95~1.05), 任何时刻都清晰',
    Math.max(...logoScales) <= 1.05 && Math.min(...logoScales) >= 0.95,
    `${Math.min(...logoScales)}~${Math.max(...logoScales)}`);
  ck('logo 关键帧不含 filter / opacity(不会被白闪糊掉)',
    !/filter\s*:/.test(logoKf) && !/opacity\s*:/.test(logoKf));
}

// ════════════════════════════════════════════════════════════
console.log('\n════ 3) WXSS 能量环质感 + 节奏统一 + idle 无动效 ════');
const CYCLE = 4.8;
{
  // 拆出 reduced-motion 块 (其中 animation:none 是合法降级)
  let cssNoMedia = css;
  const mediaIdx = css.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  let mediaCss = '';
  if (mediaIdx >= 0) {
    const open = css.indexOf('{', mediaIdx);
    const close = matchBrace(css, open);
    mediaCss = css.slice(open + 1, close);
    cssNoMedia = css.slice(0, mediaIdx) + css.slice(close + 1);
  }
  // 去掉 keyframes 后的普通规则
  let cssRules = cssNoMedia;
  {
    const re = /@keyframes\s+[\w-]+\s*\{/g;
    let m;
    while ((m = re.exec(cssRules))) {
      const open = cssRules.indexOf('{', m.index);
      const close = matchBrace(cssRules, open);
      cssRules = cssRules.slice(0, m.index) + cssRules.slice(close + 1);
    }
  }

  const rules = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let rm;
  while ((rm = ruleRe.exec(cssRules))) {
    const sel = rm[1].trim().replace(/\s+/g, ' ');
    if (!sel || sel.startsWith('@')) continue;
    rules.push({ sel, body: rm[2] });
  }
  const animDecls = [];
  for (const r of rules) {
    const a = r.body.match(/(?:^|;)\s*animation\s*:\s*([^;]+)/);
    if (a) animDecls.push({ sel: r.sel, value: a[1].trim() });
    const delay = r.body.match(/(?:^|;)\s*animation-delay\s*:/);
    if (delay) animDecls.push({ sel: r.sel, value: 'ANIMATION_DELAY' });
  }

  ck('所有 animation 声明都带 infinite(循环)', animDecls.length >= 5
    && animDecls.every((d) => d.value.includes('infinite')));
  const durs = animDecls.map((d) => (d.value.match(/(\d+(?:\.\d+)?)s/) || [])[1]).filter(Boolean);
  ck(`所有图层共用同一周期 ${CYCLE}s`, durs.length === animDecls.length && durs.every((d) => parseFloat(d) === CYCLE),
    durs.join(', '));
  ck('没有 animation-delay 造成错拍', !animDecls.some((d) => d.value === 'ANIMATION_DELAY'));
  ck('周期 ≥ 4s (比旧外圈 1.5s 更慢更柔)', durs.every((d) => parseFloat(d) >= 4));
  ck('转子(orb-spin)用 linear 匀速; 其余能量/呼吸层用 ease-in-out',
    animDecls.some((d) => /orb-spin/.test(d.value) && /linear/.test(d.value))
    && animDecls.filter((d) => /orb-(ring-pulse|halo-pulse|glow|logo-breathe|track-pulse)/.test(d.value))
      .every((d) => /ease-in-out/.test(d.value)));
  const animNames = animDecls.map((d) => (d.value.match(/orb-[\w-]+/) || [])[0]).filter(Boolean);
  ck('每个 animation 引用的关键帧都存在',
    animNames.every((n) => keyframes[n]));
  ck('每个关键帧都被 animation 引用(无死代码)',
    Object.keys(keyframes).every((n) => animNames.includes(n)));

  // idle: 任何带 idle 的选择器都不能有 animation; 只有 active 下的轨道/呼吸层动画
  ck('idle 相关规则不含任何 animation',
    !rules.some((r) => /\.idle\b/.test(r.sel) && /(?:^|;)\s*animation\s*:/.test(r.body)));
  ck('idle 也存在的元素(轨道/logo): animation 限定在 .session-orb.active 之下',
    animDecls.filter((d) => /orb-(track-pulse|logo-breathe)/.test(d.value))
      .every((d) => /\.session-orb\.active/.test(d.sel)),
    animDecls.filter((d) => /orb-(track-pulse|logo-breathe)/.test(d.value)).map((d) => d.sel).join(' | '));
  ck('仅 active 渲染的元素(转子/主环/柔光/球内辉光): 各自绑定对应关键帧',
    rules.some((r) => r.sel === '.orb-rotor' && /animation:\s*orb-spin/.test(r.body))
    && rules.some((r) => r.sel === '.orb-ring' && /animation:\s*orb-ring-pulse/.test(r.body))
    && rules.some((r) => r.sel === '.orb-ring-halo' && /animation:\s*orb-halo-pulse/.test(r.body))
    && rules.some((r) => r.sel === '.orb-glow' && /animation:\s*orb-glow/.test(r.body)));

  // 能量环质感: conic 多段渐变 + 径向软边 mask (内外均有透明衰减)
  const ringRule = rules.find((r) => r.sel === '.orb-ring');
  const haloRule = rules.find((r) => r.sel === '.orb-ring-halo');
  const trackRule = rules.find((r) => r.sel === '.orb-ring-track');
  const ringBody = ringRule ? ringRule.body : '';
  ck('主环用 conic-gradient 做圆周渐变尾迹(多停靠点, 非硬边单弧)',
    /conic-gradient/.test(ringBody) && (ringBody.match(/rgba\(var\(--orb-/g) || []).length >= 8);
  ck('主环具备两种色相层次: 主色 --orb-accent-rgb + 亮端 --orb-hot-rgb',
    ringBody.includes('var(--orb-accent-rgb)') && ringBody.includes('var(--orb-hot-rgb)'));
  ck('主环用 radial-gradient mask 做厚度渐变(含 -webkit-mask + mask)',
    /-webkit-mask:\s*radial-gradient/.test(ringBody) && /mask:\s*radial-gradient/.test(ringBody));
  const ringMask = (ringBody.match(/mask:\s*radial-gradient\(([\s\S]*?)\);/) || [])[1] || '';
  ck('主环径向衰减: 内缘透明 → 峰 → 外缘透明 (软边环带, 不是硬线)',
    /transparent/.test(ringMask) && /#000/.test(ringMask)
    && (ringMask.match(/rgba\(0,\s*0,\s*0,\s*[\d.]+\)/g) || []).length >= 3
    && /transparent[^;]*;?\s*$/.test(ringMask.trim() + ';') === true);
  const ringMaskStops = [...ringMask.matchAll(/([\d.]+)rpx/g)].map((x) => parseFloat(x[1]));
  ck('主环环带有实际厚度(局部径向带 ≥ 8rpx)', ringMaskStops.length >= 5
    && (Math.max(...ringMaskStops) - Math.min(...ringMaskStops)) >= 8,
    `band ${Math.min(...ringMaskStops)}~${Math.max(...ringMaskStops)}rpx`);
  ck('外溢柔光层存在且使用同款 conic + 径向软边 mask',
    haloRule && /conic-gradient/.test(haloRule.body) && /radial-gradient/.test(haloRule.body)
    && /-webkit-mask:\s*radial-gradient/.test(haloRule.body));
  ck('静态轨道始终存在, 基线只有 opacity 无 animation',
    trackRule && !/animation\s*:/.test(trackRule.body) && /opacity:\s*0\.\d+/.test(trackRule.body));
  ck('球内辉光背景使用 --orb-glow-rgb 且由 .orb-clip 裁切',
    rules.some((r) => r.sel === '.orb-glow' && /radial-gradient/.test(r.body) && r.body.includes('var(--orb-glow-rgb)'))
    && rules.some((r) => r.sel === '.orb-clip' && /overflow:\s*hidden/.test(r.body)));

  // 可访问性
  ck('存在 prefers-reduced-motion 降级并停掉 6 个动画',
    mediaCss && ['orb-ring-track', 'orb-rotor', 'orb-ring', 'orb-ring-halo', 'orb-glow', 'orb-logo']
      .every((c) => new RegExp('\\.' + c + '\\b').test(mediaCss))
    && /animation:\s*none/.test(mediaCss));
}

// ════════════════════════════════════════════════════════════
console.log('\n════ 4) 主题: 夜间 / 日间两套配色 ════');
{
  ck('夜间调色盘定义在 .session-orb 上(青柠 204,242,0 + 亮端 + 辉光)',
    /--orb-accent-rgb:\s*204,\s*242,\s*0/.test(css)
    && /--orb-hot-rgb:/.test(css) && /--orb-glow-rgb:/.test(css));
  ck('日间覆盖: .session-orb.theme-day 与 .page.theme-day .session-orb 双通道',
    /\.page\.theme-day\s+\.session-orb,\s*\.session-orb\.theme-day\s*\{/.test(css)
    && /--orb-accent-rgb:\s*122,\s*148,\s*0/.test(css));
  ck('日间白底 active 圆 + 文字改用 --primary-text(对比度)',
    /\.session-orb\.theme-day\.active\s*\{[^}]*background:\s*#ffffff/.test(css)
    && /\.session-orb\.theme-day\s+\.orb-time\s*\{[^}]*color:\s*var\(--primary-text\)/.test(css));
  ck('日间 idle 样式保留(阴影 + logo 不反色)',
    /\.session-orb\.theme-day\.idle\s*\{/.test(css)
    && /\.session-orb\.theme-day\s+\.orb-logo-idle\s*\{[^}]*filter:\s*none/.test(css));
  ck('沿用项目 CSS 变量(--primary / --surface-high / --primary-text)',
    css.includes('var(--primary)') && css.includes('var(--surface-high)') && css.includes('var(--primary-text)'));
  ck('未引入第三方依赖或外部资源', !/https?:\/\//.test(css) && !/url\(/.test(css.replace(/url\(data:/g, '')));
}

// ════════════════════════════════════════════════════════════
console.log('\n════ 5) 交互回归: 直接执行 index.js ════');
{
  let def = null;
  const storage = {};
  const intervals = [];
  const sandbox = {
    getApp: () => ({ globalData: {} }),
    wx: {
      getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667 }),
      getStorageSync: (k) => storage[k],
      setStorageSync: (k, v) => { storage[k] = v; },
    },
    Component: (d) => { def = d; },
    Date, Math,
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: () => {},
    setTimeout: (fn) => { fn(); return 0; },
    console,
  };
  vm.runInNewContext(jsStripped, sandbox, { filename: 'session-orb/index.js' });

  ck('Component 定义成功且对外接口未变(session / theme 属性)',
    !!def && !!def.properties && !!def.properties.session && !!def.properties.theme
    && def.properties.theme.value === 'night');
  ck('事件名 orb-tap 保持不变',
    jsRaw.includes("triggerEvent('orb-tap'") && jsRaw.includes('{ hasSession: this.data.hasSession }'));
  ck('拖拽阈值保持 20rpx', /DRAG_THRESHOLD_RPX\s*=\s*20/.test(jsRaw));

  const makeInst = () => {
    const inst = Object.assign({}, def.methods, {
      data: JSON.parse(JSON.stringify(def.data)),
      events: [],
    });
    inst.setData = function (o) { Object.assign(this.data, o); };
    inst.triggerEvent = function (name, detail) { this.events.push({ name, detail }); };
    return inst;
  };

  // attached: 无 session → idle
  const inst = makeInst();
  def.lifetimes.attached.call(inst);
  ck('attached: 默认 idle 位置(622/1002rpx) 且 hasSession=false',
    inst.data.hasSession === false && inst.data.positionX === 622 && inst.data.positionY === 1002);

  // tap (无位移) → orb-tap
  inst.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }] });
  ck('按下: dragging=true', inst.data.dragging === true);
  inst.onTouchEnd();
  ck('轻点(tap)触发 orb-tap 且 hasSession=false, dragging 复位',
    inst.events.length === 1 && inst.events[0].name === 'orb-tap'
    && inst.events[0].detail.hasSession === false && inst.data.dragging === false);

  // 开始训练 → active
  inst.data.session = { start_time: new Date().toISOString() };
  inst._applySession(inst.data.session);
  ck('进入 active: hasSession=true, 计时开始, 自动避开 fab',
    inst.data.hasSession === true && intervals.length >= 1 && inst.data.positionY !== 1002);

  // 计时格式
  inst.data.session = { start_time: new Date(Date.now() - 65000).toISOString() };
  inst._tick();
  ck('计时显示 65s → 01:05', inst.data.durationDisplay === '01:05');

  // active tap
  const evBefore = inst.events.length;
  inst.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }] });
  inst.onTouchEnd();
  ck('active 轻点触发 orb-tap 且 hasSession=true',
    inst.events.length === evBefore + 1
    && inst.events[inst.events.length - 1].detail.hasSession === true);

  // 拖拽: 位移 > 20rpx → 不触发 tap, 松手吸附到最近边并持久化
  const evBeforeDrag = inst.events.length;
  inst.data.positionX = 300;
  inst.data.positionY = 400;
  inst.onTouchStart({ touches: [{ clientX: 100, clientY: 100 }] });
  inst.onTouchMove({ touches: [{ clientX: 140, clientY: 100 }] }); // dx=80rpx > 20
  ck('拖拽超过阈值后跟随移动(px→rpx ×2)', inst.data.positionX === 380 && inst.data.dragging === true);
  inst.onTouchEnd();
  ck('拖拽松手不触发 orb-tap, 吸附到右侧边(622)并写入 storage',
    inst.events.length === evBeforeDrag && inst.data.positionX === 622
    && storage.orb_position && storage.orb_position.x === 622 && inst.data.dragging === false);

  // 结束训练 → idle 复位并持久化
  intervals.length = 0;
  inst._applySession(null);
  ck('回到 idle: hasSession=false, 计时归零, 位置复位并写入 storage',
    inst.data.hasSession === false && inst.data.durationDisplay === '00:00'
    && inst.data.positionX === 622 && inst.data.positionY === 1002
    && storage.orb_position.y === 1002);
}

// ════════════════════════════════════════════════════════════
console.log('\n════ 6) 预览工具同步 ════');
{
  ck('预览脚本已切换到新结构(轨道/转子/柔光/主环)',
    ['orb-ring-track', 'orb-rotor', 'orb-ring-halo', 'orb-ring', 'orb-glow'].every((c) => previewSrc.includes(c)));
  ck('预览脚本不再引用旧图层(aura / ripple / logo-flash)',
    !/orb-aura|orb-ripple|orb-logo-flash/.test(previewSrc));
  ck('预览时间轴周期与 wxss 一致(4800ms)', /CYCLE_MS\s*=\s*4800/.test(previewSrc));
  ck('预览包含夜间/日间与 idle 态对照舞台',
    previewSrc.includes('ORB_IDLE') && previewSrc.includes('theme-day'));
}

console.log('\n════════════════════════════════════════════════════════════');
console.log(`  结果: ✅ ${pass} 通过 / ❌ ${fail} 失败`);
console.log('════════════════════════════════════════════════════════════');
process.exit(fail ? 1 : 0);
