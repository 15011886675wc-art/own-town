import { useState } from 'react';
import { useApp } from '../data/AppCtx';
import { canRunTask } from '../data/store';
import type { Task, TaskStatus } from '../data/types';

const TEMPLATES = [
  {
    agent: '整理者',
    title: '整理本周笔记',
    instruction: '把我关于权限和信任的笔记整理成一份要点清单，标注每条的来源。',
    reads: true,
  },
  {
    agent: '检索者',
    title: '检索知识源',
    instruction: '在已授权的知识源里找出与「知识平权」相关的段落，并给出原文出处。',
    reads: true,
  },
  {
    agent: '起草者',
    title: '起草对外说明',
    instruction: '基于已授权知识，写一段 200 字的产品说明，必须保留来源可追溯。',
    reads: true,
  },
];

export function WorkshopPanel() {
  const { state, dispatch } = useApp();
  const [title, setTitle] = useState('整理本周笔记');
  const [instruction, setInstruction] = useState(TEMPLATES[0].instruction);
  const [agent, setAgent] = useState(TEMPLATES[0].agent);

  const readable = state.sources.filter((s) => s.authState === 'granted' && s.permissions.read);

  return (
    <>
      <div className="card">
        <h4>发起一个任务</h4>
        <div className="stack">
          <label className="hint" htmlFor="tpl">模板</label>
          <select
            id="tpl"
            value={title}
            onChange={(e) => {
              const t = TEMPLATES.find((x) => x.title === e.target.value);
              if (!t) return;
              setTitle(t.title);
              setInstruction(t.instruction);
              setAgent(t.agent);
            }}
          >
            {TEMPLATES.map((t) => (
              <option key={t.title} value={t.title}>{t.title}</option>
            ))}
          </select>

          <label className="hint" htmlFor="ins">用一句自然语言说清你要什么</label>
          <textarea
            id="ins"
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
          <label className="hint" htmlFor="ag">执行 Agent</label>
          <input id="ag" value={agent} onChange={(e) => setAgent(e.target.value)} />
        </div>
        <div className="row">
          <button
            className="primary"
            disabled={!instruction.trim() || readable.length === 0}
            onClick={() =>
              dispatch({
                type: 'createTask',
                title: title.trim() || '未命名任务',
                instruction: instruction.trim(),
                agent: agent.trim() || '默认 Agent',
              })
            }
          >
            创建任务（先不执行）
          </button>
        </div>
        {readable.length === 0 && (
          <p className="hint" style={{ color: 'var(--warn)' }}>
            当前没有任何具备读取权限的知识源，无法执行任务。请先去控制中心恢复授权。
          </p>
        )}
      </div>

      <div className="stack">
        <p className="section-title">任务列表（{state.tasks.length}）</p>
        {state.tasks.length === 0 && (
          <div className="notice">
            还没有任务。新建后它会停在「待确认」——在你点确认之前，它不会动。
          </div>
        )}
        {state.tasks.map((t) => (
          <TaskCard key={t.id} task={t} />
        ))}
      </div>
    </>
  );
}

function TaskCard({ task }: { task: Task }) {
  const { state, dispatch, autoAdvance } = useApp();
  const gate = canRunTask(state, task);
  const terminal = ['done', 'failed', 'stopped'].includes(task.status);

  return (
    <div className="card">
      <div className="row-between">
        <h4>{task.title}</h4>
        <span className={`pill ${statusTone(task.status)}`}>{statusLabel(task.status)}</span>
      </div>
      <p className="meta">
        任务号 {task.id} · Agent {task.agent} · 创建于 {fmt(task.createdAt)}
        {task.finishedAt ? ` · 结束于 ${fmt(task.finishedAt)}` : ''}
      </p>
      <p className="hint">指令：{task.instruction}</p>

      {/* 执行前的能力披露：需要哪些权限、会读哪些源 */}
      {task.status === 'queued' && (
        <div className="notice">
          <strong>执行前确认</strong>
          <br />
          Agent「{task.agent}」将<b>只读取</b>以下 {state.sources.filter((s) => s.authState === 'granted' && s.permissions.read).length} 个已授权的知识源，
          不写入、不执行任何设备操作：
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {state.sources
              .filter((s) => s.authState === 'granted' && s.permissions.read)
              .map((s) => (
                <li key={s.id}>
                  {s.name}（{s.kind}，只读）
                </li>
              ))}
          </ul>
          {!gate.ok && <div style={{ color: 'var(--warn)', marginTop: 6 }}>无法执行：{gate.reason}</div>}
          <div className="row" style={{ marginTop: 8 }}>
            <button
              className="primary"
              disabled={!gate.ok}
              onClick={() => dispatch({ type: 'confirmTask', taskId: task.id })}
            >
              确认并开始
            </button>
            <button
              className="ghost"
              onClick={() =>
                dispatch({ type: 'log', action: '暂不执行', detail: `「${task.title}」保持在待确认状态` })
              }
            >
              暂不执行
            </button>
          </div>
        </div>
      )}

      <div className={`bar ${task.status === 'stopped' ? 'stopped' : ''}`}>
        <i style={{ width: `${task.progress}%` }} />
      </div>
      <div className="row-between">
        <span className="meta">
          进度 {task.progress}%
          {task.status === 'stopped' && ' · 已冻结，不再前进'}
        </span>
        <span className="row" style={{ gap: 6 }}>
          {/* 手动推进：关掉自动推进后，仍能一步一步检查 Agent 在做什么 */}
          {task.status === 'running' && !autoAdvance && (
            <button
              className="ghost"
              onClick={() => dispatch({ type: 'advanceTask', taskId: task.id })}
              title="只走一步，便于逐条核对"
            >
              推进一步
            </button>
          )}
          {!terminal && (
            <button className="danger" onClick={() => dispatch({ type: 'stopTask', taskId: task.id })}>
              停止
            </button>
          )}
        </span>
      </div>

      {task.steps.length > 0 && (
        <details open={task.status === 'running'}>
          <summary className="meta" style={{ cursor: 'pointer' }}>
            Agent 执行的 {task.steps.length} 个步骤（真实记录，不是动画）
          </summary>
          <ol className="steps">
            {task.steps.map((s) => (
              <li key={s.at + s.text}>
                <span style={{ color: 'var(--ink)', fontWeight: 600 }}>{s.text}</span>
                <span style={{ marginLeft: 6 }}>{fmt(s.at)}</span>
              </li>
            ))}
          </ol>
        </details>
      )}

      {task.reportId && (
        <p className="meta">
          已生成报告 <strong>{task.reportId}</strong>，可在档案馆查看与导出。
        </p>
      )}
    </div>
  );
}

function statusLabel(s: TaskStatus) {
  return { queued: '待确认', running: '执行中', done: '已完成', failed: '失败', stopped: '已停止' }[s];
}
function statusTone(s: TaskStatus) {
  return { queued: 'muted', running: 'ok', done: 'ok', failed: 'warn', stopped: 'warn' }[s];
}
function fmt(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}