/**
 * 分享 —— 把一座落成的楼变成一个别人能看懂、能点开的东西。
 *
 * ── 为什么分享的对象必须是「已封顶的楼」而不是整个应用 ──
 * 一个空的应用截图说服不了任何人：它只是一个界面。
 * 而「一栋盖满了 12 层的楼，每层有一句话」是一个**有内容的成果**：
 * 别人看到的是「这个人做成了这个」，不是「这里有个待办软件」。
 *
 * 这也是这个产品唯一能自证的时刻 ——
 * 别的工具只能分享一张待办清单（那是在展示自己欠了多少事），
 * Own Town 能分享一栋完工的楼（那是在展示自己做完了什么）。
 * 前者让人尴尬，后者让人想试。
 *
 * ── 为什么两种分享都要做 ──
 *   图片（share_card）：发到群里、朋友圈 —— 门槛最低，不需要对方装任何东西
 *   链接（share_link）：把楼的数据编进 URL —— 对方点开能真的看到那栋楼
 *
 * 只有图片：对方想了解更多时无处可去。
 * 只有链接：在群聊里没有视觉冲击力，没人点。
 */

import type { TownBuilding } from '../data/types.ts';

/** 链接里最多带几层。太长会被各种聊天软件截断。 */
export const LINK_MAX_FLOORS = 24;

/** 单层标题在链接里最多带多少字（URL 编码后约三倍，要控） */
export const LINK_MAX_TITLE = 40;

/**
 * 分享链接里承载的最小数据。
 *
 * ── 为什么不用 JSON 而是三个短字段 ──
 * URL 要能被贴进微信、微博、iMessage 而不被截断。
 * JSON 的键名和标点会占掉一半长度。用位置数组（[n, t, ...]）最省。
 *
 * ── 为什么不做服务端短链 ──
 * 那需要一台服务器，也就是每月一笔钱 + 一个要维护的东西。
 * 而这个应用的全部承诺是「没有服务器」。链接长一点没关系，
 * 现代聊天软件对 2000 字符以内的 URL 都能正常处理。
 */
export interface SharedTown {
  /** 项目的名字 */
  name: string;
  /** 封顶日期（YYYY-MM-DD） */
  date: string;
  /** 楼的层数（用于画楼） */
  floors: number;
  /** 每层的标题，按顺序 */
  titles: string[];
}

/**
 * 把一座楼编码成可放进 URL 的紧凑字符串。
 *
 * 格式：v1|名字|日期|层数|标题1~标题2~...
 *
 * ── 为什么字段之间用 | 而标题之间用 ~ ──
 * 标题里出现 | 的概率比出现 ~ 高得多（「A|B」很常见）；
 * 分隔符冲突时按频率低的来选。真遇到了就在编码前替换掉。
 */
export function encodeTown(b: TownBuilding): string {
  const titles = b.records
    .slice(0, LINK_MAX_FLOORS)
    .map((f) => sanitizeSep(f.title).slice(0, LINK_MAX_TITLE));
  return [
    'v1',
    sanitizeSep(b.name).slice(0, 30),
    (b.toppedAt ?? '').slice(0, 10),
    String(b.floors),
    titles.join('~'),
  ].join('|');
}

/** 标题里不能出现分隔符，否则解码会错位 */
function sanitizeSep(s: string): string {
  return s.replace(/\|/g, '｜').replace(/~/g, '～').trim();
}

/**
 * 解码。任何一步不对就返回 null —— 
 * 分享链接来自不可控的地方，恶意或损坏的输入必须被安全地拒绝。
 */
export function decodeTown(raw: string): SharedTown | null {
  try {
    const parts = raw.split('|');
    if (parts.length < 5) return null;
    if (parts[0] !== 'v1') return null;

    const name = parts[1];
    const date = parts[2];
    const floors = Number(parts[3]);
    if (!name || !Number.isFinite(floors) || floors < 1 || floors > 500) return null;
    // 日期必须是 YYYY-MM-DD，否则界面会显示「Invalid Date」
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

    const titles = parts[4] ? parts[4].split('~').slice(0, LINK_MAX_FLOORS) : [];
    // 标题数量不能超过层数 —— 超了说明数据被改过
    if (titles.length > floors) return null;

    return { name, date, floors, titles: titles.filter((t) => t.length > 0) };
  } catch {
    return null;
  }
}

/**
 * 生成完整分享链接。
 *
 * 用当前页面的 origin + pathname，而不是写死域名 ——
 * 本地开发、GitHub Pages、将来的自有域名都能正确生成。
 */
export function shareUrl(b: TownBuilding): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#town=${encodeURIComponent(encodeTown(b))}`;
}

/** 从 hash 里读分享内容 */
export function readSharedTown(hash: string): SharedTown | null {
  const m = /(?:^#|&)town=([^&]*)/.exec(hash);
  if (!m) return null;
  try {
    return decodeTown(decodeURIComponent(m[1]));
  } catch {
    return null;
  }
}

/**
 * 分享用的文案。
 *
 * 只陈述事实，不写「快来试试」。
 * 朋友圈里那种自我推销的口气会让人立刻划走，
 * 而「我做完了 12 层」本身就够有说服力。
 */
export function shareText(t: SharedTown): string {
  const layers = t.floors > 0 ? `${t.floors} 层` : '一栋楼';
  return `「${t.name}」封顶了，一共 ${layers}。`;
}

/** 分享图片的文件名 */
export function cardFilename(t: SharedTown): string {
  const safe = t.name.replace(/[/\\:*?"<>|]/g, '-').slice(0, 40) || 'own-town';
  return `${safe}.png`;
}
