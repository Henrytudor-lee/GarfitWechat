#!/usr/bin/env node
/**
 * 自检: 器械图标引用完整性 + 规格一致性
 *
 * 跑法:
 *   node tools/check-equipment-icons.js            # 离线自检(不联网)
 *   node tools/check-equipment-icons.js --server   # 额外做一次线上只读 HEAD 校验
 *
 * 断言:
 *   ① EQUIPMENT_LIST 两处各 28 条, 且条目完全一致
 *   ② EQUIP_ICON_MAP 两处各 28 条, 且条目完全一致
 *   ③ EQUIPMENT_LIST 与 EQUIP_ICON_MAP 按 id 一一对应
 *   ④ 28 个器械引用的图标名在本地 assets/equipment_icons/ 全部存在
 *   ⑤ 不存在占位名(A.png / H.png / ST.png / VP.png 之类)
 *   ⑥ 4 个新图标与现有基准图标规格一致(画布尺寸 / 位深 / 颜色类型 / 隔行)
 *   ⑦ 本地图标目录没有"没人引用"的孤儿文件(仓库 = 线上运行文件的源头)
 *
 * 背景:
 *   小程序运行时从服务器 <imgPrefix>/equipment_icons/ 加载图标, 仓库里不存
 *   运行文件。但仓库必须有一份**源文件**, 否则新图标无处可查、也没法自检。
 *   仓库存源文件(assets/equipment_icons/), 服务器存运行文件(上传后的同一批 PNG)。
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const ICON_DIR = path.join(ROOT, 'assets', 'equipment_icons');

const LIBRARY_JS = path.join(ROOT, 'miniprogram', 'pages', 'library', 'index.js');
const ADD_MODAL_JS = path.join(ROOT, 'miniprogram', 'components', 'add-exercise-modal', 'index.js');
const MAPS_JS = path.join(ROOT, 'miniprogram', 'utils', 'maps.js');

// 本次补的 4 个图标
const NEW_ICONS = ['assisted.png', 'hammer.png', 'stick.png', 'vibrate_plate.png'];

// 已知的占位名(线上没有对应文件的占位文件名)
const PLACEHOLDER_NAMES = ['A.png', 'H.png', 'ST.png', 'VP.png'];

const SERVER_BASE = 'https://gfit.l2ee.top/equipment_icons';

let failures = 0;
let checks = 0;

function ok(msg) {
  checks += 1;
  console.log(`  ✓ ${msg}`);
}

function fail(msg, detail) {
  checks += 1;
  failures += 1;
  console.log(`  ✗ ${msg}`);
  if (detail) console.log(`      ${detail}`);
}

function section(title) {
  console.log(`\n${title}`);
}

/**
 * 从 JS 源码里抠出 `const XXX = <literal>;` 的字面量并求值。
 * 不用 require() 是因为 pages/library 与 components/add-exercise-modal 在模块
 * 顶层就调 getApp(), 直接 require 会炸。
 */
function extractLiteral(file, name) {
  const src = fs.readFileSync(file, 'utf8');
  const marker = `const ${name} =`;
  const at = src.indexOf(marker);
  if (at === -1) throw new Error(`${path.relative(ROOT, file)} 里找不到 ${name}`);
  // 取 "=" 之后的第一个非空白字符, 决定这是数组字面量还是对象字面量
  let i = at + marker.length;
  while (i < src.length && /\s/.test(src[i])) i += 1;
  const open = src[i];
  if (open !== '[' && open !== '{') {
    throw new Error(`${name} 的字面量不是数组/对象, 实际是 "${src.slice(i, i + 20)}"`);
  }
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let end = -1;
  for (let k = i; k < src.length; k += 1) {
    const ch = src[k];
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) { end = k; break; }
    }
  }
  if (end === -1) throw new Error(`${name} 字面量没有闭合`);
  const literal = src.slice(i, end + 1);
  // eslint-disable-next-line no-new-func
  return new Function(`return ${literal};`)();
}

/**
 * 读 PNG 头: 宽 / 高 / 位深 / 颜色类型 / 隔行 */
function readPngHeader(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`${path.basename(file)} 不是合法 PNG`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
    interlace: buf[28],
    bytes: buf.length,
  };
}

/**
 * 最小 PNG 解码器(8-bit RGBA, filter 0~4) —— 只用来**取色**。
 *
 * ⚠️ 为什么自检脚本要多这一步:
 *   之前这 4 张新图的结构(尺寸/位深/CRC)全绿, 但画风跟另外 23 张完全不是一家
 *   —— 纯灰几何色块, 没有基准图标那层"亮面/暗面分区"的体积感,
 *   在 22~60rpx 的真实显示尺寸下几乎看不见 → 用户反馈"图标缺失"。
 *   光查 PNG 结构**抓不到**这种问题, 必须把像素解出来比对色板与墨迹占比。
 */
function decodePng(file) {
  const buf = fs.readFileSync(file);
  const zlib = require('zlib');
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'IHDR') {
      width = buf.readUInt32BE(pos + 8);
      height = buf.readUInt32BE(pos + 12);
    } else if (type === 'IDAT') {
      idat.push(buf.slice(pos + 8, pos + 8 + len));
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
  };
  let p = 0;
  for (let y = 0; y < height; y += 1) {
    const ft = raw[p];
    p += 1;
    const row = raw.slice(p, p + stride);
    p += stride;
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = (x >= bpp && y > 0) ? out[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (ft === 1) v += a;
      else if (ft === 2) v += b;
      else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) v += paeth(a, b, c);
      out[y * stride + x] = v & 255;
    }
  }
  return { width, height, data: out };
}

/** 取一个 PNG 的"实心像素"(alpha ≥ 200)集合 + 墨迹占比 + 包围盒 */
function analyzePixels(file) {
  const im = decodePng(file);
  const pts = [];
  let minX = im.width;
  let minY = im.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < im.height; y += 1) {
    for (let x = 0; x < im.width; x += 1) {
      const o = (y * im.width + x) * 4;
      if (im.data[o + 3] < 200) continue;
      pts.push([im.data[o], im.data[o + 1], im.data[o + 2]]);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return {
    pts,
    coverage: pts.length / (im.width * im.height),
    bbox: { w: maxX - minX + 1, h: maxY - minY + 1 },
  };
}

/** 两个 RGB 是否在容差内(抗锯齿过渡色不算"跑偏") */
function near(c1, c2, tol) {
  return Math.abs(c1[0] - c2[0]) <= tol
    && Math.abs(c1[1] - c2[1]) <= tol
    && Math.abs(c1[2] - c2[2]) <= tol;
}

/**
 * 校验 PNG 每个 chunk 的 CRC。
 *
 * 为什么必须查: 手写 PNG 编码器里, CRC 表的位移量写错(比如该右移 1 位却写成
 * 右移 8 位)会算出**错误的表**, 但表本身"看起来正常", 于是写出来的 PNG
 * CRC 全错。宽松解码器能照样显示, 严格解码器/部分渲染器直接拒收 ——
 * 这种问题肉眼很难发现, 只能靠逐 chunk 验 CRC 抓出来。
 */
function verifyPngCrc(file) {
  const buf = fs.readFileSync(file);
  const table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  const crc32 = (b) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i += 1) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  const bad = [];
  let pos = 8;
  let chunks = 0;
  while (pos < buf.length) {
    if (pos + 12 > buf.length) { bad.push('数据在 chunk 边界处被截断'); break; }
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const stored = buf.readUInt32BE(pos + 8 + len);
    const calc = crc32(buf.slice(pos + 4, pos + 8 + len));
    chunks += 1;
    if (stored !== calc) bad.push(type);
    pos += 12 + len;
    if (type === 'IEND') break;
  }
  return { chunks, bad };
}

// ────────────────────────────────────────────────
// ① 读出四处定义
// ────────────────────────────────────────────────
console.log('器械图标自检 — equipment_icons');
console.log('='.repeat(64));

const libList = extractLiteral(LIBRARY_JS, 'EQUIPMENT_LIST');
const libMap = extractLiteral(LIBRARY_JS, 'EQUIP_ICON_MAP');
const modalList = extractLiteral(ADD_MODAL_JS, 'EQUIPMENT_LIST');
const sharedMap = extractLiteral(MAPS_JS, 'EQUIP_ICON_MAP');

const EXPECTED_IDS = Array.from({ length: 28 }, (_, i) => i + 1);

section('① 四个映射定义的结构');

for (const [label, list] of [['library.EQUIPMENT_LIST', libList], ['add-modal.EQUIPMENT_LIST', modalList]]) {
  if (list.length === 28) ok(`${label} 共 28 条`);
  else fail(`${label} 条目数应为 28, 实际 ${list.length}`);
}

for (const [label, map] of [['library.EQUIP_ICON_MAP', libMap], ['utils/maps.EQUIP_ICON_MAP', sharedMap]]) {
  const keys = Object.keys(map);
  if (keys.length === 28) ok(`${label} 共 28 条`);
  else fail(`${label} 条目数应为 28, 实际 ${keys.length}`);
  const ids = keys.map(Number).sort((a, b) => a - b);
  const missing = EXPECTED_IDS.filter((id) => !ids.includes(id));
  if (missing.length === 0) ok(`${label} 覆盖 id 1~28`);
  else fail(`${label} 缺 id: ${missing.join(', ')}`);
}

// ────────────────────────────────────────────────
// ② 两处列表一致
// ────────────────────────────────────────────────
section('② 两处 EQUIPMENT_LIST / EQUIP_ICON_MAP 是否一致');

const libListById = new Map(libList.map((e) => [e.id, e.icon]));
const modalListById = new Map(modalList.map((e) => [e.id, e.icon]));

let listDiff = [];
for (const id of EXPECTED_IDS) {
  const a = libListById.get(id);
  const b = modalListById.get(id);
  if (a !== b) listDiff.push(`id=${id}: library=${a} vs add-modal=${b}`);
}
if (listDiff.length === 0) ok('两处 EQUIPMENT_LIST 的 28 个图标名完全一致');
else fail('两处 EQUIPMENT_LIST 不一致', listDiff.join('\n      '));

let mapDiff = [];
for (const id of EXPECTED_IDS) {
  const a = libMap[String(id)];
  const b = sharedMap[String(id)];
  if (a !== b) mapDiff.push(`id=${id}: library=${a} vs utils/maps=${b}`);
}
if (mapDiff.length === 0) ok('两处 EQUIP_ICON_MAP 完全一致');
else fail('两处 EQUIP_ICON_MAP 不一致', mapDiff.join('\n      '));

// ────────────────────────────────────────────────
// ③ 列表 ↔ 映射 一一对应
// ────────────────────────────────────────────────
section('③ EQUIPMENT_LIST ↔ EQUIP_ICON_MAP 一一对应');

let pairDiff = [];
for (const id of EXPECTED_IDS) {
  const fromList = libListById.get(id);
  const fromMap = libMap[String(id)];
  if (fromList !== fromMap) pairDiff.push(`id=${id}: list=${fromList} vs map=${fromMap}`);
}
if (pairDiff.length === 0) ok('28 个 id 的 list.icon 与 map[id] 全部相同');
else fail('list 与 map 不一致', pairDiff.join('\n      '));

// ────────────────────────────────────────────────
// ④ 占位名
// ────────────────────────────────────────────────
section('④ 占位文件名');

const allNames = [...new Set([
  ...libList.map((e) => e.icon),
  ...modalList.map((e) => e.icon),
  ...Object.values(libMap),
  ...Object.values(sharedMap),
])];

const placeholders = allNames.filter((n) => PLACEHOLDER_NAMES.includes(n));
if (placeholders.length === 0) ok(`无占位名(${PLACEHOLDER_NAMES.join(' / ')})`);
else fail(`仍存在占位名: ${placeholders.join(', ')}`);

// 兜底: 图标名必须是 snake_case 英文文件名, 不允许出现纯大写缩写
const weird = allNames.filter((n) => !/^[a-z][a-z0-9_]*\.png$/.test(n));
if (weird.length === 0) ok('全部图标名均为 snake_case 英文文件名');
else fail(`图标名格式异常: ${weird.join(', ')}`);

// ────────────────────────────────────────────────
// ⑤ 本地文件齐全
// ────────────────────────────────────────────────
section('⑤ 本地源文件齐全 (assets/equipment_icons/)');

if (!fs.existsSync(ICON_DIR)) {
  fail(`图标目录不存在: ${path.relative(ROOT, ICON_DIR)}`);
} else {
  const missing = allNames.filter((n) => !fs.existsSync(path.join(ICON_DIR, n)));
  if (missing.length === 0) ok(`${allNames.length} 个被引用的图标在本地全部存在`);
  else fail(`本地缺少: ${missing.join(', ')}`);

  // 跳过 macOS/exFAT 的 AppleDouble 伴生文件(._foo.png), 它们不是图标
  const onDisk = fs.readdirSync(ICON_DIR).filter((f) => f.endsWith('.png') && !f.startsWith('._'));
  const appleDouble = fs.readdirSync(ICON_DIR).filter((f) => f.startsWith('._'));
  if (appleDouble.length > 0) {
    console.log(`  (跳过 ${appleDouble.length} 个 AppleDouble 伴生文件 ._*)`);
  }
  const orphans = onDisk.filter((f) => !allNames.includes(f));
  if (orphans.length === 0) ok(`本地没有没人引用的孤儿文件(${onDisk.length} 个 PNG)`);
  else fail(`本地有孤儿文件: ${orphans.join(', ')}`);

  // ⑥ 规格一致性
  section('⑥ 图标规格一致性 (画布 / 位深 / 颜色类型 / 隔行)');

  const headers = new Map();
  for (const name of onDisk) {
    try {
      headers.set(name, readPngHeader(path.join(ICON_DIR, name)));
    } catch (e) {
      fail(`${name} 读取失败: ${e.message}`);
    }
  }

  const baselines = onDisk.filter((n) => !NEW_ICONS.includes(n));
  const baseHeights = [...new Set(baselines.map((n) => headers.get(n).height))];
  const baseWidths = [...new Set(baselines.map((n) => headers.get(n).width))].sort((a, b) => a - b);
  const dominantWidth = baseWidths[baseWidths.length - 1];
  ok(`基准图标: ${baselines.length} 个, 高度 ${baseHeights.join('/')}, 宽度 ${baseWidths.join('/')}(主流 ${dominantWidth})`);

  for (const name of NEW_ICONS) {
    const h = headers.get(name);
    if (!h) { fail(`${name} 不存在`); continue; }
    if (h.width === dominantWidth && h.height === baseHeights[0]) {
      ok(`${name}  ${h.width}×${h.height}  与基准一致`);
    } else {
      fail(`${name} 尺寸 ${h.width}×${h.height} 与基准 ${dominantWidth}×${baseHeights[0]} 不一致`);
    }
    if (h.bitDepth === 8 && h.colorType === 6 && h.interlace === 0) {
      ok(`${name}  8-bit RGBA, non-interlaced`);
    } else {
      fail(`${name} 格式不符: bitDepth=${h.bitDepth} colorType=${h.colorType} interlace=${h.interlace}`);
    }
  }

  // 基准图标本身的格式也要一致(防止有人手滑换了个 RGB 的进来)
  const badFormat = [...headers.entries()].filter(([, h]) =>
    h.bitDepth !== 8 || h.colorType !== 6 || h.interlace !== 0);
  if (badFormat.length === 0) ok('全部 27 个图标都是 8-bit RGBA, non-interlaced');
  else fail(`格式不符: ${badFormat.map(([n]) => n).join(', ')}`);

  // 逐 chunk 验 PNG CRC —— 抓"手写编码器算错 CRC 表"这类隐蔽问题
  const crcBad = [];
  for (const name of onDisk) {
    const { chunks, bad } = verifyPngCrc(path.join(ICON_DIR, name));
    if (bad.length > 0) crcBad.push(`${name}(${bad.join('/')})`);
  }
  if (crcBad.length === 0) ok(`全部 ${onDisk.length} 个图标的 PNG chunk CRC 校验通过`);
  else fail('PNG CRC 校验失败: ' + crcBad.join(', '));

  // ────────────────────────────────────────────────
  // ⑦ 风格一致性(色板 + 墨迹占比 + 包围盒)
  // ────────────────────────────────────────────────
  //   这一节是 2026-12-18 补的: 之前 4 张新图的结构全绿却画风跑偏,
  //   结构检查抓不到, 只能靠"把像素解出来跟基准比"。
  //   判据(全部按基准 23 张实测值卡):
  //     · 颜色: 新图的主要颜色必须落在基准色板里(容差 24/通道, 抗锯齿过渡色不算)
  //     · 墨迹占比: 与基准区间重叠(基准 11.3%~35.3%)
  //     · 包围盒: 宽高都要在基准区间内(基准 宽 71~179 / 高 76~168)
  section('⑦ 风格一致性: 色板 / 墨迹占比 / 包围盒 (跟基准 23 张比)');
  {
    const baseNames = onDisk.filter((n) => !NEW_ICONS.includes(n));
    const basePalette = new Map();          // 量化色 → 出现次数
    const baseCoverages = [];
    const baseBoxW = [];
    const baseBoxH = [];
    for (const name of baseNames) {
      const a = analyzePixels(path.join(ICON_DIR, name));
      baseCoverages.push(a.coverage);
      baseBoxW.push(a.bbox.w);
      baseBoxH.push(a.bbox.h);
      for (const c of a.pts) {
        const key = `${c[0] >> 4},${c[1] >> 4},${c[2] >> 4}`;
        basePalette.set(key, (basePalette.get(key) || 0) + 1);
      }
    }
    const covMin = Math.min(...baseCoverages);
    const covMax = Math.max(...baseCoverages);
    const wMin = Math.min(...baseBoxW);
    const wMax = Math.max(...baseBoxW);
    const hMin = Math.min(...baseBoxH);
    const hMax = Math.max(...baseBoxH);
    ok(`基准实测: 墨迹占比 ${(covMin * 100).toFixed(1)}%~${(covMax * 100).toFixed(1)}%, `
      + `包围盒 宽 ${wMin}~${wMax} / 高 ${hMin}~${hMax}`);

    // 基准色板(量化到 16 级一档, 再按容差匹配)
    const paletteList = [...basePalette.keys()].map((k) => k.split(',').map((v) => Number(v) * 16 + 8));

    for (const name of NEW_ICONS) {
      const a = analyzePixels(path.join(ICON_DIR, name));
      // ① 颜色命中率
      let off = 0;
      for (const c of a.pts) {
        const hit = paletteList.some((p) => near(c, p, 24));
        if (!hit) off += 1;
      }
      const offRate = a.pts.length ? off / a.pts.length : 1;
      if (offRate <= 0.12) {
        ok(`${name}  色板命中 ${((1 - offRate) * 100).toFixed(1)}%(基准色板内)`);
      } else {
        fail(`${name}  有 ${(offRate * 100).toFixed(1)}% 的像素不在基准色板里`,
          '新图标用了基准里没有的颜色 → 画风跟另外 23 张不是一家');
      }
      // ② 墨迹占比
      if (a.coverage >= covMin * 0.85 && a.coverage <= covMax * 1.15) {
        ok(`${name}  墨迹占比 ${(a.coverage * 100).toFixed(1)}% 与基准同量级`);
      } else {
        fail(`${name}  墨迹占比 ${(a.coverage * 100).toFixed(1)}% 偏离基准区间 `
          + `${(covMin * 100).toFixed(1)}%~${(covMax * 100).toFixed(1)}%`);
      }
      // ③ 包围盒
      if (a.bbox.w >= wMin && a.bbox.w <= wMax && a.bbox.h >= hMin && a.bbox.h <= hMax) {
        ok(`${name}  包围盒 ${a.bbox.w}×${a.bbox.h} 在基准区间内`);
      } else {
        fail(`${name}  包围盒 ${a.bbox.w}×${a.bbox.h} 超出基准区间 `
          + `宽 ${wMin}~${wMax} / 高 ${hMin}~${hMax}`);
      }
    }
  }
}

// ────────────────────────────────────────────────
// ⑧ 线上只读校验(可选)
// ────────────────────────────────────────────────
async function runServerCheck(allNames) {
  section('⑧ 线上只读 HEAD 校验 (gfit.l2ee.top)');

  const head = (name) => new Promise((resolve) => {
    const req = https.request(`${SERVER_BASE}/${name}`, { method: 'HEAD', timeout: 15000 }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
    req.end();
  });

  const results = [];
  for (const name of allNames) {
    // eslint-disable-next-line no-await-in-loop
    const status = await head(name);
    results.push([name, status]);
  }
  const missing = results.filter(([, s]) => s !== 200);
  if (missing.length === 0) ok(`线上 ${results.length} 个图标全部 200`);
  else {
    console.log(`      线上缺失/异常 ${missing.length} 个:`);
    for (const [n, s] of missing) console.log(`        ${n}  → HTTP ${s || '连接失败'}`);
    console.log('      ↑ 这正是本任务要上传的部分');
  }
}

function summary() {
  console.log(`\n${'='.repeat(64)}`);
  if (failures === 0) {
    console.log(`✅ 全绿: ${checks} 项断言全部通过`);
    process.exit(0);
  }
  console.log(`❌ ${failures}/${checks} 项断言失败`);
  process.exit(1);
}

if (process.argv.includes('--server')) {
  runServerCheck(allNames).then(summary, (e) => {
    fail('线上校验异常', e.message);
    summary();
  });
} else {
  summary();
}
