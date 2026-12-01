import { useEffect, useRef } from 'react';
import { MEDAL, type MedalTier } from '../scene/palette';

/**
 * 带翼勋章 —— 逆向自参考图 R1
 *
 * 这里踩过一个坑：早期把翅膀画得又短又贴在圆盘上，20~30px 缩放下会被读成「齿轮」。
 * 奖章的识别锚点是「长而薄的横向羽片 + 与圆盘留出缝 + 圆盘有明确内圈」，
 * 所以现在：翅膀拉长到画面两侧、与盘之间留 1px 缝、盘加一圈内环。
 */

const W = 20;
const H = 12;

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** 像素级实心圆（逐行算跨度，无抗锯齿） */
function disc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
) {
  ctx.fillStyle = color;
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt(r * r - y * y));
    if (w >= 0) ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
  }
}

interface Props {
  tier: MedalTier;
  size?: number;
  locked?: boolean;
}

export function MedalIcon({ tier, size = 40, locked = false }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const c = MEDAL[tier];

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);

    const cx = 10;
    const cy = 6;
    const R = 4;

    // 未解锁：整枚压成单色剪影 —— 开罗对「尚未获得」的常规处理。
    // （之前用红斜杠，1px 的斜杠在 20×12 上会横穿盘面，把圆形切碎）
    const base = locked ? '#6e675b' : c.base;
    const dark = locked ? '#4a453d' : c.dark;
    const light = locked ? '#8a8478' : c.light;

    // ── 翅膀：每侧 3 片羽，接住圆盘（不留缝）并向外收窄，上片抬高 1px 做掠角 ──
    // 长度 5 / 6 / 4，外侧短内侧长；左右不镜像，羽尖错 1px，避免读成装饰横杠
    const wingL: Array<[number, number, number]> = [
      // [y, 起始x, 长度]
      [3, 2, 4],
      [6, 0, 6],
      [9, 2, 4],
    ];
    for (const [fy, fx, len] of wingL) {
      px(ctx, fx, fy, len, 1, dark);
      px(ctx, fx, fy - 1, Math.max(1, len - 1), 1, light);
    }
    const wingR: Array<[number, number, number]> = [
      [4, 15, 4],
      [6, 15, 5],
      [8, 16, 3],
    ];
    for (const [fy, fx, len] of wingR) {
      px(ctx, fx, fy, len, 1, dark);
      px(ctx, fx + 1, fy - 1, Math.max(1, len - 1), 1, light);
    }

    // ── 圆盘：外暗圈 + 盘面（不加内环，内环会把圆形切碎） ──
    disc(ctx, cx, cy, R, dark);
    disc(ctx, cx, cy, R - 1, base);

    if (!locked) {
      const bolt = c.bolt;
      px(ctx, cx, cy - 3, 2, 2, bolt);
      px(ctx, cx - 1, cy - 1, 2, 2, bolt);
      px(ctx, cx - 1, cy + 1, 2, 2, bolt);
    }
  }, [tier, locked, c]);

  return (
    <canvas
      ref={ref}
      width={W}
      height={H}
      style={{ width: size, height: (size * H) / W, imageRendering: 'pixelated' }}
      aria-label={`${tierLabel(tier)}勋章${locked ? '（未解锁）' : ''}`}
      role="img"
    />
  );
}

function tierLabel(t: MedalTier) {
  return { bronze: '铜', silver: '银', gold: '金' }[t];
}