/**
 * 等距（isometric）投影 + 像素级多边形填充
 *
 * 为什么要自己写：canvas 的 path/fill 会抗锯齿，等距斜边一糊就失去像素感。
 * 这里按扫描线逐行 fillRect，边缘是硬台阶，放大后仍然是方块。
 */

export const TILE_W = 36; // 一个地块在屏幕上的宽
export const TILE_H = 18; // 一个地块在屏幕上的高（2:1 等距）

export interface Pt {
  x: number;
  y: number;
}

/** 网格坐标 (x,y,z) → 屏幕像素。z 向上为正。 */
export function iso(ox: number, oy: number, x: number, y: number, z: number): Pt {
  return {
    x: ox + (x - y) * (TILE_W / 2),
    y: oy + (x + y) * (TILE_H / 2) - z,
  };
}

/**
 * 像素级填充凸多边形：按 y 逐行求交，fillRect 出整数跨度的实心条。
 * 不做抗锯齿，也不依赖 ctx.beginPath。
 */
export function fillQuad(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  color: string,
  /** 1 = 实心；2 = 25% 棋盘抖动；3 = 交错条纹（像素画里做半透明的正统做法） */
  dither = 1,
): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const y0 = Math.round(minY);
  const y1 = Math.round(maxY);
  ctx.fillStyle = color;
  for (let y = y0; y < y1; y++) {
    const yc = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a.y <= yc && b.y > yc) || (b.y <= yc && a.y > yc)) {
        const t = (yc - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const sx = Math.round(xs[i]);
      const ex = Math.round(xs[i + 1]);
      if (ex <= sx) continue;
      if (dither === 1) {
        ctx.fillRect(sx, y, ex - sx, 1);
      } else {
        // 逐像素筛，保持硬边
        for (let x = sx; x < ex; x++) {
          const keep = dither === 2 ? (x + y) % 2 === 0 : (x + y) % 3 !== 0;
          if (keep) ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }
}

/**
 * 等距盒体：三个可见面（前左 / 前右 / 顶），按统一光照分色。
 *
 * 为什么必须有这个原语：
 * 屋顶、屋顶设备、塔冠、女儿墙、楼梯间全要"看起来是立体"。
 * 之前一律用 px() 画正对屏幕的矩形横条 —— 等距实体从不会左右对称，
 * 每级台阶必须有菱形顶面 + 两个不同明度的侧面，否则读作平面贴片。
 *
 * 光照约定（与全场景一致 S1）：光从左上前方来。
 *   顶面最亮 / 前左面中等 / 前右面最暗
 *
 * 三个面可以单独关（parts）—— 小镇要在墙面区域内再叠窗户，
 * 必须能「先画墙、再画窗、最后画顶」，否则顶面会压掉贴上沿的窗。
 */
export function isoBox(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  x0: number,
  y0: number,
  w: number,
  d: number,
  h: number,
  z: number,
  cols: { top: string; left: string; right: string },
  parts: { left?: boolean; right?: boolean; top?: boolean } = {},
): void {
  const tBack = iso(ox, oy, x0, y0, z + h);
  const tRight = iso(ox, oy, x0 + w, y0, z + h);
  const tFront = iso(ox, oy, x0 + w, y0 + d, z + h);
  const tLeft = iso(ox, oy, x0, y0 + d, z + h);
  const bFront = iso(ox, oy, x0 + w, y0 + d, z);
  const bLeft = iso(ox, oy, x0, y0 + d, z);
  const bRight = iso(ox, oy, x0 + w, y0, z);

  // 先画侧面，再画顶面压住接缝
  if (parts.left !== false) fillQuad(ctx, [tLeft, tFront, bFront, bLeft], cols.left);
  if (parts.right !== false) fillQuad(ctx, [tFront, tRight, bRight, bFront], cols.right);
  if (parts.top !== false) fillQuad(ctx, [tBack, tRight, tFront, tLeft], cols.top);
}

/** 单个像素块 */
export function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/**
 * 像素直线（Bresenham）。
 * 不要用参数采样 —— 采样点会漏像素，线会断成虚线。
 */
export function line(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
): void {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const xe = Math.round(x1);
  const ye = Math.round(y1);
  const dx = Math.abs(xe - x);
  const dy = -Math.abs(ye - y);
  const sx = x < xe ? 1 : -1;
  const sy = y < ye ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 600; guard++) {
    px(ctx, x, y, 1, 1, color);
    if (x === xe && y === ye) break;
    const e2 = err * 2;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** 3×5 点阵数字，避免 fillText 的抗锯齿 */
export const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
};

export function drawDigit(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ch: string,
  color: string,
): void {
  const pattern = DIGITS[ch];
  if (!pattern) return;
  for (let ry = 0; ry < pattern.length; ry++) {
    for (let rx = 0; rx < pattern[ry].length; rx++) {
      if (pattern[ry][rx] === '1') px(ctx, x + rx, y + ry, 1, 1, color);
    }
  }
}
