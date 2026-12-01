import { useEffect, useState } from 'react';
import { useApp } from '../data/AppCtx';
import { UsageBlock } from './UsageBlock';
import { storageInfo, clearState } from '../data/persist';
import { download } from '../lib/download';
import { liveEnds, droppedEnds } from '../scene/loose';
import { getInstallPrompt, isStandalone } from '../data/pwa';

/**
 * 数据面板 —— 回答用户唯一真正关心的那个问题：「我记的东西还在吗」。
 *
 * ── 为什么这个东西必须存在 ──
 * 对 ADHD 用户来说，最深的恐惧是「我记了，但它丢了」。
 * 一个不告诉他数据在哪的应用，他不敢往里放真正重要的事 ——
 * 于是这个记录本永远停在「试试看」的阶段，永远不会成为日用品。
 *
 * 所以这一屏不做设置项，只做三件事：
 *   1. 明确告诉他：数据在这台设备上，不在任何服务器
 *   2. 给他看一个具体的数字（多少条待办、多少栋楼、多少字节）
 *   3. 给一个「装到主屏」的入口 —— 装进主屏才真的不会忘
 *
 * ── 为什么没有「云同步」开关 ──
 * 因为还没有云。放一个灰着的开关等于承诺一个不存在的东西，
 * 而 R5 明确禁止在 MVP 里出现账户/订阅/同步。将来真做的时候再加。
 */

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} 字节`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function fmtWhen(iso: string | null): string {
  if (!iso) return '还没保存过';
  const d = new Date(iso);
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return '刚刚保存';
  if (mins < 60) return `${mins} 分钟前保存`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前保存`;
  return `${Math.floor(hours / 24)} 天前保存`;
}

export function DataPanel() {
  const { state } = useApp();
  const [info, setInfo] = useState(storageInfo);
  const [installable, setInstallable] = useState(() => getInstallPrompt() !== null);
  const [installed, setInstalled] = useState(isStandalone);
  const [confirming, setConfirming] = useState(false);

  // 每秒刷新一次「多久前保存」，让用户看到它是活的
  useEffect(() => {
    const id = window.setInterval(() => {
      setInfo(storageInfo());
      setInstallable(getInstallPrompt() !== null);
      setInstalled(isStandalone());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const live = liveEnds(state.loose);
  const dropped = droppedEnds(state.loose);
  const open = live.filter((e) => !e.doneAt).length;
  const done = live.filter((e) => e.doneAt).length;

  return (
    <div className="dp">
      {/* 一句话说清「还在」，并且给一个视觉信号。
          读字才能确认的状态，对抗不了「我记了但它可能丢了」这种焦虑 ——
          而焦虑正是用户不敢往里放真东西的原因。 */}
      <div className="dp-hero">
        <div className="dp-state">
          <span className={`dp-mark ${info.exists ? 'is-ok' : 'is-none'}`} aria-hidden>
            {info.exists ? '✓' : '·'}
          </span>
          {info.exists ? '已保存在这台设备的浏览器里' : '还没有存档'}
        </div>
        <div className="dp-when">{fmtWhen(info.savedAt)}</div>
      </div>

      {/* 三格，不带「数据大小」：
          前三格是「我把多少东西放进来了」，用户看得懂也用得上；
          字节数是技术指标，混在这里只会造成反向焦虑
          （3.6 KB 太小，反而让人怀疑「是不是没存上」）。
          字节数挪到最底部的小字里，给需要它的人。 */}
      <dl className="dp-stats">
        <div>
          <dt>悬着的事</dt>
          <dd>
            {open}
            <small>件</small>
          </dd>
        </div>
        <div>
          <dt>已做完</dt>
          <dd>
            {done}
            <small>件</small>
          </dd>
        </div>
        <div>
          <dt>小镇的楼</dt>
          <dd>
            {state.town.length}
            <small>栋</small>
          </dd>
        </div>
      </dl>

      {/* 划掉的单独一行小字，不进三格统计 ——
          它不是「成绩」，是归档。但用户有权知道它还在。 */}
      {dropped.length > 0 && (
        <p className="dp-dropped">
          另有 {dropped.length} 件已划掉，记录保留着（不当成数据删掉）。
        </p>
      )}

      {/* 这里原来还有一段「数据只在这台设备的浏览器里，不上传到任何服务器」——
          删掉了。顶部状态框已经说过「在这台设备的浏览器里」，
          同一屏同一句承诺说两遍，中间还隔着一排数字，
          读起来像两个不同的保证。
          风险提示挪到最底部字节数那一行，和「没有云同步」写在一起，
          只在用户想深究时才看到。 */}

      {/* 「留一份在别处」必须有出口，否则就是空话。
          导出成人类可读的 Markdown，而不是 JSON ——
          用户就算不再用这个应用，那份文件也还看得懂、
          还能粘进任何笔记软件。这比「备份文件」有用得多。 */}
      <div className="dp-backup">
        <button
          className="dp-backup-btn"
          onClick={() => {
            const lines: string[] = [];
            lines.push('# Own Town 备份');
            lines.push('');
            lines.push(`导出时间：${new Date().toLocaleString('zh-CN')}`);
            lines.push('');
            // 导出用 liveEnds：划掉的属于归档数据，不该出现在给人看的备份里。
            const openEnds = live.filter((e) => !e.doneAt);
            const finished = live.filter((e) => e.doneAt);
            lines.push(`## 悬着的事（${openEnds.length} 件）`);
            lines.push('');
            if (openEnds.length === 0) lines.push('（没有）');
            for (const e of openEnds) {
              lines.push(`- [ ] ${e.title}`);
              if (e.note) lines.push(`      ${e.note}`);
            }
            lines.push('');
            lines.push(`## 已做完（${finished.length} 件）`);
            lines.push('');
            if (finished.length === 0) lines.push('（没有）');
            for (const e of finished) {
              lines.push(`- [x] ${e.title}`);
              if (e.note) lines.push(`      ${e.note}`);
            }
            if (state.town.length > 0) {
              lines.push('');
              lines.push(`## 小镇的楼（${state.town.length} 栋）`);
              lines.push('');
              for (const b of state.town) {
                lines.push(`### ${b.name}（${b.floors} 层）`);
                for (const r of b.records) {
                  lines.push(`- 第 ${r.index} 层：${r.title}`);
                  if (r.note) lines.push(`  ${r.note}`);
                }
                lines.push('');
              }
            }
            download(
              `own-town-备份-${new Date().toISOString().slice(0, 10)}.md`,
              lines.join('\n'),
            );
          }}
        >
          导出一份备份（Markdown）
        </button>
        <p className="dp-backup-hint">
          纯文本，可以粘进任何笔记软件，或者存到网盘。
        </p>

        {/* 两个按钮的分工必须说清，否则用户不知道下哪个：
            Markdown 给人看，JSON 给应用读回来。 */}
        <div className="dp-transfer">
          <button
            className="dp-transfer-btn"
            onClick={() => {
              const env = {
                version: 1,
                savedAt: new Date().toISOString(),
                clock: state.clock,
                state: { ...state, selectedZone: null, folk: [] },
              };
              download(
                `own-town-备份-${new Date().toISOString().slice(0, 10)}.json`,
                JSON.stringify(env, null, 2),
                'application/json;charset=utf-8',
              );
            }}
          >
            导出可恢复的备份（JSON）
          </button>

          {/* 导入：有出口就必须有入口。
              只有导出没有导入，那份备份只能「救出尸体」，接不回去 ——
              用户换了设备还得照着手打一遍，等于没有备份。 */}
          <label className="dp-transfer-btn dp-import">
            从 JSON 备份恢复
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (ev) => {
                const file = ev.target.files?.[0];
                if (!file) return;
                try {
                  const text = await file.text();
                  const env = JSON.parse(text);
                  const count = Array.isArray(env?.state?.loose) ? env.state.loose.length : 0;
                  if (!env?.state) throw new Error('文件里没有 state');
                  if (
                    !window.confirm(
                      `将用这份备份覆盖当前数据。\n备份里有 ${count} 条待办。\n当前的 ${open + done} 条待办会被替换。`,
                    )
                  ) {
                    ev.target.value = '';
                    return;
                  }
                  window.localStorage.setItem('own-town/v1', JSON.stringify(env));
                  window.location.reload();
                } catch (err) {
                  window.alert(`这份文件读不了：${(err as Error).message}`);
                } finally {
                  ev.target.value = '';
                }
              }}
            />
          </label>
        </div>
      </div>

      {!installed && (
        <div className="dp-install">
          {installable ? (
            <button
              className="dp-install-btn"
              onClick={async () => {
                const p = getInstallPrompt();
                if (!p) return;
                const ok = await p.prompt();
                if (ok) setInstalled(true);
              }}
            >
              装到主屏幕
            </button>
          ) : (
            // iOS Safari 没有程序化安装。
            // 与其给一个按不动的按钮，不如直接教他怎么做 ——
            // 一句准确的说明比一个假按钮有用。
            <p className="dp-install-hint">
              在 Safari 里点「分享」→「添加到主屏幕」，之后就能像 App 一样打开，
              断网也能用。
            </p>
          )}
        </div>
      )}

      {installed && <p className="dp-installed">已经从主屏幕打开。</p>}

      {/* 使用数据放在最后 —— 它不是「你的笔记」，是「你的使用痕迹」。
          摆在笔记统计下面，层级对了：先是你写的东西，后是记录你的东西。 */}
      <UsageBlock />

      {/* 分享面板说明只在「已装到主屏」时才有意义 ——
          没装的话系统分享菜单里根本不会出现 Own Town。 */}
      {installed && (
        <div className="dp-share">
          <b>从别处直接分享进来</b>
          <p>
            在任何一个应用里看到一句话，点「分享」→ 选 Own Town，
            它会直接变成一件悬着的事。不用先打开应用。
          </p>
        </div>
      )}

      {/* 字节数挪到这里：它是技术指标，只对想确认「真的写进去了」的人有用。
          放在正文里会让人盯着一个 3.6 KB 怀疑人生。 */}
      <p className="dp-bytes">
        {info.exists ? `存档 ${fmtBytes(info.bytes)}` : '尚无存档'} · 格式 v1 ·
        没有云同步，清除浏览器数据会丢
      </p>

      {/* 危险动作放在最底，并且要二次确认。
          ADHD 用户容易误触，而这个按钮会删掉他所有记录。 */}
      <div className="dp-danger">
        {confirming ? (
          <>
            <p className="dp-danger-q">
              确定清空？这会删掉全部 {open + done} 条待办和 {state.town.length} 栋楼，无法撤销。
            </p>
            <div className="dp-danger-row">
              <button
                className="dp-danger-yes"
                onClick={() => {
                  clearState();
                  window.location.reload();
                }}
              >
                确定清空
              </button>
              <button className="dp-danger-no" onClick={() => setConfirming(false)}>
                算了
              </button>
            </div>
          </>
        ) : (
          <button className="dp-danger-btn" onClick={() => setConfirming(true)}>
            清空所有数据
          </button>
        )}
      </div>
    </div>
  );
}
