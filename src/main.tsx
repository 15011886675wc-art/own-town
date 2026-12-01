import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AppProvider } from './data/AppCtx.tsx'
import { registerSW, watchInstall } from './data/pwa.ts'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'

// 安装时机要尽早挂 —— beforeinstallprompt 可能在任何时刻触发，
// 错过了就再也拿不到（浏览器只发一次）。
watchInstall();

// service worker 只在生产环境注册，开发时不注册（否则改动看到的是缓存）。
registerSW();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 错误边界包在 AppProvider 外面：
        存档解析、渲染任何一步崩了，都能停在一个说得清的界面上，
        而不是一片空白 —— 白屏会让用户直接放弃这个应用。 */}
    <ErrorBoundary>
      <AppProvider>
        <App />
      </AppProvider>
    </ErrorBoundary>
  </StrictMode>,
)