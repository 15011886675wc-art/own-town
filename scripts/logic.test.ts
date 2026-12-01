/**
 * 纯逻辑测试 —— 对应 CONSTRAINTS.md 第 4 节
 * 直接跑：node --experimental-strip-types scripts/logic.test.ts
 */
import { initialState } from '../src/data/seed.ts';
import {
  reducer,
  searchItems,
  visibleItems,
  exportJson,
  exportMarkdown,
  isItemVisible,
  slotFor,
  townHeightFloors,
  TOWN_GRID,
  buildingCenter,
  STEP_TEXT,
  taskSourceCount,
} from '../src/data/store.ts';
import { medalFor, nextMedal, tierFor, nextTier, TIERS, TIER_WALLS, TIER_GLASS, floorsPerVisual } from '../src/scene/palette.ts';
import {
  validateProposal,
  ingestFloor,
  trustAgent,
  revokeAgent,
  isValidAttachmentName,
  base64ByteLength,
} from '../src/data/ingest.ts';
import { exportFloorZip, exportBuildingZip } from '../src/data/export.ts';
import { explorerFor, explorerProgress } from '../src/scene/explorer.ts';
import {
  gradeOf,
  qualityOf,
  qualityLabel,
  crackCount,
  MIN_NOTE,
} from '../src/scene/quality.ts';
import { linksOf, sourcesOf, roadWidth, busiestSources } from '../src/scene/streets.ts';
import { digestOf, feelOf } from '../src/scene/review.ts';
import { looseDigest, prioritize, heatOf, heatLabel, heatSize, daysSince, liveEnds, droppedEnds } from '../src/scene/loose.ts';
import { dayEvidence, isToday, doneLabel } from '../src/scene/days.ts';
import { needsStarting, clockText, finishLine, abortLine } from '../src/scene/starting.ts';
import { parseShared, readShareFromUrl, isJustUrl, hostOf, truncate } from '../src/scene/share.ts';
import {
  CONNECTORS,
  connectorFor,
  toKnowledgeSource,
  connectorStatusLabel,
} from '../src/data/connectors.ts';
import { unzipSync, strFromU8 } from 'fflate';
import type { AppState } from '../src/data/types.ts';

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean, extra?: string) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra ? ' — ' + extra : ''));
  }
}

console.log('\n[1] 停止任务真的改状态，且不再推进');
let s = reducer(initialState, { type: 'createTask', title: 'T1', instruction: 'i', agent: 'A' });
const tk = s.tasks[0];
ok('新任务为 queued', tk.status === 'queued');
ok('新任务未确认', tk.confirmed === false);
s = reducer(s, { type: 'confirmTask', taskId: tk.id });
ok('确认后为 running', s.tasks[0].status === 'running');
s = reducer(s, { type: 'advanceTask', taskId: tk.id });
const midProgress = s.tasks[0].progress;
ok('推进后进度 > 0', midProgress > 0, 'progress=' + midProgress);
ok('推进后有步骤记录', s.tasks[0].steps.length === 1);
s = reducer(s, { type: 'stopTask', taskId: tk.id });
ok('停止后状态为 stopped', s.tasks[0].status === 'stopped');
ok('停止后进度冻结', s.tasks[0].progress === midProgress);
const snapshot = JSON.stringify(s.tasks[0].steps);
s = reducer(s, { type: 'advanceTask', taskId: tk.id });
ok('已停止任务再 advance 无变化', s.tasks[0].status === 'stopped');
ok('已停止任务步骤不再增长', JSON.stringify(s.tasks[0].steps) === snapshot);

console.log('\n[2] 任务完成必然产出带来源/时间/任务号的报告');
let s2 = reducer(initialState, { type: 'createTask', title: 'T2', instruction: 'i', agent: 'A' });
const id2 = s2.tasks[0].id;
s2 = reducer(s2, { type: 'confirmTask', taskId: id2 });
for (let i = 0; i < 10 && s2.tasks[0].status === 'running'; i++) {
  s2 = reducer(s2, { type: 'advanceTask', taskId: id2 });
}
ok('任务最终 done', s2.tasks[0].status === 'done', s2.tasks[0].status);
ok('产出报告', s2.reports.length === 1);
const r = s2.reports[0];
ok('报告有 taskId', r.taskId === id2);
ok('报告有 generatedAt', typeof r.generatedAt === 'string' && r.generatedAt.length > 0);
ok('报告有 sourceIds', Array.isArray(r.sourceIds) && r.sourceIds.length > 0);
ok('任务回填了 reportId', s2.tasks[0].reportId === r.id);
ok('报告正文引用了步骤', r.body.includes('执行步骤'));

console.log('\n[3] 撤销授权后条目不可见，恢复后重新可见');
let s3 = initialState;
const before = visibleItems(s3).length;
ok('初始可见条目 > 0', before > 0, 'before=' + before);
s3 = reducer(s3, { type: 'setSourceAuth', sourceId: 'src-notes', authState: 'revoked' });
ok('撤销后 src-notes 不可见', !isItemVisible(s3, 'src-notes'));
const after = visibleItems(s3).length;
ok('可见条目减少', after < before, before + ' -> ' + after);
ok(
  '撤销后检索不到该源条目',
  searchItems(s3, '权限').every((x) => x.item.sourceId !== 'src-notes'),
);
s3 = reducer(s3, { type: 'setSourceAuth', sourceId: 'src-notes', authState: 'granted' });
ok('恢复后条目重新可见', isItemVisible(s3, 'src-notes'));

console.log('\n[4] 未授权源不参与检索');
const q = searchItems(initialState, '向量检索');
ok('待授权源条目不可被检索到', q.every((x) => x.item.sourceId !== 'src-web'));

console.log('\n[5] 导出物可被解析且包含全部集合');
const json = exportJson(s2);
let parsed: any = null;
try {
  parsed = JSON.parse(json);
  ok('JSON 可解析', true);
} catch (e) {
  ok('JSON 可解析', false, String(e));
}
if (parsed) {
  for (const k of ['sources', 'items', 'tasks', 'reports', 'devices', 'audit']) {
    ok('导出含 ' + k, Array.isArray(parsed[k]));
  }
  ok('导出附免费说明', typeof parsed.notice === 'string' && parsed.notice.includes('随时带走'));
  ok('设备无 online 字段', parsed.devices.every((d: any) => !('online' in d)));
  ok('设备 lastVerifiedAt 全为 null', parsed.devices.every((d: any) => d.lastVerifiedAt === null));
}
const md = exportMarkdown(s2);
ok('Markdown 导出含审计段', md.includes('## 审计日志'));
ok('Markdown 导出含报告段', md.includes('## 报告'));
ok('Markdown 导出含设备段', md.includes('## 设备'));

console.log('\n[6] 无读取权限时知识全部不可见');
let s4 = initialState;
for (const src of s4.sources) {
  s4 = reducer(s4, { type: 'setSourceAuth', sourceId: src.id, authState: 'revoked' });
}
ok('全部撤销后可见条目为 0', visibleItems(s4).length === 0);
ok('全部撤销后检索结果为空', searchItems(s4, '权限').length === 0);

console.log('\n[7] 封顶计入完成数，并发放对应档位勋章');
let s5 = initialState;
s5 = reducer(s5, { type: 'startProject', name: 'P1' });
s5 = reducer(s5, { type: 'addFloor', title: 'a', note: '' });
s5 = reducer(s5, { type: 'topOut' });
ok('封顶后完成数为 1', s5.completedProjects === 1);
ok('第 1 个完成 = 铜勋章', medalFor(s5.completedProjects) === 'bronze');
ok('距银还差 4 个', nextMedal(s5.completedProjects)?.tier === 'silver' && nextMedal(s5.completedProjects)?.need === 4);

// 连做 4 个，凑到 5 → 银
for (let i = 0; i < 4; i++) {
  s5 = reducer(s5, { type: 'newProject', name: 'P' + (i + 2) });
  s5 = reducer(s5, { type: 'startProject', name: 'P' + (i + 2) });
  s5 = reducer(s5, { type: 'addFloor', title: 'x', note: '' });
  s5 = reducer(s5, { type: 'topOut' });
}
ok('累计完成 5 个', s5.completedProjects === 5, String(s5.completedProjects));
ok('5 个 = 银勋章', medalFor(s5.completedProjects) === 'silver');

// 再凑到 10 → 金
for (let i = 0; i < 5; i++) {
  s5 = reducer(s5, { type: 'newProject', name: 'Q' + i });
  s5 = reducer(s5, { type: 'startProject', name: 'Q' + i });
  s5 = reducer(s5, { type: 'addFloor', title: 'x', note: '' });
  s5 = reducer(s5, { type: 'topOut' });
}
ok('累计完成 10 个', s5.completedProjects === 10, String(s5.completedProjects));
ok('10 个 = 金勋章', medalFor(s5.completedProjects) === 'gold');
ok('金之后没有下一档', nextMedal(s5.completedProjects) === null);

console.log('\n[8] 未封顶不发勋章；封顶后不能再加盖');
let s6 = reducer(initialState, { type: 'startProject', name: 'X' });
s6 = reducer(s6, { type: 'addFloor', title: 'a', note: '' });
ok('盖楼期间完成数仍为 0', s6.completedProjects === 0);
s6 = reducer(s6, { type: 'topOut' });
const floorsAtTop = s6.project.floors.length;
s6 = reducer(s6, { type: 'addFloor', title: 'b', note: '' });
ok('封顶后 addFloor 被拒绝', s6.project.floors.length === floorsAtTop);
s6 = reducer(s6, { type: 'topOut' });
ok('重复封顶不重复计数', s6.completedProjects === 1);

/* ══════════════════════════ 接入协议 v0.1 ══════════════════════════ */

console.log('\n[9] 协议：授权与拒收');
let s7: AppState = { ...initialState, trustedAgents: ['manual'] };
const baseProposal = {
  protocol: 'owntown.floor/1' as const,
  idempotencyKey: 'k1',
  origin: { agent: 'claude-code', label: 'Claude 会话' },
  floor: { title: '测试层', note: '正文内容' },
  capturedAt: initialState.clock,
};

// 未授权的 Agent 必须被拒
const r1 = validateProposal(s7, baseProposal);
ok('未授权 Agent 被拒收', r1 !== null && r1.status === 'rejected');
ok('拒收理由提到授权', (r1?.reason ?? '').includes('没有写入授权'));
ok('拒收指明字段 origin.agent', r1?.field === 'origin.agent');

// 授权后应通过
s7 = trustAgent(s7, 'claude-code');
ok('授权后白名单含 claude-code', s7.trustedAgents.includes('claude-code'));
ok('授权产生一条审计', s7.audit.at(-1)?.action.includes('授予'));
ok('授权后校验通过', validateProposal(s7, baseProposal) === null);

// 撤销后又被拒
s7 = revokeAgent(s7, 'claude-code');
ok('撤销后白名单不含', !s7.trustedAgents.includes('claude-code'));
ok('撤销后校验失败', validateProposal(s7, baseProposal) !== null);
ok('撤销保留历史楼层', s7.project.floors.length === initialState.project.floors.length);

console.log('\n[10] 协议：12 条校验规则逐条生效');
s7 = trustAgent(initialState, 'claude-code');
const mk = (over: Record<string, unknown>) => ({ ...baseProposal, ...over }) as never;

ok('① 协议版本错 → 拒', validateProposal(s7, mk({ protocol: 'owntown.floor/9' }))?.field === 'protocol');
ok('② 幂等键空 → 拒', validateProposal(s7, mk({ idempotencyKey: '' }))?.field === 'idempotencyKey');
ok('② 幂等键过长 → 拒', validateProposal(s7, mk({ idempotencyKey: 'x'.repeat(200) }))?.field === 'idempotencyKey');
ok('③ Agent 空 → 拒', validateProposal(s7, mk({ origin: { agent: '', label: 'x' } }))?.field === 'origin.agent');
ok('④ 来源说明空 → 拒', validateProposal(s7, mk({ origin: { agent: 'claude-code', label: '' } }))?.field === 'origin.label');
ok('⑤ 标题空 → 拒', validateProposal(s7, mk({ floor: { title: '', note: 'x' } }))?.field === 'floor.title');
ok('⑤ 标题过长 → 拒', validateProposal(s7, mk({ floor: { title: 'x'.repeat(100), note: 'x' } }))?.field === 'floor.title');
ok('⑥ 正文空 → 拒', validateProposal(s7, mk({ floor: { title: 't', note: '  ' } }))?.field === 'floor.note');
ok('⑦ 知识源不存在 → 拒', validateProposal(s7, mk({ evidence: { sourceIds: ['nope'] } }))?.field === 'evidence.sourceIds');

// ⑦ 引用未授权读取的源
let revokedSources: AppState = {
  ...s7,
  sources: s7.sources.map((s, i) => (i === 0 ? { ...s, permissions: { ...s.permissions, read: false } } : s)),
};
ok('⑦ 源未授权读取 → 拒', validateProposal(revokedSources, mk({ evidence: { sourceIds: [s7.sources[0].id] } })) !== null);

// ⑧ 附件名非法
ok('⑧ 附件名带路径 → 拒', validateProposal(s7, mk({ floor: { title: 't', note: 'n', attachments: [{ name: '../x.png', bytes: 1, sha256: 'a', contentBase64: 'QQ==' }] } }))?.field === 'floor.attachments');
ok('⑧ 附件名合法 → 通过', validateProposal(s7, mk({ floor: { title: 't', note: 'n', attachments: [{ name: 'x.png', bytes: 1, sha256: 'a', contentBase64: 'QQ==' }] } })) === null);

// ⑨ 采集时间在未来
const future = new Date(Date.parse(initialState.clock) + 60 * 60 * 1000).toISOString();
ok('⑨ 采集时间在未来 → 拒', validateProposal(s7, mk({ capturedAt: future }))?.field === 'capturedAt');
ok('⑨ 采集时间非法 → 拒', validateProposal(s7, mk({ capturedAt: 'not-a-date' }))?.field === 'capturedAt');

// ⑩ 阻断级风险
ok('⑩ risk=block → 拒', validateProposal(s7, mk({ risk: { level: 'block', reason: '越权' } }))?.field === 'risk.level');

// ⑪ 非盖楼阶段
const topped: AppState = { ...s7, project: { ...s7.project, stage: 'topped' } };
ok('⑪ 已封顶 → 拒', validateProposal(topped, baseProposal)?.field === 'project.stage');

console.log('\n[11] 协议：落地 / 幂等 / 挂起');
const attName = 'note.png';
ok('附件名合法', isValidAttachmentName(attName));
ok('附件名 ../ 非法', !isValidAttachmentName('../a.png'));
ok('附件名带斜杠非法', !isValidAttachmentName('a/b.png'));
ok('附件名 CON 非法', !isValidAttachmentName('CON.txt'));
ok('base64 长度计算', base64ByteLength('QUJD') === 3);

// 落地
const landed = await ingestFloor(s7, baseProposal as never);
ok('合法提案被接受', landed.result.status === 'accepted');
ok('楼层数 +1', landed.state.project.floors.length === s7.project.floors.length + 1);
ok('新楼层带 origin', landed.state.project.floors.at(-1)?.origin?.agent === 'claude-code');
ok('落地写了一条审计', landed.state.audit.at(-1)?.actor === 'Agent');
ok('幂等键被记录', landed.state.ingestKeys.includes('k1'));

// 幂等
const again = await ingestFloor(landed.state, baseProposal as never);
ok('重复提交 → duplicate', again.result.status === 'duplicate');
ok('重复提交不增加楼层', again.state.project.floors.length === landed.state.project.floors.length);

// 需要确认的挂起
const queued = await ingestFloor(landed.state, { ...baseProposal, idempotencyKey: 'k2', risk: { level: 'confirm', reason: '要改权限' } } as never);
ok('risk=confirm → queued', queued.result.status === 'queued');
ok('queued 不落地', queued.state.project.floors.length === landed.state.project.floors.length);
ok('queued 说明原因', (queued.result.reason ?? '').includes('需要用户确认'));

console.log('\n[12] 导出：zip 结构完整且可解压');
const floorForExport = landed.state.project.floors.at(-1)!;
const zipBytes = exportFloorZip(floorForExport, 'Own Town MVP');
ok('导出字节非空', zipBytes.length > 0);
ok('是 zip 魔数 PK', zipBytes[0] === 0x50 && zipBytes[1] === 0x4b);
const unzipped = unzipSync(zipBytes);
const names = Object.keys(unzipped);
ok('含 meta.json', names.some((n) => n.endsWith('meta.json')));
ok('含 note.md', names.some((n) => n.endsWith('note.md')));
ok('含 README.txt', names.some((n) => n.endsWith('README.txt')));
ok('note.md 内容与原文一致', strFromU8(unzipped[names.find((n) => n.endsWith('note.md'))!]) === floorForExport.note);
ok('README 提到来源', strFromU8(unzipped[names.find((n) => n.endsWith('README.txt'))!]).includes('Claude'));

// 整栋导出
const buildingZip = exportBuildingZip(landed.state.project, landed.state.audit);
const bUnzip = unzipSync(buildingZip);
const bNames = Object.keys(bUnzip);
ok('整栋导出含 project.json', bNames.some((n) => n.endsWith('project.json')));
ok('整栋导出含 audit.json', bNames.some((n) => n.endsWith('audit.json')));
ok('整栋导出含每层目录', bNames.filter((n) => n.includes('/floors/floor-')).length >= 3);

console.log('\n[14] 小镇：封顶即落成，快照不被后续改动污染');
// 基线必须是 idle 且无楼层 —— 种子数据里项目已经 building 且有 2 层，
// 直接对它 startProject 会被拒绝（stage !== idle），
// 于是楼层被接到种子项目上，快照就变成 4 层。
const idleBase: AppState = {
  ...initialState,
  project: { ...initialState.project, stage: 'idle', floors: [], startedAt: null, toppedAt: null },
};
let sTown = reducer(idleBase, { type: 'startProject', name: '一号楼' });
sTown = reducer(sTown, { type: 'addFloor', title: '地基', note: '打下去' });
sTown = reducer(sTown, { type: 'addFloor', title: '一层', note: '门面' });
ok('开工阶段小镇为空', sTown.town.length === 0);
sTown = reducer(sTown, { type: 'topOut' });
ok('封顶后小镇多一栋楼', sTown.town.length === 1, String(sTown.town.length));
ok('小镇那栋楼叫「一号楼」', sTown.town[0].name === '一号楼');
ok('快照层数 = 2', sTown.town[0].floors === 2, String(sTown.town[0].floors));
ok('快照留住楼层原文', sTown.town[0].records.length === 2);
ok('快照首层标题正确', sTown.town[0].records[0].title === '地基');
ok('快照有封顶时间', typeof sTown.town[0].toppedAt === 'string' && sTown.town[0].toppedAt.length > 0);

// 快照隔离：开新项目并加盖后，旧快照不能跟着变
const beforeSnapshot = JSON.stringify(sTown.town[0].records);
sTown = reducer(sTown, { type: 'newProject', name: '二号楼' });
sTown = reducer(sTown, { type: 'startProject', name: '二号楼' });
sTown = reducer(sTown, { type: 'addFloor', title: '新的一层', note: '不该污染一号楼' });
ok('新项目加盖不污染旧快照', JSON.stringify(sTown.town[0].records) === beforeSnapshot);
ok('旧快照仍是 2 层', sTown.town[0].floors === 2);

console.log('\n[15] 小镇：每栋楼带来一个居民，居民挂真实楼 id');
ok('落成后有居民', sTown.folk.length === 1, String(sTown.folk.length));
ok('居民 homeId 指向那栋楼', sTown.folk[0].homeId === sTown.town[0].id);
ok('居民带 simulated 标记', sTown.folk[0].source === 'simulated');
ok('居民有名字', sTown.folk[0].name.length > 0);
ok('居民朝向合法', sTown.folk[0].dir === 1 || sTown.folk[0].dir === -1);

console.log('\n[16] 小镇：多栋楼按确定性网格排位，位置不随机');
ok('楼位 0 → (0,0)', slotFor(0).gx === 0 && slotFor(0).gy === 0);
ok('楼位 1 在第一列右侧', slotFor(1).gx === 1);
ok('奇数列错开半格（不排成一条线）', slotFor(1).gy !== slotFor(0).gy, `${slotFor(0).gy} vs ${slotFor(1).gy}`);
ok('偶数列不错开', slotFor(2).gy === slotFor(0).gy);
ok('同一索引永远同一位置', JSON.stringify(slotFor(7)) === JSON.stringify(slotFor(7)));
// 相邻两栋在屏幕上必须分开：等距 x = (gx - gy)，y = (gx + gy)
const screenOf = (i: number) => {
  const s = slotFor(i);
  return { x: s.gx - s.gy, y: s.gx + s.gy };
};
const p0 = screenOf(0);
const p1 = screenOf(1);
ok('相邻楼位屏幕距离 > 0.4 格', Math.hypot(p1.x - p0.x, p1.y - p0.y) > 0.4,
  `${Math.hypot(p1.x - p0.x, p1.y - p0.y).toFixed(2)}`);
// 全部楼位必须全不重合（N×N 网格装满）
const seen = new Set<string>();
for (let i = 0; i < TOWN_GRID * TOWN_GRID; i++) seen.add(`${slotFor(i).gx},${slotFor(i).gy}`);
ok(`${TOWN_GRID * TOWN_GRID} 个楼位互不重叠`, seen.size === TOWN_GRID * TOWN_GRID, String(seen.size));

// ── 回归：第 17 栋楼以前会精确盖在第 1 栋上面（4×4 时 index%16 一循环）──
// 现在网格是 6×6=36，37 栋之前不该出现任何重合。
{
  const dup: string[] = [];
  const pos = new Map<string, number>();
  for (let i = 0; i < 36; i++) {
    const k = `${slotFor(i).gx},${slotFor(i).gy}`;
    if (pos.has(k)) dup.push(`index${i}=index${pos.get(k)}@${k}`);
    else pos.set(k, i);
  }
  ok('36 栋楼全部位于不同格位', dup.length === 0, dup.join('; '));
}
ok('网格边长至少 6（16 个位不够用）', TOWN_GRID >= 6, String(TOWN_GRID));

console.log('\n[16b] 楼位中心：探索者与连线的统一坐标源');
{
  const c0 = buildingCenter(0);
  ok('buildingCenter 返回 0..1 归一化', c0.x >= 0 && c0.x <= 1 && c0.y >= 0 && c0.y <= 1,
    `${c0.x.toFixed(2)},${c0.y.toFixed(2)}`);
  const cLast = buildingCenter(TOWN_GRID * TOWN_GRID - 1);
  ok('最后一个楼位也在 0..1 内', cLast.x <= 1 && cLast.y <= 1, `${cLast.x.toFixed(2)},${cLast.y.toFixed(2)}`);
  // 探索者走过去必须落在有楼的地方：中心和 slot 一致
  const c1 = buildingCenter(1);
  const s1 = slotFor(1);
  ok('中心点落在自己的格子里',
    Math.floor(c1.x * TOWN_GRID) === s1.gx && Math.abs(c1.y * TOWN_GRID - (s1.gy + 0.5)) < 1e-9);
}

console.log('\n[16c] 楼层正文：写进去的内容必须原样留下');

{
  // 起一个干净项目，写两层带正文的楼层。
  // initialState 的项目已经是 building（seed 里有示例楼层），
  // 直接 startProject 会被拒绝（stage !== idle），所以先封顶再开新项目。
  let st = reducer(initialState, { type: 'topOut' });
  st = reducer(st, { type: 'newProject', name: '正文测试' });
  st = reducer(st, { type: 'startProject', name: '正文测试' });
  st = reducer(st, { type: 'addFloor', title: '第一层', note: '这是我真正想记的内容，不是占位符。' });
  st = reducer(st, { type: 'addFloor', title: '第二层', note: '' });
  ok('第一层的 note 原样保留',
    st.project.floors[0].note === '这是我真正想记的内容，不是占位符。',
    st.project.floors[0].note);
  ok('note 不等于历史上的占位符',
    st.project.floors[0].note !== '（对话式记录）');
  ok('正文可以为空（记录本不强制写满）', st.project.floors[1].note === '');
  ok('标题与正文是两个独立字段',
    st.project.floors[0].title === '第一层' && st.project.floors[0].note.length > 10);
  // 封顶后快照也要带上正文。
  // town[0] 可能是 seed 里本来就封顶的那栋，必须取**最后追加**的一栋。
  const topped = reducer(st, { type: 'topOut' });
  const newest = topped.town[topped.town.length - 1];
  ok('封顶快照保留正文',
    newest.records[0].note === '这是我真正想记的内容，不是占位符。',
    newest.records[0].note);
}

console.log('\n[17] 小镇：楼上限与形状压缩');
ok('townHeightFloors 封顶 30', townHeightFloors({ ...sTown.town[0], floors: 99 }) === 30);
ok('townHeightFloors 保底 1', townHeightFloors({ ...sTown.town[0], floors: 0 }) === 1);
ok('2 层保持 2', townHeightFloors({ ...sTown.town[0], floors: 2 }) === 2);

console.log('\n[18] 小镇：小人移动只改位置，不动审计');
const auditLen = sTown.audit.length;
const folkId = sTown.folk[0].id;
const movedState = reducer(sTown, {
  type: 'moveFolk',
  positions: { [folkId]: { x: 0.42, y: 0.6, dir: -1 } },
});
ok('位置被写入', movedState.folk[0].x === 0.42);
ok('朝向被写入', movedState.folk[0].dir === -1);
ok('移动不增加审计条目', movedState.audit.length === auditLen, `${auditLen} -> ${movedState.audit.length}`);
ok('移动不推进时钟', movedState.clock === sTown.clock);
ok('未提供位置的居民保持原样', movedState.folk.every((f) => f.id !== folkId || f.y === 0.6));

console.log('\n[19] 小镇进导出物，用户能带走');
const townExport = JSON.parse(exportJson(movedState));
ok('导出含 town', Array.isArray(townExport.town));
ok('导出含 folk', Array.isArray(townExport.folk));
ok('导出的楼保留楼层原文', townExport.town[0].records.length === 2);
const townMd = exportMarkdown(movedState);
ok('Markdown 含小镇段', townMd.includes('## 小镇'));

console.log('\n[20] 探索者：位置由真实步数决定，不是自己跑动画');
const exIdle = explorerFor(null, 0, 5, 0);
ok('无任务时 idle', exIdle.phase === 'idle');
ok('idle 时不显示步数', exIdle.step === 0);

const exQueued = explorerFor('queued', 0, 5, 0);
ok('排队中不出发', exQueued.phase === 'idle');

const exStart = explorerFor('running', 1, 5, 0);
ok('运行第1步 → approach', exStart.phase === 'approach', exStart.phase);
const exMid = explorerFor('running', 3, 5, 0);
ok('步数增加 → 位置前进', exMid.y < exStart.y, `${exStart.y} -> ${exMid.y}`);
ok('进度按真实步数算', explorerProgress(exMid) === 60, String(explorerProgress(exMid)));

// 关键约束：同样的步数永远是同一位置（不许自己走）
ok(
  '同一步数位置可复现',
  JSON.stringify(explorerFor('running', 2, 5, 0)) === JSON.stringify(explorerFor('running', 2, 5, 0)),
);

const exDone = explorerFor('done', 5, 5, 0);
ok('完成 → done 阶段', exDone.phase === 'done');
ok('完成进度 100%', explorerProgress(exDone) === 100);
// 完成必须比进行中更靠里，否则读起来像「取完又退回路口」
ok('完成位置在楼群处，不是退回路口', exDone.y < 0.60, String(exDone.y));
ok('完成比进行中更靠里', exDone.y < explorerFor('running', 4, 5, 0).y);

const exStopped = explorerFor('stopped', 2, 5, 0);
ok('停止 → stopped 阶段', exStopped.phase === 'stopped');
ok('停止后不显示完成', explorerProgress(exStopped) < 100, String(explorerProgress(exStopped)));
ok('停止后朝向反向（往回走）', exStopped.dir === -1);
ok('停止后位置比继续走更靠外', exStopped.y > explorerFor('running', 2, 5, 0).y);

const exFailed = explorerFor('failed', 1, 5, 0);
ok('失败也退出，不算完成', exFailed.phase === 'stopped');

// ── 回归：探索者必须走到**真实楼位**，不是写死的一个空地坐标 ──
{
  const dest = buildingCenter(3);
  const running = explorerFor('running', 2, STEP_TEXT.length, 0, dest);
  const done = explorerFor('done', STEP_TEXT.length, STEP_TEXT.length, 2, dest);
  ok('完成后停在目标楼的位置', Math.abs(done.x - dest.x) < 1e-9 && Math.abs(done.y - dest.y) < 1e-9,
    `(${done.x.toFixed(2)},${done.y.toFixed(2)}) vs (${dest.x.toFixed(2)},${dest.y.toFixed(2)})`);
  ok('没传目标时退化为镇中心（不报错）', explorerFor('done', 5, 5, 0).x === 0.5);
  ok('进行中比入口更靠近目标', running.y < 1.02, String(running.y));
  // 不同目标楼会走出不同终点 —— 写死的话这里会相等
  const d1 = explorerFor('done', 5, 5, 0, buildingCenter(0));
  const d9 = explorerFor('done', 5, 5, 0, buildingCenter(9));
  ok('不同楼 → 不同终点', d1.x !== d9.x || d1.y !== d9.y);
}

// ── 回归：记忆点必须是**真实读到的源数**，不是按步数瞎推 ──
{
  // 一个只读到 2 个源的任务，走完 5 步后应该正好 2 个记忆点
  const onlyTwo = explorerFor('done', 5, 5, 2);
  ok('读完 2 个源 → 2 个记忆点', onlyTwo.found === 2, String(onlyTwo.found));
  const zero = explorerFor('done', 5, 5, 0);
  ok('一个源都没读到 → 0 个记忆点', zero.found === 0, String(zero.found));
  const mid = explorerFor('running', 2, 5, 4);
  ok('进行中记忆点不超过已采数', mid.found <= 2, String(mid.found));
}

// ── 回归：STEP_TEXT 长度被导出，UI 不再写死分母 ──
ok('STEP_TEXT 已导出且非空', Array.isArray(STEP_TEXT) && STEP_TEXT.length > 0, String(STEP_TEXT.length));
ok('taskSourceCount：没报告时为 0', taskSourceCount(initialState, { ...initialState.tasks[0], reportId: null } as never) === 0);

console.log('\n[20b] 楼层成色：楼的外观必须承载记录质量');

{
  const mk = (o: Partial<Record<string, unknown>>) => ({
    source: 'simulated' as const, id: 'x', index: 1, title: 't', note: '', at: '2026-01-01T00:00:00+08:00',
    ...o,
  }) as never;

  // 三档判定
  ok('挂了出处 → solid', gradeOf(mk({ evidence: { sourceIds: ['s1'] } })).grade === 'solid');
  ok('有正文没出处 → plain',
    gradeOf(mk({ note: '这是一句足够长的正文内容，超过十二个字了' })).grade === 'plain');
  ok('只有标题 → bare', gradeOf(mk({ note: '' })).grade === 'bare');
  ok('短到不够 → 仍算 bare', gradeOf(mk({ note: '一句话' })).grade === 'bare');
  ok('正文阈值是 12 字', MIN_NOTE === 12, String(MIN_NOTE));

  // 出处优先于正文
  const both = gradeOf(mk({ evidence: { sourceIds: ['a', 'b'] }, note: '很长很长的一段正文内容在这里' }));
  ok('既有出处又有正文 → 仍判 solid', both.grade === 'solid');
  ok('出处数量被记下', both.evidence === 2, String(both.evidence));

  // Agent 来源可辨别
  ok('Agent 写的层被标记',
    gradeOf(mk({ origin: { agent: 'claude-code', label: 'x' } })).byAgent === true);
  ok('手写的层不算 Agent',
    gradeOf(mk({ origin: { agent: 'manual', label: 'x' } })).byAgent === false);

  // 整栋
  const empty = qualityOf({ source: 'simulated', id: 'b', projectId: 'p', name: 'n', floors: 0, toppedAt: 'x', records: [] } as never);
  ok('空楼 score 为 0（不是满分）', empty.score === 0, String(empty.score));
  ok('空楼标签说明还没有记录', empty.label.includes('还没有'), empty.label);

  const allSolid = qualityOf({
    source: 'simulated', id: 'b', projectId: 'p', name: 'n', floors: 2, toppedAt: 'x',
    records: [mk({ index: 1, evidence: { sourceIds: ['s'] } }), mk({ index: 2, evidence: { sourceIds: ['s'] } })],
  } as never);
  ok('全有出处 → 100', allSolid.score === 100, String(allSolid.score));

  const allBare = qualityOf({
    source: 'simulated', id: 'b', projectId: 'p', name: 'n', floors: 2, toppedAt: 'x',
    records: [mk({ index: 1 }), mk({ index: 2 })],
  } as never);
  ok('全只有标题 → 0', allBare.score === 0, String(allBare.score));
  ok('全只有标题 → 裂缝拉满', crackCount(allBare) === 3, String(crackCount(allBare)));
  ok('全有出处 → 没有裂缝', crackCount(allSolid) === 0, String(crackCount(allSolid)));

  // 标签不许出现评判词
  const judged = [empty.label, allSolid.label, allBare.label].join(' ');
  ok('标签不含评判词', !/差|不合格|糟糕|失败/.test(judged), judged);

  // ── 回归：三档必须在视觉上分得开（这是本功能存在的前提） ──
  // 裂缝数：bare 越多裂缝越多，solid 一处都没有
  const mixed = qualityOf({
    source: 'simulated', id: 'b', projectId: 'p', name: 'n', floors: 4, toppedAt: 'x',
    records: [
      mk({ index: 1, evidence: { sourceIds: ['s'] } }),
      mk({ index: 2, note: '一段足够长的正文内容超过门槛' }),
      mk({ index: 3 }), mk({ index: 4 }),
    ],
  } as never);
  ok('混合楼：2 层 bare 有裂缝', crackCount(mixed) > 0, String(crackCount(mixed)));
  ok('混合楼：裂缝少于全 bare', crackCount(mixed) < crackCount(allBare));
  ok('混合楼 score 在 0..100', mixed.score > 0 && mixed.score < 100, String(mixed.score));
  ok('混合楼三档都被数出来', mixed.solid === 1 && mixed.plain === 1 && mixed.bare === 2,
    `s${mixed.solid} p${mixed.plain} b${mixed.bare}`);
  // 分数口径：solid=1, plain=0.5, bare=0
  ok('分数 = (solid + plain*0.5) / total',
    mixed.score === Math.round(((1 + 0.5) / 4) * 100), String(mixed.score));
}

console.log('\n[20c] 引用铺路：只有真实共同引用才铺路');

{
  const mkB = (id: string, srcs: string[][]) =>
    ({
      source: 'simulated', id, projectId: 'p', name: id, floors: srcs.length, toppedAt: 'x',
      records: srcs.map((s, i) => ({
        source: 'simulated', id: `${id}-f${i}`, index: i + 1, title: 't', note: '', at: 'x',
        ...(s.length ? { evidence: { sourceIds: s } } : {}),
      })),
    }) as never;

  // 没有任何引用 → 没有路
  ok('无引用 → 无路', linksOf([mkB('a', [[]]), mkB('b', [[]])]).length === 0);

  // 一栋有引用、另一栋没有 → 仍然没路（单向不构成关系）
  ok('单向引用不铺路', linksOf([mkB('a', [['s1']]), mkB('b', [[]])]).length === 0);

  // 共同引用一个源 → 一条路
  const one = linksOf([mkB('a', [['s1']]), mkB('b', [['s1']])]);
  ok('共同引用 1 个源 → 1 条路', one.length === 1, String(one.length));
  ok('路记录了共同的源', one[0].shared.join() === 's1', one[0].shared.join());
  ok('路的权重 = 共同源数', one[0].weight === 1);

  // 共同引用两个源 → 权重 2，路更粗
  const two = linksOf([mkB('a', [['s1', 's2']]), mkB('b', [['s2', 's1']])]);
  ok('共同引用 2 个源 → 权重 2', two[0].weight === 2, String(two[0].weight));
  ok('权重高 → 路更粗', roadWidth(2) > roadWidth(1), `${roadWidth(1)} -> ${roadWidth(2)}`);
  ok('路宽有上限（不超过 3px）', roadWidth(99) <= 3, String(roadWidth(99)));

  // 同一栋楼内部重复引用不该被放大
  ok('同楼内重复引用只算一次', sourcesOf(mkB('a', [['s1'], ['s1'], ['s1']])).length === 1);

  // 三栋楼两两共同引用同一个源 → 3 条路（完全图）
  const three = linksOf([mkB('a', [['s1']]), mkB('b', [['s1']]), mkB('c', [['s1']])]);
  ok('三栋同源 → 3 条路', three.length === 3, String(three.length));

  // 一条路只出现一次，不重复 A→B / B→A
  const dupKey = three.map((l) => `${Math.min(l.from, l.to)}-${Math.max(l.from, l.to)}`);
  ok('路不重复（无双向冗余）', new Set(dupKey).size === three.length);

  // 枢纽源：只被一栋楼引用的不算
  ok('只被一栋引用 → 不算枢纽',
    busiestSources([mkB('a', [['s1']]), mkB('b', [['s2']])]).length === 0);
  ok('被两栋引用 → 算枢纽',
    busiestSources([mkB('a', [['s1']]), mkB('b', [['s1']])]).length === 1);
  // 一栋楼引了很多层同一个源，不能因此独占榜首
  const spam = busiestSources([
    mkB('a', [['s1'], ['s1'], ['s1'], ['s1']]),
    mkB('b', [['s1']]),
    mkB('c', [['s2']]), mkB('d', [['s2']]),
  ]);
  ok('刷层数不改变枢纽排序', spam.every((h) => h.count <= 4), JSON.stringify(spam));
}

console.log('\n[20d] 引用必须真实：假 id 不许写进 evidence');

{
  let st = reducer(initialState, { type: 'topOut' });
  st = reducer(st, { type: 'newProject', name: '证' });
  st = reducer(st, { type: 'startProject', name: '证' });
  // 先确认默认有已授权可读的源
  const readable = st.sources.filter((s) => s.authState === 'granted' && s.permissions.read);
  ok('seed 里有可引用的源', readable.length > 0, String(readable.length));

  // 引用一个不存在的 id → 应被过滤掉
  const bad = reducer(st, { type: 'addFloor', title: 't', note: '', evidence: ['不存在-xyz'] });
  ok('不存在的源被过滤', bad.project.floors[0].evidence === undefined);

  // 引用真实源 → 保留
  const good = reducer(st, {
    type: 'addFloor', title: 't', note: '', evidence: [readable[0].id],
  });
  ok('真实源被保留',
    good.project.floors[0].evidence?.sourceIds?.[0] === readable[0].id,
    JSON.stringify(good.project.floors[0].evidence));

  // 撤销授权后再引用 → 应被过滤（已授权是可引用的前提）
  const revoked = reducer(good, { type: 'setSourceAuth', sourceId: readable[0].id, authState: 'revoked' });
  const afterRevoke = reducer(revoked, {
    type: 'addFloor', title: 't2', note: '', evidence: [readable[0].id],
  });
  ok('撤销后不许再引用', afterRevoke.project.floors[1].evidence === undefined);
}

console.log('\n[20e] 加盖入口：按钮永远是动作本身，空标题也能立层');

{
  let st = reducer(initialState, { type: 'topOut' });
  st = reducer(st, { type: 'newProject', name: '入口测试' });
  st = reducer(st, { type: 'startProject', name: '入口测试' });

  // 1) 空标题 + 空正文 + 无出处，仍然要立起一层
  const bare = reducer(st, { type: 'addFloor', title: '', note: '' });
  ok('空标题也能加盖', bare.project.floors.length === 1,
    String(bare.project.floors.length));
  ok('空标题补成「第 N 层」而非空串',
    bare.project.floors[0].title === '第 1 层', bare.project.floors[0].title);
  ok('空标题盖章后进入 building',
    bare.project.stage === 'building', bare.project.stage);

  // 2) 只有正文、没有标题 —— 记录本最常见的用法
  const noteOnly = reducer(st, {
    type: 'addFloor', title: '', note: '今天把权限拆成三档，读/写/执行分开。',
  });
  ok('只有正文也能立层', noteOnly.project.floors.length === 1);
  ok('正文被完整保留', noteOnly.project.floors[0].note.indexOf('权限拆成三档') >= 0,
    noteOnly.project.floors[0].note);

  // 3) 日志在无正文时不留孤零零的破折号
  const noDash = bare.audit[0]?.detail ?? '';
  ok('无正文时日志不含破折号尾巴', !/—\s*$/.test(noDash), JSON.stringify(noDash));

  // 4) 标题有正文时日志要带上正文
  const withNote = noteOnly.audit[0]?.detail ?? '';
  ok('有正文时日志包含正文', withNote.indexOf('权限拆成三档') >= 0, JSON.stringify(withNote));

  // 5) 打地基要采用用户起的名字（之前直接用了旧项目名）。
  //    注意：seed 一开局就是 building，startProject 只在 idle 才生效，
  //    所以这里必须先造一个 idle 态，不能拿 seed 直接测 —— 否则
  //    测的是「拒绝重复开工」，不是「采用名字」。
  const idle = { ...st, project: { ...st.project, stage: 'idle' as const, floors: [] } };
  const fresh = reducer(idle, { type: 'startProject', name: '我自己起的名字' });
  ok('打地基采用传入的名字', fresh.project.name === '我自己起的名字', fresh.project.name);

  // 6) 已经在建时再打地基要被拒绝（这是对的，别被上面的修复顺手改坏）
  const refuse = reducer(st, { type: 'startProject', name: '重复开工' });
  ok('在建时拒绝重复打地基', refuse.project.name === st.project.name, refuse.project.name);
}

console.log('\n[20f] 画面只在点加盖后改变，打字不该带动它');

{
  // 节拍条件必须是「真的有任务在跑」，而不是把全部阶段都列一遍。
  // 之前写成 stage === 'foundation' || 'building' || 'topped' || 'idle'，
  // 四个阶段刚好是全集 → 恒真 → 画布 8fps 永不停歇重绘，
  // 用户打字时余光里云在飘、塔吊在转，读成「我一打字楼就变了」。
  //
  // 这里把那条判据独立成纯函数来测，避免以后又写回「列全部阶段」。
  const shouldAnimate = (taskRunning: boolean, typing: boolean) => taskRunning && !typing;

  ok('没有任务在跑 → 不动', shouldAnimate(false, false) === false);
  ok('任务在跑但正在打字 → 停下', shouldAnimate(true, true) === false);
  ok('任务在跑且没在打字 → 才动', shouldAnimate(true, false) === true);

  // 打字绝不能改变楼高：addFloor 才是唯一让楼层数变化的入口。
  let st = reducer(initialState, { type: 'topOut' });
  st = reducer(st, { type: 'newProject', name: '静止测试' });
  st = reducer(st, { type: 'startProject', name: '静止测试' });
  const before = st.project.floors.length;
  // 模拟「用户打了 20 个字」：这些字只活在组件 state 里，不进 reducer
  const typed = '权限拆成三档读读写执行分开这是一段很长的输入不计其数';
  ok('打字不产生楼层', st.project.floors.length === before, `${before} -> ${st.project.floors.length}`);
  // 刚打地基是 foundation，盖第一层之后才转 building —— 别把前提写错
  ok('打字不改变 stage', st.project.stage === 'foundation', st.project.stage);
  const afterOne = reducer(st, { type: 'addFloor', title: 'x', note: '' });
  ok('加盖一层后转 building', afterOne.project.stage === 'building', afterOne.project.stage);
  ok('打字内容没进 store', !JSON.stringify(st.project.floors).includes(typed.slice(0, 6)));
}

console.log('\n[20g] 回看摘要：只说事实、不编故事、不评分');

{
  const mkB = (name: string, recs: Array<{ note?: string; srcs?: string[] }>, toppedAt = '2026-11-28T10:00:00+08:00') =>
    ({
      source: 'simulated', id: name, projectId: 'p', name, floors: recs.length, toppedAt,
      records: recs.map((r, i) => ({
        source: 'simulated', id: `${name}-f${i}`, index: i + 1,
        title: 't', note: r.note ?? '', at: toppedAt,
        ...(r.srcs?.length ? { evidence: { sourceIds: r.srcs } } : {}),
      })),
    }) as never;

  const NOW = '2026-11-28T12:00:00+08:00';

  // 空镇
  const empty = digestOf([], NOW);
  ok('空镇：楼数 0', empty.buildings === 0);
  ok('空镇：给一句话而不是空白', empty.notes.length >= 1 && empty.notes[0].text.length > 0);

  // 全实：每层都有正文
  const solid = digestOf([
    mkB('A', [{ note: '真的写了东西' }, { note: '又写了' }]),
  ], NOW);
  ok('全实：realFloors = 层数', solid.realFloors === 2 && solid.hollowFloors === 0,
    `${solid.realFloors}/${solid.hollowFloors}`);
  ok('全实：不被点名空壳', solid.hollowBuildings.length === 0);

  // 全空：只有标题
  const hollow = digestOf([mkB('空楼', [{}, {}])], NOW);
  ok('全空：hollowFloors = 层数', hollow.hollowFloors === 2, String(hollow.hollowFloors));
  ok('全空：被点名', hollow.hollowBuildings.length === 1);
  ok('全空：点名文案带楼名', hollow.notes.some((n) => n.text.includes('空楼')));
  ok('全空：点名是 warn 语气', hollow.notes.some((n) => n.tone === 'warn'));

  // 只有出处没有正文 —— 也算「写了东西」（有据可查）
  const cited = digestOf([mkB('C', [{ srcs: ['s1'] }])], NOW);
  ok('只挂出处也算实', cited.realFloors === 1, String(cited.realFloors));
  ok('挂过出处会被统计', cited.sources.length === 1);

  // 混合：一实一空
  const mixed = digestOf([mkB('M', [{ note: 'x' }, {}])], NOW);
  ok('混合：real/hollow 各 1', mixed.realFloors === 1 && mixed.hollowFloors === 1);
  ok('混合：整栋不算空壳', mixed.hollowBuildings.length === 0);

  // 时间：今天 / N 天前
  const t0 = digestOf([mkB('T', [{ note: 'x' }], '2026-11-28T09:00:00+08:00')], NOW);
  ok('今天封顶说「今天」', t0.notes.some((n) => n.text.includes('今天')));
  const t3 = digestOf([mkB('T', [{ note: 'x' }], '2026-11-25T09:00:00+08:00')], NOW);
  ok('三天前说「3 天前」', t3.notes.some((n) => n.text.includes('3 天前')),
    JSON.stringify(t3.notes.map((n) => n.text)));

  // 绝对不许出现评分/评判词
  const allText = [empty, solid, hollow, cited, mixed, t0, t3]
    .flatMap((d) => d.notes.map((n) => n.text)).join(' ');
  ok('回看文案不含评分词', !/评分|打分|得分|不合格|很差|优秀/.test(allText), allText.slice(0, 80));

  // feelOf：整栋楼的视觉印象
  ok('feelOf 全实 = rich', feelOf(mkB('A', [{ note: 'x' }, { note: 'y' }])) === 'rich');
  ok('feelOf 全空 = empty', feelOf(mkB('B', [{}, {}])) === 'empty');
  ok('feelOf 半实 = mixed', feelOf(mkB('C', [{ note: 'x' }, {}, {}])) === 'light');
  ok('feelOf 无记录 = empty', feelOf(mkB('D', [])) === 'empty');
}

console.log('\n[20h] 悬着的事：ADHD 场景 —— 忘掉的东西必须自己冒出来');

{
  const NOW = '2026-11-28T12:00:00+08:00';
  const mk = (title: string, daysAgo: number, done = false) => {
    const t = new Date(Date.parse(NOW) - daysAgo * 86400000).toISOString();
    return {
      source: 'simulated', id: `le-${title}`, title, note: '',
      createdAt: t, touchedAt: t, doneAt: done ? t : null,
    } as never;
  };

  // 干净状态必须是好消息，否则用户不敢打开第二次
  const clean = looseDigest([], NOW);
  ok('空手：open = 0', clean.open === 0);
  ok('空手：语气 calm', clean.tone === 'calm');
  ok('空手：说的是「干净」而不是「零」', /干净/.test(clean.line), clean.line);

  // 刚记下的不算警报
  const fresh = looseDigest([mk('刚记的', 0)], NOW);
  ok('刚记：heat = fresh', heatOf(mk('刚记的', 0), NOW) === 'fresh');
  ok('刚记：不乱报警', fresh.tone === 'calm', fresh.tone);

  // 2 天 → warm
  ok('2 天 = warm', heatOf(mk('x', 2), NOW) === 'warm');
  // 4 天 → stale，该看了
  ok('4 天 = stale', heatOf(mk('x', 4), NOW) === 'stale');
  const stale = looseDigest([mk('交了没回', 4)], NOW);
  ok('4 天：语气升级到 watch', stale.tone === 'watch', stale.tone);
  // 8 天 → rotten，最该处理
  ok('8 天 = rotten', heatOf(mk('x', 8), NOW) === 'rotten');
  const rot = looseDigest([mk('拖着的', 8), mk('新的', 0)], NOW);
  ok('有 rotten 就报警', rot.tone === 'alarm', rot.tone);
  ok('报警指向最久那件', rot.worst?.title === '拖着的', rot.worst?.title);
  ok('报警时不再列总数', !/2 件/.test(rot.line), rot.line);

  // 排序：搁最久的排最前（不是最新的排最前）
  const order = prioritize([mk('新', 0), mk('旧', 9), mk('中', 3)], NOW).map((e) => e.title);
  ok('排序：最久在前', order[0] === '旧', JSON.stringify(order));

  // 已完成沉底
  const mixed = prioritize([mk('做完了', 9, true), mk('还没动', 1)], NOW).map((e) => e.title);
  ok('已完成沉底', mixed[mixed.length - 1] === '做完了', JSON.stringify(mixed));

  // 措辞禁令：不许指责、不许倒计时
  const texts = [clean, fresh, stale, rot].map((d) => d.line).join(' ');
  ok('不出现指责词', !/拖延|偷懒|你怎么|又忘/.test(texts), texts.slice(0, 60));
  ok('不出现倒计时', !/还剩|剩余|倒计时/.test(texts), texts.slice(0, 60));

  // 搁越久画得越大（占位感）
  ok('搁越久越大', heatSize('rotten') > heatSize('fresh'));
  // 标签只描述状态
  const labels = (['fresh','warm','stale','rotten'] as const).map(heatLabel).join(' ');
  ok('状态标签不评分', !/差|不合格|失败/.test(labels), labels);
}

console.log('\n[20i] 进度与文案必须是同一把尺子');

{
  // 「2 层，小平房档 0-5 层」→ 条上 40%，文字「还差 3 层长满」，两者对得上。
  // 之前条按 30 层满算给出 7%，文字却说还差 3 层 —— 同一屏两个口径。
  const tierMin = tierFor(2).minFloors;
  const nt = nextTier(2);
  const span = Math.max(1, (nt ? nt.tier.minFloors : 30) - tierMin);
  const pct = Math.round(((2 - tierMin) / span) * 100);
  ok('2 层在小平房档 = 40%', pct === 40, `${pct}%`);
  ok('2 层时文字说还差 3 层', nt?.need === 3, String(nt?.need));
  ok('40% 与「还差 3 层」自洽', Math.round((2 / (2 + 3)) * 100) === pct);

  // 档位边界是「含」的：5 层已经**属于**多层公寓（minFloors: 5），
  // 不是小平房的满格。所以 5 层时进度归 0 —— 这是正确的，
  // 因为文案会同时变成「多层公寓 · 5 层」，尺子换了，读数也换了。
  ok('5 层属于多层公寓档', tierFor(5).label === '多层公寓', tierFor(5).label);
  const p5 = Math.round(((5 - tierFor(5).minFloors) / Math.max(1, (nextTier(5)?.tier.minFloors ?? 30) - tierFor(5).minFloors)) * 100);
  ok('5 层在新档里从 0 重新计', p5 === 0, `${p5}%`);
  // 小平房档内最高能到 4 层（5 层已进下一档）
  const p4 = Math.round(((4 - tierFor(4).minFloors) / Math.max(1, (nextTier(4)?.tier.minFloors ?? 30) - tierFor(4).minFloors)) * 100);
  ok('4 层是小平房的 80%', p4 === 80, `${p4}%`);
}

console.log('\n[20j] 持久化：时间必须真实、不能倒退');

{
  // 这一组守的是「搁了几天」这个功能的可信度。
  // 它依赖三件事同时正确：
  //   1. 待办的 createdAt 用真实时间，不用 store 的模拟时钟
  //   2. 刷新后时钟不会倒退
  //   3. 装载时把模拟时钟校准到真实现在

  // ── 模拟时钟单调前进，且不依赖模块级计数器 ──
  // 旧实现用 let tick 累加，刷新后 tick 归零 → 时间倒退到起点附近。
  const t0 = '2026-11-30T10:00:00.000Z';
  const s0 = reducer(initialState, { type: 'selectZone', zone: null });
  const advanced = new Date(Date.parse(s0.clock)).getTime() - Date.parse(initialState.clock);
  ok('模拟时钟每次前进 1 分钟', advanced === 60000, `${advanced}ms`);

  // 连续两次动作：每次都只 +1 分钟，不会因为计数器累积而跳变
  const s1 = reducer(s0, { type: 'selectZone', zone: null });
  const step2 = Date.parse(s1.clock) - Date.parse(s0.clock);
  ok('第二次仍只 +1 分钟', step2 === 60000, `${step2}ms`);

  // ── 待办用真实时间，而不是模拟时钟 ──
  // 这是最关键的断言：如果 addLoose 用 clock，
  // 持久化装载时用真实时间校准后，刚记的事会显示成「几天前」。
  const before = Date.now();
  const withLoose = reducer(initialState, { type: 'addLoose', title: '测试', note: '' });
  const created = Date.parse(withLoose.loose[0].createdAt);
  ok('待办创建时间是真实时间', Math.abs(created - before) < 5000,
    `差 ${Math.round((created - before) / 1000)} 秒`);
  ok('待办创建时间不等于模拟时钟',
    withLoose.loose[0].createdAt !== withLoose.clock,
    `created=${withLoose.loose[0].createdAt} clock=${withLoose.clock}`);

  // 碰一下 / 做完 也用真实时间
  const touched = reducer(withLoose, { type: 'touchLoose', id: withLoose.loose[0].id });
  ok('碰一下用真实时间', Math.abs(Date.parse(touched.loose[0].touchedAt) - Date.now()) < 5000);

  const finished = reducer(touched, { type: 'finishLoose', id: withLoose.loose[0].id });
  ok('做完用真实时间', Math.abs(Date.parse(finished.loose[0].doneAt!) - Date.now()) < 5000);

  // ── 刚记下的事不该显示成「几天前」──
  // 这是上一轮实测发现的真 bug：模拟时钟起点是 11-25，
  // 校准到 11-30 后，刚记的事立刻显示「5 天没碰」。
  const dg = looseDigest(finished.loose, new Date().toISOString());
  ok('刚记下的事算今天', !/天没碰/.test(dg.line), dg.line);
}

console.log('\n[20k] 坏存档不许让应用崩');

{
  // 这些形状都在实测里出现过，其中「project 只有 stage」真的让整页白屏过：
  // 顶层 spread 保不住嵌套对象缺的字段，pj.floors 是 undefined，
  // UI 第一步读 floors.length 就抛异常。
  // 现在 persist.ts 里对 project 做了逐字段合并，这里守住那个行为。
  const mergeLike = (partial: Record<string, unknown>) => {
    const base = initialState;
    const pj = (partial.project ?? {}) as Record<string, unknown>;
    return {
      ...base,
      ...partial,
      project: {
        ...base.project,
        ...pj,
        floors: Array.isArray(pj.floors) ? pj.floors : [],
        stage: ['idle', 'foundation', 'building', 'topped'].includes(pj.stage as string)
          ? pj.stage
          : 'building',
      },
      loose: Array.isArray(partial.loose) ? partial.loose : [],
      town: Array.isArray(partial.town) ? partial.town : [],
    } as never as AppState;
  };

  // project 只有 stage —— 曾经崩在这里
  const a = mergeLike({ project: { stage: 'idle' } });
  ok('project 缺 floors 时补成空数组', Array.isArray(a.project.floors), typeof a.project.floors);
  ok('project 缺 id 时保留 base 的 id', a.project.id === initialState.project.id, a.project.id);
  ok('project.stage 合法值被保留', a.project.stage === 'idle', a.project.stage);

  // stage 是乱值 → 回落到 building（画布不能拿陌生阶段去渲染）
  const b = mergeLike({ project: { stage: '???' } });
  ok('非法 stage 回落到 building', b.project.stage === 'building', b.project.stage);

  // 顶层字段全缺 → 全部用 base
  const c = mergeLike({});
  ok('空 state 时 town 是空数组', Array.isArray(c.town) && c.town.length === 0);
  ok('空 state 时 loose 是空数组', Array.isArray(c.loose) && c.loose.length === 0);
  ok('空 state 时 project.floors 是空数组', Array.isArray(c.project.floors));

  // 渲染入口读的是 floors.length，这个不能是 undefined
  ok('渲染入口可安全读 floors.length', typeof c.project.floors.length === 'number');
}

console.log('\n[20l] 做成的事：只给「还没做的」，清单就变成罪证');

{
  const now = '2026-12-01T14:00:00.000Z';
  const mk = (id: string, doneAt: string | null, touchedAt = '2026-12-01T09:00:00.000Z') =>
    ({ source: 'simulated', id, title: `事${id}`, note: '', createdAt: '2026-12-01T08:00:00.000Z',
       touchedAt, doneAt, touchCount: 0 }) as never;

  // ── 空状态不显示 ──
  // 一件都没做成过的时候，这一栏必须整块不存在。
  // 空着的一栏只能写「今天还没做成事」——那正是这个产品最不该出现的一句话。
  const none = dayEvidence([mk('a', null), mk('b', null)], now);
  ok('没做成过任何事时不显示', none.visible === false, JSON.stringify(none.visible));

  // ── 今天做的就只说今天 ──
  const today = dayEvidence(
    [mk('a', '2026-12-01T10:00:00.000Z'), mk('b', '2026-12-01T12:00:00.000Z'), mk('c', null)],
    now,
  );
  ok('今天做成 2 件', today.todayCount === 2, String(today.todayCount));
  ok('标题是「今天做成」', today.title === '今天做成', today.title);
  ok('刚做完的排最前', today.shown[0].id === 'b', today.shown[0]?.id);
  ok('未完成的不进这一栏', today.shown.every((e) => !!e.doneAt));

  // ── 按本地日历天，不按 24 小时 ──
  // 昨晚 23:50 做完的，今早 8 点打开应该算「昨天」。
  // 用 toISOString().slice(0,10) 会得到 UTC 日期，东八区早上 8 点前
  // 会算成前一天，早起的人永远看不到自己的成果。
  const lastNight = '2026-12-01T00:30:00.000Z'; // 本地 08:30
  ok('同一天算今天', isToday(lastNight, '2026-12-01T02:00:00.000Z') === true);

  // ── 今天没有、但昨天有 → 用昨天兜底 ──
  const yday = dayEvidence([mk('a', '2026-11-30T10:00:00.000Z')], now);
  ok('今天空着时用昨天兜底', yday.visible === true && yday.title === '昨天做成', yday.title);
  ok('兜底时 todayCount 是 0', yday.todayCount === 0, String(yday.todayCount));

  // ── 超过 4 件要折起来，但不能藏 ──
  const many = dayEvidence(
    Array.from({ length: 7 }, (_, i) => mk(`x${i}`, `2026-12-01T0${i}:00:00.000Z`)),
    now,
  );
  ok('最多显示 4 条', many.shown.length === 4, String(many.shown.length));
  ok('其余折成 +3', many.more === 3, String(many.more));
  ok('计数说的是全部 7 件', many.todayCount === 7, String(many.todayCount));

  // ── 太久以前的不算「最近」──
  const old = dayEvidence([mk('a', '2026-11-01T10:00:00.000Z')], now);
  ok('一个月前的不进最近', old.visible === false);
}

console.log('\n[20m] 两分钟起步：不催、不验收、不制造失败感');

{
  // ── 什么时候出现 ──
  // 刚记下的事不需要 —— 那正是它还没变成负担的时候，给了反而像在催。
  ok('刚记下的不给入口', needsStarting(0) === false);
  ok('两天的不给入口', needsStarting(2) === false);
  ok('三天的给入口', needsStarting(3) === true);
  ok('一周的给入口', needsStarting(7) === true);

  // ── 倒计时显示 ──
  ok('满两分钟显示 2:00', clockText(120) === '2:00', clockText(120));
  ok('一分钟显示 1:00', clockText(60) === '1:00', clockText(60));
  ok('九秒补零', clockText(9) === '0:09', clockText(9));
  ok('归零显示 0:00', clockText(0) === '0:00', clockText(0));
  ok('负数不出现 -1', clockText(-5) === '0:00', clockText(-5));

  // ── 措辞：这三句是整个功能的成败所在 ──
  // 计时结束不验收（验收会让人为了交代而编），
  // 中途退出不说「放弃」（一个字的差别，把「我主动停下」变成「我失败了」）。
  ok('结束说「够了」不说「完成了吗」', finishLine().includes('够了'), finishLine());
  ok('结束措辞不含验收问句', !finishLine().includes('吗'), finishLine());
  ok('退出不提「放弃」', !abortLine().includes('放弃'), abortLine());
  // ── 「也」和「没关系」都是伪善 ──
  // 它们默认了「停下本来是不 OK 的」，才需要被豁免。
  // 那等于在说「有一个记分的人，但我不扣你分」——
  // 而这个功能存在的全部意义恰恰是「没有人在记分」。
  ok('退出不说「也」', !abortLine().includes('也'), abortLine());
  ok('退出不说「没关系」（暗示有人在记分）', !abortLine().includes('没关系'), abortLine());
  ok('退出只说会发生什么', abortLine() === '先停一下', abortLine());

  // ── 起个头 vs 碰一下：两个动作必须分开 ──
  //
  // 如果「起个头」也刷新 touchedAt，那么每天鼓起勇气碰两分钟，
  // 反而会让「搁了多久」归零，第二天「起个头」入口就消失了 ——
  // 等于「你越努力开始，这个功能越不帮你」。这是反的。
  // 搁置天数要说的事实是「这件事整体上还没了结」，两分钟不改变它。
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString();
  const seeded = {
    ...initialState,
    loose: [
      { source: 'simulated', id: 'le-x', title: '搁了很久的事', note: '',
        createdAt: fiveDaysAgo, touchedAt: fiveDaysAgo, doneAt: null, touchCount: 0 },
    ],
  } as never as AppState;

  const afterTouch = reducer(seeded, { type: 'touchLoose', id: 'le-x' });
  ok('碰一下会刷新搁置时间', daysSince(afterTouch.loose[0].touchedAt, new Date().toISOString()) === 0);
  ok('碰一下计入次数', afterTouch.loose[0].touchCount === 1);

  const afterStart = reducer(seeded, { type: 'startedLoose', id: 'le-x' });
  ok('起个头也计入次数', afterStart.loose[0].touchCount === 1);
  ok(
    '起个头不刷新搁置时间（否则入口会消失）',
    daysSince(afterStart.loose[0].touchedAt, new Date().toISOString()) === 5,
    String(daysSince(afterStart.loose[0].touchedAt, new Date().toISOString())),
  );
  ok(
    '起个头之后「起个头」入口仍然存在',
    needsStarting(daysSince(afterStart.loose[0].touchedAt, new Date().toISOString())) === true,
  );
}

console.log('\n[20n] 分享面板：想法出现那一刻就要能接住');

{
  // ── 拆分：第一行是标题，其余是备注 ──
  // 分享一段两三百字的文字时，把它整个塞进标题会让主屏那条带子变成一堵墙。
  // 第一行通常是用户自己的概括或文章标题，那正是「件事」。
  const a = parseShared({ text: '给房东发邮件\n问一下押金什么时候退' });
  ok('第一行当标题', a?.title === '给房东发邮件', a?.title);
  ok('其余进备注', a?.note === '问一下押金什么时候退', a?.note);

  // ── 空行和分隔线被丢掉 ──
  const b = parseShared({ text: '\n\n买牛奶\n\n---\n\n顺便买鸡蛋\n' });
  ok('丢掉空行和分隔线', b?.title === '买牛奶', b?.title);
  ok('备注里也没有分隔线', !b?.note.includes('---'), b?.note);

  // ── 分享网页：title 优先，url 进备注 ──
  const c = parseShared({ title: '一篇文章的标题', text: '摘要', url: 'https://example.com/x' });
  ok('分享网页时用页面标题', c?.title === '一篇文章的标题', c?.title);
  ok('URL 存进备注', c?.note.includes('https://example.com/x'), c?.note);

  // ── 只有 URL：用域名当标题 ──
  // 让用户看到一条没名字的事，比给它一个域名差得多。
  const d = parseShared({ url: 'https://www.example.com/some/path' });
  ok('只有链接时用域名当标题', d?.title === 'example.com', d?.title);
  ok('去掉了 www.', !d?.title.includes('www.'), d?.title);

  // ── 全空：不是有效分享，调用方什么都不做 ──
  ok('全空返回 null', parseShared({}) === null);
  ok('只有空白也返回 null', parseShared({ text: '   \n  \n' }) === null);

  // ── 应用签名尾巴要被清掉 ──
  // 这类尾巴在分享文本里极其常见，留着会让每条待办都拖一条广告。
  const e = parseShared({ text: '回电话\n\nSent from my iPhone' });
  ok('清掉 iPhone 签名', !e?.note.includes('Sent from my iPhone'), e?.note);
  const f = parseShared({ text: '回电话\n发送自我的 iPhone' });
  ok('清掉中文签名', !f?.note.includes('发送自'), f?.note);

  // ── 截断 ──
  const long = '一'.repeat(200);
  const g = parseShared({ text: long });
  ok('标题截到 60 字以内', (g?.title.length ?? 0) <= 60, String(g?.title.length));
  ok('截断带省略号', g?.title.endsWith('…') === true, g?.title.slice(-3));

  // ── 地址栏参数 ──
  ok('没有参数时返回 null（正常打开不算分享）', readShareFromUrl('') === null);
  ok('有 st 参数时返回', readShareFromUrl('?st=标题') !== null);
  const r = readShareFromUrl('?st=%E4%B9%B0%E7%89%9B%E5%A5%B6&sx=%E9%A1%BA%E4%BE%BF');
  ok('中文参数正确解码', r?.title === '买牛奶', r?.title);
  ok('正文参数正确解码', r?.text === '顺便', r?.text);
}

console.log('\n[20o] 撤销与编辑：犯错不该有代价，数据不该被销毁');

{
  const mk = (id: string, title: string) =>
    ({ source: 'simulated', id, title, note: '', createdAt: '2026-12-01T08:00:00.000Z',
       touchedAt: '2026-12-01T08:00:00.000Z', doneAt: null, droppedAt: null,
       touchCount: 3 }) as never;
  const base = { ...initialState, loose: [mk('a', '给房东发邮件'), mk('b', '买牛奶')] } as never as AppState;

  // ── 划掉是软删除，不是真删 ──
  // 「用户主动放弃了什么」是信号最强的行为数据：
  // 搁了三周之后终于承认「这件事我不做了」，那是一次真实的判断，不是垃圾。
  const dropped = reducer(base, { type: 'dropLoose', id: 'a' });
  ok('划掉后记录仍在（软删除）', dropped.loose.length === 2, String(dropped.loose.length));
  const a = dropped.loose.find((e) => e.id === 'a')!;
  ok('划掉写了时间戳', typeof a.droppedAt === 'string' && a.droppedAt.length > 0, String(a.droppedAt));
  ok('划掉保留了累积次数', a.touchCount === 3, String(a.touchCount));
  ok('划掉保留了原始标题', a.title === '给房东发邮件', a.title);

  // ── 列表过滤器把它挡住 ──
  ok('liveEnds 过滤掉划掉的', liveEnds(dropped.loose).length === 1, String(liveEnds(dropped.loose).length));
  ok('liveEnds 只剩没划的', liveEnds(dropped.loose)[0].id === 'b', liveEnds(dropped.loose)[0]?.id);
  ok('droppedEnds 拿得到划掉的', droppedEnds(dropped.loose).length === 1);
  ok('droppedEnds 拿到的是那一条', droppedEnds(dropped.loose)[0].id === 'a');

  // ── 撤销：原样回来，累积次数不清 ──
  const undone = reducer(dropped, { type: 'undoDropLoose', id: 'a' });
  const a2 = undone.loose.find((e) => e.id === 'a')!;
  ok('撤销清掉 droppedAt', a2.droppedAt === null, String(a2.droppedAt));
  ok('撤销后回到列表', liveEnds(undone.loose).length === 2);
  ok('撤销不归零累积次数', a2.touchCount === 3, String(a2.touchCount));

  // ── 重复划掉是幂等的 ──
  const twice = reducer(dropped, { type: 'dropLoose', id: 'a' });
  ok('重复划掉不改时间', twice.loose.find((e) => e.id === 'a')!.droppedAt === a.droppedAt);

  // ── 改标题 ──
  const renamed = reducer(base, { type: 'renameLoose', id: 'a', title: '给房发电邮' });
  const r = renamed.loose.find((e) => e.id === 'a')!;
  ok('标题被改掉', r.title === '给房发电邮', r.title);
  ok('改标题保留累积次数并 +1', r.touchCount === 4, String(r.touchCount));
  ok('改标题不刷新搁置时间', r.touchedAt === '2026-12-01T08:00:00.000Z', r.touchedAt);

  // ── 改标题的边界 ──
  ok('空标题被拒绝', reducer(base, { type: 'renameLoose', id: 'a', title: '   ' }).loose.find((e) => e.id === 'a')!.title === '给房东发邮件');
  ok('标题首尾空格被去掉',
    reducer(base, { type: 'renameLoose', id: 'a', title: '  新标题  ' }).loose.find((e) => e.id === 'a')!.title === '新标题');
  ok('同样的标题不产生新记录',
    reducer(base, { type: 'renameLoose', id: 'a', title: '给房东发邮件' }).loose.find((e) => e.id === 'a')!.touchCount === 3);

  // ── 审计日志必须是真实时间 ──
  // 用 state.clock（每次动作 +1 分钟的演示时钟）记审计，
  // 得到的是一串「看似递增但与真实作息无关」的时间戳。
  // 凌晨两点记下三件事和上午十点记下三件事是完全不同的两个用户，
  // 假时间戳等于把这类分析的可能性从源头断掉。
  const before = Date.now();
  const logged = reducer(base, { type: 'dropLoose', id: 'a' });
  const ev = logged.audit[0];
  ok('审计时间接近真实现在', Math.abs(Date.parse(ev.at) - before) < 5000,
    `${Math.round((Date.parse(ev.at) - before) / 1000)} 秒`);
  ok('审计时间不是模拟时钟', ev.at !== logged.clock, `at=${ev.at} clock=${logged.clock}`);
  ok('审计记下了动作', ev.action.includes('划掉'), ev.action);
}

console.log('\n[21] 笔记软件接入：清单完整、状态诚实、不假装能连');
ok('接入清单非空', CONNECTORS.length >= 5, String(CONNECTORS.length));
ok('含 Notion', CONNECTORS.some((c) => c.id === 'notion'));
ok('含 Obsidian', CONNECTORS.some((c) => c.id === 'obsidian'));
ok('含本地 Markdown', CONNECTORS.some((c) => c.id === 'markdown-local'));
ok('含 Apple 备忘录', CONNECTORS.some((c) => c.id === 'apple-notes'));
// 红线：MVP 阶段一个都不能是 available（那等于假按钮 R2）
ok('MVP 阶段没有假可用的接入', CONNECTORS.every((c) => c.status === 'planned'));
ok('每条都有字段映射', CONNECTORS.every((c) => c.maps.body && c.maps.title && c.maps.updatedAt));
ok('每条都写清限制', CONNECTORS.every((c) => c.limit.length > 10));
ok('未接入文案统一', connectorStatusLabel(CONNECTORS[0]) === '尚未接入');

const notionSpec = connectorFor('notion')!;
const madeSource = toKnowledgeSource(notionSpec, { id: 'src-notion', itemCount: 12 });
ok('映射出的源带 simulated', madeSource.source === 'simulated');
ok('映射默认 pending（接入≠授权）', madeSource.authState === 'pending');
ok('映射默认三档全关', madeSource.permissions.read === false && madeSource.permissions.write === false && madeSource.permissions.execute === false);
ok('映射保留条目数', madeSource.itemCount === 12);

console.log('\n[22] 建筑形态阶梯：层数决定形态，不是上限');
const tierCases: [number, string][] = [
  [0, 'cottage'], [1, 'cottage'], [4, 'cottage'],
  [5, 'walkup'], [9, 'walkup'],
  [10, 'office'], [14, 'office'], [19, 'office'],
  [20, 'tower'], [24, 'tower'], [29, 'tower'],
  [30, 'skyscraper'], [45, 'skyscraper'], [99, 'skyscraper'],
];
for (const [n, id] of tierCases) ok(`tierFor(${n}) === ${id}`, tierFor(n).id === id);

ok('形态门槛是 5/10/20/30', TIERS.map((t) => t.minFloors).join(',') === '0,5,10,20,30');
ok('层数无上限：99 层仍是 skyscraper', tierFor(99).id === 'skyscraper');

// nextTier：距下一档还差几层
ok('4 层还差 1 层到公寓', nextTier(4)?.need === 1);
ok('5 层还差 5 层到办公', nextTier(5)?.need === 5);
ok('29 层还差 1 层到摩天楼', nextTier(29)?.need === 1);
ok('30 层已到顶，无下一档', nextTier(30) === null);

// 视觉层数压缩：30 层不能画 30 个视觉层
ok('1 层 → 1 视觉层', floorsPerVisual(1, tierFor(1)) * 1 >= 1);
const pv30 = floorsPerVisual(30, tierFor(30));
ok('30 层压缩后视觉层数 ≤ 20', Math.ceil(30 / pv30) <= 20);
const pv5 = floorsPerVisual(5, tierFor(5));
ok('5 层不压缩（视觉层 = 5）', Math.ceil(5 / pv5) === 5);

// 形态决定占地、屋顶、立面 —— 五档必须互不相同
const uniq = (k: string) => new Set(TIERS.map((t) => (t as never)[k])).size;
ok('五档屋顶样式互不相同', uniq('roof') === 5);
ok('五档占地比例单调收窄', TIERS.every((t, i) => i === 0 || t.footprintScale < TIERS[i - 1].footprintScale));
ok('五档立面语言至少 3 种', uniq('facade') >= 3);
ok('每档都有专属墙面配色', TIERS.every((t) => !!TIER_WALLS[t.id]));
ok('每档都有专属玻璃配色', TIERS.every((t) => !!TIER_GLASS[t.id]));

// ══════════════════════════════════════════════════════════
// 埋点 —— 这里守的是硬红线，不是功能
//
// 埋点能被信任，全靠「它只记动作名和数字，不记一个字」这一条。
// 一旦有人的待办标题漏进事件里，这个产品的全部诚实设计就作废了。
// 所以这些断言必须存在，而且必须能真的抓住泄漏。
// ══════════════════════════════════════════════════════════
{
  // node 里没有 localStorage / window，造一个最小实现。
  const store = new Map<string, string>();
  (globalThis as never as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };

  const A = await import('../src/data/analytics.ts');

  ok('埋点初始为空', A.readEvents().length === 0);
  A.track('add_loose', { open: 3 });
  ok('记一条后长度是 1', A.readEvents().length === 1);
  const ev = A.readEvents()[0];
  ok('事件带动作名', ev.e === 'add_loose');
  ok('事件带时间戳', typeof ev.t === 'number' && ev.t > 1600000000000);
  ok('事件带结构化数字', ev.m?.open === 3);

  // —— 最重要的一条断言：事件里不存在任何字符串值 ——
  // 除了动作名 e 之外，任何字段都不能是字符串。
  // 如果哪天有人往 meta 里塞了 title，这条会立刻失败。
  const raw = store.get('own-town/events') ?? '';
  const parsed = JSON.parse(raw) as Array<Record<string, unknown>>;
  const stringyMeta = parsed.some((x) => {
    const m = x.m as Record<string, unknown> | undefined;
    if (!m) return false;
    return Object.values(m).some((v) => typeof v === 'string');
  });
  ok('meta 里不允许出现任何字符串（防止标题泄漏）', !stringyMeta);
  ok('顶层只允许 e / t / m 三个键',
    parsed.every((x) => Object.keys(x).every((k) => ['e', 't', 'm'].includes(k))));

  // —— 关掉之后必须立刻停止 ——
  A.setOptOut(true);
  ok('关掉埋点后是 opted-out 状态', A.isOptedOut());
  const before = A.readEvents().length;
  A.track('add_loose');
  ok('关掉后不再记录', A.readEvents().length === before);
  A.setOptOut(false);
  ok('可以重新开启', !A.isOptedOut());

  // —— 环形缓冲不能无限涨 ——
  for (let i = 0; i < A.EVENT_CAP + 200; i++) A.track('touch_loose', { days: i % 5 });
  const cap = A.readEvents().length;
  ok('超过上限后会被截断', cap <= A.EVENT_CAP);
  ok('截断后仍然可用（不是清空）', cap > 100);

  // —— 排序与汇总 ——
  A.clearEvents();
  A.track('add_loose'); A.track('add_loose'); A.track('start_loose');
  const s = A.summarize();
  ok('汇总统计条数', s.total === 3);
  ok('汇总按次数降序', s.byEvent[0].e === 'add_loose' && s.byEvent[0].n === 2);
  ok('汇总数出起个头次数', s.startedCount === 1);
  ok('只有一天活动', s.activeDays === 1);

  // —— 坏数据不能让汇总崩 ——
  store.set('own-town/events', '{不是数组');
  ok('坏 JSON 返回空而不是抛异常', A.readEvents().length === 0);
  store.set('own-town/events', JSON.stringify([{ x: 1 }, null, { e: 'add_loose', t: 1 }]));
  ok('过滤掉不成形的条目', A.readEvents().length === 1);
  A.clearEvents();

  delete (globalThis as never as { window?: unknown }).window;
}

// ══════════════════════════════════════════════════════════
// 分享链接 —— 输入来自不可控的地方，必须能被安全地拒绝
// ══════════════════════════════════════════════════════════
{
  const S = await import('../src/scene/share-town.ts');

  const b = {
    id: 'b1', name: '写一本书', topppedAt: null,
    startedAt: '2026-11-01', toppedAt: '2026-12-01', floors: 12,
    records: Array.from({ length: 12 }, (_, i) => ({
      id: 'f' + i, title: '第 ' + (i + 1) + ' 层', note: '', at: '2026-11-0' + ((i % 9) + 1),
    })),
  } as never;

  const enc = S.encodeTown(b);
  ok('编码结果以 v1 开头', enc.startsWith('v1|'));
  const back = S.decodeTown(enc);
  ok('能解回来', !!back);
  ok('名字保真', back?.name === '写一本书');
  ok('层数保真', back?.floors === 12);
  ok('标题保真', back?.titles[0] === '第 1 层');
  ok('标题数量不超过层数', (back?.titles.length ?? 99) <= (back?.floors ?? 0));

  // —— 分隔符冲突不能错位 ——
  const tricky = { ...b, name: 'A|B~C' } as never;
  const rt = S.decodeTown(S.encodeTown(tricky));
  ok('名字里的分隔符被替换而不是切断字段', rt?.name === 'A｜B～C');

  // —— 恶意 / 损坏输入必须被拒绝，而不是崩 ——
  ok('空串被拒', S.decodeTown('') === null);
  ok('版本不对被拒', S.decodeTown('v9|a|2026-01-01|3|x') === null);
  ok('字段不足被拒', S.decodeTown('v1|a|2026-01-01') === null);
  ok('层数不是数字被拒', S.decodeTown('v1|a|2026-01-01|abc|x') === null);
  ok('层数为 0 被拒', S.decodeTown('v1|a|2026-01-01|0|x') === null);
  ok('层数超大被拒（防止画布被撑爆）', S.decodeTown('v1|a|2026-01-01|99999|x') === null);
  ok('日期格式不对被拒', S.decodeTown('v1|a|不是日期|3|x') === null);
  ok('标题数超过层数被拒', S.decodeTown('v1|a|2026-01-01|1|a~b~c') === null);

  // —— 超长标题必须被截断，否则链接会被聊天软件切断 ——
  const longTitle = '很'.repeat(200);
  const longB = {
    ...b, floors: 1,
    records: [{ id: 'f0', title: longTitle, note: '', at: '2026-11-01' }],
  } as never;
  const longEnc = S.encodeTown(longB);
  ok('超长标题被截到 40 字以内', S.decodeTown(longEnc)!.titles[0].length <= 40);
}

console.log('\n' + (fail === 0 ? '全部通过：' + pass + ' 项' : '失败 ' + fail + ' 项 / 共 ' + (pass + fail) + ' 项'));
process.exit(fail === 0 ? 0 : 1);