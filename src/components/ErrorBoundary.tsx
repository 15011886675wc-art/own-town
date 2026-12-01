import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * 错误边界 —— 最后一道保险。
 *
 * ── 为什么必须有 ──
 * 这个应用的数据来自 localStorage，而 localStorage 可以被任何东西改坏：
 * 用户手动改、别的标签页写错、浏览器同步出问题、旧版本残留。
 * 任何一处坏数据导致渲染抛异常，React 会把整棵树卸载掉，
 * 用户看到的是**一片空白**——没有报错、没有提示、什么都没有。
 *
 * 对一个 ADHD 用户来说，这是最糟的结局：
 * 他不知道发生了什么，只会判断「这个应用坏了」，然后再也不打开。
 * 而实际上数据可能一字没丢。
 *
 * 所以这里做两件事：
 *   1. 不让白屏 —— 至少说清楚发生了什么
 *   2. 给一条出路 —— 一键导出原始数据（哪怕应用读不懂，也别丢）
 *
 * ── 为什么不自动清空重来 ──
 * 自动清空等于替用户做决定，而那是他唯一的数据。
 * 宁可停在一个「需要他按一下」的界面，也不能悄悄删掉。
 */

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

const KEY = 'own-town/v1';

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 开发者需要看到真实堆栈；用户界面只给他能行动的选项
    console.error('[own-town] 渲染出错', error, info.componentStack);
  }

  /** 把原始存档原样导出 —— 即使应用读不懂，数据也不该丢 */
  private dumpRaw = () => {
    let raw = '';
    try {
      raw = window.localStorage.getItem(KEY) ?? '';
    } catch {
      raw = '';
    }
    const blob = new Blob([raw || '（没有读取到存档）'], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `own-town-原始存档-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="eb">
        <div className="eb-card">
          <h1 className="eb-title">这一页打不开了</h1>
          <p className="eb-text">
            很可能是本地存档里有读不懂的内容。你的数据大概率还在，
            只是应用现在渲染不出来。
          </p>

          {/* 技术细节给会看的人，普通用户可以忽略 */}
          <pre className="eb-err">{error.message}</pre>

          <div className="eb-actions">
            <button className="eb-primary" onClick={() => this.dumpRaw()}>
              先导出一份原始数据
            </button>
            <button
              className="eb-secondary"
              onClick={() => {
                // 重新加载：如果问题是一次性的（比如半截写入），
                // 刷新可能就好了 —— 所以不要一上来就让人清空。
                window.location.reload();
              }}
            >
              重试
            </button>
          </div>

          <details className="eb-more">
            <summary>还是不行怎么办</summary>
            <p>
              先上面的「导出一份原始数据」，把文件存好。
              然后可以点下面这个清空存档 —— 应用会从空状态重新开始，
              但你手上还有那份文件，将来能救回来。
            </p>
            <button
              className="eb-danger"
              onClick={() => {
                if (
                  window.confirm('清空本地存档并从空状态开始？请确认已经导出过原始数据。')
                ) {
                  try {
                    window.localStorage.removeItem(KEY);
                  } catch {
                    /* 忽略 */
                  }
                  window.location.reload();
                }
              }}
            >
              清空存档并重来
            </button>
          </details>
        </div>
      </div>
    );
  }
}
