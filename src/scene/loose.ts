/**
 * 悬着的事 —— 这个应用为 ADHD 使用者存在的核心理由。
 *
 * ── 诊断 ──
 * ADHD 的问题不是「记不住」，是「看不见就等于不存在」。
 * 现有的所有记笔记工具都是清单：写进去，滚到列表底部，然后忘掉。
 * 清单的致命问题是它**不占地方** —— 你得主动去打开它才想得起来。
 *
 * ── 这个文件解决的问题 ──
 * 给「还没做完的事」一个**在空间里一直占着的位置**。
 * 它没有被完成之前，就一直在小镇上杵着，你每次打开都看得见。
 * 这不是提醒（提醒可以被关掉），是**占位**（占位关不掉）。
 *
 * ── 为什么单独一个文件 ──
 * 它和「楼层记录」是两种东西，绝不能混进同一个数组：
 *   Floor  = 我已经做了什么（过去时，只在封顶后进小镇）
 *   Loose  = 我还没做什么（未来时，一直在镇子上，直到我处理它）
 * 混在一起，代码里到处要 if (isDone)，模型会烂掉。
 *
 * ── 什么算「到了该提醒的时候」──
 * 不是按时间提醒（ADHD 用户对定时提醒免疫，因为会全部静音）。
 * 是按**搁置时长**：一件事放了多少天没动，它就焦虑多少。
 * 所以只需要一个东西：ago（多少天没动）。其余判断都从它来。
 */

import type { LooseEnd } from '../data/types.ts';

const DAY = 86400000;

/** 搁置程度：决定它在镇子上有多吵。 */
export type Heat = 'fresh' | 'warm' | 'stale' | 'rotten';

/**
 * 一件事搁了多久 → 该有多急。
 *
 * 阈值取 1 / 3 / 7 天，而不是 24h / 72h：
 * ADHD 用户对「小时」没有感觉，对「过了一个周末」有感觉。
 * 7 天是「这件事已经变成心理负担」的分界线。
 */
export function heatOf(e: LooseEnd, now: string): Heat {
  const days = daysSince(e.touchedAt, now);
  if (days < 1) return 'fresh';
  if (days < 3) return 'warm';
  if (days < 7) return 'stale';
  return 'rotten';
}

/**
 * 还「活着」的条目 —— 悬着的事、做成的事，都只看这一份。
 *
 * ── 为什么需要一个统一的过滤器，而不是每处自己 filter ──
 * 划掉是软删除（droppedAt 有值），记录还在数组里。
 * 只要有**一处**忘了过滤，划掉的事就会从某个角落冒回来 ——
 * 那比不删更糟：用户会以为「划掉没用」。
 * 所以读 loose 的地方一律先过这道，不给自己漏的机会。
 */
export function liveEnds(ends: LooseEnd[]): LooseEnd[] {
  return ends.filter((e) => !e.droppedAt);
}

/** 划掉的（保留下来做行为数据，不进任何列表） */
export function droppedEnds(ends: LooseEnd[]): LooseEnd[] {
  return ends.filter((e) => !!e.droppedAt);
}

export function daysSince(iso: string, now: string): number {
  const a = Date.parse(iso);
  const b = Date.parse(now);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / DAY));
}

/**
 * 搁置的话术。
 *
 * 措辞规则（这条是产品原则，不是文案偏好）：
 *   · 不说「你拖延了」——指责会让 ADHD 用户直接关掉应用
 *   · 不说「还有 5 天」——倒计时会制造压力，压力会让人更不敢打开
 *   · 只说「几天没动了」——陈述事实，把判断权留给用户
 * 这和 quality.ts 的「只描述状态、不打分」是同一条原则的延续。
 */
export function heatLabel(h: Heat, days = -1): string {
  // ⚠ 全部用「N 天」这一种格式。
  //
  // 上一版是 base = { warm: '两天了', ... }，于是同一列卡片里同时出现
  // 「9 天」「3 天」「两天了」三种写法 —— 读者会以为它们量的是不同的东西。
  // 三天数并排时，格式必须完全一致，眼睛才能直接比较大小。
  //
  // 只在确实有天数时给数字：「0 天」是零信息量，
  // 而它旁边那句概括刚刚说过「今天动过」，两处自相矛盾会让人回头重读。
  if (days > 1) return `${days} 天`;
  return {
    fresh: '今天',
    warm: '2 天',
    stale: '一周',
    rotten: '很久',
  }[h];
}

/** 镇子上该把这件事画多大 —— 搁越久，占的地方越大（占位感越强）。 */
export function heatSize(h: Heat): number {
  return { fresh: 1, warm: 1.25, stale: 1.5, rotten: 1.85 }[h];
}

/**
 * 排序：最该被看见的排最前。
 *
 * 不是按时间倒序（最新的在最上，那是最容易被忘掉的排法），
 * 而是**搁最久的排最前** —— 让最危险的那件事永远在你的视线顶端。
 * 已完成的不参与排序。
 */
export function prioritize(ends: LooseEnd[], now: string): LooseEnd[] {
  return [...ends].sort((a, b) => {
    // 已完成的沉底
    if (!!a.doneAt !== !!b.doneAt) return a.doneAt ? 1 : -1;
    // 其余按搁置时长降序：越久越靠前
    return daysSince(b.touchedAt, now) - daysSince(a.touchedAt, now);
  });
}

/**
 * 一句话概括：现在最该担心的是什么。
 *
 * 返回 null 表示干净 —— 不是「0 件事」，是「没有一件在恶化」。
 * 空的状态必须是好消息，否则用户不敢打开第二次。
 */
export interface LooseDigest {
  open: number;
  done: number;
  /** 最久没动的那件，可能是空 */
  worst: LooseEnd | null;
  /** 已经搁到「放着很久」的有几件 */
  rotten: number;
  /** 给人看的一句话 */
  line: string;
  tone: 'calm' | 'watch' | 'alarm';
}

export function looseDigest(ends: LooseEnd[], now: string): LooseDigest {
  const open = ends.filter((e) => !e.doneAt);
  const done = ends.length - open.length;

  if (open.length === 0) {
    return {
      open: 0,
      done,
      worst: null,
      rotten: 0,
      // 完成的事要说出来，否则空状态读起来像「什么都没有」
      line: done > 0 ? `手上是干净的（这个月做完了 ${done} 件）。` : '手上是干净的。',
      tone: 'calm',
    };
  }

  const sorted = prioritize(open, now);
  const worst = sorted[0];
  const worstDays = daysSince(worst.touchedAt, now);
  const rotten = open.filter((e) => heatOf(e, now) === 'rotten').length;

  // 语气分三档：一件新事不算警报，搁久了才升级
  const tone: LooseDigest['tone'] =
    rotten > 0 ? 'alarm' : worstDays >= 3 ? 'watch' : 'calm';

  // 只说「最久的那一件」，不列清单 —— 列清单会让人看不过来然后关掉。
  // ADHD 用户需要的是「现在看这一件」，不是「你有 12 件事」。
  // 措辞改过一轮：原来的「N 件事在手上」没有动词，
  // 而「都是今天动过的」紧接着就被行里的「0 天」拆穿 ——
  // 同一屏自相矛盾是最伤信任的一种不清楚。
  // 现在只说两件事：**几件**、**今天碰没碰**，不再多说一个字。
  // ── 这条提要的存在条件，反复改过三次，最后一次才想清楚 ──
  //
  // v1：「N 件事在手上」—— 只是个计数，头部的 badge 已经写了。
  // v2：加上最久那件的名字和天数 —— 但下面第一张卡就是它，
  //     标题一样、天数一样，橙色带子占了 60px 却没说任何新东西。
  // v3（现在）：只在**不重复卡片内容**的状态下才出这一句。
  //     其余情况返回空串，组件据此整块不渲染。
  //
  // 判据很简单：这句话里的每个字，下面三行里已经有了吗？
  // 有了就不该说。空出来的 60px 还给列表。
  const line =
    worstDays < 1
      ? // 「今天碰过 N 件」不重复任何一张卡：卡片只显示每件各自的天数，
        // 不显示「都是今天」这个整体判断。这是新增信息。
        `今天碰过 ${open.length} 件事，都还新着。`
      : // 其余三种都在抄第一张卡的标题和天数 —— 不说话。
        '';

  return { open: open.length, done, worst, rotten, line, tone };
}
