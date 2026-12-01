import { useState } from 'react';
import { useApp } from '../data/AppCtx';
import { TownScene, TOWN_W, TOWN_H } from './TownScene';
import { explorerFor, explorerLabel, explorerProgress } from '../scene/explorer';
import { STEP_TEXT, taskSourceCount } from '../data/store';
import { qualityOf } from '../scene/quality';
import { linksOf, busiestSources } from '../scene/streets';
import { digestOf, feelOf } from '../scene/review';
import type { TownBuilding } from '../data/types';
import { ShareRow } from './ShareRow';

/**
 * 我的小镇 —— 所有已封顶项目的落成地，也是「回看」的唯一入口。
 *
 * ── 这一次改版要解决的问题 ──
 * 原版是一张楼列表 + 一段成色文案。楼多了以后它退化成「什么都没藏起来」，
 * 但它一个问题也不回答：我这段时间干了什么？哪栋是凑数的？停在哪儿了？
 *
 * 现在顶部先给一句话摘要（digestOf），因为**打开回看页的人想先要一句结论，
 * 不是先要一个目录**。摘要下才是镇子和楼。
 *
 * ── 为什么楼卡片长这样 ──
 * 每栋楼是一个「标本卡」：左边一条质感色条（feelOf），中间名字和时间，
 * 右边一句成色。色条不是装饰 —— 它和画布上楼的立面是同一套判据，
 * 所以「卡片说这栋虚」和「画面上这栋没有窗」永远是同一件事。
 */
export function TownPanel({
  onBack,
  size,
  scale,
}: {
  onBack: () => void;
  /** 用**和工地完全相同的逻辑尺寸**，两屏切换时不会出现缩放跳变 */
  size?: { w: number; h: number };
  /** 和工地同一个整数倍 */
  scale?: number;
}) {
  const { state, tick } = useApp();
  const [activeId, setActiveId] = useState<string | null>(null);
  // 最近一个任务：它就是小镇里那个探索者
  const activeTask = state.tasks[0] ?? null;
  // 真实数据：分母取 STEP_TEXT 长度，记忆点数取报告的 sourceIds，
  // 源 id 列表给画布用来判定该进哪栋楼。
  const srcCount = activeTask ? taskSourceCount(state, activeTask) : 0;
  const srcIds = activeTask?.reportId
    ? (state.reports.find((r) => r.id === activeTask.reportId)?.sourceIds ?? [])
    : [];
  const explorer = activeTask
    ? explorerFor(activeTask.status, activeTask.steps.length, STEP_TEXT.length, srcCount)
    : null;
  // 引用路：镇上哪两栋楼引用了同一个源。
  const links = linksOf(state.town);
  const hubs = busiestSources(state.town);

  // 本周摘要。now 用 state.clock —— 这个应用的「现在」是它自己的模拟时钟，
  // 用 new Date() 会让摘要里的「几天前」和楼层时间戳对不上。
  const digest = digestOf(state.town, state.clock);

  return (
    <div className="rv">
      {/* 页码与收起：整页不是弹窗，所以不写「✕」，写「合上」 */}
      <div className="rv-toolbar">
        <button className="rv-close" onClick={onBack}>
          合上
        </button>
        <span className="rv-folio-top">第 {String(digest.buildings).padStart(2, '0')} 号册页</span>
      </div>

      {/* ── 摘要：打开回看先给一句结论 ── */}
      <header className="rv-head">
        <div className="rv-mast">
          <span className="rv-folio">卷 · {String(digest.buildings).padStart(2, '0')}</span>
          <h2 className="rv-title">回看</h2>
          <span className="rv-count">
            {digest.buildings === 0
              ? '还没有楼'
              : `${digest.buildings} 栋 · ${digest.floors} 层`}
          </span>
        </div>
        <ul className="rv-notes">
          {digest.notes.map((n, i) => (
            <li key={i} className={`rv-note rv-note-${n.tone}`}>
              {n.text}
            </li>
          ))}
        </ul>
      </header>

      {/* ── 镇子：楼的实际形态 ── */}
      <figure className="rv-plate">
        <div className="town-wrap">
          <TownScene
            town={state.town}
            folk={state.folk}
            tick={tick}
            activeId={activeId}
            onPick={setActiveId}
            activeTask={activeTask}
            srcCount={srcCount}
            srcIds={srcIds}
            size={size ?? { w: TOWN_W, h: TOWN_H }}
            scale={scale}
          />
        </div>
        {/* 图版说明：档案里的图都有编号和图注，不是漂浮的插画 */}
        <figcaption className="rv-plate-cap">
          图版 一 · {state.town.length === 0 ? '空地' : `${state.town.length} 栋已封顶`}
          {digest.latestToppedAt && ` · 最近 ${fmt(digest.latestToppedAt)}`}
        </figcaption>
      </figure>

      {/* 图例：没有图例的图版只是插画。
          这一条同时干三件事：
            · 把图上的编号 ①②③ 对到具体楼名
            · 给出「扎实/一半一半/偏薄/空壳」的色键
            · 和下面卡片左端的牌子用同一枚标记，互指关系不用解释 */}
      {state.town.length > 0 && (
        <ul className="rv-legend" aria-label="图例：编号与成色">
          {state.town.map((b, idx) => {
            const feel = feelOf(b);
            return (
              <li key={b.id} className="rv-legend-row">
                <span className="rv-card-no rv-legend-no">{idx + 1}</span>
                <span className={`rv-legend-swatch rv-spine-${feel}`} aria-hidden />
                <span className="rv-legend-name">{b.name}</span>
                <span className={`rv-legend-grade rv-grade-${feel}`}>{feelLabel(feel)}</span>
              </li>
            );
          })}
        </ul>
      )}

      {/* 探索者状态条：任务在小镇里的可读表达 */}
      {explorer && explorer.phase !== 'idle' && (
        <div className="town-explorer">
          <span className="town-explorer-dot" />
          <span className="town-explorer-text">
            「{activeTask?.title}」的探索者：{explorerLabel(explorer)}（{explorerProgress(explorer)}%）
          </span>
        </div>
      )}

      {state.town.length > 1 && (
        <p className="town-streets">
          {links.length === 0
            ? '楼与楼之间还没有路 —— 当两栋楼引用了同一个知识源，它们之间就会铺出一条路。'
            : `楼与楼之间有 ${links.length} 条引用路，来自 ${
                hubs.length
              } 个被多栋楼共同引用的源。路越粗，共同引用越多。`}
        </p>
      )}

      {/* ── 楼：标本卡 ── */}
      {state.town.length === 0 ? (
        <div className="rv-empty">
          <p>这里还没有楼。</p>
          <p className="rv-empty-sub">
            回去把一栋楼盖到封顶，它就会出现在这里 —— 连同每一层的原文。
          </p>
          <button className="rv-empty-btn" onClick={onBack}>
            回去盖楼
          </button>
        </div>
      ) : (
        <>
        {/* 图版二是著录表 —— 档案语法在图注之后必须延续下去，
            否则页面从「图版一」滑进一块普通列表，语言自己就断了 */}
        <p className="rv-plate-cap rv-plate-cap-2">图版 二 · 逐栋著录</p>
        <ul className="rv-list">
          {state.town.map((b, idx) => {
            const isActive = b.id === activeId;
            const q = qualityOf(b);
            const feel = feelOf(b);
            const folk = state.folk.filter((f) => f.homeId === b.id);
            return (
              <li key={b.id} className={`rv-card rv-card-${feel} ${isActive ? 'is-open' : ''}`}>
                <button
                  className="rv-card-btn"
                  onClick={() => setActiveId(isActive ? null : b.id)}
                  aria-expanded={isActive}
                >
                  {/* 序号：和图版上钉在楼脚的那块牌子是同一个数 ——
                      两边对得上，图版才从壁纸变成索引 */}
                  {/* 编号必须和图版上那块小牌**完全一致**（1/2/3，不补零）——
                      之前画布是 1/2/3、卡片是 01/02/03，同一批楼两套编号，
                      而编号存在的唯一意义就是能对上。 */}
                  <span className="rv-card-no">{idx + 1}</span>
                  {/* 质感条：和画布上立面的窗/裂缝同一套判据 */}
                  <span className={`rv-spine rv-spine-${feel}`} aria-hidden />
                  <span className="rv-card-main">
                    <span className="rv-card-title-row">
                      <span className="rv-card-name">{b.name}</span>
                      {/* 成色印章跟着标题走，不占右侧操作位。
                          放在最右端时它读起来像「筛选按钮」，
                          一颗按钮就能把整页从著录条目拽回设置列表。 */}
                      <span className={`rv-seal rv-seal-${feel}`}>{feelLabel(feel)}</span>
                    </span>
                    <span className="rv-card-meta">
                      {b.floors} 层 · 封顶 {fmt(b.toppedAt)}
                      {folk.length > 0 && ` · ${folk.length} 位居民`}
                    </span>
                  </span>
                </button>

                {isActive && (
                  <>
                    <BuildingRecords b={b} folk={folk} />
                    {/* 分享入口放在楼展开之后 ——
                        它需要先看到内容，才可能有「这个值得发出去」的念头。
                        放在折叠态上等于让用户先猜这楼里有什么。 */}
                    <ShareRow building={b} />
                  </>
                )}
                {!isActive && <p className="rv-card-line">{q.label}</p>}
              </li>
            );
          })}
        </ul>
        </>
      )}

      <div className="rv-foot">
        <button className="rv-foot-btn" onClick={onBack}>
          回去盖楼
        </button>
      </div>
    </div>
  );
}

/** 一栋楼的楼层回顾 —— 就是它当年盖的每一层原文 */
function BuildingRecords({ b, folk }: { b: TownBuilding; folk: Array<{ id: string; name: string }> }) {
  return (
    <div className="rv-records">
      <div className="rv-records-head">
        共 {b.floors} 层
        {folk.length > 0 && <span className="rv-records-folk"> · 住在里面的：{folk.map((f) => f.name).join('、')}</span>}
      </div>
      <ol className="rv-records-list">
        {b.records.map((rec) => {
          // 每层按它自己的成色上不同底色 —— 一眼扫过去就能看出哪几层是实的
          const grade = rec.evidence?.sourceIds?.length
            ? 'solid'
            : rec.note
              ? 'plain'
              : 'bare';
          return (
            <li key={rec.id} className={`rv-rec rv-rec-${grade}`}>
              <span className="rv-rec-idx">{rec.index}</span>
              <span className="rv-rec-body">
                <b className="rv-rec-title">{rec.title}</b>
                {rec.note && <span className="rv-rec-note">{rec.note}</span>}
                <span className="rv-rec-at">
                  {/* 每层标出它为什么是实心/空心 —— 用户能看到判据，不是黑箱 */}
                  {grade === 'solid'
                    ? `挂了 ${rec.evidence!.sourceIds!.length} 处出处`
                    : grade === 'plain'
                      ? '有正文，但没挂出处'
                      : '只有标题'}
                  <span className="rv-rec-dot">·</span>
                  {fmt(rec.at)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function feelLabel(f: ReturnType<typeof feelOf>): string {
  return { rich: '扎实', mixed: '一半一半', light: '偏薄', empty: '空壳' }[f];
}

function fmt(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}
