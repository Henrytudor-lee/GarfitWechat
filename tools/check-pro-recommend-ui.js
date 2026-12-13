#!/usr/bin/env node
/**
 * 「达人推荐」界面(v4 设计稿)—— 自检脚本
 *
 * 跑法:
 *   node tools/check-pro-recommend-ui.js
 *
 * 依据: docs/pro_recommend_ui_mock_20261212.html (v4 设计稿, 唯一视觉与结构依据)
 *
 * v4 相对上一版的三处结构变化(本脚本重点守着):
 *   A. 活动页卡片 = 封面(带播放键) + 主题标题 + 一行「头像+达人名+平台徽标 | 时长·动作数」
 *      · 类别标签 chip 整排删除
 *      · 「看这次训练 ›」引导行删除
 *   B. 详情页顶部 = 整支视频播放器(16:9, 带播放键与时长角标; 播不了降级成封面 + 「视频暂不可用」)
 *      · 删「来源视频 / BV 号」块、删「1 支视频 · N 个动作 · M 个类别」概览 chip 行
 *      · 删「这次训练的动作」小标题下的解释句(小标题保留)
 *   C. 动作行 = 两行(第一行: 时间徽标 + 达人侧叫法 + 「开始训练」; 第二行: 「训练要点 ›」)
 *      · 点动作行**就地展开**「达人的训练要点」, 不跳二级页、不弹浮层
 *      · 展开区**不展示**我们动作库的动作信息(中文名/英文名/部位/器械/id)
 *      · v4 已取消 components/pro-action-sheet —— 该浮层必须不存在
 *
 * 校验的硬约束:
 *   ① 文件齐全 + app.json 注册 + v4 已删浮层不得残留
 *   ② 数据层独立成层: 走真接口(pro.shares / pro.shareDetail), mock 数据层已停用
 *   ③ 真实接口契约 + 空值容错 + **分享级播放地址容错取值**(分享级优先 → 条目级 → 空)
 *   ④ 活动页卡片 = v4 三块, 无类别 chip、无引导行, 整卡可点
 *      卡片实现已抽成**共用组件** components/pro-share-card(活动页 + 训练页同一份)
 *   ④-2 达人信息行排法(2026-12-13 用户改动): 时长·动作数**紧挨平台徽标**,
 *        不再是"最右侧独立一列"、不再折行; 长名字按省略号截断, 时长始终完整可见
 *   ④-3 训练页(首页)直接内嵌 **3 条**达人卡片, 数据与活动页**同源**;
 *        「去看看」绑了事件且有真实跳转处理(跳活动页 + 定位达人推荐区块)
 *   ⑤ 详情页 = 播放器 + 达人行(头像/名字/徽标/时长紧挨徽标/粉丝), 无 BV 号、无概览 chip、无说明句
 *   ⑥ 动作行两行 + 就地展开训练要点 + 无库内动作卡 + 未匹配置灰(仍显示)
 *   ⑦ 界面一律不出现置信度; 未匹配用弱化普通文字, 不是胶囊/徽标
 *   ⑧ 详情页自身无 position:fixed 浮层; 胶囊审计清单与文档同步
 *   ⑨ i18n zh/en 的 PRO_SHARE_* / ACTIVITY_* key 一一对应(v4 删的词条不许残留)
 *   ⑩ pages/pro/** 零下载调用(达人视频只在线播放)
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

/** 递归列目录里的文件 */
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('._')) continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

console.log('「达人推荐」界面(v4) —— 自检');
console.log('='.repeat(64));

// 整个脚本跑在一个 async 里 —— 第三节要用「真实返回样例」驱动数据层(有 await)
(async () => {

// ────────────────────────────────────────────────
section('① 页面文件齐全 + app.json 注册 + v4 已删浮层不得残留');
{
  const need = [
    'pages/pro/share/index.js',
    'pages/pro/share/index.wxml',
    'pages/pro/share/index.wxss',
    'pages/pro/share/index.json',
    'components/pro-share-card/index.js',
    'components/pro-share-card/index.wxml',
    'components/pro-share-card/index.wxss',
    'components/pro-share-card/index.json',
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

  // ── v4 已取消的浮层: 必须彻底不存在 ──
  check('v4: components/pro-action-sheet 目录已删除',
    !fs.existsSync(path.join(MP, 'components/pro-action-sheet')));
  for (const ext of ['js', 'wxml', 'wxss', 'json']) {
    check(`v4: components/pro-action-sheet/index.${ext} 不存在`,
      !fs.existsSync(path.join(MP, `components/pro-action-sheet/index.${ext}`)));
  }
  // 全仓(小程序源码 + 工具 + 文档)不得再引用它
  const refs = [];
  for (const f of walk(MP)) {
    if (!/\.(js|wxml|wxss|json)$/.test(f)) continue;
    if (read(f) && read(f).includes('pro-action-sheet')) refs.push(path.relative(ROOT, f));
  }
  check('v4: 小程序源码里没有 pro-action-sheet 引用', refs.length === 0, refs.join(', '));

  // 页面 json: 只挂 add-exercise-modal
  const pj = read(path.join(MP, `${p}.json`)) || '';
  check('详情页挂了 add-exercise-modal(开始训练复用)', pj.includes('add-exercise-modal'));
  check('v4: 详情页不再挂 pro-action-sheet', !pj.includes('pro-action-sheet'));
}

// ────────────────────────────────────────────────
section('② 数据层: 独立成层 + 已切真接口 + mock 停用');
{
  const layer = read(path.join(MP, 'utils/pro-shares.js')) || '';
  const mockSrc = read(path.join(MP, 'utils/pro-shares-mock.js')) || '';
  const mockCode = stripComments(mockSrc);

  check('数据层 utils/pro-shares.js 存在', layer.length > 0);
  check('数据层导出 fetchShares', /fetchShares,/.test(layer));
  check('数据层导出 fetchShareDetail', /fetchShareDetail,/.test(layer));
  check('**数据层默认走真接口**(USE_REMOTE = true)', /const USE_REMOTE = true;/.test(layer),
    (/const USE_REMOTE = \w+;/.exec(layer) || ['', '?'])[0]);
  check('数据层调用 pro.shares', /callCloud\('pro\.shares'/.test(layer));
  check('数据层调用 pro.shareDetail', /callCloud\('pro\.shareDetail'/.test(layer));
  check('数据层注释里写了回退办法(不删文件)', /回退/.test(layer) && /git show/.test(layer));

  // mock 文件: 保留但**不再被引用**
  check('mock 数据层文件仍在仓库里(保留, 不删)', mockSrc.length > 0);
  check('mock 数据层头部标了「已停用」', /已停用/.test(mockSrc));
  check('mock 数据层头部写了回退方式', /git show/.test(mockSrc));
  check('mock 数据层标了来源文件', /pro_tan_chengyi_back_import_20261212\.json/.test(mockSrc));
  check('mock 数据层导出了 shares', /shares:/.test(mockCode));
  check('**数据层不再 require mock 文件**', !/require\(['"]\.\/pro-shares-mock\.js['"]\)/.test(layer));
  check('数据层不再出现 mock 变量(mock 分支已移除)', !/\bmock\.shares\b/.test(layer));

  // 置信度是内部数据 —— mock 里也不能有
  const banned = [/置信/, /confidence/i, /match_level/, /matchLevel/, /matchConfidence/];
  for (const re of banned) {
    check(`mock 数据层不含 ${re.source}(内部数据不下发)`, !re.test(mockCode));
  }

  // 后端确实有这两个 action(真接口不是空谈)
  const svc = read(path.join(BACKEND, 'src/modules/pro/pro.service.ts')) || '';
  check('后端 pro.service.ts 有 case \'shares\'', /case 'shares':/.test(svc));
  check('后端 pro.service.ts 有 case \'shareDetail\'', /case 'shareDetail':/.test(svc));
}

// ────────────────────────────────────────────────
section('③ 真实接口契约 + 空值容错 + 分享级播放地址容错取值');
{
  // 真实返回样例(取自后端服务层实际输出, 线上 build 2d4aa5b)
  const SHARE_SAMPLE = {
    id: 13,
    curatorId: 1,
    title: '高位下拉动作讲解，希望对大家有所帮助！！',
    description: null,
    coverUrl: 'https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg',
    durationSec: 1022,
    viewCount: 351919,
    likeCount: 18710,
    sourceVideoId: 'BV14QKF6FEkP',
    source_video_id: 'BV14QKF6FEkP',
    platform: 'bilibili',
    sourceUrl: 'https://www.bilibili.com/video/BV14QKF6FEkP',
    itemCount: 4,
    totalItemCount: 4,
    categories: [{ key: 'warmup', title: '热身', itemCount: 1 }, { key: 'training', title: '背部动作', itemCount: 3 }],
    categoryTags: ['热身', '背部动作'],
    curator: {
      id: 1,
      name: '谭成义',
      nameEn: 'Tan Chengyi',
      platform: 'bilibili',
      avatarUrl: 'https://i1.hdslb.com/bfs/face/a14665c959544fbba0b8aa1c63d14ac13d41822b.jpg',
      subscriberCount: 311932,
      attributionText: '视频来源: 谭成义 (B站 UID 521903482) · 仅存链接与视频标识, 不转存视频',
    },
    createTime: '2026-12-12T14:21:24.000Z',
  };
  const ITEM_MATCHED = {
    id: 1,
    itemSeq: 1,
    title: '反飞鸟的颈部中立要点',
    reason: '做反飞鸟时特别容易把头往前探……',
    categoryKey: 'warmup',
    categoryTitle: '热身',
    matched: true,
    matchStatus: 'matched',
    matchedExerciseId: 4178,
    matchMethod: 'name_body_equip',
    matchConfidence: '0.600',
    name: 'Prone Single Arm Trap Raise',
    name_zh: '俯卧单臂三角肌后束提升',
    image_name: '29401101-Prone-Single-Arm-Trap-Raise_Back_small.png',
    video_name: '29401201-Prone-Single-Arm-Trap-Raise_Back.mp4',
    equipment_id: '2',
    body_part_id: '4',
    exercise_type: 'weight_reps',
    sourceVideoId: 'BV14QKF6FEkP',
    source_video_id: 'BV14QKF6FEkP',
    platform: 'bilibili',
    playUrl: 'https://gfit.l2ee.top/api/pro/stream/1?t=1797160601.072754f43a6a37e0011bdaeff31c4cd8',
    thumbnailUrl: 'https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg',
    durationSec: 1022,
  };
  // 未匹配条目: 后端会照样返回, 但 matched=false / matchedExerciseId=null
  const ITEM_UNMATCHED = {
    id: 2,
    itemSeq: 2,
    title: '泡沫轴枕下反支撑（挺胸激活）',
    reason: '泡沫轴枕在下巴下面……',
    categoryKey: 'warmup',
    categoryTitle: '热身',
    matched: false,
    matchStatus: 'unmatched',
    matchedExerciseId: null,
    matchMethod: 'none',
    matchConfidence: null,
    name: null,
    name_zh: null,
    image_name: null,
    video_name: null,
    equipment_id: null,
    body_part_id: null,
    exercise_type: null,
    sourceVideoId: 'BV14QKF6FEkP',
    source_video_id: 'BV14QKF6FEkP',
    platform: 'bilibili',
    playUrl: null,
    thumbnailUrl: 'https://i1.hdslb.com/bfs/archive/6c6bd5dcef9ab810fd7eebc0c34d446aff8f9faa.jpg',
    durationSec: 1022,
  };

  // ── 后端 DTO 与前端读的字段名对齐 ──
  const types = read(path.join(BACKEND, 'src/modules/pro/pro.types.ts')) || '';
  for (const f of ['matched', 'matchedExerciseId', 'name_zh', 'body_part_id', 'equipment_id', 'playUrl', 'thumbnailUrl', 'durationSec', 'reason', 'categoryKey', 'itemSeq']) {
    check(`后端 ProPublicShareItem 里有 ${f}`, types.includes(f));
  }

  // ── 拿真实样例跑数据层(stub 掉网络) ──
  const apiPath = path.join(MP, 'utils/api.js');
  const quiet = console.log;
  console.log = () => {};
  const apiMod = require(apiPath);
  console.log = quiet;
  const calls = [];
  apiMod.callCloud = async (action, data) => {
    calls.push({ action, data });
    if (action === 'pro.shares') {
      return { result: { success: true, list: [SHARE_SAMPLE], total: 1, page: 1, pageSize: 20 } };
    }
    if (action === 'pro.shareDetail') {
      return {
        result: {
          success: true,
          share: SHARE_SAMPLE,
          groups: [{
            key: 'warmup', title: '热身', itemCount: 2,
            items: [ITEM_MATCHED, ITEM_UNMATCHED],
          }],
        },
      };
    }
    throw new Error(`未预期的 action: ${action}`);
  };
  delete require.cache[require.resolve(path.join(MP, 'utils/pro-shares.js'))];
  const layer = require(path.join(MP, 'utils/pro-shares.js'));

  try {
    // 列表
    const list = await layer.fetchShares({ page: 1, pageSize: 20 });
    check('fetchShares 返回 {list,total,page,pageSize}',
      Array.isArray(list.list) && list.total === 1 && list.page === 1 && list.pageSize === 20);
    check('fetchShares 调的是 pro.shares', calls[0] && calls[0].action === 'pro.shares',
      calls[0] ? calls[0].action : '(没调用)');
    const s = list.list[0];
    check('分享主题', s.title === SHARE_SAMPLE.title);
    check('分享封面', s.coverUrl === SHARE_SAMPLE.coverUrl);
    check('分享时长(秒→文本)', s.durationText === '17:02', s.durationText);
    check('分享动作数', s.itemCount === 4);
    check('达人平台(bilibili→B站)', s.curator.platformLabel === 'B站', s.curator.platformLabel);
    check('达人粉丝数', s.curator.subscriberCount === 311932);
    check('分享 sourceVideoId 是纯 BV 号', /^BV[0-9A-Za-z]{10}$/.test(s.sourceVideoId));

    // 详情
    const detail = await layer.fetchShareDetail({ id: 13 });
    check('fetchShareDetail 调的是 pro.shareDetail', calls[1] && calls[1].action === 'pro.shareDetail',
      calls[1] ? calls[1].action : '(没调用)');
    check('fetchShareDetail 返回 {share, groups}',
      !!detail.share && Array.isArray(detail.groups) && detail.groups.length === 1);
    check('详情分组带 key/title/itemCount',
      detail.groups[0].key === 'warmup' && detail.groups[0].title === '热身' && detail.groups[0].itemCount === 2);
    const matched = detail.groups[0].items[0];
    const unmatched = detail.groups[0].items[1];

    // 已匹配
    check('已匹配 → matched=true', matched.matched === true);
    check('已匹配 → 带库内动作 id', matched.matchedExerciseId === 4178);
    check('已匹配 → 中文名(数据层保留, 界面不渲染)', matched.nameZh === '俯卧单臂三角肌后束提升');
    check('已匹配 → 英文名(数据层保留, 界面不渲染)', matched.name === 'Prone Single Arm Trap Raise');
    check('已匹配 → 主攻部位/器械字段带下来了', matched.bodyPartId === '4' && matched.equipmentId === '2');
    check('已匹配 → 播放地址带下来了', /^https:\/\/gfit\.l2ee\.top\/api\/pro\/stream\//.test(matched.playUrl));

    // 未匹配
    check('未匹配 → matched=false', unmatched.matched === false);
    check('未匹配 → matchedExerciseId=null', unmatched.matchedExerciseId === null);
    check('未匹配 → 中文名/英文名为空(界面显示「暂无匹配动作」)', unmatched.nameZh === '' && unmatched.name === '');
    check('未匹配 → 部位/器械为空(徽标不显示)', unmatched.bodyPartId === '' && unmatched.equipmentId === '');

    // 空值容错
    check('playUrl 为 null → 归一成空串(不报错)', unmatched.playUrl === '');
    check('playUrl 为 null 时封面仍然保留(占位用)', unmatched.thumbnailUrl === ITEM_UNMATCHED.thumbnailUrl);
    check('没有时间点字段 → sourceTimeText 为空(徽标不显示)', unmatched.sourceTimeText === '');
    check('时间点字段(sourceTimeText)能被接住', layer.normalizeItem({ ...ITEM_MATCHED, sourceTimeText: '01:23' }).sourceTimeText === '01:23');
    check('时间点字段(source_time_text)能被接住', layer.normalizeItem({ ...ITEM_MATCHED, source_time_text: '01:23' }).sourceTimeText === '01:23');
    check('时间点字段(sourceTimeSec 秒)能被接住', layer.normalizeItem({ ...ITEM_MATCHED, sourceTimeSec: 83 }).sourceTimeText === '1:23');
    check('没有时间点字段 → 不显示 undefined', !/undefined/.test(String(unmatched.sourceTimeText)));

    // 置信度必须被丢弃
    const keys = Object.keys(matched);
    check('归一化结果里没有置信度字段', !keys.some((k) => /confidence|matchlevel/i.test(k)), keys.join(','));
    check('归一化结果里没有 matchMethod', !keys.some((k) => /matchmethod/i.test(k)), keys.join(','));
    check('原始样例里确实带 matchConfidence(后端内部数据)', ITEM_MATCHED.matchConfidence === '0.600');

    // ── 分享级播放地址: 多候选字段名 + 逐级容错 ──
    const layerSrc = read(path.join(MP, 'utils/pro-shares.js')) || '';
    check('数据层导出 pickSharePlayUrl', /pickSharePlayUrl,/.test(layerSrc));
    check('数据层 pickSharePlayUrl 是可用函数', typeof layer.pickSharePlayUrl === 'function');
    check('分享级 playUrl 优先', layer.pickSharePlayUrl({ playUrl: 'S1' }, [{ items: [{ playUrl: 'I1' }] }]) === 'S1');
    check('分享级候选字段名 sharePlayUrl 也认', layer.pickSharePlayUrl({ sharePlayUrl: 'S2' }, []) === 'S2');
    check('分享级候选字段名 videoPlayUrl 也认', layer.pickSharePlayUrl({ videoPlayUrl: 'S3' }, []) === 'S3');
    check('分享级候选字段名 source_play_url 也认', layer.pickSharePlayUrl({ source_play_url: 'S4' }, []) === 'S4');
    check('没有分享级地址 → 退回条目级地址', layer.pickSharePlayUrl({}, [{ items: [{ playUrl: 'I1' }] }]) === 'I1');
    check('分享级与条目级都没有 → 返回空串(走「视频暂不可用」)', layer.pickSharePlayUrl({}, [{ items: [{ playUrl: '' }] }]) === '');
    check('没有分享级地址时 normalizeShare.playUrl 为空串', layer.normalizeShare(SHARE_SAMPLE).playUrl === '');
    check('normalizeShare 能接住分享级 playUrl',
      layer.normalizeShare({ ...SHARE_SAMPLE, playUrl: 'https://x/y.mp4' }).playUrl === 'https://x/y.mp4');

    // 页面用容错取值函数, 不自己猜字段名
    const shareJs = read(path.join(MP, 'pages/pro/share/index.js')) || '';
    check('详情页用 pickSharePlayUrl 取播放地址', /pickSharePlayUrl/.test(shareJs));
    check('详情页播放地址来自分享级容错取值', /playUrl:\s*pickSharePlayUrl\(/.test(shareJs));
  } catch (e) {
    check('真实接口契约自检跑通', false, e.message);
  }
}

// ────────────────────────────────────────────────
section('④ 达人推荐卡片(v4 三块, 无 chip / 无引导行; 卡片实现=共用组件 pro-share-card)');
{
  const js = read(path.join(MP, 'pages/activity/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/activity/index.wxml')) || '';
  const wxss = read(path.join(MP, 'pages/activity/index.wxss')) || '';
  const json = read(path.join(MP, 'pages/activity/index.json')) || '';
  const cjs = read(path.join(MP, 'components/pro-share-card/index.js')) || '';
  const cwxml = read(path.join(MP, 'components/pro-share-card/index.wxml')) || '';
  const cwxss = read(path.join(MP, 'components/pro-share-card/index.wxss')) || '';
  const cjson = read(path.join(MP, 'components/pro-share-card/index.json')) || '';
  const code = stripComments(cwxml);

  check('活动页引入了数据层 fetchShares', js.includes('fetchShares') && js.includes("require('../../utils/pro-shares.js')"));
  check('活动页有「达人推荐」板块(标题走 i18n)', wxml.includes('ACTIVITY_BOARD_PRO'));
  check('板块副标题走 i18n', wxml.includes('ACTIVITY_BOARD_PRO_SUB'));
  check('活动页注册了共用组件 pro-share-card', json.includes('pro-share-card'), 'activity/index.json 没挂 pro-share-card');

  // ── 共用组件: 卡片长什么样只有这一份实现(活动页 + 训练页) ──
  check('共用组件是自定义组件', /"component"\s*:\s*true/.test(cjson));
  check('组件里含缩略封面', cwxml.includes('share-cover') && cwxml.includes('coverUrl'));
  check('封面缺失时有占位(不显示空白破图)', cwxml.includes('share-cover-ph'));
  check('封面带播放键', cwxml.includes('share-play'));
  check('组件里含主题(视频标题)', cwxml.includes('share-title') && cwxml.includes('share.title'));
  check('组件里含一行 meta', cwxml.includes('share-meta') && cwxml.includes('share-row-meta'));
  check('组件里含时长与动作数', cwxml.includes('durationText') && cwxml.includes('itemCount'));
  check('动作数文案走 i18n(拆出 / picks)', cwxml.includes('PRO_SHARE_PICKED'));
  check('整卡可点(组件内 bindtap=onCardTap)', /class="share-card[^"]*"[^>]*bindtap="onCardTap"/.test(cwxml));
  check('行卡也可点', /class="share-row[^"]*"[^>]*bindtap="onCardTap"/.test(cwxml));
  check('组件把点击抛成 cardtap 事件', cjs.includes("triggerEvent('cardtap'"));
  check('组件支持两种形态(lead/row)', cwxml.includes("variant === 'lead'") && cwxml.includes("variant === 'row'"));

  // ── 活动页接组件 ──
  check('活动页用组件渲染头条大卡', /<pro-share-card[\s\S]{0,300}?variant="lead"/.test(wxml));
  check('活动页用组件渲染行卡', /<pro-share-card[\s\S]{0,400}?variant="row"/.test(wxml));
  check('活动页接住组件的 cardtap 事件', wxml.includes('bind:cardtap="onShareTap"'));
  check('onShareTap 从组件事件的 detail.id 取 id', /onShareTap[\s\S]{0,400}?e\.detail\s*&&\s*e\.detail\.id/.test(js));
  check('点卡片跳训练分享详情页', js.includes('/pages/pro/share/index'));
  check('详情页带 share id 参数', /pages\/pro\/share\/index\?id=/.test(js));

  // v4 删除项: 类别 chip 整排 / 「看这次训练 ›」引导行
  check('v4: 卡片不再有类别标签 chip', !code.includes('share-chip') && !code.includes('categoryTags'));
  check('v4: 卡片不再有「看这次训练」引导行', !code.includes('share-go'));
  check('v4: 样式里也删掉了 chip / 引导行',
    !cwxss.includes('.share-chip') && !cwxss.includes('.share-go'));
  check('v4: 新增了封面占位与 meta 文本样式',
    cwxss.includes('.share-cover-ph') && cwxss.includes('.share-meta-tx') && cwxss.includes('.share-row-meta-tx'));
  check('活动页不再残留 share-* 死样式(样式只在组件里)',
    !/\.share-card\s*\{/.test(wxss) && !/\.share-row\s*\{/.test(wxss));

  // 三态
  check('分享模块有加载中态', wxml.includes('ACTIVITY_LOADING'));
  check('分享模块有失败重试态', wxml.includes('ACTIVITY_SHARE_FAILED') && wxml.includes('onRetryShare'));
  check('分享模块有空态', wxml.includes('ACTIVITY_SHARE_EMPTY'));
}

// ────────────────────────────────────────────────
section('④-2 达人信息行排法(2026-12-13 用户改动: 时长·动作数紧挨平台徽标)');
{
  const cwxml = read(path.join(MP, 'components/pro-share-card/index.wxml')) || '';
  const cwxss = read(path.join(MP, 'components/pro-share-card/index.wxss')) || '';
  const shareWxml = read(path.join(MP, 'pages/pro/share/index.wxml')) || '';
  const shareWxss = read(path.join(MP, 'pages/pro/share/index.wxss')) || '';

  // ① 结构: 头像 + 名字 + 平台徽标 + 时长·动作数 —— **同一个容器里依次排列**
  //    (旧排法是 .share-who 里装头像/名字/徽标, 时长·动作数另起一个"最右独立一列")
  const metaBlock = (cwxml.match(/class="share-meta"[\s\S]*?<\/view>\s*<\/view>/) || [''])[0];
  check('大卡的 meta 容器里依次是 头像→名字→平台徽标→时长·动作数',
    /class="share-meta"[\s\S]*?share-avatar[\s\S]*?share-name[\s\S]*?share-plat[\s\S]*?share-meta-tx/.test(cwxml),
    '时长·动作数必须紧挨在平台徽标后面');
  check('时长·动作数不再是"最右侧独立一列"(不再有 .share-who 包裹层)',
    !cwxml.includes('class="share-who"') && !cwxml.includes('class="share-row-who"'));
  const rowMetaBlock = (cwxml.match(/class="share-row-meta"[\s\S]*?<\/view>\s*<\/view>/) || [''])[0];
  check('行卡的 meta 容器里依次是 头像→名字→平台徽标→时长·动作数',
    /class="share-row-meta"[\s\S]*?share-row-avatar[\s\S]*?share-row-name[\s\S]*?share-plat[\s\S]*?share-row-meta-tx/.test(cwxml));

  // ② 样式: 整行不折行 / 时长完整可见 / 长名字自己截断
  const metaRule = (cwxss.match(/\.share-meta,\s*\n?\.share-row-meta\s*\{([^}]*)\}/) || ['', ''])[1];
  check('meta 行 flex-wrap: nowrap(整行不折行)', /flex-wrap:\s*nowrap/.test(metaRule), metaRule.replace(/\n/g, ' ').slice(0, 120));
  check('meta 行不再用 space-between 把时长顶到最右', !/justify-content:\s*space-between/.test(metaRule));
  const txRule = (cwxss.match(/\.share-meta-tx,\s*\n?\.share-row-meta-tx\s*\{([^}]*)\}/) || ['', ''])[1];
  check('时长·动作数 flex-shrink: 0(始终完整可见, 不被挤没)', /flex-shrink:\s*0/.test(txRule));
  check('时长·动作数 white-space: nowrap(不折行)', /white-space:\s*nowrap/.test(txRule));
  const nameRule = (cwxss.match(/\.share-name,\s*\n?\.share-row-name\s*\{([^}]*)\}/) || ['', ''])[1];
  check('名字过长按现有规则省略号截断', /text-overflow:\s*ellipsis/.test(nameRule));
  check('名字可收缩但不撑破(min-width: 0 + flex: 0 1 auto)',
    /min-width:\s*0/.test(nameRule) && /flex:\s*0\s+1\s+auto/.test(nameRule));
  check('平台徽标不缩(flex-shrink: 0)', /\.share-plat\s*\{[^}]*flex-shrink:\s*0/.test(cwxss));
  check('头像不缩(flex-shrink: 0)', /\.share-avatar\s*\{[^}]*flex-shrink:\s*0/.test(cwxss));

  // ③ 详情页达人行(.sh-head): 时长同样紧挨平台徽标, 不再是独立一列
  check('详情页达人行: 时长在平台徽标后面(同一容器里)',
    /class="sh-plat"[\s\S]{0,200}?class="sh-dur"/.test(shareWxml),
    'sh-dur 必须紧挨 sh-plat');
  check('详情页达人行: 时长不再是 .sh-who 的最后一个独立子节点',
    !/<\/view>\s*<text class="sh-dur"/.test(shareWxml), 'sh-dur 不该挂在 .sh-who 外层');
  check('详情页达人行整行不折行', /\.sh-who\s*\{[^}]*flex-wrap:\s*nowrap/.test(shareWxss));
  check('详情页达人名字仍按省略号截断', /\.sh-name\s*\{[^}]*text-overflow:\s*ellipsis/.test(shareWxss));
  check('详情页时长不缩不折', /\.sh-dur\s*\{[^}]*flex-shrink:\s*0/.test(shareWxss) && /\.sh-dur\s*\{[^}]*white-space:\s*nowrap/.test(shareWxss));

  // ④ 文案没被顺手改(仍是「时长 + 拆出 N 个动作」)
  const zh = read(path.join(MP, 'locales/zh.js')) || '';
  check('文案仍是「拆出」(未改措辞)', /"PRO_SHARE_PICKED"\s*:\s*"拆出"/.test(zh));
  check('文案仍是「时长」(未改措辞)', /"PRO_SHARE_DURATION_PREFIX"\s*:\s*"时长"/.test(zh));
}

// ────────────────────────────────────────────────
section('④-3 训练页(首页): 内嵌 3 条达人卡片 + 「去看看」可跳转');
{
  const js = read(path.join(MP, 'pages/index/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/index/index.wxml')) || '';
  const json = read(path.join(MP, 'pages/index/index.json')) || '';
  const actJs = read(path.join(MP, 'pages/activity/index.js')) || '';
  const actWxml = read(path.join(MP, 'pages/activity/index.wxml')) || '';

  // ── 数据同源(不另起一套数据层) ──
  check('训练页走同一个数据层 utils/pro-shares.js',
    js.includes("require('../../utils/pro-shares.js')") && js.includes('fetchShares'));
  check('训练页不直接调 pro.shares(必须经过数据层)',
    !/callCloud\('pro\.shares'/.test(js));
  check('训练页一次取 3 条(pageSize=3)',
    /PRO_SHARE_LIMIT\s*=\s*3/.test(js) && /pageSize:\s*PRO_SHARE_LIMIT/.test(js));

  // ── 区块渲染 ──
  check('训练页注册了共用组件 pro-share-card', json.includes('pro-share-card'));
  check('训练页用**同一个**组件文件(与活动页一致)',
    (json || '').includes('/components/pro-share-card/index')
    && (read(path.join(MP, 'pages/activity/index.json')) || '').includes('/components/pro-share-card/index'));
  // ── 2026-12-13 用户真机反馈: 训练页三条卡片结构尺寸要统一 ──
  //   原来第一条是「头条大卡」+ 后面两条行卡 → 视觉突兀
  //   现在训练页三条**统一用行卡**; 活动页自己的头条大卡版式不动
  check('训练页不再混排头条大卡(三条统一行卡)', !/<pro-share-card[\s\S]{0,300}?variant="lead"/.test(wxml));
  check('训练页三条统一用行卡 variant="row"', /<pro-share-card[\s\S]{0,300}?variant="row"/.test(wxml));
  check('训练页三条走同一个数组(结构尺寸一致)', /wx:for="\{\{proShareList\}\}"/.test(wxml) && /proShareList:\s*\[\]/.test(js));
  check('训练页不再有 proShareLead/proShareRest(大小卡混排的旧结构)',
    !/proShareLead/.test(wxml) && !/proShareRest/.test(wxml) && !/proShareLead/.test(js) && !/proShareRest/.test(js));
  check('活动页的头条大卡版式保持原样(这次不动)', /<pro-share-card[\s\S]{0,300}?variant="lead"/.test(read(path.join(MP, 'pages/activity/index.wxml')) || ''));
  check('训练页接住组件的 cardtap 事件', wxml.includes('bind:cardtap="onProShareTap"'));
  check('训练页点卡片跳详情页', /onProShareTap[\s\S]{0,400}?\/pages\/pro\/share\/index\?id=/.test(js));
  check('训练页不再有老的「入口卡」(已换成真卡片)', !wxml.includes('pro-entry-card'));

  // ── 「去看看」必须有可用的跳转处理(2026-12-13 修的 bug) ──
  const linkM = /<text[^>]*class="section-link"[^>]*>/.exec(wxml);
  check('训练页有「去看看」链接', !!linkM);
  check('「去看看」绑了事件(修复前是纯文字, 点不动)',
    !!linkM && /bindtap="onProEntryGo"/.test(linkM[0]), linkM ? linkM[0] : '');
  check('onProEntryGo 有真实跳转处理', /onProEntryGo[\s\S]{0,600}?wx\.reLaunch\(\{\s*url:\s*'\/pages\/activity\/index\?focus=pro'/.test(js));
  check('「去看看」跳的是活动页', /onProEntryGo[\s\S]{0,600}?\/pages\/activity\/index/.test(js));
  check('「去看看」带定位参数 focus=pro', /focus=pro/.test(js));

  // ── 活动页接住这个定位 ──
  check('活动页有达人推荐板块锚点', actWxml.includes('id="activity-pro-board"'));
  check('活动页读 focus 参数', /options\s*&&\s*options\.focus/.test(actJs));
  check('活动页会滚到锚点(pageScrollTo)', actJs.includes('pageScrollTo'));
  check('活动页的锚点就在达人推荐板块里', /id="activity-pro-board"[\s\S]{0,600}?ACTIVITY_BOARD_PRO/.test(actWxml));

  // ── i18n: 训练页区块文案走字典 ──
  const zh = read(path.join(MP, 'locales/zh.js')) || '';
  const en = read(path.join(MP, 'locales/en.js')) || '';
  check('训练页区块三态走 i18n',
    wxml.includes('PRO_HOME_LOADING') && wxml.includes('PRO_HOME_FAILED') && wxml.includes('PRO_HOME_EMPTY'));
  for (const k of ['PRO_HOME_LOADING', 'PRO_HOME_FAILED', 'PRO_HOME_EMPTY']) {
    check(`zh 有 ${k}`, new RegExp(`"${k}"\\s*:`).test(zh));
    check(`en 有 ${k}`, new RegExp(`"${k}"\\s*:`).test(en));
  }
  check('训练页 wxml 没有硬写中文卡片文案', !/达人推荐的训练分享|看看直接记进训练/.test(wxml));
}

// ────────────────────────────────────────────────
section('⑤ 训练分享详情页(v4): 视频播放器 + 达人行');
{
  const js = read(path.join(MP, 'pages/pro/share/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/pro/share/index.wxml')) || '';
  const wxss = read(path.join(MP, 'pages/pro/share/index.wxss')) || '';
  const code = stripComments(wxml);

  // ── 顶部播放器 ──
  check('详情页顶部是视频播放器', wxml.includes('sh-player') && wxml.includes('<video'));
  check('播放器用播放地址 + 封面兜底', wxml.includes('src="{{playUrl}}"') && wxml.includes('poster="{{share.coverUrl}}"'));
  check('播放器 16:9', /aspect-ratio:\s*16\s*\/\s*9/.test(wxss));
  check('播放器带播放键(封面占位上的 ▶)', wxml.includes('sp-play'));
  check('播放器有时长角标', wxml.includes('sp-dur') && wxml.includes('share.durationText'));
  check('时长角标放左上(真机 video 底部控制条会盖住右下)', /\.sp-dur\s*\{[^}]*left:\s*16rpx/.test(wxss));
  // 降级
  check('播不了 → 降级成封面占位', /wx:else class="sh-player-cover"/.test(wxml));
  check('播不了 → 显示「视频暂不可用」', wxml.includes('PRO_SHARE_VIDEO_UNAVAILABLE') && wxml.includes('sp-dead'));
  check('播不了 → 有 onVideoError 兜底', js.includes('onVideoError') && wxml.includes('binderror="onVideoError"'));
  check('播不了 → 不整页报错(其余内容照常)', wxml.includes('sh-head') && wxml.includes('acc-panel'));

  // ── 达人行 ──
  check('详情页头部有达人信息', wxml.includes('sh-who') && wxml.includes('curator.name'));
  check('达人行有头像', wxml.includes('sh-avatar') && wxml.includes('curator.avatarUrl'));
  check('达人行有平台徽标', wxml.includes('sh-plat') && wxml.includes('platformLabel'));
  check('达人行有粉丝数', wxml.includes('sh-meta') && wxml.includes('followerText'));
  check('达人行有时长(紧挨平台徽标, 不再是独立一列)',
    wxml.includes('sh-dur') && /\.sh-dur\s*\{[^}]*flex-shrink:\s*0/.test(wxss));
  check('详情页头部有主题', wxml.includes('sh-title') && wxml.includes('share.title'));

  // ── v4 删除项 ──
  check('v4: 删掉了「来源视频 / BV 号」块', !code.includes('sourceVideoId') && !code.includes('PRO_SHARE_SOURCE_VIDEO'));
  check('v4: 删掉了「N 支视频 · N 个动作 · N 个类别」概览 chip 行',
    !code.includes('sh-stat') && !code.includes('PRO_SHARE_GROUP_UNIT'));
  check('v4: 删掉了小标题下的解释句', !code.includes('PRO_SHARE_ACTIONS_SUB') && !code.includes('section-sub'));
  check('小标题本身保留', wxml.includes('section-title') && wxml.includes('PRO_SHARE_ACTIONS_TITLE'));

  // ── 类别折叠面板 ──
  check('详情页有类别面板', wxml.includes('acc-panel') && wxml.includes('acc-head'));
  check('面板头显示类别名', wxml.includes('acc-name') && wxml.includes('item.title'));
  check('面板头显示动作数量', wxml.includes('acc-n') && wxml.includes('item.itemCount'));
  check('面板头有展开箭头', wxml.includes('acc-caret'));
  check('面板可收起/展开(点面板头 toggle)', js.includes('onGroupTap') && wxml.includes('bindtap="onGroupTap"'));
  check('**默认只展开第一个**面板', /open:\s*idx\s*===\s*0/.test(js), js.match(/open:\s*[^,\n]*/) ? js.match(/open:\s*[^,\n]*/)[0] : '没找到');
  check('面板展开状态由 open 字段驱动', wxml.includes('item.open') && wxml.includes('wx:if="{{item.open}}"'));
}

// ────────────────────────────────────────────────
section('⑥ 动作行(v4): 两行 + 就地展开训练要点 + 无库内动作卡');
{
  const js = read(path.join(MP, 'pages/pro/share/index.js')) || '';
  const wxml = read(path.join(MP, 'pages/pro/share/index.wxml')) || '';
  const wxss = read(path.join(MP, 'pages/pro/share/index.wxss')) || '';
  const code = stripComments(wxml);

  // 第一行: 时间徽标 + 达人侧叫法 + 开始训练
  check('动作行第一行结构 .ar-l1', wxml.includes('ar-l1'));
  check('第一行有时间徽标', wxml.includes('ar-time') && wxml.includes('sourceTimeText'));
  check('时间点缺失时不显示徽标', wxml.includes('wx:if="{{it.sourceTimeText}}"'));
  check('第一行有达人侧叫法', wxml.includes('ar-title') && wxml.includes('it.title'));
  check('第一行右侧有「开始训练」', wxml.includes('ar-cta') && wxml.includes('PRO_SHARE_START'));

  // 第二行: 训练要点入口 / 未匹配提示
  check('动作行第二行结构 .ar-l2', wxml.includes('ar-l2'));
  check('第二行有「训练要点 ›」入口', wxml.includes('ar-more') && wxml.includes('PRO_SHARE_GUIDE_ENTRY'));
  check('第二行有展开箭头', wxml.includes('ar-caret'));
  check('未匹配 → 第二行左侧写「暂无匹配动作」',
    wxml.includes('ar-lib') && wxml.includes('PRO_SHARE_NO_MATCH') && wxml.includes('wx:if="{{!it.matched}}"'));

  // 就地展开
  check('点动作行就地展开(不跳页、不弹浮层)', js.includes('onItemTap') && wxml.includes('bindtap="onItemTap"'));
  check('展开区由 item.open 驱动', wxml.includes('wx:if="{{it.open}}"') && wxml.includes('ar-expand'));
  check('展开区只有要点正文, 没有多余的「达人的训练要点」标题',
    wxml.includes('ax-block')
    && !wxml.includes('PRO_SHARE_GUIDE_TITLE')
    // 精确匹配 class="ax-t"(不能用 includes('ax-t') —— 会被 .ax-text 子串误命中)
    && !wxml.includes('class="ax-t"'));
  check('要点取 item.reason 原文', wxml.includes('{{it.reason}}'));
  check('没有要点时显示「暂无训练要点」', wxml.includes('PRO_SHARE_NO_GUIDE') && wxml.includes('is-empty'));
  check('v4: 页面里没有弹浮层状态(sheetOpen / onSheetClose)', !js.includes('sheetOpen') && !js.includes('onSheetClose'));

  // v4: 展开区(及整页)不展示我们动作库的动作信息
  const libLeak = [
    ['中文名(nameZh)', /nameZh/],
    ['英文名(nameEn)', /nameEn/],
    ['库内动作卡(lib-card)', /lib-card/],
    ['主攻部位(bodyPartText)', /bodyPartText/],
    ['器械(equipText)', /equipText/],
    ['库内动作 id(matchedExerciseId)', /matchedExerciseId/],
    ['库内动作卡文案词条(PRO_SHARE_LIB_TITLE)', /PRO_SHARE_LIB_TITLE/],
  ];
  for (const [label, re] of libLeak) {
    check(`v4: 详情页界面不展示${label}`, !re.test(code));
  }
  check('v4: 数据层仍保留库内字段(供「开始训练」构造 preselectedExercise)',
    js.includes('matchedExerciseId') && js.includes('nameZh') && js.includes('exerciseType'));

  // 未匹配: 「开始训练」置灰但仍显示
  check('未匹配 → 「开始训练」仍显示', wxml.includes('ar-btn'));
  check('未匹配 → 「开始训练」置灰', wxml.includes('is-disabled') && wxss.includes('.ar-btn.is-disabled'));
  check('未匹配 → 点击提示「暂无匹配动作」', js.includes('PRO_SHARE_NO_MATCH') && js.includes('showToast'));

  // 开始训练 → 现有「添加动作」弹层(不新做页面)
  check('「开始训练」走 onStartTraining', js.includes('onStartTraining') && wxml.includes('catchtap="onStartTraining"'));
  check('「开始训练」用库内动作 id(matchedExerciseId)', js.includes('matchedExerciseId'));
  check('「开始训练」→ _openAddModal → ensureRunningSession',
    /onStartTraining[\s\S]*?_openAddModal/.test(js) && js.includes('ensureRunningSession'));
  check('「添加动作」弹层传的是 preselectedExercise 契约', js.includes('preselectedExercise'));
  check('弹层契约字段齐(id/name/name_zh/image_name/video_name/exercise_type)',
    ['id:', 'name:', 'name_zh:', 'image_name:', 'video_name:', 'exercise_type:'].every((k) => js.includes(k)));
}

// ────────────────────────────────────────────────
section('⑦ 文案: 无置信度 + 「暂无匹配动作」是弱化普通文字');
{
  const files = [
    'pages/pro/share/index.wxml',
    'pages/pro/share/index.wxss',
    'pages/pro/share/index.js',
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
section('⑧ 详情页自身无 fixed 浮层 + 胶囊审计清单同步');
{
  const wxss = read(path.join(MP, 'pages/pro/share/index.wxss')) || '';
  check('详情页样式里没有 position: fixed(不新造需要避让胶囊的浮层)',
    !/position\s*:\s*fixed/.test(stripComments(wxss)));

  // 本轮改动的详情页目录不得有 fixed 浮层
  // (pages/pro/board 的 .sheet-mask 是**既有**浮层, 已在胶囊审计清单登记, 不在此断言范围内)
  const fixedHits = [];
  for (const f of walk(path.join(MP, 'pages/pro/share'))) {
    if (!/\.(wxss|wxml|js)$/.test(f)) continue;
    const src = stripComments(read(f) || '');
    if (/position\s*:\s*fixed/.test(src)) fixedHits.push(path.relative(MP, f));
  }
  check('pages/pro/share/** 没有 position:fixed 浮层', fixedHits.length === 0, fixedHits.join(', '));

  // 胶囊审计: v4 删掉的浮层必须同步从清单与文档里移除
  const auditScript = read(path.join(ROOT, 'tools/check-capsule-safe.js')) || '';
  check('胶囊审计脚本里没有 pro-action-sheet 条目', !auditScript.includes('pro-action-sheet'));
  const auditDoc = read(path.join(ROOT, 'docs/capsule-overlay-audit-20261212.md')) || '';
  check('胶囊审计文档里没有「达人推荐动作弹框」条目',
    !auditDoc.includes('达人推荐动作弹框') && !auditDoc.includes('pro-action-sheet'));
  check('胶囊审计文档与脚本行数一致(由 check-capsule-safe 保证, 这里做提示性断言)',
    (auditDoc.match(/^\|.*\|$/gm) || []).length > 0);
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
  // v4 新词条
  check('v4: PRO_SHARE_VIDEO_UNAVAILABLE = 视频暂不可用', valOf(zh, 'PRO_SHARE_VIDEO_UNAVAILABLE') === '视频暂不可用', String(valOf(zh, 'PRO_SHARE_VIDEO_UNAVAILABLE')));
  check('v4: PRO_SHARE_VIDEO_UNAVAILABLE = Video unavailable', valOf(en, 'PRO_SHARE_VIDEO_UNAVAILABLE') === 'Video unavailable', String(valOf(en, 'PRO_SHARE_VIDEO_UNAVAILABLE')));
  check('v4: PRO_SHARE_NO_GUIDE = 暂无训练要点', valOf(zh, 'PRO_SHARE_NO_GUIDE') === '暂无训练要点', String(valOf(zh, 'PRO_SHARE_NO_GUIDE')));
  check('v4: PRO_SHARE_NO_GUIDE = No training notes yet', valOf(en, 'PRO_SHARE_NO_GUIDE') === 'No training notes yet', String(valOf(en, 'PRO_SHARE_NO_GUIDE')));
  check('v4: PRO_SHARE_GUIDE_ENTRY = 训练要点', valOf(zh, 'PRO_SHARE_GUIDE_ENTRY') === '训练要点', String(valOf(zh, 'PRO_SHARE_GUIDE_ENTRY')));
  check('v4: PRO_SHARE_PICKED = 拆出', valOf(zh, 'PRO_SHARE_PICKED') === '拆出', String(valOf(zh, 'PRO_SHARE_PICKED')));
  // v4 删掉的词条不许残留
  const removed = [
    'PRO_SHARE_GO', 'PRO_SHARE_GROUP_UNIT', 'PRO_SHARE_DURATION_UNIT', 'PRO_SHARE_SOURCE_VIDEO',
    'PRO_SHARE_ACTIONS_SUB', 'PRO_SHARE_NO_MATCH_HINT', 'PRO_SHARE_NO_MATCH_TIP',
    'PRO_SHARE_LIB_TITLE', 'PRO_SHARE_LIB_TIP', 'PRO_SHARE_VIDEO_COVER',
  ];
  for (const k of removed) {
    check(`v4: 词条 ${k} 已删除(zh/en 都没有)`, !zk.has(k) && !ek.has(k));
  }
  // 术语统一: 不再出现「牛人推荐」
  check('zh 里没有「牛人推荐」', !zh.includes('牛人推荐'));
  check('PRO_TITLE 已是「达人推荐」', valOf(zh, 'PRO_TITLE') === '达人推荐', String(valOf(zh, 'PRO_TITLE')));
  check('ACTIVITY_BOARD_PRO 已是「达人推荐」', valOf(zh, 'ACTIVITY_BOARD_PRO') === '达人推荐', String(valOf(zh, 'ACTIVITY_BOARD_PRO')));
}

// ────────────────────────────────────────────────
section('⑩ pages/pro/** 零下载调用(达人视频只在线播放)');
{
  const files = walk(path.join(MP, 'pages/pro')).filter((f) => /\.(js|wxml|json|wxss)$/.test(f));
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
})();
