/**
 * 调色板与视觉规则 —— 逆向自参考图 / 目标风格
 *
 * 每条规则都标了出处，改的时候知道为什么这么定。
 *
 * 【星之海 Sea of Stars】逆向出的 5 条光影规则：
 *   S1 光源位置单一且明确（左上偏后），所有亮面朝同一方向，不许有第二个光源。
 *   S2 冷暖对撞：受光面偏暖（蜜金），背光面偏冷（蓝紫），而不是简单加深灰。
 *      → 这是它比普通像素画「贵」的主要原因，暖/冷着色而不是明/暗着色。
 *   S3 大气透视分层：越远越亮、越冷、越接近天空色，靠 3 层以上远景堆出纵深。
 *   S4 边缘光：朝向光源的轮廓加 1px 高亮，把主体从背景里「拔」出来。
 *   S5 光柱/体积光：从光源方向铺低透明度多边形，像素画里用硬边阶梯而不是模糊。
 *   S6 接触暗边（AO）：两个面相交的棱线压一条 1px 暗色，而不是只靠两面自身的明度差。
 *      → 没有 AO 时箱体读作「三个色块拼在一起」；有了 AO 才读作「一个物体」。
 *      → 这是等距像素场景里最容易被漏掉、但最能拉开档次的一条。
 *
 * 【开罗游戏 Kairosoft】逆向出的 4 条布局规则：
 *   K1 主场景占满全屏，UI 只有上下两条窄栏，绝不遮挡主体。
 *   K2 建筑一定是等距箱体：顶面最亮、左面中等、右面最暗，三面缺一不可。
 *   K3 圆角 + 厚描边 + 内高光：面板是奶油色，描边是深棕，不是纯黑。
 *   K4 数值一律胶囊进度条，粗描边 + 顶部长条高光，替代纯文字数字。
 *
 * 【参考图】三张原图提取：
 *   R1 勋章：带翼 + 圆形盘 + 闪电，三档金银铜，无文字。
 *   R2 空白窗框：外框 + 顶部标题栏 + 中部纯白区。
 *   R3 进度条：琥珀底 + 胶囊条 + 3px 深描边 + 顶部细白高光 + 浅色填充。
 */

/* ── 天空（S2/S3：自下而上由暖转冷） ── */
export const SKY = {
  bands: ['#233a63', '#2f4f7d', '#3f6b96', '#5b8fb4', '#8ab5c9', '#c9a882', '#e6b782'],
  sunCore: '#fff6d0',
  sunGlow: '#ffe08a',
} as const;

/* ── 远近四层（S3） ── */
export const FAR = {
  mtnFar: '#4a5f8f',
  mtnMid: '#3f6b7a',
  hillNear: '#2f6b52',
  hillEdge: '#3d8560',
} as const;

/* ── 地块 ── */
export const GROUND = {
  grassTop: '#5c9a4e',
  grassTopHi: '#74b45e',
  grassTopLo: '#4a8340',
  // 土台两侧也要跟着光源走：左壁受光（暖棕），右壁背光（更暗更冷）
  soilL: '#8a5f3e',
  soilR: '#452c1d',
  soilLine: '#8f6242',
  path: '#c9a86e',
} as const;

/* ── 建筑（K2：三面亮度递减；S2：亮面暖、暗面冷） ── */
export const WALL = {
  // K2 三级台阶：顶面最亮 > 左面次亮 > 右面最暗。
  // 之前 top 和 left 只差一点，读成「一个亮顶 + 一个亮墙」，缺少中间过渡档。
  // 顶面是「面」，边缘光是「棱」——两者必须拉开，
  // 之前 top=#fdf0d2 与 rim 几乎同值，实测亮度只差 -2，等于没画。
  // 顶面是画面里面积最大的亮面，但不能是最亮的点 —— 最亮必须是边缘光，
  // 否则「光从哪来」的线索会被大面积色块淹没（实测差 5 个色阶等于没有）。
  top: '#e8d2a6',
  topHi: '#f2ddb4',
  left: '#dbc094', // 受光面：暖沙（比顶面明显低一档）
  leftHi: '#eed7ae',
  right: '#6b5a74', // 背光面：偏冷紫，再压暗一档
  rightHi: '#836f8d',
} as const;

export const TRIM = {
  slab: '#b08a62',
  slabHi: '#cfa87c',
  slabLo: '#8a6642',
} as const;

export const WINDOW = {
  frame: '#5a4436',
  dark: '#2c3a52',
  glass: '#5f86a8',
  lit: '#ffe6a0',
  litHi: '#fff8da',
} as const;

export const ROOF = {
  a: '#c2553f',
  b: '#a8402f',
  ridge: '#e0715a',
} as const;

/**
 * 屋面配色：每个形态的坡面/台面明度关系。
 *
 * 关键约束：等距下前坡必须比后坡亮、左山墙中等、右山墙最暗。
 * 之前只画前坡 + 右山墙，后坡缺失导致楼板顶面露出来，
 * 那块"最亮的面"其实是楼板，不是屋顶 —— 整栋房像塌了一半。
 */
export const ROOF_SHADE = {
  cottage: {
    roofFront: '#c2553f', // 前坡：受光
    roofBack: '#8f3a2e', // 后坡：背光（必须画，别省）
    gableLeft: '#d98d76', // 左山墙：侧光（抹灰）
    gableRight: '#7d3226', // 右山墙：背光
    roofRight: '#8f3a2e',
    ridgeHi: '#ef8a6f',
    ridge: '#a84632',
    eaveLine: '#5e2419',
  },
  walkup: {
    roofFront: '#b04a3c',
    roofBack: '#7f3126',
    gableLeft: '#c97f63',
    gableRight: '#6d2a21',
    roofRight: '#7f3126',
    ridgeHi: '#d9764f',
    ridge: '#96392c',
    eaveLine: '#541f16',
  },
  office: {
    roofFront: '#d8dee2',
    roofBack: '#aab4bb',
    gableLeft: '#c2ccd2',
    gableRight: '#8b969e',
    roofRight: '#aab4bb',
    ridgeHi: '#ffffff',
    ridge: '#9aa5ad',
    eaveLine: '#7f8a92',
  },
  tower: {
    roofFront: '#cfdae1',
    roofBack: '#a3b0b9',
    gableLeft: '#bccad2',
    gableRight: '#83919b',
    roofRight: '#a3b0b9',
    ridgeHi: '#ffffff',
    ridge: '#94a1aa',
    eaveLine: '#78858e',
  },
  skyscraper: {
    roofFront: '#c6d4dd',
    roofBack: '#9aa8b3',
    gableLeft: '#b3c2cc',
    gableRight: '#7a8894',
    roofRight: '#9aa8b3',
    ridgeHi: '#ffffff',
    ridge: '#8a98a3',
    eaveLine: '#6f7c87',
  },
} as const;

/* ── 施工与机械 ── */
export const BUILD = {
  concrete: '#a8a3a0',
  concreteHi: '#c9c5c0',
  concreteLo: '#7c7773',
  steel: '#5c6b78',
  crane: '#e8a83c',
  craneHi: '#ffc85c',
  craneLo: '#a8761f',
  rope: '#2a2118',
  scaffold: '#c98f52',
} as const;

/* ── 光（S4/S5/S6） ── */
export const LIGHT = {
  // 边缘光必须比它所依附的面「明显」更亮，否则画了也看不见。
  // 之前 rim=#fff2c0 和顶面 #fdf0d2 几乎同值，实测顶面 (255,251,234) vs 边缘 (255,242,192)，
  // 差 30 多但都在高亮区，缩到 320px 后完全糊在一起 —— 等于没画。
  rim: '#ffffff', // 全画面唯一纯白：只给受光棱，不做别的用途
  rimWarm: '#fff4cc', // 内层暖调
  rimSoft: 'rgba(255, 253, 242, 0.62)',
  shaft: 'rgba(255, 226, 150, 0.10)',
  shaftCore: 'rgba(255, 240, 190, 0.16)',
  shadow: 'rgba(24, 20, 40, 0.30)',
  mote: '#ffe9b0',
  // S6 接触暗边：偏冷，不用中性灰——冷暗边和暖受光面是同一套色彩逻辑
  ao: 'rgba(46, 36, 62, 0.42)',
  aoStrong: 'rgba(38, 30, 54, 0.60)',
} as const;

/* ── 勋章（R1：带翼 + 圆盘 + 闪电，三档） ── */
export type MedalTier = 'bronze' | 'silver' | 'gold';

export const MEDAL = {
  bronze: { base: '#c87f45', dark: '#8a5528', light: '#eab389', bolt: '#fff2d8' },
  silver: { base: '#cfd7e2', dark: '#8e99a8', light: '#ffffff', bolt: '#3f4c5e' },
  gold: { base: '#f5c542', dark: '#b8860b', light: '#fff4b0', bolt: '#fff8d8' },
} as const satisfies Record<MedalTier, Record<string, string>>;

/** 勋章达成门槛 */
export const MEDAL_THRESHOLDS: Record<MedalTier, number> = {
  bronze: 1,
  silver: 5,
  gold: 10,
};

export function medalFor(completed: number): MedalTier | null {
  if (completed >= MEDAL_THRESHOLDS.gold) return 'gold';
  if (completed >= MEDAL_THRESHOLDS.silver) return 'silver';
  if (completed >= MEDAL_THRESHOLDS.bronze) return 'bronze';
  return null;
}

/** 距离下一档还差几个 */
export function nextMedal(completed: number): { tier: MedalTier; need: number } | null {
  if (completed < MEDAL_THRESHOLDS.silver) {
    return { tier: 'silver', need: MEDAL_THRESHOLDS.silver - completed };
  }
  if (completed < MEDAL_THRESHOLDS.gold) {
    return { tier: 'gold', need: MEDAL_THRESHOLDS.gold - completed };
  }
  return null;
}

/* ══════════════════════════ 建筑形态阶梯 ══════════════════════════
 *
 * 层数不是无限堆同一个盒子 —— 到门槛就换形态，这是「建筑随项目成长」的表达。
 * 每个形态有自己的：外轮廓比例、立面语言（窗/幕墙/带窗）、屋顶样式、装饰。
 *
 * 关键：30 层不可能画 30 个视觉层（画布只有 380px 高，每层至少 13px）。
 * 所以用「形态 tier + 视觉层数压缩」：tier 决定长什么样，压缩比决定画几层。
 */

export type BuildingTier = 'cottage' | 'walkup' | 'office' | 'tower' | 'skyscraper';

export interface TierSpec {
  id: BuildingTier;
  /** 达到多少层进入这个形态 */
  minFloors: number;
  name: string;
  /** 中文形态名，显示在 UI */
  label: string;
  /** 高度方向整体放大系数：摩天大楼看起来要"瘦高" */
  heightScale: number;
  /** 立面进深系数 <1 表示更瘦（占地更小） */
  footprintScale: number;
  /** 最多画几个视觉层，超过就压缩（每层代表多个逻辑层） */
  maxVisualFloors: number;
  /** 窗型 */
  facade: 'punched' | 'band' | 'curtain' | 'grid' | 'ribbon';
  roof: 'gable' | 'hip' | 'flat' | 'parapet' | 'setback' | 'spire' | 'crown';
  /** 每层窗数 */
  windowsPerFloor: number;
}

export const TIERS: TierSpec[] = [
  {
    id: 'cottage',
    minFloors: 0,
    name: 'cottage',
    label: '小平房',
    heightScale: 1.0,
    footprintScale: 1.0,
    maxVisualFloors: 5,
    facade: 'punched',
    roof: 'gable',
    windowsPerFloor: 2,
  },
  {
    id: 'walkup',
    minFloors: 5,
    name: 'walkup',
    label: '多层公寓',
    heightScale: 1.05,
    footprintScale: 0.88,
    maxVisualFloors: 7,
    facade: 'punched',
    // 5 层用「低坡缓顶」：比小平房的尖坡平缓，但不是纯平板 ——
    // 从坡顶到平顶要有过渡，否则读起来像换了栋楼。
    roof: 'hip',
    windowsPerFloor: 3,
  },
  {
    id: 'office',
    minFloors: 10,
    name: 'office',
    label: '现代办公楼',
    heightScale: 1.0,
    footprintScale: 0.78,
    maxVisualFloors: 12,
    facade: 'curtain',
    roof: 'parapet',
    windowsPerFloor: 4,
  },
  {
    id: 'tower',
    minFloors: 20,
    name: 'tower',
    label: '高级写字楼',
    heightScale: 1.0,
    footprintScale: 0.66,
    maxVisualFloors: 16,
    facade: 'grid',
    roof: 'setback',
    windowsPerFloor: 4,
  },
  {
    id: 'skyscraper',
    minFloors: 30,
    name: 'skyscraper',
    label: '摩天大楼',
    heightScale: 1.0,
    footprintScale: 0.56,
    maxVisualFloors: 20,
    facade: 'ribbon',
    roof: 'crown',
    windowsPerFloor: 7,
  },
];

/** 按层数取当前形态 */
export function tierFor(floors: number): TierSpec {
  let out = TIERS[0];
  for (const t of TIERS) if (floors >= t.minFloors) out = t;
  return out;
}

/** 下一个形态门槛，用于进度提示；已是最高档返回 null */
export function nextTier(floors: number): { tier: TierSpec; need: number } | null {
  for (const t of TIERS) {
    if (t.minFloors > floors) return { tier: t, need: t.minFloors - floors };
  }
  return null;
}

/** 该形态下每个视觉层代表几个逻辑层 */
export function floorsPerVisual(floors: number, spec: TierSpec): number {
  // 层数本来就少于一档能画的视觉层数时，不压缩（1 层就是 1 层）。
  // 之前 maxVisualFloors=5 配 cottage 时，2 层被算成"每视觉层 0.4 层"→ ceil 到 1，
  // 但调用方用 MAX_SHOWN=6 去 slice 实际不存在的层，于是 4 个视觉层被画出来。
  if (floors <= spec.maxVisualFloors) return 1;
  return Math.max(1, Math.ceil(floors / spec.maxVisualFloors));
}

/* ── 各形态的墙面配色 ──
   小平房是暖米色砖墙；摩天楼是冷调玻璃幕墙。
   同一栋楼随形态升级，色温从「暖」走到「冷」，这是真实城市的天际线逻辑。 */
export interface TierWalls {
  top: string;
  topHi: string;
  left: string;
  leftHi: string;
  right: string;
  rightHi: string;
}

export const TIER_WALLS: Record<BuildingTier, TierWalls> = {
  cottage: {
    // 暖米色抹灰墙，砖红色屋顶
    top: '#e8d2a6', topHi: '#f2ddb4',
    left: '#dbc094', leftHi: '#eed7ae',
    right: '#6b5a74', rightHi: '#836f8d',
  },
  walkup: {
    // 混凝土灰米，稍冷
    top: '#ddd3c0', topHi: '#eee6d6',
    left: '#cbc0ab', leftHi: '#ded4c0',
    right: '#6d6478', rightHi: '#847a8e',
  },
  office: {
    // 现代办公：浅灰蓝，幕墙感
    top: '#cdd6dc', topHi: '#e2eaef',
    left: '#b6c3cc', leftHi: '#cad6dd',
    right: '#5a6474', rightHi: '#6f7a8b',
  },
  tower: {
    // 高级写字楼：冷蓝玻璃
    top: '#b8cdd8', topHi: '#d2e2ea',
    left: '#9db8c6', leftHi: '#b4cbd7',
    right: '#4a5868', rightHi: '#5d6c7d',
  },
  skyscraper: {
    // 摩天楼：深蓝玻璃 + 冷银
    top: '#a9c4d2', topHi: '#c6dbe6',
    left: '#8aa8b8', leftHi: '#a2bdcb',
    right: '#3f4f60', rightHi: '#526374',
  },
};

/** 各形态的幕墙/窗玻璃色 */
export const TIER_GLASS: Record<BuildingTier, { glass: string; lit: string; frame: string }> = {
  cottage: { glass: '#5f86a8', lit: '#ffe6a0', frame: '#5a4436' },
  walkup: { glass: '#6a8ea8', lit: '#ffe9ad', frame: '#4e4438' },
  office: { glass: '#7fa8c4', lit: '#fff0bc', frame: '#44505c' },
  tower: { glass: '#8fbdd6', lit: '#fff4c8', frame: '#3a4652' },
  skyscraper: { glass: '#9dccdf', lit: '#fff8d6', frame: '#33404c' },
};
