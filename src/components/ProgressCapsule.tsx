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
  return (
    <div
      className={`kbar kbar-${thickness}`}
      role="progressbar"
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i className={`kbar-fill tone-${tone}`} style={{ width: `${v}%` }} />
    </div>
  );
}
