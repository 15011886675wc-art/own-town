/**
 * 小镇里的像素小人。
 *
 * 为什么单独一个文件：主场景（工地）里的建筑是「正在盖的楼」，
 * 小人属于「已落成的小镇」，两者的绘制时机和生命周期不同，
 * 混在 GameScene 里会让那个已经 2000 行的文件更难读。
 *
 * 造型遵守开罗游戏的读法：
 *   · 一个成年人 5px 宽 × 9px 高，头占 3px、身体占 4px、腿 2px
 *   · 头必须比身体宽 1px，否则读成一根柱子
 *   · 两帧走路：腿一前一后，用 tick 的奇偶切
 *   · 头顶 1px 高光 —— 这是让小人从草地背景里「拔」出来的关键
 */

import { px } from './iso.ts';

export interface FolkSprite {
  /** 屏幕坐标（小人脚底中心） */
  x: number;
  y: number;
  /** 1 面朝右，-1 面朝左 */
  dir: 1 | -1;
  /** 步频相位，让一群人不同步 */
  phase: number;
  /** 衣服主色 */
  shirt: string;
  /** 头发/帽子色 */
  hair: string;
  /** 肤色 */
  skin: string;
}

/** 皮肤与头发：给小人换脸用，全部是暖色，跟草地的冷绿形成对比 */
export const SKIN_TONES = ['#f2c9a0', '#e0aa7c', '#c98b5e', '#f7d9b8'] as const;
export const HAIR_TONES = ['#2f2622', '#4a3426', '#6b4a2f', '#8a6a4a'] as const;
export const SHIRT_TONES = [
  '#d4574a', '#3f7fb5', '#c9932f', '#4f9a68', '#8a5aa8', '#c96a2f',
] as const;

/**
 * 画一个行走的小人。
 *
 * @param walking 是否在迈步。站着时两腿并拢，走路时一前一后。
 * @param step    tick 的进度（0/1 交替），由调用方按 phase 偏移后传入
 */
export function drawFolk(
  ctx: CanvasRenderingContext2D,
  s: FolkSprite,
  walking: boolean,
  step: 0 | 1,
): void {
  const x = Math.round(s.x);
  const y = Math.round(s.y);

  // 脚下投影：必须先画，否则小人像浮在草上。
  // 用 3 行不同宽度拼椭圆 —— 像素画没有抗锯齿的圆，靠宽度递减读成椭圆。
  // 必须实色：半透明黑叠在草地上几乎看不出来。
  px(ctx, x - 3, y - 1, 7, 1, '#3d6b34');
  px(ctx, x - 2, y, 5, 1, '#35602e');
  px(ctx, x - 1, y + 1, 3, 1, '#3d6b34');

  // 腿（先画腿，身体压上来）
  if (walking) {
    if (step === 0) {
      px(ctx, x - 2, y - 3, 2, 3, '#3b3038');
      px(ctx, x + 1, y - 2, 2, 2, '#3b3038');
    } else {
      px(ctx, x - 2, y - 2, 2, 2, '#3b3038');
      px(ctx, x + 1, y - 3, 2, 3, '#3b3038');
    }
  } else {
    px(ctx, x - 2, y - 3, 2, 3, '#3b3038');
    px(ctx, x + 1, y - 3, 2, 3, '#3b3038');
  }

  // 身体：5px 宽的躯干，右侧压暗一条 —— 光从左上来
  px(ctx, x - 2, y - 8, 5, 5, s.shirt);
  px(ctx, x + 2, y - 8, 1, 5, shade(s.shirt, 0.72));
  // 下摆
  px(ctx, x - 2, y - 4, 5, 1, shade(s.shirt, 0.6));

  // 手臂：朝哪边就伸哪边，1px
  if (s.dir > 0) {
    px(ctx, x + 2, y - 7, 1, 3, s.skin);
  } else {
    px(ctx, x - 3, y - 7, 1, 3, s.skin);
  }

  // 头：比身体窄 1px 才读得成「头 + 肩」
  px(ctx, x - 2, y - 12, 4, 4, s.skin);
  // 头发：盖住头顶 + 后脑一侧（按朝向决定哪边）
  px(ctx, x - 2, y - 12, 4, 1, s.hair);
  if (s.dir > 0) {
    px(ctx, x - 2, y - 11, 1, 2, s.hair);
  } else {
    px(ctx, x + 1, y - 11, 1, 2, s.hair);
  }
  // 头顶 1px 边缘光：让小人从草地背景里拔出来
  if (s.dir > 0) px(ctx, x - 2, y - 12, 3, 1, lighten(s.hair, 1.35));
  else px(ctx, x - 1, y - 12, 3, 1, lighten(s.hair, 1.35));

  // 眼睛：朝右时在右半，朝左时在左半
  px(ctx, s.dir > 0 ? x + 1 : x - 2, y - 11, 1, 1, '#241c1a');
}

/** 把 #rrggbb 按系数压暗 */
export function shade(hex: string, k: number): string {
  return mix(hex, k);
}

/** 把 #rrggbb 按系数提亮 */
export function lighten(hex: string, k: number): string {
  return mix(hex, k);
}

function mix(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * k)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * k)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * k)));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/**
 * 固定的行走路线：沿着小镇下缘那条路来回走。
 *
 * 为什么不用随机漫游：随机漫游会让小人卡在楼里、或者走出地图。
 * 为什么改成沿路走：之前绕中心走方环，路线正好穿过建筑区，
 * 人会钻进楼里再钻出来 —— 看起来像贴图错位。
 * 沿着一条看得见的路走，读起来是「有人在街上走」。
 */
export function walkAlongLoop(t: number, seed: number): { x: number; y: number; dir: 1 | -1 } {
  // 一来一回，周期 1。速度 0.00016/ms ≈ 每 6 秒走完单程。
  const cycle = ((t * 0.00016 + seed * 0.21) % 2 + 2) % 2;
  const fwd = cycle < 1;
  const f = fwd ? cycle : 2 - cycle;
  // 路的 y：与 TownScene 里画的那条一致（py0=G-0.72 到 py1=G-0.40，
  // G=4 时是 3.28..3.60，归一化 0.82..0.90，取中线 0.86）
  const y = 0.86;
  const x = 0.10 + f * 0.80;
  const dir: 1 | -1 = fwd ? 1 : -1;
  return { x, y, dir };
}
