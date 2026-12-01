/**
 * 探索者（Explorer）—— 把 Agent 的一次任务，画成一个走进小镇的小人。
 *
 * 为什么需要这个：
 *   「工坊里发起任务」在此之前只有一个进度条。用户看不到 Agent 去了哪里、
 *   读了谁的记忆、走的是哪条路径。把它画成人走进去，
 *   任务就不再是一行状态文字，而是一件能看的事。
 *
 * 关键约束（不许违反）：
 *   · 走的路线必须对应**真实的任务步骤**，不是随机动画。
 *     R3 禁止「定时动画冒充任务执行」—— 这里每一段路都挂在 steps 上，
 *     steps 不增加，人就停在原地。
 *   · 读过哪栋楼，就到哪栋楼门口停下并留下一个「记忆点」标记。
 *   · 任务被停止，人就沿原路退出去，不回退成「已完成」。
 *
 * 阶段：
 *   approach  从地图外走进来
 *   visiting  依次走到每个被读的知识源
 *   inside    进入那栋楼（画面里淡出）
 *   leaving   任务结束，走出去
 */

import { px } from './iso.ts';
import { shade, lighten } from './folk.ts';

export type ExplorerPhase = 'idle' | 'approach' | 'visiting' | 'inside' | 'done' | 'stopped';

export interface ExplorerState {
  phase: ExplorerPhase;
  /** 走到了第几个步骤（0 = 还没开始） */
  step: number;
  /** 一共几步。来自真实任务的 steps 数，不是估算 */
  total: number;
  /** 归一化位置（0..1 的地图坐标） */
  x: number;
  y: number;
  dir: 1 | -1;
  /** 已经采到的记忆点数量（读过几个源） */
  found: number;
  /** 当前正在读的源名，显示在头顶气泡里 */
  label: string;
}

/**
 * 从「任务状态」推导探索者当前在哪。
 *
 * 纯函数：同样的入参永远得到同一个位置 ——
 * 这样停止/回放/刷新都不会让小人瞬移。
 *
 * @param status     任务状态
 * @param stepCount  已执行步骤数（真实）
 * @param totalSteps 总步骤数（真实，来自 STEP_TEXT.length）
 * @param sourceCount 这个任务真正读到的源数量（来自报告的 sourceIds）
 * @param target     要去的那栋楼在地图上的归一化中心点。
 *                   不传就走到镇中央的空地。
 *                   **必须由调用方按真实楼位算** —— 之前这里写死 (0.34, 0.50)，
 *                   而楼实际长在 (0,0)/(0.25,0.11)… 那个点上什么都没有，
 *                   用户看到的是「小人走到空草地上停下」。
 */
export function explorerFor(
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped' | null,
  stepCount: number,
  totalSteps: number,
  sourceCount: number,
  target?: { x: number; y: number },
): ExplorerState {
  const dest = target ?? { x: 0.5, y: 0.5 };
  const base: ExplorerState = {
    phase: 'idle',
    step: 0,
    total: totalSteps,
    x: 0.5,
    y: 1.02,
    dir: 1,
    found: 0,
    label: '',
  };
  if (!status || status === 'queued') return base;

  if (status === 'stopped' || status === 'failed') {
    // 停下来了：沿原路退到门口，不再往里走
    const k = Math.min(1, stepCount / Math.max(1, totalSteps));
    return {
      ...base,
      phase: 'stopped',
      step: stepCount,
      total: totalSteps,
      x: 0.5 - 0.28 * k,
      y: 0.98 - 0.10 * k,
      dir: -1,
      found: Math.min(sourceCount, stepCount),
    };
  }

  const progress = Math.min(1, stepCount / Math.max(1, totalSteps));

  if (status === 'done') {
    // 完成：停在**目标楼门口**，不是随便一个点。
    return {
      ...base,
      phase: 'done',
      step: totalSteps,
      total: totalSteps,
      x: dest.x,
      y: dest.y,
      dir: -1, // 面朝来路，像「办完事回头看了一眼」
      found: sourceCount,
    };
  }

  // running：从画布下缘外走进来，一路走到目标楼。
  // 路径由「入口 → 路口 → 目标」三段构成，
  // 所以不管那栋楼在镇上的哪个格，路都是通向它的。
  const entry = { x: 0.5, y: 1.02 }; // 画外
  const gate = { x: 0.5, y: 0.88 }; // 下缘路口
  const path = [entry, gate, { x: (gate.x + dest.x) / 2, y: (gate.y + dest.y) / 2 }, dest];
  const t = progress * (path.length - 1);
  const i = Math.min(path.length - 2, Math.floor(t));
  const f = t - i;
  const a = path[i];
  const b = path[i + 1];
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;

  const atDest = progress >= 1;
  return {
    // 走到终点就是「进楼里」，这与文案「已进楼里」一致
    phase: atDest ? 'inside' : 'approach',
    step: stepCount,
    total: totalSteps,
    x,
    y,
    dir: b.x >= a.x ? 1 : -1,
    // 记忆点按**真实读到的源数**给，不按步数推算 —— small hack 会让
    // 一个只读到 1 个源的报告显示 3 个记忆点。
    found: stepCount >= totalSteps ? sourceCount : Math.min(sourceCount, Math.floor(progress * sourceCount)),
    label: '',
  };
}

/**
 * 画探索者：比普通居民大一档、带一圈光环，一眼能认出来。
 *
 * 为什么必须比居民显眼：镇上有若干居民在走，
 * 探索者代表「正在执行的任务」，不能被认成其中一个路人。
 * 加一圈琥珀色光环 + 头顶箭头，是这个画布里唯一的「高亮态」。
 */
export function drawExplorer(
  ctx: CanvasRenderingContext2D,
  at: (gx: number, gy: number, z?: number) => { x: number; y: number },
  s: ExplorerState,
  tick: number,
  /** 地图归一化坐标 → 世界格 */
  gridScale: number,
): void {
  if (s.phase === 'idle') return;

  const p = at(s.x * gridScale, s.y * gridScale, 0);
  const x = Math.round(p.x);
  const y = Math.round(p.y);

  // 光环：只在 running 时呼吸，停下来就常亮
  const pulse = s.phase === 'approach' || s.phase === 'visiting';
  const ringOn = pulse ? Math.floor(tick / 6) % 2 === 0 : true;
  if (ringOn) {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      px(ctx, x + Math.cos(a) * 9, y + Math.sin(a) * 4.5, 1, 1, 'rgba(255, 226, 150, 0.85)');
    }
  }

  // 脚下影子
  px(ctx, x - 3, y, 7, 1, '#3d6b34');
  px(ctx, x - 2, y + 1, 5, 1, '#35602e');

  // 身体：比居民高 2px（12px 总高），便于辨认
  const walk = pulse ? (Math.floor(tick / 3) + s.step) % 2 : 0;
  if (pulse) {
    if (walk === 0) {
      px(ctx, x - 2, y - 3, 2, 3, '#2f2a36');
      px(ctx, x + 1, y - 2, 2, 2, '#2f2a36');
    } else {
      px(ctx, x - 2, y - 2, 2, 2, '#2f2a36');
      px(ctx, x + 1, y - 3, 2, 3, '#2f2a36');
    }
  } else {
    px(ctx, x - 2, y - 3, 2, 3, '#2f2a36');
    px(ctx, x + 1, y - 3, 2, 3, '#2f2a36');
  }

  // 外套：琥珀色，跟普通居民的衣服色系明显不同
  const coat = '#e8a83c';
  px(ctx, x - 2, y - 9, 5, 6, coat);
  px(ctx, x + 2, y - 9, 1, 6, shade(coat, 0.74));
  px(ctx, x - 2, y - 4, 5, 1, shade(coat, 0.62));
  // 领口
  px(ctx, x - 1, y - 9, 3, 1, lighten(coat, 1.25));

  // 手臂
  px(ctx, s.dir > 0 ? x + 2 : x - 3, y - 8, 1, 3, '#f2c9a0');

  // 头
  px(ctx, x - 2, y - 13, 4, 4, '#f2c9a0');
  px(ctx, x - 2, y - 13, 4, 1, '#3b2f28');
  px(ctx, s.dir > 0 ? x - 2 : x + 1, y - 12, 1, 2, '#3b2f28');
  px(ctx, s.dir > 0 ? x + 1 : x - 2, y - 12, 1, 1, '#241c1a');

  // 头顶箭头：指示「这是执行中的那一个」
  if (pulse) {
    const bob = Math.floor(tick / 4) % 2;
    const ay = y - 18 - bob;
    px(ctx, x, ay, 1, 3, '#fff3c8');
    px(ctx, x - 1, ay + 1, 1, 1, '#fff3c8');
    px(ctx, x + 1, ay + 1, 1, 1, '#fff3c8');
  }

  // 已采到的记忆点：在身后留一串小菱形
  for (let i = 0; i < s.found; i++) {
    const bx = x - 6 - i * 5;
    const by = y + 3 + (i % 2);
    px(ctx, bx, by, 3, 1, '#ffe08a');
    px(ctx, bx + 1, by - 1, 1, 3, '#ffe08a');
  }
}

/** 进度条：真实步数 / 总步数 */
export function explorerProgress(s: ExplorerState): number {
  if (s.total <= 0) return 0;
  return Math.min(100, Math.round((Math.min(s.step, s.total) / s.total) * 100));
}

/** 阶段的人话说明 */
export function explorerLabel(s: ExplorerState): string {
  switch (s.phase) {
    case 'idle': return '还没出发';
    case 'approach': return '正走进小镇';
    case 'visiting': return '正在翻记忆';
    case 'inside': return '已进楼里';
    case 'done': return '取完记忆，出来了';
    case 'stopped': return '中途被叫停，正退出去';
  }
}
