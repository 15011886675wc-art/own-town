/**
 * Own Town 接入协议 v0.1 —— Ingestor 实现
 *
 * 设计原则（见 docs/AGENT_INGEST_PROTOCOL.md）：
 *   1. Producer（Agent）永远不能直接改 state，只能提交 FloorProposal
 *   2. Ingestor 是唯一入口 —— 权限检查、幂等、审计都在这里
 *   3. 校验失败要说清楚是哪一条、哪个字段
 *   4. 不伪造成功：失败就返回 rejected，不做「尽力而为」
 *
 * 这个文件是纯函数，不碰 DOM、不碰网络、不依赖浏览器 —— 方便单测。
 */

import type {
  AppState,
  Attachment,
  Floor,
  FloorOrigin,
  AuditEvent,
} from './types.ts';

/* ══════════════════════════ 协议类型 ══════════════════════════ */

export const PROTOCOL_VERSION = 'owntown.floor/1' as const;

export interface FloorProposal {
  protocol: typeof PROTOCOL_VERSION;
  /** 幂等键：同一个 key 重复提交只落一次 */
  idempotencyKey: string;
  origin: {
    agent: string;
    sessionId?: string;
    label: string;
  };
  floor: {
    title: string;
    note: string;
    attachments?: Attachment[];
  };
  evidence?: {
    sourceIds: string[];
    itemIds?: string[];
  };
  risk?: {
    level: 'none' | 'confirm' | 'block';
    reason?: string;
  };
  capturedAt: string;
}

export interface IngestResult {
  status: 'accepted' | 'queued' | 'rejected' | 'duplicate';
  floorId?: string;
  reason?: string;
  /** 哪个字段出了问题，方便 Producer 修 payload */
  field?: string;
}

export interface IngestOutcome {
  state: AppState;
  result: IngestResult;
}

/* ══════════════════════════ 限制常量 ══════════════════════════ */

export const LIMITS = {
  idempotencyKeyMax: 128,
  titleMax: 80,
  noteMax: 20000,
  attachmentMaxBytes: 512 * 1024,
  /** 采集时间允许超前多少毫秒（容忍时钟漂移） */
  clockSkewMs: 5 * 60 * 1000,
  /** 单层附件总大小上限 */
  attachmentsTotalMax: 2 * 1024 * 1024,
} as const;

/* ══════════════════════════ 工具函数 ══════════════════════════ */

/** 拒收的快捷构造 */
function reject(reason: string, field?: string): IngestResult {
  return { status: 'rejected', reason, field };
}

/**
 * 附件名校验：只允许 basename。
 * 拒绝 `../`、`/`、`\`、以及空名 —— 防止 zip 解压时路径穿越。
 */
export function isValidAttachmentName(name: unknown): name is string {
  if (typeof name !== 'string' || name.length === 0) return false;
  if (name.length > 255) return false;
  if (name.includes('/') || name.includes('\\')) return false;
  if (name.includes('..')) return false;
  // Windows 保留名在解压时会出问题
  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
  if (reserved.test(name)) return false;
  return true;
}

/** base64 的字节长度 */
export function base64ByteLength(b64: string): number {
  const cleaned = b64.replace(/=+$/, '');
  return Math.floor((cleaned.length * 3) / 4);
}

/**
 * 计算 sha256。浏览器与 Node 18+ 都有 Web Crypto。
 * 注意：这是异步的，因此 ingestFloor 也必须是异步的（当有附件时）。
 */
export async function sha256Hex(b64: string): Promise<string> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ══════════════════════════ 核心：校验 ══════════════════════════ */

/**
 * 同步校验（不含附件 sha256 —— 那是异步的，单独做）。
 * 返回 null 表示通过。
 */
export function validateProposal(
  state: AppState,
  p: unknown,
): IngestResult | null {
  if (!p || typeof p !== 'object') {
    return reject('提交内容不是对象', 'root');
  }
  const proposal = p as Partial<FloorProposal>;

  // 1. 协议版本
  if (proposal.protocol !== PROTOCOL_VERSION) {
    return reject(
      `协议版本不支持：收到 ${String(proposal.protocol)}，需要 ${PROTOCOL_VERSION}`,
      'protocol',
    );
  }

  // 2. 幂等键
  const key = proposal.idempotencyKey;
  if (typeof key !== 'string' || key.trim().length === 0) {
    return reject('幂等键缺失', 'idempotencyKey');
  }
  if (key.length > LIMITS.idempotencyKeyMax) {
    return reject(
      `幂等键过长（${key.length} > ${LIMITS.idempotencyKeyMax}）`,
      'idempotencyKey',
    );
  }

  // 3. Agent 写入授权
  const origin = proposal.origin;
  if (!origin || typeof origin.agent !== 'string' || !origin.agent.trim()) {
    return reject('来源 Agent 未声明', 'origin.agent');
  }
  if (!state.trustedAgents.includes(origin.agent)) {
    return reject(
      `Agent「${origin.agent}」没有写入授权，请先在控制中心授予`,
      'origin.agent',
    );
  }

  // 4. 来源说明
  if (typeof origin.label !== 'string' || !origin.label.trim()) {
    return reject('来源说明为空，无法追溯', 'origin.label');
  }

  // 5. 标题
  const floor = proposal.floor;
  if (!floor || typeof floor.title !== 'string' || !floor.title.trim()) {
    return reject('楼层标题为空', 'floor.title');
  }
  if (floor.title.length > LIMITS.titleMax) {
    return reject(
      `楼层标题过长（${floor.title.length} > ${LIMITS.titleMax}）`,
      'floor.title',
    );
  }

  // 6. 正文
  if (typeof floor.note !== 'string' || !floor.note.trim()) {
    return reject('正文为空', 'floor.note');
  }
  if (floor.note.length > LIMITS.noteMax) {
    return reject(
      `正文超过上限（${floor.note.length} > ${LIMITS.noteMax} 字）`,
      'floor.note',
    );
  }

  // 7. 引用的知识源必须存在且已授权读取
  if (proposal.evidence?.sourceIds?.length) {
    for (const sid of proposal.evidence.sourceIds) {
      const src = state.sources.find((s) => s.id === sid);
      if (!src) {
        return reject(`引用的知识源「${sid}」不存在`, 'evidence.sourceIds');
      }
      if (!src.permissions.read) {
        return reject(
          `知识源「${src.name}」未授权读取，不能作为证据引用`,
          'evidence.sourceIds',
        );
      }
    }
  }

  // 8. 附件名与大小
  const atts = floor.attachments ?? [];
  if (atts.length) {
    let total = 0;
    for (const a of atts) {
      if (!isValidAttachmentName(a?.name)) {
        return reject(
          `附件名「${String(a?.name)}」非法（不能含路径分隔符或 ..）`,
          'floor.attachments',
        );
      }
      if (typeof a.contentBase64 !== 'string') {
        return reject(`附件「${a.name}」内容缺失`, 'floor.attachments');
      }
      const bytes = base64ByteLength(a.contentBase64);
      if (bytes > LIMITS.attachmentMaxBytes) {
        return reject(
          `附件「${a.name}」过大（${bytes} > ${LIMITS.attachmentMaxBytes} 字节）`,
          'floor.attachments',
        );
      }
      total += bytes;
    }
    if (total > LIMITS.attachmentsTotalMax) {
      return reject(
        `附件总大小超限（${total} > ${LIMITS.attachmentsTotalMax} 字节）`,
        'floor.attachments',
      );
    }
  }

  // 9. 采集时间不能在未来（容忍 clockSkewMs 的时钟漂移）
  const captured = Date.parse(proposal.capturedAt ?? '');
  if (Number.isNaN(captured)) {
    return reject('采集时间格式不合法', 'capturedAt');
  }
  const now = Date.parse(state.clock);
  if (captured > now + LIMITS.clockSkewMs) {
    return reject('采集时间在未来，拒绝写入', 'capturedAt');
  }

  // 10. 阻断级风险直接拒收
  if (proposal.risk?.level === 'block') {
    return reject(
      `该写入被标记为阻断：${proposal.risk.reason ?? '未说明原因'}`,
      'risk.level',
    );
  }

  // 11. 当前必须是盖楼阶段
  if (state.project.stage !== 'building') {
    return reject(
      `当前项目处于「${state.project.stage}」阶段，只有盖楼中才能追加楼层`,
      'project.stage',
    );
  }

  return null;
}

/* ══════════════════════════ 核心：落地 ══════════════════════════ */

/**
 * 把一条提案写进 state。
 *
 * 这是**唯一**能追加 Agent 楼层的地方 —— 所有权限检查都在这里，
 * 绕过它直接 dispatch addFloor 就等于绕过审计。
 *
 * 异步原因：附件要算 sha256。没有附件时也走 Promise，保持签名统一。
 */
export async function ingestFloor(
  state: AppState,
  proposal: FloorProposal,
  /** 当前时间，由调用方传入（store 的 clock），便于测试 */
  nowIso?: string,
): Promise<IngestOutcome> {
  const clock = nowIso ?? state.clock;

  // 幂等：同一个 key 只落一次
  if (state.ingestKeys.includes(proposal?.idempotencyKey)) {
    const existing = state.project.floors.find(
      (f) => f.origin?.sessionId && f.origin.sessionId === proposal.origin?.sessionId,
    );
    return {
      state,
      result: {
        status: 'duplicate',
        floorId: existing?.id,
        reason: '该幂等键已处理过，未重复写入',
      },
    };
  }

  // 同步校验
  const failure = validateProposal(state, proposal);
  if (failure) return { state, result: failure };

  // 附件 sha256 校验（异步）
  const atts = proposal.floor.attachments ?? [];
  if (atts.length) {
    for (const a of atts) {
      const actual = await sha256Hex(a.contentBase64);
      if (a.sha256 && a.sha256 !== actual) {
        return {
          state,
          result: reject(
            `附件「${a.name}」校验和不匹配（声明 ${a.sha256.slice(0, 8)}… 实际 ${actual.slice(0, 8)}…）`,
            'floor.attachments',
          ),
        };
      }
    }
  }

  // 需要用户确认的，挂起（不落地）
  if (proposal.risk?.level === 'confirm') {
    return {
      state,
      result: {
        status: 'queued',
        reason: `需要用户确认：${proposal.risk.reason ?? '该操作被标记为高风险'}`,
      },
    };
  }

  // ── 通过，开始落地 ──
  const seq = state.seq + 1;
  const nextIndex = state.project.floors.length + 1;

  const origin: FloorOrigin = {
    agent: proposal.origin.agent,
    sessionId: proposal.origin.sessionId,
    label: proposal.origin.label,
  };

  const newFloor: Floor = {
    source: 'simulated',
    id: `floor-${seq}`,
    index: nextIndex,
    title: proposal.floor.title.trim(),
    note: proposal.floor.note,
    at: clock,
    origin,
    evidence: proposal.evidence,
    attachments: atts.length ? atts : undefined,
  };

  const audit: AuditEvent = {
    id: `audit-${seq}`,
    at: clock,
    actor: 'Agent',
    action: `写入楼层 ${nextIndex}：${newFloor.title}`,
    detail:
      `来源：${origin.label}（${origin.agent}）` +
      (proposal.evidence?.sourceIds?.length
        ? `；引用知识源 ${proposal.evidence.sourceIds.length} 个`
        : '') +
      (atts.length ? `；附件 ${atts.length} 个` : ''),
  };

  return {
    state: {
      ...state,
      seq,
      clock,
      project: {
        ...state.project,
        floors: [...state.project.floors, newFloor],
      },
      audit: [...state.audit, audit],
      ingestKeys: [...state.ingestKeys, proposal.idempotencyKey],
    },
    result: { status: 'accepted', floorId: newFloor.id },
  };
}

/* ══════════════════════════ 授权管理 ══════════════════════════ */

/** 授予某个 Agent 写入权限。这是「用户主动发起连接」的唯一入口。 */
export function trustAgent(state: AppState, agent: string): AppState {
  const name = agent.trim();
  if (!name || state.trustedAgents.includes(name)) return state;
  return {
    ...state,
    trustedAgents: [...state.trustedAgents, name],
    audit: [
      ...state.audit,
      {
        id: `audit-trust-${state.seq + 1}`,
        at: state.clock,
        actor: '用户',
        action: `授予「${name}」写入楼层的权限`,
        detail: '该 Agent 可以提交楼层提案，每次写入都会留审计记录',
      },
    ],
    seq: state.seq + 1,
  };
}

/** 撤销写入权限。撤销后该 Agent 的提案一律拒收。 */
export function revokeAgent(state: AppState, agent: string): AppState {
  if (!state.trustedAgents.includes(agent)) return state;
  return {
    ...state,
    trustedAgents: state.trustedAgents.filter((a) => a !== agent),
    audit: [
      ...state.audit,
      {
        id: `audit-revoke-${state.seq + 1}`,
        at: state.clock,
        actor: '用户',
        action: `撤销「${agent}」的写入权限`,
        detail: '此后的提案将被拒收；已写入的历史楼层保留',
      },
    ],
    seq: state.seq + 1,
  };
}
