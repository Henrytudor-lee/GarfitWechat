#!/usr/bin/env node
/**
 * 「活动 tab / 达人推荐前端已下线」—— 回归自检脚本
 *
 * 跑法:
 *   node tools/check-pro-removed.js
 *
 * 背景(2026-12-23):
 *   微信审核未通过(达人推荐相关内容不合规) → 用户决定前端全部下线;
 *   后端接口 / 数据表 / 达人数据一律保留不动, 本脚本只盯前端表现层:
 *
 *   ① 活动 tab 与 pro 三/四级页面、共用组件、数据层、图标、专用工具脚本已删除
 *   ② app.json / custom-tabbar 只剩 训练 / 动作库 / 统计 / 我的 四个 tab
 *   ③ 首页不再有「活动」「达人推荐」区块(无残留 DOM / 数据字段 / 样式 / 组件注册),
 *      但首页其它模块(为你推荐 / 日历 / 历史 / Bento / tabbar)且仍在
 *   ④ locales 不再有 PRO_* / ACTIVITY_* 词条; 中英词条数量仍一一对应、无重复
 *   ⑤ 全量扫描 miniprogram/ 业务代码与用户可见文案: 无达人推荐/活动页残留
 *   ⑥ 引用完整性: app.json 注册页面、usingComponents、图标资源都真实存在(无断引用)
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log(`  ✅ ${name}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n── ${title} ──`);
}

function read(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return null;
  }
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('._')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'miniprogram_npm' || e.name === 'node_modules') continue;
      walk(p, out);
    } else {
      out.push(p);
    }
  }
  return out;
}

console.log('「活动 tab / 达人推荐前端已下线」—— 自检');
console.log('='.repeat(64));

// ────────────────────────────────────────────────
section('① 已删除文件/目录');
{
  const goneFiles = [
    'pages/activity/index.js',
    'pages/activity/index.json',
    'pages/activity/index.wxml',
    'pages/activity/index.wxss',
    'pages/pro/index.js',
    'pages/pro/curator/index.js',
    'pages/pro/board/index.js',
    'pages/pro/share/index.js',
    'components/pro-share-card/index.js',
    'utils/pro-shares.js',
    'utils/pro-shares-mock.js',
    'images/icons/activity.png',
    'images/icons/activity-active.png',
  ];
  for (const rel of goneFiles) {
    check(`已删除 ${rel}`, !fs.existsSync(path.join(MP, rel)));
  }
  const goneDirs = ['pages/activity', 'pages/pro', 'components/pro-share-card'];
  for (const rel of goneDirs) {
    check(`已删除目录 ${rel}`, !fs.existsSync(path.join(MP, rel)));
  }
  const goneTools = [
    'check-activity-tab.js',
    'check-pro-recommend-ui.js',
    'check-pro-recommendation.js',
    'gen-activity-icon.js',
    'gen-pro-shares-mock.js',
    'preview-tabbar-icons.js',
    'pro-library-snapshot-20261212.json',
  ];
  for (const name of goneTools) {
    check(`已删除专用工具 ${name}`, !fs.existsSync(path.join(ROOT, 'tools', name)));
  }
}

// ────────────────────────────────────────────────
section('② 路由与 tabBar: 活动 tab 已移除');
{
  const appJson = JSON.parse(read(path.join(MP, 'app.json')) || '{}');
  const pages = appJson.pages || [];
  check('app.json 未注册 pages/activity/index', !pages.includes('pages/activity/index'));
  check('app.json 未注册任何 pages/pro/*',
    !pages.some((p) => /^pages\/pro(\/|$)/.test(p)), pages.join(', '));
  const tb = appJson.tabBar || {};
  check('tabBar 仍是自定义(custom: true)', tb.custom === true, `custom=${tb.custom}`);
  const paths = (tb.list || []).map((x) => x.pagePath);
  check('tabBar 顺序 = 训练/动作库/统计/我的',
    JSON.stringify(paths) === JSON.stringify([
      'pages/index/index',
      'pages/library/index',
      'pages/stats/index',
      'pages/profile/index',
    ]), paths.join(' → '));
  check('tabBar 不再引用 activity 图标',
    !JSON.stringify(tb).includes('images/icons/activity'));

  const tabSrc = read(path.join(MP, 'components/custom-tabbar/index.js')) || '';
  const ids = [...tabSrc.matchAll(/\{\s*id:\s*'([a-z]+)'/g)].map((m) => m[1]);
  check('custom-tabbar 顺序 = training/library/stats/profile',
    JSON.stringify(ids) === JSON.stringify(['training', 'library', 'stats', 'profile']),
    ids.join(' → '));
  check('custom-tabbar 不再引用 activity 图标或页面',
    !/activity\.png|activity-active\.png|\/pages\/activity\//.test(tabSrc));
  check('custom-tabbar 不再有 ACTIVITY labelKey', !/labelKey:\s*'ACTIVITY'/.test(tabSrc));
}

// ────────────────────────────────────────────────
section('③ 首页: 活动/达人推荐区块移除, 其它模块完好');
{
  const wxml = read(path.join(MP, 'pages/index/index.wxml')) || '';
  const js = read(path.join(MP, 'pages/index/index.js')) || '';
  const jsonSrc = read(path.join(MP, 'pages/index/index.json')) || '';
  const wxss = read(path.join(MP, 'pages/index/index.wxss')) || '';
  const json = JSON.parse(jsonSrc || '{}');

  check('首页 WXML 无达人推荐/活动区块',
    !/达人|牛人|PRO_|pro-share-card|pro-share|proShare|onProEntryGo|activity-pro-board/.test(wxml));
  check('首页 JS 无 pro 数据层与入口函数',
    !/pro-shares|fetchShares|proShare|PRO_SHARE_LIMIT|_loadProShares|onProEntryGo|onProShareTap|activityFocus/.test(js));
  check('首页 JSON 不再注册 pro-share-card',
    !(json.usingComponents || {})['pro-share-card']);
  check('首页 WXSS 无 pro-state / section-link 残留',
    !/\.pro-state|\.section-link/.test(wxss));

  // 首页其它模块不能被误删
  check('首页仍挂着为你推荐 recommend-strip', wxml.includes('<recommend-strip'));
  check('首页仍挂着全部推荐弹框 recommend-sheet', wxml.includes('<recommend-sheet'));
  check('首页仍保留训练日历模块', wxml.includes('t.FITNESS_CALENDAR'));
  check('首页仍保留历史记录模块', wxml.includes('t.HISTORY'));
  check('首页仍保留 Bento 统计模块', wxml.includes('t.BENTO_TITLE'));
  check('首页仍保留自定义日期选择', wxml.includes('picker-overlay'));
  check('首页仍保留动作删除模式遮罩', wxml.includes('delete-mode-mask'));
  check('首页底部 tabbar 高亮 training', wxml.includes('custom-tabbar active="training"'));
  check('首页 JS 仍保留 _bootstrap 数据加载', js.includes('_bootstrap'));
}

// ────────────────────────────────────────────────
section('④ i18n: 无 PRO_* / ACTIVITY_* 词条, 中英对齐');
{
  const zh = read(path.join(MP, 'locales/zh.js')) || '';
  const en = read(path.join(MP, 'locales/en.js')) || '';
  const keysOf = (src) => {
    const out = [];
    const re = /"([A-Z0-9_]+)"\s*:/g;
    let m;
    while ((m = re.exec(src))) out.push(m[1]);
    return out;
  };
  const zk = keysOf(zh);
  const ek = keysOf(en);
  check('zh 无 PRO_* 词条', !zk.some((k) => k.startsWith('PRO_')), zk.filter((k) => k.startsWith('PRO_')).join(', '));
  check('en 无 PRO_* 词条', !ek.some((k) => k.startsWith('PRO_')), ek.filter((k) => k.startsWith('PRO_')).join(', '));
  check('zh 无 ACTIVITY* 词条', !zk.some((k) => k === 'ACTIVITY' || k.startsWith('ACTIVITY_')),
    zk.filter((k) => k === 'ACTIVITY' || k.startsWith('ACTIVITY_')).join(', '));
  check('en 无 ACTIVITY* 词条', !ek.some((k) => k === 'ACTIVITY' || k.startsWith('ACTIVITY_')),
    ek.filter((k) => k === 'ACTIVITY' || k.startsWith('ACTIVITY_')).join(', '));
  check('zh/en 词条数量一致', zk.length === ek.length, `zh=${zk.length} en=${ek.length}`);
  check('zh 无重复 key', new Set(zk).size === zk.length);
  check('en 无重复 key', new Set(ek).size === ek.length);
  check('zh 仍保留为你推荐词条', zh.includes('"RECOMMEND_TITLE"'));
  check('zh 仍保留训练日历词条', zh.includes('"FITNESS_CALENDAR"'));
}

// ────────────────────────────────────────────────
section('⑤ 全量扫描 miniprogram/: 无达人推荐/活动页残留');
{
  const files = walk(MP).filter((f) => /\.(js|wxml|wxss|json)$/.test(f));
  const hits = [];
  const patterns = [
    { name: 'pro-shares 引用', re: /pro-shares/ },
    { name: 'pro-share-card 引用', re: /pro-share-card/ },
    { name: 'proShare 字段', re: /proShare/ },
    { name: 'pages/pro 路由', re: /pages\/pro(\/|'|"|$)/ },
    { name: 'pages/activity 路由', re: /pages\/activity/ },
    { name: 'activityFocus 状态', re: /activityFocus/ },
    { name: 'pro.* API action', re: /pro\.(curators|creatorDetail|boardItems|itemDetail|shares|shareDetail)/ },
    { name: 'PRO_ 词典 key', re: /\bPRO_[A-Z_]+/ },
    { name: 'ACTIVITY 词典 key', re: /\bACTIVITY_[A-Z_]+|\bACTIVITY\b/ },
    { name: '达人/牛人 文案', re: /达人|牛人/ },
  ];
  for (const f of files) {
    const src = read(f);
    if (!src) continue;
    for (const p of patterns) {
      if (p.re.test(src)) {
        const rel = path.relative(MP, f);
        const line = src.split('\n').findIndex((l) => p.re.test(l)) + 1;
        hits.push(`${rel}:${line} ${p.name}`);
      }
    }
  }
  check('业务代码与文案零残留', hits.length === 0, hits.slice(0, 8).join(' ; '));
}

// ────────────────────────────────────────────────
section('⑥ 引用完整性: 页面/组件/图标无断引用');
{
  const appJson = JSON.parse(read(path.join(MP, 'app.json')) || '{}');
  const pages = appJson.pages || [];
  const missingPages = pages.filter((p) => !['.js', '.wxml', '.wxss', '.json']
    .every((ext) => fs.existsSync(path.join(MP, `${p}${ext}`))));
  check('app.json 注册页面文件齐全', missingPages.length === 0, missingPages.join(', '));

  // 所有页面/组件 json 的 usingComponents 路径都存在
  const allJson = walk(MP).filter((f) => f.endsWith('.json'));
  const brokenComp = [];
  for (const f of allJson) {
    let obj;
    try { obj = JSON.parse(read(f)); } catch (e) { continue; }
    const uc = obj.usingComponents || {};
    for (const [name, target] of Object.entries(uc)) {
      if (typeof target !== 'string' || target.startsWith('plugin://')) continue;
      const base = target.startsWith('/')
        ? path.join(MP, target.replace(/^\//, ''))
        : path.resolve(path.dirname(f), target);
      if (!fs.existsSync(`${base}.js`) && !fs.existsSync(`${base}.json`)) {
        brokenComp.push(`${path.relative(MP, f)} → ${name}:${target}`);
      }
    }
  }
  check('usingComponents 引用全部存在', brokenComp.length === 0, brokenComp.slice(0, 6).join(' ; '));

  // 本地图标引用存在(排除 CDN 的 {{imgPrefix}}/icons/...)
  const iconRefs = new Set();
  for (const f of walk(MP).filter((x) => /\.(js|wxml|wxss|json)$/.test(x))) {
    const src = read(f) || '';
    const re = /\/images\/icons\/([a-zA-Z0-9_-]+\.png)/g;
    let m;
    while ((m = re.exec(src))) iconRefs.add(m[1]);
  }
  const missingIcons = [...iconRefs].filter((n) => !fs.existsSync(path.join(MP, 'images/icons', n)));
  check('本地图标引用全部存在', missingIcons.length === 0, missingIcons.join(', '));

  // measure-tab-icons 的图标清单不再包含已删活动图标
  const measureSrc = read(path.join(ROOT, 'tools/measure-tab-icons.js')) || '';
  check('measure-tab-icons 不再列 activity.png', !measureSrc.includes("'activity.png'"));
}

console.log('\n' + '='.repeat(64));
console.log(`结果: ${pass} 项通过, ${fail} 项失败`);
if (fail) {
  console.log('\n失败明细:');
  for (const f of failures) console.log(`  · ${f}`);
  process.exitCode = 1;
} else {
  console.log('全部通过 ✅');
}
