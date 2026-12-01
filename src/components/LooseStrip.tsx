import { useEffect, useRef, useState } from 'react';
import { useApp } from '../data/AppCtx';
import { looseDigest, prioritize, heatOf, heatLabel, daysSince, liveEnds, type Heat } from '../scene/loose';
import { needsStarting } from '../scene/starting';
import { StartTimer } from './StartTimer';

/**
 * 悬着的事 —— 主界面上一条永远看得见的带子。
 *
 * ── 为什么它不在弹窗里 ──
 * 这个应用存在的理由：ADHD 的问题是「看不见就等于不存在」。
 * 一件藏在菜单里、需要用户主动点开才看得到的事，
 * 对这类用户等于不存在 —— 而所有清单类工具都死在这里。
 * 所以它必须一直在主屏，删不掉、关不掉、滚不走。
 *
 * ── 为什么只显示最久的那一件 ──
 * 显示「你有 12 件事」会让人看不过来然后关掉应用，第二周就不敢打开。
 * 一次只给一件事，给出「现在动这一个」的明确指向，
 * 其余的收在「还有 N 件」里，需要时才展开 —— 这是刻意的聚焦。
 *
 * ── 为什么一行只有一个主操作 ──
 * 这块存在的唯一价值，是让人决定「下一件事碰哪个」。
 * 三个等权按钮把这个决定摊平了：它不帮人选，只是把所有选项摆出来。
 * 而且「做完」和「划掉」性质相反（一个推进、一个不可逆地丢弃），
 * 相邻摆着最容易误触 —— 现在是两段式：上排信息，下排动作，
 * 主操作在最左，破坏性的在最右，中间隔着间隔。
 *
 * ── 为什么每个动作都不超过一个词 ──
 * 「碰一下」「做完」是无成本动作：不用填表、不用选分类、不用设时间。
 * 任何需要思考超过 2 秒的操作，在这个产品里都算失败。
 */

const HEAT_CLASS: Record<Heat, string> = {
  fresh: 'le-fresh',
  warm: 'le-warm',
  stale: 'le-stale',
  rotten: 'le-rotten',
};

export function LooseStrip() {
  const { state, dispatch } = useApp();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  // 正在「两分钟起步」的那件事。存 id 而不是标题 ——
  // 标题可能被改，id 不会。
  const [startingId, setStartingId] = useState<string | null>(null);

  // ── 编辑标题 ──
  // 记的时候常常手忙脚乱（那正是它被记下来的原因），
  // 事后发现打错字。没有编辑就只能删了重记，而那会丢掉 touchCount。
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  // ── 撤销划掉 ──
  // 存 id 和标题，不存整条记录 —— 撤销动作靠 id 找回，
  // 标题只是给用户看清楚「撤的是哪一条」。
  //
  // 为什么是 toast 而不是确认弹窗：
  // 确认弹窗会被无脑点掉（点得比想得快），而 toast 让动作**先发生**、
  // 5 秒内可反悔。对误触率高的人来说，后者是真的能救回来的那种。
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
  const undoTimer = useRef<number | null>(null);

  const dropWithUndo = (id: string, title: string) => {
    dispatch({ type: 'dropLoose', id });
    setUndo({ id, title });
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 5000);
  };

  // 卸载时清掉定时器，避免在已卸载的组件上 setState
  useEffect(() => {
    return () => {
      if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
    };
  }, []);

  // 用真实墙上时间，不用 state.clock。
  //
  // 之前这里用 state.clock，理由写在注释里：「这个应用没有持久化，
  // 时间全部由 store 的 clock 推进」。那个理由现在不成立了 ——
  // 应用已经有持久化，而且装载时会把 clock 校准到真实现在。
  // 待办的 createdAt/touchedAt 也都改成了真实时间，
  // 所以这里必须跟着用真实时间，否则「搁了几天」会算错
  // （刚记下的事会显示成几天前）。
  //
  // 每次渲染取一次 now：这个组件只在数据变化时重渲染，
  // 不需要为了分钟级的精度去做定时器。
  const now = new Date().toISOString();
  const d = looseDigest(liveEnds(state.loose), now);

  // 平铺，不再「只显示一件 + 其余折叠」。
  //
  // 之前的设计理由是「一次只给一件事，避免看不过来」——
  // 那是过度保护：人手上通常就 3-5 件事，平铺三件一眼就扫完了。
  // 反而把 2 件藏在「还有 2 件」后面，违背了这个产品唯一的立身之本
  // ——「看不见就等于不存在」。要藏的应该是几十件的那种堆积，
  // 不是正常的三个待办。
  //
  // 所以：直给前三件（搁最久的在最上），超出的才折叠。
  const allOpen = prioritize(liveEnds(state.loose).filter((e) => !e.doneAt), now);
  const shown = allOpen.slice(0, 3);
  const overflow = allOpen.slice(3);

  const submit = () => {
    const t = draft.trim();
    if (!t) {
      setAdding(false);
      return;
    }
    dispatch({ type: 'addLoose', title: t, note: '' });
    setDraft('');
    setAdding(false);
    setOpen(false);
  };

  return (
    <div className={`le-strip ${d.tone === 'calm' ? '' : `le-tone-${d.tone}`}`}>
      {/* 可滚动区：条目多了就自己滚，绝不把下面的「记一件事」和
          「加盖」顶出屏幕。这一块的高度是有预算的 ——
          它一旦无限长，用户每次要干活都得先滑一下。 */}
      <div className="le-main">
      {/* 标题行：名字 + 计数 + 折叠入口 */}
      <div className="le-head">
        <span className="le-head-name">悬着的事</span>
        {d.open > 0 && <span className="le-head-count">{d.open}</span>}
        {overflow.length > 0 && (
          <button className="le-more" onClick={() => setOpen((v) => !v)}>
            {open ? '收起' : `还有 ${overflow.length} 件`}
          </button>
        )}
      </div>

      {/* 一句话概括：只在它没重复下面卡片内容时才出现。
          d.line 为空 = 这句话的内容下面已经说过，就不占这块高度。 */}
      {d.line && <p className="le-line">{d.line}</p>}

      {/* 直给前三件。每件两段式：上排信息，下排动作。 */}
      {[...shown, ...(open ? overflow : [])].map((e) => (
        <div key={e.id} className={`le-item ${HEAT_CLASS[heatOf(e, now)]}`}>
          <div className="le-row-top">
            {/* ── 圆点的语法（上一版是乱的）──
                上一版：空心红点 = 搁了 9 天，「实心红点」= 碰过 2 次。
                两种完全不同的信息共用同一个颜色通道，读者无法区分。
                现在拆成两个正交的维度：
                  形状/填充 = 有没有被我碰过（空心 = 从没碰过，实心 = 碰过）
                  颜色     = 搁了多久（沿用 le-fresh/warm/stale/rotten 的既有色阶）
                一个通道只说一件事。 */}
            <span
              className={`le-dot ${(e.touchCount ?? 0) > 0 ? 'is-touched' : ''}`}
              aria-hidden
            />
            {editingId === e.id ? (
              <input
                className="le-edit"
                autoFocus
                value={editDraft}
                onChange={(ev) => setEditDraft(ev.target.value)}
                onBlur={() => {
                  const t = editDraft.trim();
                  if (t) dispatch({ type: 'renameLoose', id: e.id, title: t });
                  setEditingId(null);
                }}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter') {
                    const t = editDraft.trim();
                    if (t) dispatch({ type: 'renameLoose', id: e.id, title: t });
                    setEditingId(null);
                  }
                  if (ev.key === 'Escape') setEditingId(null);
                }}
              />
            ) : (
              // 标题本身就是编辑入口：不额外加「编辑」按钮。
              // 按钮越多，每个都越难被找到；而「点标题改标题」
              // 是所有人都已经会的动作。
              <button
                className="le-title le-title-edit"
                title="点一下改标题"
                onClick={() => {
                  setEditingId(e.id);
                  setEditDraft(e.title);
                }}
              >
                {e.title}
              </button>
            )}
            <span className="le-age">
              {heatLabel(heatOf(e, now), daysSince(e.touchedAt, now))}
            </span>
          </div>
          <div className="le-row-act">
            {/* ── 按钮组的排法，改过四次，每次都是同一个教训：位置必须稳定 ──
                v1 四个等宽按钮，18px 高、无主次，全都点不准；
                v2 加了「起个头」的条件显示，结果第 1、2 张卡有它、
                    第 3 张没有，「做完」整体左移 60px，
                    连续操作时手指正好落在上一张「碰一下」的位置 —— 误触就是这么来的。
                v3 用 flex + flex:1 让主操作撑满剩余宽度。右边界确实对齐了，
                    但卡 3 少了「起个头」时，「碰一下」自己吃掉那一格，
                    变成一大块没有按钮质感的空白描边区 —— 比不齐更刺眼。
                v4（现在）：固定四列栅格，缺格用 visibility:hidden 占位。
                    列宽、左边界、右边界、按钮高度全部一致，
                    而且「划掉」的位置在任何状态下都不动。
                    「划掉」是破坏性操作，它的位置绝不能漂移 —— 这是唯一不能妥协的一条。 */}
            {/*
              ── 为什么「起个头」现在永远渲染 ──
              规则没变：只有搁 3 天以上才**需要**这个入口（scene/starting.ts）。
              变的是表达方式。之前用「条件渲染」，缺位时就留一个洞：
                · 留纯空白 → 读成「漏画了」；
                · 填个「还新」 → 词性错位、没有主语、像截断的半句话，
                  而且放在动作槽里会被当成按钮去点。
              两个都不是答案。真正的问题是：**按钮行里不该有洞。**
              所以现在这一格永远有按钮，只是 3 天内的那档不可点、明显更弱，
              并在 title 里说清楚为什么 —— 禁用态必须给原因，否则就是一面墙。
              这样列宽天然一致，不需要占位 hack。 */}
            <button
              className="le-act le-act-start"
              disabled={!needsStarting(daysSince(e.touchedAt, now))}
              title={
                needsStarting(daysSince(e.touchedAt, now))
                  ? '不用想整件事，先碰它两分钟'
                  : `才搁了 ${daysSince(e.touchedAt, now)} 天，还用不着专门起个头 —— 直接做就行`
              }
              onClick={() => setStartingId(e.id)}
            >
              起个头
            </button>
            <button
              className="le-act le-act-main"
              title="我还没忘 —— 刷新它的最后动作时间"
              onClick={() => dispatch({ type: 'touchLoose', id: e.id })}
            >
              碰一下
              {/* 累计碰过几次：不是连续天数（断一天就归零会伤人），
                  是「我为它动过 N 次」的证据，只增不减。 */}
              {/* 上一版是个裸数字「碰一下 2」—— 读到的人分不清
                  是「碰过 2 次」还是「还剩 2 次」还是「第 2 次」。
                  加一个「×」：乘法符号在这类计数里只有一个读法。 */}
              {(e.touchCount ?? 0) > 0 && (
                <span className="le-touch-n" aria-label={`已碰过 ${e.touchCount} 次`}>
                  ×{e.touchCount}
                </span>
              )}
            </button>
            <button
              className="le-act le-act-done"
              onClick={() => dispatch({ type: 'finishLoose', id: e.id })}
            >
              做完
            </button>
            <button
              className="le-act le-act-drop"
              title="这件事不用做了"
              onClick={() => dropWithUndo(e.id, e.title)}
            >
              划掉
            </button>
          </div>
        </div>
      ))}

      </div>

      {/* 记录入口常驻：捕捉这件事必须零成本，不能先点「新建」再填表。 */}
      {adding ? (
        <input
          className="le-input"
          autoFocus
          value={draft}
          placeholder="一句话，比如：给房东发邮件"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
            if (e.key === 'Escape') {
              setDraft('');
              setAdding(false);
            }
          }}
          onBlur={submit}
        />
      ) : (
        <button className="le-add" onClick={() => setAdding(true)}>
          <span className="le-add-plus" aria-hidden>
            +
          </span>
          记一件事
        </button>
      )}

      {/* ── 撤销条 ──
          位置固定在整块的底部：用户的视线刚落在「划掉」上，
          手指还在那个位置附近，撤销必须出现在他不用找的地方。
          5 秒后自己消失 —— 不留一个永久占位的控件。 */}
      {undo && (
        <div className="le-undo" role="status">
          <span className="le-undo-text">
            已划掉「{undo.title.length > 12 ? undo.title.slice(0, 12) + '…' : undo.title}」
            {/* 说清它去了哪 —— 否则撤销是「盲撤」：
                用户看不到那一条了，不知道是被删还是被收起来了。 */}
            <span className="le-undo-where">记录还在</span>
          </span>
          <button
            className="le-undo-btn"
            onClick={() => {
              dispatch({ type: 'undoDropLoose', id: undo.id });
              setUndo(null);
              if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
            }}
          >
            撤销
          </button>
        </div>
      )}

      {/* 两分钟计时器：盖在上面，但退出随时可行、且不带任何失败感。 */}
      {startingId && (
        <StartTimer
          title={state.loose.find((e) => e.id === startingId)?.title ?? ''}
          onDone={() => {
            // 用户主动点「做完了」才算完成。
            // 计时结束本身不完成任何事 —— 两分钟不等于做完。
            dispatch({ type: 'finishLoose', id: startingId });
            setStartingId(null);
          }}
          onClose={() => {
            // 中途退出用 startedLoose 而不是 touchLoose ——
            //
            // 他确实花了两分钟，那是真实发生的动作，必须记一次。
            // 但**不能**刷新 touchedAt：
            // 否则每天鼓起勇气碰两分钟，反而让「搁了多久」归零，
            // 第二天「起个头」入口就消失 —— 等于
            // 「你越努力开始，这个功能越不帮你」。
            // 搁置天数要说的是「这件事整体没了结」，两分钟不改变它。
            dispatch({ type: 'startedLoose', id: startingId });
            setStartingId(null);
          }}
        />
      )}
    </div>
  );
}