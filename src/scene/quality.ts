/**
 * 楼层质量 —— 让「小镇里那栋楼长什么样」承载它记录得扎不扎实。
 *
 * 为什么需要这个：
 *   在此之前楼高只等于「用户点了几次加盖」。写什么内容都不影响外观，
 *   所以小镇读起来是一根打了像素皮肤的进度条，不是记录本的映射。
 *   一条有出处、有正文的记录，和一句只有标题的随手记，
 *   在小镇上应该长得不一样 —— 否则「可视化」这件事就白做了。
 *
 * 三道判定，全部来自 Floor 上已有的真实字段，不引入任何新输入：
 *
 *   ① 有据 solid    floor.evidence.sourceIds 非空
 *                   → 这条记录能追到具体知识源，是最硬的一档
 *   ② 有料 plain    没有引用，但 note 有实质内容（≥ MIN_NOTE 字）
 *                   → 自己写的、没挂出处，仍然是真记录
 *   ③ 只有标题 bare 没有引用、正文也几乎是空的
 *                   → 目前最常见的状态：只写了一个标题就加盖
 *
 * 这三档必须能一眼分开，且**不能靠颜色单独区分**（像素画在低分辨率下
 * 色差容易糊在一起）。所以视觉上用「立面完整度」表达：
 *   solid → 完整窗带 + 实心墙
 *   plain → 正常窗，但玻璃不亮
 *   bare  → 墙面缺抹灰、露出砌块，并带裂缝
 *
 * 诚实说明（对应 CONSTRAINTS §4）：
 *   这是对**记录本身**的评估，不是对人打分。
 *   所以文案只说「这栋楼有几层挂了出处」，不说「你写得不好」。
 */

import type { Floor, TownBuilding } from '../data/types.ts';

/** 正文至少多少个字算「有实质内容」。
 *  取 12：一句话短记（如「权限拆成三档」）约 6 字，仍算只有标题；
 *  一句完整的话（「撤销后条目直接消失，不是变灰」）16 字，算有料。 */
export const MIN_NOTE = 12;

export type FloorGrade = 'solid' | 'plain' | 'bare';

export interface FloorQuality {
  /** 对应 Floor.index，从 1 开始 */
  index: number;
  grade: FloorGrade;
  /** 引用了几处知识源 */
  evidence: number;
  /** 正文字数（去空白） */
  substance: number;
  /** 是不是 Agent 写的 */
  byAgent: boolean;
}

export interface BuildingQuality {
  floors: FloorQuality[];
  solid: number;
  plain: number;
  bare: number;
  /** 0..100 的扎实度：有据算满分、有料算半分、只有标题算 0 */
  score: number;
  /** 一句话人话，直接显示给用户 */
  label: string;
}

/** 单层判定 */
export function gradeOf(f: Floor): FloorQuality {
  const evidence = f.evidence?.sourceIds?.length ?? 0;
  const substance = (f.note ?? '').replace(/\s+/g, '').length;
  // 只有标题：既没出处，正文也不够
  const grade: FloorGrade =
    evidence > 0 ? 'solid' : substance >= MIN_NOTE ? 'plain' : 'bare';
  return {
    index: f.index,
    grade,
    evidence,
    substance,
    byAgent: !!f.origin && f.origin.agent !== 'manual',
  };
}

/**
 * 整栋楼的判定。
 *
 * 空楼（0 层）score 记 0 而不是 100 —— 一栋没有记录的楼不该读成满分。
 */
export function qualityOf(b: TownBuilding): BuildingQuality {
  const floors = b.records.map(gradeOf);
  const solid = floors.filter((f) => f.grade === 'solid').length;
  const plain = floors.filter((f) => f.grade === 'plain').length;
  const bare = floors.filter((f) => f.grade === 'bare').length;
  const total = floors.length;
  const score = total === 0 ? 0 : Math.round(((solid + plain * 0.5) / total) * 100);

  return { floors, solid, plain, bare, score, label: qualityLabel(total, solid, plain, bare) };
}

/** 人话标签。不许出现「差」「不合格」这类评判词 —— 这是记录本，不是考试。 */
export function qualityLabel(total: number, solid: number, plain: number, bare: number): string {
  if (total === 0) return '还没有任何记录';
  if (solid === total) return `${total} 层全部有出处`;
  if (bare === total) return `${total} 层都只有标题，没有正文也没挂出处`;
  if (solid === 0) return `${total} 层里有 ${plain} 层写了内容，但都没挂出处`;
  return `${total} 层里 ${solid} 层有出处，${plain} 层有内容，${bare} 层只有标题`;
}

/**
 * 立面上要画几道裂缝 —— bare 层越多，裂缝越多。
 * 上限 3：再多整个立面就糊成一团黑，读不出「楼」了。
 */
export function crackCount(q: BuildingQuality): number {
  if (q.floors.length === 0) return 0;
  const ratio = q.bare / q.floors.length;
  return Math.min(3, Math.round(ratio * 3));
}

/** 玻璃亮不亮：只有「有出处」的层点亮，这是楼里唯一的暖光。 */
export function litRatio(q: BuildingQuality): number {
  if (q.floors.length === 0) return 0;
  return q.solid / q.floors.length;
}
