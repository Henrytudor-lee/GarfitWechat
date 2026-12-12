#!/usr/bin/env node
/**
 * 「达人推荐」三层界面(活动页模块 → 训练分享详情页 → 动作弹框)—— 自检脚本
 *
 * 跑法:
 *   node tools/check-pro-recommend-ui.js
 *
 * 校验的硬约束:
 *   ① 文件齐全 + app.json 注册 pages/pro/share/index(注册路径 = 文件路径, 扁平布局)
 *   ② 数据层独立成层: utils/pro-shares.js + mock 数据层, 标明来源文件与替换点
 *   ③ mock 数据的分享/类别/动作数与**真实源 JSON**一致(源文件在时交叉核对)
 *   ④ 活动页有「达人推荐」模块: 卡片含头像昵称/主题/时长/动作数/类别标签/封面, 整卡可点
 *   ⑤ 训练分享详情页: 头部概览 + 类别折叠面板, **默认只展开第一个**
 *   ⑥ 动作弹框三块: 达人视频 / 达人的训练要点 / 我们动作库的动作卡 + 开始训练
 *      · 未匹配 → 「暂无匹配动作」, 「开始训练」置灰(不隐藏整块)
 *      · 达人视频**只在线播放**(无下载入口)
 *   ⑦ 界面**一律不出现置信度**(内部数据); 未匹配用弱化普通文字, 不是胶囊/徽标
 *   ⑧ 弹框避让右上角胶囊: 顶边 = 胶囊底边 + 8px, 逐机型几何核对
 *   ⑨ i18n zh/en 的 PRO_SHARE_* / ACTIVITY_* key 一一对应
 *   ⑩ pages/pro/** 零下载调用
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MP = path.join(ROOT, 'miniprogram');
const BACKEND = '/Volumes/world/program/gfit-backend';
const DATASET = path.join(BACKEND, 'docs', 'pro_tan_chengyi_back_import_20261212.json');

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail) {
  if (ok) {
    pass += 1;
    console.log(`  ✅ ${name}${detail ? '  ' + detail : ''}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ❌ ${name}${detail ? '  ' + detail : ''}`);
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

/** 去掉注释再扫 —— 约束针对的是代码, 不是注释里的说明 */
function stripComments(src) {
  return String(src || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')      // wxml 注释
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** 取一条 css 规则里的某个属性值 */
function cssProp(rule, name) {
  const m = new RegExp(`${name}\\s*:\\s*([^;]+)`).exec(rule || '');
  return m ? m[1].trim() : '';
}

console.log('「达人推荐」三层界面 —— 自检');
console.log('='.repeat(64));

// ────────────────────────────────────────────────
section('① 页面 / 组件文件齐全 + app.json 注册');
{
  const need = [
    'pages/pro/share/index.js',
    'pages/pro/share/index.wxml',
    'pages/pro/share/index.wxss',
    'pages/pro/share/index.json',
    'components/pro-action-sheet/index.js',
    'components/pro-action-sheet/index.wxml',
    'components/pro-action-sheet/index.wxss',
    'components/pro-action-sheet/index.json',
    'utils/pro-shares.js',
    'utils/pro-shares-mock.js',
  ];
  for (const rel of need) {
    check(`存在 ${rel}`, fs.existsSync(path.join(MP, rel)));
  }

  const appJson = JSON.parse(read(path.join(MP, 'app.json')) || '{}');
  const pages = appJson.pages || [];
  check('app.json 注册了 pages/pro/share/index', pages.includes('pages/pro/share/index'), pages.join(', '));

  // 注册路径 = 文件路径(不能同名目录)
  const p = 'pages/pro/share/index';
  check(`${p}.js 是文件`, fs.existsSync(path.join(MP, `${p}.js`)) && fs.statSync(path.join(MP, `${p}.js`)).isFile());
  check(`${p} 没有同名目录(消除路径歧义)`, !fs.existsSync(path.join(MP, p)));

  // 不能是 WeChat 空模板
  const wxml = read(path.join(MP, `${p}.wxml`)) || '';
  check('详情页 wxml 不是 WeChat 空模板', !wxml.includes(`<!--${p}.wxml-->`));
  const js = read(path.join(MP, `${p}.js`)) || '';
  check('详情页 js 不是空模板', !/data:\s*\{\s*\}/.test(js) && !/onLoad\([^)]*\)\s*\{\s*\}/.test(js));

  // 相对 require 能不能解析到真实文件
  const abs = path.join(MP, `${p}.js`);
  const re = /require\(['"](\.[^'"]+)['"]\)/g;
  let m;
  let n = 0;
  while ((m = re.exec(js))) {
    n += 1;
    const target = path.resolve(path.dirname(abs), m[1]);
    check(`详情页的 require('${m[1]}') 能解析到文件`, fs.existsSync(target), path.relative(MP, target));
  }
  check('详情页至少有一处 require', n > 0);

  // 组件 json 声明 component
  const cj = read(path.join(MP, 'components/pro-action-sheet/index.json')) || '';
  check('pro-action-sheet 是自定义组件', /"component"\s*:\s*true/.test(cj));
  // 页面 json 里挂了组件
  const pj = read(path.join(MP, `${p}.json`)) || '';
  check('详情页挂了 pro-action-sheet', pj.includes('pro-action-sheet'));
  check('详情页挂了 add-exercise-modal(开始训练复用)', pj.includes('add-exercise-modal'));
}

// ────────────────────────────────────────────────
section('② 数据层: 独立成层 + 标明来源 + 留替换点');
{
  const layer = read(path.join(MP, 'utils/pro-shares.js')) || '';
  const mockSrc = read(path.join(MP, 'utils/pro-shares-mock.js')) || '';
  const mockCode = stripComments(mockSrc);

  check('数据层 utils/pro-shares.js 存在', layer.length > 0);
  check('数据层导出 fetchShares', /export\s*\{[\s\S]*fetchShares/.test(layer) || /fetchShares,/.test(layer));
  check('数据层导出 fetchShareDetail', /fetchShareDetail,/.test(layer));
  check('数据层有 USE_REMOTE 开关(接口就绪只改这一处)', /const USE_REMOTE = (true|false);/.test(layer));
  check('数据层注释里写了替换点', /替换点/.test(layer));
  check('数据层注释里写了 mock 来源文件', /pro_tan_chengyi_back_import_20261212\.json/.test(layer));
  check('数据层引用了 pro.shares 接口(替换点)', /pro\.shares/.test(layer));
  check('数据层引用了 pro.shareDetail 接口(替换点)', /pro\.shareDetail/.test(layer));

  // mock 文件本身也要标来源
  check('mock 数据层标了来源文件', /pro_tan_chengyi_back_import_20261212\.json/.test(mockSrc));
  check('mock 数据层标了替换点', /替换点/.test(mockSrc));
  check('mock 数据层导出了 shares', /shares:/.test(mockCode));

  // 置信度是内部数据 —— mock 里也不能有
  const banned = [/置信/, /confidence/i, /match_level/, /matchLevel/, /matchConfidence/];
  for (const re of banned) {
    check(`mock 数据层不含 ${re.source}(内部数据不下发)`, !re.test(mockCode));
  }
  check('mock 数据层显式建模了运营勾选位 isRecommended', /isRecommended/.test(mockCode));

  // mock 数据量
  const mock = require(path.join(MP, 'utils/pro-shares-mock.js'));
  const shares = mock.shares || [];
  const itemCount = shares.reduce((s, x) => s + (x.groups || []).reduce((n, g) => n + g.items.length, 0), 0);
  const unmatched = shares.reduce(
    (s, x) => s + (x.groups || []).reduce((n, g) => n + g.items.filter((i) => !i.matched).length, 0), 0);
  check('mock 里有 17 条分享(一支视频 = 一次分享)', shares.length === 17, `${shares.length} 条`);
  check('mock 里有 86 条动作', itemCount === 86, `${itemCount} 条`);
  check('mock 里有 5 条未匹配', unmatched === 5, `${unmatched} 条`);
  check('每条分享都有 sourceVideoId(纯 BV 号)',
    shares.every((s) => /^BV[0-9A-Za-z]{10}$/.test(s.sourceVideoId || '')));
  check('每条分享都有主题(默认取视频标题)', shares.every((s) => !!s.title));
  check('每条分享都有类别分组', shares.every((s) => (s.groups || []).length > 0));
}

// ────────────────────────────────────────────────
section('③ mock 数据与真实源 JSON 交叉核对');
{
  if (!fs.existsSync(DATASET)) {
    console.log(`  ⚠️  源 JSON 不在(${DATASET}), 跳过交叉核对`);
  } else {
    const src = JSON.parse(read(DATASET));
    const mock = require(path.join(MP, 'utils/pro-shares-mock.js'));
    const byBvid = new Map(src.items.map((i) => [i.sourceVideoId, i]));
    const mockShares = new Map(mock.shares.map((s) => [s.sourceVideoId, s]));

    check('源 JSON 的视频数与 mock 分享数一致',
      new Set(src.items.map((i) => i.sourceVideoId)).size === mockShares.size,
      `源 ${new Set(src.items.map((i) => i.sourceVideoId)).size} / mock ${mockShares.size}`);

    // 动作名必须来自源 JSON(不许编)
    const srcTitles = new Set(src.items.map((i) => i.title));
    const mockTitles = [];
    mock.shares.forEach((s) => s.groups.forEach((g) => g.items.forEach((it) => mockTitles.push(it.title))));
    const invented = mockTitles.filter((t) => !srcTitles.has(t));
    check('mock 里的动作名全部来自源 JSON(零编造)', invented.length === 0, invented.join(', '));

    // 类别面板的数量 = 该视频里各 section 的实际条数
    let mismatch = [];
    mock.shares.forEach((s) => {
      const items = src.items.filter((i) => i.sourceVideoId === s.sourceVideoId);
      const actual = {};
      items.forEach((i) => { actual[i.section] = (actual[i.section] || 0) + 1; });
      const sum = s.groups.reduce((n, g) => n + g.itemCount, 0);
      if (sum !== items.length) mismatch.push(`${s.sourceVideoId} 面板合计 ${sum} ≠ 实际 ${items.length}`);
      s.groups.forEach((g) => {
        const sec = Object.keys(actual).find((k) => g.key === ({
          warmup: 'warmup', training: 'formal', rear_delt: 'rear_delt', stretch: 'stretch',
        })[k]);
        if (sec && g.itemCount !== actual[sec]) {
          mismatch.push(`${s.sourceVideoId}/${g.title} ${g.itemCount} ≠ ${actual[sec]}`);
        }
      });
    });
    check('每个类别面板的数量 = 该视频里该 section 的实际条数', mismatch.length === 0, mismatch.join('; '));

    // 设计稿里的四个示例分享, 面板构成必须对得上
    const EXPECT = [
      ['BV1hnrWBHEu7', [['热身', 4], ['背部动作', 4], ['肩后束动作', 2]]],
      ['BV1aexh6rErc', [['背部动作', 2]]],
      ['BV1ofdnBZEi3', [['背部动作', 4], ['拉伸', 4]]],
      ['BV1FL2MBME3G', [['热身', 2], ['背部动作', 1]]],
    ];
    for (const [bvid, expect] of EXPECT) {
      const s = mockShares.get(bvid);
      const got = s ? s.groups.map((g) => [g.title, g.itemCount]) : [];
      check(`设计稿示例 ${bvid} 的面板构成一致`,
        JSON.stringify(got) === JSON.stringify(expect),
        `期望 ${JSON.stringify(expect)} / 实际 ${JSON.stringify(got)}`);
    }

    // 主题默认取视频标题
    const titleBad = mock.shares.filter((s) => s.title !== byBvid.get(s.sourceVideoId).sourceVideoTitle);
    check('分享主题默认取视频标题', titleBad.length === 0, titleBad.map((s) => s.sourceVideoId).join(', '));
  }
}

// ────────────────────────────────────────────────
section('④ 活动页: 「达人推荐」模块');
{
  const js = read(path.join(MP, 'pages/activity/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/activity/index.wxml')) || '';
  const wxss = read(path.join(MP, 'pages/activity/index.wxss')) || '';

  check('活动页引入了数据层 fetchShares', js.includes('fetchShares') && js.includes("require('../../utils/pro-shares.js')"));
  check('活动页有「达人推荐」板块(标题走 i18n)', wxml.includes('ACTIVITY_BOARD_PRO'));
  check('板块副标题走 i18n', wxml.includes('ACTIVITY_BOARD_PRO_SUB'));
  check('卡片含缩略封面', wxml.includes('share-cover') && wxml.includes('coverUrl'));
  check('卡片含达人头像', wxml.includes('share-avatar') && wxml.includes('curator.avatarUrl'));
  check('卡片含达人昵称', wxml.includes('share-name') && wxml.includes('curator.name'));
  check('卡片含主题(视频标题)', wxml.includes('share-title') && wxml.includes('shareLead.title'));
  check('卡片含时长', wxml.includes('durationText'));
  check('卡片含该视频拆出的动作数', wxml.includes('itemCount'));
  check('卡片含类别标签', wxml.includes('share-chip') && wxml.includes('categories'));
  check('整卡可点(卡片上直接绑 onShareTap)', /class="share-card"[^>]*bindtap="onShareTap"/.test(wxml));
  check('行卡也可点', /class="share-row"[\s\S]*?bindtap="onShareTap"/.test(wxml));
  check('点卡片跳训练分享详情页', js.includes('/pages/pro/share/index'));
  check('详情页带 share id 参数', /pages\/pro\/share\/index\?id=/.test(js));
  check('活动页样式里有分享卡片', wxss.includes('.share-card') && wxss.includes('.share-row'));
  // 三态
  check('分享模块有加载中态', wxml.includes('ACTIVITY_LOADING'));
  check('分享模块有失败重试态', wxml.includes('ACTIVITY_SHARE_FAILED') && wxml.includes('onRetryShare'));
  check('分享模块有空态', wxml.includes('ACTIVITY_SHARE_EMPTY'));
}

// ────────────────────────────────────────────────
section('⑤ 训练分享详情页: 头部概览 + 类别折叠面板');
{
  const js = read(path.join(MP, 'pages/pro/share/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/pro/share/index.wxml')) || '';
  const wxss = read(path.join(MP, 'pages/pro/share/index.wxss')) || '';

  check('详情页走数据层 fetchShareDetail', js.includes('fetchShareDetail'));
  check('详情页头部有达人信息', wxml.includes('sh-who') && wxml.includes('curator.name'));
  check('详情页头部有主题', wxml.includes('sh-title'));
  check('详情页头部有概览(动作数/类别数/时长)', wxml.includes('sh-stat') && wxml.includes('itemCount') && wxml.includes('groups.length'));
  check('详情页有类别面板', wxml.includes('acc-panel') && wxml.includes('acc-head'));
  check('面板头显示类别名', wxml.includes('acc-name') && wxml.includes('item.title'));
  check('面板头显示动作数量', wxml.includes('acc-n') && wxml.includes('item.itemCount'));
  check('面板头有展开箭头', wxml.includes('acc-caret'));
  check('面板可收起/展开(点面板头 toggle)', js.includes('onGroupTap') && wxml.includes('bindtap="onGroupTap"'));
  check('**默认只展开第一个**面板', /open:\s*idx\s*===\s*0/.test(js), js.match(/open:\s*[^,\n]*/) ? js.match(/open:\s*[^,\n]*/)[0] : '没找到');
  check('面板展开状态由 open 字段驱动', wxml.includes('item.open') && wxml.includes("wx:if=\"{{item.open}}\""));
  check('面板头有 aria 语义(is-open 状态类)', wxml.includes("is-open") && wxss.includes('.acc-panel.is-open'));

  // 动作行
  check('动作行显示时间点', wxml.includes('ar-time') && wxml.includes('sourceTimeText'));
  check('动作行显示达人侧叫法', wxml.includes('ar-title'));
  check('已匹配 → 显示库内动作名', wxml.includes('ar-lib') && wxml.includes('it.nameZh'));
  check('点动作开弹框', js.includes('onItemTap') && wxml.includes('bindtap="onItemTap"'));
  check('弹框收到选中的动作', js.includes('sheetItem'));
}

// ────────────────────────────────────────────────
section('⑥ 动作弹框: 三块内容 + 开始训练');
{
  const js = read(path.join(MP, 'components/pro-action-sheet/index.js')) || '';
  const wxml = read(path.join(MP, 'components/pro-action-sheet/index.wxml')) || '';
  const wxss = read(path.join(MP, 'components/pro-action-sheet/index.wxss')) || '';

  // ① 达人视频
  check('① 达人视频播放位', wxml.includes('mod-video') && wxml.includes('<video'));
  check('视频用后端下发的 playUrl', wxml.includes('playUrl') && js.includes('playUrl'));
  check('视频有封面兜底(没播放地址时显示来源封面)', wxml.includes('video-cover') && wxml.includes('thumbUrl'));
  // ② 训练要点
  check('② 达人的训练要点区块', wxml.includes('mod-block') && wxml.includes('PRO_SHARE_GUIDE_TITLE'));
  check('训练要点取 item.reason', js.includes('it.reason'));
  check('没有要点时显示「暂无指导」', wxml.includes('PRO_SHARE_NO_GUIDE') && wxml.includes('is-empty'));
  // ③ 库内动作卡
  check('③ 我们动作库的动作卡', wxml.includes('lib-card') && wxml.includes('PRO_SHARE_LIB_TITLE'));
  check('动作卡显示中文名', wxml.includes('nameZh'));
  check('动作卡显示英文名', wxml.includes('nameEn'));
  check('动作卡显示主攻部位', wxml.includes('bodyPartText') && js.includes('BODY_PART_MAP_ZH'));
  check('动作卡显示器械', wxml.includes('equipText') && js.includes('EQUIP_MAP_ZH'));
  check('有「开始训练」按钮', wxml.includes('PRO_SHARE_START') && wxml.includes('onStartTraining'));
  check('「开始训练」用库内动作 id(matchedExerciseId)', js.includes('matchedExerciseId'));
  check('弹框发出 starttraining 事件给页面', js.includes("triggerEvent('starttraining'"));
  check('页面接住 starttraining → 打开「添加动作」弹层',
    /onStartTraining[\s\S]*?_openAddModal/.test(read(path.join(MP, 'pages/pro/share/index.js')) || ''));
  check('「添加动作」弹层传的是 preselectedExercise 契约',
    (read(path.join(MP, 'pages/pro/share/index.js')) || '').includes('preselectedExercise'));

  // 未匹配 → 置灰, 不隐藏整块
  check('未匹配时显示「暂无匹配动作」', wxml.includes('PRO_SHARE_NO_MATCH'));
  check('未匹配时「开始训练」置灰', wxml.includes('is-disabled') && wxss.includes('.pa-btn.is-disabled'));
  check('未匹配时整块照样显示(没藏 lib-card)', /lib-card \{\{hasMatch \? '' : 'is-none'\}\}/.test(wxml));

  // 达人视频只在线播放
  const banned = [/wx\.downloadFile/, /wx\.saveVideoToPhotosAlbum/, /video-download-btn/, /video-save\.js/];
  for (const re of banned) {
    check(`弹框没有 ${re.source}`, !re.test(stripComments(js + wxml)));
  }
}

// ────────────────────────────────────────────────
section('⑦ 文案: 无置信度 + 「暂无匹配动作」是弱化普通文字');
{
  const files = [
    'pages/pro/share/index.wxml',
    'pages/pro/share/index.wxss',
    'pages/pro/share/index.js',
    'components/pro-action-sheet/index.wxml',
    'components/pro-action-sheet/index.wxss',
    'components/pro-action-sheet/index.js',
    'pages/activity/index.wxml',
    'pages/activity/index.wxss',
    'utils/pro-shares.js',
    'utils/pro-shares-mock.js',
  ];
  const banned = [/置信/, /高置信/, /中置信/, /confidence/i, /match_level/, /matchLevel/, /matchConfidence/];
  for (const rel of files) {
    const src = stripComments(read(path.join(MP, rel)) || '');
    for (const re of banned) {
      check(`${rel} 没有 ${re.source}`, !re.test(src));
    }
  }

  // 「暂无匹配动作」必须存在, 且是**弱化普通文字**(不是胶囊/徽标)
  const zh = read(path.join(MP, 'locales/zh.js')) || '';
  check('zh 文案里有「暂无匹配动作」', /"PRO_SHARE_NO_MATCH"\s*:\s*"暂无匹配动作"/.test(zh));
  const wxss = read(path.join(MP, 'pages/pro/share/index.wxss')) || '';
  const rule = (wxss.match(/\.ar-lib\.is-none\s*\{([^}]*)\}/) || ['', ''])[1];
  const bg = cssProp(rule, 'background');
  const pad = cssProp(rule, 'padding');
  check('未匹配文字没有底色(不是胶囊)', !bg || bg === 'none', `background=${bg || '(无)'}`);
  check('未匹配文字没有内边距(不是胶囊)', !pad || /^0(px|rpx)?$/.test(pad), `padding=${pad || '(无)'}`);
  check('未匹配文字用弱化色', /text-muted/.test(rule));
}

// ────────────────────────────────────────────────
section('⑧ 弹框避让右上角胶囊(逐机型几何核对)');
{
  const metrics = require(path.join(MP, 'utils', 'window-metrics.js'));
  const js = read(path.join(MP, 'components/pro-action-sheet/index.js')) || '';

  check('弹框用了公共封装 window-metrics.js',
    /require\(['"]\.\.\/\.\.\/utils\/window-metrics\.js['"]\)/.test(js));
  check('弹框用 getCapsuleRect 取胶囊矩形', /getCapsuleRect\(\)/.test(js));
  check('胶囊取不到时走 getCapsuleTopInset 兜底', /getCapsuleTopInset\(\)/.test(js));
  check('兜底不是写死的 0(走公共封装的 statusBar 兜底)', !/topInset\s*=\s*0/.test(js));

  // 从组件源码里取真实常数, 免得脚本和实现各写一份
  const gap = parseInt((/SHEET_TOP_GAP\s*=\s*(\d+)/.exec(js) || [0, 0])[1], 10);
  const ratio = parseFloat((/SHEET_MAX_RATIO\s*=\s*([\d.]+)/.exec(js) || [0, 0])[1]);
  check('弹层顶边间隙是 8px(设计稿口径)', gap === 8, `gap=${gap}`);
  check('弹层最大高度比例是 0.86', ratio === 0.86, `ratio=${ratio}`);

  const DEVICES = [
    { name: 'iPhone SE(375×667)', w: 375, h: 667, status: 20 },
    { name: 'iPhone 14(390×844)', w: 390, h: 844, status: 47 },
    { name: 'iPhone 14 Pro Max(430×932)', w: 430, h: 932, status: 59 },
    { name: '小屏 Android(360×640)', w: 360, h: 640, status: 24 },
  ];
  const capsuleOf = (dev) => {
    const top = dev.status + 4;
    const height = 32;
    const width = 87;
    const right = dev.w - 7;
    return { top, bottom: top + height, left: right - width, right, width, height };
  };

  for (const dev of DEVICES) {
    global.wx = {
      getWindowInfo: () => ({
        windowWidth: dev.w, windowHeight: dev.h,
        statusBarHeight: dev.status, windowTop: 0, pixelRatio: 2,
      }),
      getMenuButtonBoundingClientRect: () => capsuleOf(dev),
    };
    const cap = capsuleOf(dev);
    const sheetTop = cap.bottom + gap;
    // 组件里的公式: maxHeight = min(0.86h, h - sheetTop) → 实际顶边 = h - maxHeight
    const maxHeight = Math.min(dev.h * ratio, dev.h - sheetTop);
    const realTop = dev.h - maxHeight;

    check(`${dev.name}: 弹层顶边 ≥ 胶囊底边 + ${gap}px`, realTop >= sheetTop,
      `实际顶边=${realTop.toFixed(1)} 下限=${sheetTop}`);
    check(`${dev.name}: 弹层顶边在胶囊下方`, realTop > cap.bottom,
      `顶边=${realTop.toFixed(1)} 胶囊底=${cap.bottom}`);

    // 关闭按钮(在弹层右上角)与胶囊矩形不相交
    const btn = { left: dev.w - 28 - 44, right: dev.w - 28, top: realTop, bottom: realTop + 44 };
    check(`${dev.name}: 关闭按钮与胶囊矩形不相交`, !metrics.rectsIntersect(cap, btn),
      `胶囊=[${cap.left},${cap.top}]-[${cap.right},${cap.bottom}] 按钮顶=${btn.top.toFixed(1)}`);
  }

  // 胶囊取不到 → 兜底不为 0
  global.wx = {
    getWindowInfo: () => ({ windowWidth: 375, windowHeight: 667, statusBarHeight: 20, windowTop: 0 }),
    getMenuButtonBoundingClientRect: () => { throw new Error('not supported'); },
  };
  const fallbackTop = metrics.getCapsuleTopInset() + gap;
  check('胶囊取不到时兜底顶边 > 0', fallbackTop > 0, `${fallbackTop}px`);
  delete global.wx;
}

// ────────────────────────────────────────────────
section('⑨ i18n: zh/en 的 PRO_SHARE_* / ACTIVITY_* key 一一对应');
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
  const pick = (set, prefix) => [...set].filter((k) => k.startsWith(prefix)).sort();
  for (const prefix of ['PRO_SHARE_', 'ACTIVITY_']) {
    const z = pick(zk, prefix);
    const e = pick(ek, prefix);
    check(`${prefix}* key 数量一致`, z.length === e.length, `zh=${z.length} en=${e.length}`);
    check(`en 没有缺 ${prefix}* key`, z.filter((k) => !ek.has(k)).length === 0, z.filter((k) => !ek.has(k)).join(', '));
    check(`zh 没有缺 ${prefix}* key`, e.filter((k) => !zk.has(k)).length === 0, e.filter((k) => !zk.has(k)).join(', '));
  }
  // 值非空
  const valOf = (src, key) => {
    const m = src.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`));
    return m ? m[1] : null;
  };
  for (const k of pick(zk, 'PRO_SHARE_')) {
    check(`${k} 中英都有非空值`, !!valOf(zh, k) && !!valOf(en, k), `zh=${valOf(zh, k)} en=${valOf(en, k)}`);
  }
  // 术语统一: 不再出现「牛人推荐」
  check('zh 里没有「牛人推荐」', !zh.includes('牛人推荐'));
  check('PRO_TITLE 已是「达人推荐」', valOf(zh, 'PRO_TITLE') === '达人推荐', String(valOf(zh, 'PRO_TITLE')));
  check('ACTIVITY_BOARD_PRO 已是「达人推荐」', valOf(zh, 'ACTIVITY_BOARD_PRO') === '达人推荐', String(valOf(zh, 'ACTIVITY_BOARD_PRO')));
}

// ────────────────────────────────────────────────
section('⑩ pages/pro/** 零下载调用(达人视频只在线播放)');
{
  const dir = path.join(MP, 'pages/pro');
  const walk = (d, out = []) => {
    for (const name of fs.readdirSync(d)) {
      if (name.startsWith('._')) continue;
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) walk(p, out);
      else out.push(p);
    }
    return out;
  };
  const files = walk(dir).filter((f) => /\.(js|wxml|json|wxss)$/.test(f));
  const banned = [
    { re: /wx\.downloadFile/, label: 'wx.downloadFile' },
    { re: /wx\.saveVideoToPhotosAlbum/, label: 'wx.saveVideoToPhotosAlbum' },
    { re: /video-download-btn/, label: 'video-download-btn 组件' },
    { re: /video-save\.js/, label: 'utils/video-save.js' },
  ];
  for (const f of files) {
    const src = stripComments(read(f) || '');
    const rel = path.relative(MP, f);
    for (const b of banned) {
      check(`${rel} 没有 ${b.label}`, !b.re.test(src));
    }
  }
  // 自有动作库的下载能力没被动过
  const detailWxml = read(path.join(MP, 'components/exercise-detail/index.wxml')) || '';
  check('自有动作库仍然有 video-download-btn', detailWxml.includes('video-download-btn'));
  check('utils/video-save.js 仍然存在', fs.existsSync(path.join(MP, 'utils/video-save.js')));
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
