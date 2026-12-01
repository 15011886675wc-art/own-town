import { nextMedal, medalFor, MEDAL_THRESHOLDS } from '../scene/palette';
import { MedalIcon } from './MedalIcon';

/**
 * 顶部窄栏（K1：UI 只占一条窄栏，绝不遮挡主体）
 * 左：三横线菜单按钮  中：项目名 + 阶段  右：勋章
 */
export function TopBar({
  name,
  stageText,
  completed,
  onMenu,
  onTown,
  townCount,
}: {
  name: string;
  stageText: string;
  completed: number;
  onMenu: () => void;
  onTown: () => void;
  townCount: number;
}) {
  const tier = medalFor(completed);
  const next = nextMedal(completed);

  return (
    <div className="k-top">
      <button className="k-burger" onClick={onMenu} aria-label="打开菜单">
        <span />
        <span />
        <span />
      </button>

      <div className="k-top-mid">
        <div className="k-top-name">{name}</div>
        <div className="k-top-stage">{stageText}</div>
      </div>

      {/* 小镇入口：常驻顶栏，不用翻菜单。
          按钮上的数字是真实楼数，不是装饰 —— 空的就显示 0。 */}
      <button className="k-top-town" onClick={onTown} title={`我的小镇：${townCount} 栋已落成`}>
        <span className="k-top-town-icon" aria-hidden>
          <span /><span /><span />
        </span>
        <span className="k-top-town-num">{townCount}</span>
        {/* 「小镇」二字去掉：顶栏 320 宽里塞了四个元素，
            名字被挤成「Own…」。图标（三根柱子＝楼群）已经表达了「小镇」，
            title 属性里也写着完整说明。省下的 24px 全部还给项目名。 */}
        <span className="k-top-town-cap" aria-hidden>栋</span>
      </button>

      <div
        className="k-top-medal"
        title={
          next
            ? `已完成 ${completed} 个项目，再完成 ${next.need} 个可升级为${
                next.tier === 'silver' ? '银' : '金'
              }勋章`
            : `已完成 ${completed} 个项目，已达最高档`
        }
      >
        {/* 60 → 40。60px 的图标把整个胶囊撑到 102px 宽，
            顶栏 320 里项目名被挤到只剩 67px，「Own Town MVP」显示成「Own…」。
            勋章是长期成就，项目名是当前正在做的事 —— 让位的是前者。 */}
        <MedalIcon tier={tier ?? 'bronze'} size={40} locked={!tier} />
        <div className="k-top-medal-num">
          <b>{completed}</b>
          <span>{next ? `/${MEDAL_THRESHOLDS[next.tier]}` : '★'}</span>
        </div>
        <div className="k-top-medal-cap">勋章</div>
      </div>
    </div>
  );
}
