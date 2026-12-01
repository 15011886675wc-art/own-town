import { useEffect, useState } from 'react';
import { readSharedTown, type SharedTown } from '../scene/share-town';
import { renderCard } from '../scene/share-card';

/**
 * 只读分享页 —— 别人点开分享链接看到的东西。
 *
 * ── 这一屏的全部目的 ──
 * 让一个从没听过这个应用的人，在 5 秒内明白两件事：
 *   1. 有人真的做完了这件事（这是成果，不是广告）
 *   2. 我也可以有一个这样的楼
 *
 * 所以它必须是**只读**的：没有输入框、没有按钮群、不要一进来就要求注册。
 * 任何「先注册再看」的拦截都会让分享白费 —— 而分享是这个产品唯一的增长路径。
 *
 * ── 为什么在这里放一个「我也要盖一栋」──
 * 这是唯一值得放的动作。它不是「下载应用」，是「我也想有一个」。
 * 但只能用一个小按钮，不能做成横幅 —— 那会把别人的成果变成广告位。
 */
export function SharedTownView({ onClose }: { onClose: () => void }) {
  const [town, setTown] = useState<SharedTown | null | undefined>(undefined);
  const [img, setImg] = useState<string | null>(null);

  useEffect(() => {
    const t = readSharedTown(window.location.hash);
    setTown(t);
    if (t) {
      // 顺手把同一张卡渲染出来做这一屏的图 ——
      // 保证「分享出去的图」和「别人点开看到的图」是同一张。
      renderCard(t)
        .then((blob) => setImg(URL.createObjectURL(blob)))
        .catch(() => setImg(null));
    }
  }, []);

  // 还在解析
  if (town === undefined) return null;

  // 链接坏了 / 被改过
  if (town === null) {
    return (
      <div className="sv">
        <div className="sv-bad">
          <h1>这个链接读不出来</h1>
          <p>可能是复制时被截断了。</p>
          <button className="sv-cta" onClick={onClose}>
            打开 Own Town
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sv">
      {/* ── 顶部这句话是全页最重要的信息，不能最小最暗 ──
          第一版它是 10px 灰字、还和其他元素不在同一条左轴上，
          读者第一眼看到的是「Own Town MVP」这个产品名 ——
          于是整页被读成一张广告图，而不是「某人完成了一件事」。 */}
      <div className="sv-kicker">有人把一栋楼盖完了</div>
      <h1 className="sv-title">{town.name}</h1>

      {/* 卡片图：分享出来的就是这一张 */}
      <div className="sv-card">
        {img ? (
          <img src={img} alt={`${town.name} 的分享卡`} />
        ) : (
          <div className="sv-card-fallback">
            <div className="sv-fb-name">{town.name}</div>
            <div className="sv-fb-floors">{town.floors} 层</div>
          </div>
        )}
      </div>

      {/* ── 按钮放在列表之前 ──
          第一版它跟在 6 条记录后面，落在首屏之外。
          分享链接的全部目的就是让人点这一下，
          把转化押在「他愿意读完别人的日记再往下滚」上是浪费。
          顺序改成：看见楼 → 知道是什么 → 可以直接开始。
          想多了解的人自己会往下读。 */}
      <div className="sv-foot">
        <button className="sv-cta" onClick={onClose}>
          我也盖一栋
        </button>
        <p className="sv-note">
          每天做的事盖成一层楼。做完的住进小镇，没做完的会一直在。
        </p>
      </div>

      {/* 层名列表：证明楼里真的有内容 */}
      {town.titles.length > 0 && (
        <div className="sv-list">
          {/* ⚠ 不要说「最近几层」——那是在承诺「这就是最后几层」。
              floors 是楼的层数，titles 是**写了字的**那些层，两者本来就不相等
              （一栋 10 层的楼，可能只有 8 层被写了字）。
              说「最近几层」会让读者在「第 8 层」后面等第 9、10 层，
              等不到就判定这页有 bug —— 而数据其实是对的，错的是这句话。 */}
          <div className="sv-list-head">
            {town.titles.length < town.floors
              ? `${town.floors} 层楼，其中 ${town.titles.length} 层写了字。最近几条：`
              : `这栋楼记了 ${town.floors} 层，最近几条：`}
          </div>
          {/* ⚠ 这里不显示任何层号，只显示用户写的原话。
              试过两版都出问题：
                第一版用 CSS 自增序号（01-06），正文写「第 3 层」→ 方向打架；
                第二版按 floors 倒推层号（5-10），正文还是「第 3 层」→ 又打架。
              原因是 titles 的类型是「用户写的句子」，不是「第几层」——
              用户完全可以在第 3 层的位置写「第 8 层」。
              只要我再加一套数字，就必然和用户的原话对不上。
              层数只由卡片上那个跟着窗排走的数字负责，一处就够。 */}
          <ol>
            {town.titles.slice(-6).map((t, i) => (
              <li key={i}>
                <span className="sv-list-dash">·</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* 底部不再放落款 ——
          卡片里已经有 OWN TOWN 了，再放一次是重复；
          而它在首屏边缘会被截断半个字，读起来像页面崩了。 */}
    </div>
  );
}
