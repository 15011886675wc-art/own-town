/**
 * PWA 装配：注册 service worker + 提供「装到主屏」的时机。
 *
 * ── 为什么要单独一个文件 ──
 * 注册 SW 只在生产环境做。开发时注册会带来一个大坑：
 * 改代码 → 刷新 → 看到的是 SW 缓存里的旧版本，
 * 于是「我明明改了怎么没变」会浪费掉大量时间。
 * 所以 `import.meta.env.PROD` 为假时直接跳过。
 */

/**
 * 注册 service worker。
 * 返回一个清理函数（用于热更新时注销旧的）。
 */
export function registerSW(): void {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      // 用相对路径注册，并让 scope 取 SW 自身所在目录。
      //
      // ── 为什么不能写 register('/sw.js', { scope: '/' }) ──
      // 部署到子路径时（https://u.github.io/own-town/），'/sw.js'
      // 会去站点根找文件 —— 那是别人的项目，404。
      // 就算文件找到了，scope:'/' 也是非法的：SW 只能控制
      // 它所在目录及以下，声明更宽的 scope 会被浏览器直接拒绝。
      //
      // 相对 './sw.js' + 不指定 scope，浏览器会自动把 scope
      // 定为 SW 所在目录，本地（/）和子路径（/own-town/）都对。
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => {
        // 发现新版本时提示用户（不自动刷新 —— 那会吞掉他们正在写的东西）
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', () => {
            // 已有旧 SW 在控制页面，说明这是「更新」而不是「首次安装」
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              console.info('[own-town] 有新版本，下次打开时生效');
            }
          });
        });
      })
      .catch((err) => {
        // 注册失败不该影响应用本身：SW 只是让离线可用，不是必需品
        console.warn('[own-town] service worker 注册失败', err);
      });
  });
}

/**
 * 「装到主屏」的扫码/按钮时机。
 *
 * Android/Chrome 支持 beforeinstallprompt，可以自己弹按钮；
 * iOS Safari 不支持，只能教用户「点分享 → 添加到主屏」。
 * 返回 null 表示当前环境不支持程序化安装。
 */
export interface InstallPrompt {
  /** 触发系统安装弹窗 */
  prompt: () => Promise<boolean>;
}

let deferred: (Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }) | null =
  null;

export function watchInstall(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    // 阻止 Chrome 自带的迷你横幅 —— 它样式不可控，
    // 而且会在用户还没理解这个应用时就来要安装
    e.preventDefault();
    deferred = e as never;
  });
}

export function getInstallPrompt(): InstallPrompt | null {
  if (!deferred) return null;
  const d = deferred;
  return {
    prompt: async () => {
      await d.prompt();
      const choice = await d.userChoice;
      deferred = null;
      return choice.outcome === 'accepted';
    },
  };
}

/** 是否已经在「独立窗口」里跑（说明已经装好了） */
export function isStandalone(): boolean {
  if (window.matchMedia('(display-mode: standalone)').matches) return true;
  // iOS Safari 的老写法
  return (navigator as unknown as { standalone?: boolean }).standalone === true;
}
