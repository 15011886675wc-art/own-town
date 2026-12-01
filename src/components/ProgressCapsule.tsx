/**
 * 胶囊进度条 —— 逆向自参考图 R3
 * 结构：琥珀色轨道 + 3px 深棕描边 + 全圆角 + 顶部一条细白高光 + 浅色填充。
 * 像素画里不用渐变，高光用 1px 实心条。
 */
export function ProgressCapsule({
  value,
  tone = 'cream',
  thickness = 'md',
}: {
  value: number;
  tone?: 'cream' | 'gold' | 'green';
  thickness?: 'sm' | 'md';
}) {
  const v = Math.max(0, Math.min(100, value));
  // ── 为什么不用 width: `${v}%` ──
  // .kbar 有 3px 边框 + 2px 内边距（像素风的描边语言要求），
  // 而 width 的百分比是相对**内容区**算的：
  //   外框 72px − 边框 6px − 内边距 4px = 62px 内容区；
  //   80% × 62px = 49.6px，只占外框的 **69%**。
  // 于是嘴上说 80%、眼睛看到 69% —— R11（同一屏数字必须同一把尺子）被违反，
  // 而且布局自检当时没抓到：它的容差是 6，实际差 11，本该报红。
  // 用 calc 把边框和内边距扣回来，百分比才真正是「占整条的比例」。
  //
  // 上面推导过：内容区 = 外框 − 6(border) − 4(padding) = 外框 − 10。
  // 要让填充占外框的 v%，在内容区里应该占 (外框×v − 0)，也就是
  //   width = (100% + 10px) × v/100 − 0
  // 因为 100% 在这里指内容区宽度。第一版写成 −10px 是错的方向，
  // 结果 80% 变成了 26%，比原来的 69% 更离谱 —— 布局自检当场抓住。
  const ROOM = '10px'; // 3px border ×2 + 2px padding ×2，与 .kbar 一致
  return (
    <div
      className={`kbar kbar-${thickness}`}
      role="progressbar"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i
        className={`kbar-fill tone-${tone}`}
        style={{
          width: `calc((100% + ${ROOM}) * ${v / 100})`,
        }}
      />
    </div>
  );
}
