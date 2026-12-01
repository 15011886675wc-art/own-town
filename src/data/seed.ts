import type { AppState } from './types';

/**
 * 模拟数据种子。
 * 所有对象带 source: 'simulated'（AppState 级 + 各集合对象内嵌）。
 * 注意：devices 里每条都没有 online 字段，lastVerifiedAt 全为 null。
 */

const T0 = '2026-11-25T10:00:00+08:00';

export const initialState: AppState = {
  source: 'simulated',
  seq: 100,
  clock: T0,
  selectedZone: null,
  completedProjects: 0,
  // 写入白名单：MVP 默认只允许「手打」。接外部 Agent 要在控制中心显式授予。
  trustedAgents: ['manual'],
  ingestKeys: [],
  // 悬着的事开局为空 —— 不预置假待办，那等于替用户编任务。
  loose: [],

  // 小镇一开局就是空的 —— 楼必须由用户真的封顶出来，
  // 不预置建筑（预置等于装饰性建筑，违反 R4）。
  town: [],
  folk: [],

  project: {
    source: 'simulated',
    id: 'pj-1',
    name: 'Own Town MVP',
    stage: 'building',
    startedAt: T0,
    toppedAt: null,
    floors: [
      {
        source: 'simulated',
        id: 'fl-1',
        index: 1,
        title: '搭出五区骨架',
        note: '图书馆、工坊、档案馆、设备区、控制中心，五个格子都挂上了真实数据。',
        at: '2026-11-25T10:40:00+08:00',
      },
      {
        source: 'simulated',
        id: 'fl-2',
        index: 2,
        title: '权限拆成三档',
        note: '读、写、执行分开。撤销授权后条目会真的消失，不是变灰。',
        at: '2026-11-25T11:20:00+08:00',
      },
    ],
  },

  sources: [
    {
      source: 'simulated',
      id: 'src-notes',
      name: '我的笔记库',
      kind: '笔记',
      authState: 'granted',
      permissions: { read: true, write: false, execute: false },
      itemCount: 3,
    },
    {
      source: 'simulated',
      id: 'src-docs',
      name: '工作文档（本地）',
      kind: '文档',
      authState: 'granted',
      permissions: { read: true, write: false, execute: false },
      itemCount: 2,
    },
    {
      source: 'simulated',
      id: 'src-web',
      name: '网页归档',
      kind: '网页归档',
      authState: 'pending',
      permissions: { read: false, write: false, execute: false },
      itemCount: 2,
    },
  ],

  items: [
    {
      source: 'simulated',
      id: 'it-1',
      sourceId: 'src-notes',
      title: 'Agent 权限最小化的三条经验',
      body:
        '把读取、写入、执行拆成三个开关，是让人敢用 Agent 的前提。一旦合成一个「全权」开关，用户实际只会在两种状态间摆动：全开或全关。拆开之后，用户会主动做取舍。',
      tags: ['Agent', '权限', '产品'],
      updatedAt: '2026-11-20T09:12:00+08:00',
    },
    {
      source: 'simulated',
      id: 'it-2',
      sourceId: 'src-notes',
      title: '为什么模拟数据也要标注来源',
      body:
        '模拟数据不是谎言的前提是：它明确标着自己是谁。如果 mock 数据和真实数据在界面上无法区分，用户第一次发现真相时失去的不是一个功能，而是对整套系统的判断力。',
      tags: ['产品', '信任'],
      updatedAt: '2026-11-18T16:40:00+08:00',
    },
    {
      source: 'simulated',
      id: 'it-3',
      sourceId: 'src-notes',
      title: '知识平权的落地标准',
      body:
        '判断是否真的知识平权，看三个动作是否免费且无阻：查看、读懂、导出。任何一环被锁，剩下的都是话术。',
      tags: ['知识平权', '产品'],
      updatedAt: '2026-11-15T11:05:00+08:00',
    },
    {
      source: 'simulated',
      id: 'it-4',
      sourceId: 'src-docs',
      title: 'MVP 范围备忘',
      body:
        '本版只做模拟数据驱动的 2D 界面。设备连接只保留数据模型与视觉扩展位，不做真实远程控制，不显示在线状态，不加没有真实功能的按钮。',
      tags: ['MVP', '范围'],
      updatedAt: '2026-11-22T14:00:00+08:00',
    },
    {
      source: 'simulated',
      id: 'it-5',
      sourceId: 'src-docs',
      title: '审计日志该记什么',
      body:
        '记三件事：谁（用户还是 Agent）、做了什么、影响了什么。不要记实现细节，要记人能读懂的一句话。日志的价值不在于事后追责，而在于让用户平时就敢放手。',
      tags: ['审计', '权限'],
      updatedAt: '2026-11-21T10:30:00+08:00',
    },
    {
      source: 'simulated',
      id: 'it-6',
      sourceId: 'src-web',
      title: '（待授权）关于向量检索的科普',
      body: '这条内容来自尚未授权的知识源，授权后才可读取。',
      tags: ['检索'],
      updatedAt: '2026-11-10T08:00:00+08:00',
    },
    {
      source: 'simulated',
      id: 'it-7',
      sourceId: 'src-web',
      title: '（待授权）检索质量评估入门',
      body: '这条内容来自尚未授权的知识源，授权后才可读取。',
      tags: ['检索', '评估'],
      updatedAt: '2026-11-09T08:00:00+08:00',
    },
  ],

  terms: [
    {
      term: 'Agent',
      plain:
        '一个能自己连续做几步事的程序。和普通软件的区别是：你给目标，它自己决定中间怎么走。所以它需要「能被停下来」和「能被查过程」。',
    },
    {
      term: '向量检索',
      plain:
        '把文字变成一串数字，然后按数字之间的距离找相似内容。好处是不用精确匹配关键词，坏处是它可能找到「看起来像但不是你要的」东西。',
    },
    {
      term: '权限最小化',
      plain:
        '只给完成任务必须的那一点权限，多一点都不给。就像给装修工人一把大门钥匙和一把工作间钥匙，而不是整串钥匙。',
    },
    {
      term: '审计日志',
      plain:
        '一本只追加不改写的账。谁在什么时候做了什么，都留一条。你不用天天看它，但你需要它存在。',
    },
    {
      term: '状态机',
      plain:
        '规定一件事只能按固定路线变化，比如任务只能从「排队」到「执行中」再到「完成/失败/已停止」。好处是不会出现说不清的状态。',
    },
  ],

  tasks: [],
  reports: [],

  /** 只有一台「未来会连接」的设备，authState 为 none，从不声称在线 */
  devices: [
    {
      source: 'simulated',
      id: 'dev-placeholder',
      name: '示例设备（尚未接入）',
      type: '家用 NAS',
      authState: 'none',
      permissions: { read: false, write: false, execute: false },
      lastVerifiedAt: null,
    },
  ],

  audit: [
    {
      id: 'au-1',
      at: T0,
      actor: '用户',
      action: '打开小镇',
      detail: '进入 Own Town，五个区域均可查看',
    },
  ],
};
