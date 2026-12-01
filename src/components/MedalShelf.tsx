import { MEDAL_THRESHOLDS, MEDAL, medalFor } from '../scene/palette';
import { MedalIcon } from './MedalIcon';
import { ProgressCapsule } from './ProgressCapsule';

const TIERS = ['bronze', 'silver', 'gold'] as const;

/** 勋章陈列：三档并列，显示解锁门槛与当前进度 */
export function MedalShelf({ completed }: { completed: number }) {
  const current = medalFor(completed);
  const toGold = Math.min(100, (completed / MEDAL_THRESHOLDS.gold) * 100);

  return (
    <div className="k-shelf">
      <div className="k-shelf-row">
        {TIERS.map((t) => {
          const need = MEDAL_THRESHOLDS[t];
          const unlocked = completed >= need;
          return (
            <div key={t} className={`k-shelf-item ${unlocked ? 'on' : 'off'}`}>
              <MedalIcon tier={t} size={100} locked={!unlocked} />
              <div className="k-shelf-label">{TIER_NAME[t]}</div>
              <div className="k-shelf-need">{unlocked ? '已获得' : `${need} 个`}</div>
            </div>
          );
        })}
      </div>

      <div className="k-shelf-progress">
        <div className="k-shelf-caption">
          累计完成 <b>{completed}</b> 个项目
          {current ? ` · 当前${TIER_NAME[current]}` : ' · 还没有勋章'}
        </div>
        <ProgressCapsule value={toGold} tone="gold" />
        <div className="k-shelf-ticks">
          <span>0</span>
          <span>铜 {MEDAL_THRESHOLDS.bronze}</span>
          <span>银 {MEDAL_THRESHOLDS.silver}</span>
          <span>金 {MEDAL_THRESHOLDS.gold}</span>
        </div>
      </div>
    </div>
  );
}

const TIER_NAME: Record<(typeof TIERS)[number], string> = {
  bronze: '铜勋章',
  silver: '银勋章',
  gold: '金勋章',
};

/** 颜色样本导出，给菜单里的图例用 */
export const TIER_SWATCH = {
  bronze: MEDAL.bronze.base,
  silver: MEDAL.silver.base,
  gold: MEDAL.gold.base,
};
