import { useState } from 'react';
import { useApp } from '../data/AppCtx';
import { dayEvidence, doneLabel } from '../scene/days';
import { liveEnds } from '../scene/loose';

/**
 * 做成的事 —— 主屏上「我确实推进了什么」的证据。
 *
 * ── 为什么这一栏比「悬着的事」更需要被认真对待 ──
 * 待办软件全都在管「你没做什么」。对 ADHD 用户来说，
 * 「感觉自己一整天什么都没干」和「我忘了交电费」是同等强度的痛苦，
 * 甚至更深 —— 前者引发羞耻，羞耻导致不敢打开应用，应用就死了。
 *
 * 而 Own Town 一直握着最好的数据却没有展示它：
 * 用户点「做完」时 doneAt 是真的被记下来的，UI 却只把它折成一个数字。
 * 等于把唯一能对抗羞耻的东西扔掉，只留下让人难受的那一半。
 *
 * ── 为什么它不是「统计」──
 * 统计是给管理者看的（本周完成率 62%）。这里要的是**证据**：
 * 具体的、有名字的、今天发生的事。
 * 「今天做成 3」是一个数；「交电费 · 给小陈回消息 · 把周报写完」
 * 是三个可以想起来的具体动作。后者才治得了「我今天什么都没干」。
 *
 * ── 为什么默认只显示标题 ──
 * 加时间、加来源、加备注会让这块变成一条档案。
 * 用户需要的是扫一眼就确认「对，我做了这些」，不是审阅。
 *
 * ── 为什么空着就不显示 ──
 * 空的一栏只能写「今天还没做成事」—— 那正好是这个产品
 * 最不该出现的一句话。
 */

export function DoneStrip() {
  const { state, dispatch } = useApp();
  const [expanded, setExpanded] = useState(false);

  const now = new Date().toISOString();
  const ev = dayEvidence(liveEnds(state.loose), now);

  // 一件都没做成过 → 整块不存在。不显示空状态。
  if (!ev.visible) return null;

  const list = expanded ? liveEnds(state.loose).filter((e) => !!e.doneAt) : ev.shown;

  return (
    <div className="dn-strip">
      <div className="dn-head">
        <span className="dn-check" aria-hidden>
          ✓
        </span>
        <span className="dn-head-name">{ev.title}</span>
        <span className="dn-count">{ev.todayCount > 0 ? ev.todayCount : ev.shown.length}</span>
        {ev.more > 0 && (
          <button className="dn-more" onClick={() => setExpanded((v) => !v)}>
            {expanded ? '收起' : `还有 ${ev.more} 件`}
          </button>
        )}
      </div>

      <ul className="dn-list">
        {list.map((e) => {
          const when = e.doneAt ? doneLabel(e.doneAt, now) : '';
          return (
            <li key={e.id} className="dn-item">
              <span className="dn-item-title">{e.title}</span>
              {when && <span className="dn-item-when">{when}</span>}
              {/* 撤销入口必须留着：误触「做完」是常事，
                  而这里不给他撤回，那件「其实没做完」的事就消失了。 */}
              <button
                className="dn-undo"
                title="其实还没做完 —— 放回悬着的事"
                onClick={() => dispatch({ type: 'reopenLoose', id: e.id })}
              >
                撤回
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
