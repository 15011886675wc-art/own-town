import { useEffect, useRef } from 'react';
import type { Floor, ProjectStage } from '../data/types';
import { iso, isoBox, fillQuad, px, line, drawDigit, TILE_W, TILE_H, type Pt } from '../scene/iso';
import {
  SKY, FAR, GROUND, TRIM, BUILD, LIGHT, ROOF_SHADE,
  TIERS, tierFor, floorsPerVisual, TIER_WALLS, TIER_GLASS,
  type TierSpec,
} from '../scene/palette';

/**
 * Own Town 主画面：等距像素工地
 *
 * 逻辑分辨率 320×200，CSS 放大 3 倍 → 960×600，正好整数倍，像素不被拉花。
 * 视觉规则见 palette.ts 顶部的逆向笔记（S1–S5 光影 / K1–K4 布局）。
 */

// 逻辑分辨率由外部传入：竖屏手机上画布会更高（更多竖向空间给建筑），
// 但宽度必须是 320 的整数关系，否则等距网格会被拉伸。
export const SCENE_W = 320;
const W = SCENE_W;
const H = 200;

/** 视口尺寸：宽恒定 320，高可变（200 横屏 / 260 竖屏等） */
export interface SceneSize {
  w: number;
  h: number;
}

/* 等距网格 */
// 原点 x 跟着画布宽度走：地块 4×4 在 2:1 等距下屏幕宽 = 4*TILE_W = 144px，
// 居中即可。之前写死 160，画布收窄到 240 时场景会偏右被切掉。
const OX = 160;
// 等距原点 y 随画布高度自适应：地平线(0.42h) 往下 10px。
// 用 let 而不是参数化 —— iso() 被十几个绘制函数直接调用，
// 改成传参要动几十处签名，风险远大于收益。
let OY = 96;
const setSceneHeight = (h: number) => {
  // 地平线 0.36h，原点再往下 0.22h → 地块落在 58% 处。
  // 建筑（约 90px 高）顶部落在地平线下方 ~45px，上下留白接近 2:1。
  OY = Math.round(h * 0.36) + Math.round(h * 0.22);
};
// 地块边长：跟随楼体尺寸，每边留 PLOT_MARGIN 格的场地（放料、塔吊、标牌）。
// 固定 4×4 时，楼体从 3.6 缩到 2.0，地块却不变 —— 摩天楼像站在一块大操场上，
// 地基和楼体比例完全脱节。现在 plot = BW + 2×margin，永远贴着楼走。
let PLOT = 4;

/* 建筑体：3.6×3.6 居中于 4×4 地块 —— 占地块 90%，是能不出界的最大值。
   TILE_W=36 → 地块屏幕宽 144px，建筑 3.6*36≈130px（占画布 41%，
   加上左右可见的两个立面后屏幕上实际约 160px / 51%）。
   之前 2.6/4 只占地块 65%，读起来像「空地上一个小盒子」。 */
// 建筑基准尺寸。实际尺寸由 applyTier() 按形态收窄 —— 摩天楼占地更小才显得高。
const BASE_BW = 3.6;
const BASE_BD = 3.6;
let BW = BASE_BW;
let BD = BASE_BD;
let BX = 0.2;
let BY = 0.2;
const FOUND_H = 6; // 地基高度
const FLOOR_H_BASE = 13;
// 当前生效的层高：drawAll 按画布高度和层数动态设定（见 floorHeightFor）
let FLOOR_H = FLOOR_H_BASE;
// 视觉层数上限：形态越高，允许画的层越多（但有天花板，否则画布塞不下）
let MAX_SHOWN = 6;
// 当前形态
let CURRENT_TIER: TierSpec = TIERS[0];
// 每个视觉层代表几个逻辑层（30 层时压缩显示）
let FLOORS_PER_VISUAL = 1;

/**
 * 按层数切换形态：调整占地、层高上限、配色。
 * 必须在绘制前调用（drawAll 里已经这么做了）。
 */
function applyTier(floors: number) {
  const spec = tierFor(floors);
  CURRENT_TIER = spec;

  // 占地收窄 **连续插值**，不按档位跳变。
  // 之前直接取 spec.footprintScale，在 5/10/20/30 层那一瞬间占地面骤缩，
  // 等距投影跟着上移，实测正好在门槛前一层出现「加了一层反而变矮 5~6px」。
  // 现在在当前档与下一档之间按层数线性过渡，占地永远平滑变化。
  const nextSpec = nextTierSpec(floors);
  const lo = spec.minFloors;
  const hi = nextSpec ? nextSpec.minFloors : Math.max(30, floors);
  const k = hi > lo ? Math.min(1, Math.max(0, (floors - lo) / (hi - lo))) : 1;
  const fromScale = spec.footprintScale;
  const toScale = nextSpec ? nextSpec.footprintScale : fromScale;
  const scale = fromScale + (toScale - fromScale) * k * 0.55; // 只走 55%，留一点档位感

  BW = BASE_BW * scale;
  BD = BASE_BD * scale;
  // 地块跟着楼体走，但留白比例随楼体收窄而**收小** ——
  // 固定 margin 时，楼从 3.5 缩到 2.0，地基/楼体比从 1.46 涨到 1.79，
  // 高层看起来反而踩在一块更宽的大板上（正是"地基没跟着变"的错觉来源）。
  // 用比例 margin：始终是楼体的 26%，最低留 0.42 格保证能放标牌。
  const margin = Math.max(0.42, BW * 0.26);
  PLOT = Math.max(2.4, BW + margin * 2);
  // 重新居中到地块
  BX = (PLOT - BW) / 2;
  BY = (PLOT - BD) / 2;

  // 视觉层数：压缩后不超过形态上限
  const perVisual = floorsPerVisual(floors, spec);
  FLOORS_PER_VISUAL = perVisual;
  MAX_SHOWN = Math.max(1, Math.ceil(floors / perVisual));
}

/**
 * 层高：给「视觉层数」一个下限，剩下的空间才拿来定层高。
 *
 * 走过的两次弯路：
 *  ① 按 shownCount 均分剩余空间 → 压缩后层数变少 → 层高被钳住 → 30 层比 2 层还矮；
 *  ② 按形态目标占比反推层高 → 层高被压到 4~5px，楼层带糊成一片，
 *     粗颗粒像素画里 4px 一层根本读不出「层」，只能读成一块色带。
 *
 * 现在：**层高有硬下限**（MIN_FLOOR_PX），不够高就少画几层。
 * 像素画里「一层」至少要 8px 才画得下 窗台+窗+楼板 三段，
 * 所以压缩只能砍视觉层数，绝不能压扁层高。
 */
const MIN_FLOOR_PX = 8;

function floorHeightFor(h: number, visualFloors: number, logicalFloors: number): number {
  const hz = Math.round(h * 0.36);
  const oy = Math.round(h * 0.36) + Math.round(h * 0.22);
  const plotFrontY = oy + (BX + BW + BY + BD) * (TILE_H / 2) * 0.5;
  // 屋顶预留空间必须按形态给 —— 固定 14px 时，摩天楼的阶梯冠（约 30px）
  // 有 16px 被推到画布外，实测整个冠只剩 73→14 的十几像素，
  // 读作"屋顶被削掉一半"。这也是 vision 反复说"冠部不完整"的真因。
  const roofRoom = CURRENT_TIER.roof === 'crown' ? 34
    : CURRENT_TIER.roof === 'setback' ? 30
    : CURRENT_TIER.roof === 'spire' ? 42
    : CURRENT_TIER.roof === 'gable' ? 16
    : 10;
  const room = Math.max(40, plotFrontY - hz - 6 - FOUND_H - roofRoom - 20);

  // 目标楼体高度 = 层数的**单调连续**函数（0 层 22% → 30 层 100% 可用空间）。
  //
  // 走过的坑：
  //  ① 按形态档位分段给占比 → 跨档时占比跳变，6 层比 5 层矮；
  //  ② 层高 Math.floor → 8 处「加一层矮 1~3px」；
  //  ③ 占地收窄本身也会让楼"在屏幕上变矮"：
  //     等距投影下 视觉高度 D = 4.5×(3a − PLOT) + FOUND_H + bodyPx，其中 a=(BW+BD)/2。
  //     形态越高占地越小（a 从 3.6 → 2.0），这一项净减 4.5×3×1.6 ≈ 22px，
  //     正好吃掉约 4 层的高度增长 —— 这就是跨门槛前一层回落 2~4px 的真因。
  //     所以 bodyPx 必须补上 13.5×(a_base − a)，让 D 与占地无关。
  const t = Math.min(1, logicalFloors / 30);
  const a = (BW + BD) / 2;
  const aBase = (BASE_BW + BASE_BD) / 2;
  const bodyPx = Math.round(room * (0.22 + 0.78 * t) + 13.5 * (aBase - a));

  // 视觉层数：不超过逻辑层数、不超过该形态能画的上限、且每层至少 MIN_FLOOR_PX。
  // 空间不够就少画层，而不是把每层压薄 —— 4px 一层的楼层带在像素画里读不出来。
  const byHeight = Math.max(1, Math.floor(bodyPx / MIN_FLOOR_PX));
  const shown = Math.max(1, Math.min(visualFloors, logicalFloors, byHeight));

  VISUAL_SHOWN = shown;
  // 层高 = 总高 / 视觉层数（浮点）。1 层楼就是整栋高度，不会被凑成两层。
  return Math.max(1, bodyPx / shown);
}

/** floorHeightFor 实际采用的视觉层数（每次绘制前重算） */
let VISUAL_SHOWN = 1;

/** 下一档形态（没有就是 null）—— 占地插值要用 */
function nextTierSpec(floors: number): TierSpec | null {
  for (const t of TIERS) if (t.minFloors > floors) return t;
  return null;
}
const SOIL_H = 7;

/* 太阳位置（S1：唯一光源，左上） */
const SUN = { x: 52, y: 22 };

/**
 * 地块外的地面点：以地块「右前角」为基准偏移，而不是写死屏幕坐标。
 * 之前塔吊/树/木牌都写死 (252,166) 这种绝对坐标，画布从 200 改到 380 高后
 * 全部错位（塔吊漂在草地上空、树跑出画面）—— 这就是「吊塔显示错误」的根因。
 */
function groundPoint(dx: number, dy: number) {
  const c = iso(OX, OY, PLOT, PLOT, 0); // 地块前角，屏幕最下方那个点
  return { x: c.x + dx, y: c.y + SOIL_H + dy };
}

interface Props {
  stage: ProjectStage;
  floors: Floor[];
  completed: number;
  tick: number;
  /** 逻辑尺寸；不传则用默认 320×200 */
  size?: SceneSize;
}

export function GameScene({ stage, floors, completed, tick, size }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const w = size?.w ?? W;
  const h = size?.h ?? H;

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    drawAll(ctx, stage, floors, completed, tick, w, h);
  }, [stage, floors, completed, tick, w, h]);

  return (
    <canvas
      ref={ref}
      width={w}
      height={h}
      className="scene-canvas"
      role="img"
      aria-label={`工地画面：${stageLabel(stage)}，${floors.length} 层，已完成 ${completed} 个项目`}
    />
  );
}

export function stageLabel(s: ProjectStage): string {
  return { idle: '空地待开工', foundation: '地基已打', building: '正在盖楼', topped: '已封顶' }[s];
}

/* ══════════════════════════ 主流程 ══════════════════════════ */

function drawAll(
  ctx: CanvasRenderingContext2D,
  stage: ProjectStage,
  floors: Floor[],
  completed: number,
  tick: number,
  w = W,
  h = H,
) {
  ctx.clearRect(0, 0, w, h);

  // 形态切换必须在 setSceneHeight **之前**：applyTier 会改 PLOT，
  // 而 OY 是由 PLOT 推出来的（地块前角要在画布下方留出空间）。
  // 顺序错了的话，这一帧用的是上一层的 PLOT，地块位置会抖一下。
  applyTier(floors.length);
  setSceneHeight(h); // 按当前 PLOT 定位等距原点
  // 层高自适应：层高有硬下限，空间不够时减少视觉层数（不是压薄每层）
  const wantShown = Math.min(floors.length, MAX_SHOWN);
  FLOOR_H = floorHeightFor(h, Math.max(1, wantShown), floors.length);
  drawSky(ctx, tick, w, h);
  drawSun(ctx);
  drawFarLayers(ctx, h);
  drawGroundPlane(ctx, stage, w, h);
  drawPlot(ctx, stage);

  // 用 floorHeightFor 实际决定的层数，而不是 MAX_SHOWN —— 两者在高层时不同
  const shown = floors.slice(-Math.max(1, VISUAL_SHOWN));
  const hidden = floors.length - shown.length;

  drawContactShadow(ctx);
  if (stage === 'idle') {
    drawEmptyLot(ctx, tick);
  } else {
    drawBuilding(ctx, stage, shown, hidden, tick);
    if (stage !== 'topped') drawCrane(ctx, FOUND_H + shown.length * FLOOR_H, tick);
  }

  drawForeground(ctx, tick);
  drawLightShafts(ctx);

  if (stage === 'topped') drawCelebration(ctx, tick, completed);

  drawMotes(ctx, tick);
  drawVignette(ctx, w, h);

  // 调试快照（DEV 专用）：像素采样很容易把地台/坡屋顶的土色误判成墙面，
  // 直接暴露真实绘制参数，验证构图时用它，别靠猜颜色。
  if (import.meta.env.DEV) {
    (globalThis as unknown as Record<string, unknown>).__owScene = {
      tier: CURRENT_TIER.id,
      label: CURRENT_TIER.label,
      roof: CURRENT_TIER.roof,
      floors: floors.length,
      visualFloors: shown.length,
      visualShown: VISUAL_SHOWN,
      floorsPerVisual: FLOORS_PER_VISUAL,
      floorH: FLOOR_H,
      maxShown: MAX_SHOWN,
      bw: BW,
      bd: BD,
      footprintScale: CURRENT_TIER.footprintScale,
      /** 建筑顶面在屏幕上的 y */
      topScreenY: Math.round(OY + (BX + BY) * (TILE_H / 2) - (FOUND_H + shown.length * FLOOR_H)),
      /** 地面接触点 y */
      groundY: Math.round(OY + (BX + BW + BY + BD) * (TILE_H / 2) * 0.5),
      canvasH: h,
      // ── 几何全量：够在外面重算任何点的屏幕坐标，不用再猜 ──
      OX, OY, PLOT,
      bx: BX, by: BY, xR: BX + BW, yF: BY + BD,
      /** 楼体顶面（不含屋顶装饰）的等距世界高度 */
      topZ: FOUND_H + shown.length * FLOOR_H,
      foundH: FOUND_H,
    };
  }
}

/* ══════════════════════════ 天空 ══════════════════════════ */

function drawSky(
  ctx: CanvasRenderingContext2D,
  tick: number,
  w = W,
  h = H,
) {
  const stops = SKY.bands;
  const n = stops.length;
  // drawAll 已经把整个场景下移 extra，这里只需从 0 画到地平线（不要再叠加 -extra，
  // 否则天空被画成两倍高，地平线被推到画面 78% 的位置 —— 之前就是这个 bug）。
  const horizon = Math.round(h * 0.36);
  let y = 0;
  for (let i = 0; i < n; i++) {
    const nextY = Math.round(((i + 1) / n) * horizon);
    px(ctx, 0, y, w, nextY - y, stops[i]);
    y = nextY;
  }

  // 云：横向拉长的阶梯块，越远越淡（S3）
  cloud(ctx, 28 + ((tick / 40) % 12), 44, 1, 'rgba(255,255,255,0.55)');
  cloud(ctx, 190 + ((tick / 60) % 10), 34, 0.8, 'rgba(255,255,255,0.42)');
  cloud(ctx, 120 + ((tick / 80) % 8), 60, 0.6, 'rgba(255,240,220,0.35)');

  // 鸟：远处几个 V 形，缓慢横移
  const bx = (tick * 0.18) % (w + 40) - 20;
  bird(ctx, bx, 52);
  bird(ctx, bx + 14, 47);
  bird(ctx, bx + 26, 55);
}

function cloud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: string,
) {
  const u = Math.max(2, Math.round(5 * s));
  px(ctx, x, y + u, u * 6, u * 2, color);
  px(ctx, x + u, y, u * 4, u * 3, color);
  px(ctx, x + u * 3, y + u, u * 3, u * 2, color);
  px(ctx, x + u * 5, y + u * 1.5, u * 2, u * 1.5, color);
}

function bird(ctx: CanvasRenderingContext2D, x: number, y: number) {
  px(ctx, x, y, 2, 1, 'rgba(30,40,60,0.55)');
  px(ctx, x + 1, y - 1, 1, 1, 'rgba(30,40,60,0.55)');
  px(ctx, x + 2, y - 1, 1, 1, 'rgba(30,40,60,0.55)');
  px(ctx, x + 3, y, 2, 1, 'rgba(30,40,60,0.55)');
}

function drawSun(ctx: CanvasRenderingContext2D) {
  // 阶梯光晕（S5：像素画用硬边同心块，不用模糊）
  const rings: Array<[number, string]> = [
    [22, 'rgba(255,224,138,0.10)'],
    [16, 'rgba(255,232,160,0.14)'],
    [11, 'rgba(255,240,190,0.20)'],
  ];
  for (const [r, color] of rings) {
    px(ctx, SUN.x - r, SUN.y - r / 2, r * 2, r, color);
    px(ctx, SUN.x - r / 2, SUN.y - r, r, r * 2, color);
  }
  px(ctx, SUN.x - 6, SUN.y - 6, 12, 12, SKY.sunGlow);
  px(ctx, SUN.x - 4, SUN.y - 4, 8, 8, SKY.sunCore);
}

/* ══════════════════════════ 远景（S3） ══════════════════════════ */

function drawFarLayers(ctx: CanvasRenderingContext2D, h = H) {
  const hz = Math.round(h * 0.36);
  ridge(ctx, hz - 22, 26, 2.4, 0.4, FAR.mtnFar);
  ridge(ctx, hz - 10, 18, 3.1, 2.1, FAR.mtnMid);
  ridge(ctx, hz, 12, 4.6, 4.0, FAR.hillNear);
  ridgeEdge(ctx, hz, 12, 4.6, 4.0, FAR.hillEdge);
}

function ridge(
  ctx: CanvasRenderingContext2D,
  baseY: number,
  amp: number,
  freq: number,
  phase: number,
  color: string,
) {
  for (let x = 0; x < W; x++) {
    const t = x / W;
    const wave =
      0.5 * Math.sin(t * Math.PI * freq + phase) +
      0.32 * Math.sin(t * Math.PI * freq * 2.3 + phase * 1.7) +
      0.18 * Math.sin(t * Math.PI * freq * 4.1 + phase * 0.6);
    // 量化到 2px 台阶，避免斜坡过于平滑
    const h = Math.max(2, Math.round((0.5 + wave * 0.5) * amp / 2) * 2);
    const top = baseY - h;
    px(ctx, x, top, 1, baseY - top + 2, color);
  }
}

function ridgeEdge(
  ctx: CanvasRenderingContext2D,
  baseY: number,
  amp: number,
  freq: number,
  phase: number,
  color: string,
) {
  for (let x = 0; x < W; x++) {
    const t = x / W;
    const wave =
      0.5 * Math.sin(t * Math.PI * freq + phase) +
      0.32 * Math.sin(t * Math.PI * freq * 2.3 + phase * 1.7) +
      0.18 * Math.sin(t * Math.PI * freq * 4.1 + phase * 0.6);
    const h = Math.max(2, Math.round((0.5 + wave * 0.5) * amp / 2) * 2);
    px(ctx, x, baseY - h, 1, 1, color);
  }
}

/* ══════════════════════════ 地面场 ══════════════════════════ */

/**
 * 山脚到画面底部的地面。
 * 之前这块是空的（透明），导出后会被读成"一大片白"或"水面"。
 * 用三段绿色压出纵深，再撒草纹，地块就变成场地里的一块抬高的平台。
 */
function drawGroundPlane(
  ctx: CanvasRenderingContext2D,
  stage: ProjectStage,
  w = W,
  h = H,
) {
  const top = Math.round(h * 0.36);
  px(ctx, 0, top, w, 14, '#4f8443');
  px(ctx, 0, top + 14, w, 18, '#588f4a');
  px(ctx, 0, top + 32, w, Math.max(0, h - top - 32), '#4a7d40');

  // 草纹：沿画面横向的短横线，越靠下越密
  for (let i = 0; i < 120; i++) {
    const x = (i * 29 + 7) % w;
    const y = top + 4 + ((i * 17) % Math.max(1, h - top - 6));
    px(ctx, x, y, 2, 1, i % 3 === 0 ? '#6aa85a' : '#3f6f38');
  }

  // 空地时铺一小块碎石施工场（与地块同侧，不朝观众脚下延伸）
  if (stage === 'idle') {
    for (let i = 0; i < 26; i++) {
      const x = 196 + ((i * 13) % 78);
      const y = 162 + ((i * 7) % 26);
      px(ctx, x, y, 2, 1, i % 2 ? '#8a7a52' : '#9d8b5e');
    }
  }
}

/* ══════════════════════════ 地块 ══════════════════════════ */

function plotCorners(): { a: Pt; b: Pt; c: Pt; d: Pt } {
  return {
    a: iso(OX, OY, 0, 0, 0),
    b: iso(OX, OY, PLOT, 0, 0),
    c: iso(OX, OY, PLOT, PLOT, 0),
    d: iso(OX, OY, 0, PLOT, 0),
  };
}

function drawPlot(ctx: CanvasRenderingContext2D, stage: ProjectStage) {
  const { a, b, c, d } = plotCorners();

  // ── 地台整体投在草地上的影子（右下向，与建筑内影同一个方向） ──
  // 之前只有建筑 → 地块顶面的影，地台本身在草地上没有影，
  // 所以整块地「浮」在草坪上，这是 vision 读到「全场景没有投影」的真正原因。
  {
    // 影带要紧贴地台右下缘才会读成「压在地上」。
    // 之前整块平移 0.55 格（屏幕约 10px），影和地台之间露出草地，等于没有。
    // 现在分三层：紧贴的实心接触带 → 中段 → 外缘稀疏抖动，模拟半影。
    const drop = SOIL_H;
    // 只画地台右下的两条边投下的影（左上受光侧不投影）
    const shadowQuad = (ox: number, oy: number, col: string, dither: 1 | 2 | 3) => {
      const p1 = { x: b.x, y: b.y + drop };
      const p2 = { x: c.x, y: c.y + drop };
      const p3 = { x: c.x + ox, y: c.y + drop + oy };
      const p4 = { x: b.x + ox, y: b.y + drop + oy };
      fillQuad(ctx, [p1, p2, p3, p4], col, dither);
      const q1 = { x: c.x, y: c.y + drop };
      const q2 = { x: d.x, y: d.y + drop };
      const q3 = { x: d.x + ox, y: d.y + drop + oy };
      const q4 = { x: c.x + ox, y: c.y + drop + oy };
      fillQuad(ctx, [q1, q2, q3, q4], col, dither);
    };
    // 1) 紧贴的一档：5px 深实心
    shadowQuad(5, 3, 'rgba(20, 34, 26, 0.46)', 1);
    // 2) 中段：再推 6px，棋盘抖动
    shadowQuad(11, 6, 'rgba(20, 34, 26, 0.30)', 2);
    // 3) 外缘：再推 7px，稀疏
    shadowQuad(18, 10, 'rgba(20, 34, 26, 0.16)', 3);
  }

  // 土壤侧壁（厚度）：先画两侧，再盖上顶面
  fillQuad(ctx, [d, c, { x: c.x, y: c.y + SOIL_H }, { x: d.x, y: d.y + SOIL_H }], GROUND.soilL);
  fillQuad(ctx, [b, c, { x: c.x, y: c.y + SOIL_H }, { x: b.x, y: b.y + SOIL_H }], GROUND.soilR);

  // 顶面草地
  fillQuad(ctx, [a, b, c, d], GROUND.grassTop);

  // ── S4 边缘光要「走完整条受光轮廓」 ──
  // 之前亮边停在建筑上，地台是平的，光像在半空断掉。
  // 光源在左上来向，所以受光的是菱形「左上」两条边：a→d（左下边）和 d→c（左远边）。
  line(ctx, a.x, a.y, d.x, d.y + 0.5, 'rgba(255,246,208,0.5)');
  line(ctx, d.x, d.y, c.x, c.y, 'rgba(255,246,208,0.32)');

  // 土台左上棱：继续这条亮边，亮度递减（越往下离光越远）
  line(ctx, d.x, d.y, d.x, d.y + SOIL_H, 'rgba(255,246,208,0.26)');
  line(ctx, d.x, d.y + SOIL_H, c.x, c.y + SOIL_H, 'rgba(255,246,208,0.14)');

  // 草地纹理：沿两条等距轴撒点，形成网格感
  for (let i = 0; i < 46; i++) {
    const gx = ((i * 7) % (PLOT * 10)) / 10;
    const gy = ((i * 13) % (PLOT * 10)) / 10;
    const p = iso(OX, OY, gx, gy, 0);
    px(ctx, p.x, p.y, 2, 1, i % 3 === 0 ? GROUND.grassTopHi : GROUND.grassTopLo);
  }

  // 边缘高光（S4：朝向光源的边加亮）
  px(ctx, a.x, a.y, 1, 1, GROUND.grassTopHi);
  for (let i = 0; i <= PLOT * 16; i += 2) {
    const p = iso(OX, OY, i / 16, 0, 0);
    px(ctx, p.x, p.y, 1, 1, GROUND.grassTopHi);
  }

  // 空地状态：地块上画一圈虚线围挡
  if (stage === 'idle') {
    const m = 0.35;
    for (let t = m; t < PLOT - m; t += 0.35) {
      const p1 = iso(OX, OY, t, m, 0);
      const p2 = iso(OX, OY, t, PLOT - m, 0);
      px(ctx, p1.x, p1.y - 1, 1, 1, '#e8d9b0');
      px(ctx, p2.x, p2.y - 1, 1, 1, '#e8d9b0');
    }
  }
}

function drawContactShadow(ctx: CanvasRenderingContext2D) {
  // 光从左上来 → 影子朝右下。
  // 注意：只有沿「网格 x 轴」偏移，屏幕上才会同时往右和往下；
  // 在 x 和 y 上同时加同样的量，屏幕上会互相抵消，只剩竖直下移（之前就是这个错）。
  const sx = 0.42;
  const m = 0.22;
  const ax = iso(OX, OY, BX - m + sx, BY - m, 0);
  const bx = iso(OX, OY, BX + BW + m + sx, BY - m, 0);
  const cx = iso(OX, OY, BX + BW + m + sx, BY + BD + m, 0);
  const dx = iso(OX, OY, BX - m + sx, BY + BD + m, 0);
  // 边缘用抖动，中心实心 —— 像素画里表现半影的常规做法
  fillQuad(ctx, [ax, bx, cx, dx], LIGHT.shadow);
  fillQuad(ctx, [ax, bx, cx, dx], LIGHT.shadow, 2);
}

/* ══════════════════════════ 建筑（K2：三面） ══════════════════════════ */

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  stage: ProjectStage,
  shown: Floor[],
  hidden: number,
  tick: number,
) {
  const yFront = BY + BD; // 左面所在平面
  const xRight = BX + BW; // 右面所在平面

  // ── 地基 ──
  const fH = FOUND_H;
  fillQuad(
    ctx,
    [
      iso(OX, OY, BX - 0.1, yFront + 0.1, fH),
      iso(OX, OY, xRight + 0.1, yFront + 0.1, fH),
      iso(OX, OY, xRight + 0.1, yFront + 0.1, 0),
      iso(OX, OY, BX - 0.1, yFront + 0.1, 0),
    ],
    BUILD.concrete,
  );
  fillQuad(
    ctx,
    [
      iso(OX, OY, xRight + 0.1, BY - 0.1, fH),
      iso(OX, OY, xRight + 0.1, yFront + 0.1, fH),
      iso(OX, OY, xRight + 0.1, yFront + 0.1, 0),
      iso(OX, OY, xRight + 0.1, BY - 0.1, 0),
    ],
    BUILD.concreteLo,
  );
  // 地基顶面
  fillQuad(
    ctx,
    [
      iso(OX, OY, BX - 0.1, BY - 0.1, fH),
      iso(OX, OY, xRight + 0.1, BY - 0.1, fH),
      iso(OX, OY, xRight + 0.1, yFront + 0.1, fH),
      iso(OX, OY, BX - 0.1, yFront + 0.1, fH),
    ],
    BUILD.concreteHi,
  );

  if (stage === 'foundation' || shown.length === 0) {
    // 只有地基：露出待接的钢筋
    for (let i = 0; i < 4; i++) {
      const x = BX + 0.25 + i * 0.55;
      const p = iso(OX, OY, x, yFront, fH);
      px(ctx, p.x, p.y - 7, 1, 7, BUILD.steel);
      const q = iso(OX, OY, x, yFront, fH);
      px(ctx, q.x - 1, q.y - 8, 3, 1, BUILD.steel);
    }
    return;
  }

  // ── 逐层箱体 ──
  for (let i = 0; i < shown.length; i++) {
    const z0 = fH + i * FLOOR_H;
    const z1 = z0 + FLOOR_H;

    const tw = TIER_WALLS[CURRENT_TIER.id];

    // 右面（背光，偏冷）
    fillQuad(
      ctx,
      [
        iso(OX, OY, xRight, BY, z0),
        iso(OX, OY, xRight, yFront, z0),
        iso(OX, OY, xRight, yFront, z1),
        iso(OX, OY, xRight, BY, z1),
      ],
      i % 2 === 0 ? tw.right : tw.rightHi,
    );
    // 左面（受光，暖）
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX, yFront, z0),
        iso(OX, OY, xRight, yFront, z0),
        iso(OX, OY, xRight, yFront, z1),
        iso(OX, OY, BX, yFront, z1),
      ],
      i % 2 === 0 ? tw.left : tw.leftHi,
    );

    // 楼层板（分隔带）
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX, yFront, z1 - 2),
        iso(OX, OY, xRight, yFront, z1 - 2),
        iso(OX, OY, xRight, yFront, z1),
        iso(OX, OY, BX, yFront, z1),
      ],
      TRIM.slab,
    );
    fillQuad(
      ctx,
      [
        iso(OX, OY, xRight, BY, z1 - 2),
        iso(OX, OY, xRight, yFront, z1 - 2),
        iso(OX, OY, xRight, yFront, z1),
        iso(OX, OY, xRight, BY, z1),
      ],
      TRIM.slabLo,
    );
    // 板顶高光
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX, yFront, z1 - 1),
        iso(OX, OY, xRight, yFront, z1 - 1),
        iso(OX, OY, xRight, yFront, z1),
        iso(OX, OY, BX, yFront, z1),
      ],
      TRIM.slabHi,
    );

    // ── 墙根接触暗线：建筑「嵌」进地块，而不是「放」在上面 ──
  // 缺这一笔时 vision 每次都读成「悬浮 1-2px」。
  {
    const gy = yFront;
    const leftBase = iso(OX, OY, BX - 0.06, gy, fH);
    const rightBase = iso(OX, OY, xRight + 0.06, gy, fH);
    // 贴着墙脚压一条实暗线
    line(ctx, leftBase.x, leftBase.y + 1, rightBase.x, rightBase.y + 1, 'rgba(30,24,40,0.55)');
    // 再向外铺一层更淡的，做出 2px 的过渡
    line(ctx, leftBase.x, leftBase.y + 2, rightBase.x, rightBase.y + 2, 'rgba(30,24,40,0.26)');
    // 右面靠观众的那条底边同理（它落在另一个方向的地块面上）
    const rb1 = iso(OX, OY, xRight + 0.06, BY, fH);
    const rb2 = iso(OX, OY, xRight + 0.06, gy, fH);
    line(ctx, rb1.x, rb1.y + 1, rb2.x, rb2.y + 1, 'rgba(30,24,40,0.45)');
  }

  // ── S6 接触暗边：把两个面「压」成同一个物体 ──
    // 1) 左面与右面之间的竖棱（屏幕上是那条斜向上的边）
    const cornerBot = iso(OX, OY, xRight, yFront, z0);
    const cornerTop = iso(OX, OY, xRight, yFront, z1);
    line(ctx, cornerBot.x, cornerBot.y, cornerTop.x, cornerTop.y, LIGHT.aoStrong);
    // 2) 右面与背景的轮廓（背光面自身的边），比棱线弱一档
    line(
      ctx,
      iso(OX, OY, xRight, BY, z0).x,
      iso(OX, OY, xRight, BY, z0).y,
      iso(OX, OY, xRight, yFront, z0).x,
      iso(OX, OY, xRight, yFront, z0).y,
      LIGHT.ao,
    );
    // 3) 左面底边：墙面与楼层板的接缝，压暗才不会「浮」
    line(
      ctx,
      iso(OX, OY, BX, yFront, z0).x,
      iso(OX, OY, BX, yFront, z0).y,
      iso(OX, OY, xRight, yFront, z0).x,
      iso(OX, OY, xRight, yFront, z0).y,
      LIGHT.ao,
    );

    // 一层最前排给门，其余给窗
    const isGround = i === 0;
    drawFaceWindows(ctx, 'left', z0, isGround, stage === 'topped');
    drawFaceWindows(ctx, 'right', z0, false, stage === 'topped');

    // 施工态：脚手架包住「顶部若干层」，不是只包最顶一层。
    // 之前只包一层，20/30 层时读作"楼旁浮着几片网"。
  }

  const topZ = fH + shown.length * FLOOR_H;

  // 脚手架：在楼层循环外画一次，包住顶部若干层并高出作业面 4px。
  // 放在循环外是因为它要跨越多层，画在循环内会每层重复叠加、越来越糊。
  if (stage !== 'topped' && shown.length > 2) {
    const wrapFloors = shown.length <= 8 ? 2 : shown.length <= 14 ? 3 : 4;
    const sZ = fH + Math.max(0, shown.length - wrapFloors) * FLOOR_H;
    const eZ = topZ + 4;
    drawScaffold(ctx, 'left', sZ, eZ);
    drawScaffold(ctx, 'right', sZ, eZ);
  }

  // 已建层数木牌：显示**逻辑层数**（用户实际盖的层数），不是压缩后的视觉层数。
  // 之前传 shown.length，30 层时牌子上写的是视觉层数（20），被读成"标错了"。
  {
    const badge = groundPoint(-46, -6);
    const logicalFloors = shown.length * FLOORS_PER_VISUAL;
    drawFloorBadge(ctx, Math.min(logicalFloors, 99), hidden, badge.x, badge.y);
  }

  // ── 顶面 / 屋顶 ──
  // 铁律：**只有封顶（topped）之后才有屋顶。**
  // 之前的错：施工中也画形态屋顶，于是 30 层未封顶时楼顶已经是一个完整的
  // 金字塔冠 + 天线 + 旗，而它正下方的顶层还挂着脚手架 ——
  // 施工顺序反了（屋顶装饰不可能先于结构完成），读起来像"楼顶被提前装好"。
  // 施工中正确的形态：裸露的楼板 + 待接钢筋 + 黄色临边护栏，没有任何屋面材料。
  if (stage === 'topped') {
    drawRoof(ctx, topZ, tick);
  } else {
    const tw = TIER_WALLS[CURRENT_TIER.id];
    // 楼板顶面：**必须读成"没装修的混凝土板"**，不是完工屋面。
    // 之前用 BUILD.concreteHi（#c9c5c0 浅灰）整块平涂，明度太高、
    // 加上等距菱形轮廓，读作"一块浅灰成品坡屋面"。
    // 三道处理让它读成结构板：压暗一档、加分缝、四边压 AO。
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX, BY, topZ),
        iso(OX, OY, xRight, BY, topZ),
        iso(OX, OY, xRight, yFront, topZ),
        iso(OX, OY, BX, yFront, topZ),
      ],
      BUILD.concrete, // #a8a3a0：比墙面暗一档，明确是毛坯板
    );
    // 板顶两道浇筑分缝（沿 y 方向，等距下是斜线）
    for (let k = 1; k <= 2; k++) {
      const gx = BX + (BW * k) / 3;
      const p1 = iso(OX, OY, gx, BY, topZ);
      const p2 = iso(OX, OY, gx, yFront, topZ);
      line(ctx, p1.x, p1.y, p2.x, p2.y, BUILD.concreteLo);
    }
    // 四边 AO：板与墙的交界必须压暗，否则板"浮"在墙上
    {
      const a1 = iso(OX, OY, BX, yFront, topZ);
      const a2 = iso(OX, OY, xRight, yFront, topZ);
      const a3 = iso(OX, OY, xRight, BY, topZ);
      const a4 = iso(OX, OY, BX, BY, topZ);
      line(ctx, a1.x, a1.y, a2.x, a2.y, LIGHT.ao);
      line(ctx, a2.x, a2.y, a3.x, a3.y, LIGHT.ao);
      line(ctx, a3.x, a3.y, a4.x, a4.y, LIGHT.ao);
      line(ctx, a4.x, a4.y, a1.x, a1.y, LIGHT.ao);
    }

    // 待接钢筋：从板边竖起，顶端有弯钩
    const rebarCount = 5;
    for (let i = 0; i < rebarCount; i++) {
      const gx = BX + 0.22 + (i * (BW - 0.44)) / (rebarCount - 1);
      const p = iso(OX, OY, gx, yFront, topZ);
      px(ctx, p.x, p.y - 7, 1, 7, BUILD.steel);
      px(ctx, p.x - 1, p.y - 8, 3, 1, BUILD.steel); // 顶端弯钩
    }
    // 后排稀一点
    for (let i = 0; i < 3; i++) {
      const gx = BX + 0.35 + (i * (BW - 0.7)) / 2;
      const p = iso(OX, OY, gx, BY + 0.3, topZ);
      px(ctx, p.x, p.y - 5, 1, 5, BUILD.steel);
    }

    // 临边防护：黄色护栏沿受光两条边，立杆 + 两道横杆
    // （高层临边必须有防护，这也是"这层还在作业"的最强信号）
    const railH = 6;
    for (let t = 0; t <= 1.001; t += 0.2) {
      const gx = BX + t * BW;
      const p = iso(OX, OY, gx, yFront, topZ);
      px(ctx, p.x, p.y - railH, 1, railH, BUILD.crane);
    }
    for (const rh of [railH, railH - 3]) {
      const a = iso(OX, OY, BX, yFront, topZ + rh);
      const b = iso(OX, OY, xRight, yFront, topZ + rh);
      line(ctx, a.x, a.y, b.x, b.y, BUILD.crane);
    }
    // 右面同样的一道（短一些，只到转角）
    for (let t = 0; t <= 1.001; t += 0.34) {
      const gy = BY + t * BD;
      const p = iso(OX, OY, xRight, gy, topZ);
      px(ctx, p.x, p.y - railH, 1, railH, BUILD.craneLo);
    }
    const ra = iso(OX, OY, xRight, BY, topZ + railH);
    const rb = iso(OX, OY, xRight, yFront, topZ + railH);
    line(ctx, ra.x, ra.y, rb.x, rb.y, BUILD.craneLo);

    void tw;
  }

  // ── S4 边缘光：连续实线 + 远端衰减 ──
  // 之前的实现是每 2px 点一个 1px 点，缩小后读成「虚线」；
  // 星之海的做法是沿棱线画实线，越靠近光源越亮，远端换成半透明。
  // ── 光源在左上来向，受光棱是「朝左上」的那几条，不是朝观众的下缘 ──
  // 之前的错：把亮边画在 rimTopL.y（左面最靠观众的水平边）。
  // 那条边朝向观众脚下，光从左上打不到，读起来像从下往上打的补光，方向是反的。

  // 1) 顶面「后左」两条棱。注意 insets：顶面填充是从 iso(BX,BY) 开始的，
  //    直接画在角点上会被顶面第一行盖掉，所以要往里收 1px 沿边描。
  const topApex = iso(OX, OY, BX, BY, topZ); // 菱形最上顶点
  const topRight = iso(OX, OY, xRight, BY, topZ); // 右上角
  const topLeft = iso(OX, OY, BX, yFront, topZ); // 左下角
  // 上右棱（从顶点向右下）
  const nR = Math.round(topRight.x - topApex.x);
  for (let i = 0; i < nR; i++) {
    const t = i / Math.max(1, nR);
    const x = Math.round(topApex.x + i);
    const y = Math.round(topApex.y + i * 0.5);
    px(ctx, x, y, 1, 1, t < 0.62 ? LIGHT.rim : LIGHT.rimWarm);
  }
  // 上左棱（从顶点向左下）
  const nL = Math.round(topApex.x - topLeft.x);
  for (let i = 0; i < nL; i++) {
    const t = i / Math.max(1, nL);
    const x = Math.round(topApex.x - i);
    const y = Math.round(topApex.y + i * 0.5);
    px(ctx, x, y, 1, 1, t < 0.5 ? LIGHT.rim : t < 0.8 ? LIGHT.rimWarm : LIGHT.rimSoft);
  }

  // 2) 左面左侧竖棱（正对光源）：整条亮
  const rimVert = iso(OX, OY, BX, yFront, fH);
  const rimVertTop = iso(OX, OY, BX, yFront, topZ);
  px(ctx, rimVert.x, rimVertTop.y, 1, rimVert.y - rimVertTop.y + 1, LIGHT.rim);
  px(ctx, rimVert.x + 1, rimVertTop.y, 1, rimVert.y - rimVertTop.y + 1, LIGHT.rimSoft);
}

function drawFaceWindows(
  ctx: CanvasRenderingContext2D,
  face: 'left' | 'right',
  z0: number,
  isGround: boolean,
  lit: boolean,
) {
  const yFront = BY + BD;
  const xRight = BX + BW;
  const spec = CURRENT_TIER;
  const glass = TIER_GLASS[spec.id];
  // 窗高/窗台必须按层高缩放：30 层压缩后 FLOOR_H 只有 5px，
  // 写死 winH=5 + v0=3.2 会让窗户伸出本层，串到上一层去。
  const winH = Math.max(1, Math.min(5, FLOOR_H - 3));
  const v0 = Math.max(0.6, Math.min(3.2, FLOOR_H * 0.24));

  // 立面语言由形态决定：
  //   punched  独立开窗（小平房）
  //   band     水平带窗（公寓）
  //   curtain  幕墙格（办公楼）
  //   glass    连续玻璃（写字楼/摩天楼）
  const mode = spec.facade;
  const count = spec.windowsPerFloor;

  // ── ribbon：竖向细长窗（摩天楼）──
  // 和横带窗形成明确对比：竖条让楼显得更高，横条让它显得更宽。
  if (mode === 'ribbon') {
    const n = count;
    const w = Math.max(0.05, (BW * 0.86) / (n * 2 - 1));
    const top = z0 + Math.max(0.4, FLOOR_H * 0.18);
    const bot = z0 + FLOOR_H - Math.max(0.4, FLOOR_H * 0.14);
    if (bot > top) {
      for (let k = 0; k < n; k++) {
        // 必须加 BX 基址：u 是网格绝对坐标，不是相对楼体的偏移。
        // 之前从 0.07 起算，高层时 BX≈1.0，窗户被画到楼体外的草地上。
        const u0 = BX + 0.07 + k * (w * 2);
        const u1 = u0 + w;
        const q =
          face === 'left'
            ? [
                iso(OX, OY, u0, yFront, top),
                iso(OX, OY, u1, yFront, top),
                iso(OX, OY, u1, yFront, bot),
                iso(OX, OY, u0, yFront, bot),
              ]
            : [
                iso(OX, OY, xRight, u0, top),
                iso(OX, OY, xRight, u1, top),
                iso(OX, OY, xRight, u1, bot),
                iso(OX, OY, xRight, u0, bot),
              ];
        fillQuad(ctx, q, lit && face === 'left' ? glass.lit : glass.glass);
      }
    }
    return;
  }

  // ── grid：方点窗阵列（写字楼）──
  if (mode === 'grid') {
    const n = count;
    const w = (BW * 0.8) / (n * 1.6);
    const top = z0 + Math.max(0.4, FLOOR_H * 0.2);
    const bot = z0 + FLOOR_H - Math.max(0.4, FLOOR_H * 0.16);
    if (bot > top) {
      for (let k = 0; k < n; k++) {
        const u0 = BX + 0.06 + k * (w * 1.6);
        const u1 = u0 + w;
        const q =
          face === 'left'
            ? [
                iso(OX, OY, u0, yFront, top),
                iso(OX, OY, u1, yFront, top),
                iso(OX, OY, u1, yFront, bot),
                iso(OX, OY, u0, yFront, bot),
              ]
            : [
                iso(OX, OY, xRight, u0, top),
                iso(OX, OY, xRight, u1, top),
                iso(OX, OY, xRight, u1, bot),
                iso(OX, OY, xRight, u0, bot),
              ];
        fillQuad(ctx, q, glass.frame);
        const ins = 0.015;
        const g =
          face === 'left'
            ? [
                iso(OX, OY, u0 + ins, yFront, top + 0.3),
                iso(OX, OY, u1 - ins, yFront, top + 0.3),
                iso(OX, OY, u1 - ins, yFront, bot - 0.3),
                iso(OX, OY, u0 + ins, yFront, bot - 0.3),
              ]
            : [
                iso(OX, OY, xRight, u0 + ins, top + 0.3),
                iso(OX, OY, xRight, u1 - ins, top + 0.3),
                iso(OX, OY, xRight, u1 - ins, bot - 0.3),
                iso(OX, OY, xRight, u0 + ins, bot - 0.3),
              ];
        fillQuad(ctx, g, lit && face === 'left' ? glass.lit : glass.glass);
      }
    }
    return;
  }

  // 玻璃面：一条连续的幕墙，只在竖直方向分格
  if (mode === 'curtain') {
    const u0 = BX + 0.14;
    const u1 = BX + BW - 0.14;
    const top = z0 + v0;
    const bot = z0 + FLOOR_H - Math.max(0.5, FLOOR_H * 0.16);
    if (bot > top) {
      const quad =
        face === 'left'
          ? [
              iso(OX, OY, u0, yFront, top),
              iso(OX, OY, u1, yFront, top),
              iso(OX, OY, u1, yFront, bot),
              iso(OX, OY, u0, yFront, bot),
            ]
          : [
              iso(OX, OY, xRight, u0, top),
              iso(OX, OY, xRight, u1, top),
              iso(OX, OY, xRight, u1, bot),
              iso(OX, OY, xRight, u0, bot),
            ];
      fillQuad(ctx, quad, face === 'left' ? glass.glass : glass.frame);
      // 竖框：curtain 每格都画，glass 隔一格
      const step = mode === 'curtain' ? 1 : 2;
      for (let k = 0; k <= count; k += step) {
        const u = u0 + ((u1 - u0) * k) / count;
        const a =
          face === 'left' ? iso(OX, OY, u, yFront, top) : iso(OX, OY, xRight, u, top);
        const b =
          face === 'left' ? iso(OX, OY, u, yFront, bot) : iso(OX, OY, xRight, u, bot);
        line(ctx, a.x, a.y, b.x, b.y, glass.frame);
      }
      // 楼层线
      const la =
        face === 'left' ? iso(OX, OY, u0, yFront, bot) : iso(OX, OY, xRight, u0, bot);
      const lb =
        face === 'left' ? iso(OX, OY, u1, yFront, bot) : iso(OX, OY, xRight, u1, bot);
      line(ctx, la.x, la.y, lb.x, lb.y, glass.frame);
      // 点亮：幕墙整体泛暖光，不做单窗
      if (lit && face === 'left') {
        for (let y = Math.round(top) + 2; y < bot; y += 3) {
          px(ctx, Math.round((la.x + lb.x) / 2) - 1, y, 2, 1, glass.lit);
        }
      }
    }
    return;
  }

  // 带窗：一整条横向窗带
  if (mode === 'band') {
    const u0 = BX + 0.18;
    const u1 = BX + BW - 0.18;
    const top = z0 + v0 + 0.6;
    const bot = z0 + v0 + winH - 0.4;
    const quad =
      face === 'left'
        ? [
            iso(OX, OY, u0, yFront, top),
            iso(OX, OY, u1, yFront, top),
            iso(OX, OY, u1, yFront, bot),
            iso(OX, OY, u0, yFront, bot),
          ]
        : [
            iso(OX, OY, xRight, u0, top),
            iso(OX, OY, xRight, u1, top),
            iso(OX, OY, xRight, u1, bot),
            iso(OX, OY, xRight, u0, bot),
          ];
    fillQuad(ctx, quad, glass.frame);
    const inner =
      face === 'left'
        ? [
            iso(OX, OY, u0 + 0.05, yFront, top + 0.35),
            iso(OX, OY, u1 - 0.05, yFront, top + 0.35),
            iso(OX, OY, u1 - 0.05, yFront, bot - 0.35),
            iso(OX, OY, u0 + 0.05, yFront, bot - 0.35),
          ]
        : [
            iso(OX, OY, xRight, u0 + 0.05, top + 0.35),
            iso(OX, OY, xRight, u1 - 0.05, top + 0.35),
            iso(OX, OY, xRight, u1 - 0.05, bot - 0.35),
            iso(OX, OY, xRight, u0 + 0.05, bot - 0.35),
          ];
    fillQuad(ctx, inner, lit ? glass.lit : glass.glass);
    return;
  }

  // punched：独立开窗（原来的做法）
  const winW = Math.min(0.34, (BW * 0.8) / count);
  const gap = (BW - winW * count) / (count + 1);
  for (let i = 0; i < count; i++) {
    const u0 = BX + gap + i * (winW + gap);
    const u1 = u0 + winW;
    if (isGround && i === Math.floor(count / 2)) continue;

    const quad =
      face === 'left'
        ? [
            iso(OX, OY, u0, yFront, z0 + v0),
            iso(OX, OY, u1, yFront, z0 + v0),
            iso(OX, OY, u1, yFront, z0 + v0 + winH),
            iso(OX, OY, u0, yFront, z0 + v0 + winH),
          ]
        : [
            iso(OX, OY, xRight, u0, z0 + v0),
            iso(OX, OY, xRight, u1, z0 + v0),
            iso(OX, OY, xRight, u1, z0 + v0 + winH),
            iso(OX, OY, xRight, u0, z0 + v0 + winH),
          ];

    fillQuad(ctx, quad, glass.frame);
    const inset = 0.03;
    const inner =
      face === 'left'
        ? [
            iso(OX, OY, u0 + inset, yFront, z0 + v0 + 0.4),
            iso(OX, OY, u1 - inset, yFront, z0 + v0 + 0.4),
            iso(OX, OY, u1 - inset, yFront, z0 + v0 + winH - 0.4),
            iso(OX, OY, u0 + inset, yFront, z0 + v0 + winH - 0.4),
          ]
        : [
            iso(OX, OY, xRight, u0 + inset, z0 + v0 + 0.4),
            iso(OX, OY, xRight, u1 - inset, z0 + v0 + 0.4),
            iso(OX, OY, xRight, u1 - inset, z0 + v0 + winH - 0.4),
            iso(OX, OY, xRight, u0 + inset, z0 + v0 + winH - 0.4),
          ];
    fillQuad(ctx, inner, lit ? glass.lit : glass.glass);
  }

  // 门（仅一层）
  if (isGround) {
    const dx0 = BW / 2 - 0.22;
    const dx1 = dx0 + 0.44;
    const dh = 6;
    const door =
      face === 'left'
        ? [
            iso(OX, OY, dx0, yFront, z0),
            iso(OX, OY, dx1, yFront, z0),
            iso(OX, OY, dx1, yFront, z0 + dh),
            iso(OX, OY, dx0, yFront, z0 + dh),
          ]
        : [
            iso(OX, OY, xRight, dx0, z0),
            iso(OX, OY, xRight, dx1, z0),
            iso(OX, OY, xRight, dx1, z0 + dh),
            iso(OX, OY, xRight, dx0, z0 + dh),
          ];
    if (face === 'left') fillQuad(ctx, door, glass.frame);
  }
}

/**
 * 脚手架：紧贴楼体、包住在建段、有连墙杆 —— "在建"的视觉证据。
 *
 * 修过三次的坑：
 *  ① 只包最顶一层 → 20/30 层读作"楼旁浮着几片网"；
 *  ② 立杆直接落在 BX/BW 边界 → 与墙面同为一条线，反而看不出附着；
 *     真实脚手架是**贴在墙外 0.06 格**的一层薄壳，所以要和墙有"面"的区分；
 *  ③ 没有连墙杆 → 无论怎么画都像独立塔架。
 *
 * 现在：立杆在墙外 0.06 格，每层打连墙杆回到墙面，并加对角斜撑。
 */
const SCAFFOLD_GAP = 0.06; // 脚手架与墙面之间的净距（网格单位）

function drawScaffold(
  ctx: CanvasRenderingContext2D,
  face: 'left' | 'right',
  z0: number,
  z1: number,
) {
  const g = SCAFFOLD_GAP;
  const xRight = BX + BW;
  // 左面在 +y 方向外扩，右面在 +x 方向外扩
  const yFront = BY + BD + g;
  const xOut = xRight + g;
  const posts = 4;

  // 立杆：2px 粗，从架底到架顶
  for (let i = 0; i <= posts; i++) {
    const t = i / posts;
    const a =
      face === 'left'
        ? iso(OX, OY, BX + t * BW, yFront, z0)
        : iso(OX, OY, xOut, BY + t * BD, z0);
    const b =
      face === 'left'
        ? iso(OX, OY, BX + t * BW, yFront, z1)
        : iso(OX, OY, xOut, BY + t * BD, z1);
    line(ctx, a.x, a.y, b.x, b.y, BUILD.scaffold);
    line(ctx, a.x + 1, a.y, b.x + 1, b.y, BUILD.scaffold);
  }

  // 横杆 + 安全网 + 连墙杆：每视觉层一组
  const stepZ = Math.max(5, FLOOR_H);
  for (let zz = z0 + 2; zz <= z1; zz += stepZ) {
    const a =
      face === 'left' ? iso(OX, OY, BX, yFront, zz) : iso(OX, OY, xOut, BY, zz);
    const b =
      face === 'left'
        ? iso(OX, OY, xRight, yFront, zz)
        : iso(OX, OY, xOut, BY + BD, zz);
    line(ctx, a.x, a.y, b.x, b.y, BUILD.scaffold);
    line(ctx, a.x, a.y + 1, b.x, b.y + 1, BUILD.scaffold);

    // 安全网
    fillQuad(
      ctx,
      [
        { x: a.x, y: a.y + 1 },
        { x: b.x, y: b.y + 1 },
        { x: b.x, y: b.y + 3 },
        { x: a.x, y: a.y + 3 },
      ],
      'rgba(232,168,60,0.18)',
      2,
    );

    // 连墙杆：从立杆打到墙面上（这段"短路"是脚手架附着的唯一视觉证据）
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      const outer =
        face === 'left'
          ? iso(OX, OY, BX + t * BW, yFront, zz)
          : iso(OX, OY, xOut, BY + t * BD, zz);
      const wall =
        face === 'left'
          ? iso(OX, OY, BX + t * BW, BY + BD, zz)
          : iso(OX, OY, xRight, BY + t * BD, zz);
      line(ctx, outer.x, outer.y, wall.x, wall.y, BUILD.scaffold);
    }
  }

  // 对角斜撑：斜杆是脚手架区别于"一排竖棍"的关键特征
  const braceStep = Math.max(10, FLOOR_H * 2);
  for (let zz = z0 + 1; zz + braceStep <= z1; zz += braceStep) {
    for (let i = 0; i < posts; i++) {
      const t0 = i / posts;
      const t1 = (i + 1) / posts;
      const pTop =
        face === 'left'
          ? iso(OX, OY, BX + t0 * BW, yFront, zz + braceStep)
          : iso(OX, OY, xOut, BY + t0 * BD, zz + braceStep);
      const pBot =
        face === 'left'
          ? iso(OX, OY, BX + t1 * BW, yFront, zz)
          : iso(OX, OY, xOut, BY + t1 * BD, zz);
      line(ctx, pTop.x, pTop.y, pBot.x, pBot.y, BUILD.scaffold);
    }
  }
}

function drawFloorBadge(
  ctx: CanvasRenderingContext2D,
  count: number,
  hidden: number,
  postX: number,
  groundY: number,
) {
  const txt = String(count);
  const digitW = 3;
  const gap = 1;
  const innerW = txt.length * digitW + (txt.length - 1) * gap;
  const plateW = innerW + 4;
  const plateH = 9;

  // 立在地上的小木牌：柱子在草皮上，牌子正对镜头（等距里正对镜头的牌是合法矩形）
  const postTop = groundY - 14;
  // 柱子必须 2px（受光 + 背光）并带一个小基座。
  // 之前只有 1px 宽 14px 高，缩到手机尺寸就是一条来路不明的棕色竖线。
  px(ctx, postX - 1, postTop, 2, 14, '#5a3b24');
  px(ctx, postX - 1, postTop, 1, 14, '#8a6242'); // 受光侧提亮
  px(ctx, postX - 2, groundY - 1, 4, 1, '#3d3126'); // 落地基座（压住草皮）

  const x = Math.round(postX - plateW / 2);
  const y = postTop - plateH + 1;

  // 牌面：深底 + 浅描边
  px(ctx, x - 1, y - 1, plateW + 2, plateH + 2, '#2a2118');
  px(ctx, x, y, plateW, plateH, '#3d3126');
  px(ctx, x, y, plateW, 1, '#5a4a38');

  let dx = x + 2;
  for (const ch of txt) {
    drawDigit(ctx, dx, y + 2, ch, '#ffd97a');
    dx += digitW + gap;
  }

  // 超出视野的层数：牌子上方再挂一个小牌 +N
  if (hidden > 0) {
    const bx = x - 15;
    const by = y - 11;
    px(ctx, bx - 1, by - 1, 14, plateH + 2, '#2a2118');
    px(ctx, bx, by, 12, plateH, '#3d3126');
    px(ctx, bx + 1, by + 4, 3, 1, '#ffd97a');
    px(ctx, bx + 2, by + 3, 1, 3, '#ffd97a');
    drawDigit(ctx, bx + 6, by + 2, String(hidden), '#ffd97a');
  }
}

/* ══════════════════════════ 屋顶 ══════════════════════════ */

function drawRoof(ctx: CanvasRenderingContext2D, topZ: number, tick: number) {
  const xR = BX + BW; // 网格右缘
  const yF = BY + BD; // 网格前缘
  const kind = CURRENT_TIER.roof;
  const tw = TIER_WALLS[CURRENT_TIER.id];
  const eave = 0.14; // 出檐（网格单位）

  // 统一的屋面配色：随形态由砖红走到冷灰
  const sh = ROOF_SHADE[CURRENT_TIER.id];

  // ═══════════ 坡屋顶（小平房 / 公寓）：必须画全四个面 ═══════════
  // 之前的致命错误：只画了「前坡 + 右山墙」，后坡与左山墙完全没画。
  // 等距视角下后坡从屋脊往右后延伸，那块空缺直接露出楼板顶面 ——
  // 于是整栋房子看起来屋顶塌了一半，最亮的那块其实是楼板。
  //
  // 坡屋顶在等距下的正确构造（屋脊沿 x 轴，即左右方向）：
  //   A: 左端檐角 (x0, yRear)  B: 左端檐角 (x0, yFront)
  //   C: 右端檐角 (x1, yFront)  D: 右端檐角 (x1, yRear)
  //   屋脊两点 R1=(x0, yMid, +h)  R2=(x1, yMid, +h)
  //   前坡 = B, C, R2, R1   （朝观众，最亮）
  //   后坡 = D, A, R1, R2   （背观众，可见但更暗）
  //   左山墙 = A, B, R1     （三角，侧光）
  //   右山墙 = C, D, R2     （三角，背光）
  if (kind === 'gable' || kind === 'hip') {
    const tall = kind === 'gable';
    const rh = tall ? 13 : 5;
    const over = tall ? eave : 0.1;

    const x0 = BX - over;
    const x1 = xR + over;
    const yF0 = yF + over;
    const yB0 = BY - over;
    const yMid = (yF0 + yB0) / 2;

    // 四坡顶（hip）没有山墙，屋脊缩短，两端各有一个三角坡面
    const shorten = tall ? 0 : BW * 0.28;
    const rx0 = x0 + shorten;
    const rx1 = x1 - shorten;

    const A = iso(OX, OY, x0, yB0, topZ); // 左后檐角
    const Bp = iso(OX, OY, x0, yF0, topZ); // 左前檐角
    const C = iso(OX, OY, x1, yF0, topZ); // 右前檐角
    const D = iso(OX, OY, x1, yB0, topZ); // 右后檐角
    const R1 = iso(OX, OY, rx0, yMid, topZ + rh); // 屋脊左端
    const R2 = iso(OX, OY, rx1, yMid, topZ + rh); // 屋脊右端

    // ① 前坡（朝观众，受光最多）
    fillQuad(ctx, [Bp, C, R2, R1], sh.roofFront);
    // ② 后坡（背观众，等距下必须画，否则屋顶塌陷）
    fillQuad(ctx, [D, A, R1, R2], sh.roofBack);
    // ③④ 两端：gable 是竖直山墙三角，hip 是斜坡三角
    if (tall) {
      fillQuad(ctx, [A, Bp, R1], sh.gableLeft);
      fillQuad(ctx, [C, D, R2], sh.gableRight);
    } else {
      // hip：两端各是一个从檐角收到屋脊端点的坡面
      fillQuad(ctx, [A, Bp, R1], sh.roofFront);
      fillQuad(ctx, [C, D, R2], sh.roofRight);
    }

    // 屋脊压顶：有厚度的脊（2px），不是 1px 亮线
    for (let k = 0; k < (tall ? 2 : 1); k++) {
      line(ctx, R1.x, R1.y + k, R2.x, R2.y + k, k === 0 ? sh.ridgeHi : sh.ridge);
    }
    // 檐口封板：沿前檐与右檐压一条深色，把屋顶"坐"在墙上
    line(ctx, Bp.x, Bp.y, C.x, C.y, sh.eaveLine);
    line(ctx, C.x, C.y, D.x, D.y, sh.eaveLine);
    // 左檐口（背光侧，更暗）
    line(ctx, A.x, A.y, Bp.x, Bp.y, sh.eaveLine);

    drawFlag(ctx, topZ + rh, tick);
    return;
  }

  // ═══════════ 平顶 + 女儿墙（办公/写字楼/摩天楼）═══════════
  // 女儿墙必须有厚度：内墙 + 压顶 + 前沿立面三部分，
  // 之前只在顶面描了一条线，读作"画上去的线"而不是结构。
  if (kind === 'flat' || kind === 'parapet') {
    const capH = kind === 'parapet' ? 4 : 2;
    const t = kind === 'parapet' ? 0.09 : 0.05; // 墙厚（网格单位）

    // 屋面板顶面（略内缩，给女儿墙留出台面）
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX + t, BY + t, topZ),
        iso(OX, OY, xR - t, BY + t, topZ),
        iso(OX, OY, xR - t, yF - t, topZ),
        iso(OX, OY, BX + t, yF - t, topZ),
      ],
      tw.top,
    );

    // 女儿墙：用 isoBox 建三段（前 / 右 / 左），每段都有顶面与立面
    // 前墙（沿 x 方向）
    isoBox(ctx, OX, OY, BX, yF - t, BW, t, capH, topZ,
      { top: tw.topHi, left: tw.left, right: tw.right });
    // 右墙（沿 y 方向）
    isoBox(ctx, OX, OY, xR - t, BY, t, BD, capH, topZ,
      { top: tw.topHi, left: tw.leftHi, right: tw.right });
    // 左墙
    isoBox(ctx, OX, OY, BX, BY, t, BD, capH, topZ,
      { top: tw.topHi, left: tw.left, right: tw.rightHi });

    // 压顶高光：前墙顶边（受光）
    const c1 = iso(OX, OY, BX, yF - t, topZ + capH);
    const c2 = iso(OX, OY, xR, yF - t, topZ + capH);
    line(ctx, c1.x, c1.y, c2.x, c2.y, LIGHT.rim);

    if (kind === 'parapet') {
      // 出屋面楼梯间：真正的盒子（三维），不是矩形贴片
      const sxw = BW * 0.34;
      const sxd = BD * 0.3;
      const sx = BX + BW * 0.5;
      const sy = BY + BD * 0.22;
      isoBox(ctx, OX, OY, sx, sy, sxw, sxd, 10, topZ,
        { top: tw.topHi, left: tw.leftHi, right: tw.right });
      // 楼梯间小门（贴在前左面）
      const dm = iso(OX, OY, sx + sxw * 0.2, sy + sxd, topZ + 5);
      px(ctx, dm.x - 1, dm.y - 4, 3, 4, tw.rightHi);
      // 空调机组：两个小盒子
      for (let k = 0; k < 2; k++) {
        isoBox(ctx, OX, OY, BX + 0.22 + k * 0.3, BY + 0.2, 0.16, 0.16, 4, topZ,
          { top: BUILD.concreteHi, left: BUILD.concrete, right: BUILD.concreteLo });
      }
    }
    drawFlag(ctx, topZ + capH, tick);
    return;
  }

  // ═══════════ 退台（高级写字楼 20 层）：层层收进，顶部是平台 ═══════════
  // 与 30 层的「冠顶 + 桅杆」明确区分：这里是**逐级退台到平顶**，
  // 没有尖锥、没有桅杆，靠"阶梯感"表达高度，而不是靠尖。
  // 之前 20 层和 30 层都用锥顶，屋顶几乎可以互换，五档读不出五个。
  if (kind === 'setback') {
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX, BY, topZ),
        iso(OX, OY, xR, BY, topZ),
        iso(OX, OY, xR, yF, topZ),
        iso(OX, OY, BX, yF, topZ),
      ],
      tw.top,
    );
    // 女儿墙
    {
      const capH = 3;
      const t = 0.07;
      isoBox(ctx, OX, OY, BX, yF - t, BW, t, capH, topZ,
        { top: tw.topHi, left: tw.left, right: tw.right });
      isoBox(ctx, OX, OY, xR - t, BY, t, BD, capH, topZ,
        { top: tw.topHi, left: tw.leftHi, right: tw.right });
      isoBox(ctx, OX, OY, BX, BY, t, BD, capH, topZ,
        { top: tw.topHi, left: tw.left, right: tw.rightHi });
    }

    // 三级退台：每级一个盒子，占地逐级收 ~22%，高度 8~10px。
    // 关键：每级都要有完整的「顶面 + 左面 + 右面」，否则读作平面贴片。
    const cxg = BX + BW / 2;
    const cyg = BY + BD / 2;
    const levels = [
      { k: 0.74, h: 9 },
      { k: 0.52, h: 9 },
      { k: 0.32, h: 8 },
    ];
    let z = topZ;
    for (let s = 0; s < levels.length; s++) {
      const sw = BW * levels[s].k;
      const sd = BD * levels[s].k;
      isoBox(
        ctx, OX, OY,
        cxg - sw / 2, cyg - sd / 2, sw, sd, levels[s].h, z,
        { top: tw.topHi, left: s % 2 ? tw.leftHi : tw.left, right: tw.right },
      );
      // 每级顶面后棱的受光高光 —— 阶梯"边界"必须靠这条亮线才读得出层级
      const g1 = iso(OX, OY, cxg - sw / 2, cyg - sd / 2, z + levels[s].h);
      const g2 = iso(OX, OY, cxg + sw / 2, cyg - sd / 2, z + levels[s].h);
      line(ctx, g1.x, g1.y, g2.x, g2.y, LIGHT.rimWarm);
      // 每级前沿的暗线（阴影分界，比色差更可靠）
      const d1 = iso(OX, OY, cxg - sw / 2, cyg + sd / 2, z + levels[s].h);
      const d2 = iso(OX, OY, cxg + sw / 2, cyg + sd / 2, z + levels[s].h);
      line(ctx, d1.x, d1.y, d2.x, d2.y, 'rgba(20,28,40,0.40)');
      z += levels[s].h;
    }

    // 顶上一个小机房（收头），不再长尖塔
    const topW = BW * 0.16;
    const topD = BD * 0.16;
    isoBox(ctx, OX, OY, cxg - topW / 2, cyg - topD / 2, topW, topD, 5, z,
      { top: BUILD.concreteHi, left: BUILD.concrete, right: BUILD.concreteLo });

    drawFlag(ctx, z + 5, tick);
    return;
  }

  // ═══════════ 尖顶（保留：给未来的更高的形态用）═══════════
  if (kind === 'spire') {
    // 屋面板
    fillQuad(
      ctx,
      [
        iso(OX, OY, BX, BY, topZ),
        iso(OX, OY, xR, BY, topZ),
        iso(OX, OY, xR, yF, topZ),
        iso(OX, OY, BX, yF, topZ),
      ],
      tw.top,
    );
    // 女儿墙（与 office 同一套，只是更薄）
    {
      const capH = 3;
      const t = 0.07;
      isoBox(ctx, OX, OY, BX, yF - t, BW, t, capH, topZ,
        { top: tw.topHi, left: tw.left, right: tw.right });
      isoBox(ctx, OX, OY, xR - t, BY, t, BD, capH, topZ,
        { top: tw.topHi, left: tw.leftHi, right: tw.right });
      isoBox(ctx, OX, OY, BX, BY, t, BD, capH, topZ,
        { top: tw.topHi, left: tw.left, right: tw.rightHi });
      const c1 = iso(OX, OY, BX, yF - t, topZ + capH);
      const c2 = iso(OX, OY, xR, yF - t, topZ + capH);
      line(ctx, c1.x, c1.y, c2.x, c2.y, LIGHT.rim);
    }
    // 两级退台：盒子逐级缩小、抬高，每级都有完整的三个面
    const cxg = BX + BW / 2;
    const cyg = BY + BD / 2;
    const s1w = BW * 0.58;
    const s1d = BD * 0.58;
    isoBox(ctx, OX, OY, cxg - s1w / 2, cyg - s1d / 2, s1w, s1d, 7, topZ,
      { top: tw.topHi, left: tw.leftHi, right: tw.right });

    const s2w = BW * 0.36;
    const s2d = BD * 0.36;
    const s2z = topZ + 7;
    isoBox(ctx, OX, OY, cxg - s2w / 2, cyg - s2d / 2, s2w, s2d, 7, s2z,
      { top: tw.topHi, left: tw.leftHi, right: tw.right });

    // 锥形塔尖：用「逐层缩小的菱形」堆出来 —— 等距锥体必须是菱形截面收分，
    // 不是一条竖直细杆，也不是左右对称的平面三角形。
    const spireBaseZ = s2z + 7;
    const spireH = 26;
    const bw2 = BW * 0.2; // 锥底半径（网格）
    const bd2 = BD * 0.2;
    for (let i = 0; i < spireH; i++) {
      const k = 1 - i / spireH;
      const w = bw2 * k;
      const d = bd2 * k;
      const z = spireBaseZ + i;
      const pRight = iso(OX, OY, cxg + w, cyg - d, z);
      const pFront = iso(OX, OY, cxg + w, cyg + d, z);
      const pLeft = iso(OX, OY, cxg - w, cyg + d, z);
      // 每层一个极扁的盒子 = 一圈壳，两侧不同明度 → 自然形成锥面明暗
      fillQuad(ctx, [pLeft, pFront, iso(OX, OY, cxg + w * (k - 0.01), cyg + d * (k - 0.01), z + 1), iso(OX, OY, cxg - w * (k - 0.01), cyg + d * (k - 0.01), z + 1)],
        i < 2 ? LIGHT.rim : tw.leftHi);
      fillQuad(ctx, [pFront, pRight, iso(OX, OY, cxg + w * (k - 0.01), cyg - d * (k - 0.01), z + 1), iso(OX, OY, cxg + w * (k - 0.01), cyg + d * (k - 0.01), z + 1)],
        tw.right);
    }
    // 塔尖尖顶 + 航空障碍灯
    const tip = iso(OX, OY, cxg, cyg, spireBaseZ + spireH);
    px(ctx, tip.x, tip.y - 1, 1, 3, BUILD.steel);
    const blink = Math.floor(tick / 20) % 2 === 0;
    if (blink) px(ctx, tip.x, tip.y - 3, 1, 2, '#ff4a4a');
    // 封顶旗：挂在锥体腰部（塔尖已有天线，旗挂下面一级，不打架）
    drawFlag(ctx, spireBaseZ + 4, tick);
    return;
  }

  // ═══════════ 冠顶（摩天楼）：女儿墙 + 三级退台 + 桅杆 ═══════════
  fillQuad(
    ctx,
    [
      iso(OX, OY, BX, BY, topZ),
      iso(OX, OY, xR, BY, topZ),
      iso(OX, OY, xR, yF, topZ),
      iso(OX, OY, BX, yF, topZ),
    ],
    tw.top,
  );

  // 女儿墙：摩天楼也有，而且要有厚度 —— 之前这一档完全没画，
  // 屋顶平台边缘只是一条描边，读作"纸片"。
  {
    const capH = 3;
    const t = 0.07;
    isoBox(ctx, OX, OY, BX, yF - t, BW, t, capH, topZ,
      { top: tw.topHi, left: tw.left, right: tw.right });
    isoBox(ctx, OX, OY, xR - t, BY, t, BD, capH, topZ,
      { top: tw.topHi, left: tw.leftHi, right: tw.right });
    isoBox(ctx, OX, OY, BX, BY, t, BD, capH, topZ,
      { top: tw.topHi, left: tw.left, right: tw.rightHi });
    const c1 = iso(OX, OY, BX, yF - t, topZ + capH);
    const c2 = iso(OX, OY, xR, yF - t, topZ + capH);
    line(ctx, c1.x, c1.y, c2.x, c2.y, LIGHT.rim);
  }

  const cxg = BX + BW / 2;
  const cyg = BY + BD / 2;

  // 三级阶梯：每级是真正的盒子（顶面菱形 + 两个侧面），所以每级都会自然
  // 露出一条菱形顶面 —— 这才是「阶梯」在等距下能被读出来的原因。
  const steps = [
    { w: 0.62, h: 6 },
    { w: 0.44, h: 6 },
    { w: 0.28, h: 7 },
  ];
  let z = topZ;
  for (let s = 0; s < steps.length; s++) {
    const sw = BW * steps[s].w;
    const sd = BD * steps[s].w;
    isoBox(ctx, OX, OY, cxg - sw / 2, cyg - sd / 2, sw, sd, steps[s].h, z,
      { top: tw.topHi, left: s % 2 ? tw.leftHi : tw.left, right: tw.right });
    // 每级顶面后棱的受光高光
    const g1 = iso(OX, OY, cxg - sw / 2, cyg - sd / 2, z + steps[s].h);
    const g2 = iso(OX, OY, cxg + sw / 2, cyg - sd / 2, z + steps[s].h);
    line(ctx, g1.x, g1.y, g2.x, g2.y, LIGHT.rimWarm);
    z += steps[s].h;
  }

  // 冠顶再让 20 层的尖塔意境透一点：一段收得更细的小锥（同 spire 的画法）
  const tipH = 10;
  const tw2 = BW * 0.11;
  for (let i = 0; i < tipH; i++) {
    const k = 1 - i / tipH;
    const w = tw2 * k;
    const d = (BD * 0.11) * k;
    const zz = z + i;
    const pL = iso(OX, OY, cxg - w, cyg + d, zz);
    const pF = iso(OX, OY, cxg + w, cyg + d, zz);
    const pR = iso(OX, OY, cxg + w, cyg - d, zz);
    const zUp = zz + 1;
    const kW = k - 1 / tipH;
    const pLu = iso(OX, OY, cxg - tw2 * kW, cyg + (BD * 0.11) * kW, zUp);
    const pFu = iso(OX, OY, cxg + tw2 * kW, cyg + (BD * 0.11) * kW, zUp);
    const pRu = iso(OX, OY, cxg + tw2 * kW, cyg - (BD * 0.11) * kW, zUp);
    fillQuad(ctx, [pL, pF, pFu, pLu], tw.leftHi);
    fillQuad(ctx, [pF, pR, pRu, pFu], tw.right);
  }

  // 桅杆：从冠顶正中起，root 处有基座、顶处有航空灯。
  // 之前杆被画在固定偏移上，视觉上和冠脱开、'悬在天空里'。
  const topPt = iso(OX, OY, cxg, cyg, z + tipH);
  // 基座（压在锥顶，3px 宽，把杆'坐'住）
  px(ctx, topPt.x - 2, topPt.y - 3, 5, 3, BUILD.concreteHi);
  px(ctx, topPt.x - 2, topPt.y - 3, 5, 1, '#ffffff');
  // 杆身（2px）
  px(ctx, topPt.x - 1, topPt.y - 15, 2, 13, BUILD.steel);
  px(ctx, topPt.x, topPt.y - 15, 1, 13, '#7d8c99'); // 受光侧提亮
  const blink2 = Math.floor(tick / 18) % 2 === 0;
  if (blink2) px(ctx, topPt.x - 1, topPt.y - 17, 2, 2, '#ff4a4a');
  // 封顶旗：挂在**屋顶平台的后侧边缘**，不在冠部中央。
  // 之前 drawFlag 用楼体中心点，旗杆从冠顶正中穿上去，
  // 把阶梯从中间劈开 —— 这是"冠部只做了一半"视感的另一半来源。
  {
    const fx = iso(OX, OY, cxg, BY + 0.18, topZ + 4);
    // 底座
    px(ctx, fx.x - 1, fx.y - 2, 3, 2, BUILD.concreteHi);
    // 旗杆（2px）
    px(ctx, fx.x, fx.y - 16, 1, 14, '#2a2118');
    px(ctx, fx.x + 1, fx.y - 16, 1, 14, '#6b6257');
    // 旗面
    const flap = Math.floor(tick / 5) % 3;
    px(ctx, fx.x + 2, fx.y - 16, 8, 5, '#e8483c');
    px(ctx, fx.x + 2, fx.y - 16, 8, 1, '#ff7a68');
    px(ctx, fx.x + 10 + flap, fx.y - 14, 2, 3, '#e8483c');
  }
}

/** 旗杆 + 红旗（封顶标志）。挂在屋顶后侧边缘，不从冠部正中穿上去。 */
function drawFlag(ctx: CanvasRenderingContext2D, z: number, tick: number) {
  const mid = iso(OX, OY, (BX + BX + BW) / 2, BY + 0.2, z);
  px(ctx, mid.x - 1, mid.y - 2, 3, 2, BUILD.concreteHi);
  px(ctx, mid.x, mid.y - 18, 1, 16, '#2a2118');
  px(ctx, mid.x + 1, mid.y - 18, 1, 16, '#6b6257');
  const flap = Math.floor(tick / 5) % 3;
  px(ctx, mid.x + 2, mid.y - 18, 8, 5, '#e8483c');
  px(ctx, mid.x + 2, mid.y - 18, 8, 1, '#ff7a68');
  px(ctx, mid.x + 10 + flap, mid.y - 16, 2, 3, '#e8483c');
}

function drawCrane(ctx: CanvasRenderingContext2D, buildingTopZ: number, tick: number) {
  // 塔吊站在地块右侧的地面场上。坐标相对地块前角计算，
  // 不再写死 (252,166) —— 那样画布一改高度，塔吊就漂在空中。
  // 地块前角在 x=160；地块右缘在 x=232。塔吊必须完全在地块右侧外侧，
  // 之前 groundPoint(64,6) → cx=224，吊臂再向左伸 52px → x=172，
  // 直接横穿整栋楼（实测 bbox 95..234 与建筑 96..224 完全重叠）。
  // 塔吊锚点：**相对楼体右缘**，不是相对地块前角。
  // 用固定偏移时，地块随楼体收窄（4.77→3.62），塔吊跟着左移，
  // 30 层时吊臂会压进楼里。改成楼体右缘 + 固定 52px 间距，永远在楼外。
  const rightEdgeX = OX + (BX + BW - BY) * (TILE_W / 2);
  const frontY = OY + (BX + BW + BY + BD) * (TILE_H / 2) * 0.5 + SOIL_H;
  const cx = Math.round(rightEdgeX + 52);
  const baseY = Math.round(frontY + 4);

  // 吊臂必须高过屋顶：用建筑实际顶面（z）反推塔身高度。
  // 之前固定 26 + floors*9 且上限 58，5 层楼高 71px 时吊臂被压在楼腰上。
  const backTopY = OY + (BX + BY) * (TILE_H / 2) - buildingTopZ;
  // 屋顶装饰是在**屏幕坐标**上额外往上画的（尖塔 22+22px、冠 26+16px），
  // 它不属于 buildingTopZ 这个等距世界高度。不补这一截，20/30 层时
  // 塔吊吊臂会低于塔尖，读起来像「塔吊没跟上施工进度」。
  const roofOverhead =
    CURRENT_TIER.roof === 'spire' ? 60
    : CURRENT_TIER.roof === 'crown' ? 62
    : CURRENT_TIER.roof === 'setback' ? 34 // 三级退台 26 + 机房 5 + 旗
    : CURRENT_TIER.roof === 'gable' ? 13
    : CURRENT_TIER.roof === 'hip' ? 5 + 18 // 坡顶 + 旗杆
    : 4 + 18; // 平顶/女儿墙 + 旗杆
  const topY = Math.max(4, backTopY - roofOverhead - 16);

  // ── 投影：塔吊比楼还高，之前只有 2px 贴地影，vision 每次都读成「漂浮」 ──
  // 方向必须和建筑/地台的影一致（右下），光源在左上，所以影沿 +x +y 斜下。
  // 影长必须和塔身高度成正比：塔比楼高一倍，影就该比楼影长一倍。
  // 之前只拖 26px（约等于底座宽度），读起来仍是「高物体 + 短影子」。
  const shadowLen = Math.round((baseY - topY) * 0.62);
  for (let i = 0; i < shadowLen; i++) {
    const t = i / shadowLen;
    const x = cx - 8 + Math.round(i * 0.78);
    const y = baseY + 2 + Math.round(i * 0.34);
    const w = Math.max(2, 18 - Math.round(t * 9));
    // 三段衰减：近端实、中段棋盘、远端稀疏
    if (t < 0.42 || i % 2 === 0) {
      px(ctx, x, y, w, 1, `rgba(22, 36, 26, ${(0.38 - t * 0.26).toFixed(2)})`);
    }
  }
  // 贴地接触影（最实的一档）
  px(ctx, cx - 12, baseY + 1, 24, 2, 'rgba(20, 30, 22, 0.42)');
  // ── 承台：必须是等距菱形，不能是正对镜头的大矩形 ──
  // 之前 px(cx-11, baseY-3, 22, 4) 是一块正面平板，和建筑的等距箱体属于两套相机，
  // 摆在一起立刻露馅。这里按 2:1 等距画底座：顶面菱形 + 两侧壁。
  {
    const bw = 11; // 半宽（屏幕像素）
    const bh = bw / 2; // 等距 2:1
    const hh = 3; // 基座厚度
    const T = { x: cx, y: baseY - bh - hh }; // 后角
    const R = { x: cx + bw, y: baseY - hh }; // 右角
    const B = { x: cx, y: baseY + bh - hh }; // 前角
    const L = { x: cx - bw, y: baseY - hh }; // 左角

    // 左侧壁（受光，暖）
    fillQuad(
      ctx,
      [L, B, { x: B.x, y: B.y + hh }, { x: L.x, y: L.y + hh }],
      BUILD.concreteHi,
    );
    // 右侧壁（背光，冷）
    fillQuad(
      ctx,
      [B, R, { x: R.x, y: R.y + hh }, { x: B.x, y: B.y + hh }],
      BUILD.concreteLo,
    );
    // 顶面
    fillQuad(ctx, [T, R, B, L], BUILD.concrete);
    // 顶面后棱边缘光（与建筑同一套 S4 规则）
    line(ctx, T.x, T.y, R.x, R.y, LIGHT.rimWarm);
    // 接触暗线（S6 AO）
    line(ctx, L.x, L.y + hh, B.x, B.y + hh, LIGHT.ao);
    line(ctx, B.x, B.y + hh, R.x, R.y + hh, LIGHT.ao);
  }

  // 塔身（桁架）—— 必须是等距方柱，不是 6px 宽的正面条。
  // 之前画成 cx-3..cx+3 的竖直条 + 横档，等于正立面图：
  // 没有进深、左右两侧同一个明度，摆在等距楼旁边立刻露馅。
  // 等距方柱的正确画法：中间一条竖棱，左侧面较亮、右侧面较暗（光从左上来）。
  const mastHalf = 3.2; // 半宽（屏幕 px）
  for (let y = topY + 6; y < baseY - 3; y += 5) {
    // 左面（受光）
    px(ctx, cx - mastHalf, y, mastHalf, 5, BUILD.crane);
    // 右面（背光）
    px(ctx, cx, y, mastHalf, 5, BUILD.craneLo);
    // 横档：穿过两个面，但两段明度不同 —— 这一步是"立体"的关键
    px(ctx, cx - mastHalf, y, mastHalf, 1, BUILD.craneHi);
    px(ctx, cx, y, mastHalf, 1, BUILD.crane);
    // 左面每隔一格加斜撑
    if ((y - topY) % 10 < 5) {
      px(ctx, cx - mastHalf + 1, y + 1, 1, 3, BUILD.craneHi);
    }
  }
  // 中棱：一条比两侧都亮的竖线，把两个面分开
  px(ctx, cx, topY + 6, 1, baseY - topY - 9, BUILD.craneHi);

  // 塔头
  const headH = 9;
  for (let i = 0; i < headH; i++) {
    const half = Math.max(0, Math.round(((headH - i) / headH) * 2.4));
    px(ctx, cx - half, topY - headH + i, half * 2 + 1, 1, BUILD.crane);
  }

  // 起重臂：向左伸到「地块右缘 + 8px」（=232+8=240）为止，绝不越过建筑。
  // 建筑右缘实测 224，臂端 240 留 16px 空隙，既能看出是吊臂又不穿模。
  // 建筑右缘实测 224。臂端必须 ≥232（+8px 安全间隙）才不穿模；
  // min(cx-40,240)=216 会压进楼里 8px，改成固定 232。
  // 起重臂左端：必须停在楼体右缘外 8px（不穿模），不能写死 232 ——
  // 楼体收窄后右缘从 196 变到 176，写死值会把臂端压进楼里。
  const armL = Math.round(rightEdgeX + 8);
  const armR = cx + 16;
  px(ctx, armL, topY, armR - armL, 1, BUILD.crane);
  px(ctx, armL, topY + 2, armR - armL, 1, BUILD.craneLo);
  for (let x = armL + 2; x < armR - 2; x += 4) {
    px(ctx, x, topY + 1, 1, 1, BUILD.craneLo);
    px(ctx, x + 1, topY, 1, 1, BUILD.craneHi);
  }

  // 拉杆：两根汇聚到塔顶同一点，内高外低
  const pinY = topY - headH + 1;
  line(ctx, cx, pinY, armL + 1, topY, BUILD.rope);
  line(ctx, cx, pinY, cx + 17, topY - 2, BUILD.rope);

  // 配重
  px(ctx, cx + 11, topY - 5, 8, 7, BUILD.concreteLo);
  px(ctx, cx + 11, topY - 5, 8, 1, BUILD.concreteHi);

  // 司机室
  px(ctx, cx + 3, topY + 3, 7, 5, '#3d4a56');
  px(ctx, cx + 4, topY + 4, 5, 3, '#8fb8cc');

  // 小车 + 吊钩 + 吊物（悬空，不压屋面）
  const swing = Math.round(Math.sin(tick / 16) * 2);
  const hx = cx - 30 + swing;
  px(ctx, hx - 2, topY + 3, 5, 2, '#3d4a56');
  // 吊索：1px 的 #2a2118 在深蓝天空上几乎不可见，读作"吊钩悬空"。
  // 改成 2px（深色 + 亮侧），并延长到吊物，保证在天空背景上有对比。
  const ropeLen = 16;
  px(ctx, hx, topY + 5, 1, ropeLen, BUILD.rope);
  px(ctx, hx + 1, topY + 5, 1, ropeLen, '#6b6257'); // 受光侧：让索在暗天空上可辨
  // 吊物横梁
  px(ctx, hx - 2, topY + 5 + ropeLen, 5, 1, BUILD.rope);
  // 吊物（混凝土块）：上沿亮、下沿暗，读出体积
  px(ctx, hx - 3, topY + 6 + ropeLen, 7, 4, BUILD.concreteHi);
  px(ctx, hx - 3, topY + 6 + ropeLen, 7, 1, '#ffffff');
  px(ctx, hx - 3, topY + 9 + ropeLen, 7, 1, BUILD.concreteLo);
}

/* ══════════════════════════ 空地 ══════════════════════════ */

function drawEmptyLot(ctx: CanvasRenderingContext2D, tick: number) {
  // 招工木牌（相对地块左前角）
  const sign = groundPoint(-30, -4);
  const sx = sign.x;
  const sy = sign.y;
  px(ctx, sx, sy, 1, 14, '#5a3b24');
  px(ctx, sx - 9, sy - 9, 19, 10, '#e8d7a8');
  px(ctx, sx - 9, sy - 9, 19, 2, '#f5e9c8');
  px(ctx, sx - 9, sy + 1, 19, 1, '#c9b48a');
  px(ctx, sx - 6, sy - 5, 4, 2, '#3d3126');
  px(ctx, sx - 1, sy - 5, 3, 2, '#3d3126');
  px(ctx, sx + 3, sy - 5, 4, 2, '#3d3126');

  // 沙堆
  const a = iso(OX, OY, 0.7, 1.4, 0);
  fillQuad(
    ctx,
    [
      { x: a.x - 8, y: a.y },
      { x: a.x + 8, y: a.y },
      { x: a.x + 5, y: a.y - 6 },
      { x: a.x - 5, y: a.y - 6 },
    ],
    '#e0c48a',
  );
  // 砖堆
  const b = iso(OX, OY, 2.2, 2.1, 0);
  px(ctx, b.x - 8, b.y - 4, 16, 4, '#c96a4b');
  px(ctx, b.x - 6, b.y - 7, 12, 3, '#d88a68');

  // 工人
  worker(ctx, a.x + 16, a.y + 2, tick, '#3f7fa6');
}

/* ══════════════════════════ 前景 ══════════════════════════ */

function drawForeground(ctx: CanvasRenderingContext2D, tick: number) {
  // 围栏（沿地块左下边）
  const { d, c } = plotCorners();
  for (let t = 0; t <= 1.0001; t += 0.14) {
    const x = d.x + (c.x - d.x) * t;
    const y = d.y + (c.y - d.y) * t;
    px(ctx, x, y - 7, 1, 7, '#b08a62');
    px(ctx, x, y - 8, 1, 1, '#d8b88a');
  }
  for (let t = 0.05; t <= 0.95; t += 0.14) {
    const x = d.x + (c.x - d.x) * t;
    const y = d.y + (c.y - d.y) * t;
    const x2 = d.x + (c.x - d.x) * (t + 0.09);
    const y2 = d.y + (c.y - d.y) * (t + 0.09);
    line(ctx, x, y - 4, x2, y2 - 4, '#c9a878');
  }

  // 小树（左右各一，随风轻摆）—— 同样相对地块定位
  const tl = groundPoint(-78, -4);
  const tr = groundPoint(96, -14);
  tree(ctx, tl.x, tl.y, tick, 1);
  tree(ctx, tr.x, tr.y, tick + 7, 0.8);

  // 工人
  const wk = groundPoint(-24, -2);
  worker(ctx, wk.x, wk.y, tick + 12, '#c4653f');
}

function tree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tick: number,
  s: number,
) {
  const sway = Math.round(Math.sin(tick / 22) * 1);
  px(ctx, x, y - 8 * s, 1, 8 * s, '#5a3b24');
  // 三层针叶
  for (let i = 0; i < 3; i++) {
    const w = Math.round((10 - i * 3) * s);
    const yy = y - 8 * s - i * 4 * s + sway;
    px(ctx, x - w / 2, yy, w + 1, 3, i === 2 ? '#2f6b52' : '#3d8560');
    px(ctx, x - w / 2, yy, w + 1, 1, '#4c9a70');
  }
}

function worker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  tick: number,
  color: string,
) {
  const step = Math.floor(tick / 6) % 2;
  px(ctx, x, y - 9, 3, 3, '#e8c49a'); // 头
  px(ctx, x, y - 10, 3, 1, '#2a2118'); // 安全帽带
  px(ctx, x, y - 6, 3, 4, color); // 身
  px(ctx, x - 1, y - 2, 2, 2, '#3d3126'); // 腿
  px(ctx, x + 2, y - 2 + step, 2, 2, '#3d3126');
}

/* ══════════════════════════ 光（S5） ══════════════════════════ */

function drawLightShafts(ctx: CanvasRenderingContext2D) {
  // 光柱只落在背景层（到地面场顶部为止）。
  // 之前铺到 y=H，会在画面底部叠出一块高亮白斑，且盖住了前景。
  const bottom = 98;
  // 收窄 + 压暗：光柱不该比建筑更亮
  const shafts = [
    { w: 10, dx: 104, alpha: 'rgba(255,240,190,0.10)' },
    { w: 17, dx: 84, alpha: 'rgba(255,226,150,0.06)' },
    { w: 22, dx: 116, alpha: 'rgba(255,226,150,0.05)' },
  ];
  for (const s of shafts) {
    const pts = [
      { x: SUN.x + 4, y: SUN.y + 2 },
      { x: SUN.x + 4 + s.w, y: SUN.y + 2 },
      { x: SUN.x + s.dx + s.w, y: bottom },
      { x: SUN.x + s.dx, y: bottom },
    ];
    // 极淡底 + 棋盘抖动叠一层，边缘是硬像素而不是渐变
    fillQuad(ctx, pts, s.alpha);
    fillQuad(ctx, pts, s.alpha, 2);
  }
}

function drawMotes(ctx: CanvasRenderingContext2D, tick: number) {
  // 只画在近地面（y 120..186），避免在白天天空里被读成星星
  for (let i = 0; i < 12; i++) {
    const seed = i * 53;
    const x = (seed * 1.9 + Math.sin((tick + i * 11) / 46) * 10) % W;
    const span = 62;
    const y = 122 + (((seed * 2.7 - tick * 0.16 + i * 7) % span) + span) % span;
    const a = 0.14 + 0.2 * (0.5 + 0.5 * Math.sin((tick + i * 20) / 30));
    px(ctx, x, y, 1, 1, `rgba(255,236,190,${a.toFixed(2)})`);
  }
}

function drawVignette(ctx: CanvasRenderingContext2D, w = W, h = H) {
  // 四边压暗，阶梯状（不用径向渐变）
  for (let i = 0; i < 8; i++) {
    const a = 0.028 * (8 - i);
    const color = `rgba(16,12,32,${a.toFixed(3)})`;
    px(ctx, 0, i, w, 1, color);
    px(ctx, 0, h - 1 - i, w, 1, color);
    px(ctx, i, 0, 1, h, color);
    px(ctx, w - 1 - i, 0, 1, h, color);
  }
}

/* ══════════════════════════ 封顶庆祝 ══════════════════════════ */

function drawCelebration(
  ctx: CanvasRenderingContext2D,
  tick: number,
  completed: number,
) {
  const colors = ['#ffd24a', '#ff7a68', '#7ad488', '#6fc3de', '#e887c0'];
  const ox = 160;
  const oy = 46;
  for (let i = 0; i < 30; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const spread = 14 + ((i * 17) % 78);
    const t = ((tick * 0.8 + i * 6) % 80) / 80;
    const x = ox + dir * spread * Math.sin(t * 2.4);
    const y = oy - 16 * t + 74 * t * t;
    if (y > 168) continue;
    px(ctx, x, y, 2, 2, colors[i % colors.length]);
  }

  // 完成后的小徽记：显示已完成数（点阵）
  if (completed > 0) {
    const label = String(completed);
    let x = 20;
    for (const ch of label) {
      drawDigit(ctx, x, 20, ch, '#ffd97a');
      x += 5;
    }
  }
}