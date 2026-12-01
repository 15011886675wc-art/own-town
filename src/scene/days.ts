/**
 * 「做成的事」—— 这个产品最缺的那一半。
 *
 * ── 为什么必须补上 ──
 * 现有的所有待办工具只记「你还没做什么」。而对 ADHD 用户来说，
 * 「感觉自己一整天什么都没干」和「我忘了交电费」是同等强度的痛苦 ——
 * 甚至更深，因为前者会引发羞耻，羞耻导致不敢打开应用，应用就死了。
 * Todoist、滴答清单、Notion 全都死在同一个地方：清单变成了罪证。
 *
 * Own Town 有个别人没有的东西：用户点「做完」时，
 * doneAt 是**真的被记下来的**。但 UI 把它扔了，只留一个数字。
 * 这是把最有价值的数据丢掉，然后只展示让人难受的那一半。
 *
 * ── 为什么按「本地日历天」而不是 24 小时 ──
 * 昨晚 23:50 做完的事，今早 8 点打开时如果按 24h 算还在「今天」，
 * 而按日历天算就是「昨天」。用户心里的「今天」是日历天 ——
 * 「我今早做完的」和「我昨晚做完的」是两件事，不能被算法抹平。
 *
 * ── 为什么不同时显示「这周」──
 * 一次只给一个时间尺度。同时给「今天 3 件 / 这周 17 件」会变成统计报表，
 * 而统计报表是给管理者看的，不是给「想确认自己还行」的人看的。
 */

import type { LooseEnd } from '../data/types.ts';

const DAY = 86400000;

/**
 * 本地日历天的键，例如 '2026-12-1'。
 *
 * 不能用 toISOString().slice(0,10) —— 那是 UTC 日期，
 * 在东八区，当地时间 0:00–8:00 之间会算成**前一天**，
 * 于是「今天做成的事」在早上八点前全部消失。
 * 这是个真实且很伤人的 bug：早起的人永远看不到自己的成果。
 */
export function localDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** 某个 ISO 时间是「今天」吗（按本地日历天） */
export function isToday(iso: string, now: string): boolean {
  const a = localDayKey(iso);
  return a !== '' && a === localDayKey(now);
}

/** 是「昨天」吗 —— 只用来给标题选词，不参与任何计算 */
export function isYesterday(iso: string, now: string): boolean {
  const a = Date.parse(iso);
  const b = Date.parse(now);
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  const da = new Date(a);
  const db = new Date(b);
  const keyA = new Date(da.getFullYear(), da.getMonth(), da.getDate()).getTime();
  const keyB = new Date(db.getFullYear(), db.getMonth(), db.getDate()).getTime();
  return Math.round((keyB - keyA) / DAY) === 1;
}

/** 最多展示几条。超过就折成 +N —— 一行塞满会变成一堵墙。 */
export const EVIDENCE_CAP = 4;

export interface DayEvidence {
  /** 今天做完的，按完成时间倒序（刚做完的排最前） */
  today: LooseEnd[];
  /** 最近 7 天做完、但不是今天的（今天的为空时才用它兜底） */
  recent: LooseEnd[];
  todayCount: number;
  /** 这一行实际要展示的条目（已按 cap 截过） */
  shown: LooseEnd[];
  /** 截掉的条数 */
  more: number;
  /** 标题：'今天做成' / '昨天做成' / '最近做成' / '' */
  title: string;
  /**
   * 该不该整块显示。
   *
   * 一件都没做成过 → 不显示。空着的一栏写「今天还没做成事」
   * 正好是这个产品最不该出现的一句话。
   */
  visible: boolean;
}

/**
 * 从悬着的事里算出「做成的事」。
 *
 * 注意：只读 doneAt，不改任何状态 —— 这是纯函数，
 * 可以被 node 直接单测，也可以在任何地方安全调用。
 */
export function dayEvidence(ends: LooseEnd[], now: string): DayEvidence {
  const done = ends.filter((e) => !!e.doneAt);

  const today = done
    .filter((e) => isToday(e.doneAt!, now))
    .sort((a, b) => Date.parse(b.doneAt!) - Date.parse(a.doneAt!));

  // 最近 7 天、但不是今天的
  const nowMs = Date.parse(now);
  const recent = done
    .filter((e) => !isToday(e.doneAt!, now))
    .filter((e) => {
      const t = Date.parse(e.doneAt!);
      if (Number.isNaN(t)) return false;
      const days = (nowMs - t) / DAY;
      return days >= 0 && days < 8;
    })
    .sort((a, b) => Date.parse(b.doneAt!) - Date.parse(a.doneAt!));

  // ── 今天有就只说今天 ──
  // 今天已经做成 3 件的人，不需要我们再提醒他「这周一共 17 件」——
  // 那是报表。他需要的是确认「今天我确实动了」。
  const primary = today.length > 0 ? today : recent;
  const title =
    today.length > 0
      ? '今天做成'
      : recent.length > 0
        ? isYesterday(recent[0].doneAt!, now)
          ? '昨天做成'
          : '最近做成'
        : '';

  const shown = primary.slice(0, EVIDENCE_CAP);

  return {
    today,
    recent,
    todayCount: today.length,
    shown,
    more: Math.max(0, primary.length - shown.length),
    title,
    visible: primary.length > 0,
  };
}

/**
 * 完成时间的人话，只用在「昨天/最近」那一档。
 * 今天的事不需要时间 —— 它们就是「今天」，标个 14:20 只会增加噪音。
 */
export function doneLabel(iso: string, now: string): string {
  if (isToday(iso, now)) return '';
  if (isYesterday(iso, now)) return '昨天';
  const days = Math.floor((Date.parse(now) - Date.parse(iso)) / DAY);
  if (!Number.isFinite(days) || days < 0) return '';
  return `${days} 天前`;
}
