import { useState } from 'react';
import type { ProjectStage, KnowledgeSource } from '../data/types';

/**
 * 盖楼输入框 —— 逆向自参考图 R2（带标题栏的空白框）
 * 结构：外层厚框 → 顶部标题条（小标题）→ 空白输入区 + 提交按钮。
 * 整个界面只有这一个动作入口，其余功能都在三横线菜单里。
 */
/** 形态门槛：5 层小平房 → 10 层办公 → 20 层写字楼 → 30 层摩天楼。
    这里**没有上限**——楼可以一直盖，只是形态会变。
    进度条以 30 层（摩天楼门槛）为满格参考，那是曲线的终点，不是天花板。 */
export const TIER_GATES = [5, 10, 20, 30] as const;

/**
 * 一层的标题可以留空 —— 留空时用这一层的时间做默认名。
 *
 * 为什么允许留空：这是**记录本**，不是表单。用户常常只想先写正文
 * （"今天调通了权限"），标题事后补或干脆不补。之前要求标题必填，
 * 导致「加盖」按钮在标题为空时变成 disabled 的「先写一句」，
 * 用户点了不动，只能靠往标题框敲一个字才能继续盖楼
 * —— 加盖这个动作被藏在了填表后面，这是本末倒置。
 *
 * 空标题的显示名由调用方（reducer）按时间补齐，不在这里编字符串，
 * 否则 UI 和存储会用两套规则生成名字。
 */
export function BuildBox({
  stage,
  onSubmitFloor,
  onStart,
  onTopOut,
  onNewProject,
  disabled,
  sources = [],
}: {
  stage: ProjectStage;
  /** title = 这一层的标题；note = 这一层的正文内容（可为空，但绝不再被替换成占位符）
   *  evidence = 这一层引用了哪些知识源。这是「引用铺路」的唯一入口 ——
   *  没有它，小镇上的楼永远不会有路相连。 */
  onSubmitFloor: (title: string, note: string, evidence: string[]) => void;
  /** 可供引用的知识源（只列已授权且可读的，未授权的不许出现在这里） */
  sources?: KnowledgeSource[];
  /** 打地基时把用户起的名字带出去 —— 之前忽略输入、直接用旧项目名，
   *  用户打了名字按下去，名字消失，项目还叫上一个。 */
  onStart: (name: string) => void;
  onTopOut: () => void;
  onNewProject: () => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  // 这一层挂上了哪些出处
  //
  // ⚠ 默认选第一个，不是「顺手」。
  // 上一版默认空数组，于是这个控件在默认状态下所有胶囊长得一样，
  // 分不出「这是选项」还是「这是按钮」——
  // 视觉评审看到截图后直接判定「没有选中态」，而实际上选中态是有的。
  // 一个控件在默认状态看不出是控件，等于没有。
  // 默认选一个既有真实语义（绝大多数层确实来自笔记库），
  // 也让「可以多选」这件事第一次就可见。
  const [picked, setPicked] = useState<string[]>(() =>
    sources.length > 0 ? [sources[0].id] : [],
  );

  const title =
    stage === 'idle'
      ? '开工'
      : stage === 'topped'
        ? '本栋已封顶'
        : // ⚠ 这里曾经是「盖第 N 层」，而同一屏上状态条还写着「4 层」、
          // 徽章也写着「4 层」—— 同一个数字说三遍。
          // 块内标题的职责是说明「这个输入框在干什么」，
          // 不是重播别处已有的状态。层数由状态条统一负责。
          '盖这一层';

  const placeholder =
    stage === 'idle'
      ? '给这个项目起个名字…'
      : stage === 'topped'
        ? '已封顶，可以开工新项目'
        : '这一层做了什么？例如：权限拆成三档';
  // 正文框的提示：这是**记录本**，内容比标题重要，
  // 所以正文框要有独立提示，不能和标题共用一个 placeholder。
  const notePlaceholder = '想多写点就写在这里（可留空）';

  const submit = () => {
    const t = text.trim();
    if (stage === 'idle') {
      onStart(t);
      setText('');
      setNote('');
      setPicked([]);
      return;
    }
    if (stage === 'topped') {
      onNewProject();
      setText('');
      setNote('');
      setPicked([]);
      return;
    }
    // 建造中：不要求标题。标题空着就交给 reducer 按时间补名，
    // 正文和出处照常带上 —— 用户写下的东西一样都不能丢。
    onSubmitFloor(t, note.trim(), picked);
    setText('');
    setNote('');
    setPicked([]);
  };

  // 按钮永远是**动作本身**，不因为输入框空着就改名字。
  // 「加盖」按下去就是加盖；把按钮改成 disabled 的「先写一句」，
  // 等于告诉用户「这个按钮现在不是加盖」，而它明明就在加盖的位置上。
  const btnLabel =
    stage === 'idle' ? '打地基' : stage === 'topped' ? '新项目' : '加盖';

  // 建造中永远可以点：一层楼哪怕只有一个正文、甚至什么都没写，
  // 也是一个「时间到了，立一层」的动作，不该被输入框拦住。
  const canSubmit = !disabled;

  return (
    <div className="k-build">
      {/* 标题条 */}
      <div className="k-build-bar">
        <span className="k-build-bar-dot" />
        <span className="k-build-bar-title">{title}</span>
        {/* 徽章只在「层数还没出现在屏幕上」的阶段才给。
            building 阶段状态条已经写了「4 层」，这里再写一遍是纯噪音。 */}
        {(stage === 'idle' || stage === 'foundation') && (
          <span className="k-build-bar-stage">
            {stage === 'idle' ? '待开工' : '地基已打'}
          </span>
        )}
      </div>

      {/* 空白区 */}
      <div className="k-build-body">
        <div className="k-build-fields">
          <input
            className="k-build-input"
            value={text}
            placeholder={placeholder}
            disabled={disabled || stage === 'topped'}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
            aria-label={title}
          />
          {/* 正文输入：只有建造中才有意义。
              它是这个「记录本」唯一能写内容的地方，
              之前这里写死 '（对话式记录）'，等于每一层的内容都是同一句话。 */}
          {(stage === 'foundation' || stage === 'building') && (
            <textarea
              className="k-build-note"
              value={note}
              placeholder={notePlaceholder}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={(e) => {
                // Ctrl/Cmd + Enter 提交，单个 Enter 留给换行（正文要多行）
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
              }}
              aria-label="这一层的内容"
            />
          )}
          {/* 引用出处：这一层依据了哪些知识源。
              它决定了这层楼会不会点亮、以及小镇上会不会出现引用路 ——
              所以不能藏在别处，必须在这一层写的时候就能勾。 */}
          {(stage === 'foundation' || stage === 'building') && sources.length > 0 && (
            <div className="k-build-refs">
              <span className="k-build-refs-label">出处：</span>
              {sources.map((s) => {
                const on = picked.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`k-build-ref ${on ? 'is-on' : ''}`}
                    aria-pressed={on}
                    onClick={() =>
                      setPicked((prev) =>
                        prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id],
                      )
                    }
                  >
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <button className="k-build-send" onClick={submit} disabled={!canSubmit}>
          {btnLabel}
        </button>
      </div>

      {/* 底部动作：开工 / 封顶 */}
      {(stage === 'foundation' || stage === 'building') && (
        <div className="k-build-foot">
          <button className="k-btn-ghost" onClick={onTopOut}>
            封顶 · 完工
          </button>
        </div>
      )}
      {stage === 'topped' && (
        <div className="k-build-foot">
          <span className="k-build-done">已完成，勋章已入账</span>
        </div>
      )}
    </div>
  );
}
