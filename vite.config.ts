import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * base 可配置 —— 这是能不能部署到任意位置的关键。
 *
 * ── 为什么不能写死 '/' ──
 * '/xxx' 开头的资源路径只在「站点挂在域名根目录」时成立。
 * 部署到 GitHub Pages 的项目站点时，地址是
 *   https://<用户>.github.io/<仓库名>/
 * 此时 '/sw.js' 会去请求 https://<用户>.github.io/sw.js（别人的站点根），
 * 404 —— 于是 service worker 装不上、离线能力消失、图标也全裂。
 *
 * 所以默认 '/'（本地和自有域名不变），部署到子路径时用
 *   VITE_BASE=/仓库名/ npm run build
 *
 * ── 为什么不用 './' 相对路径 ──
 * 相对路径对静态资源够用，但它让 service worker 的 scope 变得含糊 ——
 * SW 的 scope 决定它能接管哪些请求，必须是确定的绝对路径。
 * 用显式的 base 才能同时管住资源和 SW。
 */
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react()],
})
