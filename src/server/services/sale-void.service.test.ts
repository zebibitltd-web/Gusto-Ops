import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    sale: { findUnique: vi.fn(), update: vi.fn() },
    payment: { count: vi.fn() },
    harvestEvent: { findUnique: vi.fn(), count: vi.fn(), delete: vi.fn(), update: vi.fn(), aggregate: vi.fn() },
    harvestLine: { update: vi.fn() },
    saleLine: { aggregate: vi.fn() },
    batch: { updateMany: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)), harvestEvent: { findUnique: vi.fn() } };
  return { tx, prisma, audit: vi.fn(), feedState: vi.fn(), closeout: vi.fn(async (..._a: unknown[]) => null) };
});
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
vi.mock('@/lib/audit', () => ({ audit: m.audit }));
vi.mock('./batch-state.service', () => ({ getBatchFeedState: (...a: unknown[]) => m.feedState(...a) }));
vi.mock('./closeout.service', () => ({ computeCloseOut: (...a: unknown[]) => m.closeout(...a) }));

import { voidSale, correctHarvestWeight } from './sale-void.service';
const { tx, prisma } = m;

const sale = (o = {}) => ({ id: 's1', status: 'UNPAID', totalAmount: 5000, invoiceNo: 'INV-1', batchId: 'b1', referralSiteId: null, harvestId: 'h1', batch: { id: 'b1', status: 'HARVESTING', pond: { siteId: 'site1' } }, ...o });
beforeEach(() => {
  vi.clearAllMocks();
  tx.sale.findUnique.mockResolvedValue(sale());
  tx.sale.update.mockImplementation(async ({ data }: { data: object }) => ({ id: 's1', ...data }));
  tx.payment.count.mockResolvedValue(0);
  tx.harvestEvent.findUnique.mockResolvedValue({ id: 'h1', method: 'pond-side', fishCount: 100, liveWeightKg: 50, sales: [{ id: 's1', status: 'UNPAID' }], _count: { costs: 0 } });
  tx.harvestEvent.count.mockResolvedValue(0);
});

describe('voidSale', () => {
  it('voids as rejected with the reason, removes the pond-side harvest and puts the batch back to active', async () => {
    const r = await voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['site1']);
    expect(tx.sale.update).toHaveBeenCalledWith({ where: { id: 's1' }, data: { harvestId: null } });
    expect(tx.harvestEvent.delete).toHaveBeenCalledWith({ where: { id: 'h1' } });
    expect(tx.batch.updateMany).toHaveBeenCalledWith({ where: { id: 'b1', status: 'HARVESTING' }, data: { status: 'ACTIVE' } });
    expect(tx.sale.update).toHaveBeenLastCalledWith({ where: { id: 's1' }, data: { status: 'REJECTED', rejectionReason: 'Voided: wrong buyer', paidAmount: 0 } });
    expect(r.harvestRemoved).toBe(true);
    expect(m.audit).toHaveBeenCalledWith('Sale', 's1', 'void', 'u1', expect.anything(), expect.objectContaining({ reason: 'wrong buyer' }), undefined, tx);
  });
  it('keeps a normally recorded harvest', async () => {
    tx.harvestEvent.findUnique.mockResolvedValue({ id: 'h1', method: null, fishCount: 100, liveWeightKg: 50, sales: [], _count: { costs: 0 } });
    const r = await voidSale('s1', 'wrong buyer', 'u1', 'OWNER', ['site1']);
    expect(tx.harvestEvent.delete).not.toHaveBeenCalled();
    expect(r.harvestRemoved).toBe(false);
  });
  it('refuses while payments are live, for a farm hand, a wrong site, a pending sale and a short reason', async () => {
    tx.payment.count.mockResolvedValue(1);
    await expect(voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['site1'])).rejects.toMatchObject({ status: 409 });
    tx.payment.count.mockResolvedValue(0);
    await expect(voidSale('s1', 'wrong buyer', 'u1', 'FARM_HAND', ['site1'])).rejects.toMatchObject({ status: 403 });
    await expect(voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['other'])).rejects.toMatchObject({ status: 403 });
    tx.sale.findUnique.mockResolvedValue(sale({ status: 'PENDING_APPROVAL' }));
    await expect(voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['site1'])).rejects.toMatchObject({ status: 409 });
    tx.sale.findUnique.mockResolvedValue(sale());
    await expect(voidSale('s1', 'x', 'u1', 'MANAGER', ['site1'])).rejects.toMatchObject({ status: 400 });
    expect(tx.harvestEvent.delete).not.toHaveBeenCalled();
  });
  it('a brokered sale (no batch) is scoped by its referral site and touches no harvest', async () => {
    tx.sale.findUnique.mockResolvedValue(sale({ batch: null, batchId: null, harvestId: null, referralSiteId: 'site2' }));
    await expect(voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['site1'])).rejects.toMatchObject({ status: 403 });
    await expect(voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['site2'])).resolves.toMatchObject({ harvestRemoved: false });
  });
  it('refreshes the stored close-out of a closed batch', async () => {
    tx.sale.findUnique.mockResolvedValue(sale({ harvestId: null, batch: { id: 'b1', status: 'CLOSED', pond: { siteId: 'site1' } } }));
    await voidSale('s1', 'wrong buyer', 'u1', 'MANAGER', ['site1']);
    expect(m.closeout).toHaveBeenCalledWith('b1', 'u1', ['site1'], 0, { refresh: true });
  });
});

describe('correctHarvestWeight', () => {
  const h = { id: 'h1', batchId: 'b1', fishCount: 400, type: 'PARTIAL', liveWeightKg: 200, avgWeightG: 500, notes: null, batch: { status: 'HARVESTING', pond: { siteId: 'site1' } }, lines: [{ id: 'l1', weightKg: 150, unitPrice: 1000 }, { id: 'l2', weightKg: 50, unitPrice: 900 }] };
  beforeEach(() => {
    prisma.harvestEvent.findUnique.mockResolvedValue(h);
    tx.harvestEvent.findUnique.mockResolvedValue(h);
    tx.saleLine.aggregate.mockResolvedValueOnce({ _sum: { weightKg: 100 } }).mockResolvedValueOnce({ _sum: { weightKg: 100 } });
    tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 200 } });
    tx.harvestEvent.update.mockImplementation(async ({ data }: { data: object }) => ({ id: 'h1', batchId: 'b1', ...data }));
    m.feedState.mockResolvedValue({ weight: { weightG: 480 } });
  });
  const call = (kg: number, o = {}) => correctHarvestWeight({ harvestId: 'h1', liveWeightKg: kg, reason: 'scale misread', ...o }, 'u1', 'MANAGER', ['site1']);

  it('updates the weight, scales the grade lines and audits', async () => {
    await call(180);
    expect(tx.harvestEvent.update.mock.calls[0][0].data).toMatchObject({ liveWeightKg: 180, avgWeightG: 450 });
    const sum = tx.harvestLine.update.mock.calls.reduce((a, c) => a + c[0].data.weightKg, 0);
    expect(Math.round(sum * 100) / 100).toBe(180);
    expect(m.audit).toHaveBeenCalledWith('HarvestEvent', 'h1', 'correct_weight', 'u1', expect.anything(), expect.objectContaining({ liveWeightKg: 180 }), undefined, tx);
  });
  it('asks for confirmation when the average weight looks wrong', async () => {
    await expect(call(60)).rejects.toMatchObject({ status: 409, code: 'WEIGHT_CHECK' });
    expect(tx.harvestEvent.update).not.toHaveBeenCalled();
  });
  it('refuses to go below the invoiced weight, even when confirmed', async () => {
    await expect(call(80, { confirmWeight: true })).rejects.toMatchObject({ status: 409 });
    expect(tx.harvestEvent.update).not.toHaveBeenCalled();
  });
  it('refuses a farm hand and a wrong site', async () => {
    await expect(correctHarvestWeight({ harvestId: 'h1', liveWeightKg: 180, reason: 'scale misread', confirmWeight: true }, 'u1', 'FARM_HAND', ['site1'])).rejects.toMatchObject({ status: 403 });
    await expect(correctHarvestWeight({ harvestId: 'h1', liveWeightKg: 180, reason: 'scale misread' }, 'u1', 'MANAGER', ['other'])).rejects.toMatchObject({ status: 403 });
  });
});
