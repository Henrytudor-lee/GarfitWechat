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
// ⚠️ 这套色板**必须**与线上 23 张基准图标逐色对齐 ——
//    值不是拍脑袋写的, 是从基准图里统计出来的(见 tools/check-equipment-icons.js 的取色口径):
//      #86BEDF / #6EB1D9 / #9ACAE3  蓝(器械主体/肌群)
//      #323544 / #4B515D            深板岩(壶铃/绳索/滑轮组)
//      #131719 / #2B333B / #20262B  近黑(杠铃片/坐垫/握把)
//      #BFBFBF / #DEDDDA / #A1A1A1  铬银(杠铃杆/钢索)
//      #E7E7E7 / #CBCBCB / #D9D9D9  漆白机架(助力机/史密斯机/绳索机)
//      #F47532 / #F7974B            橙(点缀)
//      #F16461                      红(弹力带/药球)
//      #BB8B5D / #FABEC5            肤色(人物)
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
  CHROME: [217, 217, 217], // #D9D9D9
  STEEL: [147, 147, 147],  // #939393
  PAINT: [231, 231, 231],  // #E7E7E7 漆白机架(leverage/cable/smith 的主色)
  PAINT_MD: [203, 203, 203], // #CBCBCB 漆面暗侧
  PAINT_DK: [187, 187, 187], // #BBBBBB 漆面更暗侧
  BLACK: [15, 15, 15],    // #0F0F0F 最深的黑(机架上的深色件)
  WHITE: [255, 255, 255],
  ORANGE: [244, 117, 50],  // #F47532
  ORANGE_LT: [247, 151, 75], // #F7974B
  SKIN: [187, 139, 93],   // #BB8B5D
  PINK: [250, 190, 197],  // #FABEC5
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
/**
 * 画布
 *
 * @param scale  整体缩放系数(围绕画布中心) —— 用来把图形撑到跟基准图标
 *               一样的"占满程度"(基准 23 张的最大边: 最小 109 / 中位 150 / 最大 178)。
 *               新图如果明显偏小, 在真实显示尺寸下就会显得"缺了一块"。
 */
function createCanvas(scale) {
  return {
    w: SIZE,
    h: SIZE,
    data: Buffer.alloc(SIZE * SIZE * 4, 0),
    s: scale || 1,
    ox: SIZE / 2,
    oy: SIZE / 2,
  };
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

// ────────────────────────────────────────────────
// 圆柱/漆面着色助手(2026-12-18 新增)
// ────────────────────────────────────────────────
// 为什么需要: 基准图标(cable / smith / leverage / dumbell / band …)的
//   视觉语言是"**3D 扁平插画**"—— 形体靠**亮面 / 暗面两个色块分区**塑形,
//   不是靠描边, 也不是靠一条边一条边的细线。
//   之前那 4 张新图用的是"纯色块 + 细白高光线", 在 22~60rpx 的真实显示尺寸下
//   几乎看不出是个物体(用户反馈"图标缺失") —— 根因就是缺了这层体积感。
//   下面这几个助手就是把那层体积感补回来。

/** 两色线性插值 */
function mix(c0, c1, t) {
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * t),
    Math.round(c0[1] + (c1[1] - c0[1]) * t),
    Math.round(c0[2] + (c1[2] - c0[2]) * t),
  ];
}

/**
 * 沿**横向**(垂直于轴)的三段渐变: 暗侧 → 主体 → 亮侧
 *
 * 圆柱体的受光规律: 光从左上来 → 左上侧最亮、右下侧最暗。
 * 渐变的 t=0 落在 -perp 一侧(左上), t=1 落在 +perp 一侧(右下)。
 */
function gradAcross(cDark, cBody, cLight, mx, my, px, py, halfW) {
  const span = Math.max(1e-6, halfW * 2);
  return (x, y) => {
    const t = clamp((((x - mx) * px + (y - my) * py) + halfW) / span, 0, 1);
    if (t < 0.5) return mix(cDark, cBody, t / 0.5);
    return mix(cBody, cLight, (t - 0.5) / 0.5);
  };
}

/**
 * 求一条轴的单位方向 / 垂直方向 / 中点
 *
 * perp 的符号被**统一成"左上为 -perp"** —— 这样不管这条轴朝哪个方向摆,
 * 亮面永远落在左上, 跟基准图的光照方向一致。
 */
function axisOf(ax, ay, bx, by) {
  const ux = bx - ax;
  const uy = by - ay;
  const len = Math.hypot(ux, uy) || 1;
  const u = [ux / len, uy / len];
  let p = [-u[1], u[0]];
  // 统一成"亮面永远在左上": perp 指向右下时翻个号
  // (perp0 = (-u.y, u.x); -perp 才是亮侧, 要它指向左上 → perp 要指向右下)
  if (p[0] + p[1] < 0) p = [-p[0], -p[1]];
  return { u, p, mid: [(ax + bx) / 2, (ay + by) / 2], len };
}

/**
 * 漆面白机架的圆管(基准机架语言: 漆白 #E7E7E7 + 暗侧 #CBCBCB + 顶部白高光)
 *
 * @param shape   形状本体(圆角矩形 / 胶囊)
 * @param ax,ay,bx,by  管的轴向两端
 * @param halfW   管的半宽(横向渐变的跨度)
 */
function paintPaintedTube(canvas, shape, ax, ay, bx, by, halfW) {
  const a = axisOf(ax, ay, bx, by);
  paint(canvas, shape, {
    fill: gradAcross(C.PAINT_DK, C.PAINT, C.WHITE, a.mid[0], a.mid[1], a.p[0], a.p[1], halfW),
  });
}

/**
 * 铬银圆管(杠铃杆 / 短棍棍身 / 锤柄): 暗侧 #939393 → 主体 #BFBFBF → 亮侧 #DEDDDA
 */
function paintChromeTube(canvas, shape, ax, ay, bx, by, halfW) {
  const a = axisOf(ax, ay, bx, by);
  paint(canvas, shape, {
    fill: gradAcross(C.STEEL, C.SILVER, C.SILVER_LT, a.mid[0], a.mid[1], a.p[0], a.p[1], halfW),
  });
}

/**
 * 深色圆管(握把 / 配重片 / 坐垫): 暗侧 #0F0F0F → 主体 #131719 → 亮侧 #2B333B
 */
function paintDarkTube(canvas, shape, ax, ay, bx, by, halfW) {
  const a = axisOf(ax, ay, bx, by);
  paint(canvas, shape, {
    fill: gradAcross(C.BLACK, C.INK, C.SLATE, a.mid[0], a.mid[1], a.p[0], a.p[1], halfW),
  });
}

/**
 * 把一个形状画到画布上(over 混合)
 * style: { fill?: colorFn, stroke?: colorFn, strokeW?: number, alpha?: number }
 */
function paint(canvas, shape, style) {
  const alpha = style.alpha === undefined ? 1 : style.alpha;
  // 画布缩放: 形状坐标是"世界坐标", 采样时要反变换回世界坐标;
  // 包围盒也要跟着放大, 否则缩放后会被裁掉。
  const s = canvas.s || 1;
  const ox = canvas.ox;
  const oy = canvas.oy;
  const toCanvasX = (wx) => (wx - ox) * s + ox;
  const toCanvasY = (wy) => (wy - oy) * s + oy;

  const x0 = Math.max(0, Math.floor(toCanvasX(shape.x0)));
  const y0 = Math.max(0, Math.floor(toCanvasY(shape.y0)));
  const x1 = Math.min(canvas.w - 1, Math.ceil(toCanvasX(shape.x1)));
  const y1 = Math.min(canvas.h - 1, Math.ceil(toCanvasY(shape.y1)));

  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const px = (x + 0.5 - ox) / s + ox;
      const py = (y + 0.5 - oy) / s + oy;
      const d = shape.sd(px, py) * s;   // 距离换算回画布像素, 抗锯齿宽度才一致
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
 * 语义: 助力上拉器械 = 漆白机架(底梁 + 立柱) + 顶部的上拉杠(带黑色握把)
 *      + 下方一摞带肋的黑色配重片 + 橙色配重选择销。
 *
 * 为什么这样画: "上拉杠 + 配重堆" 是助力器械唯一有辨识度的剪影,
 *      和已有的 smith_machine(横杆杠铃)、cable_machine(顶部大框 + 滑轮臂)、
 *      leverage_machine(带坐垫的坐姿机) 都不撞形。
 *
 * ⚠️ 视觉语言(2026-12-18 改): 上一版是"纯色块 + 一根细白高光线",
 *    在 22~60rpx 的真实显示尺寸下整个图标发灰发虚 —— 跟另外 23 张
 *    (漆白机架 + 深色配重 + 端面体积感) 完全不像一家。
 *    现在按基准图的规矩重画: 机架用**漆白三段渐变**(暗侧/主体/白高光),
 *    配重片用**近黑 + 逐片亮边**, 顶部杠子加**黑色握把**。
 */
function drawAssisted(canvas) {
  // ── 底梁(漆白横管) ──
  paintPaintedTube(canvas, shapeRect(87, 157, 65, 9, 4), 22, 157, 152, 157, 9);
  // 底梁上的一条白高光
  paint(canvas, shapeCapsule(28, 151, 146, 151, 2), { fill: solid(C.WHITE), alpha: 0.9 });

  // ── 机脚(黑) ──
  paint(canvas, shapeRect(30, 168, 14, 5, 2.2), { fill: solid(C.INK) });
  paint(canvas, shapeRect(144, 168, 14, 5, 2.2), { fill: solid(C.INK) });

  // ── 配重堆(近黑 + 逐片亮边/暗缝) ──
  paint(canvas, shapeRect(100, 122, 22, 29, 2), { fill: solid(C.INK) });
  for (let i = 0; i < 5; i += 1) {
    const top = 93 + i * 11.6;
    // 每片顶面的亮边
    paint(canvas, shapeRect(100, top + 2.6, 21, 2, 1), { fill: solid(C.SLATE) });
    // 片与片之间的暗缝
    paint(canvas, shapeRect(100, top + 9.4, 22, 1.3, 0.6), { fill: solid(C.BLACK) });
  }
  // 配重堆左侧的暗侧(圆柱体积感)
  paint(canvas, shapeRect(79, 122, 3, 28, 1.4), { fill: solid(C.BLACK), alpha: 0.7 });

  // ── 配重导杆(铬银, 露在配重堆上方一小截) ──
  paintChromeTube(canvas, shapeRect(100, 88, 3.4, 9, 1.5), 100, 79, 100, 97, 3.4);

  // ── 配重选择销(橙色小把手 —— 与壶铃的橙色点缀同一语言) ──
  paint(canvas, shapeCapsule(100, 110, 115, 110, 2.8), { fill: solid(C.ORANGE) });

  // ── 立柱(漆白竖管) ──
  paintPaintedTube(canvas, shapeRect(138, 100, 13, 60, 5), 138, 40, 138, 160, 13);
  // 立柱左侧的白高光
  paint(canvas, shapeCapsule(133, 46, 133, 154, 2), { fill: solid(C.WHITE), alpha: 0.85 });

  // ── 顶部上拉杠(漆白横管) ──
  paintPaintedTube(canvas, shapeCapsule(138, 42, 40, 42, 6.5), 40, 42, 138, 42, 6.5);
  // 上拉杠上的白高光
  paint(canvas, shapeCapsule(48, 38, 132, 38, 2), { fill: solid(C.WHITE), alpha: 0.9 });

  // ── 上拉杠上的两段黑色握把 ──
  paintDarkTube(canvas, shapeCapsule(58, 42, 86, 42, 8.2), 58, 42, 86, 42, 8.2);
  paintDarkTube(canvas, shapeCapsule(98, 42, 126, 42, 8.2), 98, 42, 126, 42, 8.2);
}

/**
 * ② hammer —— 锤式(大锤)
 *
 * 语义: 一把斜置的锤子 —— 铬银锤柄 + 深板岩锤头(右端是铬银击打面)
 *      + 柄尾黑色握把 + 一道橙色点缀环。
 *
 * ⚠️ 视觉语言(2026-12-18 改): 上一版锤头是"一个圆角矩形 + 一小块亮面",
 *    整把锤子是几根几何色块 —— 没有体积感, 小尺寸下就是一根灰棍。
 *    现在按基准图规矩: 圆柱体一律用**三段横向渐变**(暗侧/主体/亮侧),
 *    圆柱的**端面**单独画成椭圆(击打面 / 后箍) —— 这两样就是基准图标里
 *    "立体感"的来源(对照 dumbell.png 的哑铃片正面、cable.png 的滑轮轴)。
 */
function drawHammer(canvas) {
  // 锤柄轴向: 从锤头右下(右上)延伸到握把
  const headX = 126;
  const headY = 50;
  const ang = -0.35;
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);

  // ── 柄尾握把(近黑橡胶) ──
  paintDarkTube(canvas, shapeCapsule(54, 138, 30, 172, 10.5), 54, 138, 30, 172, 10.5);

  // ── 锤柄(铬银) ──
  paintChromeTube(canvas, shapeCapsule(106, 60, 54, 138, 8.2), 106, 60, 54, 138, 8.2);
  // 柄上的高光条
  paint(canvas, shapeCapsule(102, 68, 58, 130, 2.2), { fill: solid(C.WHITE), alpha: 0.95 });

  // ── 柄上的橙色点缀环(垂直于柄的窄环, 必须画在柄之后才露出来) ──
  const handle = axisOf(106, 60, 54, 138);
  const bandT = 0.46;
  const bx = 106 + (54 - 106) * bandT;
  const by = 60 + (138 - 60) * bandT;
  paint(canvas, shapeLocalRect(bx, by, handle.p[0], handle.p[1], 9, 3.2), { fill: solid(C.ORANGE) });

  // ── 锤头(深板岩圆柱) ──
  paint(canvas, shapeRotRect(headX, headY, 36, 15, 5, ang), { fill: solid(C.NAVY) });
  // 锤头亮面(左上受光)
  paint(canvas, shapeRotRect(headX - 3, headY - 3.5, 28, 7.5, 3.5, ang), { fill: solid(C.NAVY_LT) });
  // 锤头暗侧(右下)
  paint(canvas, shapeRotRect(headX + 4, headY + 4.5, 28, 6, 3, ang), { fill: solid(C.BLACK), alpha: 0.35 });

  // ── 击打面(右端的圆柱端面: 椭圆 + 内侧暗边) ──
  const faceX = headX + ux * 34;
  const faceY = headY + uy * 34;
  paint(canvas, shapeEllipse(faceX, faceY, 6.5, 15), { fill: solid(C.SILVER_MD) });
  paint(canvas, shapeEllipse(faceX - 1.6, faceY - 2.4, 4.4, 11), { fill: solid(C.SILVER_LT) });

  // ── 后箍(左端与锤柄相接的端面) ──
  const backX = headX - ux * 34;
  const backY = headY - uy * 34;
  paint(canvas, shapeEllipse(backX, backY, 6, 15), { fill: solid(C.INK2) });
  paint(canvas, shapeEllipse(backX + 1.4, backY + 2, 3.8, 11), { fill: solid(C.INK) });
}

/**
 * ③ stick —— 短棍
 *
 * 语义: 一根斜置的训练短棍 —— 铬银棍身 + 两端深色橡胶棍头 +
 *      中段两道深色缠绕带 + 一道橙色点缀带。
 *
 * ⚠️ 视觉语言(2026-12-18 改): 上一版是"一根灰棍 + 两截黑棍头",
 *    在 22rpx 的 chip 尺寸下基本就是一根看不见的斜线。
 *    现在棍身改用**三段铬银渐变**(暗侧 #939393 / 主体 #BFBFBF / 亮侧 #DEDDDA),
 *    两端棍头改用**近黑三段渐变**, 并给棍身加一道白高光条。
 */
function drawStick(canvas) {
  const ax = 44;
  const ay = 148;
  const bx = 152;
  const by = 46;
  const stick = axisOf(ax, ay, bx, by);
  const ux = stick.u[0];
  const uy = stick.u[1];

  // ── 棍身(铬银) ──
  paintChromeTube(canvas, shapeCapsule(ax, ay, bx, by, 9), ax, ay, bx, by, 9);
  // 棍身高光条
  paint(canvas, shapeCapsule(ax + 4, ay - 4, bx - 4, by + 4, 2.4), { fill: solid(C.WHITE), alpha: 0.95 });

  // ── 两端橡胶棍头(近黑, 略粗) ──
  paintDarkTube(canvas, shapeCapsule(ax, ay, ax + ux * 20, ay + uy * 20, 11),
    ax, ay, ax + ux * 20, ay + uy * 20, 11);
  paintDarkTube(canvas, shapeCapsule(bx, by, bx - ux * 20, by - uy * 20, 11),
    bx, by, bx - ux * 20, by - uy * 20, 11);

  // ── 中段缠绕带(垂直于棍身的窄条) ──
  const band = (t, half, thick, color) => {
    const cx = ax + (bx - ax) * t;
    const cy = ay + (by - ay) * t;
    paint(canvas, shapeLocalRect(cx, cy, stick.p[0], stick.p[1], half, thick), { fill: color });
  };
  band(0.34, 10, 2.8, solid(C.INK2));
  band(0.47, 10, 2.8, solid(C.INK2));
  // 橙色点缀带
  band(0.60, 10, 2.7, solid(C.ORANGE));
}

/**
 * ④ vibrate_plate —— 震动板
 *
 * 语义: 一台震动/振动训练平台 —— 漆白踏板 + 深色底座 + 两侧浅蓝色振动弧线,
 *      板上站着一个人(蓝衣深色短裤, 与 bodyweight.png 同一个人物语言)。
 *
 * ⚠️ 视觉语言(2026-12-18 改): 上一版踏板是"银灰渐变", 与基准机架的
 *    漆白(#E7E7E7)+暗侧(#CBCBCB)对不上; 底座也只是纯色块。
 *    现在踏板走漆白三段渐变, 底座走近黑三段渐变 + 顶面亮边, 机脚补黑。
 */
function drawVibratePlate(canvas) {
  // 振动弧线(以平台中心为圆心向两侧张开 —— 左右对称, 与 bodyweight 的蓝色一致)
  const arcs = [
    { r: 58, w: 4.2, c: C.BLUE_LT, a0: -0.56, a1: 0.56 },
    { r: 70, w: 3.8, c: C.BLUE_MID, a0: -0.52, a1: 0.52 },
    { r: 82, w: 3.4, c: C.BLUE_LT, a0: -0.48, a1: 0.48 },
    { r: 58, w: 4.2, c: C.BLUE_LT, a0: Math.PI - 0.56, a1: Math.PI + 0.56 },
    { r: 70, w: 3.8, c: C.BLUE_MID, a0: Math.PI - 0.52, a1: Math.PI + 0.52 },
    { r: 82, w: 3.4, c: C.BLUE_LT, a0: Math.PI - 0.48, a1: Math.PI + 0.48 },
  ];
  for (const a of arcs) {
    paint(canvas, shapePolyline(arcPoints(96, 108, a.r, a.a0, a.a1, 18), a.w / 2),
      { fill: solid(a.c) });
  }

  // ── 底座(近黑圆角体) ──
  paintDarkTube(canvas, shapeRect(96, 130, 42, 10, 6), 54, 130, 138, 130, 10);
  // ── 机脚(黑) ──
  paint(canvas, shapeRect(58, 141, 9, 4, 2), { fill: solid(C.INK) });
  paint(canvas, shapeRect(134, 141, 9, 4, 2), { fill: solid(C.INK) });

  // ── 踏板(漆白台面) ──
  paintPaintedTube(canvas, shapeRect(96, 116, 45, 10, 6), 51, 116, 141, 116, 10);
  // 踏板前缘高光
  paint(canvas, shapeCapsule(56, 107.5, 136, 107.5, 2.2), { fill: solid(C.WHITE), alpha: 0.95 });
  // 踏板防滑纹(两条浅灰线)
  for (let i = 0; i < 2; i += 1) {
    paint(canvas, shapeCapsule(62, 115 + i * 6, 116, 115 + i * 6, 1.5), { fill: solid(C.PAINT_DK) });
  }
  // 控制面板(深色小块 + 橙点)
  paint(canvas, shapeRect(132, 113, 11, 6.5, 3), { fill: solid(C.INK2) });
  paint(canvas, shapeEllipse(134, 113, 3.4, 3.4), { fill: solid(C.ORANGE) });

  // 站在踏板上的人 —— 让"震动板"一眼能认(人物语言照抄 bodyweight.png)
  const SKIN = C.SKIN;
  paint(canvas, shapeEllipse(90, 105, 7, 3.4), { fill: solid(C.INK) });        // 鞋
  paint(canvas, shapeEllipse(102, 105, 7, 3.4), { fill: solid(C.INK) });
  paint(canvas, shapeCapsule(89, 85, 90, 99, 5.4), { fill: solid(SKIN) });    // 小腿
  paint(canvas, shapeCapsule(101, 85, 102, 99, 5.4), { fill: solid(SKIN) });
  paint(canvas, shapeRect(95, 79, 9.5, 6.5, 4), { fill: solid(C.NAVY) });    // 短裤
  paint(canvas, shapeRect(95, 65, 10, 14, 7), { fill: solid(C.BLUE) });     // 上衣
  paint(canvas, shapeCapsule(87, 59, 80, 77, 4.6), { fill: solid(SKIN) });    // 手臂
  paint(canvas, shapeCapsule(103, 59, 110, 77, 4.6), { fill: solid(SKIN) });
  paint(canvas, shapeEllipse(95, 44, 8.2, 8.2), { fill: solid(SKIN) });      // 头
}

// ────────────────────────────────────────────────
// 主流程
// ────────────────────────────────────────────────
// scale: 整体缩放(围绕画布中心) —— 对齐基准 23 张的"占满程度"
//   (基准最大边: 最小 109 / 中位 150 / 最大 178)
const ICONS = [
  { name: 'assisted.png', draw: drawAssisted, scale: 1.10 },
  { name: 'hammer.png', draw: drawHammer, scale: 1.03 },
  { name: 'stick.png', draw: drawStick, scale: 1.26 },
  { name: 'vibrate_plate.png', draw: drawVibratePlate, scale: 1.02 },
];

function main() {
  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('生成缺失的 4 个器械图标(193×193, RGBA8, 透明底)');
  console.log('='.repeat(56));
  for (const icon of ICONS) {
    const canvas = createCanvas(icon.scale);
    icon.draw(canvas);
    const png = encodePNG(canvas.w, canvas.h, canvas.data);
    const file = path.join(OUT_DIR, icon.name);
    fs.writeFileSync(file, png);
    console.log(`  ✓ assets/equipment_icons/${icon.name}  ${canvas.w}×${canvas.h}  `
      + `scale ${icon.scale}  ${png.length} bytes`);
  }
  console.log('完成');
}

if (require.main === module) main();
