import { useState } from 'react';
import type { TownBuilding } from '../data/types';
import { renderCard } from '../scene/share-card';
import { decodeTown, encodeTown, shareText, cardFilename, shareUrl } from '../scene/share-town';
import { track } from '../data/analytics';

/**
 * 分享一座落成的楼。
 *
 * ── 为什么两个按钮，而且说清各自去向 ──
 * 「发图片」和「发链接」解决的是两个不同场景：
 *   图片 —— 发到群里，对方不用装任何东西就看得见成果
 *   链接 —— 对方点开能真的看到那栋楼，但要能打开网页
 * 只给一个「分享」，用户不知道会得到什么，于是干脆不点。
 *
 * ── 为什么用文件下载 + 复制链接，而不是 navigator.share ──
 * Web Share API 在桌面浏览器基本不可用，而且它弹出的是系统面板 ——
 * 我们无法在上面对「已生成图片」给出任何反馈。
 * 下载一张图 + 复制一个链接，在手机和桌面都成立，且每一步都有明确结果。
 *
 * （在支持 navigator.share 的手机上会优先走系统分享 —— 那是更顺的路径，
 *   但只是「优先」，不是唯一路径。）
 */
export function ShareRow({ building }: { building: TownBuilding }) {
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | 'fail'>('idle');
  const [msg, setMsg] = useState('');

  const town = decodeTown(encodeTown(building));
  if (!town) return null;

  const doImage = async () => {
    setState('busy');
    setMsg('');
    try {
      const blob = await renderCard(town);
      const file = new File([blob], cardFilename(town), { type: 'image/png' });

      // 手机上优先走系统分享 —— 直接分享到微信/相册，比下载顺手。
      // canShare 要检查，不是所有浏览器都支持分享文件。
      const nav = navigator as Navigator & {
        canShare?: (d?: { files?: File[] }) => boolean;
        share?: (d: { files?: File[]; text?: string }) => Promise<void>;
      };
      if (nav.canShare?.({ files: [file] }) && nav.share) {
        await nav.share({ files: [file], text: shareText(town) });
        track('share_card');
        setState('ok');
        setMsg('已发出');
        return;
      }

      // 桌面上退化成下载
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = cardFilename(town);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      track('share_card');
      setState('ok');
      setMsg('图片已下载');
    } catch (err) {
      // 用户在系统分享面板点了取消 —— 这不是失败，不该报错。
      // AbortError 是取消的固定标志。
      if ((err as Error)?.name === 'AbortError') {
        setState('idle');
        return;
      }
      setState('fail');
      setMsg('生成图片失败');
    }
  };

  const doLink = async () => {
    const url = shareUrl(building);
    try {
      await navigator.clipboard.writeText(url);
      track('share_link');
      setState('ok');
      setMsg('链接已复制');
    } catch {
      // 剪贴板在没有用户手势、非 https、或被策略禁止时会拒绝。
      // 退化成让用户自己复制 —— 而不是静默失败。
      //
      // ⚠ 失败也要记一条。
      // 第一版只在成功时 track，结果「复制在这台设备上根本用不了」
      // 这种事在数据里完全看不见 —— 而那恰恰是最该被知道的：
      // 分享是这个产品唯一的扩散路径，它坏在一个机型上等于那批用户全漏掉。
      track('share_link', { via: 'manual' });
      setState('fail');
      setMsg('复制失败，请长按下方链接');
    }
  };

  // 另一种失败形态：clipboard API 压根不存在（老浏览器 / 非安全上下文）。
  // 那时候连 catch 都进不去，得先判断有没有这个 API。
  const hasClipboard = typeof navigator !== 'undefined' && !!navigator.clipboard;

  return (
    <div className="sh">
      <div className="sh-head">把这一栋分享出去</div>
      <div className="sh-row">
        <button className="sh-btn" onClick={doImage} disabled={state === 'busy'}>
          {state === 'busy' ? '生成中…' : '发一张图'}
        </button>
        <button className="sh-btn" onClick={doLink}>
          {hasClipboard ? '复制链接' : '显示链接'}
        </button>
      </div>
      {msg && (
        <p className={`sh-msg ${state === 'fail' ? 'is-fail' : ''}`}>
          {msg}
          {state === 'fail' && (
            <span className="sh-url">{shareUrl(building)}</span>
          )}
        </p>
      )}
      <p className="sh-note">
        链接里带着这座楼的层名，对方不用装任何东西就能打开看到。
      </p>
    </div>
  );
}
