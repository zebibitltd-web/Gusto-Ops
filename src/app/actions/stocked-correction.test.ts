import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tx = { $queryRaw: vi.fn(), batch: { findUnique: vi.fn(), update: vi.fn() }, batchOnboarding: { update: vi.fn() } };
  return { scope: vi.fn(), tx, db: { batch: { findUnique: vi.fn() }, $transaction: vi.fn() }, audit: vi.fn() };
});
vi.mock('@/lib/sites', () => ({ getSessionScope: () => h.scope() }));
vi.mock('@/lib/prisma', () => ({ prisma: h.db }));
vi.mock('@/lib/audit', () => ({ audit: (...a: unknown[]) => h.audit(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { correctStockedCount, previewStockedCorrection } from './stocked-correction';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const row = (o: Record<string, unknown> = {}) => ({
  id: 'b1', cohortCode: 'C-1', stage: 'NURSERY', status: 'ACTIVE', parentBatchId: null, lotId: null, supplierName: null, hatchDate: null, purchasePricePerFish: null,
  stockingDate: d('2026-09-14'), fingerlingsStocked: 3000, avgStartWeightG: 1, fishTransferredOut: 0, pond: { siteId: 's1', code: 'P1', site: { code: 'S' } },
  transfersOut: [], harvests: [], logs: [{ date: d('2026-10-01'), deaths: 100 }], checks: [], onboarding: null, ...o,
});
const as = (role: string) => h.scope.mockResolvedValue({ farmId: 'f', userId: 'u1', role, siteIds: ['s1'] });
const input = (o: Record<string, unknown> = {}) => ({ batchId: 'b1', newStocked: 3400, reason: 'hatchery delivered 3,400', confirmLarge: false, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  h.db.batch.findUnique.mockResolvedValue(row());
  h.tx.batch.findUnique.mockResolvedValue(row());
  h.db.$transaction.mockImplementation(async (fn: (t: typeof h.tx) => unknown) => fn(h.tx));
});

describe('correctStockedCount', () => {
  it('saves the new count inside a lock and audits old, new and reason', async () => {
    as('MANAGER');
    const r = await correctStockedCount(input());
    expect(r).toMatchObject({ ok: true, data: { stocked: 3400 } });
    expect(h.tx.$queryRaw).toHaveBeenCalled();
    expect(h.tx.batch.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { fingerlingsStocked: 3400 } });
    expect(h.audit).toHaveBeenCalledWith('Batch', 'b1', 'correct_stocked_count', 'u1',
      expect.objectContaining({ fingerlingsStocked: 3000, survivors: 2900 }),
      expect.objectContaining({ fingerlingsStocked: 3400, survivors: 3300, reason: 'hatchery delivered 3,400' }), undefined, h.tx);
  });
  it('never lets a farm hand change it, or touch the database', async () => {
    as('FARM_HAND');
    expect(await correctStockedCount(input())).toMatchObject({ ok: false, code: 'forbidden' });
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });
  it('refuses another site, and does not write when the rules say no', async () => {
    as('MANAGER');
    h.tx.batch.findUnique.mockResolvedValue(row({ pond: { siteId: 'other', code: 'P', site: { code: 'S' } } }));
    expect(await correctStockedCount(input())).toMatchObject({ ok: false, code: 'forbidden' });
    h.tx.batch.findUnique.mockResolvedValue(row({ status: 'CLOSED' }));
    expect(await correctStockedCount(input())).toMatchObject({ ok: false, code: 'conflict' });
    h.tx.batch.findUnique.mockResolvedValue(row());
    expect(await correctStockedCount(input({ reason: '' }))).toMatchObject({ ok: false });
    expect(await correctStockedCount(input({ newStocked: 5000 }))).toMatchObject({ ok: false });
    expect(h.tx.batch.update).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });
});

describe('correctStockedCount: onboarding count', () => {
  const ob = { actualDayNumber: 87, actualMeanWeightG: 350, actualSurvivors: 480, priorDeaths: 0 };
  it('corrects the stocked count and the onboarding count together, and audits both', async () => {
    as('MANAGER');
    h.tx.batch.findUnique.mockResolvedValue(row({ fingerlingsStocked: 500, logs: [], onboarding: ob, checks: [{ dayNumber: 87, meanWeightG: 350, deathsToDate: 0 }] }));
    const r = await correctStockedCount(input({ newStocked: 590, onboardingSurvivors: 590 }));
    expect(r).toMatchObject({ ok: true });
    expect(h.tx.batch.update).toHaveBeenCalledWith({ where: { id: 'b1' }, data: { fingerlingsStocked: 590 } });
    expect(h.tx.batchOnboarding.update).toHaveBeenCalledWith({ where: { batchId: 'b1' }, data: { actualSurvivors: 590 } });
    expect(h.audit).toHaveBeenCalledWith('Batch', 'b1', 'correct_stocked_count', 'u1',
      expect.objectContaining({ fingerlingsStocked: 500, onboardingSurvivors: 480, survivors: 480 }),
      expect.objectContaining({ fingerlingsStocked: 590, onboardingSurvivors: 590, survivors: 590 }), undefined, h.tx);
  });
  it('leaves the onboarding row alone when only the stocked count changes', async () => {
    as('MANAGER');
    h.tx.batch.findUnique.mockResolvedValue(row({ fingerlingsStocked: 500, logs: [], onboarding: ob }));
    await correctStockedCount(input({ newStocked: 590 }));
    expect(h.tx.batchOnboarding.update).not.toHaveBeenCalled();
  });
  it('writes nothing when the rules refuse', async () => {
    as('MANAGER');
    h.tx.batch.findUnique.mockResolvedValue(row({ fingerlingsStocked: 500, logs: [], onboarding: ob }));
    expect(await correctStockedCount(input({ newStocked: 500, onboardingSurvivors: 600 }))).toMatchObject({ ok: false });
    expect(h.tx.batchOnboarding.update).not.toHaveBeenCalled();
    expect(h.tx.batch.update).not.toHaveBeenCalled();
  });
});

describe('previewStockedCorrection', () => {
  it('shows the effect and writes nothing', async () => {
    as('OWNER');
    expect(await previewStockedCorrection(input())).toMatchObject({ ok: true, data: { survivorsBefore: 2900, survivorsAfter: 3300 } });
    expect(h.db.$transaction).not.toHaveBeenCalled();
    expect(h.audit).not.toHaveBeenCalled();
  });
});
