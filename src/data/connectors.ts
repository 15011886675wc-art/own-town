/**
 * 笔记软件接入层（Connector）
 *
 * 为什么要有这一层，而不是直接在 KnowledgeSource 上加 notion 字段：
 *   · 每家笔记软件的认证方式、字段名、分页规则都不一样，
 *     把它们的差异塞进数据模型会让整个 app 到处 if (kind === 'notion')；
 *   · 「能不能连」和「连上了能读什么」必须是两件事 ——
 *     这正是 CONSTRAINTS §4 里读/写/执行三档分离的同一条原则。
 *
 * 所以这里只定义一个**能力描述 + 一份待接入清单**。
 * 真实对接时不改本文件的结构，只把 status 从 'planned' 变成 'available'，
 * 由适配器实现在别处（MVP 阶段一律是 planned，不假装能连）。
 *
 * 红线相关：
 *   · R1 不提供 online / 已连接 状态 —— 只有「是否已授权」和「是否可用」。
 *   · R5 不做账户体系 —— 授权走的是用户自己的 token，本应用不存密码。
 *   · R2 不放假按钮 —— planned 的条目直接标「尚未接入」，不可点。
 */

import type { KnowledgeSource, Permissions, AuthState } from './types';

/** 已支持的接入类型。MVP 全部是 planned，没有一个是假的 available。 */
export type ConnectorId =
  | 'notion'
  | 'obsidian'
  | 'apple-notes'
  | 'evernote'
  | 'markdown-local'
  | 'logseq';

export interface ConnectorSpec {
  id: ConnectorId;
  /** 显示名 */
  name: string;
  /** 这家笔记软件提供什么形态的内容 */
  kindHint: KnowledgeSource['kind'];
  /**
   * 接入状态。
   *   available  适配器已实现，可以真的连（MVP 里一个都没有）
   *   planned    计划支持，界面上必须明确显示「尚未接入」
   */
  status: 'available' | 'planned';
  /** 需要的凭据类型，用于界面上告诉用户「要准备什么」 */
  credential: 'oauth' | 'api-token' | 'local-path' | 'none';
  /** 字段映射：这家软件的「笔记」在本模型里叫什么 */
  maps: {
    /** 内容正文取自哪个字段 */
    body: string;
    /** 标题取自哪个字段 */
    title: string;
    /** 更新时间取自哪个字段 */
    updatedAt: string;
    /** 是否支持按标签筛选 */
    tags: boolean;
    /** 是否支持增量拉取（只取上次之后的变更） */
    incremental: boolean;
  };
  /** 一句话说明限制，界面上直接显示，不让用户猜 */
  limit: string;
}

/**
 * 接入清单。
 *
 * 顺序即「推荐接入顺序」：本地 Markdown 最容易、Notion 最通用、
 * Apple Notes 只在 macOS 上有。
 */
export const CONNECTORS: ConnectorSpec[] = [
  {
    id: 'markdown-local',
    name: '本地 Markdown 文件夹',
    kindHint: '文档',
    status: 'planned',
    credential: 'local-path',
    maps: { body: '文件正文', title: '首个 # 标题或文件名', updatedAt: '文件 mtime', tags: true, incremental: true },
    limit: '需要用户选择本地目录；浏览器无法直接读盘，接入时要用文件选择器或本地桥。',
  },
  {
    id: 'notion',
    name: 'Notion',
    kindHint: '文档',
    status: 'planned',
    credential: 'api-token',
    maps: { body: 'page 的 block 树拼出的纯文本', title: 'page title', updatedAt: 'last_edited_time', tags: true, incremental: true },
    limit: '只能读到集成被显式共享的页面；子页面要逐层授权，不会自动继承。',
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    kindHint: '笔记',
    status: 'planned',
    credential: 'local-path',
    maps: { body: 'markdown 正文', title: '文件名或 frontmatter title', updatedAt: '文件 mtime', tags: true, incremental: true },
    limit: '本质是本地 Markdown 库，接入方式与「本地 Markdown 文件夹」相同。',
  },
  {
    id: 'logseq',
    name: 'Logseq',
    kindHint: '笔记',
    status: 'planned',
    credential: 'local-path',
    maps: { body: 'block 大纲转纯文本', title: '页面名', updatedAt: '文件 mtime', tags: true, incremental: true },
    limit: '大纲结构转纯文本会丢失层级缩进，检索时按平铺文本处理。',
  },
  {
    id: 'apple-notes',
    name: 'Apple 备忘录',
    kindHint: '笔记',
    status: 'planned',
    credential: 'local-path',
    maps: { body: '富文本转纯文本', title: '首行', updatedAt: '修改时间', tags: false, incremental: false },
    limit: '仅 macOS；数据库是私有的，需要通过脚本导出，且没有增量接口。',
  },
  {
    id: 'evernote',
    name: 'Evernote',
    kindHint: '笔记',
    status: 'planned',
    credential: 'oauth',
    maps: { body: 'ENML 去标签后的纯文本', title: 'title', updatedAt: 'updated', tags: true, incremental: true },
    limit: '需要 OAuth；免费账户有 API 调用频次上限。',
  },
];

/** 按 id 取接入规格 */
export function connectorFor(id: ConnectorId): ConnectorSpec | undefined {
  return CONNECTORS.find((c) => c.id === id);
}

/**
 * 把一个已接入的源「映射」成本应用的 KnowledgeSource。
 *
 * 为什么必须经过这一步，而不是让 UI 直接读接入层：
 * 接入层的字段是别人家的形状（last_edited_time / block 树…），
 * 应用内部只认自己的模型。中间隔一层之后，
 * 换一家笔记软件不需要改任何 UI 代码。
 */
export function toKnowledgeSource(
  spec: ConnectorSpec,
  opts: {
    id: string;
    name?: string;
    itemCount: number;
    /** 默认不授权 —— 接入不等于允许读取，这是两件事 */
    authState?: AuthState;
    permissions?: Permissions;
  },
): KnowledgeSource {
  return {
    source: 'simulated',
    id: opts.id,
    name: opts.name ?? spec.name,
    kind: spec.kindHint,
    authState: opts.authState ?? 'pending',
    // 最小必要权限：接入时只给 read，写和执行要用户单独开
    permissions: opts.permissions ?? { read: false, write: false, execute: false },
    itemCount: opts.itemCount,
  };
}

/** 尚未接入的条目在界面上怎么显示（统一文案，避免各处自己编） */
export function connectorStatusLabel(spec: ConnectorSpec): string {
  return spec.status === 'available' ? '可接入' : '尚未接入';
}
