/**
 * Stocking density rules per pond. The farm's own working numbers, shown as warnings (never blocks):
 *   grow-out and finishing: 800 to 1,000 fish per pond. Below 800 is understocked, above 1,000 is overstocked.
 *   nursery: 5,000 fish per pond is the recommendation; above it is overstocked.
 */
export const GROWOUT_MIN_PER_POND = 800;
export const GROWOUT_MAX_PER_POND = 1000;
export const NURSERY_RECOMMENDED_PER_POND = 5000;

export type DensityStatus = 'UNDER' | 'OK' | 'OVER';

export interface Density {
  status: DensityStatus;
  /** Lowest fish count that is not understocked (null where the rule has no lower limit). */
  min: number | null;
  max: number;
  message: string | null;
}

export function stockingDensity(stage: string, count: number): Density {
  const n = Number.isFinite(count) ? Math.floor(count) : 0;
  const fmt = (x: number) => x.toLocaleString('en-US');
  if (stage === 'NURSERY') {
    const max = NURSERY_RECOMMENDED_PER_POND;
    if (n > max) return { status: 'OVER', min: null, max, message: `${fmt(n)} fish is above the nursery recommendation of ${fmt(max)} per pond. Overstocked.` };
    return { status: 'OK', min: null, max, message: null };
  }
  const min = GROWOUT_MIN_PER_POND, max = GROWOUT_MAX_PER_POND;
  if (n <= 0) return { status: 'OK', min, max, message: null };
  if (n < min) return { status: 'UNDER', min, max, message: `${fmt(n)} fish is below ${fmt(min)} per pond. Understocked. Consider combining ponds.` };
  if (n > max) return { status: 'OVER', min, max, message: `${fmt(n)} fish is above ${fmt(max)} per pond. Overstocked. Growth and survival will suffer.` };
  return { status: 'OK', min, max, message: null };
}
