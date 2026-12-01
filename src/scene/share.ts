/**
 * 从外面分享进来的内容 —— 捕捉入口。
 *
 * ── 为什么这是这个产品最该有的功能之一 ──
 * 对 ADHD 用户，工作记忆的缺口不在「整理」，在**想法出现的那一刻**。
 * 「等会儿再记」= 永远不记。所以任何需要「先打开应用、再找到输入框、
 * 再想怎么描述」的流程，中间有太多一步会失败。
 *
 * 分享面板把这件事压成一个动作：看到任何东西 → 分享 → Own Town → 完。
 * 零账户、零配置、零 API，靠的是操作系统的分享菜单。
 *
 * ── 为什么不做「导入 Notion 笔记」而做这个 ──
 * 导入是**回顾**（把过去的积压搬进来），捕捉是**向前**（接住正在发生的事）。
 * 前者会把一个安静的地方变成 400 条未读的债务仓库；
 * 后者只在真正有想法的那一刻增加一条。这两个方向完全相反。
 *
 * ── 为什么收到的文字要清洗 ──
 * 从别的应用分享来的内容常常带着：一长串追踪参数 URL、
 * 应用自己的签名尾巴（「Sent from my iPhone」）、
 * 前后换行和多余空格。直接原样存进去，一条待办的标题会有三行长，
 * 而标题必须一眼能读完 —— 否则它就不是一个「件事」，是一段文本。
 */

/** 标题最多留这么多字。超过就截断并加省略号。 */
export const SHARE_TITLE_MAX = 60;

/** 备注最多留这么多字。够存一段上下文，又不至于变成一篇文章。 */
export const SHARE_TEXT_MAX = 500;

/**
 * 把分享进来的原始文本拆成「标题 + 备注」。
 *
 * 规则（按优先级）：
 *   1. 第一行非空文本 → 标题
 *   2. 其余非空文本 → 备注
 *   3. 如果没有别的文本，但有一个 URL → URL 进备注（标题是分享过来的文本）
 *   4. 全空的 → 返回 null，调用方什么都不做
 *
 * 为什么用第一行而不是整段当标题：
 * 分享一段两三百字的文字时，把它整个塞进标题会让主屏那条带子
 * 变成一堵墙。第一行通常是用户自己写的概括或文章标题，那正是「件事」。
 */
export interface SharedPayload {
  title: string;
  note: string;
  /** 分享过来的原始 URL（如果有）。存进备注而不是丢掉。 */
  url: string;
}

export function parseShared(raw: {
  title?: string | null;
  text?: string | null;
  url?: string | null;
}): SharedPayload | null {
  const text = (raw.text ?? '').replace(/\r\n/g, '\n').trim();
  const sharedTitle = (raw.title ?? '').trim();
  const url = (raw.url ?? '').trim();

  // ── 标题优先级：分享的 title（通常是页面标题）> 文本第一行 ──
  // 很多应用只给 title，不给 text（比如分享一个网页）。
  // 反过来，分享一段选中的文字时，text 才是真正的内容。
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    // 丢掉空行和纯分隔线 —— 它们对「一件事」没有任何信息
    .filter((l) => l.length > 0 && !/^[-=_*·•\s]+$/.test(l));

  let title = '';
  let body: string[] = [];

  if (sharedTitle && !isJustUrl(sharedTitle)) {
    title = sharedTitle;
    body = lines;
  } else if (lines.length > 0) {
    title = lines[0];
    body = lines.slice(1);
  } else if (sharedTitle) {
    // 只有 URL 的情况
    title = sharedTitle;
  }

  title = cleanLine(title);

  // 什么都没拿到 → 不是一次有效的分享
  if (!title && !url) return null;

  // 标题为空但有 URL：用域名当标题，比让用户看到一条没名字的事强
  if (!title && url) title = hostOf(url);

  const noteParts: string[] = [];
  const bodyText = cleanBody(body.join('\n'));
  if (bodyText) noteParts.push(bodyText);
  // URL 放最后一行 —— 它是附加信息，不是正文
  if (url && !isJustUrl(title)) noteParts.push(url);

  return {
    title: truncate(title, SHARE_TITLE_MAX),
    note: truncate(noteParts.join('\n'), SHARE_TEXT_MAX),
    url,
  };
}

/** 是不是「只是一条 URL」*/
export function isJustUrl(s: string): boolean {
  return /^https?:\/\/\S+$/i.test(s.trim());
}

/** 取域名，去掉 www. —— 用来给纯链接分享起个能读的名字 */
export function hostOf(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return h || url;
  } catch {
    return url;
  }
}

/**
 * 清洗单行：压掉连续空白。
 *
 * 不做「去 emoji」之类的加工 —— 那是用户自己的表达。
 * 只处理机械问题：换行、制表符、NBSP、多余空格。
 */
export function cleanLine(s: string): string {
  return s
    .replace(/[\u00a0\u2007\u202f]/g, ' ') // NBSP 家族 → 普通空格
    .replace(/[\t ]+/g, ' ')
    .trim();
}

/**
 * 清洗正文：
 *   · 保留换行（用户可能是列表）
 *   · 但把三个以上连续换行压成两个
 *   · 去掉应用签名尾巴
 */
export function cleanBody(s: string): string {
  let out = s;
  // ── 去掉应用签名 ──
  // 这类尾巴在分享文本里极其常见，留着会让每条待办都拖一条广告。
  const signatures = [
    /^sent from my (iphone|ipad|android|phone|mobile).*$/gim,
    /^发送自(我)?的?\s*(iphone|ipad|android|华为|小米|手机).*$/gim,
    /^get outlook for (ios|android).*$/gim,
    /^--\s*$/gm,
  ];
  for (const re of signatures) out = out.replace(re, '');
  return out
    .split('\n')
    .map((l) => l.replace(/[\t ]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 截断并加省略号。按字符数，不按字节 —— 中文一个字就是一个字。 */
export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + '…';
}

/**
 * 从当前页面 URL 读出分享参数。
 *
 * ── 为什么用查询参数而不是 POST body ──
 * Web Share Target 支持 method: 'POST'，理论上更干净。但
 * 实际部署里 POST 到静态托管经常拿不到 body（GitHub Pages 不处理 POST），
 * 而且 sw.js 需要拦截并转发，多一层可能出错的地方。
 * GET + 查询参数在所有静态托管上都成立，代价只是 URL 会长。
 *
 * 参数名按 manifest 里 share_target.params 的定义来。
 */
export function readShareFromUrl(search: string): { title: string; text: string; url: string } | null {
  const q = new URLSearchParams(search);
  // 只有当确实带了分享参数时才返回 —— 否则每次正常打开都会被当成一次分享
  if (!q.has('st') && !q.has('sx') && !q.has('su')) return null;
  return {
    title: q.get('st') ?? '',
    text: q.get('sx') ?? '',
    url: q.get('su') ?? '',
  };
}

/**
 * 消费掉分享参数，让地址栏回到干净状态。
 *
 * ── 为什么必须做 ──
 * 参数留在 URL 上，用户刷新一次就会再记一条重复的待办。
 * 用 replaceState 而不是 pushState：不要往浏览 history 里塞一条
 * 「分享」页面 —— 用户按返回键应该回到他原来在的应用，不是回到分享页。
 */
export function stripShareParams(): void {
  if (typeof window === 'undefined') return;
  const u = new URL(window.location.href);
  const had = u.searchParams.has('st') || u.searchParams.has('sx') || u.searchParams.has('su');
  if (!had) return;
  u.searchParams.delete('st');
  u.searchParams.delete('sx');
  u.searchParams.delete('su');
  // 清掉可能残留的 '?' 
  const clean = u.pathname + (u.searchParams.toString() ? `?${u.searchParams}` : '') + u.hash;
  window.history.replaceState(null, '', clean);
}
