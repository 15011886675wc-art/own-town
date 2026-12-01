import { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { AppState } from './types';
import { initialState } from './seed';
import { reducer, type Action } from './store';
import { loadState, saveState } from './persist';
import { readShareFromUrl, parseShared, stripShareParams } from '../scene/share';
import { track } from './analytics';

/** 某件事搁了几天（向上取整到天）。埋点里唯一需要计算的数字。 */
function daysBetween(iso: string): number {
  const a = Date.parse(iso);
  if (Number.isNaN(a)) return 0;
  return Math.max(0, Math.floor((Date.now() - a) / 86400000));
}

interface Ctx {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  /** 演示运行器：只有当任务处于 running 时才推进，停止后不再推进 */
  autoAdvance: boolean;
  setAutoAdvance: (v: boolean) => void;
  /** 像素画布动画节拍。只在有动画需要时递增，避免无谓重渲染整棵树。 */
  tick: number;
}

const AppCtx = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用');
  return ctx;
}

export function useAppState(): AppState {
  return useApp().state;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  // 用 lazy init 读存档：只读一次，不能在 useReducer 的第二参数里
  // 每次都调 loadState() —— 那会每次渲染都解析一遍 JSON。
  const [state, dispatch] = useReducer(reducer, initialState, (seed) => loadState() ?? seed);
  // 默认关闭：产品主张「不替用户做主」，任务推进也该由用户点。
  // 打开后每 1.6s 走一步，仍随时可停止。
  const [autoAdvance, setAutoAdvance] = useReducer((_: boolean, v: boolean) => v, false);

  // 像素动画节拍：约 8fps。
  //
  // 之前这里的条件是「四个阶段之一」，而四个阶段刚好是全部阶段 ——
  // 条件恒为真，画布**永不停歇**地每秒重绘 8 次：云在飘、塔吊在转、
  // 楼顶的小旗在抖。用户往输入框里打字时，眼睛的余光里整幅画一直在动，
  // 读起来就像是「我一打字，楼就在变」，而实际上楼层数一个字都没动。
  //
  // 记录本的主界面应该安静，所以节拍只在两个条件同时成立时才走：
  //   1. 工坊里**真的**有任务在 running（探索者真的在走，对应 R3）
  //   2. 用户没有正在输入
  //
  // 输入状态用文档级焦点判断，不塞进数据层：
  // 焦点是 UI 的临时状态，不是记录本要存的东西。
  const [tick, setTick] = useState(0);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const isField = (el: Element | null) =>
      !!el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        (el as HTMLElement).isContentEditable);
    const onFocus = () => setTyping(isField(document.activeElement));
    const onBlur = () => setTyping(isField(document.activeElement));
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onBlur);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onBlur);
    };
  }, []);

  const taskRunning = state.tasks.some((t) => t.status === 'running');
  const animating = taskRunning && !typing;

  useEffect(() => {
    if (!animating) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 125);
    return () => window.clearInterval(id);
  }, [animating]);

  // 用 ref 保存最新 state，避免 interval 因闭包读到旧值
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!autoAdvance) return;
      const running = stateRef.current.tasks.find((t) => t.status === 'running');
      if (!running) return;
      dispatch({ type: 'advanceTask', taskId: running.id });
    }, 1600);
    return () => window.clearInterval(id);
  }, [autoAdvance]);

  // ── 分享面板捕捉 ──
  //
  // 用户从任何应用分享一句话到 Own Town 时，系统会把应用以
  // ?st=标题&sx=正文&su=链接 打开（参数名见 manifest 的 share_target）。
  // 这里在挂载时读一次，转成一条「悬着的事」，然后把参数从地址栏抹掉。
  //
  // ── 为什么必须抹掉 ──
  // 参数留在 URL 上，用户刷新一次就会再记一条重复的待办。
  // 而且真正的待办里出现重复条目是最伤信任的一类 bug ——
  // 用户会开始怀疑「它到底记了几遍」。
  //
  // ── 为什么用 ref 而不是 state 做闸门 ──
  // StrictMode 下 effect 会跑两次。用 state 做闸门时第二次跑之前
  // state 还没更新，会记两条。ref 是同步的，能在第一次就锁住。
  const shareHandled = useRef(false);
  useEffect(() => {
    if (shareHandled.current) return;
    shareHandled.current = true;

    const raw = readShareFromUrl(window.location.search);
    if (!raw) return;

    const payload = parseShared(raw);
    // 无论解析成功与否都要清参数 —— 否则刷新会反复处理同一份垃圾
    stripShareParams();
    if (!payload) return;

    dispatch({ type: 'addLoose', title: payload.title, note: payload.note });
  }, []);

  // ── 自动保存 ──
  //
  // 为什么节流到 400ms 而不是「每次 dispatch 都写」：
  //   1. 打字框每按一个键就是一次 dispatch，逐键写 localStorage
  //      会让输入明显发涩（localStorage 是同步阻塞的）。
  //   2. 序号/时钟每变一次都写，等于把磁盘当内存用。
  // 400ms 足够短（用户感知不到丢失），又足够长（一次输入只写一次）。
  //
  // 为什么还要在页面隐藏时强制写一次：
  //   用户在手机上「切走」应用时不会触发 unmount，
  //   visibilitychange 是最后一道保险 —— 没有它，
  //   切走前最后 400ms 内的输入会丢，而那往往正是用户刚写完的那一条。
  const saveTimer = useRef<number | null>(null);
  const dirty = useRef(false);

  useEffect(() => {
    dirty.current = true;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveState(stateRef.current);
      dirty.current = false;
      saveTimer.current = null;
    }, 400);
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    };
  }, [state]);

  useEffect(() => {
    const flush = () => {
      if (!dirty.current) return;
      saveState(stateRef.current);
      dirty.current = false;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    // pagehide 覆盖 iOS Safari：它不一定触发 visibilitychange
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  // ── 埋点：唯一的调用点 ──
  // （stateRef 在上面已经维护了 —— 它本来用于避免 interval 读到旧 state，
  //   埋点需要「动作发生前」的 state 来算搁置天数，正好共用同一个。）
  //
  // 为什么包在 dispatch 上，而不是让每个组件自己调 track()：
  //   1. 组件会越来越多，每一处都是漏记或多记的机会；
  //   2. 只有在这里才同时拿得到「动作」和「动作发生时的完整 state」——
  //      比如「碰一下」时要算它搁了几天，那需要 touchedAt 的旧值；
  //   3. 哪些事件记、记什么数字，集中一处才审得清（这段是唯一会被
  //      质疑「你们收集了什么」的代码，它必须一眼看完）。
  //
  // ── 刻意不记的东西 ──
  // 用户写的任何文字都不进埋点。只记动作名和数字。
  // 一条待办叫「去查抑郁症诊断」这种内容一旦外流，代价由用户承担、
  // 收益归我们，这个交换不成立。
  const trackedDispatch = useMemo<React.Dispatch<Action>>(() => {
    return (action: Action) => {
      const s = stateRef.current;
      try {
        switch (action.type) {
          case 'addLoose':
            // open 记的是「动作发生后」还悬着的件数 ——
            // 这个数比「总共记了多少」有用：它说明积压到了什么程度。
            track('add_loose', {
              open: s.loose.filter((e) => !e.doneAt && !e.droppedAt).length + 1,
            });
            break;
          case 'touchLoose': {
            const e = s.loose.find((x) => x.id === action.id);
            track('touch_loose', {
              days: e ? daysBetween(e.touchedAt) : undefined,
              touchCount: (e?.touchCount ?? 0) + 1,
            });
            break;
          }
          case 'startedLoose': {
            const e = s.loose.find((x) => x.id === action.id);
            track('start_loose', { days: e ? daysBetween(e.touchedAt) : undefined });
            break;
          }
          case 'finishLoose': {
            const e = s.loose.find((x) => x.id === action.id);
            track('finish_loose', { days: e ? daysBetween(e.touchedAt) : undefined });
            break;
          }
          case 'dropLoose': {
            const e = s.loose.find((x) => x.id === action.id);
            track('drop_loose', { days: e ? daysBetween(e.touchedAt) : undefined });
            break;
          }
          case 'undoDropLoose':
            track('undo_drop');
            break;
          case 'renameLoose':
            track('rename_loose');
            break;
          case 'addFloor':
            track('add_floor', { floors: s.project.floors.length + 1 });
            break;
          case 'topOut':
            track('top_out', { floors: s.project.floors.length });
            break;
          case 'newProject':
            track('new_project');
            break;
          default:
            // 其余动作不记 —— 埋点表里没有的，一律不收集。
            break;
        }
      } catch {
        /* 埋点绝不能影响真实动作 */
      }
      dispatch(action);
    };
  }, []);

  const value = useMemo<Ctx>(
    () => ({ state, dispatch: trackedDispatch, autoAdvance, setAutoAdvance, tick }),
    [state, trackedDispatch, autoAdvance, tick],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
