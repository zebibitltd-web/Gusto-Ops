import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(), batch: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    costRecord: { create: vi.fn() }, pond: { update: vi.fn() }, batchTransfer: { create: vi.fn() },
  };
  return {
    tx,
    scope: vi.fn(),
    db: {
      batch: { findUnique: vi.fn() }, pond: { findUnique: vi.fn() },
      dailyLog: { aggregate: vi.fn() }, harvestEvent: { aggregate: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
    settings: vi.fn(),
    baseline: vi.fn(),
  };
});
vi.mock('@/lib/sites', () => ({ getSessionScope: () => h.scope() }));
vi.mock('@/lib/prisma', () => ({ prisma: h.db }));
vi.mock('@/lib/audit', () => ({ audit: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/services/cost.service', () => ({ getBatchCost: vi.fn(async () => ({ total: 0, recorded: 0, estimated: 0, items: [] })) }));
vi.mock('@/server/services/batch-state.service', () => ({ getBatchFeedState: vi.fn(async () => ({ weight: { weightG: 0 } })) }));
vi.mock('@/lib/automation/baseline', () => ({ getBatchBaseline: () => h.baseline() }));
vi.mock('@/server/services/closeout.service', () => ({ computeCloseOut: vi.fn() }));
vi.mock('@/server/services/task.service', () => ({ generateBatchTasks: vi.fn(async () => 0) }));
vi.mock('@/server/services/feed-settings.service', () => ({ getFeedSettings: () => h.settings() }));
vi.mock('@/lib/finance/transfer-cost', () => ({
  transferBasis: () => ({ recorded: 0, estimated: 0 }),
  costSplitRatio: () => 0.5,
  transferShareByRatio: () => ({ ratio: 0.5, recorded: 0, estimated: 0 }),
}));

import { transferFish } from './batch-transfer';

const hatch = new Date('2026-07-16T00:00:00.000Z');
const source = {
  id: 'src', stage: 'NURSERY', status: 'ACTIVE', stockingDate: new Date('2026-09-14T00:00:00.000Z'), fingerlingsStocked: 3000, fishTransferredOut: 0,
  cohortCode: 'C-260914-POND 004', targetWeightG: 60, feedBrand: 'Happy', proteinPct: 45, feedProductId: 'fp', targetCycleDays: 42, rationFactor: null,
  lotId: 'HAT-17', hatchDate: hatch, supplierName: 'Hatchery A', purchasePricePerFish: 27,
  pond: { code: 'POND 004', siteId: 's1', site: {} }, onboarding: null, children: [],
};
const dest = { id: 'p9', code: 'POND 009', siteId: 's1', site: {}, restingUntil: null, status: 'ACTIVE', batches: [] };
const input = (avgWeightG: number) => ({ fromBatchId: 'src', toPondId: 'p9', fishCount: 1000, avgWeightG, transferDate: '2026-12-28', confirmWeight: true });

beforeEach(() => {
  vi.clearAllMocks();
  h.scope.mockResolvedValue({ farmId: 'f', userId: 'u1', role: 'MANAGER', siteIds: ['s1'] });
  h.settings.mockResolvedValue({ targetWeightNurseryG: 60 });
  h.baseline.mockResolvedValue({ survivors: 3000 });
  h.db.batch.findUnique.mockResolvedValue(source);
  h.db.pond.findUnique.mockResolvedValue(dest);
  h.db.dailyLog.aggregate.mockResolvedValue({ _sum: { deaths: 0 } });
  h.db.harvestEvent.aggregate.mockResolvedValue({ _sum: { fishCount: 0, harvestMortalityCount: 0, liveWeightKg: 0 } });
  h.tx.batch.findUnique.mockResolvedValue({ fishTransferredOut: 0 });
  h.tx.batch.findFirst.mockResolvedValue(null);
  h.tx.batch.create.mockImplementation(async ({ data }: { data: object }) => ({ id: 'new', ...data }));
});

describe('transferFish: lot and stage', () => {
  it('hands the lot, hatch date, supplier and price to the new batch', async () => {
    const r = await transferFish(input(20));
    expect(r.ok).toBe(true);
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ lotId: 'HAT-17', hatchDate: hatch, supplierName: 'Hatchery A', purchasePricePerFish: 27 }) });
  });
  it('keeps fish below the graduation weight in the nursery', async () => {
    await transferFish(input(40));
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ stage: 'NURSERY', targetWeightG: 60 }) });
  });
  it('moves fish at the graduation weight on to grow-out', async () => {
    await transferFish(input(60));
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ stage: 'GROW_OUT', targetWeightG: null }) });
  });
  it('follows a graduation weight changed in settings', async () => {
    h.settings.mockResolvedValue({ targetWeightNurseryG: 30 });
    await transferFish(input(35));
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ stage: 'GROW_OUT' }) });
  });
});

describe('transferFish: headcount', () => {
  it('uses the counted headcount, so fish a recount found missing cannot be moved', async () => {
    h.baseline.mockResolvedValue({ survivors: 40 });
    const r = await transferFish(input(20));
    expect(r).toMatchObject({ ok: false });
    expect(h.tx.batch.create).not.toHaveBeenCalled();
  });
  it('takes off fish moved by another transfer since the headcount was read', async () => {
    h.tx.batch.findUnique.mockResolvedValue({ fishTransferredOut: 2500 });
    const r = await transferFish(input(20));
    expect(r).toMatchObject({ ok: false });
    expect(h.tx.batch.create).not.toHaveBeenCalled();
  });
});
