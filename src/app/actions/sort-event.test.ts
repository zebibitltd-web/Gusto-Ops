import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(), batch: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    costRecord: { create: vi.fn() }, pond: { update: vi.fn() }, batchTransfer: { create: vi.fn() },
  };
  return {
    tx, scope: vi.fn(), baseline: vi.fn(), cost: vi.fn(), closeout: vi.fn(), audit: vi.fn(),
    db: {
      batch: { findMany: vi.fn() }, pond: { findUnique: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock('@/lib/sites', () => ({ getSessionScope: () => h.scope() }));
vi.mock('@/lib/prisma', () => ({ prisma: h.db }));
vi.mock('@/lib/audit', () => ({ audit: (...a: unknown[]) => h.audit(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/automation/baseline', () => ({ getBatchBaseline: (id: string) => h.baseline(id) }));
vi.mock('@/server/services/cost.service', () => ({ getBatchCost: (id: string) => h.cost(id) }));
vi.mock('@/server/services/batch-state.service', () => ({ getBatchFeedState: vi.fn(async () => ({ weight: { weightG: 10 } })) }));
vi.mock('@/server/services/closeout.service', () => ({ computeCloseOut: (...a: unknown[]) => h.closeout(...a) }));
vi.mock('@/server/services/task.service', () => ({ generateBatchTasks: vi.fn(async () => 0) }));
vi.mock('@/server/services/feed-settings.service', () => ({ getFeedSettings: vi.fn(async () => ({ targetWeightNurseryG: 60 })) }));

import { combineSort } from './sort-event';

const hatch = new Date('2026-07-16T00:00:00.000Z');
const mk = (id: string, o: Record<string, unknown> = {}) => ({
  id, cohortCode: `C-${id}`, stage: 'NURSERY', status: 'ACTIVE', pondId: `pond-${id}`, stockingDate: new Date('2026-09-14T00:00:00.000Z'), fishTransferredOut: 0,
  feedBrand: 'Happy', proteinPct: 45, feedProductId: 'fp', targetCycleDays: 42, rationFactor: null, targetWeightG: 60,
  lotId: 'L1', hatchDate: hatch, supplierName: 'H', purchasePricePerFish: 27,
  pond: { code: `P-${id}`, siteId: 's1', site: {} }, children: [], ...o,
});
const dest = { id: 'dest', code: 'POND 009', siteId: 's1', site: {}, restingUntil: null, status: 'ACTIVE', batches: [] };
const input = (o: Record<string, unknown> = {}) => ({
  toPondId: 'dest', transferDate: '2026-12-28', confirmWeight: true,
  sources: [{ batchId: 'a', fishCount: 960, avgWeightG: 10 }, { batchId: 'b', fishCount: 1980, avgWeightG: 10 }], ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.scope.mockResolvedValue({ farmId: 'f', userId: 'u1', role: 'MANAGER', siteIds: ['s1'] });
  h.db.batch.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => [mk('a'), mk('b')].filter(b => where.id.in.includes(b.id)));
  h.db.pond.findUnique.mockResolvedValue(dest);
  h.baseline.mockImplementation(async (id: string) => ({ survivors: id === 'a' ? 3000 : 2000 }));
  h.cost.mockResolvedValue({ lines: [{ key: 'fingerlings', amount: 100_000, isEstimate: false }] });
  h.tx.batch.findFirst.mockResolvedValue(null);
  h.tx.batch.findUnique.mockResolvedValue({ fishTransferredOut: 0 });
  h.tx.batch.create.mockImplementation(async ({ data }: { data: object }) => ({ id: 'new', ...data }));
});

describe('combineSort', () => {
  it('starts one batch from the fish of several, with a transfer line and cost for each source', async () => {
    const r = await combineSort(input());
    expect(r).toMatchObject({ ok: true, data: { newBatchId: 'new', totalFish: 2940, sourcesClosed: 0 } });
    expect(h.tx.batch.create).toHaveBeenCalledTimes(1);
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ fingerlingsStocked: 2940, avgStartWeightG: 10, stage: 'NURSERY', lotId: 'L1', hatchDate: hatch, pondId: 'dest' }) });
    expect(h.tx.batchTransfer.create).toHaveBeenCalledTimes(2);
    expect(h.tx.batch.update).toHaveBeenCalledWith({ where: { id: 'a' }, data: { fishTransferredOut: { increment: 960 } } });
    expect(h.tx.batch.update).toHaveBeenCalledWith({ where: { id: 'b' }, data: { fishTransferredOut: { increment: 1980 } } });
    // cost follows the fish by count: 960 of 3000 and 1980 of 2000 of 100,000 each
    const amounts = h.tx.costRecord.create.mock.calls.map(c => [c[0].data.batchId, c[0].data.category, c[0].data.amount]);
    expect(amounts).toContainEqual(['new', 'TRANSFER_IN', 32_000]);
    expect(amounts).toContainEqual(['a', 'TRANSFER_OUT', 32_000]);
    expect(amounts).toContainEqual(['new', 'TRANSFER_IN', 99_000]);
    expect(h.audit).toHaveBeenCalledWith('Batch', 'new', 'combine_sort', 'u1', null, expect.objectContaining({ totalFish: 2940 }), undefined, h.tx);
  });
  it('takes the code and parent from the batch giving the most fish', async () => {
    await combineSort(input());
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ parentBatchId: 'b', cohortCode: 'C-b-T1' }) });
  });
  it('moves the new batch to grow-out when the mean reaches the graduation weight', async () => {
    await combineSort(input({ sources: [{ batchId: 'a', fishCount: 500, avgWeightG: 62 }, { batchId: 'b', fishCount: 500, avgWeightG: 64 }] }));
    expect(h.tx.batch.create).toHaveBeenCalledWith({ data: expect.objectContaining({ stage: 'GROW_OUT', targetWeightG: null }) });
  });
  it('closes a source that gave up all its fish', async () => {
    const r = await combineSort(input({ sources: [{ batchId: 'a', fishCount: 3000, avgWeightG: 10 }, { batchId: 'b', fishCount: 100, avgWeightG: 10 }] }));
    expect(r).toMatchObject({ ok: true, data: { sourcesClosed: 1 } });
    expect(h.closeout).toHaveBeenCalledTimes(1);
    expect(h.closeout.mock.calls[0][0]).toBe('a');
  });
  it('never lets a farm hand sort', async () => {
    h.scope.mockResolvedValue({ farmId: 'f', userId: 'u2', role: 'FARM_HAND', siteIds: ['s1'] });
    expect(await combineSort(input())).toMatchObject({ ok: false, code: 'forbidden' });
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });
  it('refuses more fish than a batch has, writing nothing', async () => {
    const r = await combineSort(input({ sources: [{ batchId: 'a', fishCount: 3001, avgWeightG: 10 }] }));
    expect(r).toMatchObject({ ok: false, code: 'validation' });
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });
  it('refuses a destination that already has a batch, or is one of the sources', async () => {
    h.db.pond.findUnique.mockResolvedValue({ ...dest, batches: [{ id: 'x' }] });
    expect(await combineSort(input())).toMatchObject({ ok: false, code: 'conflict' });
    h.db.pond.findUnique.mockResolvedValue({ ...dest, id: 'pond-a' });
    expect(await combineSort(input({ toPondId: 'pond-a' }))).toMatchObject({ ok: false, code: 'validation' });
  });
  it('asks for a reason before using a resting pond', async () => {
    h.db.pond.findUnique.mockResolvedValue({ ...dest, status: 'RESTING', restingUntil: new Date(Date.now() + 5 * 86_400_000) });
    expect(await combineSort(input())).toMatchObject({ ok: false, code: 'resting' });
  });
  it('re-checks the counts inside the lock when fish moved since they were read', async () => {
    h.tx.batch.findUnique.mockResolvedValue({ fishTransferredOut: 2500 }); // 'a' lost 2,500 fish to another transfer meanwhile
    const r = await combineSort(input());
    expect(r).toMatchObject({ ok: false, code: 'validation' });
    expect(h.tx.batch.create).not.toHaveBeenCalled();
  });
  it('asks to confirm graded weights that are far from the estimate', async () => {
    const r = await combineSort(input({ confirmWeight: undefined, sources: [{ batchId: 'a', fishCount: 100, avgWeightG: 30 }] }));
    expect(r).toMatchObject({ ok: false, code: 'weight_check' });
  });
});
