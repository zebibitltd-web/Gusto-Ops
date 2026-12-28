import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  scope: vi.fn(),
  db: { batch: { findUnique: vi.fn(), update: vi.fn() } },
  audit: vi.fn(),
}));
vi.mock('@/lib/sites', () => ({ getSessionScope: () => h.scope() }));
vi.mock('@/lib/prisma', () => ({ prisma: h.db }));
vi.mock('@/lib/audit', () => ({ audit: (...a: unknown[]) => h.audit(...a) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { updateBatchLot } from './batch-settings';

const batch = { id: 'b1', status: 'ACTIVE', stockingDate: new Date('2026-09-14T00:00:00.000Z'), lotId: null, hatchDate: null, supplierName: null, purchasePricePerFish: null, pond: { siteId: 's1' } };
const as = (role: string) => h.scope.mockResolvedValue({ farmId: 'f', userId: 'u1', role, siteIds: ['s1'] });
const input = (o: Record<string, unknown> = {}) => ({ batchId: 'b1', lotId: 'HAT-17', hatchDate: '2026-07-16', supplierName: 'Hatchery A', purchasePricePerFish: 27, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  h.db.batch.findUnique.mockResolvedValue(batch);
  h.db.batch.update.mockImplementation(async ({ data }: { data: object }) => ({ ...batch, ...data }));
});

describe('updateBatchLot', () => {
  it('lets a manager record the lot and audits before and after', async () => {
    as('MANAGER');
    const r = await updateBatchLot(input());
    expect(r.ok).toBe(true);
    expect(h.db.batch.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lotId: 'HAT-17', supplierName: 'Hatchery A', purchasePricePerFish: 27, hatchDate: new Date('2026-07-16T00:00:00.000Z') }) }));
    expect(h.audit).toHaveBeenCalledWith('Batch', 'b1', 'update_lot', 'u1', expect.objectContaining({ lotId: null }), expect.objectContaining({ lotId: 'HAT-17' }));
  });
  it('never lets a farm hand change it', async () => {
    as('FARM_HAND');
    expect(await updateBatchLot(input())).toMatchObject({ ok: false, code: 'forbidden' });
    expect(h.db.batch.update).not.toHaveBeenCalled();
  });
  it('refuses a hatch date after the stocking date', async () => {
    as('OWNER');
    expect(await updateBatchLot(input({ hatchDate: '2026-09-20' }))).toMatchObject({ ok: false, code: 'validation' });
    expect(h.db.batch.update).not.toHaveBeenCalled();
  });
  it('refuses a batch at a site the user cannot see', async () => {
    as('OWNER'); h.scope.mockResolvedValue({ farmId: 'f', userId: 'u1', role: 'OWNER', siteIds: ['other'] });
    expect(await updateBatchLot(input())).toMatchObject({ ok: false, code: 'forbidden' });
  });
  it('allows clearing the fields, and works on a closed batch (it is a record)', async () => {
    as('OWNER'); h.db.batch.findUnique.mockResolvedValue({ ...batch, status: 'CLOSED', lotId: 'old' });
    const r = await updateBatchLot(input({ lotId: null, hatchDate: null, supplierName: null, purchasePricePerFish: null }));
    expect(r.ok).toBe(true);
    expect(h.db.batch.update).toHaveBeenCalledWith(expect.objectContaining({ data: { lotId: null, hatchDate: null, supplierName: null, purchasePricePerFish: null } }));
  });
  it('rejects a negative price', async () => {
    as('OWNER');
    expect(await updateBatchLot(input({ purchasePricePerFish: -1 }))).toMatchObject({ ok: false, code: 'validation' });
  });
});
