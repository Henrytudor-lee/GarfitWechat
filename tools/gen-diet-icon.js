#!/usr/bin/env node
/**
 * 生成「饮食」tab 的两张图标 —— 一次性图标生成脚本
 *
 * 跑法:
 *   node tools/gen-diet-icon.js
 *
 * 产出:
 *   miniprogram/images/icons/diet.png        81×81 普通态 #52525b
 *   miniprogram/images/icons/diet-active.png 81×81 选中态 #ccf200
 *
 * 画法沿用 tools/gen-activity-icon.js(零依赖 PNG 编码 + SDF 抗锯齿),
 * 图形是「餐盘 + 叉 + 刀」:
 *   · 外圈餐盘(圆环)把包围盒撑到与其它 tab 图标同一档
 *   · 盘内左侧三齿叉, 右侧刀(实心刀身 + 手柄)
 *   · 小尺寸(44rpx ≈ 22px)下仍能一眼认出是"吃"
 *
 * 尺寸目标(其它图标实测):
 *   dumbbell 81×81 / library 73×67 / activity 75×73 / bar-chart 81×66 / user 77×81
 *   本图标包围盒约 75×75, 落在同档区间内。
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'miniprogram', 'images', 'icons');
const SIZE = 81;

const COLOR_NORMAL = [0x52, 0x52, 0x5b]; // #52525b
const COLOR_ACTIVE = [0xcc, 0xf2, 0x00]; // #ccf200

// ────────────────────────────────────────────────
// PNG 编码器(零依赖, 同 gen-activity-icon.js)
// ────────────────────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ────────────────────────────────────────────────
// SDF 基元
// ────────────────────────────────────────────────
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom === 0 ? 0 : clamp((pax * bax + pay * bay) / denom, 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdRoundRect(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

// ────────────────────────────────────────────────
// 图元定义(81×81 画布)
// ────────────────────────────────────────────────
const STROKE = 3.4;

// 餐盘外圈: 中心 (40.5, 40.5), 半径 34 → 外沿 ±37.4 → 包围盒 75×75
const PLATE = { cx: 40.5, cy: 40.5, r: 34 };

// 叉(左): 三根齿 + 横梁 + 手柄
const FORK_TINES = [
  [24, 16, 24, 34],
  [31, 16, 31, 34],
  [38, 16, 38, 34],
];
const FORK_BAR = [24, 34, 38, 34];
const FORK_HANDLE = [31, 34, 31, 63];

// 刀(右): 实心刀身(圆角矩形) + 手柄
const KNIFE_BLADE = { cx: 54, cy: 28, hx: 5.5, hy: 13, r: 4 };
const KNIFE_HANDLE = [54, 41, 54, 63];

/** 某个像素点的覆盖率 0~1 */
function coverage(px, py) {
  // 餐盘圆环
  const dPlate = Math.abs(Math.hypot(px - PLATE.cx, py - PLATE.cy) - PLATE.r) - STROKE;
  let cov = clamp(0.5 - dPlate, 0, 1);

  const segments = [...FORK_TINES, FORK_BAR, FORK_HANDLE, KNIFE_HANDLE];
  for (const [ax, ay, bx, by] of segments) {
    const d = sdSegment(px, py, ax, ay, bx, by) - STROKE;
    const c = clamp(0.5 - d, 0, 1);
    if (c > cov) cov = c;
  }

  // 实心刀身
  const dB = sdRoundRect(px, py, KNIFE_BLADE.cx, KNIFE_BLADE.cy, KNIFE_BLADE.hx, KNIFE_BLADE.hy, KNIFE_BLADE.r);
  const cB = clamp(0.5 - dB, 0, 1);
  if (cB > cov) cov = cB;

  return cov;
}

function renderIcon(rgb) {
  const rgba = Buffer.alloc(SIZE * SIZE * 4, 0);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const cov = coverage(x + 0.5, y + 0.5);
      if (cov <= 0) continue;
      const i = (y * SIZE + x) * 4;
      rgba[i] = rgb[0];
      rgba[i + 1] = rgb[1];
      rgba[i + 2] = rgb[2];
      rgba[i + 3] = Math.round(cov * 255);
    }
  }
  return rgba;
}

function writeIcon(name, rgb) {
  const png = encodePNG(SIZE, SIZE, renderIcon(rgb));
  const file = path.join(OUT_DIR, name);
  fs.writeFileSync(file, png);
  const hex = `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  console.log(`  ✓ ${path.relative(ROOT, file)}  ${SIZE}×${SIZE}  ${hex}  ${png.length} bytes`);
  return file;
}

console.log('生成「饮食」tab 图标(餐盘 + 叉 + 刀, 线性描边)');
console.log('='.repeat(56));
if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
writeIcon('diet.png', COLOR_NORMAL);
writeIcon('diet-active.png', COLOR_ACTIVE);
console.log('完成');
