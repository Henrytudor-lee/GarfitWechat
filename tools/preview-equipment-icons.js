#!/usr/bin/env node
/**
 * QA 预览: 把 27 个器械图标(23 个线上基准 + 4 个新补的)拼成对比图,
 * 用来肉眼确认新图标的**视觉语言**和邻居一致 —— 既看 1:1 原尺寸,
 * 也看页面里 3 个真实显示尺寸(.equip-icon 60rpx / .card-equip-icon 40rpx / .chip-icon 22rpx)。
 *
 * 跑法: node tools/preview-equipment-icons.js
 *
 * 产出(/tmp 下, 不入库):
 *   /tmp/eq-icon-qa/equipment-icons-compare.png   原尺寸(193px)网格, 新图标高亮
 *   /tmp/eq-icon-qa/equipment-icons-sizes.png     30px / 20px / 11px 三档真实显示尺寸
 *
 * 配色跟小程序暗色主题靠拢(背景 #14161a), 新图标那 4 个格子描一圈橙色边框,
 * 方便一眼找到。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const ICONS = path.join(ROOT, 'assets', 'equipment_icons');
const OUT_DIR = '/tmp/eq-icon-qa';

const BG = [0x14, 0x16, 0x1a];
const CARD = [0x1e, 0x21, 0x27];
const MARK = [0xf4, 0x75, 0x32]; // 橙色 —— 新图标描边

/** 27 个器械图标(顺序 = EQUIPMENT_LIST 的 id 顺序) */
const LIST = [
  ['assisted.png', 'Assisted 辅助', true],
  ['band.png', 'Band 弹力带', false],
  ['barbell.png', 'Barbell 杠铃', false],
  ['battling_rope.png', 'Battling Rope 战绳', false],
  ['bodyweight.png', 'Body weight 自重', false],
  ['bosu_ball.png', 'Bosu ball', false],
  ['cable.png', 'Cable 钢索', false],
  ['dumbell.png', 'Dumbbell 哑铃', false],
  ['ez_barbell.png', 'EZ Barbell', false],
  ['hammer.png', 'Hammer 锤式', true],
  ['kettlebell.png', 'Kettlebell 壶铃', false],
  ['leverage_machine.png', 'Leverage machine', false],
  ['medicine_ball.png', 'Medicine Ball 药球', false],
  ['power_sled.png', 'Power Sled 动力雪橇', false],
  ['resistance_band.png', 'Resistance Band 阻力带', false],
  ['roll.png', 'Roll 滚轮', false],
  ['rollball.png', 'Rollball 滚球', false],
  ['rope.png', 'Rope 绳索', false],
  ['sled_machine.png', 'Sled machine 雪橇机', false],
  ['smith_machine.png', 'Smith machine 史密斯机', false],
  ['stability_ball.png', 'Stability ball 稳定球', false],
  ['stick.png', 'Stick 短棍', true],
  ['suspension.png', 'Suspension 悬吊', false],
  ['trap_bar.png', 'Trap bar', false],
  ['vibrate_plate.png', 'Vibrate Plate 震动板', true],
  ['weighted.png', 'Weighted 负重', false],
  ['wheel_roller.png', 'Wheel roller 轮滑滚筒', false],
];

/** 最小 PNG 解码器(支持 filter 0~4) */
function decodePNG(file) {
  const d = fs.readFileSync(file);
  let pos = 8;
  let w = 0;
  let h = 0;
  let colorType = 6;
  let bitDepth = 8;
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
  if (bitDepth !== 8) throw new Error(`${file}: 只支持 8bit`);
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

function scale(img, size) {
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const sx = Math.min(img.w - 1, Math.floor(((x + 0.5) / size) * img.w));
      const sy = Math.min(img.h - 1, Math.floor(((y + 0.5) / size) * img.h));
      const i = (sy * img.w + sx) * img.channels;
      const o = (y * size + x) * 4;
      out[o] = img.data[i];
      out[o + 1] = img.data[i + 1];
      out[o + 2] = img.data[i + 2];
      out[o + 3] = img.channels === 4 ? img.data[i + 3] : 255;
    }
  }
  return { w: size, h: size, channels: 4, data: out };
}

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    // 每轮右移 1 位、跑 8 轮(与 tools/gen-activity-icon.js 同款)。
    // ⚠️ 别写成 ">>> 8": 逻辑右移会丢高位, CRC 表会算错, PNG 校验全挂。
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
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
  return Buffer.concat([len, Buffer.from(type, 'ascii'), data, crc]);
}
function encodePNG(w, h, rgba) {
  const stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeCanvas(w, h, bg) {
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = 255;
  }
  return { w, h, data };
}

function fillRect(cv, x0, y0, w, h, c) {
  for (let y = Math.max(0, y0); y < Math.min(cv.h, y0 + h); y += 1) {
    for (let x = Math.max(0, x0); x < Math.min(cv.w, x0 + w); x += 1) {
      const i = (y * cv.w + x) * 4;
      cv.data[i] = c[0]; cv.data[i + 1] = c[1]; cv.data[i + 2] = c[2]; cv.data[i + 3] = 255;
    }
  }
}

function strokeRect(cv, x0, y0, w, h, c, t = 2) {
  fillRect(cv, x0, y0, w, t, c);
  fillRect(cv, x0, y0 + h - t, w, t, c);
  fillRect(cv, x0, y0, t, h, c);
  fillRect(cv, x0 + w - t, y0, t, h, c);
}

/** 把 src(带 alpha)贴到 dst 上 */
function blit(dst, src, dx, dy) {
  for (let y = 0; y < src.h; y += 1) {
    for (let x = 0; x < src.w; x += 1) {
      const si = (y * src.w + x) * 4;
      const a = src.data[si + 3];
      if (a === 0) continue;
      const di = ((dy + y) * dst.w + (dx + x)) * 4;
      for (let c = 0; c < 3; c += 1) {
        dst.data[di + c] = Math.round((src.data[si + c] * a + dst.data[di + c] * (255 - a)) / 255);
      }
      dst.data[di + 3] = 255;
    }
  }
}

/** 原尺寸网格 */
function buildCompare() {
  const COLS = 7;
  const CELL = 210;
  const GAP = 10;
  const W = COLS * CELL + GAP * (COLS + 1);
  const H = Math.ceil(LIST.length / COLS) * CELL + GAP * (Math.ceil(LIST.length / COLS) + 1);
  const cv = makeCanvas(W, H, BG);

  LIST.forEach(([file, , isNew], i) => {
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    const x = GAP + c * (CELL + GAP);
    const y = GAP + r * (CELL + GAP);
    fillRect(cv, x, y, CELL, CELL, CARD);
    const img = decodePNG(path.join(ICONS, file));
    blit(cv, img, x + Math.floor((CELL - img.w) / 2), y + Math.floor((CELL - img.h) / 2));
    if (isNew) strokeRect(cv, x, y, CELL, CELL, MARK, 3);
  });

  const out = path.join(OUT_DIR, 'equipment-icons-compare.png');
  fs.writeFileSync(out, encodePNG(W, H, cv.data));
  console.log(`  ✓ ${out}  ${W}×${H}`);
}

/** 三档真实显示尺寸: 每档一条横排, 27 个图标从左到右 */
function buildSizes() {
  const SIZES = [30, 20, 11]; // 60rpx / 40rpx / 22rpx (375pt 宽屏下 1rpx = 0.5px)
  const LABELS = ['60rpx (.equip-icon) 30px', '40rpx (.card-equip-icon) 20px', '22rpx (.chip-icon) 11px'];
  const ROW = 46;
  const GAP = 10;
  const STEP = 38; // 每个格子占的横向步进
  const W = GAP + LIST.length * STEP + GAP;
  const H = SIZES.length * ROW + GAP * (SIZES.length + 1);
  const cv = makeCanvas(W, H, BG);

  SIZES.forEach((size, r) => {
    const y = GAP + r * (ROW + GAP);
    LIST.forEach(([file, , isNew], i) => {
      const x = GAP + i * STEP;
      const iy = y + Math.floor((ROW - size) / 2);
      const img = scale(decodePNG(path.join(ICONS, file)), size);
      blit(cv, img, x, iy);
      if (isNew) strokeRect(cv, x - 3, iy - 3, size + 6, size + 6, MARK, 1);
    });
    console.log(`  · ${LABELS[r]}`);
  });

  const out = path.join(OUT_DIR, 'equipment-icons-sizes.png');
  fs.writeFileSync(out, encodePNG(W, H, cv.data));
  console.log(`  ✓ ${out}  ${W}×${H}`);
}

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
console.log('器械图标 QA 预览');
console.log('='.repeat(48));
buildCompare();
buildSizes();
console.log('完成');
