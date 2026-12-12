#!/usr/bin/env node
/**
 * 生成缺失的 4 个器械图标 —— 与线上 equipment_icons 同一视觉语言的补图脚本
 *
 * 跑法:
 *   node tools/gen-equipment-icons.js            # 生成到 assets/equipment_icons/
 *   node tools/gen-equipment-icons.js --copy-baseline   # 同时把线上基准图拉下来存档
 *
 * 产出:
 *   assets/equipment_icons/assisted.png         193×193  辅助
 *   assets/equipment_icons/hammer.png           193×193  锤式
 *   assets/equipment_icons/stick.png            193×193  短棍
 *   assets/equipment_icons/vibrate_plate.png    193×193  震动板
 *
 * ── 为什么脚本生成而不是抓外部素材 ──────────────────────────────
 * 线上 23 张基准图标是同一套「3D 扁平器械插画」风格: 透明底、纯色块 +
 * 轻渐变塑形、同一套固定色板、193×193 画布。外部素材(尤其图标站上的
 * 同款图包)授权不明确, 且很难保证色板/线宽/留白完全对齐。脚本生成
 * 可以**逐像素对齐已实测的规格**, 且零依赖、可复现。
 *
 * ── 实测基准(2026-12-12, 取自 https://gfit.l2ee.top/equipment_icons/) ──
 *   画布      : 193×193 (23 张里 19 张 193 宽, 4 张 192 宽; 新图统一 193)
 *   格式      : PNG 8-bit/color RGBA, non-interlaced, 透明底(无底色)
 *   墨迹占比  : 11.3% ~ 35.3% (新图目标 14% ~ 26%)
 *   墨迹包围盒: 宽 71~179, 高 76~168, 视觉中心居中
 *   描边      : 无独立描边层 —— 形体靠"亮面/暗面"两个色块分区塑形
 *   阴影      : 无投影(物体悬浮在透明底上)
 *   页面显示  : .equip-icon 60rpx / .card-equip-icon 40rpx / .chip-icon 22rpx
 *
 * ── 色板(直接从基准图标像素统计里取的精确值) ──────────────────
 *   蓝   #86BEDF #6EB1D9 #9ACAE3      (器械主体)
 *   深蓝 #323544 #4B515D              (暗面/底座)
 *   近黑 #131719 #20262B #2B333B      (配重/坐垫/握把)
 *   灰   #373F43 #495458              (握把/细杆)
 *   银   #DEDDDA #C4C4C4 #BFBFBF #A1A1A1  (金属管/框架)
 *   橙   #F47532 #F7974B              (点缀)
 *   红   #F16461   白 #FFFFFF
 *
 * ── 画法 ──────────────────────────────────────────────────────
 * 跟 tools/gen-activity-icon.js 同源: 手写 PNG 编码器(只用 Node 内置 zlib)
 * + 有符号距离场(SDF)算覆盖率做抗锯齿。多一个能力: 形体内可按 y 做
 * 双色线性渐变(基准图里的球体/配重盘就是这样塑形的)。
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'assets', 'equipment_icons');
const BASELINE_DIR = path.join(ROOT, 'assets', 'equipment_icons', '_baseline');

const SIZE = 193;

// ────────────────────────────────────────────────
// 色板
// ────────────────────────────────────────────────
const C = {
  BLUE: [134, 190, 223],   // #86BEDF
  BLUE_MID: [110, 177, 217], // #6EB1D9
  BLUE_LT: [154, 202, 227],  // #9ACAE3
  NAVY: [50, 53, 68],     // #323544
  NAVY_LT: [75, 81, 93],  // #4B515D
  INK: [19, 23, 25],      // #131719
  INK2: [32, 38, 43],     // #20262B
  SLATE: [43, 51, 59],    // #2B333B
  GRAY_DK: [55, 63, 67],  // #373F43
  GRAY_MID: [73, 84, 88], // #495458
  SILVER: [191, 191, 191], // #BFBFBF
  SILVER_LT: [222, 221, 218], // #DEDDDA
  SILVER_MD: [196, 196, 196], // #C4C4C4
  SILVER_DK: [161, 161, 161], // #A1A1A1
  WHITE: [255, 255, 255],
  ORANGE: [244, 117, 50],  // #F47532
  ORANGE_LT: [247, 151, 75], // #F7974B
};

// ────────────────────────────────────────────────
// PNG 编码器(零依赖, 与 gen-activity-icon.js 同款)
// ────────────────────────────────────────────────
// CRC 表的写法照抄 tools/gen-activity-icon.js: 每轮右移 **1** 位、跑 8 轮。
// ⚠️ 别改成 ">>> 8": 那会走逻辑右移, 高位被丢掉, 表收敛到错误值
//    (table[1] 会变成 0x000edb883 而不是 0x77073096), 写出来的 PNG **CRC 全错**。
//    多数解码器能容忍, 但严格解码器/部分渲染器会直接拒收。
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

/** rgba: Buffer(w*h*4) → PNG Buffer(RGBA8, filter 0) */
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
// SDF 图元
// ────────────────────────────────────────────────
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 点到线段的距离 */
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom === 0 ? 0 : clamp((pax * bax + pay * bay) / denom, 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/** 点到圆角矩形的有符号距离(内部为负) */
function sdRoundRect(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

/** 椭圆(近似) */
function sdEllipse(px, py, cx, cy, rx, ry) {
  const dx = (px - cx) / rx;
  const dy = (py - cy) / ry;
  const k = Math.hypot(dx, dy);
  return (k - 1) * Math.min(rx, ry);
}

/**
 * 形状 = { sd(px,py), x0, y0, x1, y1 }  —— 有符号距离 + 包围盒(像素扫描用)
 */
function shapeRect(cx, cy, hx, hy, r) {
  const rr = Math.min(r, hx, hy);
  return {
    x0: Math.floor(cx - hx - 2), y0: Math.floor(cy - hy - 2),
    x1: Math.ceil(cx + hx + 2), y1: Math.ceil(cy + hy + 2),
    sd: (px, py) => sdRoundRect(px, py, cx, cy, hx, hy, rr),
  };
}

/** 旋转矩形(绕自身中心) */
function shapeRotRect(cx, cy, hx, hy, r, angle) {
  const ca = Math.cos(-angle);
  const sa = Math.sin(-angle);
  const rr = Math.min(r, hx, hy);
  const ext = Math.hypot(hx, hy) + 2;
  return {
    x0: Math.floor(cx - ext), y0: Math.floor(cy - ext),
    x1: Math.ceil(cx + ext), y1: Math.ceil(cy + ext),
    sd: (px, py) => {
      const dx = px - cx;
      const dy = py - cy;
      return sdRoundRect(dx * ca - dy * sa, dx * sa + dy * ca, 0, 0, hx, hy, rr);
    },
  };
}

function shapeEllipse(cx, cy, rx, ry) {
  return {
    x0: Math.floor(cx - rx - 2), y0: Math.floor(cy - ry - 2),
    x1: Math.ceil(cx + rx + 2), y1: Math.ceil(cy + ry + 2),
    sd: (px, py) => sdEllipse(px, py, cx, cy, rx, ry),
  };
}

/** 胶囊(带圆头的粗线段) */
function shapeCapsule(ax, ay, bx, by, r) {
  return {
    x0: Math.floor(Math.min(ax, bx) - r - 2), y0: Math.floor(Math.min(ay, by) - r - 2),
    x1: Math.ceil(Math.max(ax, bx) + r + 2), y1: Math.ceil(Math.max(ay, by) + r + 2),
    sd: (px, py) => sdSegment(px, py, ax, ay, bx, by) - r,
  };
}

/** 折线(多段胶囊取并集) —— 用来画弧线 */
function shapePolyline(points, r) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    x0: Math.floor(Math.min(...xs) - r - 2), y0: Math.floor(Math.min(...ys) - r - 2),
    x1: Math.ceil(Math.max(...xs) + r + 2), y1: Math.ceil(Math.max(...ys) + r + 2),
    sd: (px, py) => {
      let best = Infinity;
      for (let i = 0; i < points.length - 1; i += 1) {
        const d = sdSegment(px, py, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
        if (d < best) best = d;
      }
      return best - r;
    },
  };
}

/** 圆弧折线 */
function arcPoints(cx, cy, r, a0, a1, n = 20) {
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/**
 * 局部坐标矩形: (ax,ay) 是第一根局部轴的单位向量,
 * halfA 沿第一轴、halfB 沿第二轴(垂直于第一轴)。
 * 用来画"套在棍子/柄上的细环"这种任意朝向的窄条。
 */
function shapeLocalRect(cx, cy, ax, ay, halfA, halfB) {
  const bx = -ay;
  const by = ax;
  const ext = Math.hypot(halfA, halfB) + 2;
  return {
    x0: Math.floor(cx - ext), y0: Math.floor(cy - ext),
    x1: Math.ceil(cx + ext), y1: Math.ceil(cy + ext),
    sd: (px, py) => {
      const dx = px - cx;
      const dy = py - cy;
      const qa = Math.abs(dx * ax + dy * ay) - halfA;
      const qb = Math.abs(dx * bx + dy * by) - halfB;
      return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0);
    },
  };
}

/** 多边形(凸/凹都够用: 取各边距离的最小值, 内部判定用绕向) */function shapePoly(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const n = points.length;
  let sign = 0;
  for (let i = 0; i < n; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const c = Math.sign((b[0] - a[0]) * (points[(i + 2) % n][1] - a[1]) - (b[1] - a[1]) * (points[(i + 2) % n][0] - a[0]));
    if (c !== 0) { sign = c; break; }
  }
  return {
    x0: Math.floor(Math.min(...xs) - 2), y0: Math.floor(Math.min(...ys) - 2),
    x1: Math.ceil(Math.max(...xs) + 2), y1: Math.ceil(Math.max(...ys) + 2),
    sd: (px, py) => {
      let best = Infinity;
      let inside = true;
      for (let i = 0; i < n; i += 1) {
        const a = points[i];
        const b = points[(i + 1) % n];
        const d = sdSegment(px, py, a[0], a[1], b[0], b[1]);
        if (d < best) best = d;
        const cr = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
        if (cr * sign < 0) inside = false;
      }
      return inside ? -best : best;
    },
  };
}

// ────────────────────────────────────────────────
// 画布 + 绘制
// ────────────────────────────────────────────────
function createCanvas() {
  return { w: SIZE, h: SIZE, data: Buffer.alloc(SIZE * SIZE * 4, 0) };
}

/** 双色线性渐变(按 y 从 y0 渐变到 y1) */
function grad(c0, c1, y0, y1) {
  return (x, y) => {
    const t = clamp((y - y0) / Math.max(1e-6, y1 - y0), 0, 1);
    return [
      Math.round(c0[0] + (c1[0] - c0[0]) * t),
      Math.round(c0[1] + (c1[1] - c0[1]) * t),
      Math.round(c0[2] + (c1[2] - c0[2]) * t),
    ];
  };
}

function solid(c) {
  return () => c;
}

/**
 * 把一个形状画到画布上(over 混合)
 * style: { fill?: colorFn, stroke?: colorFn, strokeW?: number, alpha?: number }
 */
function paint(canvas, shape, style) {
  const alpha = style.alpha === undefined ? 1 : style.alpha;
  const x0 = Math.max(0, shape.x0);
  const y0 = Math.max(0, shape.y0);
  const x1 = Math.min(canvas.w - 1, shape.x1);
  const y1 = Math.min(canvas.h - 1, shape.y1);

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = shape.sd(px, py);
      let cov;
      let colorFn;
      if (style.stroke) {
        cov = clamp(0.5 - (Math.abs(d) - style.strokeW / 2), 0, 1);
        colorFn = style.stroke;
      } else {
        cov = clamp(0.5 - d, 0, 1);
        colorFn = style.fill;
      }
      if (cov <= 0) continue;
      const [r, g, b] = colorFn(px, py);
      const a = cov * alpha;
      const i = (y * canvas.w + x) * 4;
      const da = canvas.data[i + 3] / 255;
      const outA = a + da * (1 - a);
      if (outA <= 0) continue;
      canvas.data[i] = Math.round((r * a + canvas.data[i] * da * (1 - a)) / outA);
      canvas.data[i + 1] = Math.round((g * a + canvas.data[i + 1] * da * (1 - a)) / outA);
      canvas.data[i + 2] = Math.round((b * a + canvas.data[i + 2] * da * (1 - a)) / outA);
      canvas.data[i + 3] = Math.round(outA * 255);
    }
  }
}

/** 描边(把 shape 当作中线) */
function stroke(canvas, shape, colorFn, width, alpha = 1) {
  paint(canvas, shape, { stroke: colorFn, strokeW: width, alpha });
}

// ════════════════════════════════════════════════
// 图标定义
// ════════════════════════════════════════════════

/**
 * ① assisted —— 辅助(助力上拉器)
 *
 * 语义: 助力上拉器械 = 顶部一根上拉杠(带黑色握把) + 下方一摞配重片
 *      (由配重销插着) + 银色立柱与底座。
 * 为什么这样画: "上拉杠 + 配重堆" 是助力器械唯一有辨识度的剪影,
 *      和已有的 smith_machine(横杆杠铃)、cable_machine(顶部大框 + 滑轮臂)、
 *      leverage_machine(带坐垫的坐姿机) 都不撞形。
 */
function drawAssisted(canvas) {
  const metal = (y0, y1) => grad(C.SILVER_LT, C.SILVER_DK, y0, y1);

  // 底座横梁(把立柱和配重堆连成一整台机器)
  paint(canvas, shapeRect(92, 158, 62, 7, 3), { fill: solid(C.SILVER_MD) });
  paint(canvas, shapeRect(92, 156, 62, 4, 2), { fill: solid(C.SILVER_LT) });

  // 左侧立柱(银)
  paint(canvas, shapeRect(42, 88, 11, 70, 4), { fill: metal(18, 158) });
  paint(canvas, shapeRect(48.5, 88, 3.4, 69, 2), { fill: solid(C.SILVER_DK) });

  // 顶部上拉杠(从立柱伸到右侧)
  paint(canvas, shapeCapsule(42, 36, 152, 36, 6), { fill: metal(30, 42) });

  // 上拉杠上的两段黑色握把
  paint(canvas, shapeCapsule(66, 36, 92, 36, 8.4), { fill: grad(C.INK2, C.INK, 27, 45) });
  paint(canvas, shapeCapsule(106, 36, 132, 36, 8.4), { fill: grad(C.INK2, C.INK, 27, 45) });

  // 配重堆(5 片深色配重, 浅上深下) —— 助力器械的辨识特征
  // 先画导杆(只露出配重堆上方一小截), 再压上配重片
  paint(canvas, shapeRect(124, 104, 3.2, 16, 1.4), { fill: solid(C.SILVER) });
  for (let i = 0; i < 5; i += 1) {
    const top = 98 + i * 12;
    paint(canvas, shapeRect(124, top + 5.4, 21, 5.4, 2), { fill: grad(C.SLATE, C.INK, top, top + 11) });
  }
  // 配重选择销(橙色小把手 —— 与 kettlebell 的橙色点缀同一语言)
  paint(canvas, shapeCapsule(124, 106, 142, 106, 3.2), { fill: solid(C.ORANGE) });

  // 机器底脚(黑)
  paint(canvas, shapeRect(34, 166, 13, 4.5, 2), { fill: solid(C.INK) });
  paint(canvas, shapeRect(150, 166, 13, 4.5, 2), { fill: solid(C.INK) });
}

/**
 * ② hammer —— 锤式(大锤)
 *
 * 语义: 一把斜置的锤子 —— 深色锤头(左端是击打面, 略浅) + 银色圆柄 +
 *      柄尾黑色握把 + 一道橙色点缀环。
 */
function drawHammer(canvas) {
  // 锤头的长轴沿 -0.35 rad(屏幕坐标下 = 右上方), 柄从锤头左下端伸出
  const hx = 128;
  const hy = 48;
  const ang = -0.35;

  // 柄尾握把(深灰, 最粗)
  paint(canvas, shapeCapsule(46, 158, 33, 174, 10.5), { fill: grad(C.GRAY_MID, C.GRAY_DK, 150, 180) });
  // 锤柄(银)
  paint(canvas, shapeCapsule(102, 58, 44, 160, 8.4), { fill: grad(C.SILVER_LT, C.SILVER_DK, 56, 162) });
  // 柄上高光
  paint(canvas, shapeCapsule(98, 66, 48, 152, 2.4), { fill: solid(C.WHITE) });
  // 橙色点缀环(套在柄上的窄环, 垂直于柄) —— 必须画在柄之后才能露出来
  paint(canvas, shapeLocalRect(80, 107, 0.869, 0.494, 9, 3.4), { fill: solid(C.ORANGE) });

  // 锤头主体(深蓝灰)
  paint(canvas, shapeRotRect(hx, hy, 37, 16, 5, ang), { fill: grad(C.NAVY_LT, C.NAVY, 24, 72) });
  // 锤头亮面(左上受光)
  paint(canvas, shapeRotRect(hx - 3, hy - 3.5, 30, 8.5, 3.5, ang), { fill: solid(C.NAVY_LT) });
  // 击打面(右端, 银灰)
  paint(canvas, shapeRotRect(hx + 33, hy - 11, 7, 17.5, 3, ang), { fill: grad(C.SILVER_MD, C.SILVER_DK, 24, 66) });
  // 柄与锤头的连接箍
  paint(canvas, shapeRotRect(hx - 29, hy + 10, 7.5, 12, 3, ang), { fill: solid(C.INK2) });
}

/**
 * ③ stick —— 短棍
 *
 * 语义: 一根斜置的训练短棍 —— 银色棍身 + 两端深色棍头(橡胶头) +
 *      中段两道深色缠绕带 + 一道橙色点缀带。
 */
function drawStick(canvas) {
  const ax = 44;
  const ay = 148;
  const bx = 152;
  const by = 46;

  // 棍身(银)
  paint(canvas, shapeCapsule(ax, ay, bx, by, 9), { fill: grad(C.SILVER_LT, C.SILVER_DK, 40, 152) });
  // 棍身高光条
  paint(canvas, shapeCapsule(ax + 4, ay - 3, bx - 4, by + 3, 2.6), { fill: solid(C.WHITE) });

  // 两端棍头(深灰, 略粗)
  paint(canvas, shapeCapsule(ax, ay, ax + 15, ay - 13, 11), { fill: grad(C.GRAY_MID, C.GRAY_DK, 128, 158) });
  paint(canvas, shapeCapsule(bx, by, bx - 15, by + 13, 11), { fill: grad(C.GRAY_MID, C.GRAY_DK, 34, 62) });

  // 中段缠绕带(深色窄环)
  const ux = (bx - ax);
  const uy = (by - ay);
  const len = Math.hypot(ux, uy);
  const nx = ux / len;
  const ny = uy / len;
  const px = -ny;
  const py = nx;
  // band: 垂直于棍身方向的窄条(半宽 10 = 略大于棍半径 9, 半厚 2.6)
  const band = (t, half, thick, color) => {
    const cx = ax + ux * t;
    const cy = ay + uy * t;
    paint(canvas, shapeLocalRect(cx, cy, px, py, half, thick), { fill: color });
  };
  band(0.32, 10, 2.6, solid(C.INK2));
  band(0.47, 10, 2.6, solid(C.INK2));
  // 橙色点缀带
  band(0.62, 10, 2.5, solid(C.ORANGE));
}

/**
 * ④ vibrate_plate —— 震动板
 *
 * 语义: 一台震动/振动训练平台 —— 银灰色踏板(俯视略透) + 深色底座 +
 *      两侧三道浅蓝色振动弧线。
 */
function drawVibratePlate(canvas) {
  // 振动弧线(以平台中心为圆心向两侧张开 —— 左右对称, 与 bodyweight 的蓝色一致)
  const arcs = [
    { r: 58, w: 4.2, c: C.BLUE_LT, a0: -0.56, a1: 0.56, side: 1 },
    { r: 70, w: 3.8, c: C.BLUE_MID, a0: -0.52, a1: 0.52, side: 1 },
    { r: 82, w: 3.4, c: C.BLUE_LT, a0: -0.48, a1: 0.48, side: 1 },
    { r: 58, w: 4.2, c: C.BLUE_LT, a0: Math.PI - 0.56, a1: Math.PI + 0.56, side: -1 },
    { r: 70, w: 3.8, c: C.BLUE_MID, a0: Math.PI - 0.52, a1: Math.PI + 0.52, side: -1 },
    { r: 82, w: 3.4, c: C.BLUE_LT, a0: Math.PI - 0.48, a1: Math.PI + 0.48, side: -1 },
  ];
  for (const a of arcs) {
    paint(canvas, shapePolyline(arcPoints(96, 108, a.r, a.a0, a.a1, 18), a.w / 2),
      { fill: solid(a.c) });
  }

  // 底座(深色)
  paint(canvas, shapeRect(96, 128, 45, 12, 6), { fill: grad(C.SLATE, C.INK, 116, 142) });
  // 底座底脚(黑)
  paint(canvas, shapeRect(58, 140, 9, 4, 2), { fill: solid(C.INK) });
  paint(canvas, shapeRect(134, 140, 9, 4, 2), { fill: solid(C.INK) });

  // 踏板(银色台面)
  paint(canvas, shapeRect(96, 116, 45, 10, 6), { fill: grad(C.SILVER_LT, C.SILVER_MD, 106, 126) });
  // 踏板防滑纹(几条横向浅灰线)
  for (let i = 0; i < 2; i += 1) {
    paint(canvas, shapeCapsule(60, 113 + i * 6, 118, 113 + i * 6, 1.6), { fill: solid(C.SILVER_DK) });
  }
  // 踏板前缘高光
  paint(canvas, shapeCapsule(56, 108, 136, 108, 2.2), { fill: solid(C.WHITE) });
  // 控制面板(深色小块 + 橙点)
  paint(canvas, shapeRect(132, 114, 11, 6.5, 3), { fill: solid(C.INK2) });
  paint(canvas, shapeEllipse(134, 114, 3.4, 3.4), { fill: solid(C.ORANGE) });

  // 站在踏板上的人 —— 让"震动板"一眼能认
  const SKIN = [187, 139, 93]; // #BB8B5D —— 取自 bodyweight.png 的人体肤色
  paint(canvas, shapeEllipse(90, 106, 7, 3.4), { fill: solid(C.NAVY) }); // 鞋
  paint(canvas, shapeEllipse(102, 106, 7, 3.4), { fill: solid(C.NAVY) });
  paint(canvas, shapeCapsule(89, 86, 90, 100, 5.4), { fill: solid(SKIN) });  // 小腿
  paint(canvas, shapeCapsule(101, 86, 102, 100, 5.4), { fill: solid(SKIN) });
  paint(canvas, shapeRect(95, 80, 9.5, 6.5, 4), { fill: solid(C.NAVY) });    // 短裤
  paint(canvas, shapeRect(95, 66, 10, 14, 7), { fill: solid(C.BLUE) });     // 上衣
  paint(canvas, shapeCapsule(87, 60, 80, 78, 4.6), { fill: solid(SKIN) });   // 手臂
  paint(canvas, shapeCapsule(103, 60, 110, 78, 4.6), { fill: solid(SKIN) });
  paint(canvas, shapeEllipse(95, 45, 8.2, 8.2), { fill: solid(SKIN) });      // 头
}

// ────────────────────────────────────────────────
// 主流程
// ────────────────────────────────────────────────
const ICONS = [
  { name: 'assisted.png', draw: drawAssisted },
  { name: 'hammer.png', draw: drawHammer },
  { name: 'stick.png', draw: drawStick },
  { name: 'vibrate_plate.png', draw: drawVibratePlate },
];

function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('生成缺失的 4 个器械图标(193×193, RGBA8, 透明底)');
  console.log('='.repeat(56));
  for (const icon of ICONS) {
    const canvas = createCanvas();
    icon.draw(canvas);
    const png = encodePNG(canvas.w, canvas.h, canvas.data);
    const file = path.join(OUT_DIR, icon.name);
    fs.writeFileSync(file, png);
    console.log(`  ✓ assets/equipment_icons/${icon.name}  ${canvas.w}×${canvas.h}  ${png.length} bytes`);
  }
  console.log('完成');
}

if (require.main === module) main();
