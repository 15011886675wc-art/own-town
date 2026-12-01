/**
 * 自用实验：把「与 Claude 讨论接入协议」这次过程写进 Own Town 的第 3 层
 *
 * 这不是 mock —— 它走完整的 Ingestor 流程：
 *   1. 先授权 claude-code
 *   2. 提交 FloorProposal
 *   3. 校验 → 落地 → 写审计
 *   4. 导出 zip 到磁盘，验证格式真的能用
 *
 * 跑法：node --experimental-strip-types --no-warnings scripts/ingest-demo.ts
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { initialState } from '../src/data/seed.ts';
import { trustAgent, ingestFloor, type FloorProposal } from '../src/data/ingest.ts';
import { exportFloorZip, exportBuildingZip } from '../src/data/export.ts';

const OUT = process.env.OWNTOWN_OUT ?? '/tmp/own-town-export';

console.log('=== Own Town 接入协议 v0.1 · 自用实验 ===\n');

// ── 1. 用户主动授权（这是「主动发起连接」的具体动作）──
let state = trustAgent(initialState, 'claude-code');
console.log('✓ 已授权 Agent：claude-code');
console.log(`  白名单：${state.trustedAgents.join(', ')}`);

// ── 2. 构造提案：内容就是这次对话的真实产出 ──
const proposal: FloorProposal = {
  protocol: 'owntown.floor/1',
  idempotencyKey: 'sess-20261127-owntown-protocol-v1',
  origin: {
    agent: 'claude-code',
    sessionId: 'local-7138cf3b2334ead4a1401164c0dd7b9a533db359bf56b619c2eadd203699b152',
    label: 'Claude 会话：设计 Agent 接入协议与 zip 导出',
  },
  floor: {
    title: '定义 Agent 接入协议 v0.1',
    note: [
      '## 这次做了什么',
      '',
      '和 Claude 一起确定了「外部 AI 如何把工作写进 Own Town」的协议，并当场实现。',
      '',
      '### 三个角色',
      '',
      '- **Producer**：外部 Agent（Claude Code、Codex、cron job），只能产出 `FloorProposal`',
      '- **Ingestor**：Own Town 内部，唯一能改 state 的地方',
      '- **Owner**：用户，授予/撤销写入权限，确认高风险写入',
      '',
      '> 关键：Producer 永远不能直接改 state。这样权限检查和审计才有单一入口。',
      '',
      '### 12 条校验规则',
      '',
      '| # | 规则 |',
      '|---|---|',
      '| 1 | 协议版本必须是 `owntown.floor/1` |',
      '| 2 | 幂等键非空且 ≤128 字符 |',
      '| 3 | Agent 必须在已授权白名单里 |',
      '| 4 | 来源说明非空 |',
      '| 5 | 标题非空且 ≤80 字 |',
      '| 6 | 正文非空且 ≤20000 字 |',
      '| 7 | 引用的知识源必须存在且已授权读取 |',
      '| 8 | 附件名不含路径分隔符与 `..`，单文件 ≤512KB |',
      '| 9 | 附件 sha256 与实际内容一致 |',
      '| 10 | 采集时间不能在未来 |',
      '| 11 | `risk: block` 直接拒收 |',
      '| 12 | 当前必须在盖楼阶段 |',
      '',
      '### 导出格式',
      '',
      '单层 zip 结构：',
      '',
      '```',
      'floor-3-权限拆成三档/',
      '  meta.json          # 元数据（含 origin / evidence / 附件 sha256）',
      '  note.md            # 正文原样',
      '  README.txt         # 人读说明',
      '  attachments/',
      '```',
      '',
      '整栋 zip 再加 `project.json` 和 `audit.json`。全部是纯文本 / Markdown / JSON，无格式锁定。',
      '',
      '### 已知限制',
      '',
      '- 附件存在内存里，刷新即丢。要持久化得接 IndexedDB 或文件系统。',
      '- 不支持修改已落地的楼层（只追加）。要改就再写一层「修正：…」，保留历史。',
      '- 没有 HTTP 接口，本期靠直接调函数或 CLI 喂 JSON。',
    ].join('\n'),
  },
  evidence: {
    // 引用图书馆里已授权读取的源，证明「这一层依据了什么」
    sourceIds: initialState.sources
      .filter((s) => s.permissions.read)
      .map((s) => s.id),
  },
  risk: { level: 'none' },
  capturedAt: initialState.clock,
};

console.log('\n=== 提交 FloorProposal ===');
console.log(`  标题：${proposal.floor.title}`);
console.log(`  正文：${proposal.floor.note.length} 字`);
console.log(`  引用知识源：${proposal.evidence?.sourceIds.length} 个`);
console.log(`  幂等键：${proposal.idempotencyKey}`);

// ── 3. 走 Ingestor ──
const { state: after, result } = await ingestFloor(state, proposal);
console.log(`\n结果：${result.status}${result.floorId ? ` (${result.floorId})` : ''}`);
if (result.reason) console.log(`  说明：${result.reason}`);

if (result.status !== 'accepted') {
  console.error('\n✗ 写入失败，停止导出');
  process.exit(1);
}

state = after;
const newFloor = state.project.floors.at(-1)!;
console.log(`\n✓ 第 ${newFloor.index} 层已落地`);
console.log(`  来源：${newFloor.origin?.label}`);
console.log(`  审计：${state.audit.at(-1)?.action}`);

// ── 4. 幂等验证：再提交一次，应该 duplicate ──
const dup = await ingestFloor(state, proposal);
console.log(`\n重复提交测试：${dup.result.status}（期望 duplicate）`);
console.log(`  楼层数未变：${dup.state.project.floors.length === state.project.floors.length ? '✓' : '✗'}`);

// ── 5. 导出到磁盘，验证 zip 真能用 ──
mkdirSync(dirname(`${OUT}/x`), { recursive: true });

const floorZip = exportFloorZip(newFloor, state.project.name);
writeFileSync(`${OUT}/floor-${newFloor.index}.zip`, floorZip);

const buildingZip = exportBuildingZip(state.project, state.audit);
writeFileSync(`${OUT}/building.zip`, buildingZip);

console.log('\n=== 导出 ===');
console.log(`  ${OUT}/floor-${newFloor.index}.zip  ${floorZip.length} 字节`);
console.log(`  ${OUT}/building.zip                 ${buildingZip.length} 字节`);
console.log('\n解压查看：');
console.log(`  unzip -l ${OUT}/floor-${newFloor.index}.zip`);
console.log(`  unzip -p ${OUT}/floor-${newFloor.index}.zip '*/note.md' | head -20`);
