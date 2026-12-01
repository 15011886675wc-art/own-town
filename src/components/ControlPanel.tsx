import { useState } from 'react';
import { useApp } from '../data/AppCtx';
import { exportJson, exportMarkdown, isItemVisible } from '../data/store';
import { download } from '../lib/download';
import { TermGlossary } from './Term';

export function ControlPanel() {
  const { state, dispatch } = useApp();
  const [showDump, setShowDump] = useState<'json' | 'md' | null>(null);

  const json = exportJson(state);
  const md = exportMarkdown(state);

  return (
    <>
      <div className="card">
        <h4>权限矩阵</h4>
        <p className="hint">
          读、写、执行是三件不同的事，所以是三列，不是一列。撤销读取后，该源的条目会立即从图书馆消失。
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table className="matrix">
            <thead>
              <tr>
                <th>来源</th>
                <th>授权</th>
                <th>读取</th>
                <th>写入</th>
                <th>执行</th>
                <th>条目可见</th>
              </tr>
            </thead>
            <tbody>
              {state.sources.map((s) => {
                const visible = isItemVisible(state, s.id);
                return (
                  <tr key={s.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{s.name}</div>
                      <div className="meta">{s.kind}</div>
                    </td>
                    <td>
                      <span className={`pill ${s.authState === 'granted' ? 'ok' : s.authState === 'revoked' ? 'warn' : 'muted'}`}>
                        {authLabel(s.authState)}
                      </span>
                    </td>
                    {(['read', 'write', 'execute'] as const).map((k) => (
                      <td key={k}>
                        <button
                          className="ghost"
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => {
                            if (
                              k === 'read' &&
                              s.permissions.read &&
                              !window.confirm(`关闭「${s.name}」的读取权限？其条目将立即不可见。`)
                            ) {
                              return;
                            }
                            dispatch({
                              type: 'setSourcePermission',
                              sourceId: s.id,
                              key: k,
                              value: !s.permissions[k],
                            });
                          }}
                        >
                          <span className={s.permissions[k] ? 'tick' : 'cross'}>
                            {s.permissions[k] ? '允许' : '禁止'}
                          </span>
                        </button>
                      </td>
                    ))}
                    <td>
                      <span className={visible ? 'tick' : 'cross'}>{visible ? '可见' : '不可见'}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button
            className="danger"
            onClick={() => {
              if (window.confirm('撤销全部知识源的读取授权？图书馆会立即变空。')) {
                for (const s of state.sources) {
                  dispatch({ type: 'setSourceAuth', sourceId: s.id, authState: 'revoked' });
                }
              }
            }}
          >
            一键收回全部读取授权
          </button>
        </div>
      </div>

      <div className="card">
        <h4>审计日志（{state.audit.length}）</h4>
        <p className="hint">只追加、不改写。谁、做了什么、影响了什么，都是人能读懂的一句话。</p>
        <ul className="audit">
          {state.audit.map((a) => (
            <li key={a.id}>
              <span className="who">{a.actor}</span> · {a.action}
              <br />
              {a.detail}
              <br />
              <span className="meta">{fmtFull(a.at)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h4>带走你的数据</h4>
        <p className="hint">
          两种纯文本格式，一键下载。不需要登录，不需要付费，不加水印，不做任何限制。
          基础查看、报告阅读与自有数据导出永久免费。
        </p>
        <div className="row">
          <button className="primary" onClick={() => download('own-town-export.json', json, 'application/json;charset=utf-8')}>
            下载 JSON
          </button>
          <button onClick={() => download('own-town-export.md', md)}>下载 Markdown</button>
        </div>
        <div className="tabs">
          <button className={showDump === 'json' ? 'on' : ''} onClick={() => setShowDump(showDump === 'json' ? null : 'json')}>
            预览 JSON
          </button>
          <button className={showDump === 'md' ? 'on' : ''} onClick={() => setShowDump(showDump === 'md' ? null : 'md')}>
            预览 Markdown
          </button>
        </div>
        {showDump && (
          <pre className="dump" style={showDump === 'md' ? { background: '#fbf7ec', color: '#332f28' } : undefined}>
            {showDump === 'json' ? json : md}
          </pre>
        )}
        <p className="meta">
          导出体积：JSON {(json.length / 1024).toFixed(1)} KB · Markdown {(md.length / 1024).toFixed(1)} KB
        </p>
      </div>

      <TermGlossary />

      <div className="card">
        <h4>本版本不做什么</h4>
        <ul className="steps" style={{ listStyle: 'disc' }}>
          <li>不连接真实设备、不显示在线状态、不做远程控制</li>
          <li>没有支付、没有账户、没有云同步</li>
          <li>所有数据都在本机内存里，刷新即重置</li>
          <li>设备区只占位，不放任何没有真实功能的按钮</li>
        </ul>
        <p className="meta">
          完整约束见项目根目录 <strong>CONSTRAINTS.md</strong>。
        </p>
      </div>
    </>
  );
}

function authLabel(a: string) {
  return { none: '未授权', pending: '待确认', granted: '已授权', revoked: '已撤销' }[a] ?? a;
}
function fmtFull(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
