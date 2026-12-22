#!/usr/bin/env node
/**
 * 「活动」tab —— 自检脚本
 *
 * 跑法:
 *   node tools/check-activity-tab.js
 *
 * 校验的硬约束:
 *   ① app.json 注册了 pages/activity/index, 且 tabBar.list 顺序 =
 *      训练 / 动作库 / **活动** / 统计 / 我的(活动在动作库之后、统计之前)
 *   ② custom-tabbar 的 tabs 数组顺序与 app.json 一致
 *   ③ 两张图标存在、是合法 PNG、尺寸 81×81、颜色分别是 #52525b / #ccf200,
 *      且**与其它图标不是同一份文件**(防止复制现成图标冒充)
 *   ③b 活动图标的**非透明像素包围盒**与其它 tab 图标同一档(防止以后再画小),
 *      实测数字由 tools/measure-tab-icons.js 给出
 *   ④ 活动页存在, 调用 pro.curators, 点达人跳 pages/pro/curator/index,
 *      有 加载中 / 失败重试 / 空态 三态, tabbar 高亮 active="activity"
 *   ⑤ locales/zh.js 与 locales/en.js 的 ACTIVITY_* key 一一对应
 *      (数量一致、值非空、文件内无重复定义)
 *   ⑥ 首页「达人推荐」区块(2026-12-13 改版): 直接内嵌 **3 条**达人分享卡片
 *      (共用组件 pro-share-card, 与活动页同一份) + 「去看看」有可用跳转处理
 *   ⑦ 本次提交没有碰到 edit-exercise-modal / exercise-history / check-edit-modal-history
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { measureIcon } = require('./measure-tab-icons.js');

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

/**
 * 最小 PNG 解码器(支持 filter 0~4 / 8bit / RGB 或 RGBA)
 * —— 自检要**真的把像素解出来**, 才能证明图标不是"换个名字的现成图标"
 */
function decodePNG(file) {
  const d = fs.readFileSync(file);
  if (d.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('不是 PNG(签名不对)');
  }
  let pos = 8;
  let w = 0;
  let h = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idat = [];
  while (pos < d.length) {
    const len = d.readUInt32BE(pos);
    const type = d.toString('ascii', pos + 4, pos + 8);
    const data = d.slice(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
  }
  if (bitDepth !== 8) throw new Error(`只支持 8bit, 实际 ${bitDepth}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const out = Buffer.alloc(h * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y += 1) {
    const ft = raw[y * (stride + 1)];
    const line = raw.slice(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) v += paeth(a, b, c);
      out[y * stride + x] = v & 0xff;
    }
  }
  return { w, h, channels, data: out };
}

/** 图标体检: 尺寸 / 用到的颜色 / 非透明像素数 / 文件指纹 */
function inspectIcon(file) {
  const raw = fs.readFileSync(file);
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const img = decodePNG(file);
  const colors = new Map();
  let opaque = 0;
  for (let i = 0; i < img.w * img.h; i += 1) {
    const o = i * img.channels;
    const r = img.data[o];
    const g = img.data[o + 1];
    const b = img.data[o + 2];
    const a = img.channels === 4 ? img.data[o + 3] : 255;
    if (a === 0) continue;
    opaque += 1;
    const key = `${r},${g},${b}`;
    colors.set(key, (colors.get(key) || 0) + 1);
  }
  return { w: img.w, h: img.h, hash, colors, opaque, bytes: raw.length };
}

console.log('「活动」tab —— 自检');
console.log('='.repeat(64));

// ────────────────────────────────────────────────
section('① app.json: 页面注册 + tabBar 顺序');
{
  const appJson = JSON.parse(read(path.join(MP, 'app.json')) || '{}');
  const pages = appJson.pages || [];
  check('注册了 pages/activity/index', pages.includes('pages/activity/index'), pages.join(', '));

  const tb = appJson.tabBar || {};
  check('tabBar 仍是自定义(custom: true)', tb.custom === true, `custom=${tb.custom}`);
  const list = tb.list || [];
  const paths = list.map((x) => x.pagePath);
  // 2026-12-21: 新增「饮食」tab(在活动与统计之间) → 顺序断言同步扩为 6 个
  const expect = [
    'pages/index/index',
    'pages/library/index',
    'pages/activity/index',
    'pages/diet/index',
    'pages/stats/index',
    'pages/profile/index',
  ];
  check(
    'tabBar.list 顺序 = 训练/动作库/活动/饮食/统计/我的',
    JSON.stringify(paths) === JSON.stringify(expect),
    paths.join(' → '),
  );
  const idxLib = paths.indexOf('pages/library/index');
  const idxAct = paths.indexOf('pages/activity/index');
  const idxSta = paths.indexOf('pages/stats/index');
  check('活动在动作库之后', idxLib >= 0 && idxAct > idxLib, `lib=${idxLib} act=${idxAct}`);
  check('活动在统计之前', idxSta >= 0 && idxAct < idxSta, `act=${idxAct} stats=${idxSta}`);

  const act = list.find((x) => x.pagePath === 'pages/activity/index');
  check('活动 tab 有 iconPath', !!act && !!act.iconPath, act && act.iconPath);
  check('活动 tab 有 selectedIconPath', !!act && !!act.selectedIconPath, act && act.selectedIconPath);
  check('活动 tab 图标路径指向新文件', !!act && act.iconPath === 'images/icons/activity.png' && act.selectedIconPath === 'images/icons/activity-active.png', act && `${act.iconPath} / ${act.selectedIconPath}`);
}

// ────────────────────────────────────────────────
section('② custom-tabbar: tabs 数组顺序与文案');
{
  const tabSrc = read(path.join(MP, 'components/custom-tabbar/index.js')) || '';
  const ids = [...tabSrc.matchAll(/\{\s*id:\s*'([a-z]+)'/g)].map((m) => m[1]);
  check('tabs 里有 activity', ids.includes('activity'), ids.join(', '));
  check(
    'tabs 顺序与 app.json 一致',
    JSON.stringify(ids) === JSON.stringify(['training', 'library', 'activity', 'diet', 'stats', 'profile']),
    ids.join(' → '),
  );
  check('activity 用 labelKey 走字典', /id:\s*'activity'[^}]*labelKey:\s*'ACTIVITY'/.test(tabSrc), "没找到 labelKey: 'ACTIVITY'");
  check('activity 指向 /pages/activity/index', /id:\s*'activity'[^}]*url:\s*'\/pages\/activity\/index'/.test(tabSrc), 'url 不对');
  check('activity 图标指向新文件', /id:\s*'activity'[^}]*icon:\s*'\/images\/icons\/activity\.png'/.test(tabSrc), 'icon 不对');
  check('activity 选中态图标指向新文件', /id:\s*'activity'[^}]*iconActive:\s*'\/images\/icons\/activity-active\.png'/.test(tabSrc), 'iconActive 不对');
}

// ────────────────────────────────────────────────
section('③ 图标: 存在 / 81×81 / 颜色 / 不是复制品');
{
  const iconsDir = path.join(MP, 'images', 'icons');
  const normal = path.join(iconsDir, 'activity.png');
  const active = path.join(iconsDir, 'activity-active.png');
  check('activity.png 存在', fs.existsSync(normal));
  check('activity-active.png 存在', fs.existsSync(active));

  if (fs.existsSync(normal) && fs.existsSync(active)) {
    const a = inspectIcon(normal);
    const b = inspectIcon(active);
    check('activity.png 是 81×81', a.w === 81 && a.h === 81, `${a.w}×${a.h}`);
    check('activity-active.png 是 81×81', b.w === 81 && b.h === 81, `${b.w}×${b.h}`);
    check('activity.png 非空(有实心像素)', a.opaque > 100, `${a.opaque} px`);
    check('activity-active.png 非空(有实心像素)', b.opaque > 100, `${b.opaque} px`);

    const expectNormal = '82,82,91'; // #52525b
    const expectActive = '204,242,0'; // #ccf200
    check('activity.png 颜色是 #52525b', [...a.colors.keys()].join('|') === expectNormal, [...a.colors.keys()].join('|'));
    check('activity-active.png 颜色是 #ccf200', [...b.colors.keys()].join('|') === expectActive, [...b.colors.keys()].join('|'));

    // 不能是别的图标的复制品(注意排除它自己)
    const others = fs.readdirSync(iconsDir).filter((f) => f.endsWith('.png') && !f.startsWith('.'));
    const hashOf = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(iconsDir, f))).digest('hex');
    const dup = others.filter((f) => f !== 'activity.png' && hashOf(f) === a.hash);
    check('activity.png 不是其它图标的复制品', dup.length === 0, `与 ${dup.join(', ')} 相同`);
    const dup2 = others.filter((f) => f !== 'activity-active.png' && hashOf(f) === b.hash);
    check('activity-active.png 不是其它图标的复制品', dup2.length === 0, `与 ${dup2.join(', ')} 相同`);
    check('普通态与选中态不是同一份文件', a.hash !== b.hash);
  }
}

// ────────────────────────────────────────────────
section('③b 图标尺寸: 活动图标与其它 tab 图标同一档');
{
  const iconsDir = path.join(MP, 'images', 'icons');
  // 其它四枚 tab 图标(普通态)—— 活动图标要对齐的就是它们
  const PEERS = [
    ['dumbbell.png', '训练'],
    ['library.png', '动作库'],
    ['bar-chart.png', '统计'],
    ['user.png', '我的'],
  ];
  const peers = PEERS.map(([f, label]) => ({
    label,
    m: measureIcon(path.join(iconsDir, f)),
  }));
  const peerW = peers.map((p) => p.m.bbox.w);
  const peerH = peers.map((p) => p.m.bbox.h);
  const minW = Math.min(...peerW);
  const maxW = Math.max(...peerW);
  const minH = Math.min(...peerH);
  const maxH = Math.max(...peerH);
  const minInk = Math.min(...peers.map((p) => p.m.ink));

  console.log(
    `  · 其它图标包围盒: ${peers.map((p) => `${p.label} ${p.m.bbox.w}×${p.m.bbox.h}`).join(' | ')}` +
    `  → 同档区间 宽 ${minW}~${maxW} / 高 ${minH}~${maxH}, 最小墨量 ${minInk}`,
  );

  const normalFile = path.join(iconsDir, 'activity.png');
  const activeFile = path.join(iconsDir, 'activity-active.png');
  if (fs.existsSync(normalFile) && fs.existsSync(activeFile)) {
    const act = measureIcon(normalFile);
    const actActive = measureIcon(activeFile);
    console.log(
      `  · 活动图标包围盒: ${act.bbox.w}×${act.bbox.h}` +
      ` (占画布 ${act.ratioW}×${act.ratioH}, 墨量 ${act.ink})`,
    );

    // 下限: 不能明显小于同档最小的那个(这就是"画小了"的回归线)
    const lowerW = minW * 0.9;
    const lowerH = minH * 0.9;
    check(
      '活动图标包围盒宽度 ≥ 同档最小宽的 90%',
      act.bbox.w >= lowerW,
      `${act.bbox.w} vs 下限 ${lowerW.toFixed(1)}(同档 ${minW}~${maxW})`,
    );
    check(
      '活动图标包围盒高度 ≥ 同档最小高的 90%',
      act.bbox.h >= lowerH,
      `${act.bbox.h} vs 下限 ${lowerH.toFixed(1)}(同档 ${minH}~${maxH})`,
    );
    // 上限: 不超过同档最大的那个, 也不许画出画布
    check(
      '活动图标包围盒宽度 ≤ 同档最大宽',
      act.bbox.w <= maxW,
      `${act.bbox.w} vs 同档最大 ${maxW}`,
    );
    check(
      '活动图标包围盒高度 ≤ 同档最大高',
      act.bbox.h <= maxH,
      `${act.bbox.h} vs 同档最大 ${maxH}`,
    );
    check(
      '活动图标没超出 81×81 画布',
      act.bbox.x >= 0 && act.bbox.y >= 0 &&
        act.bbox.x + act.bbox.w <= act.w && act.bbox.y + act.bbox.h <= act.h,
      `bbox=(${act.bbox.x},${act.bbox.y}) ${act.bbox.w}×${act.bbox.h} / 画布 ${act.w}×${act.h}`,
    );
    // 占画布比例: 画布用满是其它图标的普遍做法(0.82~1.00)
    check(
      '活动图标占画布比例 ≥ 0.85',
      act.ratioW >= 0.85 && act.ratioH >= 0.85,
      `${act.ratioW} × ${act.ratioH}`,
    );
    // 墨量 = 视觉重量, 不能只有同档的一半(改之前是 1547, 同档最小 2587)
    check(
      '活动图标墨量 ≥ 同档最小墨量的 75%',
      act.ink >= minInk * 0.75,
      `${act.ink} vs 下限 ${Math.round(minInk * 0.75)}(同档最小 ${minInk})`,
    );
    // 普通态 / 选中态必须是同一个图形, 只是颜色不同
    check(
      '普通态与选中态包围盒一致',
      act.bbox.w === actActive.bbox.w && act.bbox.h === actActive.bbox.h,
      `${act.bbox.w}×${act.bbox.h} vs ${actActive.bbox.w}×${actActive.bbox.h}`,
    );
  } else {
    check('活动图标存在(尺寸断言前置条件)', false, 'activity.png / activity-active.png 缺失');
  }
}

// ────────────────────────────────────────────────
section('④ 活动页: 文件 / 数据链路 / 三态 / tabbar 高亮');
{
  const need = [
    'pages/activity/index.js',
    'pages/activity/index.wxml',
    'pages/activity/index.wxss',
    'pages/activity/index.json',
  ];
  for (const rel of need) {
    check(`存在 ${rel}`, fs.existsSync(path.join(MP, rel)));
  }
  const js = read(path.join(MP, 'pages/activity/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/activity/index.wxml')) || '';
  const json = read(path.join(MP, 'pages/activity/index.json')) || '';

  check('调用 pro.curators', js.includes('pro.curators'), '活动页没调 pro.curators');
  check('点达人跳 pages/pro/curator/index', js.includes('/pages/pro/curator/index'), '没找到 curator 跳转');
  check('有 onRetry', js.includes('onRetry') && wxml.includes('bindtap="onRetry"'), '失败态不能重试');
  check('有触底加载更多', js.includes('onReachBottom'), '没有分页');

  check('有加载中态', wxml.includes('ACTIVITY_LOADING'), 'WXML 没有加载中态');
  check('有失败态', wxml.includes('ACTIVITY_FAILED'), 'WXML 没有失败态');
  check('有空态', wxml.includes('ACTIVITY_EMPTY'), 'WXML 没有空态');
  check('tabbar 高亮 activity', wxml.includes('active="activity"'), 'custom-tabbar 没有 active="activity"');
  check('页面注册了 custom-tabbar', json.includes('custom-tabbar'), 'index.json 没挂 custom-tabbar');
  check('板块标题用 i18n key', wxml.includes('ACTIVITY_BOARD_PRO'), '板块标题没走字典');

  // 活动页是只读的: 不该出现下载入口
  const banned = [/wx\.downloadFile/, /wx\.saveVideoToPhotosAlbum/, /video-download-btn/];
  for (const re of banned) {
    check(`活动页没有 ${re.source}`, !re.test(js + wxml));
  }
}

// ────────────────────────────────────────────────
section('⑤ i18n: zh/en 的 ACTIVITY_* key 一一对应');
{
  const zh = read(path.join(MP, 'locales/zh.js')) || '';
  const en = read(path.join(MP, 'locales/en.js')) || '';
  const keysOf = (src) => {
    const out = new Set();
    const re = /"([A-Z0-9_]+)"\s*:/g;
    let m;
    while ((m = re.exec(src))) out.add(m[1]);
    return out;
  };
  const dupOf = (src) => {
    const seen = new Map();
    const re = /"([A-Z0-9_]+)"\s*:/g;
    let m;
    while ((m = re.exec(src))) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
    return [...seen].filter(([, n]) => n > 1).map(([k]) => k);
  };
  const zk = keysOf(zh);
  const ek = keysOf(en);
  const zAct = [...zk].filter((k) => k === 'ACTIVITY' || k.startsWith('ACTIVITY_')).sort();
  const eAct = [...ek].filter((k) => k === 'ACTIVITY' || k.startsWith('ACTIVITY_')).sort();

  check('zh 有 ACTIVITY* key', zAct.length > 0, `${zAct.length} 个`);
  check('ACTIVITY* key 数量一致', zAct.length === eAct.length, `zh=${zAct.length} en=${eAct.length}`);
  check('en 没有缺 ACTIVITY* key', zAct.filter((k) => !ek.has(k)).length === 0, zAct.filter((k) => !ek.has(k)).join(', '));
  check('zh 没有缺 ACTIVITY* key', eAct.filter((k) => !zk.has(k)).length === 0, eAct.filter((k) => !zk.has(k)).join(', '));
  check('zh 内没有重复定义', dupOf(zh).length === 0, dupOf(zh).join(', '));
  check('en 内没有重复定义', dupOf(en).length === 0, dupOf(en).join(', '));

  // 值不能是空串
  const valOf = (src, key) => {
    const m = src.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`));
    return m ? m[1] : null;
  };
  for (const k of zAct) {
    const zv = valOf(zh, k);
    const ev = valOf(en, k);
    check(`${k} 中英都有非空值`, !!zv && !!ev, `zh=${zv} en=${ev}`);
  }
  check('ACTIVITY 在 zh 里是「活动」', valOf(zh, 'ACTIVITY') === '活动', String(valOf(zh, 'ACTIVITY')));
}

// ────────────────────────────────────────────────
section('⑥ 首页「达人推荐」区块: 直接内嵌 3 条卡片 + 「去看看」可跳转');
{
  // 2026-12-13 用户要求: 训练页不再只放一个入口卡, 而是**直接展示活动页里的
  // 达人推荐分享卡片(取 3 条)**; 卡片实现抽成共用组件 pro-share-card,
  // 活动页与训练页共用同一份 → 视觉永远一致。
  const idxJs = read(path.join(MP, 'pages/index/index.js')) || '';
  const idxWxml = read(path.join(MP, 'pages/index/index.wxml')) || '';
  const idxJson = read(path.join(MP, 'pages/index/index.json')) || '';
  const actWxml = read(path.join(MP, 'pages/activity/index.wxml')) || '';

  check('首页注册了共用组件 pro-share-card',
    (idxJson || '').includes('pro-share-card'), 'pages/index/index.json 没挂 pro-share-card');
  check('首页用同一个共用组件(与活动页一致)',
    (idxJson || '').includes('/components/pro-share-card/index')
    && (read(path.join(MP, 'pages/activity/index.json')) || '').includes('/components/pro-share-card/index'));
  // ── 2026-12-13 用户真机反馈: 训练页三条达人卡片结构尺寸统一 ──
  //   原来「第一条 lead 大卡 + 后两条 row 行卡」→ 视觉突兀
  //   现在训练页三条**统一用行卡**; 活动页自己的头条大卡版式不动
  check('首页三条统一用行卡(不再 lead + row 混排)',
    !/<pro-share-card[\s\S]{0,300}?variant="lead"/.test(idxWxml)
    && /<pro-share-card[\s\S]{0,300}?variant="row"/.test(idxWxml));
  check('首页三条走同一个数组(结构尺寸一致)',
    /wx:for="\{\{proShareList\}\}"/.test(idxWxml) && /proShareList:\s*\[\]/.test(idxJs));
  check('首页取 3 条(数据与活动页同源)',
    /PRO_SHARE_LIMIT\s*=\s*3/.test(idxJs) && idxJs.includes("require('../../utils/pro-shares.js')"));
  check('首页不再有老的「入口卡」(已换成真卡片)', !idxWxml.includes('pro-entry-card'));

  // 「去看看」: 修复前是纯文字没绑事件 → 点不动
  const linkM = /<text[^>]*class="section-link"[^>]*>/.exec(idxWxml);
  check('首页还有「去看看」链接', !!linkM, '找不到 section-link');
  check('「去看看」绑了事件(修复前点不动)',
    !!linkM && /bindtap="onProEntryGo"/.test(linkM[0]), linkM ? linkM[0] : '');
  check('「去看看」跳活动页并定位达人推荐',
    /onProEntryGo[\s\S]{0,500}?\/pages\/activity\/index\?focus=pro/.test(idxJs));
  check('活动页有达人推荐板块锚点(接定位)', actWxml.includes('id="activity-pro-board"'));
}

// ────────────────────────────────────────────────
section('⑦ 文件边界: 没碰并行任务的文件');
{
  let files = [];
  // 本节的「本次提交」= **引入活动页的那次提交**(activity feature commit),
  // 而不是 HEAD~1..HEAD —— master 上后来又叠了别的提交(编辑弹层全屏 / 牛人路径归一),
  // 按 HEAD~1..HEAD 扫会把别的任务的改动算到活动 tab 头上, 断言会误报。
  try {
    const commit = execSync(
      'git log --diff-filter=A --format=%H -- miniprogram/pages/activity/index.js',
      { cwd: ROOT, encoding: 'utf8' },
    )
      .split('\n')
      .filter(Boolean)
      .pop();
    if (!commit) throw new Error('找不到活动页的引入提交');
    files = execSync(`git show --name-only --format= ${commit}`, { cwd: ROOT, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  } catch (e) {
    console.log(`  ⚠️  取不到 git 提交信息(${e.message}), 跳过该节`);
  }
  if (files.length) {
    const forbidden = files.filter((f) =>
      /miniprogram\/components\/edit-exercise-modal\//.test(f) ||
      /miniprogram\/utils\/exercise-history\.js$/.test(f) ||
      /tools\/check-edit-modal-history\.js$/.test(f),
    );
    check('本次改动没有 edit-exercise-modal 相关文件', forbidden.length === 0, forbidden.join(', '));
    check('改动了活动页', files.some((f) => f.includes('pages/activity/')), files.join(', '));
  }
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
