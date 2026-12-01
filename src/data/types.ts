/**
 * Own Town 数据模型
 *
 * 最高约束见根目录 CONSTRAINTS.md
 *
 * 注意：Device 里没有 online 字段，也不会有。
 *       authState（授权状态）与「是否在线」是两个正交概念，
 *       MVP 阶段不引入后者，lastVerifiedAt 恒为 null。
 */

export type Simulated = { source: 'simulated' };

/**
 * 有界面入口的区域。
 * 'devices' 已从菜单摘除（见 MenuDrawer.tsx 的 REMOVED 说明）：
 * 那个面板的全部内容是「这里还没有东西」。设备**模型**保留在 types 中，
 * 将来接入时从模型继续，不用重建 R1/R2 规矩。
 */
export type ZoneId = 'library' | 'workshop' | 'archive' | 'control' | 'project' | 'town';

/** 三档权限，永不合并 */
export interface Permissions {
  read: boolean;
  write: boolean;
  execute: boolean;
}

export type AuthState = 'none' | 'pending' | 'granted' | 'revoked';

export interface KnowledgeSource extends Simulated {
  id: string;
  name: string;
  kind: '笔记' | '文档' | '网页归档' | '邮件';
  authState: AuthState;
  permissions: Permissions;
  itemCount: number;
}

export interface KnowledgeItem extends Simulated {
  id: string;
  sourceId: string;
  title: string;
  body: string;
  tags: string[];
  updatedAt: string;
}

export interface Term {
  term: string;
  plain: string;
}

export type TaskStatus = 'queued' | 'running' | 'done' | 'failed' | 'stopped';

export interface TaskStep {
  at: string;
  text: string;
}

export interface Task extends Simulated {
  id: string;
  title: string;
  instruction: string;
  agent: string;
  status: TaskStatus;
  progress: number;
  createdAt: string;
  finishedAt: string | null;
  reportId: string | null;
  needsConfirmation: boolean;
  confirmed: boolean;
  steps: TaskStep[];
}

export interface Report extends Simulated {
  id: string;
  taskId: string;
  title: string;
  sourceIds: string[];
  generatedAt: string;
  body: string;
}

export interface Device extends Simulated {
  id: string;
  name: string;
  type: string;
  authState: AuthState;
  permissions: Permissions;
  /** MVP 阶段恒为 null —— 从未验证 */
  lastVerifiedAt: string | null;
}

/**
 * 项目阶段 —— 对应「建楼」隐喻：
 *   idle       空地，还没开工
 *   foundation 打地基 = 项目启动
 *   building   一层层往上盖 = 每一次优化与修改
 *   topped     封顶 = 上线或完结
 */
export type ProjectStage = 'idle' | 'foundation' | 'building' | 'topped';

export interface Floor extends Simulated {
  id: string;
  /** 第几层，从 1 开始 */
  index: number;
  title: string;
  note: string;
  at: string;
  /** 谁写的这一层。手打的是 'manual'，Agent 写入的带来源信息 */
  origin?: FloorOrigin;
  /** 这一层依据了哪些知识源 / 条目 */
  evidence?: FloorEvidence;
  /** 附件（本期存 base64，刷新即丢 —— 已知限制，见 README） */
  attachments?: Attachment[];
}

/** 楼层来源：Agent 写的东西必须能追溯到「谁、哪个会话」 */
export interface FloorOrigin {
  /** 'manual' | 'claude-code' | 'codex' | 其他用户授权的 agent 名 */
  agent: string;
  sessionId?: string;
  /** 人类可读来源说明，显示在楼层卡片上 */
  label: string;
}

export interface FloorEvidence {
  sourceIds: string[];
  itemIds?: string[];
}

export interface Attachment {
  name: string;
  bytes: number;
  sha256: string;
  /** base64，不含 data: 前缀 */
  contentBase64: string;
}

export interface Project extends Simulated {
  id: string;
  name: string;
  stage: ProjectStage;
  floors: Floor[];
  startedAt: string | null;
  toppedAt: string | null;
}

/**
 * 小镇里的一栋楼 —— 一个已封顶项目的快照。
 *
 * 为什么必须存「快照」而不是只留 project.id 的引用：
 * 封顶之后 project 会被 newProject 换掉，旧对象除了这里没人再持有。
 * 小镇要能点击回顾，就必须自己留住那一刻的楼层原文。
 */
export interface TownBuilding extends Simulated {
  id: string;
  projectId: string;
  name: string;
  /** 封顶时定格的总层数 —— 小镇布局和高度都按它算 */
  floors: number;
  toppedAt: string;
  /** 楼层原文快照，点进去就是这些内容 */
  records: Floor[];
}

/** 小镇里的小人。模拟的，纯装饰性走动，但每个都挂着一个真实的地方。 */
export interface TownFolk extends Simulated {
  id: string;
  name: string;
  /** 他常驻在哪栋楼（TownBuilding.id）；空字符串 = 街上的居民 */
  homeId: string;
  /** 走到哪儿了 —— 归一化坐标，地图按格数缩放 */
  x: number;
  y: number;
  /** 朝向：1 向右，-1 向左 */
  dir: 1 | -1;
  /** 走路节拍偏移，让每个人步频不同 */
  phase: number;
}

/**
 * 悬着的一件事 —— 还没做完、需要一直占着一个位置的东西。
 *
 * 为什么它不是 Floor：
 *   Floor 是「我已经做了什么」（过去时，封顶后进小镇）。
 *   LooseEnd 是「我还没做什么」（未来时，一直在镇子上）。
 * 这是两种完全不同的东西，混进一个数组会让每处代码都要 if (isDone)。
 *
 * 为什么没有「截止日期」：
 *   对这个产品的主要用户（ADHD），截止日期倒计时是**增加压力**的，
 *   压力会让人更不敢打开应用。只有 touchedAt（最后动过的时间），
 *   搁了多久由它算出来 —— 陈述事实，不给倒计时。
 */
export interface LooseEnd extends Simulated {
  id: string;
  /** 一句话说清这是什么，比如「给房东发邮件」 */
  title: string;
  /** 想多写就写在这儿（可空）。ADHD 用户常常一句话就够了，别逼他写全 */
  note: string;
  createdAt: string;
  /** 最后一次「碰」它的时间。改标题、写备注、往里加一句话都算碰过 */
  touchedAt: string;
  /** 做完了就记下时间，不再参与排序，进「已完成」区 */
  doneAt: string | null;
  /**
   * 划掉的时间（软删除）。
   *
   * ── 为什么不是真删 ──
   * 「用户主动放弃了什么」是这个产品里信号最强的行为数据：
   * 搁了三周之后终于承认「这件事我不做了」，那是一次真实的判断，
   * 不是垃圾。真删除等于把最有信息量的那条记录销毁掉。
   *
   * 而且误触率对这类用户远高于平均 —— 划掉是立刻生效的，
   * 真删就意味着一次手滑丢掉一条，还得重新想起来一次。
   *
   * 所以划掉 = 打时间戳，不再出现在悬着的事里，但记录一直在。
   */
  droppedAt: string | null;
  /**
   * 累计碰过几次（含「两分钟起步」的每一次）。
   *
   * ── 为什么是累计而不是「连续天数」──
   * streak 是这类产品里最伤人的机制：断一天就全部归零，
   * 用户看到的是「我又失败了」，然后再也不打开。
   * 这个数字只增不减，不清零、不比较、不和别人比 ——
   * 它的唯一用途是让用户看见「我为这件事已经动过 7 次了」，
   * 那是一件值得知道的事，而不是一段需要维护的记录。
   *
   * 老存档没有这个字段，装载时补 0（见 persist.ts）。
   */
  touchCount: number;
}

export interface AuditEvent {
  id: string;
  at: string;
  actor: '用户' | 'Agent';
  action: string;
  detail: string;
}

export interface AppState extends Simulated {
  /** 已授权可写入楼层的 Agent 名单。MVP 无账户体系，靠这里做白名单 */
  trustedAgents: string[];
  /** 已处理过的幂等键，防止 Agent 重试写出重复楼层 */
  ingestKeys: string[];
  project: Project;
  /** 小镇里已封顶的楼。封顶动作自动往里追加。 */
  town: TownBuilding[];
  /** 小镇里的小人（模拟走动） */
  folk: TownFolk[];
  /**
   * 悬着的事 —— 还没做完的东西。
   * 和 town 并列，不是它的子集：town 是「做过什么」，loose 是「还没做什么」。
   */
  loose: LooseEnd[];
  /** 已完成（封顶）的项目数，勋章档位由它决定 */
  completedProjects: number;
  sources: KnowledgeSource[];
  items: KnowledgeItem[];
  terms: Term[];
  tasks: Task[];
  reports: Report[];
  devices: Device[];
  audit: AuditEvent[];
  selectedZone: ZoneId | null;
  /** 用于生成稳定 id */
  seq: number;
  /** 演示用的「当前时间」基线，所有操作都以它为起点推进 */
  clock: string;
}
