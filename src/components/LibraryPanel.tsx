import { useMemo, useState } from 'react';
import { useApp } from '../data/AppCtx';
import { searchItems, visibleItems } from '../data/store';
import { CONNECTORS, connectorStatusLabel } from '../data/connectors';
import { Term } from './Term';

export function LibraryPanel() {
  const { state, dispatch } = useApp();
  const [query, setQuery] = useState('');

  const results = useMemo(() => searchItems(state, query), [state, query]);
  const all = useMemo(() => visibleItems(state), [state]);
  const hiddenCount = state.items.length - all.length;

  return (
    <>
      <div className="card">
        <h4>用一句话找知识</h4>
        <input
          placeholder="例如：权限 信任"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <p className="hint">
          {query.trim()
            ? `命中 ${results.length} 条（需同时匹配每个词）。每条都告诉你命中了哪个字段。`
            : `当前可读 ${all.length} 条。未授权的 ${hiddenCount} 条不会被检索到。`}
        </p>
      </div>

      {results.length === 0 && (
        <div className="notice">
          没有命中任何条目。可以换个说法，或者去控制中心检查是否有知识源的读取权限被关掉了。
        </div>
      )}

      {results.map(({ item, why }) => {
        const src = state.sources.find((s) => s.id === item.sourceId);
        return (
          <div className="card" key={item.id}>
            <h4>{item.title}</h4>
            <p className="meta">
              来源：{src?.name}（{src?.kind}，只读） · 更新于 {fmt(item.updatedAt)}
            </p>
            <p className="hint" style={{ fontStyle: 'normal' }}>{item.body}</p>
            <div className="row">
              {item.tags.map((t) => (
                <span className="pill" key={t}>{t}</span>
              ))}
            </div>
            {why && <p className="meta">命中原因：{why}</p>}
            <div className="row">
              <button
                className="ghost"
                onClick={() =>
                  dispatch({
                    type: 'log',
                    action: '查看知识',
                    detail: `打开「${item.title}」，来源 ${src?.name}`,
                  })
                }
              >
                记录这次查看
              </button>
            </div>
          </div>
        );
      })}

      <div className="card">
        <h4>知识源与读取权限</h4>
        <p className="hint">
          撤销读取后，该源的条目会立刻从这里消失——不是灰掉，是消失。这是「收回」这件事的唯一诚意做法。
        </p>
        <div className="stack">
          {state.sources.map((s) => {
            const readable = s.authState === 'granted' && s.permissions.read;
            return (
              <div className="row-between" key={s.id}>
                <div className="grow">
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{s.name}</div>
                  <div className="meta">
                    {s.kind} · {s.itemCount} 条 · 授权：{authLabel(s.authState)} · 读取：
                    {readable ? '允许' : '禁止'}
                  </div>
                </div>
                {readable ? (
                  <button
                    className="danger"
                    onClick={() => {
                      if (window.confirm(`撤销「${s.name}」的读取授权？其条目将立即不可见。`)) {
                        dispatch({ type: 'setSourceAuth', sourceId: s.id, authState: 'revoked' });
                      }
                    }}
                  >
                    撤销读取
                  </button>
                ) : (
                  <button
                    onClick={() =>
                      dispatch({ type: 'setSourceAuth', sourceId: s.id, authState: 'granted' })
                    }
                  >
                    恢复读取
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h4>可以接入的笔记软件</h4>
        <p className="hint">
          知识源从这里来。清单上的每一项都写明了字段怎么映射、有什么限制——
          <strong>尚未接入的就直说尚未接入</strong>，不放一个点了没反应的「连接」按钮。
        </p>
        <div className="connector-list">
          {CONNECTORS.map((c) => (
            <div
              className={`connector-item ${c.status === 'available' ? '' : 'is-unavailable'}`}
              key={c.id}
            >
              <div className="connector-head">
                <span className="connector-name">{c.name}</span>
                <span className="connector-badge">{connectorStatusLabel(c)}</span>
              </div>
              <p className="connector-limit">{c.limit}</p>
              <p className="connector-maps">
                映射：正文←{c.maps.body} · 标题←{c.maps.title} · 时间←{c.maps.updatedAt}
                {c.maps.incremental ? ' · 支持增量' : ' · 不支持增量'}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h4>不认识的词？</h4>
        <p className="hint">
          文中带虚线的词可以直接点：<Term word="向量检索" />、<Term word="权限最小化" />、
          <Term word="审计日志" />。
        </p>
      </div>
    </>
  );
}

function authLabel(a: string) {
  return { none: '未授权', pending: '待确认', granted: '已授权', revoked: '已撤销' }[a] ?? a;
}

function fmt(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}
