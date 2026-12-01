import type { ZoneId } from '../data/types';

/**
 * 三横线抽屉菜单（K1：其他区域全部收进这里，主画面只留盖楼）
 *
 * ── 减法原则 ──
 * 菜单里每一项都必须能回答「我点开它会知道什么新东西」。
 * 答不出来的就别放进来：一个专门说明「这里什么都没有」的入口，
 * 占的是一格位置，换来的是零信息 —— 那正是项目显得复杂的来源。
 * 删掉的东西记在文件末尾的 REMOVED 里，方便将来要恢复时不用猜。
 */
const ENTRIES: Array<{ id: ZoneId; title: string; sub: string; dot: string }> = [
  // 小镇排第一：它是「我做过什么」的入口，比工具面板更该先看到
  { id: 'town', title: '我的小镇', sub: '已落成的楼，点开回顾', dot: '#e8a83c' },
  { id: 'library', title: '图书馆', sub: '知识源与检索', dot: '#5c9a4e' },
  { id: 'workshop', title: '工坊', sub: '建任务 → 出报告 → 进档案馆', dot: '#c2553f' },
  { id: 'archive', title: '档案馆', sub: '报告与历史', dot: '#c08c33' },
  // 控制中心保留：权限、审计、导出是「记录本」的骨头，不是装饰
  { id: 'control', title: '控制中心', sub: '权限 / 审计 / 导出', dot: '#4a6f96' },
];

/*
 * REMOVED（2026-11，减法轮）
 * ── 设备区 ──
 * 删掉的不是「未来要接设备」这个方向，而是「一个只说明自己为空的 93 行面板」。
 * 设备相关的数据模型（Device、R1 无在线状态、R2 无控制文案）全部保留在
 * types.ts 和约束自检里 —— 将来真接设备时，从模型接着做，不用重建规矩。
 * 恢复方式：把 DevicesPanel.tsx 加回来、在 ENTRIES 里补一行、ZoneId 加 'devices'。
 *
 * ── 勋章陈列 ──
 * 铜/银/金三档由 completedProjects 驱动，和「这一层记得靠不靠得住」无关。
 * 主画布已经有「已完成 N 个项目」和进度条在说同一件事，勋章是这个数字的装饰版。
 * 数据字段 completedProjects 保留（小镇和顶栏都在用），只删陈列入口。
 */

export function MenuDrawer({
  open,
  onClose,
  onPick,
  onOpenMedals,
  onOpenFloors,
  onOpenData,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (z: ZoneId) => void;
  onOpenMedals: () => void;
  onOpenFloors: () => void;
  onOpenData: () => void;
}) {
  if (!open) return null;

  // 抽屉按视口 fixed 定位，锚在汉堡按钮正下方。
  // 挂在 game-stage（overflow:hidden）里时，菜单比 stage 高，
  // 下方选项会被裁掉，只剩前 5 项能点。
  const anchor = typeof document !== 'undefined'
    ? document.querySelector('.k-burger')?.getBoundingClientRect()
    : null;
  const top = anchor ? Math.round(anchor.bottom + 6) : 52;
  const left = anchor ? Math.round(Math.min(anchor.left, window.innerWidth - 254)) : 10;
  const maxH = anchor ? Math.max(200, window.innerHeight - top - 12) : undefined;

  return (
    <div className="k-drawer-fixed" style={{ top, left }}>
      <button className="k-drawer-scrim" aria-label="关闭菜单" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: -1 }} />
      <nav className="k-drawer" style={{ maxHeight: maxH, overflowY: 'auto' }} aria-label="区域菜单">
        <div className="k-drawer-head">小镇各处</div>

        {ENTRIES.map((e) => (
          <button
            key={e.id}
            className="k-drawer-item"
            onClick={() => {
              onPick(e.id);
              onClose();
            }}
          >
            <span className="k-drawer-dot" style={{ background: e.dot }} />
            <span className="k-drawer-body">
              <b>{e.title}</b>
              <small>{e.sub}</small>
            </span>
            <span className="k-drawer-arrow">›</span>
          </button>
        ))}

        <div className="k-drawer-sep" />

        {/* 数据入口排在工具之后、勋章之前：
            它不是每天用的，但必须一眼找得到 ——
            用户要确认「我记的东西还在」时，第一反应就是翻菜单。 */}
        <button
          className="k-drawer-item"
          onClick={() => {
            onOpenData();
            onClose();
          }}
        >
          <span className="k-drawer-dot" style={{ background: '#8fa66a' }} />
          <span className="k-drawer-body">
            <b>数据</b>
            <small>存在哪、多大、装到主屏</small>
          </span>
          <span className="k-drawer-arrow">›</span>
        </button>

        <button
          className="k-drawer-item"
          onClick={() => {
            onOpenFloors();
            onClose();
          }}
        >
          <span className="k-drawer-dot" style={{ background: '#c9a86e' }} />
          <span className="k-drawer-body">
            <b>楼层清单</b>
            <small>回看这一栋盖了什么</small>
          </span>
          <span className="k-drawer-arrow">›</span>
        </button>

        <button
          className="k-drawer-item"
          onClick={() => {
            onOpenMedals();
            onClose();
          }}
        >
          <span className="k-drawer-dot" style={{ background: '#f5c542' }} />
          <span className="k-drawer-body">
            <b>勋章陈列</b>
            <small>铜 / 银 / 金 三档</small>
          </span>
          <span className="k-drawer-arrow">›</span>
        </button>
      </nav>
    </div>
  );
}
