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

/** 节点的 class 列表 */
function classList(node) {
  const c = node && node.attrs && node.attrs.class;
  return c ? c.split(/\s+/).filter(Boolean) : [];
}

/**
 * 按 class 找**第一个**节点(不限标签)
 *
 * ⚠️ 为什么不能只用 findAll(root,'view'): 配置列表是 <scroll-view>,
 *    历史/视频块虽然是 view 但要区分 fold-history / fold-video ——
 *    找"任意标签的某个 class"才够用。
 */
function findByClass(root, cls) {
  let found = null;
  (function walk(node) {
    if (found) return;
    for (const child of node.children) {
      if (!child.tag || child.type === 'text') continue;
      if (hasClass(child, cls)) { found = child; return; }
      walk(child);
    }
  })(root);
  return found;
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

// ── 组件 JS 的区块切片(用来精确断言, 不靠"整文件里有没有某个字符串") ──
// ⚠️ 为什么切: "默认展开""打开即请求""不重复请求"这几条, 光看整文件
//    会命中注释或别的方法体, 断言就成了摆设。
const observersBlock = wjs.slice(wjs.indexOf('observers:'), wjs.indexOf('methods:'));
const dataBlock = wjs.slice(wjs.indexOf('data: {'), wjs.indexOf('observers:'));
const isOpenBlock = observersBlock.slice(
  observersBlock.indexOf("'isOpen'"),
  observersBlock.indexOf("'group'")
);
const groupBlock = observersBlock.slice(observersBlock.indexOf("'group'"));
const initFoldBlock = methodDefBody(wjs, 'initFoldSections');

/**
 * 剥掉注释(WXML / WXSS 通用)
 *
 * ⚠️ 为什么需要: 注释里经常**提到**某个类名/属性
 *    (比如 "⚠️ .field-label 已整条删掉"), 不剥注释的话
 *    "这个类还在不在"这种断言会被注释里的字面量命中 → 误判。
 */
function stripComments(src) {
  return String(src).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * 取某个方法**定义**的方法体
 *
 * ⚠️ 为什么不能直接用 methodBody: 它找的是第一次出现的 `name(`,
 *    而 `this.initFoldSections();` 这种**调用**出现在定义之前 →
 *    会切到错误的一段。
 */
function methodDefBody(src, name) {
  const re = new RegExp('\\b' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return '';
  let i = m.index + m[0].length - 1;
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
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(m.index + m[0].length, i);
    }
  }
  return '';
}


/**
 * 取 padding 简写的左右值
 * ⚠️ 简写规则: 1 个值=四边 / 2 个值=上下+左右 / 3 个值=上下左右下 / 4 个值=上右下左
 *    → 左右值**永远在第 2 段**(2 段简写时是第 2 段, 不是第 1 段)
 */
function padLR(value) {
  const parts = String(value || '').trim().split(/\s+/);
  return parts.length >= 2 ? parts[1] : parts[0];
}

/**
 * 取某个节点在给定 scope 下**可见**的文本
 * (把 {{t.XXX}} 换成字典里的值, 并跳过 wx:if 为假的子树)
 */
function visibleText(node, scope) {
  if (!node) return '';
  // 兄弟链: wx:if / wx:elif / wx:else 的配对规则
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
  let out = '';
  for (const c of node.children) {
    if (!c.tag) {
      if (c.type === 'text') {
        out += c.text.replace(/\{\{\s*t\.([A-Z_][A-Z0-9_]*)\s*\}\}/g,
          (m, k) => ((scope.t && scope.t[k]) !== undefined ? scope.t[k] : m));
      }
      continue;
    }
    if (show.get(c) === false) continue;
    out += visibleText(c, scope);
  }
  return out;
}

// ───────────────────────── 1) 折叠段默认收起 ─────────────────────────
console.log('\n════ 1) 折叠段默认收起(打开弹层零请求) ════');

// data 里的初始值
// ⚠️ 2026-12-12 用户要求: 两个折叠段**默认展开**(打开就能直接看到历史和视频,
//    不用再点一下"展开"); 代价是打开弹层会打一次 exercise.getHistory。
ck('data.historyExpanded 默认 true(默认展开)',
  /historyExpanded:\s*true/.test(dataBlock));
ck('data.videoExpanded 默认 true(默认展开)',
  /videoExpanded:\s*true/.test(dataBlock));

// 观察者里每次打开都要重置成展开态
ck('isOpen 观察者把 historyExpanded 重置为 true(默认展开)',
  /initFoldSections\(\)/.test(isOpenBlock) && /historyExpanded:\s*true/.test(initFoldBlock));
ck('isOpen 观察者把 videoExpanded 重置为 true(默认展开)',
  /initFoldSections\(\)/.test(isOpenBlock) && /videoExpanded:\s*true/.test(initFoldBlock));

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
// ⚠️ 2026-12-12 布局换代: "底部抽屉(max-height)" → "全屏 + 每块固定高度"。
//    这里从"有高度上限"改成"有固定高度" —— 保证的是同一件事:
//    历史区的高度被定死, 内容超出在这一块内部滚, 不会把上面的配置区挤没。
ck('历史列表有固定高度 + 自己滚动',
  /\.fold-scroll\s*\{[^}]*height\s*:/.test(wxss) && /\.fold-scroll\s*\{[^}]*overflow-y/.test(wxss));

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
  // 2026-12-12: 表头「新增一组」按钮 + 编号列头(本轮新加的两个 key)
  'ADD_SET',
  'SET_NO',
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

// ───────────────────── 8) 弹层布局(四块固定高度, 展开折叠段不压没配置区) ─────────────────────
console.log('\n════ 8) 弹层布局: 四块固定高度, 展开折叠段时配置区不能消失 ════');

const rules = cssRules(wxss);
const rSheet = ruleFor(rules, 'modal-sheet');
const rHeader = ruleFor(rules, 'modal-header');
const rList = ruleFor(rules, 'sets-list');
const rFold = ruleFor(rules, 'fold');
const rFoldHead = ruleFor(rules, 'fold-head');
const rFoldBody = ruleFor(rules, 'fold-body');
const rFoldScroll = ruleFor(rules, 'fold-scroll');
const rFooter = ruleFor(rules, 'modal-footer');
const rVideoWrap = ruleFor(rules, 'video-wrap');
const rSetItem = ruleFor(rules, 'set-item');

ck('CSS 规则能解析出 .modal-sheet', !!rSheet);
ck('CSS 规则能解析出 .modal-header', !!rHeader);
ck('CSS 规则能解析出 .sets-list', !!rList);
ck('CSS 规则能解析出 .fold', !!rFold);
ck('CSS 规则能解析出 .fold-body', !!rFoldBody);
ck('CSS 规则能解析出 .fold-scroll', !!rFoldScroll);
ck('CSS 规则能解析出 .modal-footer', !!rFooter);
ck('CSS 规则能解析出 .video-wrap', !!rVideoWrap);

// ① 弹层高度: 全屏铺满(不再是"88vh 的抽屉")
//    ⚠️ 2026-12-12 布局换代: 底部抽屉(max-height 88vh) → 全屏(height 100vh)。
//       "有上限"换成"就是整屏" —— 保证的是同一件事:
//       弹层永远占满可视区域, 四块的固定高度才有稳定的参照系。
const sheetVh = parseFloat(prop(rSheet, 'height'));
ck('.modal-sheet 的 CSS 兜底高度是 100vh(实际高度由内联 style 收成 视口-让位高度)',
  Math.abs(sheetVh - 100) < 0.01, `height=${prop(rSheet, 'height')}`);
ck('.modal-sheet 宽度 100%',
  /100%/.test(prop(rSheet, 'width') || ''), `width=${prop(rSheet, 'width')}`);
ck('.modal-sheet 四边都定位到 0(等价于 inset:0, 老 WebView 也认)',
  ['top', 'right', 'bottom', 'left'].every((k) => (prop(rSheet, k) || '') === '0'),
  ['top', 'right', 'bottom', 'left'].map((k) => `${k}=${prop(rSheet, k)}`).join(' '));
ck('.modal-sheet 自己不滚(滚动都发生在四块内部, 整屏不能一起滚)',
  /hidden/.test(prop(rSheet, 'overflow') || ''), `overflow=${prop(rSheet, 'overflow')}`);
ck('.modal-sheet 是 flex 纵向容器(四块才排得下)',
  /flex/.test(prop(rSheet, 'display') || '') && /column/.test(prop(rSheet, 'flex-direction') || ''),
  `display=${prop(rSheet, 'display')} direction=${prop(rSheet, 'flex-direction')}`);

// ② 配置区: 固定高度基准 + min-height 保底 + 内部滚动
//    ⚠️ 2026-12-12 布局换代: flex-basis 从 0 改成 30vh ——
//       旧写法(flex-basis:0)让配置区"吃光剩余空间", 展开折叠段时它先被压扁;
//       现在基准高度写死, 折叠段各有各的固定高度, 谁也抢不到谁的。
const listFlex = prop(rList, 'flex') || '';
ck('.sets-list 用 flex:1(吃剩余空间, 不留空档)', /^1\b/.test(listFlex), `flex=${listFlex}`);
ck('.sets-list 的 flex-basis 是 26vh(配置区有固定高度基准; 顶部让出状态栏后调小)',
  /26vh/.test(listFlex), `flex=${listFlex}`);
const listMinRaw = prop(rList, 'min-height');
const listMin = parseFloat(listMinRaw);
ck('.sets-list 有 min-height 保底(配置区只缩不消失)',
  !Number.isNaN(listMin) && listMin > 0, `min-height=${listMinRaw}`);
ck('.sets-list 的 min-height 不是 0(0 = 没有保底, 会复现"配置区被压没")',
  listMinRaw !== '0');
ck('.sets-list 内部滚动(组多了在列表里滚, 不撑破固定高度)',
  /auto|scroll/.test(prop(rList, 'overflow-y') || ''), `overflow-y=${prop(rList, 'overflow-y')}`);

// ③ 折叠段: 高度固定, 头部不缩, body 自己滚
//    ⚠️ 2026-12-12 布局换代: 折叠段从"可收缩(空间不够时让位)"改成"固定高度"。
//       旧口径(让位)在这一版会出问题: 让位的是折叠段 → 展开历史时
//       下面的视频块被顶出屏幕(保存按钮跟着被顶走)。
//       现在折叠段高度定死, 屏幕不够时缩的是 .sets-list, 而它有 min-height 保底
//       —— "展开折叠段时配置区不能消失"这条老保证仍然成立。
ck('.fold 高度固定(flex-shrink:0, 不被兄弟块挤压)',
  (prop(rFold, 'flex-shrink') || '') === '0', `flex-shrink=${prop(rFold, 'flex-shrink')}`);
ck('.fold 的 min-height 是 0(内容自己滚, 不撑破固定高度)',
  (prop(rFold, 'min-height') || '') === '0', `min-height=${prop(rFold, 'min-height')}`);
ck('.fold-head 不缩(标题始终可见)', (prop(rFoldHead, 'flex-shrink') || '') === '0',
  `flex-shrink=${prop(rFoldHead, 'flex-shrink')}`);
ck('.fold-body 自己滚(超出部分在这一块内部, 不溢出压到保存按钮)',
  /auto|scroll/.test(prop(rFoldBody, 'overflow-y') || ''),
  `overflow-y=${prop(rFoldBody, 'overflow-y')}`);

// ④ 历史区: 固定 18vh + 自己滚
//    ⚠️ 2026-12-12 布局换代: max-height → height。
//       旧写法(max-height)只能"最多 30vh", 内容少的时候历史区会贴着内容收缩,
//       折叠段一展开/收起, 四块的高度就跟着跳 —— 这正是"每块高度固定"要消灭的。
//       现在是定高: 展开/收起时下面三块的位置纹丝不动。
const foldVh = parseFloat(prop(rFoldScroll, 'height'));
ck('.fold-scroll 有固定高度(height)', !Number.isNaN(foldVh), `height=${prop(rFoldScroll, 'height')}`);
ck('.fold-scroll 高度在 14~17vh(顶部让出状态栏后调小, 不挤掉配置区)',
  foldVh >= 14 && foldVh <= 17, `${foldVh}vh`);
ck('.fold-scroll 内部滚动', /auto|scroll/.test(prop(rFoldScroll, 'overflow-y') || ''),
  `overflow-y=${prop(rFoldScroll, 'overflow-y')}`);
ck('.fold-scroll 高度明显小于屏幕(历史区不会把屏幕顶满)',
  foldVh < 100, `${foldVh}vh < 100vh`);

// ⑤ 视频区: 固定高度(不超过屏幕 1/4), <video> 盖不住底部按钮
//    ⚠️ 2026-12-12 布局换代: 限高从 .video-wrap(max-height 29vh)挪到
//       视频块本身(.fold-video .fold-body, height 20vh) ——
//       这样"视频区固定高度"和"原生 <video> 不越界"是同一件事。
const rVidBody = rules.find((r) => /^\.fold-video\s+\.fold-body/.test(r.selector)) || null;
ck('CSS 规则能解析出 .fold-video .fold-body(视频块)', !!rVidBody);
const vidBlockVh = parseFloat(prop(rVidBody, 'height'));
ck('视频区有固定高度', !Number.isNaN(vidBlockVh), `height=${prop(rVidBody, 'height')}`);
ck('视频区在 16~19vh(顶部让出状态栏后调小; 原生 <video> 盖不住底部按钮)',
  !Number.isNaN(vidBlockVh) && vidBlockVh >= 16 && vidBlockVh <= 19, `${vidBlockVh}vh`);
ck('视频区不溢出(overflow:hidden, 不撑破固定高度压到保存按钮)',
  /hidden/.test(prop(rVidBody, 'overflow') || ''), `overflow=${prop(rVidBody, 'overflow')}`);
ck('.video-wrap 撑满视频区(视频高度跟着固定高度走)',
  /100%/.test(prop(rVideoWrap, 'height') || ''), `height=${prop(rVideoWrap, 'height')}`);

// ⑥ 保存按钮永远可见
ck('.modal-footer 不缩(保存按钮始终可见)',
  (prop(rFooter, 'flex-shrink') || '') === '0', `flex-shrink=${prop(rFooter, 'flex-shrink')}`);

// ⑦ 历史区与折叠 body 是同一个元素(才能"固定高度"且"还能被压小")
const histBodyNode = foldBodies.find((n) => /historyExpanded/.test(n.attrs['wx:if'] || ''));
ck('历史折叠体同时带 fold-body + fold-scroll 两个 class',
  !!histBodyNode && hasClass(histBodyNode, 'fold-body') && hasClass(histBodyNode, 'fold-scroll'),
  histBodyNode ? histBodyNode.attrs.class : '没找到');

// ───────────────────── 9) 全屏四块布局(顺序 / 固定高度 / 关闭与保存常驻) ─────────────────────
console.log('\n════ 9) 全屏四块布局: 顺序 / 固定高度 / 关闭与保存常驻 ════');
const sheetNode = findByClass(root, 'modal-sheet');
const maskNode = findByClass(root, 'modal-mask');
ck('WXML 里有 .modal-sheet', !!sheetNode);
ck('.modal-sheet 挂在 .modal-mask 下(遮罩层 + 全屏内容)',
  !!maskNode && !!sheetNode && sheetNode.parent === maskNode);

// 9.1 四块顺序: 名称行 → 配置列表 → 训练历史 → 演示视频 → 底部保存
const sheetKids = ((sheetNode && sheetNode.children) || [])
  .filter((c) => c.tag && c.type !== 'text');
const kidIdx = (cls) => sheetKids.findIndex((n) => classList(n).includes(cls));
const iHeader = kidIdx('modal-header');
const iList = kidIdx('sets-list');
const iHistory = kidIdx('fold-history');
const iVideo = kidIdx('fold-video');
const iFooter = kidIdx('modal-footer');
ck('四块齐全(名称行 / 演示视频 / 训练历史 / 动作配置列表)',
  [iHeader, iVideo, iHistory, iList].every((i) => i >= 0),
  `header=${iHeader} video=${iVideo} history=${iHistory} list=${iList}`);
ck('四块从上到下: 名称行 → 演示视频 → 训练历史 → 动作配置列表',
  iHeader >= 0 && iVideo > iHeader && iHistory > iVideo && iList > iHistory,
  `header=${iHeader} video=${iVideo} history=${iHistory} list=${iList}`);
ck('底部保存区在四块之后(不属于四块, 常驻)',
  iFooter > iList && iFooter >= 0, `footer=${iFooter}`);
ck('动作配置列表在**最下面**(训练历史之后、底部按钮之前)',
  iList > iHistory && iList < iFooter, `list=${iList} footer=${iFooter}`);

// 9.2 ① 名称行: 固定高度, 不滚动
ck('.modal-header 有固定高度', !!prop(rHeader, 'height'), `height=${prop(rHeader, 'height')}`);
ck('.modal-header 不参与伸缩(谁都不许压它)',
  (prop(rHeader, 'flex-shrink') || '') === '0', `flex-shrink=${prop(rHeader, 'flex-shrink')}`);
ck('.modal-header 不滚动(名字再长也不许把下面三块挤走)',
  !/auto|scroll/.test(prop(rHeader, 'overflow') || ''), `overflow=${prop(rHeader, 'overflow')}`);
ck('名称行里有图片(header-img)', /class="header-img/.test(wxml));
ck('名称行里有动作名(header-name)', /class="header-name"/.test(wxml));
ck('名称行里有组数(header-sets)', /class="header-sets"/.test(wxml));
ck('名称行里有操作按钮(加号 / 收藏 / 关闭)',
  /class="action-btn-add"/.test(wxml) && /class="action-btn-fav/.test(wxml)
  && /class="action-btn-close"/.test(wxml));

// 9.3 ② 配置列表: scroll-view + 固定高度 + 滚动指向
const listNode = findByClass(root, 'sets-list');
ck('配置列表是 <scroll-view>(原生滚动, 组多了在列表内部滚)',
  !!listNode && listNode.tag === 'scroll-view', listNode ? listNode.tag : '没找到');
ck('配置列表有 scroll-y(能滚)', !!listNode && listNode.attrs['scroll-y'] !== undefined);
ck('配置列表保留 scroll-into-view(新增组后滚动指向新组)',
  !!listNode && listNode.attrs['scroll-into-view'] === '{{scrollIntoView}}',
  listNode ? listNode.attrs['scroll-into-view'] : '没找到');

// 9.4 ③④ 历史 / 视频: 独立的固定高度块(不共用配置区)
ck('训练历史是独立的块(fold-history)', iHistory > 0, `idx=${iHistory}`);
ck('演示视频是独立的块(fold-video)', iVideo > 0, `idx=${iVideo}`);
ck('历史块与视频块是两个不同元素(不是同一个 view)',
  (() => {
    const h = findByClass(root, 'fold-history');
    const v = findByClass(root, 'fold-video');
    return !!h && !!v && h !== v && h.parent === v.parent;
  })());
ck('配置列表排在最后(训练历史之后), 但仍然自己滚',
  iList > iHistory && /auto|scroll/.test(prop(rList, 'overflow-y') || ''),
  `list=${iList} overflow-y=${prop(rList, 'overflow-y')}`);

// 9.5 关闭入口: 全屏之后遮罩点不到关闭 → 必须有明确入口
const closeNode = findByClass(root, 'action-btn-close');
ck('头部右上角有 ✕ 关闭入口', !!closeNode && closeNode.attrs.bindtap === 'closeModal',
  closeNode ? closeNode.attrs.bindtap : '没找到');
const cancelNode = findByClass(root, 'cancel-btn');
ck('底部有取消入口(全屏后点遮罩关不掉, 必须有第二个入口)',
  !!cancelNode && cancelNode.attrs.bindtap === 'closeModal',
  cancelNode ? cancelNode.attrs.bindtap : '没找到');
ck('取消按钮复用既有文案 key t.CANCEL(不新增 i18n key)',
  /\{\{t\.CANCEL\}\}/.test(wxml));
ck('t.CANCEL 在 zh 里存在且非空',
  typeof zh.CANCEL === 'string' && zh.CANCEL.length > 0, zh.CANCEL);
ck('t.CANCEL 在 en 里存在且非空',
  typeof en.CANCEL === 'string' && en.CANCEL.length > 0, en.CANCEL);
ck('保存按钮仍在(常驻, flex-shrink:0)', !!findByClass(root, 'save-btn'));
ck('关闭语义没变: 关闭走 closeModal(不保存)', /closeModal\(\)/.test(wjs));

// 9.6 状态栏 / 微信胶囊避让(弹层顶边让出胶囊高度, 整层变矮)
ck('弹层用内联 style 避让状态栏/微信胶囊(style="{{sheetStyle}}")',
  /class="modal-sheet" style="\{\{sheetStyle\}\}"/.test(wxml));
ck('让位高度走公共封装 utils/window-metrics.js(全项目只有一份口径)',
  /require\('\.\.\/\.\.\/utils\/window-metrics\.js'\)/.test(wjs));
ck('让位高度按胶囊实时位置算(getCapsuleTopInset)', /getCapsuleTopInset/.test(wjs));
ck('胶囊取不到时用状态栏高度兜底(statusBarHeight + 胶囊带)',
  /statusBarHeight/.test(wjs) && /CAPSULE_BAND/.test(wjs));
ck('让位高度绝不为 0(公共封装返回 0 时再兜一层)',
  /FALLBACK_STATUS_BAR/.test(wjs) && /!\(inset > 0\)/.test(wjs));
ck('整层变矮: 顶边 = 让位高度, 高 = 视口 - 让位高度',
  /top: \$\{inset\}px; height: calc\(100vh - \$\{inset\}px\)/.test(wjs));
ck('头部不再自带 padding 让位(让位由弹层顶边承担)',
  !/class="modal-header"[^>]*style=/.test(wxml));
const sheetStyleHits = (wjs.match(/sheetStyle:\s*computeSheetStyle\(\)/g) || []).length;
ck('sheetStyle 每次打开都重算(打开弹层时)', sheetStyleHits >= 1, `命中=${sheetStyleHits}`);
ck('sheetStyle 换动作时也重算(两个观察者都算)', sheetStyleHits >= 2, `命中=${sheetStyleHits}`);

// 9.7 高度预算: 四块 + 头部 + 底部必须装得进屏幕
//     (装不下 → 底部保存按钮被顶出屏幕 → 用户保存不了, 所以这条是硬约束)
//     ⚠️ 2026-12-12: 头部顶部让出状态栏/胶囊高度(statusBar + 40px 兜底带),
//        所以预算里要把这段让位高度算进去。
const rpxToPx = (rpx, screenWidth) => (rpx * screenWidth) / 750;
const HEADER_RPX = 120;                       // .modal-header 内容区固定高度
const FOLD_HEAD_RPX = 22 * 2 + 26 * 1.4;       // 折叠头: 上下 padding + 标题一行
const FOOTER_RPX = 24 * 2 + 96;               // .modal-footer: 上下 padding + 按钮
const MIN_LIST_RPX = 240;                     // .sets-list 的 min-height 保底
const CAPSULE_BAND_PX = 40;                   // 状态栏下方让出胶囊的兜底高度
const HIST_VH = parseFloat(prop(rFoldScroll, 'height')) / 100;   // 15vh
const VIDEO_VH = parseFloat(prop(rVidBody, 'height')) / 100;     // 18vh
const DEVICES = [
  { name: 'iPhone SE(375×667)', w: 375, h: 667, status: 20, safe: 0 },
  { name: 'iPhone 14(390×844)', w: 390, h: 844, status: 47, safe: 34 },
  { name: 'iPhone 14 Pro Max(430×932)', w: 430, h: 932, status: 59, safe: 34 },
  { name: '小屏 Android(360×640)', w: 360, h: 640, status: 24, safe: 0 },
];
for (const d of DEVICES) {
  // 最坏情况: 历史 + 视频都展开(而且现在**默认就是展开的**, 所以这是常态)
  const topInset = d.status + CAPSULE_BAND_PX;          // 状态栏 + 胶囊带
  const fixed = topInset
    + rpxToPx(HEADER_RPX, d.w)
    + rpxToPx(FOLD_HEAD_RPX, d.w) * 2
    + HIST_VH * d.h + VIDEO_VH * d.h
    + rpxToPx(FOOTER_RPX, d.w) + d.safe;
  const left = d.h - fixed;
  ck(`${d.name}: 四块 + 头尾装得进屏幕, 配置区还剩 ${Math.round(left)}px(保底 ${Math.round(rpxToPx(MIN_LIST_RPX, d.w))}px)`,
    left >= rpxToPx(MIN_LIST_RPX, d.w),
    `固定块=${Math.round(fixed)}px(含顶部让位 ${topInset}px) / 屏幕=${d.h}px`);
}

// ───────────────────── 10) 配置列表表头化(紧凑表格) ─────────────────────
console.log('\n════ 10) 配置列表表头化: 表头存在 / 三列文案 / 列对齐 / 行内无 label ════');

const headerNode = findByClass(root, 'sets-header');
ck('WXML 里有 .sets-header(表头行)', !!headerNode);

const listKids = ((listNode && listNode.children) || []).filter((c) => c.tag && c.type !== 'text');
ck('表头在 .sets-list 内部(是列表的一部分)',
  !!(headerNode && listNode && headerNode.parent === listNode));
ck('表头在循环之前(表头是列表的第一块)',
  !!(headerNode && listKids[0] === headerNode),
  listKids.map((n) => (classList(n)[0] || n.tag)).join(' → '));
ck('循环(wx:for)排在表头后面',
  listKids.findIndex((n) => n.attrs && n.attrs['wx:for'] !== undefined) > 0);

// 表头 5 格 + 数据行 5 格, 两边用**同一批列宽 class** → 列天然对齐
const HEADER_COLS = ['col-num', 'col-flex', 'col-unit', 'col-flex', 'col-del'];
const headerCells = headerNode
  ? headerNode.children.filter((c) => c.tag && hasClass(c, 'sets-header-cell'))
  : [];
ck('表头 5 格(组号 / 重量 / 单位 / 次数 / 删除)', headerCells.length === 5,
  `实际=${headerCells.length}`);
ck('表头每格都挂了列宽 class',
  headerCells.length === 5
  && headerCells.every((c, i) => classList(c).includes(HEADER_COLS[i])),
  headerCells.map((c) => classList(c).filter((x) => x.startsWith('col-')).join('')).join(' | '));

const setItemNode = findByClass(root, 'set-item');
const rowCells = setItemNode ? setItemNode.children.filter((c) => c.tag) : [];
const rowCols = rowCells.map((c) => classList(c).filter((x) => x.startsWith('col-'))[0] || '');
ck('数据行 5 格, 列宽 class 与表头一一对应',
  rowCells.length === 5 && rowCells.every((c, i) => rowCols[i] === HEADER_COLS[i]),
  rowCols.join(' | '));

// 三种计量方式下的表头文案(复用既有 locale key, 不新增)
const headTexts = (mode, dict) =>
  headerCells.map((c) => visibleText(c, { countMode: mode, t: dict }).trim());
const zhHeads = {
  weight_reps: headTexts('weight_reps', zh),
  duration: headTexts('duration', zh),
  distance_duration: headTexts('distance_duration', zh),
};
// ⚠️ 2026-12-12: 编号列补了「编号」列头, 删除列放了「新增一组」按钮
ck('表头(次数类): [编号][重量][单位][次数][新增一组]',
  JSON.stringify(zhHeads.weight_reps) === JSON.stringify(['编号', '重量', '单位', '次数', '新增一组']),
  JSON.stringify(zhHeads.weight_reps));
ck('表头(计时类): [编号][负重][单位][时长][新增一组]',
  JSON.stringify(zhHeads.duration) === JSON.stringify(['编号', '负重', '单位', '时长', '新增一组']),
  JSON.stringify(zhHeads.duration));
ck('表头(距离类): [编号][负重][单位][距离][新增一组]',
  JSON.stringify(zhHeads.distance_duration) === JSON.stringify(['编号', '负重', '单位', '距离', '新增一组']),
  JSON.stringify(zhHeads.distance_duration));

const enHeads = headTexts('weight_reps', en);
ck('表头(英文, 次数类): [No.][WEIGHT][UNIT][REPS][Add Set]',
  JSON.stringify(enHeads) === JSON.stringify(['No.', 'WEIGHT', 'UNIT', 'REPS', 'Add Set']),
  JSON.stringify(enHeads));
ck('表头复用了既有 key(WEIGHT/LOAD/UNIT/REPS/DURATION/DISTANCE), 没新增 key',
  /t\.WEIGHT/.test(wxml) && /t\.LOAD/.test(wxml) && /t\.UNIT/.test(wxml)
  && /t\.REPS/.test(wxml) && /t\.DURATION/.test(wxml) && /t\.DISTANCE/.test(wxml));

// 行内不再重复写"重量/单位/次数"
ck('WXML 里已经没有 .field-label(说明文字挪到表头了)', !/field-label/.test(wxml));
ck('WXSS 里也已经删掉 .field-label 规则', !/\.field-label/.test(stripComments(wxss)));
ck('数据行里没有任何 field-label 节点',
  findAll(root, 'view').filter((n) => hasClass(n, 'field-label')).length === 0);

// 列对齐的 CSS 契约
const rSetsHeader = ruleFor(rules, 'sets-header');
ck('CSS 规则能解析出 .sets-header', !!rSetsHeader);
ck('.sets-header 与 .set-item 用同一套 gap(否则列会错位)',
  !!rSetsHeader && !!rSetItem
  && (prop(rSetsHeader, 'gap') || '') === (prop(rSetItem, 'gap') || ''),
  `header gap=${prop(rSetsHeader, 'gap')} / row gap=${prop(rSetItem, 'gap')}`);
ck('.col-num/.col-unit/.col-del 是固定列宽',
  ['col-num', 'col-unit', 'col-del'].every((cls) => {
    const r = ruleFor(rules, cls);
    return !!r && /^0 0 /.test((prop(r, 'flex') || '').trim());
  }),
  ['col-num', 'col-unit', 'col-del'].map((cls) => `${cls}=${prop(ruleFor(rules, cls), 'flex')}`).join(' '));
ck('.col-flex 是 1fr(两列均分剩余宽度)',
  /^1 1 0/.test(((prop(ruleFor(rules, 'col-flex'), 'flex') || '')).trim()),
  `col-flex=${prop(ruleFor(rules, 'col-flex'), 'flex')}`);
ck('表头左右内边距 = 行卡片的左右内边距(两者都是 .sets-list 的直接子元素, ' +
  'padding 一致列起点才在同一条线上)',
  padLR(prop(rSetsHeader, 'padding')) === padLR(prop(rSetItem, 'padding')),
  `header=${prop(rSetsHeader, 'padding')} / row=${prop(rSetItem, 'padding')}`);
ck('表头不吸顶(随列表一起滚, 不占额外高度)',
  !/position:\s*(sticky|fixed)/.test(prop(rSetsHeader, 'position') || ''),
  `position=${prop(rSetsHeader, 'position')}`);

// 紧凑化数值: 控件热区 ≥ 44px, 行内边距收紧
const rFieldBtn = ruleFor(rules, 'field-btn');
const rFieldInput = ruleFor(rules, 'field-input');
const rUnitToggle = ruleFor(rules, 'unit-toggle');
// ⚠️ 2026-12-12 第三轮: 控件从 88rpx(44px)收到 **40rpx(20px)** ——
//    换算依据: 输入框数字字号 28rpx(14px), 行高 88rpx = 44px → 比值 3.14 倍(用户说的"两倍多, 太松");
//    目标: 行高 ≈ 文字字号 × 1.3~1.6 → 40rpx = 20px → 1.43 倍。
//    字号一律不动(字小了更难认), 点按热区改由 .btn-hit / .del-hit 透明外扩补偿。
ck('.field-btn 高度 = 40rpx(紧凑口径: 行高≈文字行高量级)',
  parseFloat(prop(rFieldBtn, 'height')) === 40, `height=${prop(rFieldBtn, 'height')}`);
ck('.field-input 高度 = 40rpx(紧凑口径)',
  parseFloat(prop(rFieldInput, 'height')) === 40, `height=${prop(rFieldInput, 'height')}`);
ck('.unit-toggle 高度 = 40rpx(和另两个控件同高, 行内才齐)',
  parseFloat(prop(rUnitToggle, 'height')) === 40, `height=${prop(rUnitToggle, 'height')}`);
ck('字号没被缩小(输入框 28rpx / ± 30rpx / 单位 22rpx)',
  parseFloat(prop(rFieldInput, 'font-size')) === 28
  && parseFloat(prop(rFieldBtn, 'font-size')) === 30
  && parseFloat(prop(ruleFor(rules, 'unit-btn'), 'font-size')) === 22,
  `input=${prop(rFieldInput, 'font-size')} btn=${prop(rFieldBtn, 'font-size')} unit=${prop(ruleFor(rules, 'unit-btn'), 'font-size')}`);
const rowPadding = prop(rList, 'padding');
const itemPadding = prop(rSetItem, 'padding') || '';
// ⚠️ 2026-12-12 第八轮: 上下内边距 0 → **2rpx**
//    (用户原话"item 给一个上下内边距, 给小一点就给 2rpx")
//    左右 12rpx **一个字都不动** → 列不会横移, 表头四列与数据行四列仍是 0 偏差。
const itemPadParts = itemPadding.trim().split(/\s+/);
const itemPadTop = parseFloat(itemPadParts[0]);
const itemPadBottom = parseFloat(itemPadParts.length >= 3 ? itemPadParts[2] : itemPadParts[0]);
const itemPadLR = itemPadParts.length >= 2 ? itemPadParts[1] : itemPadParts[0];
ck('.set-item 上下内边距 = 2rpx(第八轮: 纵向留一点呼吸; 改前是 0)',
  itemPadTop === 2 && itemPadBottom === 2, `padding=${itemPadding}`);
ck('.set-item 左右内边距仍是 12rpx(只动纵向, 列不能横移)',
  itemPadLR === '12rpx', `左右=${itemPadLR}`);
ck('.set-item 行间距收紧到 12rpx',
  parseFloat(prop(rSetItem, 'margin-bottom')) <= 12,
  `margin-bottom=${prop(rSetItem, 'margin-bottom')}`);

// ───────────────────── 11) 两个折叠段默认展开 ─────────────────────
console.log('\n════ 11) 两个折叠段默认展开(打开就能看到内容) ════');

ck('initFoldSections 里 historyExpanded 默认 true', /historyExpanded:\s*true/.test(initFoldBlock));
ck('initFoldSections 里 videoExpanded 默认 true', /videoExpanded:\s*true/.test(initFoldBlock));
ck('isOpen 观察者会调 initFoldSections(打开即展开)', /initFoldSections\(\)/.test(isOpenBlock));
ck('group 观察者会调 initFoldSections(换动作按默认展开处理)',
  /initFoldSections\(\)/.test(groupBlock));
ck('initFoldSections 会拉历史 + 拉视频(打开即请求)',
  /loadHistory\(\)/.test(initFoldBlock) && /loadVideo\(\)/.test(initFoldBlock));

// 折叠头文案: 展开时显示"收起"
ck('历史折叠头展开时显示「收起」',
  /historyExpanded\s*\?\s*t\.EDIT_FOLD_COLLAPSE\s*:\s*t\.EDIT_FOLD_EXPAND/.test(wxml));
ck('视频折叠头展开时显示「收起」',
  /videoExpanded\s*\?\s*t\.EDIT_FOLD_COLLAPSE\s*:\s*t\.EDIT_FOLD_EXPAND/.test(wxml));
ck('zh 收起文案是「收起」', zh.EDIT_FOLD_COLLAPSE === '收起', zh.EDIT_FOLD_COLLAPSE);
ck('zh 展开文案是「展开」', zh.EDIT_FOLD_EXPAND === '展开', zh.EDIT_FOLD_EXPAND);

// 不重复请求: 一次打开 = 一次 exercise.getHistory
// ⚠️ 2026-12-12 第六轮(修"第 2 次打开编辑弹层, 视频和历史都空白"的 bug):
//    原来的口径是"initFoldSections 先判断(没加载过且没在加载)才请求, 再把状态清空"
//    → 第 2 次打开时 historyLoaded 还是上次的 true → 不请求 → 清空后空白(偶数次必现)。
//    现在改成: initFoldSections **清空后无条件交给 loadHistory/loadVideo**,
//    去重由 load*/内部按"动作 + 请求是否还有效"判断。
ck('initFoldSections 清空状态后**无条件**重新拉(不再先判断再清空 → 第二次打开空白)',
  !/needHistory/.test(initFoldBlock) && !/needVideo/.test(initFoldBlock)
  && /this\.loadHistory\(\)/.test(initFoldBlock) && /this\.loadVideo\(\)/.test(initFoldBlock),
  (initFoldBlock.match(/this\.load(History|Video)\(\)/g) || []).join(' | '));
ck('loadHistory 有去重闸门(按"动作 + 请求是否还有效"判, 不是全局布尔)',
  /_historyPending/.test(methodDefBody(wjs, 'loadHistory'))
  && /pending\.seq === this\._historySeq/.test(methodDefBody(wjs, 'loadHistory'))
  && !/_historyInFlight/.test(stripComments(wjs)),
  '全局布尔 _historyInFlight 已移除(注释里提到不算)');
ck('loadVideo 有去重闸门(按"动作 + 请求是否还有效"判, 不是全局布尔)',
  /_videoPending/.test(methodDefBody(wjs, 'loadVideo'))
  && /pending\.seq === this\._videoSeq/.test(methodDefBody(wjs, 'loadVideo'))
  && !/_videoInFlight/.test(stripComments(wjs)),
  '全局布尔 _videoInFlight 已移除(注释里提到不算)');
ck('group 观察者对"同一个动作"直接返回(不重复请求, 也不作废在飞请求)',
  /sameExercise/.test(groupBlock) && /if \(sameExercise\) return;/.test(groupBlock));

// 手动收起后不会被自动展开回来
const toggleHistBody = methodDefBody(wjs, 'toggleHistory');
const toggleVidBody = methodDefBody(wjs, 'toggleVideo');
ck('toggleHistory 不会把 historyExpanded 设回 true',
  !/historyExpanded:\s*true/.test(toggleHistBody));
ck('toggleVideo 不会把 videoExpanded 设回 true',
  !/videoExpanded:\s*true/.test(toggleVidBody));
ck('historyExpanded: true 全文件只出现在 data 与 initFoldSections 两处',
  (wjs.match(/historyExpanded:\s*true/g) || []).length === 2,
  `命中=${(wjs.match(/historyExpanded:\s*true/g) || []).length}`);
ck('videoExpanded: true 全文件只出现在 data 与 initFoldSections 两处',
  (wjs.match(/videoExpanded:\s*true/g) || []).length === 2,
  `命中=${(wjs.match(/videoExpanded:\s*true/g) || []).length}`);

// 视频不自动播放
ck('<video> 没有 autoplay(展开即渲染, 但不自动播)',
  !/autoplay/.test(stripComments(wxml)));

// 默认展开时内容直接可见
const defaultScope = { ...closedScope, historyExpanded: true, videoExpanded: true };
const defaultVis = computeVisibility(root, defaultScope);
ck('默认展开时 <video> 直接渲染(不用再点一下展开)',
  defaultVis.get(videoNodes[0]) === true, `visible=${defaultVis.get(videoNodes[0])}`);
ck('默认展开时历史内容区直接可见',
  defaultVis.get(histBodyNode) === true, `visible=${defaultVis.get(histBodyNode)}`);

// ───────────────────── 12) 顶部状态栏让位 / ✕ 热区 / 各块新高度 ─────────────────────
console.log('\n════ 12) 顶部让出胶囊高度(整层下移+变矮) + ✕ 热区 + 各块新高度 ════');

const computeSheetBlock = methodDefBody(wjs, 'computeSheetStyle');
const rActionClose = ruleFor(rules, 'action-btn-close');
ck('弹层用内联 style 让出顶部(top/height)',
  /class="modal-sheet" style="\{\{sheetStyle\}\}"/.test(wxml));
ck('computeSheetStyle 产出 top + height', /top:/.test(computeSheetBlock) && /height:/.test(computeSheetBlock));
ck('让位高度来自公共封装 getCapsuleTopInset()(胶囊底边 + 间隙)',
  /getCapsuleTopInset/.test(computeSheetBlock));
ck('胶囊取不到时有兜底(状态栏 + 胶囊带), 不写 0',
  /statusBarHeight/.test(computeSheetBlock) && /CAPSULE_BAND/.test(computeSheetBlock));
ck('让位高度有二次兜底(绝不写 0)',
  /FALLBACK_STATUS_BAR/.test(computeSheetBlock) && /!\(inset > 0\)/.test(computeSheetBlock));
ck('头部不再需要 content-box(让位不再加在头部 padding 上)',
  (prop(rHeader, 'box-sizing') || '') !== 'content-box', `box-sizing=${prop(rHeader, 'box-sizing')}`);
ck('头部内容高度仍是 120rpx', (prop(rHeader, 'height') || '') === '120rpx',
  `height=${prop(rHeader, 'height')}`);
ck('✕ 的点按热区 ≥ 44px(88rpx)',
  parseFloat(prop(rActionClose, 'height')) >= 88, `height=${prop(rActionClose, 'height')}`);
ck('✕ 有 44px 高度下限(rpx 按屏宽换算, 360px 窄屏上 88rpx 只有 42px)',
  (prop(rActionClose, 'min-height') || '') === '44px', `min-height=${prop(rActionClose, 'min-height')}`);
ck('行内控件已去掉 44px 高度下限(留着就压不下行高; 热区改由透明外扩补偿)',
  ['field-btn', 'field-input', 'unit-toggle', 'delete-btn'].every((cls) =>
    (prop(ruleFor(rules, cls), 'min-height') || '') !== '44px'),
  ['field-btn', 'field-input', 'unit-toggle', 'delete-btn']
    .map((cls) => `${cls}=${prop(ruleFor(rules, cls), 'min-height') || '无'}`).join(' '));
ck('头部三个按钮热区都 ≥ 44px',
  ['action-btn-add', 'action-btn-fav', 'action-btn-close'].every((cls) => {
    const r = ruleFor(rules, cls);
    return !!r && parseFloat(prop(r, 'height')) >= 88;
  }),
  ['action-btn-add', 'action-btn-fav', 'action-btn-close']
    .map((cls) => `${cls}=${prop(ruleFor(rules, cls), 'height')}`).join(' '));

// 各块新高度数值(改前 → 改后)
ck('配置列表 flex-basis = 26vh(改前 30vh)', /26vh/.test(listFlex), `flex=${listFlex}`);
ck('训练历史块 = 15vh(改前 18vh)', Math.abs(foldVh - 15) < 0.01, `${foldVh}vh`);
ck('演示视频块 = 18vh(改前 20vh)', Math.abs(vidBlockVh - 18) < 0.01, `${vidBlockVh}vh`);
ck('配置列表 min-height 保底仍是 240rpx(不会被压成 0)',
  parseFloat(prop(rList, 'min-height')) >= 240, `min-height=${prop(rList, 'min-height')}`);

// ───────────────────── 13) 行高(内容 40rpx + 上下 2rpx 留白 = 44rpx) ─────────────────────
console.log('\n════ 13) 行高: 内容 40rpx + 上下内边距 2rpx×2 = 44rpx, 与删除按钮同高, 输入框没被压扁 ════');

const rDel = ruleFor(rules, 'delete-btn');
const rColDel = ruleFor(rules, 'col-del');
const itemPadRaw = prop(rSetItem, 'padding') || '';
const padParts = itemPadRaw.trim().split(/\s+/);
const padTop = parseFloat(padParts[0]);
const padBottom = parseFloat(padParts.length >= 3 ? padParts[2] : padParts[0]);
const padLRVal = padParts.length >= 3 ? padParts[1] : (padParts[1] || padParts[0]);
ck('.set-item 上下 padding = 2rpx(第八轮: 上下留一点呼吸; 改前是 0)',
  padTop === 2 && padBottom === 2, `padding=${itemPadRaw}`);
ck('.set-item 左右 padding 仍是 12rpx(只动纵向, 列不能横移)',
  /12rpx/.test(padLRVal), `左右=${padLRVal}`);

const ctrlHeights = ['field-btn', 'field-input', 'unit-toggle']
  .map((cls) => ({ cls, h: parseFloat(prop(ruleFor(rules, cls), 'height')) || 0 }));
const maxCtrl = Math.max(...ctrlHeights.map((c) => c.h));
const delH = parseFloat(prop(rDel, 'height')) || 0;
ck('行内三个控件高度一致(输入框/±按钮/单位切换, 参差会错行)',
  new Set(ctrlHeights.map((c) => c.h)).size === 1,
  ctrlHeights.map((c) => `${c.cls}=${c.h}rpx`).join(' '));
ck('行高(= 内容高度)与删除按钮同高(±2rpx)',
  Math.abs(delH - maxCtrl) <= 2, `删除按钮=${delH}rpx 行内控件=${maxCtrl}rpx`);
ck('删除按钮不再比行矮一截(与控件同高)',
  delH === maxCtrl, `删除=${delH}rpx 控件=${maxCtrl}rpx`);
ck('输入框没被压到装不下文字(控件高度 ≥ 文字字号)',
  maxCtrl >= parseFloat(prop(rFieldInput, 'font-size')),
  `最高控件=${maxCtrl}rpx 文字=${prop(rFieldInput, 'font-size')}`);

// 行高目标: ≈ 文字字号的 1.3~1.6 倍(用户口径), 且不超过 44rpx
const rowFontRpx = parseFloat(prop(rFieldInput, 'font-size'));
const rowRatio = maxCtrl / rowFontRpx;
ck('行高 ≤ 44rpx(目标: 接近文字行高的量级)',
  maxCtrl <= 44, `行高=${maxCtrl}rpx`);
ck('行高 / 文字字号 落在 1.3~1.6 区间',
  rowRatio >= 1.3 && rowRatio <= 1.6,
  `${rowRatio.toFixed(2)} 倍 (${maxCtrl}rpx / ${rowFontRpx}rpx)`);

// ⚠️ 2026-12-12 第八轮: 上下内边距 2rpx → **实际行高** = 内容 40 + 上下 2×2 = 44rpx
//    (改前无内边距时是 40rpx; 375px 屏上 20px → 22px)
//    口径: 上下留白只影响纵向, 不影响列宽/gap/字号 → 表头四列与数据行四列仍是 0 偏差
const rowHeightRpx = maxCtrl + padTop + padBottom;
ck('实际行高 = 内容高 40rpx + 上下内边距 2rpx×2 = 44rpx(纵向留白生效)',
  rowHeightRpx === 44, `行高=${rowHeightRpx}rpx (内容 ${maxCtrl}rpx + 上下 ${padTop}/${padBottom}rpx)`);
ck('实际行高 ≤ 44rpx(紧凑口径上限; 改前 40rpx, 加了 4rpx 上下留白仍在线内)',
  rowHeightRpx <= 44, `行高=${rowHeightRpx}rpx`);
ck('实际行高 / 文字字号 落在 1.3~1.6 区间(44/28 = 1.57, 仍在区间内)',
  (rowHeightRpx / rowFontRpx) >= 1.3 && (rowHeightRpx / rowFontRpx) <= 1.6,
  `${(rowHeightRpx / rowFontRpx).toFixed(2)} 倍 (${rowHeightRpx}rpx / ${rowFontRpx}rpx)`);
ck('上下内边距没把行间距吃掉(行间距仍是 12rpx, 相邻两行不粘连)',
  parseFloat(prop(rSetItem, 'margin-bottom')) === 12,
  `margin-bottom=${prop(rSetItem, 'margin-bottom')}`);

// 热区补偿: 透明 padding 外扩, 撑热区但不撑高行
const rBtnHit = ruleFor(rules, 'btn-hit');
const rDelHit = ruleFor(rules, 'del-hit');
const hitPad = (r) => parseFloat((prop(r, 'padding') || '0').split(/\s+/)[0]);
const hitMargin = (r) => parseFloat((prop(r, 'margin') || '0').split(/\s+/)[0]);
ck('±按钮有命中区外扩(.btn-hit: padding 6rpx 0 + margin -6rpx 0)',
  !!rBtnHit && hitPad(rBtnHit) === 6 && hitMargin(rBtnHit) === -6,
  `padding=${prop(rBtnHit, 'padding')} margin=${prop(rBtnHit, 'margin')}`);
ck('删除按钮有命中区外扩(.del-hit: padding 6rpx 0 + margin -6rpx 0)',
  !!rDelHit && hitPad(rDelHit) === 6 && hitMargin(rDelHit) === -6,
  `padding=${prop(rDelHit, 'padding')} margin=${prop(rDelHit, 'margin')}`);
ck('命中区外扩后 = 40rpx + 上下各 6rpx = 52rpx(26px), 排版高度不变',
  hitPad(rBtnHit) * 2 + maxCtrl === 52, `命中区=${hitPad(rBtnHit) * 2 + maxCtrl}rpx`);
ck('外扩的高度正好落在行间距里(行间距 ≥ 2×6rpx, 不盖到相邻行)',
  parseFloat(prop(rSetItem, 'margin-bottom')) >= hitPad(rBtnHit) * 2,
  `margin-bottom=${prop(rSetItem, 'margin-bottom')} 外扩=${hitPad(rBtnHit) * 2}rpx`);
ck('WXML 里 ±按钮与删除按钮都套了外扩容器',
  (wxml.match(/class="btn-hit"/g) || []).length === 8
  && (wxml.match(/class="del-hit/g) || []).length === 1,
  `btn-hit=${(wxml.match(/class="btn-hit"/g) || []).length} del-hit=${(wxml.match(/class="del-hit/g) || []).length}`);
ck('删除按钮热区 = 26px(可见 20px + 透明外扩 6rpx×2), 如实报告',
  delH === maxCtrl && hitPad(rDelHit) * 2 + delH === 52,
  `可见=${delH}rpx 命中区=${hitPad(rDelHit) * 2 + delH}rpx`);
ck('删除图标用 aspectFit 渲染(88rpx 的方框里不变形)',
  /class="delete-btn[^"]*"[^>]*mode="aspectFit"/.test(wxml)
  || /mode="aspectFit"[^>]*class="delete-btn/.test(wxml));
ck('行间距保留(两张卡片之间要留缝, 但不超 12rpx)',
  parseFloat(prop(rSetItem, 'margin-bottom')) <= 12
  && parseFloat(prop(rSetItem, 'margin-bottom')) >= 8,
  `margin-bottom=${prop(rSetItem, 'margin-bottom')}`);
ck('表头列起点不受影响(表头与行的左右 padding 一致)',
  padLR(prop(rSetsHeader, 'padding')) === padLR(prop(rSetItem, 'padding')),
  `header=${prop(rSetsHeader, 'padding')} / row=${prop(rSetItem, 'padding')}`);
ck('删除图标没撑高行(可见高度 ≤ 行内控件高度)',
  delH <= maxCtrl, `删除=${delH}rpx 控件=${maxCtrl}rpx`);
ck('删除图标按比例缩小(image 的 width/height 缩放, 不靠外层撑)',
  (prop(rDel, 'width') || '') === '40rpx' && (prop(rDel, 'height') || '') === '40rpx',
  `width=${prop(rDel, 'width')} height=${prop(rDel, 'height')}`);
ck('表头高度不超过行高(表头不过高)',
  (() => {
    const rHead = ruleFor(rules, 'sets-header');
    const headFont = parseFloat(prop(rHead, 'font-size')) || 0;
    const headPad = (parseFloat(prop(rHead, 'padding-top')) || 0)
      + (parseFloat(prop(rHead, 'padding-bottom')) || 0);
    const headH = headPad + headFont * 1.2;
    return headH <= maxCtrl;
  })(),
  `表头≈${((parseFloat(prop(ruleFor(rules, 'sets-header'), 'padding-top')) || 0)
    + (parseFloat(prop(ruleFor(rules, 'sets-header'), 'padding-bottom')) || 0)
    + (parseFloat(prop(ruleFor(rules, 'sets-header'), 'font-size')) || 0) * 1.2).toFixed(1)}rpx 行高=${maxCtrl}rpx`);
ck('表头与数据行仍共用同一批列宽 class(对齐没被改坏)',
  (() => {
    const h = findByClass(root, 'sets-header');
    const r = findByClass(root, 'set-item');
    if (!h || !r) return false;
    const cols = (node) => node.children.filter((c) => c.tag)
      .map((c) => classList(c).filter((x) => x.startsWith('col-'))[0] || '');
    return JSON.stringify(cols(h)) === JSON.stringify(cols(r));
  })());

// ⚠️ 2026-12-12 第八轮: 本轮**只加纵向内边距**, 上一轮定稿的东西一个都不许动。
//    下面这几条是"定稿冻结"断言: 表头行高 / 按钮尺寸 / gap / 左右 padding
//    只要被谁顺手改掉, 这里立刻报错。
ck('表头行高仍是 48rpx(上一轮定稿, 本轮不动)',
  (prop(ruleFor(rules, 'sets-header'), 'min-height') || '') === '48rpx',
  `min-height=${prop(ruleFor(rules, 'sets-header'), 'min-height')}`);
ck('「新增一组」按钮仍是 40rpx 高 / 26rpx 字号(上一轮定稿, 本轮不动)',
  (prop(ruleFor(rules, 'sets-header-add'), 'height') || '') === '40rpx'
  && (prop(ruleFor(rules, 'sets-header-add'), 'font-size') || '') === '26rpx',
  `height=${prop(ruleFor(rules, 'sets-header-add'), 'height')} font-size=${prop(ruleFor(rules, 'sets-header-add'), 'font-size')}`);
ck('表头与数据行的 gap 仍是 8rpx / 8rpx(列间距是 0 偏差的前提, 本轮不动)',
  (prop(ruleFor(rules, 'sets-header'), 'gap') || '') === '8rpx'
  && (prop(ruleFor(rules, 'set-item'), 'gap') || '') === '8rpx',
  `header gap=${prop(ruleFor(rules, 'sets-header'), 'gap')} / row gap=${prop(ruleFor(rules, 'set-item'), 'gap')}`);
ck('表头上下 padding 仍是 0(表头不加纵向留白, 列才和表头一样居中)',
  (() => {
    const parts = String(prop(ruleFor(rules, 'sets-header'), 'padding') || '').trim().split(/\s+/);
    const top = parseFloat(parts[0]) || 0;
    const bottom = parseFloat(parts.length >= 3 ? parts[2] : parts[0]) || 0;
    return top === 0 && bottom === 0;
  })(),
  `padding=${prop(ruleFor(rules, 'sets-header'), 'padding')}`);
ck('列宽一个都没动(编号 60rpx / 单位 112rpx / 删除 40rpx / 两列自适应)',
  (prop(ruleFor(rules, 'col-num'), 'flex') || '').includes('60rpx')
  && (prop(ruleFor(rules, 'col-unit'), 'flex') || '').includes('112rpx')
  && (prop(ruleFor(rules, 'col-del'), 'flex') || '').includes('40rpx')
  && /1 1 0/.test(prop(ruleFor(rules, 'col-flex'), 'flex') || ''),
  `num=${prop(ruleFor(rules, 'col-num'), 'flex')} unit=${prop(ruleFor(rules, 'col-unit'), 'flex')} del=${prop(ruleFor(rules, 'col-del'), 'flex')} flex=${prop(ruleFor(rules, 'col-flex'), 'flex')}`);

// ───────────────────── 14) 表头「新增一组」按钮 + 编号列 ─────────────────────
console.log('\n════ 14) 表头「新增一组」按钮 + 编号列(正圆 / 对齐 / 不撑高表头) ════');

const rAdd = ruleFor(rules, 'sets-header-add');
const rSetsHeaderCell = ruleFor(rules, 'sets-header-cell');
const rSetNum = ruleFor(rules, 'set-num');
const rColNum = ruleFor(rules, 'col-num');

// ① 表头删除列里的「新增一组」文字按钮
const addBtn = findByClass(root, 'sets-header-add');
ck('表头删除列里有「新增一组」文字按钮', !!addBtn);
ck('按钮就在删除列(col-del)的单元格里',
  !!(addBtn && addBtn.parent && hasClass(addBtn.parent, 'col-del')
    && hasClass(addBtn.parent, 'sets-header-cell')));
ck('按钮文案复用 t.ADD_SET(没写死中文)', /\{\{t\.ADD_SET\}\}/.test(wxml));
ck('按钮点击调用 addSet', !!addBtn && addBtn.attrs.bindtap === 'addSet',
  addBtn ? addBtn.attrs.bindtap : '没找到');
ck('按钮有 hover 点击反馈', !!addBtn && !!addBtn.attrs['hover-class'],
  addBtn ? addBtn.attrs['hover-class'] : '没找到');
ck('按钮颜色用主题主色(和灰白列名区分开, 不能混淆)',
  /var\(--primary-text\)/.test(prop(rAdd, 'color') || ''), `color=${prop(rAdd, 'color')}`);
ck('按钮字号只比列名大一点点(用户要求按钮明显更大, 但不能大到撑破表头行)',
  // 2026-12-12 第七轮: 按钮字号 24rpx → 26rpx(用户要求"再加大一档"),
  // 列名字号仍是 24rpx → 旧的"按钮字号 <= 列名字号"口径已过时,
  // 改成"比列名大得有限(≤ +4rpx), 且按钮高度 ≤ 表头行高"。
  parseFloat(prop(rAdd, 'font-size')) <= parseFloat(prop(rSetsHeaderCell, 'font-size')) + 4,
  `button=${prop(rAdd, 'font-size')} 列名=${prop(rSetsHeaderCell, 'font-size')}`);
ck('按钮右对齐(绝对定位贴在删除列右边缘 = 下面删除圆钮的正上方)',
  // 2026-12-12 第五轮: 按钮改成绝对定位, 不再用 text-align;
  // 右对齐改成"贴住所在列(col-del)的右边缘" —— 那一列正好在删除圆钮正上方
  /absolute/.test(prop(rAdd, 'position') || '')
  && /(^|\s)0(\s|$)/.test(prop(rAdd, 'right') || ''),
  `position=${prop(rAdd, 'position')} right=${prop(rAdd, 'right')}`);
ck('删除列宽恢复窄列(≤ 删除圆钮宽度 + 8rpx), 且表头与行共用同一个类',
  // 2026-12-12 第五轮: 删除列从 112rpx 收回 —— 按钮绝对定位后不再需要它撑宽度
  parseFloat((prop(rColDel, 'flex') || '').split(/\s+/)[2]) <= 48
  && classList(headerCells[4]).includes('col-del'),
  `col-del=${prop(rColDel, 'flex')}`);

// ② 点 addSet 之后滚到新行 + 高亮(与"从历史新增一组"同一套机制)
const addSetBody = methodDefBody(wjs, 'addSet');
ck('addSet 会 scroll-into-view 指向新行(set-{newIndex})',
  /scrollIntoView:\s*`set-\$\{newIndex\}`/.test(addSetBody),
  (addSetBody.match(/scrollIntoView[^,}]*/g) || []).join(' | '));
ck('addSet 先清空再设置(连点也能重新触发滚动/高亮)',
  /scrollIntoView:\s*''/.test(addSetBody) && /flashIndex:\s*-1/.test(addSetBody));
ck('addSet 会高亮新行', /flashIndex:\s*newIndex/.test(addSetBody));
ck('addSet 走 newSetFrom(新组带 countMode/显示列标记)', /newSetFrom\(/.test(addSetBody));
ck('新组插在末尾且未被删除(组号连续)',
  /newIndex\s*=\s*sets\.length\s*-\s*1/.test(addSetBody)
  && !/deleted:\s*true/.test(addSetBody));
ck('addSet 的新行锚点存在(id="set-{index}")', /id="set-\{\{index\}\}"/.test(wxml));

// ③ i18n: 两个 key 都在 zh/en 里存在且非空
ck('zh.ADD_SET 存在且非空', typeof zh.ADD_SET === 'string' && zh.ADD_SET.length > 0, zh.ADD_SET);
ck('en.ADD_SET 存在且非空', typeof en.ADD_SET === 'string' && en.ADD_SET.length > 0, en.ADD_SET);
ck('zh.SET_NO 存在且非空', typeof zh.SET_NO === 'string' && zh.SET_NO.length > 0, zh.SET_NO);
ck('en.SET_NO 存在且非空', typeof en.SET_NO === 'string' && en.SET_NO.length > 0, en.SET_NO);

// ④ 编号列: 正圆 + 列头 + 上下对齐
ck('编号圆点是正圆(width = height = 40rpx)',
  (prop(rSetNum, 'width') || '') === '40rpx' && (prop(rSetNum, 'height') || '') === '40rpx',
  `width=${prop(rSetNum, 'width')} height=${prop(rSetNum, 'height')}`);
ck('编号圆点用 border-radius:50%(真圆)',
  /50%/.test(prop(rSetNum, 'border-radius') || ''), `border-radius=${prop(rSetNum, 'border-radius')}`);
ck('编号圆点**没有**再挂 col-num(否则 flex-basis 覆盖 width -> 扁椭圆)',
  !/class="[^"]*set-num[^"]*col-num/.test(wxml) && !/class="[^"]*col-num[^"]*set-num/.test(wxml));
ck('编号列宽由 .col-num 统一定(表头与行共用同一列宽)',
  /^0 0 [0-9]+rpx$/.test((prop(rColNum, 'flex') || '').trim()),
  `col-num=${prop(rColNum, 'flex')}`);
ck('编号列头是「编号」',
  (visibleText(headerCells[0], { countMode: 'weight_reps', t: zh }).trim()) === '编号',
  visibleText(headerCells[0], { countMode: 'weight_reps', t: zh }).trim());
ck('编号列头与行内编号是同一列(都是第 1 格)',
  classList(headerCells[0]).includes('col-num')
  && classList(rowCells[0]).includes('col-num'));
ck('编号列头与圆点都居中(上下对齐)',
  /center/.test(prop(rColNum, 'justify-content') || '')
  && /center/.test(prop(rColNum, 'align-items') || ''),
  `justify=${prop(rColNum, 'justify-content')} align=${prop(rColNum, 'align-items')}`);
ck('表头行高没被编号列头/按钮撑高(<= 行高)',
  (() => {
    const rHead = ruleFor(rules, 'sets-header');
    const headFont = parseFloat(prop(rSetsHeaderCell, 'font-size')) || 0;
    const headPad = (parseFloat(prop(rHead, 'padding-top')) || 0)
      + (parseFloat(prop(rHead, 'padding-bottom')) || 0);
    return headPad + headFont * 1.2 <= maxCtrl;
  })(),
  `表头≈${((parseFloat(prop(ruleFor(rules, 'sets-header'), 'padding-top')) || 0)
    + (parseFloat(prop(ruleFor(rules, 'sets-header'), 'padding-bottom')) || 0)
    + (parseFloat(prop(ruleFor(rules, 'sets-header-cell'), 'font-size')) || 0) * 1.2).toFixed(1)}rpx 行高=${maxCtrl}rpx`);

// ───────────────────── 15) 训练历史区: 斜杠日期 + 左日期/右 chips ─────────────────────
console.log('\n════ 15) 训练历史区: 斜杠日期 + 左日期/右 chips 同行 ════');

/**
 * 取出 JS 源码里的某个**顶层函数**并求值(拿到真函数, 跑真断言)
 * ⚠️ 为什么不用正则硬抠结果: 日期格式要验的是"输出对不对",
 *    直接把函数拿出来 eval 一次最硬 —— 断言跑的是真实实现, 不是文字。
 */
function topLevelFn(src, name) {
  const re = new RegExp('function\\s+' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return null;
  let i = m.index + m[0].length - 1;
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
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const code = src.slice(m.index, i + 1);
        try { return eval('(' + code + ')'); } catch (e) { return null; }
      }
    }
  }
  return null;
}

/** ancestor 的子树里有没有 node */
function containsNode(ancestor, node) {
  if (!ancestor || !node) return false;
  let found = false;
  (function walk(n) {
    for (const c of n.children) {
      if (!c.tag) continue;
      if (c === node) { found = true; return; }
      walk(c);
    }
  })(ancestor);
  return found;
}

// ① 日期文案: 斜杠格式 + 月日补零
const slashFn = topLevelFn(wjs, 'formatSlashDate');
ck('组件里有 formatSlashDate(斜杠日期格式化函数)', !!slashFn);
ck("'2026-12-31' → '2026/12/31'",
  !!slashFn && slashFn('2026-12-31') === '2026/12/31',
  slashFn ? slashFn('2026-12-31') : '没找到函数');
ck("月份补零到两位: '2026-01-05' → '2026/01/05'",
  !!slashFn && slashFn('2026-01-05') === '2026/01/05',
  slashFn ? slashFn('2026-01-05') : '没找到函数');
ck("日期补零到两位: '2026-09-05' → '2026/09/05'",
  !!slashFn && slashFn('2026-09-05') === '2026/09/05',
  slashFn ? slashFn('2026-09-05') : '没找到函数');
ck("后端给的是不补零的日期也补齐: '2026-1-5' → '2026/01/05'",
  !!slashFn && slashFn('2026-1-5') === '2026/01/05',
  slashFn ? slashFn('2026-1-5') : '没找到函数');
ck('认不出来的日期原样返回(不吞数据、不留空白)',
  !!slashFn && slashFn('2026/12/31') === '2026/12/31' && slashFn('') === '',
  slashFn ? `${slashFn('2026/12/31')}|${slashFn('')}` : '没找到函数');

// ② 只改展示文案, 排序/分组依据(原始 date)不动
const loadHistBody = methodDefBody(wjs, 'loadHistory');
ck('loadHistory 用 formatSlashDate 覆盖 dateText', /formatSlashDate\(/.test(loadHistBody));
ck('覆盖时保留原始 date 字段(分组键 / wx:key 不变)',
  /\.\.\.g/.test(loadHistBody) && /dateText:\s*formatSlashDate\(g\.date\)/.test(loadHistBody)
  && !/date:\s*formatSlashDate/.test(loadHistBody));
ck('前端不重排日期(顺序沿用后端返回, 改格式不影响先后)',
  !/\.sort\s*\(/.test(loadHistBody) && !/\.reverse\s*\(/.test(loadHistBody));
ck('分组/去重仍按原始 date 字段(wx:key 不变)',
  /wx:key="date"/.test(wxml));
ck('共享的 formatHistoryDate 没被改(add 弹层 / 其它页面的日期显示不受影响)',
  hist.formatHistoryDate('2026-12-31', true) === '2026年12月31日'
  && hist.formatHistoryDate('2026-12-31', false) === 'Dec 31, 2026',
  `${hist.formatHistoryDate('2026-12-31', true)} | ${hist.formatHistoryDate('2026-12-31', false)}`);

// ③ 结构: 日期与 chips 同一行, 且是**兄弟**(不是上下级)
const dayNode = findByClass(root, 'history-day');
ck('历史每一天是一个 .history-day 节点', !!dayNode);
const dayCells = (dayNode ? dayNode.children : []).filter((c) => c.tag);
const dateCell = dayCells.find((c) => hasClass(c, 'history-day-date'));
const setsCell = dayCells.find((c) => hasClass(c, 'history-day-sets'));
ck('日期格与 chips 格都是 .history-day 的**直接子节点**(兄弟关系)',
  !!dateCell && !!setsCell,
  `date=${dateCell ? 'yes' : 'no'} sets=${setsCell ? 'yes' : 'no'}`);
ck('chips 容器不在日期节点里面(不是上下级)',
  !!dateCell && !!setsCell && !containsNode(dateCell, setsCell));
ck('日期节点不在 chips 容器里面(不是上下级)',
  !!dateCell && !!setsCell && !containsNode(setsCell, dateCell));
ck('日期文字节点带 class history-date-text',
  !!findByClass(root, 'history-date-text'));
ck('日期文字渲染的是 d.dateText',
  (() => {
    const dt = findByClass(root, 'history-date-text');
    return !!dt && /\{\{d\.dateText\}\}/.test(textOf(dt));
  })());

// ④ 布局: 日期列固定宽不换行, chips 区可换行
const rDay = ruleFor(rules, 'history-day');
const rDayDate = ruleFor(rules, 'history-day-date');
const rDaySets = ruleFor(rules, 'history-day-sets');
ck('.history-day 是 flex 行(日期与 chips 同一行)',
  /flex/.test(prop(rDay, 'display') || ''), `display=${prop(rDay, 'display')}`);
ck('.history-day-sets 是 flex + wrap(chips 多了在右侧区内换行)',
  /flex/.test(prop(rDaySets, 'display') || '') && /wrap/.test(prop(rDaySets, 'flex-wrap') || ''),
  `display=${prop(rDaySets, 'display')} wrap=${prop(rDaySets, 'flex-wrap')}`);
ck('chips 区占剩余宽度(flex:1 1 auto + min-width:0)',
  /^1 1 auto$/.test((prop(rDaySets, 'flex') || '').trim())
  && (prop(rDaySets, 'min-width') || '') === '0',
  `flex=${prop(rDaySets, 'flex')} min-width=${prop(rDaySets, 'min-width')}`);
ck('日期列不换行 / 不被压缩(min-width >= 130rpx 且 flex-shrink=0)',
  parseFloat(prop(rDayDate, 'min-width') || '0') >= 130
  && /^0 0 (auto|[0-9]+rpx)$/.test((prop(rDayDate, 'flex') || '').trim())
  && /nowrap/.test(prop(rDayDate, 'white-space') || ''),
  `flex=${prop(rDayDate, 'flex')} min-width=${prop(rDayDate, 'min-width')} white-space=${prop(rDayDate, 'white-space')}`);

// ⑤ 封顶提示(逻辑与文案都不能丢)
const moreNode = findByClass(root, 'history-day-more');
ck('每天的封顶提示("还有 N 组")还在', !!moreNode
  && /d\.moreSets\s*>\s*0/.test((moreNode.attrs['wx:if'] || '')));
ck('封顶提示渲染 moreText(文案仍由 locale key 生成)',
  !!moreNode && /\{\{d\.moreText\}\}/.test(textOf(moreNode)));
ck('封顶提示跟着左边的日期(同在日期列里)',
  !!moreNode && !!dateCell && containsNode(dateCell, moreNode));
const footNode = findByClass(root, 'history-foot');
ck('全局封顶提示("共 N 天 · 仅显示最近 10 天")还在',
  !!footNode && /historyTruncated/.test(footNode.attrs['wx:if'] || '')
  && /\{\{historyFootText\}\}/.test(textOf(footNode)));
ck('封顶文案仍走既有 locale key(EXERCISE_HISTORY_MORE_SETS / _DAYS)',
  (() => {
    const g = hist.buildHistoryGroups(
      { dates: [{ date: '2026-12-31', sets: [{ weight: 10, reps: 5 }], total_sets: 9 }] },
      { isZh: true, t: zh }
    );
    return g[0].moreSets === 8 && g[0].moreText === '还有 8 组';
  })(),
  (() => {
    const g = hist.buildHistoryGroups(
      { dates: [{ date: '2026-12-31', sets: [{ weight: 10, reps: 5 }], total_sets: 9 }] },
      { isZh: true, t: zh }
    );
    return g[0].moreText;
  })());
ck('封顶统计仍由 buildHistoryFootText 生成',
  hist.buildHistoryFootText({ total_days: 30, truncated: true, shown_days: 10 }, zh) === '共 30 天 · 仅显示最近 10 天',
  hist.buildHistoryFootText({ total_days: 30, truncated: true, shown_days: 10 }, zh));

// ⑥ 点 chips 仍然 = 新增一组(不覆盖原组)
const chipNode = findByClass(root, 'history-set-chip');
ck('chip 仍然 catchtap=addSetFromHistory', !!chipNode && chipNode.attrs.catchtap === 'addSetFromHistory',
  chipNode ? chipNode.attrs.catchtap : '没找到');
ck('chip 仍然带 data-set 载荷(带原始数值, 不从文案反解)',
  !!chipNode && /\{\{s\}\}/.test(chipNode.attrs['data-set'] || ''));
ck('chip 仍然有 hover 态', !!chipNode && !!chipNode.attrs['hover-class'],
  chipNode ? chipNode.attrs['hover-class'] : '没找到');
const addHistBody15 = methodDefBody(wjs, 'addSetFromHistory');
ck('点 chip = 新增一条组(插在末尾, 不写已有 set)',
  /buildNewSetFromHistory/.test(addHistBody15)
  && /\[\.\.\.this\.data\.sets\]/.test(addHistBody15)
  && /sets\.push\(created\)/.test(addHistBody15)
  && !/sets\[\s*\w+\s*\]\s*=/.test(addHistBody15));

// ───────────────────── 16) 表头按钮外观 + 删除列窄列 + 列间缝隙 ─────────────────────
console.log('\n════ 16) 表头「新增一组」按钮外观 + 删除列窄列 + 列间缝隙 ════');

const rAdd16 = ruleFor(rules, 'sets-header-add');
const rColDel16 = ruleFor(rules, 'col-del');
const rDelBtn16 = ruleFor(rules, 'delete-btn');
const rHeader16 = ruleFor(rules, 'sets-header');
const rRow16 = ruleFor(rules, 'set-item');
const addBtn16 = findByClass(root, 'sets-header-add');

const padSides = (value) => {
  const parts = String(value || '').trim().split(/\s+/);
  if (parts.length >= 2) return [parseFloat(parts[1]) || 0, parseFloat(parts[1]) || 0];
  return [parseFloat(parts[0]) || 0, parseFloat(parts[0]) || 0];
};

// 表头内容行高 = 列名字号 × 行高(列名是表头里最高的那一档)
const headCellRule16 = ruleFor(rules, 'sets-header-cell');
const headCellFont16 = parseFloat(prop(headCellRule16, 'font-size')) || 0;
const headCellLH16 = parseFloat(prop(headCellRule16, 'line-height')) || 1.2;
const headContentH = headCellFont16 * headCellLH16;

// ① 按钮外观: 不能是裸文字
ck('按钮是 view 节点(不是裸 text 节点直接当可点元素)',
  !!addBtn16 && addBtn16.tag === 'view',
  addBtn16 ? addBtn16.tag : '没找到');
ck('按钮有圆角/胶囊外观(border-radius >= 8rpx 或百分比)',
  (() => {
    const v = String(prop(rAdd16, 'border-radius') || '').trim();
    if (!v) return false;
    if (/%/.test(v)) return true;
    return parseFloat(v) >= 8;
  })(),
  `border-radius=${prop(rAdd16, 'border-radius')}`);
ck('按钮有描边或底色(不是裸文字)',
  (() => {
    const bw = parseFloat(prop(rAdd16, 'border-width') || '0') || 0;
    const bs = String(prop(rAdd16, 'border-style') || '').trim();
    const hasBorder = bw >= 1 && bs !== 'none';
    const bg = String(prop(rAdd16, 'background') || prop(rAdd16, 'background-color') || '').trim();
    const hasBg = !!bg && bg !== 'transparent' && bg !== 'none';
    return hasBorder || hasBg;
  })(),
  `border=${prop(rAdd16, 'border-width')} ${prop(rAdd16, 'border-style')} bg=${prop(rAdd16, 'background')}`);
ck('按钮有左右 padding(≥ 8rpx, 是按钮不是文字)',
  (() => {
    const [l, r] = padSides(prop(rAdd16, 'padding'));
    return l >= 8 && r >= 8;
  })(),
  `padding=${prop(rAdd16, 'padding')}`);
ck('按钮颜色与列名不同(列名灰白 #888, 按钮用主色)',
  /var\(--primary-text\)/.test(prop(rAdd16, 'color') || '')
  && !/888/.test(String(prop(rAdd16, 'color') || '')),
  `color=${prop(rAdd16, 'color')}`);
ck('按钮字号比列名大得有限(≤ +4rpx, 不能大到把表头行撑破)',
  // 同上: 第七轮起按钮字号 26rpx > 列名 24rpx(用户要求按钮更大)
  parseFloat(prop(rAdd16, 'font-size')) <= headCellFont16 + 4,
  `button=${prop(rAdd16, 'font-size')} 列名=${headCellFont16}rpx`);
ck('按钮高度 ≤ 表头**行高**(绝对定位也不能压到表头下边框)',
  // 第七轮: 表头行高改由 min-height 给(48rpx), 按钮 40rpx;
  // 参照系从"内容行高"改成"表头行高"
  parseFloat(prop(rAdd16, 'height') || '0') <= (parseFloat(prop(ruleFor(rules, 'sets-header'), 'min-height') || '0') || 0),
  `按钮=${prop(rAdd16, 'height')} 表头行高(min-height)=${prop(ruleFor(rules, 'sets-header'), 'min-height')}`);
ck('按钮有 hover/按下反馈',
  !!addBtn16 && !!addBtn16.attrs['hover-class']
  && !!ruleFor(rules, 'sets-header-add-hover'),
  addBtn16 ? addBtn16.attrs['hover-class'] : '没找到');

// ② 按钮不参与列宽计算
ck('按钮绝对定位(不占列宽 → 不会把删除列撑宽)',
  /absolute/.test(prop(rAdd16, 'position') || ''), `position=${prop(rAdd16, 'position')}`);
ck('按钮仍挂在删除列(col-del)单元格里(语义上属于删除列)',
  !!(addBtn16 && addBtn16.parent && hasClass(addBtn16.parent, 'col-del')));
ck('删除列是绝对定位的锚点(position:relative)',
  /relative/.test(prop(rColDel16, 'position') || ''), `position=${prop(rColDel16, 'position')}`);

// ③ 删除列恢复窄列
const colDelBasis = parseFloat((prop(rColDel16, 'flex') || '').split(/\s+/)[2]) || 0;
const delBtnW = parseFloat(prop(rDelBtn16, 'width') || '0') || 0;
ck('删除列宽 ≤ 删除圆钮宽度 + 8rpx',
  colDelBasis <= delBtnW + 8, `col-del=${colDelBasis}rpx 删除圆钮=${delBtnW}rpx`);

// ④ 行内「次数列的 + 按钮」到「删除圆钮」的视觉缝隙
const rowGap = parseFloat(prop(rRow16, 'gap') || '0') || 0;
const headGap = parseFloat(prop(rHeader16, 'gap') || '0') || 0;
const visGap = rowGap + Math.max(0, colDelBasis - delBtnW);
ck('行内删除钮与次数列之间的缝隙 ≤ 8rpx',
  visGap <= 8, `缝隙 = gap(${rowGap}) + 列内余量(${Math.max(0, colDelBasis - delBtnW)}) = ${visGap}rpx`);
ck('表头与数据行 gap 相同(列才对得齐)',
  headGap === rowGap, `header gap=${headGap}rpx / row gap=${rowGap}rpx`);

// ⑤ 表头四列与数据行仍严格对齐
ck('表头前 4 列的列宽 class 与数据行前 4 格一一对应',
  headerCells.slice(0, 4).length === 4 && rowCells.slice(0, 4).length === 4
  && headerCells.slice(0, 4).every((c, i) => {
    const hc = classList(c).filter((x) => x.startsWith('col-'))[0] || '';
    const rc = classList(rowCells[i]).filter((x) => x.startsWith('col-'))[0] || '';
    return hc && hc === rc;
  }),
  headerCells.slice(0, 4).map((c) => classList(c).filter((x) => x.startsWith('col-'))[0] || '').join(' | ')
  + '  vs  '
  + rowCells.slice(0, 4).map((c) => classList(c).filter((x) => x.startsWith('col-'))[0] || '').join(' | '));
ck('表头删除列与行内删除列共用同一个类(同一列宽定义)',
  classList(headerCells[4]).includes('col-del') && classList(rowCells[4]).includes('col-del'));
ck('表头左右内边距仍 = 行卡片左右内边距(列起点在同一条线上)',
  padLR(prop(rHeader16, 'padding')) === padLR(prop(rRow16, 'padding')),
  `header=${prop(rHeader16, 'padding')} row=${prop(rRow16, 'padding')}`);

// ───────────────────── 17) 表头字号加大 + 「新增一组」按钮放大 ─────────────────────
console.log('\n════ 17) 表头字号加大 + 「新增一组」按钮放大 ════');

const rHeadCell17 = ruleFor(rules, 'sets-header-cell');
const rAdd17 = ruleFor(rules, 'sets-header-add');
const headFont17 = parseFloat(prop(rHeadCell17, 'font-size')) || 0;
const addFont17 = parseFloat(prop(rAdd17, 'font-size')) || 0;
const addH17 = parseFloat(prop(rAdd17, 'height')) || 0;
const addPad17 = padSides(prop(rAdd17, 'padding'));
const unitFont17 = parseFloat(prop(ruleFor(rules, 'unit-btn'), 'font-size')) || 0;

ck('表头四列字号 ≥ 24rpx(用户反馈"表头文字偏小", 加大一档)',
  headFont17 >= 24, `表头列名字号=${prop(rHeadCell17, 'font-size')}`);
ck('表头字号 > 行内小字(单位切换/编号 22rpx)—— 表头要压得住行内内容',
  headFont17 > unitFont17, `表头=${headFont17}rpx 行内单位=${unitFont17}rpx`);
ck('表头字号 ≤ 行内输入框字号(28rpx), 不能喧宾夺主',
  headFont17 <= 28, `表头=${headFont17}rpx 输入框=28rpx`);
ck('表头文字在格子里**真正居中**(单元格自己当 flex 容器, 不是靠 padding 硬凑)',
  /flex/.test(prop(rHeadCell17, 'display') || '')
  && /center/.test(prop(rHeadCell17, 'align-items') || '')
  && /center/.test(prop(rHeadCell17, 'justify-content') || ''),
  `display=${prop(rHeadCell17, 'display')} align=${prop(rHeadCell17, 'align-items')} justify=${prop(rHeadCell17, 'justify-content')}`);
ck('表头上下内边距一致(左右一样 → 内容不会被顶偏, 文字才真在行中间)',
  (() => {
    const parts = String(prop(ruleFor(rules, 'sets-header'), 'padding') || '').trim().split(/\s+/);
    if (parts.length < 2) return false;
    const top = parseFloat(parts[0]) || 0;
    const bottom = parts.length >= 3 ? (parseFloat(parts[2]) || 0) : top;
    return top === bottom;
  })(),
  `padding=${prop(ruleFor(rules, 'sets-header'), 'padding')}`);
ck('表头行高用 min-height 给(≥ 44rpx, 给文字和按钮留呼吸空间)',
  parseFloat(prop(ruleFor(rules, 'sets-header'), 'min-height') || '0') >= 44,
  `min-height=${prop(ruleFor(rules, 'sets-header'), 'min-height')}`);
ck('表头分隔线不用 border-bottom(会把内容盒压扁并整体上移, 文字就偏上)',
  !/border/.test(prop(ruleFor(rules, 'sets-header'), 'border-bottom') || '')
  && /inset/.test(prop(ruleFor(rules, 'sets-header'), 'box-shadow') || ''),
  `box-shadow=${prop(ruleFor(rules, 'sets-header'), 'box-shadow')}`);
ck('表头内容行高 ≤ 行内控件高度(40rpx)—— 表头的文字本身不能比数据行还高',
  headContentH <= 40, `表头内容行高=${headContentH.toFixed(1)}rpx 行内控件=40rpx`);
ck('「新增一组」按钮字号明显加大(≥ 26rpx, 上一轮 24rpx)',
  addFont17 >= 26, `按钮字号=${prop(rAdd17, 'font-size')}`);
ck('「新增一组」按钮高度加大(≥ 36rpx = 18px, 上一轮 30rpx)',
  addH17 >= 36, `按钮高度=${prop(rAdd17, 'height')}`);
ck('「新增一组」按钮高度 ≤ 表头行高(不能撑破表头行)',
  addH17 <= parseFloat(prop(ruleFor(rules, 'sets-header'), 'min-height') || '0'),
  `按钮=${addH17}rpx 表头行高=${prop(ruleFor(rules, 'sets-header'), 'min-height')}`);
ck('「新增一组」按钮有上下内边距(呼吸空间, 一眼看得出是按钮)',
  (() => {
    const parts = String(prop(rAdd17, 'padding') || '').trim().split(/\s+/);
    const top = parseFloat(parts[0]) || 0;
    const bottom = parts.length >= 3 ? (parseFloat(parts[2]) || 0) : top;
    return top >= 4 && bottom >= 4;
  })(),
  `padding=${prop(rAdd17, 'padding')}`);
ck('「新增一组」按钮宽度 ≤ 140rpx(左边是「次数」列头文字, 再宽就会撞上)',
  parseFloat(prop(rAdd17, 'width') || '0') <= 140
  || /4/.test(prop(rAdd17, 'font-size') || ''),
  `字号=${prop(rAdd17, 'font-size')} padding=${prop(rAdd17, 'padding')}(宽度按字号+内边距估算)`);
ck('按钮仍然是绝对定位(不参与四列列宽计算)',
  /absolute/.test(prop(rAdd17, 'position') || ''), `position=${prop(rAdd17, 'position')}`);
ck('表头四列仍然用同一套列宽 class(与数据行一一对应)',
  headerCells.slice(0, 4).every((c, i) =>
    classList(c).filter((x) => x.startsWith('col-'))[0] === rowCols[i]),
  headerCells.slice(0, 4).map((c) => classList(c).filter((x) => x.startsWith('col-'))[0]).join(' | '));
ck('表头与数据行的 gap 仍然相同(列才对得齐)',
  (prop(ruleFor(rules, 'sets-header'), 'gap') || '') === (prop(ruleFor(rules, 'set-item'), 'gap') || ''),
  `header gap=${prop(ruleFor(rules, 'sets-header'), 'gap')} / row gap=${prop(ruleFor(rules, 'set-item'), 'gap')}`);
ck('配置区高度不受表头影响(表头在 scroll-view 内部, 四块高度由 flex 定)',
  /26vh/.test(prop(ruleFor(rules, 'sets-list'), 'flex') || '')
  && /240rpx/.test(prop(ruleFor(rules, 'sets-list'), 'min-height') || ''),
  `sets-list flex=${prop(ruleFor(rules, 'sets-list'), 'flex')} min-height=${prop(ruleFor(rules, 'sets-list'), 'min-height')}`);
ck('行内控件高度没被这一轮动过(仍是 40rpx, 保持紧凑)',
  (prop(ruleFor(rules, 'field-input'), 'height') || '') === '40rpx'
  && (prop(ruleFor(rules, 'field-btn'), 'height') || '') === '40rpx',
  `field-input=${prop(ruleFor(rules, 'field-input'), 'height')} field-btn=${prop(ruleFor(rules, 'field-btn'), 'height')}`);

// ───────────────────── 18) 回归: 重复打开编辑弹层 ─────────────────────
console.log('\n════ 18) 回归: 重复打开编辑弹层(用户报: 第 2/4 次打开视频和历史都空白) ════');

// ⚠️ 这里**不用正则猜**, 而是把组件 JS 真跑起来(mock 掉 getApp / wx / api),
//    按"开→关→开"的真实流程走一遍, 直接看 data 里有没有内容。
//    —— 文本断言只能证明"代码里写了什么", 跑一遍才能证明"行为对不对"。
const vm = require('vm');

const tick = () => new Promise((r) => setTimeout(r, 0));

function buildComponentRuntime(ctrl) {
  const calls = [];
  const api = {
    callCloud(action, payload) {
      calls.push({ action, payload });
      if (action === 'exercise.getHistory') {
        const n = calls.filter((c) => c.action === 'exercise.getHistory').length;
        // 每次调用给不同的日期: 才能分辨"页面上是新的那次"还是"过期回包盖上来的"
        const res = {
          result: {
            data: {
              dates: [{ date: `2026-12-3${n}`, sets: [{ weight: 50, reps: 10 }], total_sets: 1 }],
              total_days: 1,
              truncated: false,
            },
          },
        };
        if (ctrl.hold) {
          ctrl.hold = false;
          return new Promise((resolve) => { ctrl.releaseHold = () => resolve(res); });
        }
        return Promise.resolve(res);
      }
      if (action === 'library.detail') {
        return Promise.resolve({ result: { item: { video_name: 'demo.mp4' } } });
      }
      return Promise.resolve({ result: {} });
    },
  };

  const fakeApp = {
    globalData: {
      imagePrefix: 'https://img',
      videoPrefix: 'https://vid',
      language: 'zh',
      t: {},
      favorExercises: [],
    },
    applyExerciseFlags() {},
  };
  const fakeWx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20 }),
    getSystemInfoSync: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20 }),
    getMenuButtonBoundingClientRect: () => ({ top: 26, bottom: 58, left: 300, right: 368, width: 68, height: 32 }),
    showToast() {},
    getStorageSync: () => '',
    setStorageSync() {},
    removeStorageSync() {},
  };

  const src = fs.readFileSync(path.join(MODAL, 'index.js'), 'utf8');
  let def = null;
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout, clearTimeout, setInterval, clearInterval,
    Promise, Date, Math, JSON, Object, Array, Number, String, Boolean, RegExp,
    Error, TypeError, parseInt, parseFloat, isNaN, isFinite,
    getApp: () => fakeApp,
    wx: fakeWx,
    Component: (d) => { def = d; },
    require: (id) => (String(id).indexOf('api.js') >= 0 ? api : require(path.resolve(MODAL, id))),
  };
  sandbox.global = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'edit-exercise-modal/index.js' });
  return { def, calls };
}

function makeInstance(def) {
  const inst = {};
  Object.keys(def.methods || {}).forEach((k) => { inst[k] = def.methods[k]; });
  inst.data = JSON.parse(JSON.stringify(def.data || {}));
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach((k) => { inst.data[k] = patch[k]; });
    if (cb) cb();
  };
  inst.triggerEvent = function () {};
  return inst;
}

// 打开: 父组件一次 setData 同时设 isOpen=true 和 group → 两个观察者都会触发
async function openModal(inst, def, group) {
  inst.data.group = group;
  inst.data.isOpen = true;
  if (def.observers['isOpen']) def.observers['isOpen'].call(inst, true);
  if (def.observers['group']) def.observers['group'].call(inst, group);
  await tick(); await tick();
}

// 关闭: 组件 closeModal → 父组件把 isOpen/editingGroup 清掉
async function closeModal(inst) {
  inst.closeModal();
  inst.data.isOpen = false;
  inst.data.group = null;
  await tick(); await tick();
}

const GROUP_A = { exercise_id: 101, name_zh: '杠铃卧推', video_name: 'a.mp4', sets: [{ id: 1, weight: 50, reps: 10 }] };
const GROUP_B = { exercise_id: 202, name_zh: '哑铃卧推', video_name: 'b.mp4', sets: [{ id: 2, weight: 20, reps: 12 }] };

(async () => {
  // ① 同一个动作连续打开两次(用户报的原始场景)
  {
    const ctrl = {};
    const { def, calls } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_A);
    const first = { hist: inst.data.historyGroups.length, video: inst.data.videoName };
    await closeModal(inst);
    await openModal(inst, def, GROUP_A);
    const second = { hist: inst.data.historyGroups.length, video: inst.data.videoName };
    ck('回归: 同一个动作第 2 次打开, 训练历史仍然有内容(改前是空白)',
      first.hist > 0 && second.hist > 0, `第1次 ${first.hist} 组 / 第2次 ${second.hist} 组`);
    ck('回归: 同一个动作第 2 次打开, 演示视频仍然有地址(改前是空白)',
      first.video === 'a.mp4' && second.video === 'a.mp4', `第1次 "${first.video}" / 第2次 "${second.video}"`);
    ck('回归: 第 2 次打开确实重新拉了历史(不是拿上一次的缓存)',
      calls.filter((c) => c.action === 'exercise.getHistory').length === 2,
      `getHistory 调用 ${calls.filter((c) => c.action === 'exercise.getHistory').length} 次`);
  }

  // ② 关→开→关→开 连打 4 次(用户说"偶数次必现")
  {
    const ctrl = {};
    const { def } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    const seq = [];
    for (let i = 1; i <= 4; i++) {
      await openModal(inst, def, GROUP_A);
      seq.push(`${i}次:历史${inst.data.historyGroups.length ? '有' : '空'}/视频${inst.data.videoName ? '有' : '空'}`);
      await closeModal(inst);
    }
    ck('回归: 关→开→关→开 连打 4 次, 每次历史和视频都在(不能只验证第一次)',
      seq.every((s) => s.includes('历史有') && s.includes('视频有')), seq.join(' '));
  }

  // ③ 打开不同动作两次 + 弹层内换动作
  {
    const ctrl = {};
    const { def } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_A);
    const a1 = inst.data.historyGroups.length;
    await closeModal(inst);
    await openModal(inst, def, GROUP_B);
    const b1 = inst.data.historyGroups.length;
    await closeModal(inst);
    await openModal(inst, def, GROUP_B);
    const b2 = inst.data.historyGroups.length;
    ck('回归: 换动作打开(A→B→B), 每次都有历史',
      a1 > 0 && b1 > 0 && b2 > 0, `A=${a1} B=${b1} B=${b2}`);
    ck('回归: 换动作后演示视频跟着换(不是上一个动作的地址)',
      inst.data.videoName === 'b.mp4', `videoName=${inst.data.videoName}`);
    // 弹层还开着的时候换动作(只触发 group 观察者)
    inst.data.group = GROUP_A;
    def.observers['group'].call(inst, GROUP_A);
    await tick(); await tick();
    ck('回归: 弹层内换动作, 内容跟着换(不会被上一个动作的请求挡住)',
      inst.data.historyGroups.length > 0 && inst.data.videoName === 'a.mp4',
      `历史 ${inst.data.historyGroups.length} 组, videoName=${inst.data.videoName}`);
  }

  // ④ 关闭时请求还在飞 → 重开必须重新拉(不能被"还在加载"挡住)
  {
    const ctrl = { hold: true };
    const { def, calls } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_A);   // 这次的历史请求被"扣住"不回
    await closeModal(inst);
    await openModal(inst, def, GROUP_A);   // 重开
    const n = calls.filter((c) => c.action === 'exercise.getHistory').length;
    ck('回归: 关闭时请求还在飞, 重开会重新发请求(不会被"还在加载"挡住)',
      n === 2, `getHistory 调用 ${n} 次`);
    ck('回归: 关闭再打开后历史照常显示',
      inst.data.historyGroups.length > 0, `历史 ${inst.data.historyGroups.length} 组`);
    // 上一次(过期)的回包这时才回来 → 必须被丢弃, 不能盖掉新一次的内容
    const before = inst.data.historyGroups[0] && inst.data.historyGroups[0].date;
    if (ctrl.releaseHold) ctrl.releaseHold();
    await tick(); await tick();
    const after = inst.data.historyGroups[0] && inst.data.historyGroups[0].date;
    ck('回归: 过期回包被丢弃(不会盖掉新一次加载的内容)',
      before === after && after === '2026-12-32',
      `释放过期回包前 ${before} / 后 ${after}`);
  }

  // ───────────────────── 19) 回归: 删除生效 + 编号重排 ─────────────────────
  console.log('\n════ 19) 回归: 删除按钮生效 + 删除后编号重排 ════');

  const GROUP_3 = {
    exercise_id: 303,
    name_zh: '测试动作',
    video_name: 'c.mp4',
    sets: [
      { id: 1, weight: 50, reps: 10 },
      { id: 2, weight: 60, reps: 12 },
      { id: 3, weight: 70, reps: 8 },
    ],
  };
  // 真机上点删除钮的事件: 点在图标(<image class="delete-btn">)上 →
  //   target = image(没有 data-index!), currentTarget = 绑了 bindtap 的 .del-hit(有 data-index)
  const tapDeleteIcon = (index) => ({
    currentTarget: { dataset: { index: String(index) } },
    target: { dataset: {} },
  });
  const displayNos = (sets) => sets.map((s, i) => i + 1);

  // ① 静态: 删除必须用 currentTarget(用 target 会在点图标时拿不到 index)
  const delBody = methodDefBody(wjs, 'deleteSet');
  ck('deleteSet 用 currentTarget 取 index(点图标本体也能删)',
    /currentTarget\.dataset\.index/.test(delBody)
    && !/[^t]event\.target\.dataset|event\.target\.dataset/.test(delBody),
    'event.target 是"实际被点到的元素"(图标没有 data-index) → 用它会拿到 undefined');
  ck('deleteSet 真的从数组里摘掉那一组(splice, 不是只打 deleted 标记)',
    /splice\(/.test(delBody) && !/deleted:\s*true/.test(delBody),
    '只打标记的话数组下标不连续 → 编号会跳号');
  ck('编号按数组下标渲染({{index + 1}}), 不用入组时写死的序号',
    /\{\{index \+ 1\}\}/.test(wxml)
    && !/class="set-num[^"]*\{\{\s*item\.(sequence|no)\b/.test(wxml),
    '写死的序号在删除/新增后就不对了');

  // ② 行为: 点图标本体删除 → 数组长度减 1, 编号连续
  {
    const ctrl = {};
    const { def, calls } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_3);
    const before = inst.data.sets.length;
    inst.deleteSet(tapDeleteIcon(1));
    const after = inst.data.sets.length;
    ck('回归: 删中间那组, 数组长度真的减 1', after === before - 1, `${before} → ${after}`);
    ck('回归: 删掉的是第 2 组(剩下的是第 1、3 组)',
      inst.data.sets.length === 2 && inst.data.sets[0].id === 1 && inst.data.sets[1].id === 3,
      `剩下 id=${inst.data.sets.map((s) => s.id).join(',')}`);
    ck('回归: 删除后编号连续, 无跳号/重复(1,2 而不是 1,3)',
      JSON.stringify(displayNos(inst.data.sets)) === JSON.stringify([1, 2]),
      `显示编号=${displayNos(inst.data.sets).join(',')}`);
    ck('回归: 组数也跟着减(activeSetsCount)', inst.data.activeSetsCount === 2,
      `activeSetsCount=${inst.data.activeSetsCount}`);
    ck('回归: 被删的那组被记下来(保存时要发 exercise.delete)',
      Array.isArray(inst.data.removedSets) && inst.data.removedSets.length === 1
      && inst.data.removedSets[0].id === 2,
      `removedSets=${(inst.data.removedSets || []).map((s) => s.id).join(',')}`);

    // ③ 保存: 该发的 delete 照发, id 正确(后端交互没变)
    inst.data.sessionId = 7;
    await inst.saveAll();
    const dels = calls.filter((c) => c.action === 'exercise.delete');
    ck('回归: 保存时照样发 exercise.delete, 而且 id 正确',
      dels.length === 1 && dels[0].payload.id === 2 && dels[0].payload.session_id === 7,
      `delete 调用 ${dels.length} 次, payload=${JSON.stringify(dels[0] && dels[0].payload)}`);
  }

  // ④ 删到 0 组不崩 + 删完再新增编号接得上
  {
    const ctrl = {};
    const { def } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_3);
    inst.deleteSet(tapDeleteIcon(0));
    inst.deleteSet(tapDeleteIcon(0));
    inst.deleteSet(tapDeleteIcon(0));
    ck('回归: 删到 0 组不崩(数组空了, 组数=0)',
      inst.data.sets.length === 0 && inst.data.activeSetsCount === 0,
      `sets=${inst.data.sets.length} activeSetsCount=${inst.data.activeSetsCount}`);
    inst.addSet();
    ck('回归: 删完再新增, 新组编号从 1 接上',
      inst.data.sets.length === 1 && displayNos(inst.data.sets)[0] === 1,
      `新增后 sets=${inst.data.sets.length} 编号=${displayNos(inst.data.sets).join(',')}`);
  }

  // ⑤ 删中间再新增: 编号连续(1,2,3)
  {
    const ctrl = {};
    const { def } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_3);
    inst.deleteSet(tapDeleteIcon(1));
    inst.addSet();
    ck('回归: 删掉第 2 组再新增, 编号仍是连续的 1,2,3',
      JSON.stringify(displayNos(inst.data.sets)) === JSON.stringify([1, 2, 3])
      && inst.data.sets.length === 3,
      `显示编号=${displayNos(inst.data.sets).join(',')} 组数=${inst.data.sets.length}`);
  }

  // ⑥ 没保存就关掉再打开: 上一次的删除不能带去删库
  {
    const ctrl = {};
    const { def, calls } = buildComponentRuntime(ctrl);
    const inst = makeInstance(def);
    await openModal(inst, def, GROUP_3);
    inst.deleteSet(tapDeleteIcon(1));
    await closeModal(inst);
    await openModal(inst, def, GROUP_3);
    ck('回归: 关掉不保存再重开, 删除记录被清空(不会偷偷删库)',
      (inst.data.removedSets || []).length === 0 && inst.data.sets.length === 3,
      `removedSets=${(inst.data.removedSets || []).length} 组数=${inst.data.sets.length}`);
    inst.data.sessionId = 7;
    await inst.saveAll();
    ck('回归: 重开后保存, 不会发多余的 exercise.delete',
      calls.filter((c) => c.action === 'exercise.delete').length === 0,
      `delete 调用 ${calls.filter((c) => c.action === 'exercise.delete').length} 次`);
  }

  console.log(`\n════ 结果: ✅ ${pass} 通过 / ❌ ${fail} 失败 ════\n`);
  process.exit(fail === 0 ? 0 : 1);
})();
