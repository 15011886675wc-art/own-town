import { useState } from 'react';
import { useApp } from '../data/AppCtx';
import { exportReportMarkdown } from '../data/store';
import { download } from '../lib/download';

export function ArchivePanel() {
  const { state } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);

  if (state.reports.length === 0) {
    return (
      <div className="notice">
        档案馆还是空的。报告不会凭空出现——只有在工坊里跑完一个任务，它才会带着来源和任务号落进来。
      </div>
    );
  }

  return (
    <>
      <p className="section-title">报告（{state.reports.length}）</p>
      {state.reports.map((r) => {
        const open = openId === r.id;
        const task = state.tasks.find((t) => t.id === r.taskId);
        const sources = state.sources.filter((s) => r.sourceIds.includes(s.id));
        return (
          <div className="card" key={r.id}>
            <div className="row-between">
              <h4>{r.title}</h4>
              <span className="pill muted">{r.id}</span>
            </div>
            <p className="meta">
              关联任务：{r.taskId}
              {task ? `（${task.title} / ${task.status}）` : ''} · 生成时间：{fmt(r.generatedAt)}
            </p>
            <p className="meta">来源：{sources.map((s) => s.name).join('、') || '无'}</p>
            <div className="row">
              <button
                className="ghost"
                onClick={() => setOpenId(open ? null : r.id)}
              >
                {open ? '收起正文' : '展开正文'}
              </button>
              <button
                onClick={() => {
                  const md = exportReportMarkdown(state, r.id);
                  if (md) download(`${r.id}.md`, md);
                }}
              >
                导出 Markdown
              </button>
            </div>
            {open && (
              <pre
                className="dump"
                style={{ background: '#fbf7ec', color: '#332f28', fontSize: 12, maxHeight: 360 }}
              >
                {r.body}
              </pre>
            )}
          </div>
        );
      })}
    </>
  );
}

function fmt(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
