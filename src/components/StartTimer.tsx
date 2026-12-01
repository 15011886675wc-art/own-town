import { useEffect, useRef, useState } from 'react';
import { START_SECONDS, clockText, finishLine, abortLine } from '../scene/starting';

/**
 * 两分钟起步 —— 把「开始」的门槛降到几乎不存在。
 *
 * ── 为什么它长成这样 ──
 * 待办软件都停在「告诉你要做什么」。但知道该做什么和能开始做之间，
 * 隔着的正是这个产品想解决的那个问题。
 *
 * 所以这里不做任何要求：
 *   · 不要求先拆解任务（拆解本身就是一道启动门槛）
 *   · 不要求定目标（用户现在还不知道两分钟能做多少）
 *   · 不要求承诺（承诺会变成又一次食言）
 * 只有一件事：现在，两分钟，碰它。
 *
 * ── 为什么计时结束不弹「完成了吗」──
 * 那是在验收。验收会让人为了交代而编，然后对这个应用产生抵触。
 * 结束只说一句「够了」，然后给一个**可选**的「做完了」。
 * 不点也毫无损失 —— 下一次照样能再来两分钟。
 *
 * ── 为什么能随时停 ──
 * 「现在就停，也没关系。」这句话是刻意的：
 * 大部分产品会说「确定要放弃吗」，一个字的差别，
 * 把「我主动停下」变成「我放弃了」。
 * 对一个正在跟启动困难搏斗的人，那句话可能是他今天关掉应用的原因。
 */
export function StartTimer({
  title,
  onDone,
  onClose,
}: {
  title: string;
  /** 计时结束后用户主动点「做完了」才调用 */
  onDone: () => void;
  onClose: () => void;
}) {
  const [left, setLeft] = useState(START_SECONDS);
  const [state, setState] = useState<'running' | 'done'>('running');
  const doneRef = useRef(false);

  useEffect(() => {
    if (state !== 'running') return;
    const id = window.setInterval(() => {
      setLeft((v) => {
        if (v <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return v - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [state]);

  // 归零 → 切到「够了」那一屏。用 effect 而不是在 setLeft 里直接 setState，
  // 避免在 updater 里做副作用（React 严格模式下会被调用两次）。
  useEffect(() => {
    if (left === 0 && state === 'running' && !doneRef.current) {
      doneRef.current = true;
      setState('done');
    }
  }, [left, state]);

  const pct = ((START_SECONDS - left) / START_SECONDS) * 100;

  return (
    <div className="st-layer">
      <div className="st-card">
        {/* ── 为什么任务名上面要有一行小字 ──
            用户的标题常常是终局式的（「把周报写完」）。
            如果它单独出现，它就是在下命令；而下面那句又说「不必完成」，
            两条指令在同一个视窗里对冲。
            加一行「这次只碰它」把它框成**这是哪件事**，不是**你要做完它** ——
            不改用户的标题，只改它的身份。 */}
        <div className="st-kicker">这次只碰它</div>
        <div className="st-task">{title}</div>

        {state === 'running' ? (
          <>
            {/* 大号倒计时：这是注意力锚点。
                数字必须足够大 —— 用户在这个状态下读不了小字。 */}
            <div className="st-clock">{clockText(left)}</div>

            <div className="st-bar">
              <div className="st-bar-fill" style={{ width: `${pct}%` }} />
            </div>

            {/* 「不用想完整件事」读起来会在「想完整／件事」上滑一下，
                要改无歧义的说法。而且引导语必须和任务名同一立场 ——
                任务名若写着「写完」，这里说「不必完成」就是两条指令对冲。 */}
            <p className="st-hint">
              不用先想清楚怎么做。
              <br />
              现在只要碰它两分钟。
            </p>

            {/* 唯一的出口不能是全屏最弱的元件，也不能不说后果 ——
                犹豫半秒会被体验成「这个按钮不好用」，
                而不是「这个按钮很温柔」。 */}
            <button className="st-stop" onClick={onClose}>
              {abortLine()}
              <span className="st-stop-sub">随时可以回来</span>
            </button>
          </>
        ) : (
          <>
            <div className="st-finish">
              <span className="st-finish-mark" aria-hidden>
                ✓
              </span>
              {finishLine()}
            </div>

            <p className="st-hint">
              不管这两分钟做了多少，你都已经启动了。<br />
              这是整件事里最难的部分。
            </p>

            <div className="st-actions">
              <button
                className="st-done"
                onClick={() => {
                  onDone();
                  onClose();
                }}
              >
                做完了
              </button>
              <button className="st-again" onClick={onClose}>
                就到这儿
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
