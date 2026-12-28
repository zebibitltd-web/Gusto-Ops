import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { batch: { findMany: m.findMany } } }));

import { getScorecard } from './scorecard.service';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const batch = (o: Record<string, unknown>) => ({
  id: 'b1', cohortCode: 'C-1', stage: 'NURSERY', status: 'ACTIVE', parentBatchId: null, lotId: 'L1', supplierName: 'Hatch Co', hatchDate: d('2026-07-16'),
  purchasePricePerFish: 27, stockingDate: d('2026-09-14'), fingerlingsStocked: 5000, avgStartWeightG: 1, fishTransferredOut: 0,
  pond: { code: 'P1', site: { code: 'S' } }, transfersOut: [], harvests: [], logs: [], checks: [], onboarding: null, ...o,
});

describe('getScorecard', () => {
  beforeEach(() => m.findMany.mockReset());

  it('reads only the allowed sites and never test batches', async () => {
    m.findMany.mockResolvedValue([]);
    await getScorecard(['s1', 's2'], 60, d('2026-12-28'));
    const where = m.findMany.mock.calls[0][0].where;
    expect(where.isTest).toBe(false);
    expect(where.pond.siteId.in).toEqual(['s1', 's2']);
  });

  it('scores rows, groups by origin and gives a median only when two batches can be compared', async () => {
    m.findMany.mockResolvedValue([
      batch({ id: 'a', checks: [{ dayNumber: 61, meanWeightG: 10, deathsToDate: 100 }] }),
      batch({ id: 'b', stockingDate: d('2026-10-14'), avgStartWeightG: 4, checks: [{ dayNumber: 31, meanWeightG: 20, deathsToDate: 50 }] }),
    ]);
    const sc = await getScorecard(['s1'], 120, d('2026-12-28'));
    expect(sc.rows).toHaveLength(2);
    expect(sc.rows[0].survivors).toBe(4900);
    expect(sc.origins).toHaveLength(1);
    expect(sc.origins[0].boughtIn).toBe(10000);
    expect(sc.medianWeightAtAge).toBeCloseTo(15, 5);
  });

  it('gives no median from a single comparable batch', async () => {
    m.findMany.mockResolvedValue([batch({ id: 'a', checks: [{ dayNumber: 61, meanWeightG: 10, deathsToDate: 0 }] })]);
    expect((await getScorecard(['s1'], 120, d('2026-12-28'))).medianWeightAtAge).toBeNull();
  });
});
