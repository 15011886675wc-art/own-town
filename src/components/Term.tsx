import { useMemo, useState } from 'react';
import { useApp } from '../data/AppCtx';

/** 术语内联解释：点击原地展开，不跳转、不弹窗 */
export function Term({ word, children }: { word: string; children?: React.ReactNode }) {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const def = useMemo(() => state.terms.find((t) => t.term === word), [state.terms, word]);
  if (!def) return <>{children ?? word}</>;
  return (
    <span>
      <button
        type="button"
        className="term"
        onClick={() => setOpen((v) => !v)}
        title="点击查看通俗解释"
      >
        {children ?? word}
      </button>
      {open && (
        <span className="term-note" style={{ display: 'block', marginTop: 6 }}>
          <strong>{def.term}：</strong>
          {def.plain}
        </span>
      )}
    </span>
  );
}

/** 术语表（控制中心里集中展示，作为「知识平权」的可检查项） */
export function TermGlossary() {
  const { state } = useApp();
  return (
    <div className="card">
      <h4>术语表</h4>
      <div className="stack">
        {state.terms.map((t) => (
          <div key={t.term}>
            <strong style={{ fontSize: 12 }}>{t.term}</strong>
            <p className="hint" style={{ marginTop: 2 }}>{t.plain}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
