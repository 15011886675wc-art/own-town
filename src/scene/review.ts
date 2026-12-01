/**
 * 回看摘要 —— 把「你自己的记录」压缩成一句话，让人不用翻就懂。
 *
 * 为什么需要它：镇子一旦有十几栋楼，你打开只是看到一片房子，
 * 想不起「这周我到底干了什么」「哪栋是凑数的」。列表能列出所有东西，
 * 但列表不回答任何问题 —— 它只负责不隐藏。
 *
 * 这里只做两件列表做不到的事：
 *   1. 一句话概括「这段时间的记录密度」
 *   2. 点名哪些楼是空壳（不是打分，是说出事实）
 *
 * 严格只读已有字段（记录时间、正文、出处），不引入任何新输入、
 * 不做任何推断 —— 否则回看就变成了编故事。
 */

import type { TownBuilding } from '../data/types.ts';

/** 一条从记录里提炼出来的事实，带它来自哪栋楼 */
export interface ReviewNote {
  /** 说人话的一句话 */
  text: string;
  /** 语气：plain 平铺直叙 / warn 需要你看一眼 */
  tone: 'plain' | 'warn';
}

export interface ReviewDigest {
  /** 小镇一共几栋楼、几层 */
  buildings: number;
  floors: number;
  /** 真正写过东西的层数（有正文或出处） */
  realFloors: number;
  /** 只有标题的层数 */
  hollowFloors: number;
  /** 完全没有记录的楼（每层都只有标题） */
  hollowBuildings: TownBuilding[];
  /** 最近一次封顶是什么时候（ISO，可能为空） */
  latestToppedAt: string | null;
  /** 覆盖的源（去重） */
  sources: string[];
  /** 给界面直接读的几句话说 */
  notes: ReviewNote[];
}

const DAY = 86400000;

/** 一层算不算「真的记了东西」—— 和 quality.ts 同一把尺子 */
function hasSubstance(rec: { note?: string; evidence?: { sourceIds?: string[] } }): boolean {
  return !!rec.note?.trim() || (rec.evidence?.sourceIds?.length ?? 0) > 0;
}

/**
 * 生成回看摘要。
 *
 * @param town 全部已封顶的楼
 * @param now  当前时间（ISO）。由调用方给，方便测试固定时间。
 */
export function digestOf(town: TownBuilding[], now: string): ReviewDigest {
  let floors = 0;
  let realFloors = 0;
  const hollowBuildings: TownBuilding[] = [];
  const srcSet = new Set<string>();
  let latest = 0;

  for (const b of town) {
    floors += b.records.length;
    let realInThis = 0;
    for (const rec of b.records) {
      if (hasSubstance(rec)) realInThis++;
      for (const s of rec.evidence?.sourceIds ?? []) srcSet.add(s);
    }
    realFloors += realInThis;
    if (b.records.length > 0 && realInThis === 0) hollowBuildings.push(b);
    const t = Date.parse(b.toppedAt);
    if (!Number.isNaN(t) && t > latest) latest = t;
  }

  const hollowFloors = floors - realFloors;
  const sources = [...srcSet].sort();
  const notes: ReviewNote[] = [];

  if (town.length === 0) {
    notes.push({ tone: 'plain', text: '小镇还是空地。封顶第一栋楼，这里才会开始说话。' });
    return {
      buildings: 0, floors: 0, realFloors: 0, hollowFloors: 0,
      hollowBuildings: [], latestToppedAt: null, sources: [], notes,
    };
  }

  // ── 1. 记录密度：说清楚「有几层是真的」 ──
  // 不给百分比评分，只说比例和事实。评分会让人去刷数字，事实不会。
  const pct = floors > 0 ? Math.round((realFloors / floors) * 100) : 0;
  notes.push({
    tone: 'plain',
    text:
      floors === 0
        ? `${town.length} 栋楼都还没有楼层记录。`
        : `${town.length} 栋楼共 ${floors} 层，其中 ${realFloors} 层写了东西（${pct}%）。`,
  });

  // ── 2. 空壳点名：这是回看最该说的一句话 ──
  // 不写「你这栋很差」，写「这栋每一层都只有标题」——把事实摆出来，
  // 判断权留给用户。这也是 CONSTRAINTS 里「成色只描述状态、不打分」的延续。
  if (hollowBuildings.length > 0) {
    const names = hollowBuildings.map((b) => `「${b.name}」`).join('、');
    notes.push({
      tone: 'warn',
      text: `${names} 的每一层都只有标题 —— 回去补两行正文，它们就不再是空壳。`,
    });
  }

  // ── 3. 最近一次动作：让人知道自己停在哪 ──
  // 只说「多久以前」，不说具体时间 —— 准确时间已经在图注里出现过一次，
  // 同一条著录在册子里出现两遍是档案最忌的事。
  if (latest > 0) {
    const days = Math.floor((Date.parse(now) - latest) / DAY);
    const when = days <= 0 ? '今天' : days === 1 ? '昨天' : `${days} 天前`;
    const last = town.reduce((a, b) => (Date.parse(b.toppedAt) > Date.parse(a.toppedAt) ? b : a));
    notes.push({ tone: 'plain', text: `最近一次封顶是${when}（「${last.name}」）。` });
  }

  // ── 4. 引用面：说明这堆记录彼此关联到什么程度 ──
  if (sources.length > 0) {
    notes.push({ tone: 'plain', text: `这些记录一共挂了 ${sources.length} 个不同的来源。` });
  } else if (town.length >= 2) {
    notes.push({ tone: 'plain', text: '还没有任何一层挂过出处，所以楼与楼之间不会出现引用路。' });
  }

  return {
    buildings: town.length,
    floors,
    realFloors,
    hollowFloors,
    hollowBuildings,
    latestToppedAt: latest > 0 ? new Date(latest).toISOString() : null,
    sources,
    notes,
  };
}

/**
 * 一栋楼的「质感等级」—— 决定它在标本簿里画成什么样。
 *
 * 和 quality.ts 的三档（solid/plain/bare）不同：那个是**逐层**的，
 * 这个是把整栋楼压成一个视觉印象，用在画布和卡片边框上。
 */
export type BuildingFeel = 'rich' | 'mixed' | 'light' | 'empty';

export function feelOf(b: TownBuilding): BuildingFeel {
  if (b.records.length === 0) return 'empty';
  let real = 0;
  for (const rec of b.records) if (hasSubstance(rec)) real++;
  const ratio = real / b.records.length;
  if (ratio >= 0.8) return 'rich';
  if (ratio >= 0.4) return 'mixed';
  if (ratio > 0) return 'light';
  return 'empty';
}
