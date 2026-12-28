import { describe, it, expect } from 'vitest';
import { planCombinedSort } from './sort-event';

const src = (o: Partial<Parameters<typeof planCombinedSort>[0][number]> = {}) => ({ batchId: 'a', fishCount: 960, avgWeightG: 10, available: 3000, lotId: 'L1', ...o });

describe('planCombinedSort', () => {
  it('adds the counts and weights the average by fish', () => {
    const r = planCombinedSort([src({ batchId: 'a', fishCount: 1980, avgWeightG: 10 }), src({ batchId: 'b', fishCount: 960, avgWeightG: 10 })]);
    expect(r).toMatchObject({ ok: true, totalFish: 2940, avgWeightG: 10, totalKg: 29.4 });
    const mixed = planCombinedSort([src({ batchId: 'a', fishCount: 100, avgWeightG: 10 }), src({ batchId: 'b', fishCount: 300, avgWeightG: 20 })]);
    expect(mixed).toMatchObject({ ok: true, avgWeightG: 17.5 });
  });
  it('picks the batch with the most fish as the lead', () => {
    const r = planCombinedSort([src({ batchId: 'a', fishCount: 100 }), src({ batchId: 'b', fishCount: 500 }), src({ batchId: 'c', fishCount: 200 })]);
    expect(r).toMatchObject({ ok: true, leadIndex: 1 });
  });
  it('flags fish from different lots', () => {
    expect(planCombinedSort([src({ batchId: 'a', lotId: 'L1' }), src({ batchId: 'b', lotId: 'L2' })])).toMatchObject({ ok: true, mixedLots: true });
    expect(planCombinedSort([src({ batchId: 'a', lotId: 'L1' }), src({ batchId: 'b', lotId: 'L1' })])).toMatchObject({ ok: true, mixedLots: false });
  });
  it('refuses more fish than a batch has, a repeat, a zero count or no weight', () => {
    expect(planCombinedSort([src({ fishCount: 3001 })]).ok).toBe(false);
    expect(planCombinedSort([src({ batchId: 'a' }), src({ batchId: 'a' })]).ok).toBe(false);
    expect(planCombinedSort([src({ fishCount: 0 })]).ok).toBe(false);
    expect(planCombinedSort([src({ avgWeightG: 0 })]).ok).toBe(false);
    expect(planCombinedSort([]).ok).toBe(false);
  });
  it('limits the number of batches', () => {
    const many = Array.from({ length: 9 }, (_, i) => src({ batchId: `b${i}` }));
    expect(planCombinedSort(many).ok).toBe(false);
  });
});
