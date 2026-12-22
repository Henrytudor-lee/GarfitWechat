#!/usr/bin/env node
/**
 * tabbar 图标尺寸体检 —— 量「非透明像素包围盒」
 *
 * 跑法:
 *   node tools/measure-tab-icons.js
 *
 * 为什么要有这个工具:
 *   tab 图标在 81×81 画布里画多大, 肉眼在小屏上很难判断 —— 图形缩在中间一眼看着"偏小偏细",
 *   但到底差多少必须有数字。所以这里把每张图标的
 *     · 包围盒宽 / 高(非透明像素, alpha>0)
 *     · 包围盒占画布比例(w/81, h/81)
 *     · 实心核包围盒(alpha≥128, 抗锯齿毛边不算)
 *     · 墨量(sum(alpha/255), 即"视觉重量"的近似)
 *   全部算出来, 让新图标有明确的**对齐目标**, 而不是凭感觉画。
 *
 * 同时被 tools/check-activity-tab.js 复用(它要断言活动图标的包围盒与其它图标同档)。
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const ICONS = path.join(ROOT, 'miniprogram', 'images', 'icons');

/** 最小 PNG 解码器(支持 filter 0~4 / 8bit / RGB 或 RGBA) */
function decodePNG(file) {
  const d = fs.readFileSync(file);
  if (d.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error(`${path.basename(file)}: 不是 PNG(签名不对)`);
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
  if (bitDepth !== 8) throw new Error(`${path.basename(file)}: 只支持 8bit, 实际 ${bitDepth}`);
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 1;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const out = Buffer.alloc(h * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : pc;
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

/**
 * 量一张图标的非透明像素分布
 * @returns {{
 *   w:number,h:number,
 *   bbox:{x:number,y:number,w:number,h:number},
 *   core:{x:number,y:number,w:number,h:number},
 *   ink:number, opaque:number,
 *   ratioW:number, ratioH:number, coreRatioW:number, coreRatioH:number
 * }}
 */
function measureIcon(file) {
  const img = decodePNG(file);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let cMinX = Infinity;
  let cMinY = Infinity;
  let cMaxX = -Infinity;
  let cMaxY = -Infinity;
  let ink = 0;
  let opaque = 0;
  for (let y = 0; y < img.h; y += 1) {
    for (let x = 0; x < img.w; x += 1) {
      const o = (y * img.w + x) * img.channels;
      const a = img.channels === 4 ? img.data[o + 3] : 255;
      if (a === 0) continue;
      opaque += 1;
      ink += a / 255;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (a >= 128) {
        if (x < cMinX) cMinX = x;
        if (x > cMaxX) cMaxX = x;
        if (y < cMinY) cMinY = y;
        if (y > cMaxY) cMaxY = y;
      }
    }
  }
  const empty = { x: 0, y: 0, w: 0, h: 0 };
  const bbox = maxX < 0 ? empty : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  const core = cMaxX < 0 ? empty : { x: cMinX, y: cMinY, w: cMaxX - cMinX + 1, h: cMaxY - cMinY + 1 };
  return {
    w: img.w,
    h: img.h,
    bbox,
    core,
    ink: Math.round(ink),
    opaque,
    ratioW: +(bbox.w / img.w).toFixed(3),
    ratioH: +(bbox.h / img.h).toFixed(3),
    coreRatioW: +(core.w / img.w).toFixed(3),
    coreRatioH: +(core.h / img.h).toFixed(3),
  };
}

/** tabbar 五张图标(普通态) */
const TAB_ICONS = ['dumbbell.png', 'library.png', 'bar-chart.png', 'user.png', 'activity.png', 'diet.png'];

if (require.main === module) {
  const files = process.argv.slice(2).length ? process.argv.slice(2) : TAB_ICONS;
  console.log('tabbar 图标包围盒体检(81×81 画布)');
  console.log('='.repeat(92));
  console.log(
    '图标'.padEnd(18) + '包围盒(w×h)'.padEnd(16) + '占画布'.padEnd(14) +
    '实心核(w×h)'.padEnd(16) + '占画布'.padEnd(14) + '墨量',
  );
  console.log('-'.repeat(92));
  for (const f of files) {
    const p = path.join(ICONS, f);
    if (!fs.existsSync(p)) {
      console.log(`${f.padEnd(18)} —  文件不存在`);
      continue;
    }
    const m = measureIcon(p);
    console.log(
      f.padEnd(18) +
      `${m.bbox.w}×${m.bbox.h}`.padEnd(16) +
      `${m.ratioW} / ${m.ratioH}`.padEnd(14) +
      `${m.core.w}×${m.core.h}`.padEnd(16) +
      `${m.coreRatioW} / ${m.coreRatioH}`.padEnd(14) +
      String(m.ink),
    );
  }
  console.log('-'.repeat(92));
  console.log('说明: 包围盒=alpha>0 的像素范围; 实心核=alpha>=128(剔除抗锯齿毛边); 墨量=sum(alpha/255)');
}

module.exports = { decodePNG, measureIcon, ICONS, TAB_ICONS };
