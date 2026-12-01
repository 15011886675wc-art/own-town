# Own Town 接入协议 v0.1（Agent Ingest Protocol）

> 这份文档定义「外部 AI Agent 如何把自己的工作写进 Own Town」，以及 Own Town 如何把每一层楼打包成可带走的 zip。
>
> 它是**自用实验**，不是对外 API 承诺。协议版本号写死在 payload 里，格式变了要升版本。

---

## 一、为什么要协议

Own Town 的定位是「个人数字世界控制台」，不是聊天记录仓库。所以接入必须满足四件事，否则它退化成另一个笔记软件：

1. **每一次写入都可追溯到来源** —— 是谁写的（哪个 Agent、哪个会话）、依据什么写的（引用了哪些知识源）、什么时候写的。
2. **写入必须由用户发起或明确授权** —— 不做后台静默扩权。Agent 只能提交「待写入提案」，落地与否由用户决定（或由用户事先配置的策略决定）。
3. **数据可以带走** —— 任意一层楼能导出成 zip（含正文、来源、附件），不锁格式。
4. **失败要诚实** —— 写入失败、来源不可读、附件丢失，都要在楼层上标出来，不能静默成功。

这四条对应 CONSTRAINTS.md 里的「权限透明」「知识可导出」「失败不伪造」三节。

---

## 二、三个角色

| 角色 | 是谁 | 能做什么 |
|---|---|---|
| **Producer**（生产者） | 外部 Agent，比如 Claude Code、Codex、一个 cron job、或本会话的我自己 | 生成 `FloorProposal`，提交给 Own Town |
| **Ingestor**（写入器） | Own Town 内部（`src/data/ingest.ts`） | 校验、去重、决定落地或挂起、写审计 |
| **Owner**（拥有者） | 用户 | 授予 Producer 的写入权限；确认高风险写入；随时撤销 |

**关键约束**：Producer 永远不能直接改 state。它只能产出一个纯数据对象，交给 Ingestor。Ingestor 是唯一能改 state 的地方——这样权限检查和审计才有单一入口。

---

## 三、数据结构

### 3.1 FloorProposal（Agent 提交的东西）

```ts
export interface FloorProposal {
  /** 协议版本，格式不兼容时升主版本号 */
  protocol: 'owntown.floor/1';

  /** 幂等键：同一个 key 重复提交只落一次，避免 Agent 重试写出重复楼层 */
  idempotencyKey: string;

  /** 来源：谁写的这段内容 */
  origin: {
    /** Agent 标识，例如 'claude-code' / 'codex' / 'manual' */
    agent: string;
    /** 会话或任务 id，用于把同一场对话的多层串起来 */
    sessionId?: string;
    /** 人类可读的来源说明，会显示在楼层上 */
    label: string;
  };

  /** 楼层内容 */
  floor: {
    title: string;
    /** 正文。允许 Markdown，导出时原样保留 */
    note: string;
    /** 附件：相对路径 + 内容摘要，实际文件走 attachment 字段 */
    attachments?: AttachmentRef[];
  };

  /** 依据：这一层用到了哪些知识源。必须是用户已授权 read 的源 */
  evidence?: {
    sourceIds: string[];
    /** 引用到的具体条目 id */
    itemIds?: string[];
  };

  /** 风险声明：需要用户确认的高风险操作要标出来 */
  risk?: {
    /** none 直接落；confirm 需要用户点确认；block 直接拒收 */
    level: 'none' | 'confirm' | 'block';
    reason?: string;
  };

  /** 采集时间（ISO8601）。Ingestor 会用服务器的 clock 校验，不接受未来时间 */
  capturedAt: string;
}

export interface AttachmentRef {
  /** 文件名，只能是 basename，禁止 ../ 路径穿越 */
  name: string;
  /** 字节数 */
  bytes: number;
  /** sha256，用于校验完整性和去重 */
  sha256: string;
  /** 实际内容，base64。超过单文件上限要拆或拒绝 */
  contentBase64: string;
}
```

### 3.2 IngestResult（Ingestor 的回复）

```ts
export interface IngestResult {
  /** accepted = 已落地；queued = 待用户确认；rejected = 拒收；duplicate = 幂等命中 */
  status: 'accepted' | 'queued' | 'rejected' | 'duplicate';
  /** 落地后的楼层 id（accepted / duplicate 时有） */
  floorId?: string;
  /** 拒收或挂起的原因，必须人类可读 */
  reason?: string;
  /** 被拒的具体字段，方便 Producer 修 payload */
  field?: string;
}
```

---

## 四、校验规则（Ingestor 必须全部检查）

按顺序，任一失败即拒收，并在 `reason` 里说清楚：

| # | 规则 | 失败理由文案 |
|---|---|---|
| 1 | `protocol` 必须是 `owntown.floor/1` | 协议版本不支持：收到 X，需要 owntown.floor/1 |
| 2 | `idempotencyKey` 非空且长度 ≤ 128 | 幂等键缺失或过长 |
| 3 | `origin.agent` 必须在「已授权写入的 Agent 列表」里 | Agent「X」没有写入授权，请先在控制中心授予 |
| 4 | `origin.label` 非空 | 来源说明为空，无法追溯 |
| 5 | `floor.title` 非空且 ≤ 80 字 | 楼层标题为空或过长 |
| 6 | `floor.note` 非空且 ≤ 20000 字 | 正文为空或超过 2 万字 |
| 7 | 每个 `evidence.sourceIds` 必须存在且 `permissions.read === true` | 知识源「X」不存在或未授权读取 |
| 8 | 附件名不含 `/` `\` `..`，单文件 ≤ 512KB | 附件名非法 / 附件过大 |
| 9 | 附件 `sha256` 与内容实际摘要一致 | 附件「X」校验和不匹配 |
| 10 | `capturedAt` 不晚于 Ingestor 的 clock + 5 分钟 | 采集时间在未来，拒绝 |
| 11 | `risk.level === 'block'` | 该写入被标记为阻断：X |
| 12 | 当前项目必须是 `building` 阶段 | 当前不在盖楼阶段，无法追加楼层 |

**关于第 3 条**：MVP 阶段没有账户系统，所以「已授权 Agent 列表」存在 state 里，默认只有一个 `manual`（用户手打）。要接入外部 Agent，用户得在控制中心显式添加——这就是「主动发起连接」的具体落实。

---

## 五、落地后发生什么

一次 `accepted` 的写入会产生：

1. **一条 Floor**，追加到 `project.floors`，`index` 自增。
2. **一条 AuditEvent**：`actor: 'Agent'`、`action: '写入楼层 N'`、`detail` 含 agent 名和引用源。
3. **一条知识条目**（可选）：如果带了 `evidence.itemIds`，把这段内容同时登记到图书馆，标注「由 Agent 写入」。
4. **附件**：写进该楼层的附件表，导出 zip 时一并打包。

这三条是原子的——要么全成，要么全不成（store 里用一个 action 处理）。

---

## 六、导出格式

### 6.1 单层导出（zip）

```
floor-3-权限拆成三档/
  meta.json          # Floor 对象 + origin + evidence + risk
  note.md            # 正文原样
  attachments/
    设计稿.png
    接口草案.md
  README.txt         # 人读的说明：这层是什么、谁写的、依据什么
```

### 6.2 整栋导出（zip）

```
own-town-项目名-20261127/
  project.json       # Project 对象
  floors/
    floor-1-.../
    floor-2-.../
  audit.json         # 全部审计事件
  README.txt
```

zip 用 **store 模式（不压缩）** 还是 deflate？——用 deflate，但保证解压后字节完全一致（用 `sha256` 校验）。理由：用户的笔记里有大段文本，压缩率很高；而且 zip 是通用格式，任何工具都能解。

---

## 七、本期实现范围（v0.1）

**做：**
- `src/data/ingest.ts` —— 纯函数 `ingestFloor(state, proposal) => { state, result }`，不碰 DOM、不碰网络。
- 全部 12 条校验规则。
- 幂等（用 `ingestKeys: string[]` 记已处理的 key）。
- 附件 sha256 校验（用 Web Crypto，浏览器和 Node 都能跑）。
- 楼层的 `origin` / `evidence` 字段渲染到 UI。
- zip 导出（用 `fflate`，纯 JS、无依赖、能跑在浏览器）。

**不做（下一版）：**
- HTTP 接口。本期由 Agent 直接调函数或通过 CLI 脚本喂 JSON。
- 真实的 OAuth / 账户体系。授权列表存在 state 里。
- 增量同步、冲突合并。本期只追加，不修改已有楼层。

---

## 八、自用实验：把本次对话写进第 3 层

按协议，这次「和 Claude 一起构思协议」的过程可以这样写：

```json
{
  "protocol": "owntown.floor/1",
  "idempotencyKey": "sess-20261127-owntown-protocol-v1",
  "origin": {
    "agent": "claude-code",
    "sessionId": "local-7138cf3b...",
    "label": "Claude：讨论接入协议与导出格式"
  },
  "floor": {
    "title": "定义 Agent 接入协议 v0.1",
    "note": "确定 FloorProposal / IngestResult 两个结构，12 条校验规则...",
    "attachments": []
  },
  "evidence": { "sourceIds": ["src-notes"] },
  "risk": { "level": "none" },
  "capturedAt": "2026-11-27T02:40:00+08:00"
}
```

落地后，第 3 层会显示「由 Claude 写入」、引用了哪个知识源、以及导出按钮。

---

## 九、待定问题（写在协议里，避免以后扯皮）

1. **一轮对话算一层还是多层？** 本期按「一层 = 一个可命名的成果」算。长对话应该切成多个 proposal，而不是塞一层。
2. **Agent 判断错了怎么办？** 本期不支持修改已落地的楼层（只追加）。要改就再写一层「修正：...」，保留历史。这符合 CONSTRAINTS.md 的「历史追溯」。
3. **要不要让 Agent 自己决定 title？** 要，但用户可以改。title 只是显示名，不影响数据。
4. **附件存哪？** 本期存在 state 里（base64），刷新即丢。**这是已知限制**，写进 README。真要持久化，下一步接 IndexedDB 或文件系统。
