/**
 * Own Town 纯逻辑层（无 React 依赖，可被 node 直接单测）
 *
 * 所有状态变化都在这里完成。UI 只负责渲染和派发 action。
 * 这样「停止任务真的改状态」「撤销授权真的隐藏条目」这类约束可以被脚本验证。
 */

import type {
  AppState,
  AuditEvent,
  Device,
  Floor,
  LooseEnd,
  Report,
  Task,
  TaskStatus,
  TownBuilding,
  TownFolk,
} from './types';

export type Action =
  | { type: 'selectZone'; zone: AppState['selectedZone'] }
  | { type: 'createTask'; title: string; instruction: string; agent: string }
  | { type: 'confirmTask'; taskId: string }
  | { type: 'advanceTask'; taskId: string }
  | { type: 'stopTask'; taskId: string }
  | { type: 'failTask'; taskId: string }
  | { type: 'setSourceAuth'; sourceId: string; authState: 'granted' | 'revoked' }
  | { type: 'setSourcePermission'; sourceId: string; key: 'read' | 'write' | 'execute'; value: boolean }
  | { type: 'requestDevice'; deviceId: string }
  | { type: 'startProject'; name: string }
  | { type: 'addFloor'; title: string; note: string; evidence?: string[] }
  | { type: 'addLoose'; title: string; note: string }
  | { type: 'touchLoose'; id: string }
  | { type: 'startedLoose'; id: string }
  | { type: 'finishLoose'; id: string }
  | { type: 'reopenLoose'; id: string }
  | { type: 'dropLoose'; id: string }
  | { type: 'undoDropLoose'; id: string }
  | { type: 'renameLoose'; id: string; title: string }
  | { type: 'topOut' }
  | { type: 'moveFolk'; positions: Record<string, { x: number; y: number; dir: 1 | -1 }> }
  | { type: 'newProject'; name: string }
  | { type: 'demolishFloor'; floorId: string }
  | { type: 'log'; action: string; detail: string; actor?: '用户' | 'Agent' };

const TERMINAL: TaskStatus[] = ['done', 'failed', 'stopped'];

/** 小镇每来一栋新楼，就多一个居民。名字是模拟的，但 residence 是真的（挂 building id）。 */
const FOLK_NAMES = ['阿青', '小满', '老周', '小土', '豆腐', '阿福', '明明', '小芋', '铁蛋', '阿桃'];

/**
 * 小镇网格：每边放几个楼位。
 *
 * 必须是 6 而不是 4 —— 4×4 只有 16 个位，index % 16 一循环，
 * 第 17 栋楼就会精确盖在第 1 栋上面（实测 index16 与 index0 同为 (0,0)）。
 * 那正好发生在玩家投入最深的时候，楼凭空叠成一栋。
 * 6×6 = 36 个位，够盖很久；再超也只会在 37 栋之后才需要第二环。
 */
export const TOWN_GRID = 6;

/**
 * 一个楼位在小镇网格上的坐标（0..TOWN_GRID-1 的连续坐标）。
 *
 * 两个要求同时满足：
 *  ① 错落 —— 等距里同一排的楼全挤在一条线上会互相穿插、分不出边界；
 *  ② 铺开 —— 只在 (0,0) 附近堆会全挤在画布左上角，可点面积小到点不中
 *     （实测 30 个采样点只有 5 个命中）。
 *
 * 做法：按 N×N 的棋盘顺序取格，奇数列再错开半格。
 * 同一 index 永远同一坐标，刷新不跳。
 */
export function slotFor(index: number): { gx: number; gy: number } {
  const N = TOWN_GRID;
  const a = index % (N * N);
  const gx = a % N;
  const gy = Math.floor(a / N);
  // 奇数列错开半格：等距下把「一排」打散成「错落」。
  // stagger 只能往上加、不能越界，所以只在还能放下时错开，
  // 否则最后一列会把整组楼往右下挤（实测建筑群挤到 31%..87% 宽）。
  const room = N - 1 - gy;
  const stagger = gx % 2 === 0 ? 0 : Math.min(0.45, Math.max(0, room));
  return { gx, gy: gy + stagger };
}

/** 楼层数 → 小镇里这栋楼画几层（跟主场景同一套 tier 规则） */
export function townHeightFloors(b: TownBuilding): number {
  return Math.max(1, Math.min(b.floors, 30));
}

/**
 * 一栋楼在地图上的**归一化中心点**（0..1）。
 *
 * 探索者和引用连线都要用它 —— 之前两处各自算一套，
 * 结果小人走到空地上：写死的终点和真实楼位不是一回事。
 * 统一从这里出，画布和 UI 用的永远是同一个点。
 */
export function buildingCenter(index: number): { x: number; y: number } {
  const s = slotFor(index);
  // +0.5 是「这块地的中心」；stagger 已经把 gy 挪过半格，所以不能再加
  const gx = s.gx + 0.5;
  const gy = s.gy + 0.5;
  return { x: gx / TOWN_GRID, y: gy / TOWN_GRID };
}

/** 从一栋已封顶的楼造一条居民。没有楼就没有居民 —— 人不凭空出现在空地上。 */
function folkFor(b: TownBuilding, index: number): TownFolk {
  const name = FOLK_NAMES[index % FOLK_NAMES.length];
  return {
    source: 'simulated',
    id: `fk-${b.id}`,
    name,
    homeId: b.id,
    // 初始站位就在自家楼附近，之后由动画改 x/y
    x: 0.5,
    y: 0.5,
    dir: index % 2 === 0 ? 1 : -1,
    phase: (index * 37) % 100,
  };
}

/** 演示时钟：每次动作推进一分钟，便于日志可读且可复现。
 *
 * ── 为什么不用模块级计数器 ──
 * 这里原来是 `let tick = 0; tick += 1`。它在页面生命周期内是对的，
 * 但刷新之后 tick 归零，于是从存档里的时间重新加 1 分钟 ——
 * 时间会「倒退」：用户昨天做的事，今天打开显示成昨天之后的一分钟。
 * 而「搁了几天」是这个产品的主要卖点，时间一错，功能就是假的。
 *
 * 现在改成直接基于 prev 累加：无论刷新多少次，
 * 时间都只会在上次的基础上向前走，不会回到原点。
 * 每次 +1 分钟仍保证日志可读（同一分钟内做多件事不会挤成同一时刻）。
 */
function nextClock(prev: string): string {
  const base = new Date(prev).getTime();
  if (Number.isNaN(base)) return new Date().toISOString();
  return new Date(base + 60_000).toISOString();
}

function log(state: AppState, actor: '用户' | 'Agent', action: string, detail: string): AuditEvent[] {
  const id = `au-${state.seq}`;
  // ── 审计时间用真实墙上时间，不用 state.clock ──
  //
  // state.clock 是「每次动作 +1 分钟」的演示时钟，它的起点固定，
  // 装载存档时会被校准。用它记审计，得到的是一串
  // 「看似递增、但与真实作息无关」的时间戳。
  //
  // 而这个应用如果要靠行为数据说话，「几点记的、几点做完的、
  // 隔了多久才回来」才是唯一有意义的部分 ——
  // 凌晨两点记下三件事和上午十点记下三件事，是完全不同的两个用户。
  // 假时间戳等于把这类分析的可能性从源头断掉。
  return [{ id, at: new Date().toISOString(), actor, action, detail }, ...state.audit];
}

/** 判断知识条目是否对用户可见：所属源必须 granted 且 read 为 true */
export function isItemVisible(state: AppState, sourceId: string): boolean {
  const src = state.sources.find((s) => s.id === sourceId);
  if (!src) return false;
  return src.authState === 'granted' && src.permissions.read;
}

export function visibleItems(state: AppState) {
  return state.items.filter((it) => isItemVisible(state, it.sourceId));
}

/**
 * 一个任务「实际读到了几个源」—— 探索者的记忆点数就是它。
 *
 * 为什么不能沿用 readable.length 直接给 UI：
 *   探索者要表达的是「这次任务真正用上的源」，而不是「所有被授权的源」。
 *   用 go 起来的那一刻快照（报告的 sourceIds）才准确 ——
 *   任务跑完之后期间又授权了新源，不该让旧任务的记忆点跟着变多。
 *   没跑完的任务就返回 0：还没读到，不许提前显示。
 */
export function taskSourceCount(state: AppState, task: Task): number {
  if (task.reportId) {
    const rp = state.reports.find((r) => r.id === task.reportId);
    if (rp) return rp.sourceIds.length;
  }
  return 0;
}

/** 自然语言检索：按空格切词，命中标题/正文/标签/源名任一即可，返回命中原因 */
export function searchItems(state: AppState, query: string) {
  const q = query.trim().toLowerCase();
  const pool = visibleItems(state);
  if (!q) return pool.map((item) => ({ item, why: '' }));
  const words = q.split(/\s+/).filter(Boolean);
  return pool
    .map((item) => {
      const src = state.sources.find((s) => s.id === item.sourceId);
      const haystacks: Array<[string, string]> = [
        ['标题', item.title],
        ['正文', item.body],
        ['标签', item.tags.join(' ')],
        ['来源', src?.name ?? ''],
      ];
      const hits = words
        .map((w) => {
          const field = haystacks.find(([, text]) => text.toLowerCase().includes(w));
          return field ? `${field[0]}含「${w}」` : null;
        })
        .filter(Boolean) as string[];
      if (hits.length !== words.length) return null;
      return { item, why: hits.join('，') };
    })
    .filter((x): x is { item: (typeof pool)[number]; why: string } => x !== null);
}

export function canRunTask(state: AppState, task: Task): { ok: boolean; reason: string } {
  if (task.status !== 'queued') return { ok: false, reason: '任务不在排队状态' };
  const readable = state.sources.filter((s) => s.authState === 'granted' && s.permissions.read);
  if (readable.length === 0) return { ok: false, reason: '没有任何具备读取权限的知识源，无法执行' };
  return { ok: true, reason: '' };
}

/** 任务步骤文案。导出是为了让 UI 用 **真实长度** 当进度分母 ——
 *  TownScene 里曾写死 5，STEP_TEXT 一改进度条就错。 */
export const STEP_TEXT = [
  '读取已授权的知识源清单',
  '按指令检索相关知识条目',
  '整理候选条目并标注来源',
  '生成报告草稿',
  '写入档案馆并登记关联任务',
];

function makeReport(state: AppState, task: Task): Report {
  const readable = state.sources.filter((s) => s.authState === 'granted' && s.permissions.read);
  return {
    source: 'simulated',
    id: `rp-${state.seq}`,
    taskId: task.id,
    title: `${task.title} · 执行报告`,
    sourceIds: readable.map((s) => s.id),
    generatedAt: state.clock,
    body: [
      `# ${task.title}`,
      '',
      `指令：${task.instruction}`,
      `执行 Agent：${task.agent}`,
      `任务编号：${task.id}`,
      '',
      '## 结论',
      '',
      `本次任务共处理 ${readable.length} 个已授权知识源。以下结论仅基于这些来源，未授权的来源未被访问。`,
      '',
      '## 执行步骤',
      '',
      ...task.steps.map((s, i) => `${i + 1}. [${s.at}] ${s.text}`),
      '',
      '## 来源',
      '',
      ...readable.map((s) => `- ${s.name}（${s.kind}，只读）`),
      '',
      `> 本报告由模拟数据生成（source: simulated），用于验证流程，不代表真实执行结果。`,
    ].join('\n'),
  };
}

export function reducer(state: AppState, action: Action): AppState {
  const clock = nextClock(state.clock);
  const base: AppState = { ...state, clock, seq: state.seq + 1 };

  switch (action.type) {
    case 'selectZone':
      return { ...base, selectedZone: action.zone };

    case 'createTask': {
      const task: Task = {
        source: 'simulated',
        id: `tk-${state.seq}`,
        title: action.title,
        instruction: action.instruction,
        agent: action.agent,
        status: 'queued',
        progress: 0,
        createdAt: clock,
        finishedAt: null,
        reportId: null,
        needsConfirmation: true,
        confirmed: false,
        steps: [],
      };
      return {
        ...base,
        tasks: [task, ...state.tasks],
        audit: log(base, '用户', '创建任务', `「${task.title}」已排队，等待确认执行`),
      };
    }

    case 'confirmTask': {
      const tasks = state.tasks.map((t) =>
        t.id === action.taskId ? { ...t, confirmed: true, status: 'running' as TaskStatus } : t,
      );
      const t = tasks.find((x) => x.id === action.taskId);
      return {
        ...base,
        tasks,
        audit: log(base, '用户', '确认执行', `「${t?.title ?? action.taskId}」获准开始运行`),
      };
    }

    case 'advanceTask': {
      const target = state.tasks.find((t) => t.id === action.taskId);
      if (!target || TERMINAL.includes(target.status) || target.status === 'queued') return state;

      const stepIndex = target.steps.length;
      const grown: Task = {
        ...target,
        progress: Math.min(100, Math.round(((stepIndex + 1) / STEP_TEXT.length) * 100)),
        steps: [...target.steps, { at: clock, text: STEP_TEXT[stepIndex] ?? '收尾' }],
      };

      if (grown.steps.length >= STEP_TEXT.length) {
        const report = makeReport({ ...state, clock }, grown);
        return {
          ...base,
          tasks: state.tasks.map((t) =>
            t.id === target.id
              ? { ...grown, status: 'done' as TaskStatus, progress: 100, finishedAt: clock, reportId: report.id }
              : t,
          ),
          reports: [report, ...state.reports],
          audit: log(base, 'Agent', '任务完成', `「${target.title}」生成报告 ${report.id}`),
        };
      }

      return {
        ...base,
        tasks: state.tasks.map((t) => (t.id === target.id ? grown : t)),
        audit: log(base, 'Agent', '执行步骤', grown.steps[grown.steps.length - 1].text),
      };
    }

    case 'stopTask': {
      const target = state.tasks.find((t) => t.id === action.taskId);
      if (!target || TERMINAL.includes(target.status)) return state;
      return {
        ...base,
        tasks: state.tasks.map((t) =>
          t.id === target.id
            ? { ...t, status: 'stopped' as TaskStatus, finishedAt: clock, progress: t.progress }
            : t,
        ),
        audit: log(base, '用户', '停止任务', `「${target.title}」已停止，进度冻结在 ${target.progress}%`),
      };
    }

    case 'failTask': {
      const target = state.tasks.find((t) => t.id === action.taskId);
      if (!target || TERMINAL.includes(target.status)) return state;
      return {
        ...base,
        tasks: state.tasks.map((t) =>
          t.id === target.id
            ? { ...t, status: 'failed' as TaskStatus, finishedAt: clock }
            : t,
        ),
        audit: log(base, 'Agent', '任务失败', `「${target.title}」执行失败`),
      };
    }

    case 'setSourceAuth': {
      const src = state.sources.find((s) => s.id === action.sourceId);
      if (!src) return state;
      const revoked = action.authState === 'revoked';
      return {
        ...base,
        sources: state.sources.map((s) =>
          s.id === action.sourceId
            ? {
                ...s,
                authState: action.authState,
                // 撤销：三档权限一并归零，条目立即不可见
                // 恢复：只还原读取（写入/执行仍需用户单独开启，符合最小必要权限）
                permissions: revoked
                  ? { read: false, write: false, execute: false }
                  : { ...s.permissions, read: true },
              }
            : s,
        ),
        audit: log(
          base,
          '用户',
          revoked ? '撤销授权' : '授予授权',
          `${src.name}：${revoked ? '读取权限已收回，条目不再可见' : '恢复读取授权'}`,
        ),
      };
    }

    case 'setSourcePermission': {
      const src = state.sources.find((s) => s.id === action.sourceId);
      if (!src) return state;
      const permissions = { ...src.permissions, [action.key]: action.value };
      const granted = src.authState === 'granted' || src.authState === 'revoked';
      const authState = permissions.read && granted ? 'granted' : src.authState;
      return {
        ...base,
        sources: state.sources.map((s) =>
          s.id === action.sourceId ? { ...s, permissions, authState } : s,
        ),
        audit: log(
          base,
          '用户',
          '调整权限',
          `${src.name}：${action.key} → ${action.value ? '允许' : '禁止'}`,
        ),
      };
    }

    case 'requestDevice': {
      const dev: Device | undefined = state.devices.find((d) => d.id === action.deviceId);
      if (!dev) return state;
      return {
        ...base,
        devices: state.devices.map((d) =>
          d.id === action.deviceId ? { ...d, authState: 'pending' } : d,
        ),
        audit: log(
          base,
          '用户',
          '申请连接设备',
          `${dev.name}：已登记连接意向。本版本不建立真实连接，也不会显示在线状态。`,
        ),
      };
    }

    case 'startProject': {
      if (state.project.stage !== 'idle') return state;
      return {
        ...base,
        project: {
          ...state.project,
          name: action.name,
          stage: 'foundation',
          startedAt: clock,
          toppedAt: null,
          floors: [],
        },
        audit: log(base, '用户', '打地基', `「${action.name}」开工，地基已浇筑`),
      };
    }

    case 'addFloor': {
      const pj = state.project;
      if (pj.stage !== 'foundation' && pj.stage !== 'building') return state;
      // 只保留**真实存在且已授权可读**的源。
      // 不许把用户点的垃圾 id 写进 evidence —— 那会让小镇铺出一条
      // 指向不存在关系的路，比没有路更糟。
      const valid = (action.evidence ?? []).filter((sid) =>
        state.sources.some((s) => s.id === sid && s.authState === 'granted' && s.permissions.read),
      );
      // 标题可以留空：这一层照样要立起来。
      // 空标题补成「第 N 层」而不是空字符串，否则楼层清单和导出里
      // 会出现一排没有名字的条目，用户回看时认不出哪层是哪层。
      const title = action.title.trim() || `第 ${pj.floors.length + 1} 层`;
      const floor: Floor = {
        source: 'simulated',
        id: `fl-${state.seq}`,
        index: pj.floors.length + 1,
        title,
        note: action.note,
        at: clock,
        ...(valid.length > 0 ? { evidence: { sourceIds: valid } } : {}),
      };
      // 日志里没有正文时不要留一个孤零零的破折号
      const detail = floor.note.trim() ? `「${floor.title}」— ${floor.note}` : `「${floor.title}」`;
      return {
        ...base,
        project: { ...pj, stage: 'building', floors: [...pj.floors, floor] },
        audit: log(base, '用户', `建第 ${floor.index} 层`, detail),
      };
    }

    case 'addLoose': {
      // 悬着的事：一句话就能记下，不强制写备注。
      // 空标题直接拒绝 —— 一件没有名字的事在镇子上没法长出来，
      // 而 ADHD 用户最容易被空表单劝退，所以这里只要求最少的一个字段。
      const title = action.title.trim();
      if (!title) return state;
      const end: LooseEnd = {
        source: 'simulated',
        id: `le-${state.seq}`,
        title,
        note: action.note.trim(),
        // 用真实墙上时间，不用 store 的模拟时钟。
        //
        // 为什么：store.clock 是「每次动作 +1 分钟」的演示时钟，
        // 它的起点是种子数据的 2026-11-25。持久化之后装载时会把时钟
        // 校准到真实现在（2026-11-30），于是「刚记下的事」立刻显示成
        // 「5 天没碰」—— 用户会以为应用在胡说，而这个功能的可信度
        // 全靠这个天数准确。
        //
        // 待办是真实生活里的东西，它的时间必须是真实的；
        // 模拟时钟留给楼层的演示日志就够了。
        createdAt: new Date().toISOString(),
        touchedAt: new Date().toISOString(),
        doneAt: null,
        droppedAt: null,
        touchCount: 0,
      };
      return {
        ...base,
        loose: [end, ...state.loose],
        audit: log(base, '用户', '记下一件事', `「${title}」`),
      };
    }

    case 'touchLoose': {
      // 「碰了一下」= 最后一次动作时间刷新。这是这个产品最关键的一个动作：
      // 它让「这件事我没忘」变成一次可完成的动作，而不是持续的心理负担。
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const e = state.loose[idx];
      if (e.doneAt) return state; // 已完成的不再刷时间
      const next = [...state.loose];
      // 真实时间，理由见 addLoose。
      // touchCount 每碰一次 +1，永不清零：这是「我确实为它动过 N 次」的证据，
      // 不是需要维护的连续记录（streak 断一天就归零，那种机制会伤人）。
      next[idx] = {
        ...e,
        touchedAt: new Date().toISOString(),
        touchCount: (e.touchCount ?? 0) + 1,
      };
      return { ...base, loose: next };
    }

    case 'startedLoose': {
      // ── 「起个头」专用的动作，和「碰一下」不是一回事 ──
      //
      // 「碰一下」= 我处理过它了 → 刷新 touchedAt（搁置天数归零，合理）。
      // 「起个头」= 我花了两分钟开始碰它，但事情还在 → **不刷新 touchedAt**。
      //
      // 为什么必须分开：如果起个头也刷新 touchedAt，
      // 那么每天鼓起勇气碰两分钟，反而会让「它搁了多久」归零，
      // 第二天「起个头」入口就消失了 —— 等于
      // 「你越努力开始，这个功能越不帮你」。这是反的。
      //
      // 搁置天数要说的事实是「这件事整体上还没了结」，
      // 而不是「我多久没看它」。两分钟不改变前者。
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const e = state.loose[idx];
      if (e.doneAt) return state;
      const next = [...state.loose];
      next[idx] = { ...e, touchCount: (e.touchCount ?? 0) + 1 };
      return {
        ...base,
        loose: next,
        audit: log(base, '用户', '起个头', `「${e.title}」碰了两分钟`),
      };
    }

    case 'finishLoose': {
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const e = state.loose[idx];
      if (e.doneAt) return state;
      const next = [...state.loose];
      next[idx] = { ...e, doneAt: new Date().toISOString(), touchedAt: new Date().toISOString() };
      return {
        ...base,
        loose: next,
        audit: log(base, '用户', '完成一件事', `「${e.title}」`),
      };
    }

    case 'reopenLoose': {
      // 允许反悔 —— ADHD 用户常常误触，误触了不能没法回头。
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const e = state.loose[idx];
      if (!e.doneAt) return state;
      const next = [...state.loose];
      next[idx] = { ...e, doneAt: null, touchedAt: new Date().toISOString() };
      return { ...base, loose: next };
    }

    case 'dropLoose': {
      // 划掉：有些事真的不需要做了。必须能划掉，否则列表只会越积越重，
      // 而一个只会变长的清单，ADHD 用户三周就会不敢打开。
      //
      // ── 但从「删除」改成「软删除」──
      // 原来这里 filter 掉，记录永久消失。两个原因不能那样：
      //   1. 「用户主动放弃了什么」是信号最强的行为数据 ——
      //      搁了三周之后终于承认「这件事我不做了」，那是一次真实的判断，
      //      不是垃圾。删掉等于销毁最有信息量的那条记录。
      //   2. 划掉是立刻生效的，误触了要重新想起来一次才能补回来。
      //      对忘事的人来说，"重新想起来"这个要求本身就是最贵的一步。
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const target = state.loose[idx];
      if (target.droppedAt) return state;
      const next = [...state.loose];
      next[idx] = { ...target, droppedAt: new Date().toISOString() };
      return {
        ...base,
        loose: next,
        audit: log(base, '用户', '划掉一件事', `「${target.title}」`),
      };
    }

    case 'undoDropLoose': {
      // 撤销划掉：把 droppedAt 清回 null，记录原样回到悬着的事里。
      // 注意它保留 touchCount —— 撤销不等于「这件事从没存在过」。
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const e = state.loose[idx];
      if (!e.droppedAt) return state;
      const next = [...state.loose];
      next[idx] = { ...e, droppedAt: null };
      return { ...base, loose: next };
    }

    case 'renameLoose': {
      // ── 改标题 ──
      // 记的时候常常是手忙脚乱的（那正是它被记下来的原因），
      // 事后发现「给房东发邮件」打成了「给房发电邮」。
      // 没有编辑就只能删了重记 —— 而那会丢掉 touchCount，
      // 也就是丢掉「我为这件事已经动过 7 次」这个最不该丢的累积。
      const title = action.title.trim();
      if (!title) return state;
      const idx = state.loose.findIndex((e) => e.id === action.id);
      if (idx < 0) return state;
      const e = state.loose[idx];
      if (e.title === title) return state;
      const next = [...state.loose];
      // 改标题算不算「碰」？算 —— 你回过头去修它的措辞，说明你在处理它。
      // 但**不刷新 touchedAt**：改个字不等于事情有进展，
      // 而「搁了多久」要说的是后者。和 startedLoose 同一个道理。
      next[idx] = { ...e, title, touchCount: (e.touchCount ?? 0) + 1 };
      return { ...base, loose: next };
    }

    case 'topOut': {
      const pj = state.project;
      if (pj.stage === 'idle' || pj.stage === 'topped') return state;
      const completed = state.completedProjects + 1;
      const tier =
        completed >= 10 ? '金' : completed >= 5 ? '银' : '铜';

      // 封顶即落成：给小镇留一份快照。
      // 必须深拷贝 floors —— 之后 newProject 会换掉 project，
      // 但 project 里的 floors 数组还能被外部引用，直接传引用会让小镇的
      // 「历史楼层」跟着后来的改动一起变（那就不是快照了）。
      const building: TownBuilding = {
        source: 'simulated',
        id: `tb-${pj.id}`,
        projectId: pj.id,
        name: pj.name,
        floors: pj.floors.length,
        toppedAt: clock,
        records: pj.floors.map((f) => ({ ...f })),
      };
      const town = [...state.town, building];

      return {
        ...base,
        completedProjects: completed,
        project: { ...pj, stage: 'topped', toppedAt: clock },
        town,
        folk: [...state.folk, folkFor(building, town.length - 1)],
        audit: log(
          base,
          '用户',
          '封顶',
          `「${pj.name}」共 ${pj.floors.length} 层，已封顶上线，小镇落成一栋楼；累计完成 ${completed} 个项目，获得${tier}勋章`,
        ),
      };
    }

    case 'moveFolk': {
      // 小人在走：纯视觉状态，但要进 state 才能让小地图跟着动。
      // 不写审计 —— 走路不是用户操作，写进审计会把真正的操作淹掉。
      const moved = state.folk.map((f) => ({
        ...f,
        x: action.positions[f.id]?.x ?? f.x,
        y: action.positions[f.id]?.y ?? f.y,
        dir: action.positions[f.id]?.dir ?? f.dir,
      }));
      return { ...state, folk: moved };
    }

    case 'newProject': {
      const pj = state.project;
      if (pj.stage !== 'topped') return state;
      return {
        ...base,
        project: {
          source: 'simulated',
          id: `pj-${state.seq}`,
          name: action.name,
          stage: 'idle',
          floors: [],
          startedAt: null,
          toppedAt: null,
        },
        audit: log(base, '用户', '新项目立项', `「${action.name}」等待打地基`),
      };
    }

    case 'demolishFloor': {
      const pj = state.project;
      const target = pj.floors.find((f) => f.id === action.floorId);
      if (!target || pj.stage === 'topped') return state;
      const floors = pj.floors
        .filter((f) => f.id !== action.floorId)
        .map((f, i) => ({ ...f, index: i + 1 }));
      return {
        ...base,
        project: {
          ...pj,
          floors,
          stage: floors.length === 0 ? 'foundation' : pj.stage,
        },
        audit: log(base, '用户', '拆掉一层', `「${target.title}」被拆除，其上层编号已顺延`),
      };
    }

    case 'log':
      return { ...base, audit: log(base, action.actor ?? '用户', action.action, action.detail) };

    default:
      return state;
  }
}

/** 全量导出：JSON（机读）+ Markdown（人读），不含任何限制 */
export function exportJson(state: AppState): string {
  return JSON.stringify(
    {
      exportedAt: state.clock,
      format: 'own-town/1',
      notice: '这是你的数据。无锁定、无付费限制，可随时带走。',
      sources: state.sources,
      items: state.items,
      tasks: state.tasks,
      reports: state.reports,
      devices: state.devices,
      town: state.town,
      folk: state.folk,
      audit: state.audit,
    },
    null,
    2,
  );
}

export function exportMarkdown(state: AppState): string {
  const lines: string[] = [
    '# Own Town 数据导出',
    '',
    `导出时间：${state.clock}`,
    '',
    '> 这是你的数据。无锁定、无付费限制，可随时带走。',
    '',
    '## 知识源',
    '',
    '| 名称 | 类型 | 授权 | 读取 | 写入 | 执行 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...state.sources.map(
      (s) =>
        `| ${s.name} | ${s.kind} | ${s.authState} | ${mark(s.permissions.read)} | ${mark(
          s.permissions.write,
        )} | ${mark(s.permissions.execute)} |`,
    ),
    '',
    '## 知识条目',
    '',
    ...state.items.flatMap((i) => [
      `### ${i.title}`,
      '',
      `来源：${state.sources.find((s) => s.id === i.sourceId)?.name ?? i.sourceId} · 更新于 ${i.updatedAt}`,
      '',
      i.body,
      '',
    ]),
    '## 任务',
    '',
    ...(state.tasks.length === 0
      ? ['（暂无任务）', '']
      : state.tasks.flatMap((t) => [
          `- ${t.title} — ${t.status} — 进度 ${t.progress}% — 报告 ${t.reportId ?? '无'}`,
        ])),
    '',
    '## 报告',
    '',
    ...state.reports.flatMap((r) => [
      `### ${r.title}`,
      '',
      `关联任务：${r.taskId} · 生成时间：${r.generatedAt} · 来源：${r.sourceIds.join('、') || '无'}`,
      '',
      r.body,
      '',
      '---',
      '',
    ]),
    '## 设备',
    '',
    ...state.devices.map(
      (d) =>
        `- ${d.name}（${d.type}）— 授权：${d.authState} — 最近验证：${
          d.lastVerifiedAt ?? '从未验证'
        }`,
    ),
    '',
    '## 小镇',
    '',
    `共 ${state.town.length} 栋已落成的楼。`,
    '',
    ...(state.town.length === 0
      ? ['（还没有封顶的项目，小镇是空地）', '']
      : state.town.flatMap((b) => [
          `### ${b.name}`,
          '',
          `${b.floors} 层 · 封顶于 ${b.toppedAt}`,
          '',
          ...b.records.map((f) => `${f.index}. ${f.title}${f.note ? ` — ${f.note}` : ''}`),
          '',
        ])),
    '## 小镇居民',
    '',
    ...(state.folk.length === 0
      ? ['（还没有居民）', '']
      : state.folk.map((f) => {
          const home = state.town.find((b) => b.id === f.homeId);
          return `- ${f.name} — 住在「${home?.name ?? '街上'}」`;
        })),
    '',
    '## 审计日志',
    '',
    ...state.audit.map((a) => `- [${a.at}] ${a.actor}：${a.action} — ${a.detail}`),
    '',
  ];
  return lines.join('\n');
}

function mark(v: boolean) {
  return v ? '允许' : '禁止';
}

export function exportReportMarkdown(state: AppState, reportId: string): string | null {
  const r = state.reports.find((x) => x.id === reportId);
  if (!r) return null;
  return r.body;
}
