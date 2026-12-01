import { useEffect, useState } from 'react';
import { useApp } from './data/AppCtx';
import type { ZoneId } from './data/types';
import { GameScene, stageLabel } from './components/GameScene';
import { TopBar } from './components/TopBar';
import { MenuDrawer } from './components/MenuDrawer';
import { BuildBox } from './components/BuildBox';
import { MedalShelf } from './components/MedalShelf';
import { ProgressCapsule } from './components/ProgressCapsule';
import { LibraryPanel } from './components/LibraryPanel';
import { WorkshopPanel } from './components/WorkshopPanel';
import { ArchivePanel } from './components/ArchivePanel';
import { ControlPanel } from './components/ControlPanel';
import { TownPanel } from './components/TownPanel';
import { LooseStrip } from './components/LooseStrip';
import { DoneStrip } from './components/DoneStrip';
import { DataPanel } from './components/DataPanel';
import { SharedTownView } from './components/SharedTownView';
import { readSharedTown } from './scene/share-town';
import { exportFloorZip, exportBuildingZip, downloadZip } from './data/export';
import { tierFor, nextTier } from './scene/palette';

/** 进度条的满格参考：摩天楼门槛。它是「这条成长曲线的终点」，不是层数上限。 */
const TARGET_TOP_FLOORS = 30;

/** 已盖楼层的回看列表 —— 没有这个，「盖楼」就只是一段装饰动画 */
function FloorList() {
  const { state } = useApp();
  const floors = state.project.floors;
  if (floors.length === 0) {
    return <div className="notice">这栋楼还没有任何楼层。在下方输入框写下第一句话，就会盖起第 1 层。</div>;
  }
  return (
    <>
    <div className="k-floorlist-head">
      <span>共 {floors.length} 层</span>
      <button
        className="k-floorlist-dlall"
        onClick={() => {
          const bytes = exportBuildingZip(state.project, state.audit);
          downloadZip(bytes, `${state.project.name.replace(/[^\w\u4e00-\u9fa5-]/g, '-')}.zip`);
        }}
      >
        整栋导出 zip
      </button>
    </div>
    <ul className="k-floorlist">
      {[...floors].reverse().map((f) => (
        <li key={f.id}>
          <span className="k-floorlist-idx">{f.index}</span>
          <span className="k-floorlist-body">
            <b>{f.title}</b>
            {/* 正文必须显示 —— 这是记录本里的「内容」，
                只显示标题等于把用户写的话藏起来了。 */}
            {f.note && <p className="k-floorlist-note">{f.note}</p>}
            <small>
              {fmt(f.at)}
              {f.origin && (
                <span className="k-floorlist-origin"> · 由 {f.origin.agent} 写入</span>
              )}
              {f.attachments?.length ? ` · 附件 ${f.attachments.length}` : ''}
            </small>
          </span>
          <button
            className="k-floorlist-dl"
            title={`导出第 ${f.index} 层为 zip`}
            onClick={() => {
              const bytes = exportFloorZip(f, state.project.name);
              downloadZip(bytes, `floor-${f.index}-${f.title.slice(0, 20)}.zip`);
            }}
          >
            导出
          </button>
        </li>
      ))}
    </ul>
    </>
  );
}

function fmt(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

const ZONE_TITLE: Record<ZoneId, string> = {
  town: '我的小镇',
  project: '项目工地',
  library: '图书馆',
  workshop: '工坊',
  archive: '档案馆',
  control: '控制中心',
};

type Sheet =
  | { kind: 'zone'; id: ZoneId }
  | { kind: 'medals' }
  | { kind: 'floors' }
  | { kind: 'data' }
  | null;

export default function App() {
  const { state, dispatch, tick } = useApp();
  // 分享链接进来时进入只读视图。
  //
  // ⚠ 必须同时监听 hashchange，不能只在挂载时读一次。
  //
  // 原因是真实场景里最常见的路径不是「冷启动打开链接」，
  // 而是「应用已经开着，在别处点了分享链接」——
  // 那一次跳转只是改了 hash，浏览器**不会重新加载页面**，
  // 组件不重新挂载，初值就永远不会重算，分享页永远不出现。
  // 用户点开链接看到的是自己的主屏，会以为链接是坏的。
  const [shareMode, setShareMode] = useState(
    () => readSharedTown(window.location.hash) !== null,
  );

  useEffect(() => {
    const onHash = () => setShareMode(readSharedTown(window.location.hash) !== null);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);

  const pj = state.project;
  const floors = pj.floors.length;

  // ── 场景尺寸：逻辑宽度恒为 320（等距网格不能拉伸），
  //    逻辑高度按「屏幕比例」扩展 —— 手机上竖屏时画布更高，建筑就更大。
  //
  //    之前的做法是 320×200 固定比例 + 用 min(innerWidth-44, 960) 定整数倍，
  //    结果在 393px 宽的手机上只能取到 320（1 倍），画布仅 312×195，
  //    顶栏盖掉 33%、进度条盖掉 27%，建筑正好被夹在中间。
  // 逻辑画布宽度恒 320（等距网格不能拉伸）；CSS 宽度必须是 320 的整数倍，
  // 否则 image-rendering: pixelated 也会出现宽窄不一的方块（小数缩放）。
  const WIDE = 320;
  // 画布**逻辑高度**的下限。这不是随便定的数：
  //   4×4 网格在等距下的屏幕高 = G*GS*TILE_H/2 = 72px，
  //   最高的摩天楼 bodyH=60 + 屋顶 34 = 94px，
  //   天空 30% 还要占一份 → 至少需要 ≈ 300px 才装得下。
  // 之前下限写 200，桌面宽度下 scale=3 把逻辑高压到 200，
  // 实测后排摩天楼顶被画到 y=-41，整栋楼顶出画布，
  // 用户看到的就是「楼少了、大小不对」。
  // 画布逻辑高的下限。从 340 降到 260：
  // 340 是按「摩天楼 + 天空 30%」算的，但那是 30 层以后的事；
  // 前期只有一栋小楼时，340 高的天空占了半屏却什么也没装，
  // 而底部真正要操作的输入区被挤出屏幕。
  // ⚠ 这里曾经是 260，它是一个真实的 bug，不只是调参。
  //
  // 下面的 sceneH 用 Math.max(MIN_SCENE_H, Math.min(240, ...)) 计算 ——
  // 上限 240 比下限 260 还小，Math.max 永远胜出，
  // 所以无论视口多矮、UI 多挤，画布永远是 260。
  // 前面几轮「把画布从 380 砍到 300、再砍到 240」的努力全部无效：
  // 那些数字一个都没生效过，页面上一直是 260。
  //
  // 现在把下限降到 132 —— 它是一条**工地横条**的高度：
  // 楼体 60 + 屋顶 + 一小段天空 + 地面，够画出「楼在长」这件事，
  // 但不再吃掉首屏三分之一。
  // 真正的解法是布局：画布是门面，门面不该占掉工作区。
  const MIN_SCENE_H = 132;
  // UI 占掉的固定高度（顶栏 + 进度带 + 悬着的事 + 操作区 + 外框 + 内边距）
  //
  // 这个数从 264 涨到 420，是因为主屏多了一块「悬着的事」。
  // 涨了就必须让画布同步让位 —— 否则画布按老预算占满，
  // 底部真正在干活的输入框和「加盖」按钮就被挤到折叠线以下，
  // 用户每次要用都得先滑一下（实测页面 865px / 视口 765px）。
  // 画布是这个应用的门面，但门面不该吃掉工作区。
  // UI_H 是「画布之外所有块」的高度预算。
  //
  // 这个数一直是按**空状态**量出来的，所以一直在偏小：
  // 空手时「悬着的事」只有一行提示，塞进 3 件事之后整块高出约 130px，
  // 375×812 的机器上页面就变成 845px，把「加盖」推出屏幕 33px。
  // 这正是 check:layout 的价值 —— 它先塞三条数据再量，
  // 而人眼和旧的手测都只在空状态下看过。
  // 现在按「三条数据」这个更坏的情况定预算。
  const UI_H = 430;
  const [layout, setLayout] = useState({ scale: 1, sceneH: 380, sceneW: WIDE });
  useEffect(() => {
    const fit = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const availW = vw - 16; // 左右各 8px
      // 底部 34px 是 Home 横条的安全区（见 index.css 的 .game-wrap），
      // 计算画布可用高度时必须先把它扣掉 —— 否则画布按满屏算，
      // 加上安全区 padding 之后整页就超出视口（实测 831px / 812px）。
      const SAFE_BOTTOM = 26;
      const cssRoom = vh - UI_H - SAFE_BOTTOM;
      // 关键：scale 必须同时受**宽度**和**高度**约束。
      // 只按宽度算时，宽屏 → scale 大 → 逻辑高度被除小 → 楼顶出画布；
      // 而且「视口越大、画布逻辑分辨率越低」是反的。
      // 除以 MIN_SCENE_H 保证不管 scale 取几，逻辑高度都 ≥ MIN_SCENE_H。
      const scale = Math.max(
        1,
        Math.min(3, Math.floor(availW / WIDE), Math.floor(cssRoom / MIN_SCENE_H)),
      );
      // 逻辑高度在 [MIN_SCENE_H, 380] 之间；380 是上限，
      // 再高天空就空得发慌（实测 400 高时草原占 65%，重心散掉）。
      // 逻辑高的上限从 380 收到 300，再收到 240。
      //
      // 300 是在「悬着的事为空」时量出来的。塞进三条真实待办后，
      // 375×812 的机器上整页 845px，超出 33px —— 画布是最大的一块，
      // 也是唯一不产生任何动作的一块（云、塔吊、草地都是背景）。
      // 240 仍装得下小平房：楼体 60 + 屋顶 34 + 天空 30% ≈ 170，
      // 留 70px 给地面和塔吊。
      //
      //
      // 380 是画布自己的理想高度，但整屏预算装不下：
      // 手机 844 里画布 380 + 进度 29 + 悬着的事 252 + 表单 265 = 926，超 82px。
      // 画布占 37% 却不产生任何动作（云、塔吊、草地都是背景），
      // 而「悬着的事」是每天真正要点的东西却被压成内滚动 —— 权重倒挂。
      // 砍 80px 正好让三件事全部平铺可见。
      // 300 仍装得下小平房（bodyH 60 + 屋顶 34 + 天空 30%），
      // 楼长高后 scale 变小，画布会自然拿回更多逻辑空间。
      // 上限 200：再高天空就空得发慌，而且会把列表挤走。
      // 下限 MIN_SCENE_H=132：矮到看得见楼就行。
      // 两者现在真的会生效 —— 之前的 240 < 260 让 Math.max 恒胜。
      const sceneH = Math.max(MIN_SCENE_H, Math.min(200, Math.floor(cssRoom / scale)));
      setLayout({ scale, sceneH, sceneW: WIDE });
    };
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
    };
  }, []);

  const sceneW = layout.sceneW;
  const sceneH = layout.sceneH;
  const cssW = sceneW * layout.scale;
  const cssH = sceneH * layout.scale;

  // 形态与进度。
  // 口径必须自洽：文字说「还差 N 层」，百分比就得是同一把尺子。
  //   · 分档进度（本档内 0→100%）会在这到门槛那一刻归零，读起来像"进度被清零"；
  //   · 整体进度（30 层为满）又和"还差 N 层升级"对不上。
  // 取两者之长：进度条 = 整体成长度（0 层 → 摩天楼 100%），文字 = 距下一形态还差几层。
  // 这样百分比单调递增、永不清零，文字也明确指向"下一档"。
  const tier = tierFor(floors);
  const next = nextTier(floors);

  // 进度条必须和左边那句文字用**同一把尺子**。
  //
  // 原来文字是「小平房 · 2 层（多层公寓还差 3 层）」——它在说「离下一档差 3」，
  // 而进度条却按「离 30 层摩天楼还有多远」算，2/30 = 7%。
  // 同一个数字被两种口径量，读者没法判断这根条在量什么（实测就出现了
  // 「文案说还差 3 层，条上却写 7%」这种自相矛盾）。
  //
  // 现在统一为**本档内的成长**：从一个形态刚长成，到长满这个形态为 100%。
  //   · 2 层，小平房档是 0–5 层 → 40%，和「还差 3 层」对得上
  //   · 长到 5 层时满格，升到下一档重新从低位开始 —— 这不是「进度被清零」，
  //     而是「换了把尺子量」，文字里的档位名同时变了，两者一致。
  const tierMin = tier.minFloors;
  const tierMax = next ? next.tier.minFloors : TARGET_TOP_FLOORS;
  const span = Math.max(1, tierMax - tierMin);
  const progress =
    pj.stage === 'idle'
      ? 0
      : pj.stage === 'topped'
        ? 100
        : Math.min(100, Math.round(((floors - tierMin) / span) * 100));

  // ── 分享链接进来 → 只读页 ──
  //
  // 必须在游戏界面之外判断：从分享链接打开的人看到的应该是「别人的一栋楼」，
  // 而不是自己的空白主屏。如果先渲染主屏再覆盖，他会先看到一栋自己的
  // 半成品楼，然后才被切换走 —— 那一下让人以为应用出错了。
  if (shareMode) {
    return (
      <SharedTownView
        onClose={() => {
          // 关掉分享视图 = 回到自己的应用。
          // 用 replaceState 而不是 pushState：他从分享链接来，
          // 按返回键应该回到分享来源，不是回到这个只读页。
          window.history.replaceState(null, '', window.location.pathname);
          setShareMode(false);
        }}
      />
    );
  }

  return (
    <div className="game-wrap">
      <div className="game-frame" style={{ width: cssW + 8 }}>
      <div className="game-stage" style={{ height: cssH }}>
        <GameScene
          stage={pj.stage}
          floors={pj.floors}
          completed={state.completedProjects}
          tick={tick}
          size={{ w: sceneW, h: sceneH }}
        />

        <TopBar
          name={pj.name}
          stageText={stageLabel(pj.stage)}
          completed={state.completedProjects}
          onMenu={() => setMenuOpen((v) => !v)}
          onTown={() => setSheet({ kind: 'zone', id: 'town' })}
          townCount={state.town.length}
        />

        <MenuDrawer
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          onPick={(id) => setSheet({ kind: 'zone', id })}
          onOpenMedals={() => setSheet({ kind: 'medals' })}
          onOpenFloors={() => setSheet({ kind: 'floors' })}
          onOpenData={() => setSheet({ kind: 'data' })}
        />
      </div>

      {/* 进度条从场景里移出来：之前盖住建筑 27% */}
      <div className="k-progress-strip">
        <span className="k-progress-strip-label">
          {tier.label} · {floors} 层
          {next
            ? <span className="k-tier-next">（这个形态还差 {next.need} 层长满）</span>
            : <span className="k-tier-next">（已到最高形态）</span>}
        </span>
        <ProgressCapsule value={progress} tone="cream" />
        <span className="k-progress-strip-val">{Math.round(progress)}%</span>
      </div>

      {/* 悬着的事放在主屏、进度条下面：
          这是这个产品每天要被用到的第一块，也是它和普通记录本的分界 ——
          镇子上记的是「做过的」，这条带子管的是「还没做的」。
          把它收进菜单里，等于让用户自己想起来去查有没有忘事，
          而记不住正是他们来这里的原因。 */}
      <LooseStrip />

      {/* 做成的事接在悬着的事下面 —— 这一对才是完整的：
          上面是「还没做的」，下面是「已经推进的」。
          只给上面那一半，清单就变成了罪证。 */}
      <DoneStrip />

      <BuildBox
        stage={pj.stage}
        onSubmitFloor={(title, note, evidence) => dispatch({ type: 'addFloor', title, note, evidence })}
        sources={state.sources.filter((s) => s.authState === 'granted' && s.permissions.read)}
        onStart={(name) =>
          dispatch({ type: 'startProject', name: name || pj.name })
        }
        onTopOut={() => {
          if (window.confirm(`封顶「${pj.name}」？完成后会计入 1 个勋章进度，且不能再加盖。`)) {
            dispatch({ type: 'topOut' });
          }
        }}
        onNewProject={() =>
          dispatch({ type: 'newProject', name: `项目 ${state.completedProjects + 2}` })
        }
      />
      </div>

      {/* ── 回看：整页，不是弹窗 ──
          之前它也挂在 .k-sheet 里，于是外面套着橙色标题条 + 圆角 + 投影，
          一页「标本簿」被装进一个 iOS 式弹窗，气质当场互相打掉。
          回看是「翻旧账」，它需要的是摊开的一整页，不是浮在上面的窗。
          其它面板（图书馆/工坊/档案馆/控制中心）仍然用 sheet ——
          它们是工具，工具做成窗是合理的。 */}
      {sheet?.kind === 'zone' && sheet.id === 'town' && (
        <div className="rv-layer">
          <TownPanel
            onBack={() => setSheet(null)}
            size={{ w: sceneW, h: sceneH }}
            scale={layout.scale}
          />
        </div>
      )}

      {sheet && !(sheet.kind === 'zone' && sheet.id === 'town') && (
        <div className="k-sheet-layer">
          <button className="k-drawer-scrim" aria-label="关闭" onClick={() => setSheet(null)} />
          <section className="k-sheet" role="dialog" aria-label="面板">
            <header className="k-sheet-head">
              <h2>
                {sheet.kind === 'medals'
                  ? '勋章陈列'
                  : sheet.kind === 'floors'
                    ? '楼层清单'
                    : sheet.kind === 'data'
                      ? '数据'
                      : ZONE_TITLE[sheet.id]}
              </h2>
              <button className="k-sheet-close" onClick={() => setSheet(null)} aria-label="关闭">
                ✕
              </button>
            </header>

            <div className="k-sheet-body">
              {sheet.kind === 'medals' && <MedalShelf completed={state.completedProjects} />}
              {sheet.kind === 'floors' && <FloorList />}
              {sheet.kind === 'data' && <DataPanel />}
              {sheet.kind === 'zone' && sheet.id === 'library' && <LibraryPanel />}
              {sheet.kind === 'zone' && sheet.id === 'workshop' && <WorkshopPanel />}
              {sheet.kind === 'zone' && sheet.id === 'archive' && <ArchivePanel />}
              {sheet.kind === 'zone' && sheet.id === 'control' && <ControlPanel />}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
