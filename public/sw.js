/**
 * Service Worker —— 让这个应用能装进手机主屏、离线也能打开。
 *
 * ── 为什么手写而不用 workbox / vite-plugin-pwa ──
 * 这个应用是纯静态的：没有 API、没有后端、数据全在 localStorage。
 * 缓存策略简单到只有一种：装一次，之后全部从缓存走。
 * 引入 workbox 会带来几十 KB 的运行时和一整套需要理解的配置，
 * 换来的是我们用不上的路由匹配、后台同步、预缓存清单注入。
 * 手写 60 行更可控，也让「为什么这么写」留在代码里。
 *
 * ── 缓存策略 ──
 *  HTML / JS / CSS  →  stale-while-revalidate
 *    （先用缓存立刻打开，同时在后台拉新版；下次打开就是新的）
 *  图标 / 字体      →  cache-first
 *    （不会变，缓存就够）
 *
 * ── 为什么激活时要清旧缓存 ──
 * Vite 每次构建产物文件名都带 hash（index-Bh-KyFIn.js）。
 * 不清旧缓存，用户手机上会越积越多，而且永远打不开旧版本 ——
 * 缓存里那个 hash 已经不存在了，请求 404，页面白屏。
 *
 * ── 为什么所有路径都从 self.location 推 ──
 * 这个文件可能被部署在域名根（https://example.com/sw.js），
 * 也可能在子路径（https://user.github.io/own-town/sw.js）。
 * 写死 '/index.html' 在后者会去请求站点根的 index.html —— 别人的页面。
 * 所以 scope 和所有缓存路径都由 self.location 算出来，部署到哪都对。
 */

const VERSION = 'v2';
const SHELL = `own-town-shell-${VERSION}`;
const ASSETS = `own-town-assets-${VERSION}`;

/**
 * SW 自身所在的目录，一定以 '/' 结尾。
 *   https://u.github.io/own-town/sw.js  →  '/own-town/'
 *   https://example.com/sw.js           →  '/'
 */
const BASE = new URL('./', self.location.href).pathname;

/** 装完之后立刻能用的最小集合 —— 少一个就打不开 */
const SHELL_URLS = [`${BASE}`, `${BASE}index.html`, `${BASE}manifest.webmanifest`];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      // addAll 是全有或全无：任何一个 404 就会让整个安装失败。
      // 所以逐个 add，失败的不影响其余 —— 宁可少缓存一个，
      // 也不能因为某个可选资源缺失就让应用装不上。
      await Promise.all(
        SHELL_URLS.map(async (url) => {
          try {
            await cache.add(url);
          } catch {
            /* 单个失败忽略 */
          }
        }),
      );
      // 立刻接管，不用等用户关掉所有标签页
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // 清掉所有非当前版本的缓存
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n !== SHELL && n !== ASSETS && n.startsWith('own-town-'))
          .map((n) => caches.delete(n)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 只处理同源请求。第三方字体（如果有）走浏览器默认缓存。
  if (url.origin !== self.location.origin) return;
  // 不属于本应用目录的请求一概不碰 —— 避免子路径部署时
  // 把同域下的其他项目也接管进来。
  if (!url.pathname.startsWith(BASE)) return;

  // ── 导航请求：网络优先，失败回退到缓存的 index.html ──
  //
  // 为什么导航不用 cache-first：
  // 用户从主屏图标点进来时，如果永远先给缓存，就永远看不到新版本。
  // 网络优先 + 离线兜底，是「能用最新版」和「断网能打开」的平衡点。
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          const cache = await caches.open(SHELL);
          cache.put(`${BASE}index.html`, fresh.clone());
          return fresh;
        } catch {
          const cache = await caches.open(SHELL);
          return (
            (await cache.match(`${BASE}index.html`)) ||
            (await cache.match(BASE)) ||
            new Response('离线，且没有缓存副本', { status: 503 })
          );
        }
      })(),
    );
    return;
  }

  // ── 静态资源：stale-while-revalidate ──
  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSETS);
      const cached = await cache.match(req);

      const network = fetch(req)
        .then((res) => {
          // 只缓存成功的同源响应；404/500 缓存下来会变成永久故障
          if (res && res.status === 200 && res.type === 'basic') {
            cache.put(req, res.clone());
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        // 有缓存就立刻返回，网络请求在后台跑（不 await）
        event.waitUntil?.(network);
        return cached;
      }

      const fresh = await network;
      if (fresh) return fresh;
      return new Response('', { status: 504 });
    })(),
  );
});
