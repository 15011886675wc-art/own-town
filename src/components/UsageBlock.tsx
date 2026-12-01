import { useCallback, useEffect, useState } from 'react';
import {
  clearEvents,
  EVENT_LABEL,
  isOptedOut,
  readEvents,
  setOptOut,
  summarize,
  type TrackSummary,
} from '../data/analytics';

/**
 * 使用数据 —— 用户自己的行为日志。
 *
 * ── 为什么这块必须放在「数据」面板里，而不是藏在设置深处 ──
 * 这个产品对用户说过「你的数据只在这台设备上」。如果埋点藏在设置里，
 * 那句话就变成了「大部分数据只在设备上，还有一些在别处」——
 * 一旦被发现，前面所有诚实的设计都一起作废。
 *
 * 摆在这里、明说「这些记录只存在本机」「你随时可以看、可以删、可以关」，
 * 才配得上前面那些承诺。
 *
 * ── 为什么默认开启 ──
 * 关掉的默认值会让这份数据永远是空的，而这个数据唯一的价值就是
 * 「有人真的在用」。但默认开启必须配三件事才成立：
 *   1. 明说收集什么（动作名和数字，不收集任何文字）
 *   2. 明说不外传（一个网络请求都没有）
 *   3. 一键关掉，且关掉后立刻停止
 * 三条缺一条，默认开启就不该存在。
 */
export function UsageBlock() {
  const [summary, setSummary] = useState<TrackSummary | null>(null);
  const [off, setOff] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const refresh = useCallback(() => {
    setSummary(summarize(readEvents()));
    setOff(isOptedOut());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const doExport = () => {
    const events = readEvents();
    // 导出的是原始事件数组，不是汇总 ——
    // 用户拿走自己的数据时应该拿到最原始的那份，
    // 而不是我们加工过的结论。
    const payload = {
      what: 'Own Town 使用数据（只含动作名与数字，不含任何你写下的文字）',
      exportedAt: new Date().toISOString(),
      events,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'own-town-usage.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const doToggle = () => {
    const next = !off;
    setOptOut(next);
    setOff(next);
    // 关掉时不清空已有记录 —— 「停止记录」和「销毁历史」是两件事，
    // 混在一起会让人不敢关（怕丢东西）。
    refresh();
  };

  const doClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearEvents();
    setConfirmClear(false);
    refresh();
  };

  if (!summary) return null;

  // 一次都没记过：整块不渲染。
  // 空着只能写「还没有使用记录」，那是在向用户报告「我们还没收集到你」——
  // 这句话本身就是不体面的。
  if (summary.total === 0 && !off) return null;

  return (
    <div className="dp-usage">
      <div className="dp-usage-head">
        <span className="dp-usage-title">使用数据</span>
        <span className="dp-usage-sub">只在本机</span>
      </div>

      {off ? (
        <p className="dp-usage-off">
          已停止记录。之前的数据还在下面，你可以导出或删掉。
        </p>
      ) : (
        <>
          <div className="dp-usage-grid">
            <div className="dp-usage-cell">
              <div className="dp-usage-n">{summary.total}</div>
              <div className="dp-usage-l">条记录</div>
            </div>
            <div className="dp-usage-cell">
              <div className="dp-usage-n">{summary.activeDays}</div>
              <div className="dp-usage-l">天有动静</div>
            </div>
            <div className="dp-usage-cell">
              {/* 这个数字是这个产品最该被验证的一个：
                  用户到底在「搁了多久」之后才回来碰它。 */}
              <div className="dp-usage-n">
                {summary.avgDaysBeforeTouch ?? '—'}
              </div>
              <div className="dp-usage-l">平均搁置天数</div>
            </div>
          </div>

          {summary.byEvent.length > 0 && (
            <ul className="dp-usage-list">
              {summary.byEvent.slice(0, 5).map(({ e, n }) => (
                <li key={e}>
                  <span>{EVENT_LABEL[e] ?? e}</span>
                  <b>{n}</b>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="dp-usage-acts">
        <button className="dp-usage-btn" onClick={doExport}>
          导出使用数据
        </button>
        <button className="dp-usage-btn" onClick={doToggle}>
          {off ? '重新开始记录' : '停止记录'}
        </button>
        {summary.total > 0 && (
          <button className="dp-usage-btn" onClick={doClear}>
            {confirmClear ? '确定删掉？' : '删掉记录'}
          </button>
        )}
      </div>
    </div>
  );
}
