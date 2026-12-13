#!/usr/bin/env node
/**
 * 牛人推荐(小程序端) —— 自检脚本
 *
 * 跑法:
 *   node tools/check-pro-recommendation.js
 *
 * 校验的硬约束:
 *   ① app.json 注册了 pages/pro/index / pages/pro/curator / pages/pro/board
 *   ② 三层链路齐全, 且**注册路径 = 文件路径**(扁平布局):
 *      注册 pages/pro/index  → 文件 pages/pro/index.js
 *      同一个名字不能既是文件又是目录(那是路径歧义, 小程序会挑错文件);
 *      也不能是 WeChat 默认空模板 stub(那个会渲染成空白页)
 *   ③ 三层链路齐全: 达人 → 板块 → 条目
 *   ④ i18n zh/en 的 PRO_* key 一一对应(不多不少)
 *   ⑤ **pages/pro/ 里没有任何下载调用**:
 *      不出现 wx.downloadFile / wx.saveVideoToPhotosAlbum / video-download-btn /
 *      utils/video-save.js —— 达人视频只在线播放
 *   ⑥ 前端调用的 pro.* action 全部满足 preflight 契约(分类纯小写 / 子动作纯字母)
 *      且与后端 pro.service.ts 的 case 一一对应
 *   ⑦ **自有动作库的下载能力没被动过**: components/exercise-detail 仍然挂着
 *      video-download-btn, utils/video-save.js 仍然存在
 *
 * ⚠️ 布局约定(2026-12-12): 三个 pro 页面一律**扁平**放在 pages/pro/ 下,
 *    目录形式(pages/pro/index/index.js)与 app.json 的注册路径不一致,
 *    小程序按注册路径找文件时会挑错 —— 所以注册路径与文件路径必须严格一一对应。
 *    扁平化会把相对 require 的层级压浅一层(pro/index/index.js 的 '../../../utils'
 *    变成 pro/index.js 的 '../../utils'), 本脚本会逐条核对 require 解析得到真实文件。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const BACKEND = '/Volumes/world/program/gfit-backend';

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
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('._')) continue; // exFAT 伴生文件
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/**
 * 去掉注释再扫 —— 约束针对的是**代码**, 不是注释。
 * 注释里常写"不引入 video-download-btn"这类说明, 不能算违规。
 * (保留 https:// 这种 URL 里的双斜杠)
 */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

console.log('牛人推荐(小程序端) —— 自检');
console.log('='.repeat(64));

// ────────────────────────────────────────────────
section('① 页面注册(app.json)');
{
  const appJson = JSON.parse(read(path.join(MP, 'app.json')));
  const pages = appJson.pages || [];
  check('注册了 pages/pro/index', pages.includes('pages/pro/index'), pages.join(', '));
  check('注册了 pages/pro/curator/index', pages.includes('pages/pro/curator/index'), pages.join(', '));
  check('注册了 pages/pro/board/index', pages.includes('pages/pro/board/index'), pages.join(', '));
  check('旧的 pages/pro/item/index 已移除', !pages.includes('pages/pro/item/index'));
}

// ────────────────────────────────────────────────
section('② 三层链路文件齐全(扁平路径: 注册路径 = 文件路径)');
{
  const need = [
    'pages/pro/index.js',
    'pages/pro/index.wxml',
    'pages/pro/index.wxss',
    'pages/pro/index.json',
    'pages/pro/curator/index.js',
    'pages/pro/curator/index.wxml',
    'pages/pro/curator/index.wxss',
    'pages/pro/curator/index.json',
    'pages/pro/board/index.js',
    'pages/pro/board/index.wxml',
    'pages/pro/board/index.wxss',
    'pages/pro/board/index.json',
  ];
  for (const rel of need) {
    check(`存在 ${rel}`, fs.existsSync(path.join(MP, rel)));
  }
  check('旧目录 pages/pro/item 已删除', !fs.existsSync(path.join(MP, 'pages/pro/item')));

  // ── 注册路径与文件路径一一对应 ──
  // 同一个名字不能既是 .js 文件又是目录: 小程序按注册路径找文件时,
  // 两边都存在就会挑错(目录形式优先/扁平形式优先都不该靠运气)。
  for (const p of ['pages/pro/index', 'pages/pro/curator/index', 'pages/pro/board/index']) {
    const file = path.join(MP, `${p}.js`);
    const dir = path.join(MP, p);
    check(`${p} → ${p}.js 是文件`, fs.existsSync(file) && fs.statSync(file).isFile());
    check(`${p} 没有同名目录(消除路径歧义)`, !fs.existsSync(dir), `同名目录还在: ${dir}`);
    for (const ext of ['json', 'wxml', 'wxss']) {
      check(`${p}.${ext} 存在`, fs.existsSync(path.join(MP, `${p}.${ext}`)));
    }
  }
  // 旧的目录形式不该残留(pages/pro/index/ 曾是页面目录)
  check('旧目录 pages/pro/index 已删除', !fs.existsSync(path.join(MP, 'pages/pro/index')));

  // ── 不能是 WeChat 默认空模板 stub ──
  // 默认模板的 wxml 只有一行 <!--pages/xxx/index.wxml-->, 渲染出来是空白页。
  const stubMarks = [
    '<!--pages/pro/index.wxml-->',
    '<!--pages/pro/curator/index.wxml-->',
    '<!--pages/pro/board/index.wxml-->',
  ];
  for (const rel of need.filter((f) => f.endsWith('.wxml'))) {
    const src = read(path.join(MP, rel)) || '';
    check(`${rel} 不是 WeChat 空模板`, !stubMarks.some((mk) => src.includes(mk)), '内容是默认模板');
  }
  for (const rel of need.filter((f) => f.endsWith('.js'))) {
    const src = read(path.join(MP, rel)) || '';
    check(`${rel} 不是空模板(data/onLoad 都是空的)`, !/data:\s*\{\s*\}/.test(src), 'data 是空的');
    check(`${rel} 不是空模板(onLoad 是空的)`, !/onLoad\([^)]*\)\s*\{\s*\}/.test(src), 'onLoad 是空的');
  }

  // ── 扁平化会压浅相对 require 的层级, 逐条核对能不能解析到真实文件 ──
  for (const rel of ['pages/pro/index.js', 'pages/pro/curator/index.js', 'pages/pro/board/index.js']) {
    const abs = path.join(MP, rel);
    const src = read(abs) || '';
    const re = /require\(['"](\.[^'"]+)['"]\)/g;
    let m;
    let n = 0;
    while ((m = re.exec(src))) {
      n += 1;
      const target = path.resolve(path.dirname(abs), m[1]);
      check(`${rel} 的 require('${m[1]}') 能解析到文件`, fs.existsSync(target), path.relative(MP, target));
    }
    check(`${rel} 至少有一处 require`, n > 0, '没找到 require');
  }
}

// ────────────────────────────────────────────────
section('③ 达人 → 板块 → 条目 的跳转链路');
{
  const idx = read(path.join(MP, 'pages/pro/index.js')) || '';
  const cur = read(path.join(MP, 'pages/pro/curator/index.js')) || '';
  const brd = read(path.join(MP, 'pages/pro/board/index.js')) || '';
  check('达人页 → 板块页', cur.includes('/pages/pro/board/index'), 'curator 页里没找到 board 跳转');
  check('列表页 → 达人页', idx.includes('/pages/pro/curator/index'), 'index 页里没找到 curator 跳转');
  check('板块页有条目详情弹层', brd.includes('onItemTap') && brd.includes('sheetOpen'), 'board 页没有条目详情弹层');
  check('板块页调用 pro.boardItems', brd.includes("pro.boardItems"), 'board 页没调 pro.boardItems');
  check('板块页调用 pro.itemDetail', brd.includes("pro.itemDetail"), 'board 页没调 pro.itemDetail');
  check('达人页调用 pro.creatorDetail', cur.includes("pro.creatorDetail"), 'curator 页没调 pro.creatorDetail');
  check('列表页调用 pro.curators', idx.includes("pro.curators"), 'index 页没调 pro.curators');

  // 活动 tab 也是牛人推荐的入口之一, 跳转 URL 不能被扁平化改动
  const act = read(path.join(MP, 'pages/activity/index.js')) || '';
  check('活动页 → 达人页', act.includes('/pages/pro/curator/index'), 'activity 页里没找到 curator 跳转');
}

// ────────────────────────────────────────────────
section('④ i18n: zh/en 的 PRO_* key 一一对应');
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
  const zk = keysOf(zh);
  const ek = keysOf(en);
  const zhPro = [...zk].filter((k) => k.startsWith('PRO_')).sort();
  const enPro = [...ek].filter((k) => k.startsWith('PRO_')).sort();
  check('zh 有 PRO_* key', zhPro.length > 0, `${zhPro.length} 个`);
  check('PRO_* key 数量一致', zhPro.length === enPro.length, `zh=${zhPro.length} en=${enPro.length}`);
  const missingEn = zhPro.filter((k) => !ek.has(k));
  const missingZh = enPro.filter((k) => !zk.has(k));
  check('en 没有缺 PRO_* key', missingEn.length === 0, missingEn.join(', '));
  check('zh 没有缺 PRO_* key', missingZh.length === 0, missingZh.join(', '));

  // 三层页面用到的新 key 必须双语都有
  const used = ['PRO_BOARDS', 'PRO_BOARD_EMPTY', 'PRO_ITEM_EMPTY', 'PRO_MY_EXERCISE', 'PRO_DEMO_VIDEO', 'PRO_PLAY', 'PRO_ENTRY_GO'];
  for (const k of used) {
    check(`双语都有 ${k}`, zk.has(k) && ek.has(k), `zh=${zk.has(k)} en=${ek.has(k)}`);
  }
}

// ────────────────────────────────────────────────
section('⑤ pages/pro/ 零下载调用(达人视频只在线播放)');
{
  const files = walk(path.join(MP, 'pages/pro')).filter((f) => /\.(js|wxml|json|wxss)$/.test(f));
  check('pages/pro 下有文件', files.length > 0, `${files.length} 个`);
  const banned = [
    { re: /wx\.downloadFile/, label: 'wx.downloadFile' },
    { re: /wx\.saveVideoToPhotosAlbum/, label: 'wx.saveVideoToPhotosAlbum' },
    { re: /video-download-btn/, label: 'video-download-btn 组件' },
    { re: /video-save\.js/, label: 'utils/video-save.js' },
    { re: /saveVideoToPhotosAlbum/, label: 'saveVideoToPhotosAlbum' },
  ];
  for (const f of files) {
    const src = stripComments(read(f) || '');
    const rel = path.relative(MP, f);
    for (const b of banned) {
      check(`${rel} 没有 ${b.label}`, !b.re.test(src));
    }
  }
}

// ────────────────────────────────────────────────
section('⑥ 自有动作库的下载能力没被动过');
{
  const detailWxml = read(path.join(MP, 'components/exercise-detail/index.wxml')) || '';
  const detailJs = read(path.join(MP, 'components/exercise-detail/index.js')) || '';
  const videoSave = path.join(MP, 'utils/video-save.js');
  check('components/exercise-detail 仍有 video-download-btn', detailWxml.includes('video-download-btn'));
  check('exercise-detail 仍有 showDownload 开关', detailJs.includes('showDownload'));
  check('utils/video-save.js 仍然存在', fs.existsSync(videoSave));
  const libWxml = read(path.join(MP, 'pages/library/index.wxml')) || '';
  check('动作库页仍然开着下载', libWxml.includes('show-download') || libWxml.includes('showDownload'));
}

// ────────────────────────────────────────────────
section('⑦ RPC action 契约(preflight 硬约束)');
{
  // preflight 的扫描正则: call(?:Cloud)?\(\s*['"]([a-z]+\.[A-Za-z]+)['"]
  const re = /call(?:Cloud)?\(\s*['"]([a-z]+\.[A-Za-z]+)['"]/g;
  const files = walk(MP).filter((f) => f.endsWith('.js') && !f.includes('node_modules'));
  const used = new Set();
  for (const f of files) {
    const src = read(f) || '';
    let m;
    while ((m = re.exec(src))) used.add(m[1]);
  }
  const proActions = [...used].filter((a) => a.startsWith('pro.')).sort();
  check('前端调用了 pro.* action', proActions.length > 0, proActions.join(', '));
  for (const a of proActions) {
    check(`${a} 满足正则 [a-z]+\\.[A-Za-z]+`, /^[a-z]+\.[A-Za-z]+$/.test(a));
  }

  const expect = ['pro.boardItems', 'pro.creatorDetail', 'pro.curators', 'pro.itemDetail'];
  for (const a of expect) {
    check(`前端调用了 ${a}`, used.has(a), [...used].filter((x) => x.startsWith('pro.')).join(', '));
  }

  // 后端要能推导出这些 action
  const svc = read(path.join(BACKEND, 'src/modules/pro/pro.service.ts')) || '';
  const rpc = read(path.join(BACKEND, 'src/rpc/rpc.controller.ts')) || '';
  const svcCases = [...svc.matchAll(/case '([A-Za-z]+)':/g)].map((m) => m[1]);
  for (const a of expect) {
    const sub = a.split('.')[1];
    check(`后端 pro.service.ts 有 case '${sub}'`, svcCases.includes(sub), svcCases.join(', '));
  }
  check('rpc.controller.ts 有 case \'pro\'', /case 'pro':/.test(rpc));
  check('rpc.controller.ts 调 this.pro.handle(', rpc.includes('this.pro.handle('));
  check('后端 service 文件名是 pro.service.ts', fs.existsSync(path.join(BACKEND, 'src/modules/pro/pro.service.ts')));
}

// ────────────────────────────────────────────────
section('⑧ 播放地址与代理口径');
{
  const svc = read(path.join(BACKEND, 'src/modules/pro/pro.service.ts')) || '';
  check('后端下发 playUrl', svc.includes('playUrl'));
  check('playUrl 走自有域名代理 /api/pro/stream/', svc.includes('/api/pro/stream/'));
  check('不下发 video_direct_url', !/video_direct_url\s*:/.test(svc.replace(/^\s*\*.*$/gm, '')), '小程序端不该拿到直链快照');
  const brd = read(path.join(MP, 'pages/pro/board/index.js')) || '';
  check('小程序端用 item.playUrl 播放', brd.includes('playUrl'));
  check('小程序端不读 video_direct_url', !brd.includes('video_direct_url'));
}

// ────────────────────────────────────────────────
section('⑨ 首页达人推荐区块(2026-12-13 改版: 直接内嵌 3 条卡片)');
{
  const idxJs = read(path.join(MP, 'pages/index/index.js')) || '';
  const idxWxml = read(path.join(MP, 'pages/index/index.wxml')) || '';
  const idxJson = read(path.join(MP, 'pages/index/index.json')) || '';
  // 改版前: 首页只有一个「入口卡」→ 跳 pages/pro/index(达人列表页)。
  // 改版后(用户要求): 首页**直接展示活动页里的达人推荐分享卡片(取 3 条)**,
  //   卡片抽成共用组件 pro-share-card(活动页同一个组件) → 视觉永远一致;
  //   「去看看」跳活动页并定位到达人推荐板块。
  check('首页注册了共用组件 pro-share-card', (idxJson || '').includes('pro-share-card'));
  // ── 2026-12-13 用户真机反馈: 训练页三条卡片结构尺寸统一 ──
  //   原来「第一条 lead 大卡 + 后两条 row 行卡」→ 视觉突兀
  //   现在训练页三条统一 row 行卡; 活动页自己的 lead 版式不动
  check('首页三条统一用行卡(不再 lead + row 混排)',
    !/<pro-share-card[\s\S]{0,300}?variant="lead"/.test(idxWxml)
    && /<pro-share-card[\s\S]{0,300}?variant="row"/.test(idxWxml));
  check('首页三条走同一个数组(结构尺寸一致)',
    /wx:for="\{\{proShareList\}\}"/.test(idxWxml) && /proShareList:\s*\[\]/.test(idxJs));
  check('首页取 3 条且与活动页同源',
    /PRO_SHARE_LIMIT\s*=\s*3/.test(idxJs) && idxJs.includes("require('../../utils/pro-shares.js')"));
  check('首页点卡片跳分享详情页', idxJs.includes('/pages/pro/share/index?id='));
  check('「去看看」绑了事件(修复前是纯文字, 点不动)',
    /<text[^>]*class="section-link"[^>]*bindtap="onProEntryGo"/.test(idxWxml));
  check('「去看看」跳活动页并定位达人推荐',
    /onProEntryGo[\s\S]{0,500}?\/pages\/activity\/index\?focus=pro/.test(idxJs));
  check('首页不再有老的「入口卡」', !idxWxml.includes('pro-entry-card'));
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
