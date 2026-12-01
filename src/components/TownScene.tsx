/**
 * 我的小镇（My Town）—— 所有已封顶建筑落成的等距小城。
 *
 * 与 GameScene 的分工：
 *   GameScene  正在施工的那一栋（塔吊、脚手架、封顶彩带）
 *   TownScene  所有已经落成的楼，可以点进去回顾每一层
 *
 * 两者共用 iso / palette，布局逻辑不同：
 * 工地永远一栋居中，小镇是一张网格上放很多栋。
 *
 * 读图约定与工地一致，用户不用重新学：
 *   S1 光源左上 → 顶面最亮、左面次亮、右面最暗
 *   S6 面与面的棱线压 AO
 */

import { useEffect, useRef } from 'react';
import { iso, px, line, fillQuad, DIGITS, TILE_H } from '../scene/iso';
import {
  GROUND, SKY, FAR, LIGHT, TRIM,
  TIER_WALLS, TIER_GLASS, tierFor, ROOF_SHADE,
} from '../scene/palette';
import {
  drawFolk, SHIRT_TONES, SKIN_TONES, HAIR_TONES, walkAlongLoop, shade,
} from '../scene/folk';
import type { TownBuilding, TownFolk, Task } from '../data/types';
import { slotFor, TOWN_GRID, buildingCenter, STEP_TEXT } from '../data/store';
import { explorerFor, drawExplorer } from '../scene/explorer';
import { qualityOf, crackCount, type FloorQuality, type FloorGrade } from '../scene/quality';
import { linksOf, roadWidth } from '../scene/streets';

export const TOWN_W = 320;
export const TOWN_H = 320;

/** 一栋楼在网格上占几格。
 *  必须 < 1 才能留出街巷，但**不能太小** —— 0.72 再乘 footprintScale(0.56)
 *  之后只剩 0.40 格 ≈ 18px 宽，在 320 画布上就是一粒芝麻，
 *  五栋楼全挤在 81px 里、根本点不中（实测命中率 5/30）。
 *  0.92 让最瘦的摩天楼也有 0.52 格 ≈ 24px，占地和可点性都立得住。 */
const FOOT = 0.92;
/** 台基外扩。必须够小，不能吃掉街巷 */
const PAD = 0.06;

type At = (gx: number, gy: number, z?: number) => { x: number; y: number };

/**
 * 一栋楼在镇上的外观尺寸。
 *
 * 关键约束：层数决定高度，但必须压住 —— 镇上十栋楼时，
 * 每栋都按真实层数画到 30 层会互相遮挡并顶出画布。
 * 所以用与工地相同的 tier 规则压缩视觉层，每层固定 2px。
 */
function heightFor(b: TownBuilding) {
  const spec = tierFor(b.floors);
  const perVisual = Math.max(1, Math.ceil(b.floors / spec.maxVisualFloors));
  const visual = Math.max(1, Math.min(spec.maxVisualFloors, Math.ceil(b.floors / perVisual)));
  // 每视觉层 3px：楼加宽到 0.92 格后，2px 一层读成扁片，
  // 3px 才能画出「窗带 + 楼板」两段。最高档 20 视觉层 = 60px，
  // 在 380 高的画布上仍能完整露出屋顶。
  return { spec, bodyH: Math.max(6, visual * 3), fp: FOOT * spec.footprintScale };
}

interface Props {
  town: TownBuilding[];
  folk: TownFolk[];
  tick: number;
  activeId: string | null;
  onPick: (id: string | null) => void;
  /** 正在跑的任务：探索者小人就是它 */
  activeTask?: Task | null;
  size?: { w: number; h: number };
  /** 任务真实读到的源数量，给探索者算记忆点 */
  srcCount?: number;
  /** 任务读到的源 id，用来判定探索者该进哪栋楼 */
  srcIds?: string[];
  /** 整数倍放大。必须和工地用同一个 scale ——
   *  之前小镇被 max-width:320px 钉死、工地被 stage 撑到 3 倍，
   *  两块画布一块 960×600、一块 320×200，
   *  切过去像换了个缩小的窗口，这就是「大小不匹配」的真相。 */
  scale?: number;
}

export function TownScene({ town, folk, tick, activeId, onPick, activeTask, srcCount = 0, srcIds = [], size, scale = 1 }: Props) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const w = size?.w ?? TOWN_W;
  const h = size?.h ?? TOWN_H;

  // 网格中心 → 屏幕原点。
  // 等距下 4 格网格的屏幕宽只有 4*36 = 144px，铺满 320 画布会只占中间一小块，
  // 楼全挤在一起、点不开。用 2.0 的网格步长把小镇铺开，
  // 楼与楼之间才有可点击的间隔。
  // 网格步长：等距下 4 格只有 144px 宽，楼会挤成一团、点不开。
  // 放大到 2.0 倍步长，让楼与楼之间留出可点击的间隔。
  // 网格步长 2.0：4 格 × 2.0 在 2:1 等距下屏幕宽 288px，
  // 320 画布左右各留 16px —— 正好铺满且不切边。
  // 再大（2.4/2.6）就会超出画布，楼被切掉。
  const GRID_SCALE = 2.0;
  const G = TOWN_GRID;
  const half = (G * GRID_SCALE) / 2;

  // 垂直定位必须**按网格在屏幕上的实际高度算**，不能写 h*0.22。
  // 等距下网格屏幕高 = 跨度 * TILE_H/2 = (G*SCALE) * 9 = 72px，
  // 写 h*0.22 时 380 高的画布上网格只占 12..156，下面空 224px ——
  // 全图重心堆在顶部，看起来像没画完。
  // 现在：网格垂直居中，上方留出建楼的高度（楼最高约 40px + 屋顶）。
  const spanY = (G * GRID_SCALE) * (TILE_H / 2);
  const buildingRoom = 56; // 最高的摩天楼 + 天线
  // 天空占画布的 30%，其余给地面。
  // 之前把地平线推到网格顶上方 34px，380 高时天空只剩 17%，
  // 读起来像被压扁的横条。现在按比例定天空高度，再让网格坐在地面上。
  const skyH = Math.round(h * 0.30);
  // 网格中心落在「天空以下」这段的中点：地面区 = h - skyH，
  // 网格占 spanY，两侧余量均分。上面再让出建楼空间（楼往上长）。
  const groundH = h - skyH;
  const OY = Math.round(skyH + (groundH - spanY) / 2 + buildingRoom * 0.55);
  const OX = Math.round(w / 2);
  const at: At = (gx, gy, z = 0) =>
    iso(OX, OY, gx * GRID_SCALE - half, gy * GRID_SCALE - half, z);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    drawTown(ctx, { town, folk, tick, activeId, w, h, at, gs: GRID_SCALE, activeTask: activeTask ?? null, srcCount, srcIds });
  }, [town, folk, tick, activeId, w, h, activeTask, srcCount, srcIds]);

  return (
    <canvas
      ref={ref}
      width={w}
      height={h}
      className="town-canvas"
      style={{ width: w * scale, height: h * scale }}
      role="img"
      aria-label={`小镇：${town.length} 栋已落成的建筑，${folk.length} 位居民`}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        // CSS 尺寸 ≠ 逻辑尺寸，必须换算回逻辑坐标再命中
        const x = ((e.clientX - r.left) / r.width) * w;
        const y = ((e.clientY - r.top) / r.height) * h;
        onPick(hitTest(town, x, y, at));
      }}
    />
  );
}

interface DrawArgs {
  town: TownBuilding[];
  folk: TownFolk[];
  tick: number;
  activeId: string | null;
  w: number;
  h: number;
  at: At;
  /** 网格步长（格 → 世界单位） */
  gs: number;
  activeTask: Task | null;
  /** 这个任务真实读到的源数量（探索者的记忆点数） */
  srcCount: number;
  /** 这个任务读到的源 id 列表，用来找「该去哪栋楼」 */
  srcIds: string[];
}

function drawTown(ctx: CanvasRenderingContext2D, a: DrawArgs) {
  const { town, folk, tick, activeId, w, h, at, activeTask, srcCount, srcIds } = a;
  const G = TOWN_GRID;
  ctx.clearRect(0, 0, w, h);

  // 天空只画到 horizon，且**先草后山**：
  // 原来先画山后画草，草地从 horizon 起铺，把山脊下半截整片盖掉，
  // 只剩山顶露在天空色带里，读起来像「天空和远山之间夹了一条悬空的沙带」。
  //
  // 地平线固定按画布比例（30%），不按网格位置反推：
  // 两者互相依赖时改一处另一处跟着抖，
  // 写死 h*0.34 又会让网格顶边落进天空里。分开定值才是稳的。
  const gridBottom = at(G, G).y;
  const horizon = Math.round(h * 0.30);

  const bands = SKY.bands;
  let yy = 0;
  for (let i = 0; i < bands.length; i++) {
    const next = Math.round(((i + 1) / bands.length) * horizon);
    px(ctx, 0, yy, w, next - yy, bands[i]);
    yy = next;
  }
  // 太阳（S1：唯一光源，左上）
  const sx = Math.round(w * 0.16);
  const sy = Math.round(horizon * 0.30);
  px(ctx, sx - 3, sy - 3, 14, 14, SKY.sunGlow);
  px(ctx, sx, sy, 8, 8, SKY.sunCore);

  /* ── 草地先铺满地平线以下，再让山脊压上来 ── */
  px(ctx, 0, horizon, w, h - horizon, GROUND.grassTop);
  px(ctx, 0, horizon, w, 2, GROUND.grassTopHi);

  /* ── 远近山脊（S3）。画在草地上，山脚被草接住 ── */
  drawHills(ctx, w, horizon, gridBottom);

  /* ── 草地格线：**不画**。
     之前画了淡网格线想让「地块」读得出来，实际读成「建模辅助线没清掉」。
     开罗游戏里草地就是一片连续的草，地块靠建筑和路自己划出来。 ── */

  /* ── 小路：横贯地图下缘，两端延伸到画面外 ──
     用地图的屏幕包围盒算，不写死格数 —— 步长改了两端就接不上了。 */
  const roadA = at(-0.6, G - 0.62);
  const roadB = at(G + 0.6, G - 0.62);
  const roadC = at(G + 0.6, G - 0.22);
  const roadD = at(-0.6, G - 0.22);
  fillQuad(ctx, [roadA, roadB, roadC, roadD], GROUND.path);
  // 上下路缘
  line(ctx, roadA.x, roadA.y, roadB.x, roadB.y, shade(GROUND.path, 0.80));
  line(ctx, roadD.x, roadD.y, roadC.x, roadC.y, shade(GROUND.path, 0.80));
  // 路面碎石点（让路读成土路而不是色带）
  for (let i = 0; i < 26; i++) {
    const fx = -0.5 + (i / 26) * (G + 1);
    const fy = G - 0.62 + ((i * 7) % 10) / 10 * 0.40;
    const p = at(fx, fy);
    px(ctx, p.x, p.y, 1, 1, shade(GROUND.path, 0.88));
  }

  /* ── 引用路：把「引用了同一个源」的楼接通 ──
     为什么不能直接在两栋楼的中心之间画直线：
       实测楼间距只有 20×26 像素，而楼脚本身有 58 像素宽 ——
       两栋楼的楼脚大面积重叠，直线整段埋在楼底下，一个像素都看不见。

     所以改成走**街道网络**：每栋有引用的楼先接一条支路到下缘主路，
     在楼与楼之间沿主路联通。这样路一定露在草地上，
     而且读起来是「这些楼同属一条街」，比一条穿楼的斜线更说得通。
  */
  const links = linksOf(town);
  if (links.length > 0) {
    // 有引用的楼：接支路到主路
    const linkedIdx = new Set<number>();
    for (const L of links) {
      linkedIdx.add(L.from);
      linkedIdx.add(L.to);
    }
    const roadY = G - 0.42; // 与下缘主路同一条线
    for (const i of linkedIdx) {
      const c = buildingCenter(i);
      const from = at(c.x * G, c.y * G, 0);
      const to = at(c.x * G, roadY, 0);
      const steps = Math.max(1, Math.ceil(Math.abs(to.y - from.y)));
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const x = Math.round(from.x + (to.x - from.x) * t);
        const y = Math.round(from.y + (to.y - from.y) * t);
        px(ctx, x - 1, y, 2, 1, GROUND.path);
        px(ctx, x - 1, y + 1, 2, 1, shade(GROUND.path, 0.84));
      }
    }
    // 共同引用越多，主路上对应那一段越宽 —— 让「关系强度」看得见
    const maxW = Math.max(...links.map((L) => roadWidth(L.weight)), 1);
    const wy = at(0, roadY, 0).y;
    ctx.fillStyle = shade(GROUND.path, 0.90);
    ctx.fillRect(0, Math.round(wy) + 2, w, Math.max(1, Math.round(maxW * 0.6)));
  }

  /* ── 楼与小人的**统一深度排序** ──
     关键：小人和楼必须按等距深度（gx+gy）混排。
     之前小人一律画在最后 —— 走到楼后面时会浮在屋顶上，
     读作「站在屋脊上的人」。混排之后，楼后面的小人会被楼挡住。 */
  const spawn: Array<{ depth: number; draw: () => void }> = [];

  town.forEach((b, i) => {
    const s = slotFor(i);
    spawn.push({
      depth: s.gx + s.gy,
      draw: () => drawOne(ctx, b, s.gx, s.gy, at, activeId === b.id, tick),
    });
  });

  folk.forEach((f, i) => {
    const p = walkAlongLoop(tick + f.phase * 411, i + 1);
    const fx = p.x * G;
    const fy = p.y * G;
    // 人比楼矮，深度用「站在地面的 (x+y)」判定，跟楼同一个坐标系
    spawn.push({
      depth: fx + fy + 0.35, // +0.35：让站在楼前一点的人盖住楼脚
      draw: () => {
        const sp = at(fx, fy, 0);
        drawFolk(
          ctx,
          {
            x: sp.x,
            y: sp.y,
            dir: p.dir,
            phase: f.phase,
            shirt: SHIRT_TONES[i % SHIRT_TONES.length],
            skin: SKIN_TONES[i % SKIN_TONES.length],
            hair: HAIR_TONES[i % HAIR_TONES.length],
          },
          true,
          ((Math.floor(tick / 3) + i) % 2) as 0 | 1,
        );
      },
    });
  });

  spawn.sort((a, b) => a.depth - b.depth);
  for (const s of spawn) s.draw();

  /* ── 成色旗必须在**所有楼之后**统一画 ──
     之前旗子挂在 drawOne 里，后画的楼（邻居、或者自己更靠前的部分）
     会把它盖掉：实测旗面被侧墙色 (132,122,142) 吃掉一半，
     只剩描边，读不出颜色。
     汇总到最后一层画，旗子就永远在最上面。 */
  town.forEach((b, i) => {
    const s = slotFor(i);
    const { fp, bodyH } = heightFor(b);
    const x0 = s.gx + (1 - fp) / 2;
    const y0 = s.gy + (1 - fp) / 2;
    const q = qualityOf(b);
    drawGradeFlag(ctx, at, x0, y0, bodyH, q.solid, q.plain, q.bare);
  });

  /* ── 编号牌：把图版变成索引 ──
     卡片列表里有第 1 栋、第 2 栋…，但画面上哪栋是第几栋，之前无从对应 ——
     图版于是只是一张好看的壁纸，不承担任何说明功能。
     这里给每栋楼的楼脚前方钉一块小牌，牌上就是它在列表里的序号。
     画在楼之后，保证不被邻居压住；位置在楼脚**当前方**（gy 方向），
     那个位置永远是空的草地，不会挡住门和窗。 */
  town.forEach((b, i) => {
    const s = slotFor(i);
    const { fp } = heightFor(b);
    const cx = s.gx + 0.5;
    const frontY = s.gy + (1 - fp) / 2 + fp + 0.30;
    const p = at(cx, frontY, 0);
    const label = String(i + 1);
    // 牌子尺寸：数字是 3×5 点阵，牌面留 2px 内边距 + 1px 边框。
    // 之前牌面只有 7px 高、数字 3px，实测在 320 逻辑宽度下
    // 已经处在可读性边缘（要按顺序才能认出来）。
    // 放大到数字 2 倍宽高（6×10）后，牌面正好也是立牌的比例。
    const dw = 3 * 2, dh = 5 * 2; // 数字绘制尺寸
    const padX = 3, padY = 2;
    const wPlate = label.length * (dw + 2) + padX * 2 - 2;
    const hPlate = dh + padY * 2;
    const px0 = Math.round(p.x - wPlate / 2);
    const py0 = Math.round(p.y - hPlate / 2);
    // 牌面：深底 + 一圈亮边 + 底边暗线，读起来像钉在草地上的金属牌
    px(ctx, px0, py0, wPlate, hPlate, '#221c13');
    px(ctx, px0, py0, wPlate, 1, '#a08e6a');
    px(ctx, px0, py0 + hPlate - 1, wPlate, 1, '#0f0c08');
    px(ctx, px0, py0, 1, hPlate, '#3a3023');
    px(ctx, px0 + wPlate - 1, py0, 1, hPlate, '#3a3023');
    // 序号用点阵数字，2 倍放大绘制，和界面上的等宽数字是同一套气质
    for (let k = 0; k < label.length; k++) {
      const pattern = DIGITS[label[k]];
      if (!pattern) continue;
      // drawDigit 只画 1 倍；这里每个亮像素画 2×2，等于把点阵放大一倍 ——
      // 320 逻辑宽下 1 倍数字只有 3×5，实测处在可读性边缘。
      for (let ry = 0; ry < pattern.length; ry++) {
        for (let rx = 0; rx < pattern[ry].length; rx++) {
          if (pattern[ry][rx] !== '1') continue;
          // 点阵里 '1' 的位置直接映射到屏幕，不翻转 ——
          // 之前把 rx 乘了 2 却把图案宽度当成 3，导致每行像素
          // 落到反方向，实测数字整个左右镜像（2 读成 Ƨ）。
          // 这里 rx 递增 = x 递增，就是正确的方向。
          px(
            ctx,
            px0 + padX + k * (dw + 2) + rx * 2,
            py0 + padY + ry * 2,
            2,
            2,
            activeId === b.id ? '#ffe08a' : '#ded2b6',
          );
        }
      }
    }
  });

  /* ── 探索者：正在执行的任务，画成一个走进镇里的小人 ──
     位置完全由任务的真实 steps 决定（不是自己的计时器），
     所以停止任务时他会停在原地并沿原路退出。 */
  if (activeTask) {
    // 目标：优先去「这个任务读过的源所在的那栋楼」；没有就走到最新的楼。
    // 终点必须来自真实楼位 —— 之前写死一个点，而那个点上没有楼。
    const idx = targetIndexOf(srcIds, town);
    const dest = idx >= 0 ? buildingCenter(idx) : undefined;
    const ex = explorerFor(
      activeTask.status,
      activeTask.steps.length,
      STEP_TEXT.length, // 真实分母，不再写死 5
      srcCount, // 真实读到的源数
      dest,
    );
    drawExplorer(ctx, at, ex, tick, G);
  }

  /* ── 空地提示 ── */
  if (town.length === 0) {
    const c = at(G / 2, G / 2);
    for (let k = 0; k < 22; k++) {
      const t = (k / 22) * Math.PI * 2;
      px(ctx, c.x + Math.cos(t) * 26, c.y + Math.sin(t) * 13, 2, 1, LIGHT.rimSoft);
    }
  }

  /* ── 选中高亮 ── */
  if (activeId) {
    const idx = town.findIndex((b) => b.id === activeId);
    if (idx >= 0) {
      const s = slotFor(idx);
      const { fp, bodyH } = heightFor(town[idx]);
      const x0 = s.gx + (1 - fp) / 2;
      const y0 = s.gy + (1 - fp) / 2;
      const z = bodyH + 1;
      const c = [at(x0, y0, z), at(x0 + fp, y0, z), at(x0 + fp, y0 + fp, z), at(x0, y0 + fp, z)];
      for (let k = 0; k < 4; k++) {
        line(ctx, c[k].x, c[k].y, c[(k + 1) % 4].x, c[(k + 1) % 4].y, LIGHT.rim);
      }
    }
  }

  /* ── 暗角 ── */
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = `rgba(20, 16, 40, ${(0.022 * (1 - i / 12)).toFixed(4)})`;
    ctx.fillRect(0, 0, i, h);
    ctx.fillRect(w - i, 0, i, h);
    ctx.fillRect(0, 0, w, i);
  }
}

/* ══════════════════════════ 远景 ══════════════════════════ */

function drawHills(ctx: CanvasRenderingContext2D, w: number, horizon: number, groundY: number) {
  // 山脊不能画到网格区里：山脚到地面线之上就停，
  // 否则山会盖住后排的楼。
  const limit = Math.min(groundY - 4, horizon + 22);
  const layers = [
    { color: FAR.mtnFar, amp: 8, off: 0.6, base: horizon - 4 },
    { color: FAR.mtnMid, amp: 5, off: 2.1, base: horizon + 2 },
    { color: FAR.hillNear, amp: 3, off: 4.4, base: horizon + 6 },
  ];
  for (const L of layers) {
    let prev = L.base;
    for (let x = 0; x <= w; x += 8) {
      const y = Math.round(L.base - Math.abs(Math.sin((x / w) * Math.PI * 1.6 + L.off)) * L.amp);
      px(ctx, x, y, 8, Math.max(1, limit - y), L.color);
      if (x > 0) line(ctx, x - 8, prev, x, y, L.color);
      prev = y;
    }
  }
}

/* ══════════════════════════ 一栋楼 ══════════════════════════ */

function drawOne(
  ctx: CanvasRenderingContext2D,
  b: TownBuilding,
  gx: number,
  gy: number,
  at: At,
  active: boolean,
  tick: number,
) {
  const { spec, bodyH, fp } = heightFor(b);
  // 这栋楼记录得扎不扎实 —— 决定窗亮不亮、墙面有没有裂缝
  const q = qualityOf(b);
  const x0 = gx + (1 - fp) / 2;
  const y0 = gy + (1 - fp) / 2;
  const walls = TIER_WALLS[spec.id];
  const glass = TIER_GLASS[spec.id];

  // ── 台基：比楼体大一圈，压在草地上 ──
  fillQuad(
    ctx,
    [
      at(x0 - PAD, y0 - PAD), at(x0 + fp + PAD, y0 - PAD),
      at(x0 + fp + PAD, y0 + fp + PAD), at(x0 - PAD, y0 + fp + PAD),
    ],
    shade(GROUND.grassTopLo, 0.84),
  );
  // ── 投影：楼体在地面上的实投影 ──
  // 必须用**实色**，不能用半透明黑 —— 实测 rgba(26,22,44,0.30) 叠在
  // #5c9a4e 上得到 (72,116,62)，和草地暗色 (74,131,64) 只差一点，
  // 肉眼等于没画。像素画里阴影就该是草地上一个明确的更深色块。
  //
  // 方向：光源在左上（太阳画在 0.16w），阴影必须朝**屏幕右下**。
  // 等距里 gx 和 gy 同时加 = 屏幕上垂直下落，不是右下 ——
  // 之前两轴同加，投影全落在楼的正下方，
  // 读成「楼浮在草地上的一块垫子上」，且和太阳方向矛盾。
  // 屏幕右下 = 只加 gx（+gx 在屏幕上就是右偏下）。
  const SO = 0.55;
  fillQuad(
    ctx,
    [
      at(x0 + SO, y0 + 0.02), at(x0 + fp + SO, y0 + 0.02),
      at(x0 + fp + SO, y0 + fp + 0.02), at(x0 + SO, y0 + fp + 0.02),
    ],
    '#3d6b34',
  );
  // 楼脚与地面之间的接触暗边（S6）：让楼「压」在草上
  fillQuad(
    ctx,
    [
      at(x0 - 0.02, y0 + fp - 0.02), at(x0 + fp + 0.02, y0 + fp - 0.02),
      at(x0 + fp + 0.02, y0 + fp + 0.10), at(x0 - 0.02, y0 + fp + 0.10),
    ],
    '#35602e',
  );

  // ── 两个可见立面 ──
  fillQuad(
    ctx,
    [at(x0, y0 + fp, bodyH), at(x0 + fp, y0 + fp, bodyH), at(x0 + fp, y0 + fp, 0), at(x0, y0 + fp, 0)],
    walls.left,
  );
  fillQuad(
    ctx,
    [at(x0 + fp, y0 + fp, bodyH), at(x0 + fp, y0, bodyH), at(x0 + fp, y0, 0), at(x0 + fp, y0 + fp, 0)],
    walls.right,
  );

  // ── 窗 ──
  drawFacade(ctx, x0, y0, fp, bodyH, spec.facade, glass, at, q.floors);

  // ── 顶面 + 屋顶 ──
  drawRoofTop(ctx, x0, y0, fp, bodyH, spec.roof, spec.id, at, tick);

  // ── 墙面裂缝：只有标题的楼层越多，裂缝越多 ──
  // 为什么必须画在立面上、而不是加个角标：
  //   角标是「说明」，裂缝是「外观」。
  //   记录本的价值在于一眼看得出状态，不需要点开才发现。
  const cracks = crackCount(q);
  for (let i = 0; i < cracks; i++) {
    // 固定位置而非随机：刷新时裂缝不能跳来跳去
    const fx = 0.26 + i * 0.22;
    const zTop = bodyH * (0.55 + (i % 2) * 0.12);
    const c1 = at(x0 + fp * fx, y0 + fp, zTop);
    const c2 = at(x0 + fp * fx, y0 + fp, zTop - 3);
    ctx.fillStyle = '#2b2320';
    ctx.fillRect(Math.round(c1.x), Math.round(c1.y), 1, 3);
    ctx.fillRect(Math.round(c2.x) + 1, Math.round(c2.y), 1, 2);
  }

  // ── 「有出处」的层：门厅亮一盏灯 ──
  // 这是整面立面上唯一的暖光，所以它必须少见。
  if (q.solid > 0) {
    const g = at(x0 + fp * 0.5, y0 + fp, 1.2);
    px(ctx, g.x - 1, g.y - 2, 3, 2, glass.lit);
    px(ctx, g.x, g.y, 1, 1, glass.lit);
  }

  // ── 轮廓：顶沿高光 + 中棱 AO + 落地 AO ──
  const tl = at(x0, y0 + fp, bodyH);
  const tm = at(x0 + fp, y0 + fp, bodyH);
  const tr = at(x0 + fp, y0, bodyH);
  line(ctx, tl.x, tl.y, tm.x, tm.y, walls.leftHi);
  line(ctx, tm.x, tm.y, tr.x, tr.y, walls.rightHi);
  line(ctx, tm.x, tm.y, at(x0 + fp, y0 + fp, 0).x, at(x0 + fp, y0 + fp, 0).y, LIGHT.ao);
  const g1 = at(x0, y0 + fp, 0);
  const g2 = at(x0 + fp, y0 + fp, 0);
  line(ctx, g1.x, g1.y, g2.x, g2.y, LIGHT.aoStrong);

  if (active) {
    const c = [at(x0, y0, bodyH), at(x0 + fp, y0, bodyH), at(x0 + fp, y0 + fp, bodyH), at(x0, y0 + fp, bodyH)];
    for (let k = 0; k < 4; k++) {
      line(ctx, c[k].x, c[k].y, c[(k + 1) % 4].x, c[(k + 1) % 4].y, LIGHT.rim);
    }
  }
}

/** 立面窗。三种语言：punched 点窗 / curtain 幕墙格 / ribbon 横带
 *
 *  quality 用**结构差异**表达，不靠颜色微差 —— 实测在 4 行 × 3px 的立面上，
 *  玻璃色只差几十个 RGB 值，肉眼读不出来（plain 窗 0 像素、也分不清）。
 *  所以改成：
 *    solid（有出处）→ 窗 + 一条横贯的亮光带，像夜里整层亮着
 *    plain（有内容）→ 正常窗
 *    bare （只有标题）→ **不画窗**，只留两道砌缝，一眼看出这层是空壳
 *  结构不同就不可能看错，颜色不同会。
 */
function drawFacade(
  ctx: CanvasRenderingContext2D,
  x0: number, y0: number, fp: number, h: number,
  facade: string,
  glass: { glass: string; lit: string; frame: string },
  at: At,
  floors: FloorQuality[],
) {
  const rows = Math.max(1, Math.floor(h / 3));
  // 视觉行 → 楼层。楼被压缩时（30 层画 20 行）一行代表好几层，
  // 取其中最差的那一档 —— 一栋楼里有一层是空壳，那一带就该显出来。
  const gradeAt = (r: number): FloorGrade => {
    if (floors.length === 0) return 'bare';
    const lo = Math.floor((r / rows) * floors.length);
    const hi = Math.max(lo + 1, Math.floor(((r + 1) / rows) * floors.length));
    const group = floors.slice(lo, hi);
    if (group.some((f) => f.grade === 'bare')) return 'bare';
    if (group.every((f) => f.grade === 'solid')) return 'solid';
    return 'plain';
  };

  for (let r = 0; r < rows; r++) {
    const z = 1 + r * 3;
    if (z + 1 > h) break;
    const g = gradeAt(r);

    // ── bare：不画窗，画成**未完工的毛坯面** ──
    // 「暗一点的窗」读不出来（实测色差只有几十个 RGB 值）。
    // 毛坯面用三道横向砌缝 + 立面中部一条竖向脚手架痕，
    // 和右侧有窗的楼层形成结构差异，不可能看错。
    if (g === 'bare') {
      for (let k = 0; k < 3; k++) {
        const zz = z + k * 0.7;
        if (zz > h) break;
        const a1 = at(x0 + fp * 0.06, y0 + fp, zz);
        const a2 = at(x0 + fp * 0.94, y0 + fp, zz);
        line(ctx, a1.x, a1.y, a2.x, a2.y, shade(glass.frame, 0.78));
        const b1 = at(x0 + fp, y0 + fp * 0.06, zz);
        const b2 = at(x0 + fp, y0 + fp * 0.94, zz);
        line(ctx, b1.x, b1.y, b2.x, b2.y, shade(glass.frame, 0.64));
      }
      // 竖向分缝：让「未开窗」比「横向条纹」更明确
      const v1 = at(x0 + fp * 0.5, y0 + fp, z);
      const v2 = at(x0 + fp * 0.5, y0 + fp, Math.min(h, z + 2.4));
      line(ctx, v1.x, v1.y, v2.x, v2.y, shade(glass.frame, 0.86));
      continue;
    }

    if (facade === 'ribbon') {
      // 横带窗：整层一条
      const a1 = at(x0 + fp * 0.10, y0 + fp, z);
      const a2 = at(x0 + fp * 0.90, y0 + fp, z + 1);
      fillQuad(ctx, [a1, { x: a2.x, y: a1.y }, a2, { x: a1.x, y: a2.y }], glass.glass);
      const b1 = at(x0 + fp, y0 + fp * 0.10, z);
      const b2 = at(x0 + fp, y0 + fp * 0.90, z + 1);
      fillQuad(ctx, [b1, { x: b2.x, y: b1.y }, b2, { x: b1.x, y: b2.y }], shade(glass.glass, 0.78));
      if (g === 'solid') addGlow(ctx, x0, y0, fp, z, at, glass.lit, 0.10, 0.90);
      continue;
    }

    const cols = facade === 'curtain' ? 3 : 2;
    const wSpan = facade === 'curtain' ? 0.22 : 0.28;
    for (let c = 0; c < cols; c++) {
      const f0 = 0.14 + c * ((0.72 - wSpan) / Math.max(1, cols - 1));
      const p1 = at(x0 + fp * f0, y0 + fp, z);
      const p2 = at(x0 + fp * (f0 + wSpan), y0 + fp, z + 1);
      fillQuad(ctx, [p1, { x: p2.x, y: p1.y }, p2, { x: p1.x, y: p2.y }], glass.glass);
      const q1 = at(x0 + fp, y0 + fp * f0, z);
      const q2 = at(x0 + fp, y0 + fp * (f0 + wSpan), z + 1);
      fillQuad(ctx, [q1, { x: q2.x, y: q1.y }, q2, { x: q1.x, y: q2.y }], shade(glass.glass, 0.76));
    }
    if (g === 'solid') addGlow(ctx, x0, y0, fp, z, at, glass.lit, 0.08, 0.92);
  }
}

/** 一层亮光带：横贯正立面的一道暖光。
 *  必须比窗更宽 —— 它是这一层「有出处」的唯一标志，
 *  和对面的空墙形成结构差异，而不是色调差异。 */
function addGlow(
  ctx: CanvasRenderingContext2D,
  x0: number, y0: number, fp: number, z: number,
  at: At,
  color: string,
  f0: number,
  f1: number,
) {
  const p1 = at(x0 + fp * f0, y0 + fp, z);
  const p2 = at(x0 + fp * f1, y0 + fp, z + 0.9);
  fillQuad(ctx, [p1, { x: p2.x, y: p1.y }, p2, { x: p1.x, y: p2.y }], color);
}

/**
 * 屋顶成色牌 —— 把一栋楼的记录质量缩成一面三格小旗。
 *
 * 三格代表三种楼层，**从上到下**：有出处 / 有内容 / 只有标题。
 * 只有真的存在那一档才挂对应格子，格高按占比。
 *
 * 为什么必须存在这面旗：
 *   实测 4 层的楼立面只有 4 行 × 3px，单层的窗/缝差异要盯着看才分得出。
 *   「一眼可读」必须在**整栋的尺度**上给信号 —— 单层细节做不到，
 *   而且层数越多单层越被压扁。旗不随层数衰减。
 *
 * 尺寸是量出来的，不是估的：
 *   首版做 3×2 的格子，实测只有 4 个蓝像素、9 个灰像素，
 *   放大看不出形状。改成每格 5 宽 × 3 高、加深色描边，
 *   三格连成一整块 5×9 的旗面，才读得成「一面旗」。
 */
function drawGradeFlag(
  ctx: CanvasRenderingContext2D,
  at: At,
  x0: number, y0: number, bodyH: number,
  solid: number, plain: number, bare: number,
) {
  const total = solid + plain + bare;
  if (total === 0) return;

  const slots: Array<{ n: number; color: string }> = [
    { n: solid, color: '#ffe08a' }, // 有出处：暖金
    { n: plain, color: '#8fbdd6' }, // 有内容：冷蓝
    { n: bare, color: '#8a7361' }, // 只有标题：土灰
  ];
  const present = slots.filter((s) => s.n > 0);
  if (present.length === 0) return;

  const maxN = Math.max(...present.map((s) => s.n), 1);
  // 尺寸是量出来的：
  //   首版 3×2 格 → 实测只有 4 个蓝像素，看不出形状。
  //   次版 5×3 格 + 描边内缩 → 内填只剩 3×3，仍会丢。
  //   现在 7×5 格、不内缩（描边只画上下两条），
  //   保证每一档至少有 7×3=21 个纯色像素，放大就是一块明确的色带。
  const CELL_W = 7;
  const CELL_H = 5;

  // 旗杆：立在屋顶**左后角**（朝天空那一侧）。
  // 右后角正好是楼体侧墙，实测旗面被墙色盖掉一半。
  const base = at(x0, y0, bodyH);
  const flagH = present.length * CELL_H;
  const poleH = flagH + 6;
  const px0 = Math.round(base.x) - 2;
  const py0 = Math.round(base.y) - poleH;

  // 杆：1px 竖线 + 顶帽，2px 宽才读得出是杆（1px 会像噪点）
  ctx.fillStyle = '#4a3222';
  ctx.fillRect(px0, py0, 2, poleH);
  ctx.fillRect(px0 - 1, py0, 4, 1);

  let fy = py0 + 1;
  for (const s of present) {
    const hgt = Math.max(CELL_H, Math.round((s.n / maxN) * CELL_H * 1.4));
    // 纯色块 + 上下各一条深色分隔线（不内缩，不浪费像素）
    ctx.fillStyle = s.color;
    ctx.fillRect(px0 + 2, fy, CELL_W, hgt);
    ctx.fillStyle = '#3a2a1e';
    ctx.fillRect(px0 + 2, fy, CELL_W, 1);
    ctx.fillRect(px0 + 2, fy + hgt - 1, CELL_W, 1);
    fy += hgt;
  }
}

/** 顶面与屋顶装饰，五种形态 */
function drawRoofTop(
  ctx: CanvasRenderingContext2D,
  x0: number, y0: number, fp: number, h: number,
  roof: string, tierId: string,
  at: At,
  tick: number,
) {
  const S = ROOF_SHADE[tierId as keyof typeof ROOF_SHADE] ?? ROOF_SHADE.cottage;

  if (roof === 'gable' || roof === 'hip') {
    const peak = h + (roof === 'gable' ? 7 : 4);
    const mA = at(x0, y0 + fp / 2, peak);
    const mB = at(x0 + fp, y0 + fp / 2, peak);
    // 前坡受光
    fillQuad(ctx, [at(x0, y0 + fp, h), at(x0 + fp, y0 + fp, h), mB, mA], S.roofFront);
    // 后坡背光 —— 必须画，省掉会露出楼板
    fillQuad(ctx, [at(x0, y0, h), at(x0 + fp, y0, h), mB, mA], S.roofBack);
    // 两山墙
    fillQuad(ctx, [at(x0, y0, h), at(x0, y0 + fp, h), mA], S.gableLeft);
    fillQuad(ctx, [at(x0 + fp, y0, h), at(x0 + fp, y0 + fp, h), mB], S.gableRight);
    line(ctx, mA.x, mA.y, mB.x, mB.y, S.ridgeHi);
    const e1 = at(x0, y0 + fp, h);
    const e2 = at(x0 + fp, y0 + fp, h);
    line(ctx, e1.x, e1.y, e2.x, e2.y, S.eaveLine);
    return;
  }

  const top = [at(x0, y0, h), at(x0 + fp, y0, h), at(x0 + fp, y0 + fp, h), at(x0, y0 + fp, h)];
  fillQuad(ctx, top, S.roofFront);

  if (roof === 'parapet') {
    for (let k = 0; k < 4; k++) {
      const p1 = top[k];
      const p2 = top[(k + 1) % 4];
      line(ctx, p1.x, p1.y, p2.x, p2.y, S.ridge);
      line(ctx, p1.x, p1.y - 1, p2.x, p2.y - 1, S.gableLeft);
    }
    return;
  }

  if (roof === 'setback') {
    const k2 = 0.58;
    const ox = x0 + (fp - fp * k2) / 2;
    const oy = y0 + (fp - fp * k2) / 2;
    const z = h + 4;
    const t2 = [at(ox, oy, z), at(ox + fp * k2, oy, z), at(ox + fp * k2, oy + fp * k2, z), at(ox, oy + fp * k2, z)];
    fillQuad(ctx, [at(ox, oy + fp * k2, h), at(ox + fp * k2, oy + fp * k2, h), t2[2], t2[3]], S.gableLeft);
    fillQuad(ctx, [at(ox + fp * k2, oy + fp * k2, h), at(ox + fp * k2, oy, h), t2[1], t2[2]], S.gableRight);
    fillQuad(ctx, t2, S.ridgeHi);
    return;
  }

  if (roof === 'crown') {
    let z = h;
    for (const st of [{ k: 0.64, dh: 3 }, { k: 0.44, dh: 3 }, { k: 0.26, dh: 3 }]) {
      const ox = x0 + (fp - fp * st.k) / 2;
      const oy = y0 + (fp - fp * st.k) / 2;
      const tp = [
        at(ox, oy, z + st.dh), at(ox + fp * st.k, oy, z + st.dh),
        at(ox + fp * st.k, oy + fp * st.k, z + st.dh), at(ox, oy + fp * st.k, z + st.dh),
      ];
      fillQuad(ctx, [at(ox, oy + fp * st.k, z), at(ox + fp * st.k, oy + fp * st.k, z), tp[2], tp[3]], S.gableLeft);
      fillQuad(ctx, [at(ox + fp * st.k, oy + fp * st.k, z), at(ox + fp * st.k, oy, z), tp[1], tp[2]], S.gableRight);
      fillQuad(ctx, tp, S.ridgeHi);
      z += st.dh;
    }
    const c = at(x0 + fp / 2, y0 + fp / 2, z);
    px(ctx, c.x, c.y - 7, 1, 7, TRIM.slabLo);
    if (Math.floor(tick / 8) % 2 === 0) px(ctx, c.x - 1, c.y - 9, 3, 2, '#ff5a4a');
    else px(ctx, c.x, c.y - 8, 1, 1, '#ff9a8a');
  }
}

/**
 * 探索者该去哪一栋楼。
 *
 * 规则（按优先级）：
 *  1. 该任务读过源的楼 —— 用源 id 去匹配楼里楼层的 evidence.sourceIds；
 *  2. 没有证据就找最新的那栋楼（探索者至少走到镇里最新的地方）；
 *  3. 一栋楼都没有 → -1（探索者在空地上走，这是诚实的）。
 *
 * 为什么必须真的去匹配：用户要的是「走到对应的楼里面」，
 * 走到一个和任务无关的楼里，比站在空地上更误导。
 */
function targetIndexOf(srcIds: string[], town: TownBuilding[]): number {
  if (town.length === 0) return -1;
  if (srcIds.length > 0) {
    for (let i = town.length - 1; i >= 0; i--) {
      const hit = town[i].records.some((r) => (r.evidence?.sourceIds ?? []).some((s) => srcIds.includes(s)));
      if (hit) return i;
    }
  }
  return town.length - 1;
}

/* ══════════════════════════ 命中测试 ══════════════════════════ */

/**
 * 每栋楼的可点区域。
 *
 * 之前用「楼层中部那个菱形」做命中，等距下它只有十几像素宽，
 * 实测 16 个采样点里只有 1 个能点中 —— 用户会觉得「点了没反应」。
 * 改成**整栋楼的屏幕包围框**（含高度），按深度倒序取最前面那栋。
 * 相邻楼位的包围框可能在角上相交，倒序保证点到的是视觉上最上层那栋。
 */
function hitTest(town: TownBuilding[], x: number, y: number, at: At): string | null {
  for (let i = town.length - 1; i >= 0; i--) {
    const b = town[i];
    const s = slotFor(i);
    const { fp, bodyH } = heightFor(b);
    const x0 = s.gx + (1 - fp) / 2;
    const y0 = s.gy + (1 - fp) / 2;
    // 楼的屏幕包围框：底面四角取极值，顶面再抬 bodyH
    const corners = [
      at(x0, y0, 0), at(x0 + fp, y0, 0),
      at(x0 + fp, y0 + fp, 0), at(x0, y0 + fp, 0),
      at(x0, y0, bodyH), at(x0 + fp, y0, bodyH),
      at(x0 + fp, y0 + fp, bodyH), at(x0, y0 + fp, bodyH),
    ];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of corners) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return b.id;
  }
  return null;
}
