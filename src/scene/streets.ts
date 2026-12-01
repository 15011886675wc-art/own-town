/**
 * 引用铺路 —— 把「哪些楼引用了同一个知识源」画成街上的路。
 *
 * 为什么这是小镇最该有的一层信息：
 *   在此之前每栋楼都孤零零站在自己的格子里，楼与楼之间没有任何关系。
 *   但记录本的价值恰恰在交叉引用：项目 A 和项目 B 都引用了「权限笔记」，
 *   它们之间就有真实的关系，而这个关系**已经在数据里了**
 *   （Floor.evidence.sourceIds），只是从没被画出来过。
 *
 * 铺路之后小镇能表达的事：
 *   · 空镇：没有路
 *   · 松散时期：一两条零散的路
 *   · 思想密集的时期：路织成网
 *   这不是装饰，是「你的记录之间有多连通」的可视化。
 *
 * 判定口径（必须诚实）：
 *   只在**两栋楼真的有共同引用的源**之间铺路。
 *   同一栋楼内部的引用不算路（那是楼里的事，不是街上的事）。
 *   一条路只画一次，不重复画双向。
 */

import type { TownBuilding } from '../data/types.ts';

export interface StreetLink {
  /** 起点楼在 town 数组里的下标 */
  from: number;
  /** 终点楼下标 */
  to: number;
  /** 两栋楼共同引用的源 id */
  shared: string[];
  /** 共同引用的源有几个 —— 决定路画多粗 */
  weight: number;
}

/**
 * 一栋楼引用到的全部源 id（去重）。
 *
 * 去重是必须的：同一层里写了两处引用、或者两层引了同一个源，
 * 都只算「这栋楼引用了它一次」。否则共同引用数会被层数放大，
 * 看上去像两栋楼关系很深，其实只是一个源被反复提到。
 */
export function sourcesOf(b: TownBuilding): string[] {
  const set = new Set<string>();
  for (const rec of b.records) {
    for (const s of rec.evidence?.sourceIds ?? []) set.add(s);
  }
  return [...set];
}

/**
 * 算出小镇上所有的引用路。
 *
 * 两两比较是 O(n²)/2，但镇上楼的数量级是几十，
 * 这点开销远小于每帧重绘画布本身，不值得上索引。
 */
export function linksOf(town: TownBuilding[]): StreetLink[] {
  const sets = town.map((b) => new Set(sourcesOf(b)));
  const links: StreetLink[] = [];

  for (let i = 0; i < town.length; i++) {
    if (sets[i].size === 0) continue;
    for (let j = i + 1; j < town.length; j++) {
      if (sets[j].size === 0) continue;
      const shared: string[] = [];
      for (const s of sets[i]) {
        if (sets[j].has(s)) shared.push(s);
      }
      if (shared.length === 0) continue;
      links.push({ from: i, to: j, shared, weight: shared.length });
    }
  }
  return links;
}

/**
 * 一条路的屏幕宽度（像素）。共同引用越多路越粗，但上限压在 3px：
 * 再粗就成了色带，会把楼和草地一起糊住。
 */
export function roadWidth(weight: number): number {
  return Math.min(3, 1 + (weight - 1) * 0.5);
}

/**
 * 镇上最常被引用的源，用来在界面上说清「这里为什么有路」。
 * 只返回被引用 ≥2 次的，因为只被一栋楼引用的源不产生任何路。
 */
export function busiestSources(town: TownBuilding[]): Array<{ id: string; count: number }> {
  const counts = new Map<string, number>();
  for (const b of town) {
    // 一栋楼对同一个源只投一票 —— 否则一栋引了很多层的楼会独占榜首
    for (const s of new Set(sourcesOf(b))) {
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}
