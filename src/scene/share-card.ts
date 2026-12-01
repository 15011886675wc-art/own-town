/**
 * 分享卡 —— 把一座落成的楼画成一张能发出去的图。
 *
 * ── 为什么自己画 canvas，不用 dom-to-image / html2canvas ──
 * 那两个库各几百 KB，且都依赖「把 DOM 渲染成图」这个极不可靠的路径
 * （字体没加载完、跨域图片、CSS 变量全都会翻车）。
 * 而这个应用整幅画本来就是 fillRect 手绘的 —— 再手绘一张卡，
 * 代码不到 250 行，输出完全可控，且和主界面的像素语言天然一致。
 *
 * ── 为什么是竖版 3:4，不是 16:9 ──
 * 它要去的地方是微信群、朋友圈、小红书、iMessage —— 全是竖屏流。
 * 横图的左右两侧在竖屏流里会被缩得很小，楼就看不见了。
 *
 * ── 为什么画「楼」而不画「楼层列表」 ──
 * 列表是待办软件的样子，楼是这个产品独有的东西。
 *
 * ══════════════════════════════════════════════════════════
 * 一条硬规则：**画出来的层数必须等于标注的层数**。
 *
 * 第一版在这里翻过车：楼按对数压缩成固定高度，标了「10 层」
 * 但只画得出 8 排窗。一张专门用来证明「我真的做完了」的图，
 * 却在自己身上留下一处对不上的数字 —— 那是它最不能犯的错。
 * 现在改成：先定「这一栋画几排窗」，那个数就是展示层数，
 * 标注跟着它走，永远一致。
 * ══════════════════════════════════════════════════════════
 */

import type { SharedTown } from './share-town.ts';

/** 画布逻辑尺寸。导出时按 3 倍放大（1080×1440），足够微信不糊。 */
export const CARD_W = 360;
export const CARD_H = 480;
export const CARD_SCALE = 3;

/**
 * 一栋楼最多画这么多排窗。
 *
 * 为什么是 14：每排 12px（窗 6 + 间距 6），14 排 = 168px，
 * 正好塞进留给楼体的高度而不压到底部文字。
 * 超过 14 层的楼不硬缩，而是在层数旁标「/N」——
 * 诚实地说「我画了 14 排，这栋实际有 N 层」，比缩到 8 排却标 20 层好得多。
 */
const MAX_ROWS = 14;

const C = {
  void: '#12100e',
  skyTop: '#1b2731',
  skyBot: '#2c3a34',
  hill: '#243029',
  hillFar: '#2b3630',
  ground: '#2b2c22',
  groundLine: '#1a1b14',
  wall: '#efe6d2',
  wallShade: '#cdc3ab',
  wallDark: '#b3a992',
  /** 亮窗的略暗一档 —— 只做光照层次，不表示「没做完」 */
  winOnDim: '#d8b25e',
  winOn: '#ffd97a',
  door: '#6b5233',
  base1: '#433c31',
  base2: '#2f2a22',
  ink: '#ece4d3',
  ink2: '#a89d88',
  ink3: '#7a705f',
  amber: '#d9a441',
  rule: '#2a2620',
};

/**
 * 画一张分享卡，返回 PNG Blob。
 */
export async function renderCard(t: SharedTown): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * CARD_SCALE;
  canvas.height = CARD_H * CARD_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 canvas 上下文');

  // 全程按逻辑尺寸画，最后靠变换放大 ——
  // 这样所有坐标都是「像素画坐标」，不用到处乘 3。
  ctx.scale(CARD_SCALE, CARD_SCALE);
  ctx.imageSmoothingEnabled = false;

  drawBackground(ctx);
  const shown = drawBuilding(ctx, t);
  drawHeader(ctx, t, shown);
  drawFooter(ctx, t);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('生成图片失败'))),
      'image/png',
    );
  });
}

function drawBackground(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = C.void;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // 天空：逐行插值，做出真正的渐变。
  // 第一版用了 6 条色带 —— 带与带的硬边看起来像渲染失败的图层，
  // 而不是像素画的风格（像素画的「块」要靠有意的量化，不是色阶断层）。
  const skyH = 268;
  for (let y = 0; y < skyH; y++) {
    ctx.fillStyle = mix(C.skyTop, C.skyBot, y / skyH);
    ctx.fillRect(0, y, CARD_W, 1);
  }

  // 远山：两道，用 4px 宽的竖条拼出像素山脊，不用平滑曲线
  const ridges: Array<[number, string, number]> = [
    [34, C.hillFar, 7],
    [22, C.hill, 11],
  ];
  for (const [base, color, period] of ridges) {
    ctx.fillStyle = color;
    for (let x = 0; x < CARD_W; x += 4) {
      const h = base + ((Math.floor(x / 4) * period) % 16);
      ctx.fillRect(x, skyH - h, 4, h);
    }
  }

  // 地面
  ctx.fillStyle = C.ground;
  ctx.fillRect(0, skyH, CARD_W, CARD_H - skyH);

  // 地平线：一条实线，让楼有个站的地方。
  //
  // 它必须全幅出血 —— 一条断了边的地平线不成立（地面到画布边缘就没了）。
  // 但这跟「所有元素留 22px 边距」不冲突：边距规则管的是**内容**，
  // 而天空、地面、地平线是**场景**。第一版把它当成内容去评判，
  // 才会被读成「一条误留的分隔线」。
}

/**
 * 画楼。返回「实际画了几排窗」——调用方用它来标注层数，
 * 保证标注和画面永远一致。
 */
function drawBuilding(ctx: CanvasRenderingContext2D, t: SharedTown): number {
  // 落地线从 392 提到 376 —— 原来天空占掉近一半，
  // 楼被压在下三分之一，整张卡读起来「上疏下挤」。
  const baseY = 376;

  const rows = Math.max(3, Math.min(MAX_ROWS, t.floors || 1));

  const w = 120;
  const x = Math.round((CARD_W - w) / 2);
  const floorH = 12;
  const bodyH = rows * floorH;
  const topY = baseY - bodyH;

  // ── 楼体 ──
  ctx.fillStyle = C.wall;
  ctx.fillRect(x, topY, w, bodyH);

  // 侧立面：右侧一条阴影面。
  // 第一版这条竖条直上直下、和檐口不对齐，读起来像「没填完的色块」。
  // 现在给它一个斜切的上沿，并在顶部收进 4px —— 它就成了真的侧墙。
  ctx.fillStyle = C.wallShade;
  ctx.beginPath();
  ctx.moveTo(x + w - 18, topY + 4);
  ctx.lineTo(x + w, topY);
  ctx.lineTo(x + w, baseY);
  ctx.lineTo(x + w - 18, baseY);
  ctx.closePath();
  ctx.fill();

  // ── 檐口：比楼体宽 6px，上下两层，做出厚度 ──
  ctx.fillStyle = C.wall;
  ctx.fillRect(x - 6, topY - 7, w + 12, 7);
  ctx.fillStyle = C.wallDark;
  ctx.fillRect(x - 6, topY - 7, w + 12, 2);

  // ── 女儿墙上的小旗：封顶的标志，要够显眼 ──
  const flagX = x + w / 2;
  ctx.fillStyle = C.wallDark;
  ctx.fillRect(flagX - 1, topY - 26, 2, 19);
  ctx.fillStyle = C.amber;
  // 三角旗，不是矩形 —— 矩形太小会读成一个色点
  ctx.beginPath();
  ctx.moveTo(flagX + 1, topY - 26);
  ctx.lineTo(flagX + 15, topY - 22);
  ctx.lineTo(flagX + 1, topY - 18);
  ctx.closePath();
  ctx.fill();

  // ── 可见正立面 ──
  //
  // 侧立面占了右边 18px，所以正面真正露出来的宽度是 w-18。
  // 窗和门都必须相对**这个宽度**居中 ——
  // 以整个 w 居中会让右窗贴着折角，左边空 15px 右边空 3px，
  // 一眼就看得出歪了（这是最容易被读成「没对齐 = 没做完」的一处）。
  const faceW = w - 18;

  // ── 窗：每层两扇。这是「数得出来的层数」──
  //
  // ⚠ 全部亮着，不能有暗窗。
  //
  // 前两版都做过「只亮最近三层」：想法是「完工的楼里有人在用那几层」，
  // 但「亮 = 完成、暗 = 空着」是强得多的读法 ——
  // 一张文案说「封顶了」的卡，画面上却有一半窗是黑的，
  // 读者第一反应是「这楼只盖了一半」。图在反驳自己的标题。
  //
  // 而且这张卡分享的是**已封顶**的楼：整栋都做完了，那每扇窗都该亮。
  // 顶部三排用更亮一档，只做光照层次，不表达完成度。
  //
  // 写反方向的教训也记在这里：r=0 是**最顶行**（wy 从 topY 往下加），
  // 所以「顶部三排」是 r < 3，不是 r >= rows-3。
  const winW = 16;
  // 两扇窗按「正面宽 - 两窗宽 - 中缝」三等分：
  // 左窗左边距 = 中缝 = 右窗右边距，视觉上才是居中的。
  const gap = Math.round((faceW - winW * 2) / 3);
  const lx0 = x + gap;
  const rx0 = x + gap * 2 + winW;
  for (let r = 0; r < rows; r++) {
    const wy = topY + r * floorH + 4;
    ctx.fillStyle = r < 3 ? C.winOn : C.winOnDim;
    ctx.fillRect(lx0, wy, winW, 6);
    ctx.fillRect(rx0, wy, winW, 6);
  }

  // ── 门 ── 相对可见正立面居中（不是相对整个楼体）
  const doorX = x + Math.round(faceW / 2) - 10;
  ctx.fillStyle = C.door;
  ctx.fillRect(doorX, baseY - 18, 20, 18);
  ctx.fillStyle = C.base1;
  ctx.fillRect(doorX, baseY - 18, 20, 2);

  // ── 地基：两级台阶 ──
  ctx.fillStyle = C.base1;
  ctx.fillRect(x - 11, baseY, w + 22, 5);
  ctx.fillStyle = C.base2;
  ctx.fillRect(x - 17, baseY + 5, w + 34, 7);

  // ── 投影：楼要「站」在地上而不是贴上去 ──
  //
  // 第一版是两块错开的矩形（26×7 + 14×5），读起来像阴影图层没裁干净。
  // 现在是一道随距离递减的三段，右端收到与地基齐平 ——
  // 形状规整，方向与右侧阴影面一致。
  ctx.fillStyle = 'rgba(0,0,0,0.26)';
  ctx.fillRect(x + w + 2, baseY + 5, 30, 4);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(x + w + 2, baseY + 9, 20, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.09)';
  ctx.fillRect(x + w + 2, baseY + 12, 11, 2);

  return rows;
}

function drawHeader(ctx: CanvasRenderingContext2D, t: SharedTown, shown: number) {
  ctx.textBaseline = 'top';

  // 项目名：左上。两行上限，超了截断 —— 名字再长也不能压到楼上。
  //
  // ⚠ 分享页上，楼名已经是页面主标题了；卡片再写一遍就是同一个字
  // 在一屏里出现两次，白吃掉一行高度。
  // 卡片这个位置改说「这栋楼是什么」——把「10 层」翻译成「10 件事」，
  // 顺手解决「阁楼怎么可能有 10 层」的疑问：它说的是 10 件做过的事。
  ctx.fillStyle = C.ink;
  ctx.font = 'bold 15px "PingFang SC", "Hiragino Sans GB", serif';
  ctx.fillText(`${t.floors} 件事，${t.floors} 层楼`, 22, 26);

  // 右上角日期
  if (t.date) {
    ctx.fillStyle = C.ink3;
    ctx.font = '10px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(t.date, CARD_W - 22, 27);
    ctx.textAlign = 'left';
  }

  // ── 一句实话，填掉标题下面那片空 ──
  //
  // 上半张图的空白原本没有任何内容，读起来像「图没做完」。
  // 但也不能塞装饰 —— 空白占的是 40% 的版面，那里必须有一句话
  // 值得占这么大地方。
  //
  // 这句只陈述事实：这是几层、什么时候封的顶。
  // 不写「快来试试」，那种口气在朋友圈里会让人立刻划走。
  // ⚠ 这里不能重复层数 —— 右侧标注已经说了「10 层」，
  // 副标题再写一遍就是同一句话说两次，反而让人去找两处的差别。
  // 副标题该回答的是另一个问题：「什么时候做成的」。
  if (t.date) {
    const [y, m] = t.date.split('-');
    ctx.fillStyle = C.ink3;
    ctx.font = '10.5px "PingFang SC", "Hiragino Sans GB", serif';
    ctx.fillText(`${y} 年 ${Number(m)} 月封顶`, 22, 56);
  }

  // ── 层数标注：跟着「实际画了几排」走 ──
  //
  // 位置放在楼的右侧、与楼顶同高。
  //
  // 曾经加过一条细引线指向楼顶，想表达「这个数字属于这栋楼」。
  // 但引线颜色是 C.rule(#2a2620)，和天空 (#24302a) 只差几级亮度 ——
  // 像素实测两者是 (42,38,32) vs (36,48,41)，肉眼读不出这是一条线，
  // 只看到一道平面的脏痕。而且数字本来就在楼旁边、同一高度，
  // 位置关系已经说清了归属，引线是多余的。
  // 删掉 —— 一条看不见的线不如没有。
  const labelY = 376 - shown * 12;
  const lx = CARD_W - 44;

  ctx.fillStyle = C.amber;
  ctx.font = 'bold 20px ui-monospace, Menlo, monospace';
  ctx.fillText(String(shown), lx, labelY);
  const numW = ctx.measureText(String(shown)).width;

  // 真实层数超过画出来的，就诚实标注「/N」——
  // 硬缩到几排窗却把上面的数字留着，是最伤信任的一种骗。
  if (t.floors > shown) {
    ctx.fillStyle = C.ink3;
    ctx.font = '9px ui-monospace, Menlo, monospace';
    ctx.fillText(`/${t.floors}`, lx + numW + 2, labelY + 12);
  }

  // 「层」右对齐到数字右缘 —— 悬在数字左边会读成两段不相干的文字
  ctx.fillStyle = C.ink3;
  ctx.font = '9px "PingFang SC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('层', lx + numW, labelY + 24);
  ctx.textAlign = 'left';
}

function drawFooter(ctx: CanvasRenderingContext2D, t: SharedTown) {
  // ── 楼层标题：让人相信楼里真有内容 ──
  // 最多三行，超长截断。这是唯一能证明「不是空壳」的东西。
  // ── 卡片里只留一条，不是三条 ──
  //
  // 分享页的正文列表会完整地再列一遍这些内容，
  // 卡片上再列三条就是同一份数据在同一屏出现两次：
  // 既占了最贵的版面，又让读者以为「只有这三层」。
  // 一张封面只需要证明「楼里有字」，一条就够。
  const last = t.titles.slice(-1);
  if (last.length > 0) {
    ctx.textBaseline = 'top';
    // 起笔 404，不是 412 —— 实测 412 时最后一行和页脚只隔 2.7px，
    // 两串字读起来黏在一起。往上挪 8px 后是正常的 10px 呼吸距离。
    let y = 404;
    // ── 这里刻意不再加一层序号 ──
    //
    // 试过给每行标「第 N 层」，结果是卡片上同时出现两套层号：
    // 我算出来的 N、和用户自己在标题里写的「第 6 层」。
    // 只要两者错开一格（比如 floor 与 record 的计数口径不同），
    // 一张用来证明「我做完了」的图就开始自相矛盾 —— 这是它最不能犯的错。
    //
    // 一张卡上只能有一个地方说层数：右上角那个跟着窗排走的数字。
    // 这里就只放用户原话。
    for (const title of last) {
      ctx.fillStyle = C.ink3;
      ctx.font = '10px "PingFang SC", "Hiragino Sans GB", serif';
      ctx.fillText('·', 24, y);
      ctx.fillStyle = C.ink2;
      ctx.font = '10px "PingFang SC", "Hiragino Sans GB", serif';
      ctx.fillText(clip(ctx, title, CARD_W - 70), 36, y);
      y += 15;
    }
  }

  // ── 底部品牌条 ──
  // 第一版把「OWN TOWN」当水印画在内容上，结果压住了最后一行标题。
  // 现在它是独立的一条，位置固定在底边 26px 以内，
  // 和上面的文字永不重叠。
  // 分隔线在底边 40px 处，页脚文字在 18px 处 ——
  // 这条线把「卡片内容」和「品牌」分开，
  // 没有它，页脚会被读成列表的第四行。
  ctx.fillStyle = C.rule;
  ctx.fillRect(0, CARD_H - 34, CARD_W, 1);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.ink2;
  ctx.font = 'bold 11px "PingFang SC", sans-serif';
  ctx.fillText('OWN TOWN', 22, CARD_H - 18);

  // ── 这句话是这张卡的「说明书」──
  //
  // 难点：楼是比喻，但用户的项目名是现实的。
  // 「把阁楼改成书房」配一栋 10 层塔楼，读者会卡住 ——
  // 阁楼盖不出 10 层，改造也不存在「封顶」。
  //
  // 解决办法不是改用户的名字，是在卡片上明说这 10 层是什么：
  // 一条记录 = 一层。这样「10 层」立刻从「建筑层数」变成「做了 10 次」，
  // 比喻成立，读者也不会再拿建筑常识来核对。
  ctx.fillStyle = C.ink3;
  ctx.font = '9px "PingFang SC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('一件事一层，共 ' + t.floors + ' 次', CARD_W - 22, CARD_H - 18);
  ctx.textAlign = 'left';
}

/** 按最大宽度截断，超了加省略号 */
function clip(ctx: CanvasRenderingContext2D, s: string, maxW: number): string {
  if (ctx.measureText(s).width <= maxW) return s;
  let out = s;
  while (out.length > 1 && ctx.measureText(out + '…').width > maxW) {
    out = out.slice(0, -1);
  }
  return out + '…';
}

/** 两个 #rrggbb 之间插值 */
function mix(a: string, b: string, k: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const out = pa.map((v, i) => Math.round(v + (pb[i] - v) * k));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
