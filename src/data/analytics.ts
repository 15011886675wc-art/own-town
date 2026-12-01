/**
 * 行为埋点 —— 只写本地，永不上传。
 *
 * ── 为什么这样做，而不是接一个第三方分析 SDK ──
 * 这个产品对用户的承诺写得很死：「数据只在这台设备的浏览器里，不上传到任何服务器」。
 * 接 Plausible / GA / Umami 都会让那句话变成假的 —— 而且用户没法验证，
 * 只能选择信或不信。一旦被骗一次，这个应用就不再是「可以写真话的地方」。
 *
 * 所以这里的做法是：事件只追加到 localStorage，攒着不出去。
 * 用户想看、想发给我们，自己点「导出使用数据」。
 * 数据是真的，承诺也是真的。
 *
 * ── 什么绝不记录（这是硬规则，不是偏好）──
 * 用户写的**任何文字**都不记。
 *   · 待办标题 —— 「给房东发邮件」「去查抑郁症诊断」这类内容一旦外流，
 *     代价由用户承担，收益归我们，这是不成立的交换。
 *   · 楼层标题、备注、分享进来的原文 —— 同理。
 * 只记**动作名 + 结构化的数字**：什么动作、第几次、隔了几天。
 * 这些足够回答「用户到底怎么用它」，不够拼出任何一句用户写过的话。
 *
 * ── 为什么不记录设备指纹 / UA / IP ──
 * 这里根本没有网络请求，所以拿不到 IP。UA 也不记 ——
 * 「这个人在用什么手机」对改进一个本地应用没有价值，
 * 而它是可以用来区分个体的信息。
 */

/** 只记这些动作名。新增必须先想清楚它回答什么问题。 */
export type TrackEvent =
  | 'add_loose'
  | 'touch_loose'
  | 'start_loose'
  | 'finish_loose'
  | 'drop_loose'
  | 'undo_drop'
  | 'rename_loose'
  | 'add_floor'
  | 'top_out'
  | 'new_project'
  | 'share_card'
  | 'share_link'
  | 'export_backup'
  | 'import_backup'
  | 'install';

/**
 * 结构化的数字。键必须是固定的枚举，不能是用户输入。
 * 用 map 而不是任意对象，是为了让「这里能塞进去什么」一眼可查。
 */
export interface TrackMeta {
  /** 这条待办搁了几天才被碰（只有 touch/finish/drop/start 有） */
  days?: number;
  /** 这是第几次碰它 */
  touchCount?: number;
  /** 当前有几件悬着的事 */
  open?: number;
  /** 当前楼层数 */
  floors?: number;
  /**
   * 渠道 / 用了哪个入口。
   * 'manual' = 剪贴板不可用，链接是让用户自己长按复制的。
   * 这个值存在的意义：如果大部分 share_link 都是 manual，
   * 说明分享在这个环境里对一半人是坏的 —— 那是个真问题。
   */
  via?: 'start' | 'direct' | 'manual';
}

export interface TrackEntry {
  /** 动作名 */
  e: TrackEvent;
  /** 发生时刻（epoch ms，比 ISO 短，省空间） */
  t: number;
  /** 结构化数字，可缺省 */
  m?: TrackMeta;
}

const KEY = 'own-town/events';
const OPT_OUT_KEY = 'own-town/analytics-off';

/**
 * 环形缓冲上限。
 *
 * 为什么是 800：一条事件 JSON 约 60-90 字节，800 条约 60KB，
 * 对 localStorage（通常 5MB）完全无害。
 * 再多也没有额外价值 —— 分析「前十次用起来是什么感觉」比「第一千次」重要得多，
 * 而无限增长会让存档变大、导出变慢。
 */
export const EVENT_CAP = 800;

/** 用户关掉了埋点 */
export function isOptedOut(): boolean {
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOptOut(off: boolean): void {
  try {
    if (off) window.localStorage.setItem(OPT_OUT_KEY, '1');
    else window.localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    /* 隐私模式下 localStorage 可能不可写，静默失败 */
  }
}

/** 读全部事件。坏数据一律当空处理 —— 埋点不该让应用崩。 */
export function readEvents(): TrackEntry[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (x) => x && typeof x.e === 'string' && typeof x.t === 'number',
    ) as TrackEntry[];
  } catch {
    return [];
  }
}

/**
 * 记一条。
 *
 * 调用点必须保证 meta 里只有数字和固定枚举 —— 
 * 这个函数无法自己校验「用户没把标题塞进来」，靠的是调用方守规矩，
 * 所以唯一的调用点在 AppCtx 的 dispatch 包装里，而不是散落在各个组件。
 */
export function track(e: TrackEvent, m?: TrackMeta): void {
  if (isOptedOut()) return;
  try {
    const list = readEvents();
    list.push({ e, t: Date.now(), ...(m ? { m } : {}) });
    // 超上限就砍掉最早的一半，而不是逐条 shift ——
    // shift 在 800 条上是 O(n) 每次调用，而砍一半摊销下来几乎为零。
    const trimmed = list.length > EVENT_CAP ? list.slice(-Math.floor(EVENT_CAP / 2)) : list;
    window.localStorage.setItem(KEY, JSON.stringify(trimmed));
  } catch {
    /* 写不进去就算了，埋点失败绝不能影响用户正在做的事 */
  }
}

/** 清空（用户在数据面板里点「清空使用数据」时调用） */
export function clearEvents(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* 忽略 */
  }
}

/**
 * 汇总 —— 给用户自己看，也给导出用。
 *
 * 为什么要有汇总而不只是原始日志：
 * 用户点开「使用数据」时想知道的不是「有哪些事件」，
 * 而是「我这几天到底在干嘛」。原始日志是给分析用的，汇总是给人看的。
 */
export interface TrackSummary {
  total: number;
  /** 每种动作各几次，按次数降序 */
  byEvent: Array<{ e: TrackEvent; n: number }>;
  /** 第一次和最后一次记录的日期（本地日历天） */
  firstDay: string;
  lastDay: string;
  /** 有活动的天数 —— 比「总共几天」更能说明是不是真的在用 */
  activeDays: number;
  /** 起个头用过几次（这个功能有没有人用，是唯一值得拿它验证的事） */
  startedCount: number;
  /** 平均在「搁了几天」之后才会去碰 —— 这个产品最核心的一个数 */
  avgDaysBeforeTouch: number | null;
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function summarize(events: TrackEntry[] = readEvents()): TrackSummary {
  const counts = new Map<TrackEvent, number>();
  const days = new Set<string>();
  let startedCount = 0;
  const daySamples: number[] = [];

  for (const ev of events) {
    counts.set(ev.e, (counts.get(ev.e) ?? 0) + 1);
    days.add(dayKey(ev.t));
    if (ev.e === 'start_loose') startedCount += 1;
    // 只有「碰它」这一类动作上的 days 才能回答「搁多久才回来」
    if (
      (ev.e === 'touch_loose' || ev.e === 'finish_loose') &&
      typeof ev.m?.days === 'number' &&
      ev.m.days >= 0
    ) {
      daySamples.push(ev.m.days);
    }
  }

  const byEvent = [...counts.entries()]
    .map(([e, n]) => ({ e, n }))
    .sort((a, b) => b.n - a.n);

  const times = events.map((e) => e.t).sort((a, b) => a - b);

  return {
    total: events.length,
    byEvent,
    firstDay: times.length ? dayKey(times[0]) : '',
    lastDay: times.length ? dayKey(times[times.length - 1]) : '',
    activeDays: days.size,
    startedCount,
    avgDaysBeforeTouch: daySamples.length
      ? Math.round((daySamples.reduce((a, b) => a + b, 0) / daySamples.length) * 10) / 10
      : null,
  };
}

/** 动作名的人话，给数据面板用 */
export const EVENT_LABEL: Record<TrackEvent, string> = {
  add_loose: '记一件事',
  touch_loose: '碰一下',
  start_loose: '起个头',
  finish_loose: '做完',
  drop_loose: '划掉',
  undo_drop: '撤销划掉',
  rename_loose: '改标题',
  add_floor: '盖一层',
  top_out: '封顶',
  new_project: '开新项目',
  share_card: '分享图片',
  share_link: '分享链接',
  export_backup: '导出备份',
  import_backup: '导入备份',
  install: '装到主屏',
};
