/**
 * 校验「编辑动作弹层内的训练历史 / 演示视频折叠段」
 *
 * ⚠️ 为什么要写这个脚本:
 *   这个功能的两个核心要求都是**静默失败**型的 —— 界面上看不出错, 只是"没反应":
 *
 *   1) 回填字段名不匹配:
 *      buildApplyPatch 返回的是 **add 弹层的扁平命名**(durationSec / distanceKm),
 *      而 edit 弹层的每个 set 用的是 **per-set 命名**(duration_sec / distance_km)。
 *      直接 setData(patch) → 这两个值写不进 set → 用户点了历史 chip 什么都没发生,
 *      而 setData 不报错。这里把映射表逐条钉死。
 *
 *   2) <video> 不是懒加载:
 *      <video> 是**原生组件**, 会盖住同层的普通 view。弹层一打开就渲染 <video>
 *      → 弹层里的按钮/文本被盖住, 点不到。这里断言收起时 <video> 不可见。
 *
 * 另外还钉住:
 *   - 两个折叠段默认收起(打开弹层零请求)
 *   - 历史按天分组渲染(走 buildHistoryGroups)
 *   - 回填到"最后一组"(设计文档 D7 已拍板)
 *   - i18n zh/en key 一一对应
 *
 * 用法: node tools/check-edit-modal-history.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const MODAL = path.join(MINI, 'components/edit-exercise-modal');

let pass = 0;
let fail = 0;
const ck = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✅ ${label}${extra ? '  ' + extra : ''}`); }
  else { fail++; console.log(`  ❌ ${label}${extra ? '  ' + extra : ''}`); }
};

const hist = require(path.join(MINI, 'utils/exercise-history.js'));
const zh = require(path.join(MINI, 'locales/zh.js'));
const en = require(path.join(MINI, 'locales/en.js'));
const wxml = fs.readFileSync(path.join(MODAL, 'index.wxml'), 'utf8');
const wjs = fs.readFileSync(path.join(MODAL, 'index.js'), 'utf8');
const wxss = fs.readFileSync(path.join(MODAL, 'index.wxss'), 'utf8');
const wjson = JSON.parse(fs.readFileSync(path.join(MODAL, 'index.json'), 'utf8'));

// ────────────────────────────── WXML 解析 ──────────────────────────────
// (沿用 tools/check-count-mode-ui.js 的解析方式: 剥注释 → 切标签 → 建树)

function tokenize(src) {
  const noComment = src.replace(/<!--[\s\S]*?-->/g, '');
  const tokens = [];
  const re = /<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(noComment)) !== null) {
    if (m[4] !== undefined) {
      const text = m[4].trim();
      if (text) tokens.push({ type: 'text', text });
      continue;
    }
    const closing = m[0].startsWith('</');
    const tag = m[1];
    const attrRaw = m[2] || '';
    const selfClosed = m[3] === '/';
    const attrs = {};
    const attrRe = /([\w:.-]+)(?:\s*=\s*"([^"]*)")?/g;
    let a;
    while ((a = attrRe.exec(attrRaw)) !== null) {
      attrs[a[1]] = a[2] !== undefined ? a[2] : '';
    }
    tokens.push({ type: closing ? 'close' : 'open', tag, attrs, selfClosed });
  }
  return tokens;
}

function parse(src) {
  const tokens = tokenize(src);
  const root = { tag: '#root', attrs: {}, children: [], parent: null };
  const stack = [root];
  for (const tk of tokens) {
    if (tk.type === 'text') {
      stack[stack.length - 1].children.push(tk);
      continue;
    }
    if (tk.type === 'open') {
      const node = { tag: tk.tag, attrs: tk.attrs, children: [], parent: stack[stack.length - 1] };
      stack[stack.length - 1].children.push(node);
      if (!tk.selfClosed) stack.push(node);
      continue;
    }
    for (let i = stack.length - 1; i > 0; i--) {
      if (stack[i].tag === tk.tag) { stack.length = i; break; }
    }
  }
  return root;
}

/** 收集所有某标签的节点 */
function findAll(root, tag) {
  const out = [];
  (function walk(node) {
    for (const child of node.children) {
      if (!child.tag || child.type === 'text') continue;
      if (child.tag === tag) out.push(child);
      walk(child);
    }
  })(root);
  return out;
}

/** 某节点子树里的全部文本 */
function textOf(node) {
  let out = '';
  for (const c of node.children) {
    if (c.type === 'text') out += c.text;
    else out += textOf(c);
  }
  return out;
}

/** 收集子树里的所有文本片段(用于找 {{t.XXX}}) */
function collectText(node, out = []) {
  for (const c of node.children) {
    if (c.type === 'text') out.push(c.text);
    else collectText(c, out);
  }
  return out;
}

/** 节点是否有某个 class */
function hasClass(node, cls) {
  const c = node.attrs && node.attrs.class;
  return !!c && c.split(/\s+/).includes(cls);
}

/**
 * 取出 JS 源码里某个方法的方法体({ ... } 部分)
 *
 * ⚠️ 为什么要按方法体切: 组件里**别的**方法(updateSet / deleteSet)
 *    本来就该写 sets[i] = {...}; 如果整文件扫"有没有写已有 set",
 *    就会把合法的改动逻辑也判成"覆盖原组"。
 *    只有"新增一条组"那个方法里不允许写已有 set。
 */
function methodBody(src, name) {
  const start = src.search(new RegExp('\\b' + name + '\\s*\\('));
  if (start < 0) return '';
  let i = src.indexOf('{', start);
  if (i < 0) return '';
  let depth = 0;
  let quote = null;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '/' && src[i + 1] === '/') {           // 行注释
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {           // 块注释
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(src.indexOf('{', start) + 1, i);
    }
  }
  return '';
}

/**
 * 解析 WXSS 的规则块 → [{selector, body}]
 *
 * ⚠️ 必须先剥注释: 注释里经常提到别的类名(比如
 *    "④ .modal-footer flex-shrink:0"), 不剥的话会被当成选择器,
 *    ruleFor('.modal-footer') 会先命中 .modal-sheet 那条规则 → 断言读错属性。
 */
function cssRules(src) {
  const clean = String(src).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(clean)) !== null) {
    out.push({ selector: m[1].trim(), body: m[2] });
  }
  return out;
}

/**
 * 取某个 class 的**主规则**(第一条选择器里正好含这个 class 的规则)
 *
 * ⚠️ 必须整词匹配: .fold 不能匹配到 .fold-body / .fold-scroll / .fold-head
 *    (它们是另一个元素)。日间主题的 ".modal-mask.theme-day .fold" 排在后面,
 *    取第一条就是主规则。
 */
function ruleFor(rules, cls) {
  const re = new RegExp('\\.' + cls + '(?![\\w-])');
  const hit = rules.filter((r) => re.test(r.selector));
  return hit.length ? hit[0] : null;
}

/** 从规则体里取某个属性的值(px/rpx/vh/% 都原样返回字符串) */
function prop(rule, name) {
  if (!rule) return null;
  const m = new RegExp('(?:^|[;{\\s])' + name + '\\s*:\\s*([^;]+)').exec(rule.body);
  return m ? m[1].trim() : null;
}

/**
 * 求值一个 wx:if / wx:elif 表达式(只支持本脚本需要的语法:
 *   变量、字符串、数字、true/false、==、!==、&&、||、!、括号)
 */
function evalExpr(expr, scope) {
  let e = String(expr || '').trim();
  if (!e) return true;
  if (e.startsWith('{{') && e.endsWith('}}')) e = e.slice(2, -2).trim();
  if (!e) return true;

  if (e.startsWith('(') && e.endsWith(')') && balanced(e.slice(1, -1))) {
    return evalExpr(e.slice(1, -1), scope);
  }
  const orParts = splitTop(e, '||');
  if (orParts.length > 1) return orParts.some((p) => evalExpr(p, scope));
  const andParts = splitTop(e, '&&');
  if (andParts.length > 1) return andParts.every((p) => evalExpr(p, scope));
  if (e.startsWith('!')) return !evalExpr(e.slice(1), scope);

  const cmp = /^([\w.]+)\s*(===|!==|==|!=|>|<|>=|<=)\s*(.+)$/.exec(e);
  if (cmp) {
    const [, lhs, op, rhsRaw] = cmp;
    const l = resolve(lhs, scope);
    const r = resolve(rhsRaw, scope);
    switch (op) {
      case '===': case '==': return l === r;
      case '!==': case '!=': return l !== r;
      case '>': return Number(l) > Number(r);
      case '<': return Number(l) < Number(r);
      case '>=': return Number(l) >= Number(r);
      case '<=': return Number(l) <= Number(r);
    }
  }
  return !!resolve(e, scope);
}

function splitTop(str, sep) {
  const out = [];
  let depth = 0, quote = null, cur = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && str.startsWith(sep, i)) {
      out.push(cur); cur = ''; i += sep.length - 1; continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

function balanced(s) {
  let d = 0;
  for (const ch of s) {
    if (ch === '(') d++;
    else if (ch === ')') { d--; if (d < 0) return false; }
  }
  return d === 0;
}

function resolve(token, scope) {
  const t = String(token).trim();
  if (/^'.*'$/.test(t)) return t.slice(1, -1);
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  const parts = t.split('.');
  let cur = scope;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

/**
 * 按 WXML 的真实规则算"这个节点最终是否渲染"
 * (祖先全可见 + 自己可见; wx:else 配对**紧邻的上一个** if/elif)
 */
function computeVisibility(root, scope) {
  const result = new Map();
  (function walk(node, ancestorVisible) {
    // 兄弟链求值
    const show = new Map();
    let chain = null;
    for (const child of node.children) {
      if (!child.tag || child.type === 'text') continue;
      const a = child.attrs || {};
      let visible;
      if (a['wx:if'] !== undefined) {
        visible = evalExpr(a['wx:if'], scope);
        chain = { passed: visible };
      } else if (a['wx:elif'] !== undefined) {
        visible = chain && !chain.passed ? evalExpr(a['wx:elif'], scope) : false;
        if (chain) chain.passed = chain.passed || visible;
      } else if (a['wx:else'] !== undefined) {
        visible = chain && !chain.passed;
        if (chain) chain.passed = true;
      } else {
        visible = true;
        chain = null;
      }
      show.set(child, visible);
    }
    for (const child of node.children) {
      if (!child.tag || child.type === 'text') continue;
      const visible = ancestorVisible && (show.get(child) !== false);
      result.set(child, visible);
      walk(child, visible);
    }
  })(root, true);
  return result;
}

const root = parse(wxml);

// ───────────────────────── 1) 折叠段默认收起 ─────────────────────────
console.log('\n════ 1) 折叠段默认收起(打开弹层零请求) ════');

// data 里的初始值
ck('data.historyExpanded 默认 false',
  /historyExpanded:\s*false/.test(wjs));
ck('data.videoExpanded 默认 false',
  /videoExpanded:\s*false/.test(wjs));

// 观察者里每次打开都要重置成收起
ck('isOpen 观察者把 historyExpanded 重置为 false',
  /'isOpen'[\s\S]*?historyExpanded:\s*false/.test(wjs));
ck('isOpen 观察者把 videoExpanded 重置为 false',
  /'isOpen'[\s\S]*?videoExpanded:\s*false/.test(wjs));

// WXML: 两个折叠 body 都由 wx:if 控制
const foldBodies = findAll(root, 'view').filter((n) => hasClass(n, 'fold-body'));
ck('WXML 里有 2 个折叠段(fold-body)', foldBodies.length === 2, `实际=${foldBodies.length}`);

const histBody = foldBodies.find((n) => /historyExpanded/.test(n.attrs['wx:if'] || ''));
const vidBody = foldBodies.find((n) => /videoExpanded/.test(n.attrs['wx:if'] || ''));
ck('历史折叠 body 由 wx:if="{{historyExpanded}}" 控制', !!histBody,
  histBody ? histBody.attrs['wx:if'] : '没找到');
ck('视频折叠 body 由 wx:if="{{videoExpanded}}" 控制', !!vidBody,
  vidBody ? vidBody.attrs['wx:if'] : '没找到');

// 折叠头可点 → 切换
ck('历史折叠头 bindtap="toggleHistory"', /bindtap="toggleHistory"/.test(wxml));
ck('视频折叠头 bindtap="toggleVideo"', /bindtap="toggleVideo"/.test(wxml));

// 回填反馈: 必须"看得见"(否则静默失败时用户以为没生效)
ck('新增后有高亮反馈(flashIndex)', /flashIndex/.test(wjs) && /flashIndex/.test(wxml));
ck('高亮用 animation 而不是 border(改 border 会让整行跳一下)',
  /\.set-item\.flash\s*\{[^}]*animation/.test(wxss)
  && !/\.set-item\.flash\s*\{[^}]*border\s*:/.test(wxss));
ck('高亮背景色跟随主题(--set-item-bg 变量)',
  /--set-item-bg/.test(wxss) && /background:\s*var\(--set-item-bg\)/.test(wxss));
ck('新增后滚动到新组(scroll-into-view)',
  /scroll-into-view="\{\{scrollIntoView\}\}"/.test(wxml)
  && /id="set-\{\{index\}\}"/.test(wxml));
ck('高亮/滚动先清空再设置(连点同一个 chip 也能重新触发)',
  /flashIndex:\s*-1[\s\S]{0,200}scrollIntoView:\s*''[\s\S]{0,300}flashIndex:\s*newIndex/.test(wjs));

// 历史内容区自己滚(不能把弹层顶出去)
ck('历史列表有高度上限 + 自己滚动',
  /\.fold-scroll\s*\{[^}]*max-height/.test(wxss) && /\.fold-scroll\s*\{[^}]*overflow-y/.test(wxss));

// ───────────────────────── 2) 历史分组渲染 ─────────────────────────
console.log('\n════ 2) 历史按天分组渲染(buildHistoryGroups) ════');

ck('index.js 引入 buildHistoryGroups',
  /require\([^)]*exercise-history\.js[^)]*\)/.test(wjs) && /buildHistoryGroups/.test(wjs));
ck('index.js 调用 buildHistoryGroups(', /buildHistoryGroups\(/.test(wjs));
ck('index.js 调用 buildHistoryFootText(', /buildHistoryFootText\(/.test(wjs));

// 走 exercise.getHistory 接口
ck('调用 exercise.getHistory 接口', /callCloud\(\s*'exercise\.getHistory'/.test(wjs));
ck('getHistory 传的是 exercise_id', /exercise\.getHistory'[\s\S]{0,80}exercise_id/.test(wjs));

// WXML: 按天分组 + 每组的 set chip
ck('WXML 按 historyGroups 分组渲染',
  /wx:for="\{\{historyGroups\}\}"/.test(wxml));
ck('WXML 按天渲染 dateText', /\{\{d\.dateText\}\}/.test(wxml));
ck('WXML 渲染每组的 sets', /wx:for="\{\{d\.sets\}\}"/.test(wxml));
ck('WXML 渲染 chip 文本 s.text', /\{\{s\.text\}\}/.test(wxml));
ck('chip 点击 → addSetFromHistory', /catchtap="addSetFromHistory"/.test(wxml));
ck('chip 带 data-set 载荷', /data-set="\{\{s\}\}"/.test(wxml));

// 封顶提示不能静默丢
ck('显示"还有 N 组"的封顶提示', /d\.moreText/.test(wxml));
ck('显示"共 N 天 · 仅显示最近 M 天"的封顶提示', /historyFootText/.test(wxml));

// ───────────────── 3) 回填字段名映射(核心) ─────────────────
console.log('\n════ 3) 回填字段名必须与 edit 弹层 per-set 命名一致 ════');

// 明确列出映射关系 —— 这张表就是设计文档 C3 末尾那张
const MAPPING = [
  // [add 弹层(扁平命名) → edit 弹层(per-set 命名), 说明]
  ['weight', 'weight', '重量数值'],
  ['weightStr', 'weightStr', '重量输入框字符串'],
  ['reps', 'reps', '次数数值'],
  ['repsStr', 'repsStr', '次数输入框字符串'],
  ['durationSec', 'duration_sec', '时长数值(改名)'],
  ['distanceKm', 'distance_km', '距离数值(改名)'],
  ['weight_unit', 'weight_unit', '重量单位'],
];

// 3.1 buildApplyPatchToSet 存在且不改原函数
ck('utils/exercise-history.js 导出 buildApplyPatchToSet',
  typeof hist.buildApplyPatchToSet === 'function');
ck('buildApplyPatch 仍然存在(不能被改坏)',
  typeof hist.buildApplyPatch === 'function');

// 3.2 逐条验证映射
for (const [from, to, desc] of MAPPING) {
  const patch = hist.buildApplyPatchToSet(
    { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: 90, distance_km: 5.2 },
    { isDuration: false, isDistance: false }
  );
  // 用"任意模式都能填上"的构造: 分别用三个模式各跑一次, 只要该字段出现了就说明映射成立
  let got;
  const modes = [
    { isDuration: false, isDistance: false },
    { isDuration: true, isDistance: false },
    { isDuration: false, isDistance: true },
  ];
  for (const m of modes) {
    const p = hist.buildApplyPatchToSet(
      { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: 90, distance_km: 5.2 }, m
    );
    if (p[to] !== undefined) { got = p[to]; break; }
  }
  ck(`映射 ${from} → ${to}(${desc})`,
    got !== undefined, got !== undefined ? `值=${got}` : '字段没出现');
}

// 3.3 ⚠️ 关键: 绝对不能把 add 弹层的扁平命名漏进结果里
const durPatch = hist.buildApplyPatchToSet(
  { weight: 10, weight_unit: 'kg', reps: 0, duration_sec: 90, distance_km: null },
  { isDuration: true, isDistance: false }
);
ck('计时模式: 结果含 duration_sec', durPatch.duration_sec === 90, JSON.stringify(durPatch));
ck('计时模式: 结果**不含** durationSec(静默失败源)',
  durPatch.durationSec === undefined, JSON.stringify(durPatch));
ck('计时模式: 配套 durationStr(输入框绑的是字符串)',
  durPatch.durationStr === '90', String(durPatch.durationStr));

const distPatch = hist.buildApplyPatchToSet(
  { weight: 0, weight_unit: 'kg', reps: 0, duration_sec: null, distance_km: 5.2 },
  { isDuration: false, isDistance: true }
);
ck('距离模式: 结果含 distance_km', distPatch.distance_km === 5.2, JSON.stringify(distPatch));
ck('距离模式: 结果**不含** distanceKm(静默失败源)',
  distPatch.distanceKm === undefined, JSON.stringify(distPatch));
ck('距离模式: 配套 distanceStr',
  distPatch.distanceStr === '5.2', String(distPatch.distanceStr));

// 3.4 次数模式的字段名
const repsPatch = hist.buildApplyPatchToSet(
  { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: null, distance_km: null },
  { isDuration: false, isDistance: false }
);
ck('次数模式: weight/weightStr/reps/repsStr 都在',
  repsPatch.weight === 50 && repsPatch.weightStr === '50'
  && repsPatch.reps === 10 && repsPatch.repsStr === '10', JSON.stringify(repsPatch));

// 3.5 填不上的字段不动, 绝不写 0
const emptyPatch = hist.buildApplyPatchToSet(
  { weight: 0, weight_unit: 'kg', reps: 0, duration_sec: null, distance_km: null },
  { isDuration: false, isDistance: false }
);
ck('空记录 → 不产出任何字段(不写 0)', Object.keys(emptyPatch).length === 0,
  JSON.stringify(emptyPatch));

// 3.6 edit 弹层实际用的 per-set 字段名(从 set-model.js 取, 不能手写死)
const setModel = require(path.join(MINI, 'utils/set-model.js'));
const builtSet = setModel.buildSets(
  [{ id: 1, weight: 50, weight_unit: 'kg', reps: 10, duration_sec: 90, distance_km: 5.2 }],
  'weight_reps'
)[0];
const setKeys = new Set(Object.keys(builtSet));
ck('set 结构里确实有 duration_sec(不是 durationSec)', setKeys.has('duration_sec'));
ck('set 结构里确实有 distance_km(不是 distanceKm)', setKeys.has('distance_km'));
ck('set 结构里没有 durationSec', !setKeys.has('durationSec'));
ck('set 结构里没有 distanceKm', !setKeys.has('distanceKm'));

// 3.7 回填用到的每个字段都必须存在于 set 结构里 —— 这才是"不会静默失败"的真正保证
const patchKeys = new Set([
  ...Object.keys(hist.buildApplyPatchToSet(
    { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: 90, distance_km: 5.2 },
    { isDuration: false, isDistance: false })),
  ...Object.keys(hist.buildApplyPatchToSet(
    { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: 90, distance_km: 5.2 },
    { isDuration: true, isDistance: false })),
  ...Object.keys(hist.buildApplyPatchToSet(
    { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: 90, distance_km: 5.2 },
    { isDuration: false, isDistance: true })),
]);
const missing = [...patchKeys].filter((k) => !setKeys.has(k));
ck('回填产出的每个字段都能在 set 结构里找到(零静默失败)',
  missing.length === 0, missing.length ? '缺:' + missing.join(',') : [...patchKeys].join(','));

// 3.8 组件里必须用 buildNewSetFromHistory(内部走 buildApplyPatchToSet)
ck('组件用 buildNewSetFromHistory 新增一组', /buildNewSetFromHistory\(/.test(wjs));
ck('组件**没有**直接用 buildApplyPatch(扁平命名, 会静默失败)',
  !/buildApplyPatch\(/.test(wjs));

// 3.9 ⚠️ 点历史 chip = **新增一条组**(2026-12-12 改口径)
//   旧口径"回填/覆盖到最后一组"已作废 —— 覆盖是不可逆的数据丢失。
ck('处理函数叫 addSetFromHistory(新增语义)', /addSetFromHistory\(/.test(wjs));
ck('**没有**残留旧口径的 applyHistorySet',
  !/applyHistorySet/.test(wjs) && !/applyHistorySet/.test(wxml));

// 只在 addSetFromHistory 这个方法体里找"写已有 set"的痕迹
const addHistBody = methodBody(wjs, 'addSetFromHistory');
ck('addSetFromHistory: 新组插在末尾(push)', /sets\.push\(/.test(addHistBody));
ck('addSetFromHistory: **没有**写已有 set(不覆盖原组)',
  !/sets\[\s*\w+\s*\]\s*=/.test(addHistBody) && !/sets\.splice\(/.test(addHistBody));
ck('addSetFromHistory: 没有 delete 标记(不动原组)',
  !/deleted\s*[:=]\s*true/.test(addHistBody));
ck('新增组走 newSetFrom(带 countMode/显示列标记)', /newSetFrom\(/.test(wjs));

// 3.10 ⚠️ 行为级断言: 真的跑一遍 buildNewSetFromHistory
const { buildNewSetFromHistory } = hist;
ck('utils/exercise-history.js 导出 buildNewSetFromHistory',
  typeof buildNewSetFromHistory === 'function');

// 次数类
const repsNew = buildNewSetFromHistory(
  { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: null, distance_km: null },
  { mode: 'weight_reps', last: null, index: 3, tempId: 999 }
);
ck('新增组: 重量/次数来自历史', repsNew && repsNew.weight === 50 && repsNew.reps === 10,
  repsNew ? JSON.stringify(repsNew) : 'null');
ck('新增组: 带 isRepsMode 标记(要显示「次数」列)',
  repsNew && repsNew.isRepsMode === true);
ck('新增组: 带 isNew 标记(保存时走 exercise.add)',
  repsNew && repsNew.isNew === true);
ck('新增组: countMode 正确', repsNew && repsNew.countMode === 'weight_reps');
ck('新增组: sequence = 插入位置', repsNew && repsNew.sequence === 3);
ck('新增组: 临时 id 写进 id 字段', repsNew && repsNew.id === 999);

// 计时类
const durNew = buildNewSetFromHistory(
  { weight: 10, weight_unit: 'kg', reps: 0, duration_sec: 90, distance_km: null },
  { mode: 'duration', last: null, index: 0, tempId: 1000 }
);
ck('新增组(计时类): 带 isDuration 标记', durNew && durNew.isDuration === true);
ck('新增组(计时类): 时长进 duration_sec(per-set 命名)',
  durNew && durNew.duration_sec === 90 && durNew.durationStr === '90',
  durNew ? JSON.stringify(durNew) : 'null');
ck('新增组(计时类): **不含** durationSec(扁平命名)',
  durNew && durNew.durationSec === undefined);
ck('新增组(计时类): 不显示次数列', durNew && durNew.isRepsMode === false);

// 距离类
const distNew = buildNewSetFromHistory(
  { weight: 0, weight_unit: 'kg', reps: 0, duration_sec: null, distance_km: 5.2 },
  { mode: 'distance_duration', last: null, index: 0, tempId: 1001 }
);
ck('新增组(距离类): 带 isDistance 标记', distNew && distNew.isDistance === true);
ck('新增组(距离类): 距离进 distance_km + distanceStr',
  distNew && distNew.distance_km === 5.2 && distNew.distanceStr === '5.2',
  distNew ? JSON.stringify(distNew) : 'null');
ck('新增组(距离类): **不含** distanceKm(扁平命名)',
  distNew && distNew.distanceKm === undefined);

// 空记录 → 不新增(返回 null)
const emptyNew = buildNewSetFromHistory(
  { weight: 0, weight_unit: 'kg', reps: 0, duration_sec: null, distance_km: null },
  { mode: 'weight_reps', last: null, index: 0, tempId: 1002 }
);
ck('空记录 → 返回 null(不新增一条空组)', emptyNew === null, String(emptyNew));

// 3.11 ⚠️ 原有组数据不能被改动(纯函数, 不改入参)
const origSets = [{ id: 1, weight: 20, reps: 5, countMode: 'weight_reps', weight_unit: 'kg' }];
const snapshot = JSON.stringify(origSets);
buildNewSetFromHistory(
  { weight: 50, weight_unit: 'kg', reps: 10, duration_sec: null, distance_km: null },
  { mode: 'weight_reps', last: origSets[0], index: 1, tempId: 1003 }
);
ck('新增一组不会改动原有组(入参原样返回)', JSON.stringify(origSets) === snapshot,
  snapshot);

// 继承源: 历史没记重量时, 继承上一组的值(不写 0)
const inheritNew = buildNewSetFromHistory(
  { weight: 0, weight_unit: 'kg', reps: 0, duration_sec: null, distance_km: null },
  { mode: 'weight_reps', last: { weight: 30, reps: 8, weight_unit: 'lb' }, index: 1, tempId: 1004 }
);
ck('历史没内容 → 不新增(不产生全 0 的组)', inheritNew === null, String(inheritNew));

// 3.12 提示文案是"新增"语义
ck('组件用 EDIT_HISTORY_ADDED 做提示',
  /fillTemplate\(\s*t\.EDIT_HISTORY_ADDED/.test(wjs));
ck('中文提示是"新增"语义', /新增/.test(zh.EDIT_HISTORY_ADDED || ''), zh.EDIT_HISTORY_ADDED);
ck('英文提示是"新增"语义', /Added/i.test(en.EDIT_HISTORY_ADDED || ''), en.EDIT_HISTORY_ADDED);
ck('旧 key EDIT_HISTORY_APPLIED 已彻底清理(zh/en/组件)',
  !('EDIT_HISTORY_APPLIED' in zh) && !('EDIT_HISTORY_APPLIED' in en)
  && !/EDIT_HISTORY_APPLIED/.test(wjs));

// ───────────────────────── 4) 视频懒加载 ─────────────────────────
console.log('\n════ 4) 演示视频懒加载(<video> 是原生组件) ════');

const videoNodes = findAll(root, 'video');
ck('WXML 里有 <video> 节点', videoNodes.length === 1, `实际=${videoNodes.length}`);

// 收起时 <video> 必须不可见
const closedScope = {
  isOpen: true,
  group: { exercise_id: 1, sets: [] },
  sets: [],
  historyExpanded: false,
  videoExpanded: false,
  videoName: 'a.mp4',
  videoLoading: false,
  videoError: false,
  videoResolved: true,
  historyGroups: [],
  historyLoaded: false,
  historyTotalDays: 0,
  t: {},
  locale: 'zh',
  theme: 'night',
};
const closedVis = computeVisibility(root, closedScope);
ck('折叠收起时 <video> **不渲染**(原生组件不能常驻)',
  closedVis.get(videoNodes[0]) === false,
  `visible=${closedVis.get(videoNodes[0])}`);

// 展开时才渲染
const openScope = { ...closedScope, videoExpanded: true };
const openVis = computeVisibility(root, openScope);
ck('折叠展开且有 video_name 时 <video> 渲染',
  openVis.get(videoNodes[0]) === true,
  `visible=${openVis.get(videoNodes[0])}`);

// 没有 video_name 时不渲染 <video>(走空态)
const noVidScope = { ...closedScope, videoExpanded: true, videoName: '' };
const noVidVis = computeVisibility(root, noVidScope);
ck('没有 video_name 时 <video> 不渲染(走空态)',
  noVidVis.get(videoNodes[0]) === false,
  `visible=${noVidVis.get(videoNodes[0])}`);

// 视频地址: 零请求(用 group.video_name)
ck('视频地址优先用 group.video_name(零请求)',
  /group\.video_name/.test(wjs));
ck('group.video_name 为空时用 library.detail 兜底',
  /callCloud\(\s*'library\.detail'/.test(wjs));
ck('<video> 的 src 用 vidPrefix + /exer_videos/',
  /vidPrefix\}\}\/exer_videos/.test(wxml));

// 下载到相册: 复用 video-download-btn
ck('WXML 用了 video-download-btn', /<video-download-btn/.test(wxml));
ck('video-download-btn 传了 src', /<video-download-btn[\s\S]{0,200}?src="\{\{vidPrefix\}\}/.test(wxml));
ck('video-download-btn 传了 locale', /<video-download-btn[\s\S]{0,200}?locale="\{\{locale\}\}"/.test(wxml));
ck('edit-exercise-modal/index.json 注册了 video-download-btn',
  !!(wjson.usingComponents && wjson.usingComponents['video-download-btn']),
  JSON.stringify(wjson.usingComponents || {}));
ck('复用的是现成组件(不是自己重写下载逻辑)',
  !/wx\.downloadFile/.test(wjs) && !/saveVideoToPhotosAlbum/.test(wjs));

// ───────────────────────── 5) 空态 / 加载态 / 失败态 ─────────────────────────
console.log('\n════ 5) 空态 / 加载态 / 失败态 ════');

ck('历史有加载态', /historyLoading/.test(wxml) && /t\.LOADING/.test(wxml));
ck('历史有失败态 + 重试', /historyError/.test(wxml) && /retryHistory/.test(wxml));
ck('历史有空态', /EDIT_HISTORY_EMPTY/.test(wxml));
ck('折叠头在空态时**仍然常驻**(标题不消失)',
  /EDIT_HISTORY_TITLE/.test(wxml));

ck('视频有加载态', /videoLoading/.test(wxml));
ck('视频有失败态 + 重试', /videoError/.test(wxml) && /retryVideo/.test(wxml));
ck('视频有空态(复用既有 NO_DEMO_VIDEO_*)',
  /NO_DEMO_VIDEO_HINT/.test(wxml) && /NO_DEMO_VIDEO_CONTACT/.test(wxml));

// ───────────────────────── 6) i18n key 对齐 ─────────────────────────
console.log('\n════ 6) i18n zh / en key 一一对应 ════');

const zhKeys = Object.keys(zh);
const enKeys = Object.keys(en);
const zhOnly = zhKeys.filter((k) => !enKeys.includes(k));
const enOnly = enKeys.filter((k) => !zhKeys.includes(k));
ck('zh 没有 en 缺的 key', zhOnly.length === 0, zhOnly.join(','));
ck('en 没有 zh 缺的 key', enOnly.length === 0, enOnly.join(','));

// 本功能用到的新 key 必须两个语言都有
const NEW_KEYS = [
  'EDIT_HISTORY_TITLE',
  'EDIT_HISTORY_DAYS',
  'EDIT_HISTORY_NONE',
  'EDIT_HISTORY_EMPTY',
  'EDIT_HISTORY_ADDED',
  'EDIT_VIDEO_TITLE',
  'EDIT_VIDEO_ERROR',
  'EDIT_FOLD_EXPAND',
  'EDIT_FOLD_COLLAPSE',
];
for (const k of NEW_KEYS) {
  ck(`新 key 存在且非空: ${k}`,
    typeof zh[k] === 'string' && zh[k].length > 0
    && typeof en[k] === 'string' && en[k].length > 0,
    `zh="${zh[k]}" en="${en[k]}"`);
}

// 组件里引用的每一个 t.XXX 都必须在两个语言里存在
// ⚠️ WXML 和 JS 都要扫: 有些 key 只在 JS 里用(如 fillTemplate(t.EDIT_HISTORY_ADDED)),
//    只扫 WXML 会把它们误判成"死 key"。
const referenced = new Set();
const T_REF = /\bt\.([A-Z_][A-Z0-9_]*)/g;
for (const src of [wxml, wjs]) {
  let m;
  while ((m = T_REF.exec(src)) !== null) referenced.add(m[1]);
}
const missingZh = [...referenced].filter((k) => !(k in zh));
const missingEn = [...referenced].filter((k) => !(k in en));
ck('弹层引用的所有 t.XXX 在 zh 里都存在', missingZh.length === 0, missingZh.join(','));
ck('弹层引用的所有 t.XXX 在 en 里都存在', missingEn.length === 0, missingEn.join(','));

// 新 key 必须真的被弹层用上(不然是死 key)
const unused = NEW_KEYS.filter((k) => !referenced.has(k));
ck('新增的 key 都被弹层用上了(没有死 key)', unused.length === 0, unused.join(','));

// 新 key 必须只在**新功能**里用 —— 不能污染别的组件
const otherComponents = ['add-exercise-modal', 'exercise-detail', 'session-detail-modal'];
for (const comp of otherComponents) {
  const p = path.join(MINI, 'components', comp, 'index.js');
  if (!fs.existsSync(p)) continue;
  const src = fs.readFileSync(p, 'utf8');
  const leaked = NEW_KEYS.filter((k) => src.includes(k));
  ck(`新 key 没有泄漏到 ${comp}`, leaked.length === 0, leaked.join(','));
}

// ───────────────────────── 7) 不影响 add 弹层 ─────────────────────────
console.log('\n════ 7) 没影响 add 弹层 / 库页 ════');

const addWxml = fs.readFileSync(path.join(MINI, 'components/add-exercise-modal/index.wxml'), 'utf8');
const addWjs = fs.readFileSync(path.join(MINI, 'components/add-exercise-modal/index.js'), 'utf8');
ck('add 弹层仍在用原来的 buildApplyPatch',
  /buildApplyPatch\(/.test(addWjs) && !/buildApplyPatchToSet\(/.test(addWjs));
ck('add 弹层的 WXML 没被动过(仍是 buildApplyPatch 那套)',
  /onHistorySetTap/.test(addWxml) && !/applyHistorySet/.test(addWxml));

// utils/exercise-history.js 不能因为加了新函数就改坏原函数
const legacy = hist.buildApplyPatch(
  { weight: 50, weight_unit: 'kg', reps: 10 },
  { isDuration: false, isDistance: false }
);
ck('buildApplyPatch 行为未变(仍是 add 弹层的扁平命名)',
  legacy.weight === 50 && legacy.weightStr === '50' && legacy.reps === 10
  && legacy.repsStr === '10' && legacy.durationSec === undefined,
  JSON.stringify(legacy));

// ───────────────────── 8) 弹层布局(展开折叠段不压没配置区) ─────────────────────
console.log('\n════ 8) 弹层布局: 展开折叠段时配置区不能消失 ════');

const rules = cssRules(wxss);
const rSheet = ruleFor(rules, 'modal-sheet');
const rList = ruleFor(rules, 'sets-list');
const rFold = ruleFor(rules, 'fold');
const rFoldHead = ruleFor(rules, 'fold-head');
const rFoldBody = ruleFor(rules, 'fold-body');
const rFoldScroll = ruleFor(rules, 'fold-scroll');
const rFooter = ruleFor(rules, 'modal-footer');
const rVideoWrap = ruleFor(rules, 'video-wrap');

ck('CSS 规则能解析出 .modal-sheet', !!rSheet);
ck('CSS 规则能解析出 .sets-list', !!rList);
ck('CSS 规则能解析出 .fold', !!rFold);
ck('CSS 规则能解析出 .fold-body', !!rFoldBody);
ck('CSS 规则能解析出 .fold-scroll', !!rFoldScroll);
ck('CSS 规则能解析出 .modal-footer', !!rFooter);
ck('CSS 规则能解析出 .video-wrap', !!rVideoWrap);

// ① 弹层高度上限
const sheetVh = parseFloat(prop(rSheet, 'max-height'));
ck('.modal-sheet 有 max-height 上限', !Number.isNaN(sheetVh), `max-height=${prop(rSheet, 'max-height')}`);
ck('.modal-sheet 上限在 85~88vh(弹层不再无限撑高)',
  sheetVh >= 85 && sheetVh <= 88, `${sheetVh}vh`);
ck('.modal-sheet 是 flex 纵向容器(高度才会按伸缩分配)',
  /flex/.test(prop(rSheet, 'display') || '') && /column/.test(prop(rSheet, 'flex-direction') || ''),
  `display=${prop(rSheet, 'display')} direction=${prop(rSheet, 'flex-direction')}`);

// ② 配置区: flex:1 + min-height 保底
const listFlex = prop(rList, 'flex') || '';
ck('.sets-list 用 flex:1(吃剩余空间)', /^1\b/.test(listFlex), `flex=${listFlex}`);
ck('.sets-list 的 flex-basis 是 0(组的位置不随折叠段展开上下跳)',
  /0%|0\b/.test(listFlex), `flex=${listFlex}`);
const listMinRaw = prop(rList, 'min-height');
const listMin = parseFloat(listMinRaw);
ck('.sets-list 有 min-height 保底(配置区只缩不消失)',
  !Number.isNaN(listMin) && listMin > 0, `min-height=${listMinRaw}`);
ck('.sets-list 的 min-height 不是 0(0 = 没有保底, 会复现"配置区被压没")',
  listMinRaw !== '0');

// ③ 折叠段: 自己会收缩, 头部不缩
ck('.fold 可收缩(空间不够时折叠段让位, 不压 sets-list)',
  /1/.test(prop(rFold, 'flex-shrink') || ''), `flex-shrink=${prop(rFold, 'flex-shrink')}`);
ck('.fold 的 min-height 是 0(允许被压小)',
  (prop(rFold, 'min-height') || '') === '0', `min-height=${prop(rFold, 'min-height')}`);
ck('.fold-head 不缩(标题始终可见)', (prop(rFoldHead, 'flex-shrink') || '') === '0',
  `flex-shrink=${prop(rFoldHead, 'flex-shrink')}`);
ck('.fold-body 可收缩 + min-height:0(被压小时自己滚)',
  /1/.test(prop(rFoldBody, 'flex-shrink') || '')
  && (prop(rFoldBody, 'min-height') || '') === '0',
  `flex-shrink=${prop(rFoldBody, 'flex-shrink')} min-height=${prop(rFoldBody, 'min-height')}`);
ck('.fold-body 内部滚动(内容不溢出压到保存按钮)',
  /auto|scroll/.test(prop(rFoldBody, 'overflow-y') || ''),
  `overflow-y=${prop(rFoldBody, 'overflow-y')}`);

// ④ 历史区: 28~32vh + 自己滚
const foldVh = parseFloat(prop(rFoldScroll, 'max-height'));
ck('.fold-scroll 有 max-height', !Number.isNaN(foldVh), `max-height=${prop(rFoldScroll, 'max-height')}`);
ck('.fold-scroll 高度在 28~32vh(不挤掉配置区)',
  foldVh >= 28 && foldVh <= 32, `${foldVh}vh`);
ck('.fold-scroll 内部滚动', /auto|scroll/.test(prop(rFoldScroll, 'overflow-y') || ''),
  `overflow-y=${prop(rFoldScroll, 'overflow-y')}`);
ck('.fold-scroll 上限明显小于弹层上限(历史区不会把弹层顶满)',
  foldVh < sheetVh, `${foldVh}vh < ${sheetVh}vh`);

// ⑤ 视频区: 不超过弹层的 1/3
const vidVh = parseFloat(prop(rVideoWrap, 'max-height'));
ck('.video-wrap 有高度上限', !Number.isNaN(vidVh), `max-height=${prop(rVideoWrap, 'max-height')}`);
ck('.video-wrap 不超过弹层的 1/3',
  !Number.isNaN(vidVh) && vidVh <= sheetVh / 3,
  `${vidVh}vh vs 弹层 1/3=${(sheetVh / 3).toFixed(1)}vh`);

// ⑥ 保存按钮永远可见
ck('.modal-footer 不缩(保存按钮始终可见)',
  (prop(rFooter, 'flex-shrink') || '') === '0', `flex-shrink=${prop(rFooter, 'flex-shrink')}`);

// ⑦ 历史区与折叠 body 是同一个元素(才能"最多 30vh"且"还能被压小")
const histBodyNode = foldBodies.find((n) => /historyExpanded/.test(n.attrs['wx:if'] || ''));
ck('历史折叠体同时带 fold-body + fold-scroll 两个 class',
  !!histBodyNode && hasClass(histBodyNode, 'fold-body') && hasClass(histBodyNode, 'fold-scroll'),
  histBodyNode ? histBodyNode.attrs.class : '没找到');

console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
process.exit(fail === 0 ? 0 : 1);
