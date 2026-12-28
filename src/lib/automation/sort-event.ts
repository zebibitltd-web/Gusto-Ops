/**
 * Combined sort: the best fish from several batches are counted out and put together in one empty pond as a new batch.
 * This is the planning step: it checks the counts and works out the totals the new batch starts with.
 */
export const MAX_SORT_SOURCES = 8;

export interface SortSourceIn {
  batchId: string; fishCount: number; avgWeightG: number;
  /** Fish alive in the batch right now, by the farm's one headcount. */
  available: number; lotId?: string | null;
}

export type SortPlan =
  | { ok: true; totalFish: number; avgWeightG: number; totalKg: number; leadIndex: number; mixedLots: boolean }
  | { ok: false; message: string };

export function planCombinedSort(sources: SortSourceIn[]): SortPlan {
  if (sources.length < 1) return { ok: false, message: 'Pick at least one batch to take fish from.' };
  if (sources.length > MAX_SORT_SOURCES) return { ok: false, message: `A combined sort takes at most ${MAX_SORT_SOURCES} batches.` };
  const seen = new Set<string>();
  for (const s of sources) {
    if (seen.has(s.batchId)) return { ok: false, message: 'The same batch is listed twice.' };
    seen.add(s.batchId);
    if (!Number.isInteger(s.fishCount) || s.fishCount < 1) return { ok: false, message: 'Every batch needs a fish count of at least 1.' };
    if (!(s.avgWeightG > 0)) return { ok: false, message: 'Every batch needs the average weight of the fish taken.' };
    if (s.fishCount > s.available) return { ok: false, message: `Only ${s.available.toLocaleString('en-US')} fish are available in one of the batches, but ${s.fishCount.toLocaleString('en-US')} were entered.` };
  }
  const totalFish = sources.reduce((a, s) => a + s.fishCount, 0);
  const totalG = sources.reduce((a, s) => a + s.fishCount * s.avgWeightG, 0);
  // The batch with the most fish gives its code, lot and age to the new batch.
  let leadIndex = 0;
  sources.forEach((s, i) => { if (s.fishCount > sources[leadIndex].fishCount) leadIndex = i; });
  const lots = new Set(sources.map(s => s.lotId ?? ''));
  return { ok: true, totalFish, avgWeightG: Math.round((totalG / totalFish) * 100) / 100, totalKg: Math.round(totalG) / 1000, leadIndex, mixedLots: lots.size > 1 };
}
