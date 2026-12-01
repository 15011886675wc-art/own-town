/**
 * 持久化 —— 让这个应用真的能记事。
 *
 * ── 为什么这是「能不能卖」的地基 ──
 * 在这之前，用户写的每一条待办、盖的每一层楼，刷新页面就没了。
 * 一个记不住东西的工具，卖给 ADHD 用户是在骗人 ——
 * 他们来这里的原因恰恰就是「我自己记不住」。
 * 所以持久化不是优化项，是这个产品成立的前提。
 *
 * ── 三个必须想清楚的问题 ──
 *
 * 1. 存什么、不存什么
 *    存：town（封顶的楼）、loose（悬着的事）、project（在建的楼）、
 *        audit、sources、items、reports……
 *    不存：selectedZone（UI 临时状态）、folk（每帧都在动，存了没意义）、
 *        tick（动画帧计数）
 *    存了 UI 状态会让「打开就自动弹某个面板」这种怪事发生；
 *    存了 folk 会让下次打开时小人停在半路。
 *
 * 2. 时间怎么处理（这里最容易错）
 *    store 里的 clock 是「模拟时钟」：每次动作 +1 分钟，为了日志可读可复现。
 *    如果原样存下来，明天打开时「今天碰过的事」还是「今天」——
 *    因为模拟时钟根本没走。那么「搁了 3 天」这个 ADHD 核心功能就是假的。
 *    正确做法：**装载时把模拟时钟校准到真实时间**。
 *    用户离开多久，时钟就该前进多久。
 *
 * 3. 数据坏了怎么办
 *    必须能降级到空状态而不是白屏。用户宁可从零开始，
 *    也不能打开一个报错的应用 —— 那会让他再也不打开第二次。
 *    所以解析失败一律回退，并且不静默吞掉（留一条 console.warn 给开发者）。
 */

import type { AppState } from './types';
import { initialState } from './seed';

const KEY = 'own-town/v1';
/** 版本号独立存：将来改数据结构时，靠它决定是迁移还是丢弃 */
const VERSION = 1;

interface Envelope {
  version: number;
  /** 写入时刻的真实时间（ISO）。用来校准模拟时钟。 */
  savedAt: string;
  /** 上一次运行时模拟时钟落在哪个时刻 */
  clock: string;
  state: AppState;
}

/**
 * 不该落盘的字段。
 *
 * 每一个都有具体理由，不是「看着像临时数据」就跳过：
 *   selectedZone — 打开就弹面板会吓到用户
 *   folk         — 每帧在动的动画位置，存下来会让小人卡在半路
 *   clock/seq    — 由外层信封单独管理
 */
const TRANSIENT: (keyof AppState)[] = ['selectedZone', 'folk'];

function stripForSave(state: AppState): AppState {
  const copy = { ...state };
  for (const k of TRANSIENT) {
    // selectedZone 归零，folk 清空（下次开场重新铺）
    if (k === 'selectedZone') copy.selectedZone = null;
    if (k === 'folk') copy.folk = [];
  }
  return copy;
}

/** 浏览器是否可用 localStorage（隐私模式下会抛异常） */
function storageAvailable(): boolean {
  try {
    const probe = '__ot_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * 把模拟时钟推到「现在」。
 *
 * store 的 clock 是演示时钟：每次动作只 +1 分钟，和真实时间无关。
 * 如果不校准，用户今晚记下的事，明天打开还是「今天」，
 * 「搁了几天」永远算不出来 —— 而这正是产品的主要卖点。
 *
 * 校准规则：取两者中**较晚**的那个。
 *   · 真实现在更晚 → 用真实现在（用户确实过了一天）
 *   · 存档里的 clock 更晚 → 保留（防止系统时间被调回去导致数据「穿越」）
 * 这样时间单调向前，不会倒退。
 */
function realignClock(savedClock: string): string {
  const now = Date.now();
  const saved = Date.parse(savedClock);
  if (Number.isNaN(saved)) return new Date(now).toISOString();
  return new Date(Math.max(now, saved)).toISOString();
}

export function loadState(): AppState {
  if (!storageAvailable()) return initialState;

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return initialState;
  }
  if (!raw) return initialState;

  let env: Envelope;
  try {
    env = JSON.parse(raw) as Envelope;
  } catch {
    console.warn('[own-town] 存档解析失败，已回退到空状态');
    return initialState;
  }

  // 版本不匹配：这一版还没有迁移逻辑，宁可丢弃也不要用半个旧结构去渲染。
  // 丢弃时保留原始字符串，方便开发者事后救数据（见下面 rescue 注释）。
  if (!env || env.version !== VERSION || !env.state) {
    console.warn('[own-town] 存档版本不匹配，已回退到空状态（原数据仍留在 localStorage）');
    return initialState;
  }

  // ── 结构兜底：任何一项缺失都补上默认值 ──
  // 不能直接相信存档：手改过的、半截写入的、跨版本残留的都可能。
  // 缺一个字段就让整个地图崩掉，用户就再也不会打开第二次。
  const base = initialState;
  const s = env.state;
  const merged: AppState = {
    ...base,
    ...s,
    // 这几个是「必须有」的集合，缺了就补空数组而不是 undefined
    town: Array.isArray(s.town) ? s.town : [],
    loose: Array.isArray(s.loose) ? s.loose : [],
    sources: Array.isArray(s.sources) ? s.sources : base.sources,
    items: Array.isArray(s.items) ? s.items : base.items,
    reports: Array.isArray(s.reports) ? s.reports : base.reports,
    tasks: Array.isArray(s.tasks) ? s.tasks : base.tasks,
    terms: Array.isArray(s.terms) ? s.terms : base.terms,
    audit: Array.isArray(s.audit) ? s.audit : [],
    // 小人重新铺（不持久化位置）
    folk: base.folk,
    // UI 状态一律复位
    selectedZone: null,
    // 时钟校准到真实现在
    clock: realignClock(s.clock ?? env.clock ?? new Date().toISOString()),
  };

  // ── project 必须逐字段合并，不能整体覆盖 ──
  //
  // 这里是实测崩过的坑：存档里如果 project 只有 { stage: 'idle' }，
  // `{ ...base, ...s }` 会让它**整体覆盖** base 的完整 project，
  // 于是丢掉了 id 和 floors —— 而 UI 第一件事就是读 pj.floors.length，
  // 直接抛异常，整页白屏，用户打开一片空白。
  //
  // 教训：顶层 spread 只能保住「s 里没有的顶层键」，
  // 保不住「s 里有的嵌套对象」缺的字段。嵌套对象必须显式合并。
  const pj = (s.project ?? {}) as Partial<AppState['project']>;
  merged.project = {
    ...base.project,
    ...pj,
    floors: Array.isArray(pj.floors) ? pj.floors : [],
    // stage 必须是已知值，否则画布会拿一个不认识的阶段去渲染
    stage: ['idle', 'foundation', 'building', 'topped'].includes(pj.stage as string)
      ? (pj.stage as AppState['project']['stage'])
      : 'building',
  };

  // 悬着的事逐条兜底：缺 doneAt 的当成未完成，缺 touchedAt 的用 createdAt 补。
  // 一条坏数据不该让整块消失（那正是「记不住」）。
  merged.loose = merged.loose
    .filter((e) => e && typeof e.id === 'string' && typeof e.title === 'string')
    .map((e) => ({
      ...e,
      note: typeof e.note === 'string' ? e.note : '',
      createdAt: e.createdAt || merged.clock,
      touchedAt: e.touchedAt || e.createdAt || merged.clock,
      doneAt: e.doneAt ?? null,
      // 老存档没有这个字段（它是后加的），补 0 而不是 undefined ——
      // undefined 会渲染成「碰过 undefined 次」，那是界面上的一道裂缝。
      touchCount: typeof e.touchCount === 'number' && e.touchCount >= 0 ? e.touchCount : 0,
      // 老存档没有 droppedAt（软删除是后加的）。补 null 是安全的：
      // 老版本里划掉是真删，所以存档里不可能有「已划掉」的条目需要恢复。
      droppedAt: typeof e.droppedAt === 'string' && e.droppedAt ? e.droppedAt : null,
    }));

  return merged;
}

/** 写入。失败时静默降级（配额满、隐私模式），但让调用方知道结果。 */
export function saveState(state: AppState): boolean {
  if (!storageAvailable()) return false;
  const env: Envelope = {
    version: VERSION,
    savedAt: new Date().toISOString(),
    clock: state.clock,
    state: stripForSave(state),
  };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(env));
    return true;
  } catch (err) {
    // 配额满时最可能是 audit 太长 —— 砍掉最老的一半再试一次。
    // 记录本不该因为日志太多而写不进去。
    try {
      const slim: Envelope = {
        ...env,
        state: { ...env.state, audit: env.state.audit.slice(0, 50) },
      };
      window.localStorage.setItem(KEY, JSON.stringify(slim));
      console.warn('[own-town] 存储接近上限，已裁剪审计日志', err);
      return true;
    } catch {
      console.warn('[own-town] 写入失败，本次改动只在内存里', err);
      return false;
    }
  }
}

/** 清空（给未来的「重新开始」用，也让调试能一键重置） */
export function clearState(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* 忽略 */
  }
}

/** 存档是否存在、多大 —— 用于给用户一个「数据在本地」的确认 */
export function storageInfo(): { exists: boolean; bytes: number; savedAt: string | null } {
  if (!storageAvailable()) return { exists: false, bytes: 0, savedAt: null };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { exists: false, bytes: 0, savedAt: null };
    let savedAt: string | null = null;
    try {
      savedAt = (JSON.parse(raw) as Envelope).savedAt ?? null;
    } catch {
      /* 坏档也算存在 */
    }
    return { exists: true, bytes: raw.length, savedAt };
  } catch {
    return { exists: false, bytes: 0, savedAt: null };
  }
}
