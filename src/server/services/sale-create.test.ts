import { describe, it, expect, vi, beforeEach } from 'vitest';

// A stand-in for the database: it records what createSale writes and hands out invoice numbers from a counter.
const m = vi.hoisted(() => {
  const state = { counter: 0, counterCalls: 0 };
  const tx = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const q = strings.join('?');
      if (q.includes('InvoiceCounter')) { state.counterCalls++; state.counter++; return [{ lastNo: state.counter }]; }
      return [];
    }),
    sale: { findMany: vi.fn(), aggregate: vi.fn(), create: vi.fn() },
    saleLine: { aggregate: vi.fn() },
    harvestEvent: { aggregate: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    payment: { create: vi.fn() },
    batch: { updateMany: vi.fn() },
  };
  const prisma = {
    batch: { findUnique: vi.fn() },
    buyer: { findUnique: vi.fn() },
    site: { findFirst: vi.fn(), findUnique: vi.fn() },
    sale: { findUnique: vi.fn() },
    harvestEvent: { findUnique: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { state, tx, prisma, audit: vi.fn(), fishCount: vi.fn(), feedState: vi.fn(), baseline: vi.fn() };
});
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
vi.mock('@/lib/audit', () => ({ audit: m.audit }));
vi.mock('./fish-count', () => ({ resolveFishCount: (...a: unknown[]) => m.fishCount(...a), ESTIMATED_COUNT_NOTE: 'est' }));
vi.mock('./batch-state.service', () => ({ getBatchFeedState: (...a: unknown[]) => m.feedState(...a) }));
vi.mock('@/lib/automation/baseline', () => ({ getBatchBaseline: (...a: unknown[]) => m.baseline(...a) }));

import { createSale, type SaleInput } from './sale.service';

const { tx, prisma, state } = m;
const batch = { id: 'b1', status: 'ACTIVE', pond: { siteId: 's1', site: {} } };
const buyer = { id: 'buy1', farmId: 'f1', name: 'Mama Ngozi', creditLimit: 0 };
const input = (o: Partial<SaleInput> = {}): SaleInput => ({
  saleType: 'OWN_FARM', batchId: 'b1', buyerId: 'buy1', date: '2026-12-20', paymentTermsDays: 0,
  lines: [{ gradeCode: 'A', weightKg: 100, unitPrice: 2000 }], ...o,
});

beforeEach(() => {
  vi.clearAllMocks(); state.counter = 0; state.counterCalls = 0;
  prisma.batch.findUnique.mockResolvedValue(batch);
  prisma.buyer.findUnique.mockResolvedValue(buyer);
  prisma.site.findFirst.mockResolvedValue({ farmId: 'f1' });
  prisma.sale.findUnique.mockResolvedValue(null);
  tx.sale.findMany.mockResolvedValue([]);
  tx.sale.aggregate.mockResolvedValue({ _sum: { totalAmount: 0, paidAmount: 0 } });
  tx.saleLine.aggregate.mockResolvedValue({ _sum: { weightKg: 0 } });
  tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 500 } });
  tx.sale.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'sale1', ...data }));
  tx.harvestEvent.create.mockResolvedValue({ id: 'h1' });
  m.fishCount.mockResolvedValue({ count: 300, estimated: false });
  m.feedState.mockResolvedValue({ weight: { weightG: 330 } });
  m.baseline.mockResolvedValue({ survivors: 4000 });
});

const created = () => tx.sale.create.mock.calls[0][0].data;

describe('createSale: statuses and payments', () => {
  it('a manager cash sale is paid at once, with a payment for the full total', async () => {
    await createSale(input(), 'u1', ['s1'], 'MANAGER');
    expect(created()).toMatchObject({ status: 'PAID', paidAmount: 200000, totalAmount: 200000 });
    expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({ amount: 200000, method: 'cash', saleId: 'sale1' });
  });
  it('a farm hand sale waits for approval and records no money', async () => {
    await createSale(input(), 'u1', ['s1'], 'FARM_HAND');
    expect(created()).toMatchObject({ status: 'PENDING_APPROVAL', paidAmount: 0 });
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
  it('a credit sale is unpaid with a due date after the terms', async () => {
    await createSale(input({ paymentTermsDays: 30 }), 'u1', ['s1'], 'OWNER');
    expect(created()).toMatchObject({ status: 'UNPAID', paidAmount: 0 });
    expect((created().dueDate as Date).toISOString().slice(0, 10)).toBe('2027-01-19');
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
  it('the total is the sum of lines rounded to the kobo', async () => {
    await createSale(input({ lines: [{ gradeCode: 'A', weightKg: 10.333, unitPrice: 2350.5 }, { gradeCode: 'B', weightKg: 3.1, unitPrice: 1700 }] }), 'u1', ['s1'], 'MANAGER');
    expect(created().totalAmount).toBe(Math.round((10.333 * 2350.5) * 100) / 100 + 5270);
  });
});

describe('createSale: invoice numbers', () => {
  it('numbers run in order, 0001 then 0002', async () => {
    await createSale(input(), 'u1', ['s1'], 'MANAGER');
    await createSale(input({ lines: [{ gradeCode: 'A', weightKg: 50, unitPrice: 1000 }] }), 'u1', ['s1'], 'MANAGER');
    expect(tx.sale.create.mock.calls[0][0].data.invoiceNo).toMatch(/^INV-\d{4}-0001$/);
    expect(tx.sale.create.mock.calls[1][0].data.invoiceNo).toMatch(/^INV-\d{4}-0002$/);
  });
  it.each([
    ['oversell', () => tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 10 } }), 'OVERSELL'],
    ['duplicate', () => tx.sale.findMany.mockResolvedValue([{ invoiceNo: 'INV-X', buyerId: 'buy1', date: new Date('2026-12-20T00:00:00Z'), totalAmount: 200000, createdAt: new Date() }]), 'DUPLICATE'],
  ])('a refused %s sale does not use up an invoice number', async (_n, arrange, code) => {
    arrange();
    await expect(createSale(input(), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ appCode: code });
    expect(state.counterCalls).toBe(0);
  });
  it('a sale over the credit limit does not use up an invoice number', async () => {
    prisma.buyer.findUnique.mockResolvedValue({ ...buyer, creditLimit: 100000 });
    await expect(createSale(input({ paymentTermsDays: 14 }), 'u1', ['s1'], 'MANAGER')).rejects.toThrow(/Credit limit exceeded/);
    expect(state.counterCalls).toBe(0);
  });
});

describe('createSale: stock, duplicates and credit', () => {
  it('a manager can oversell with a written reason, and it is audited', async () => {
    tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 10 } });
    await createSale(input({ oversellReason: 'Harvest not entered yet' }), 'u1', ['s1'], 'MANAGER');
    expect(m.audit).toHaveBeenCalledWith('Sale', 'oversell-override', 'oversell_override', 'u1', null, expect.objectContaining({ reason: 'Harvest not entered yet' }), undefined, tx);
  });
  it('a farm hand cannot oversell even with a reason', async () => {
    tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 10 } });
    await expect(createSale(input({ oversellReason: 'Harvest not entered yet' }), 'u1', ['s1'], 'FARM_HAND')).rejects.toMatchObject({ appCode: 'OVERSELL' });
  });
  it('earlier sales count against what was harvested', async () => {
    tx.saleLine.aggregate.mockResolvedValue({ _sum: { weightKg: 450 } });
    await expect(createSale(input(), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ appCode: 'OVERSELL' });
  });
  it('a confirmed duplicate goes through', async () => {
    tx.sale.findMany.mockResolvedValue([{ invoiceNo: 'INV-X', buyerId: 'buy1', date: new Date('2026-12-20T00:00:00Z'), totalAmount: 200000, createdAt: new Date() }]);
    await createSale(input({ confirmDuplicate: true }), 'u1', ['s1'], 'MANAGER');
    expect(tx.sale.create).toHaveBeenCalledTimes(1);
  });
  it('credit already owed, plus sales awaiting approval, count against the limit', async () => {
    prisma.buyer.findUnique.mockResolvedValue({ ...buyer, creditLimit: 500000 });
    tx.sale.aggregate
      .mockResolvedValueOnce({ _sum: { totalAmount: 400000, paidAmount: 150000 } })
      .mockResolvedValueOnce({ _sum: { totalAmount: 100000 } });
    // owes 250,000 + 100,000 waiting + 200,000 new = 550,000 > 500,000
    await expect(createSale(input({ paymentTermsDays: 14 }), 'u1', ['s1'], 'MANAGER')).rejects.toThrow(/Credit limit exceeded/);
  });
  it('a cash sale ignores the credit limit', async () => {
    prisma.buyer.findUnique.mockResolvedValue({ ...buyer, creditLimit: 1 });
    await createSale(input(), 'u1', ['s1'], 'MANAGER');
    expect(tx.sale.create).toHaveBeenCalledTimes(1);
  });
});

describe('createSale: access and retries', () => {
  it('refuses a batch at another site', async () => {
    await expect(createSale(input(), 'u1', ['other'], 'MANAGER')).rejects.toMatchObject({ status: 403 });
  });
  it('refuses a buyer from another farm', async () => {
    prisma.site.findFirst.mockResolvedValue({ farmId: 'f2' });
    await expect(createSale(input(), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 404 });
  });
  it('an own-farm sale needs a batch', async () => {
    await expect(createSale(input({ batchId: undefined }), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
  });
  it('a retried offline sale returns the original and creates nothing', async () => {
    prisma.sale.findUnique.mockResolvedValue({ id: 'old', invoiceNo: 'INV-2026-0007' });
    const r = await createSale(input({ clientId: 'c-1' }), 'u1', ['s1'], 'MANAGER');
    expect(r).toMatchObject({ id: 'old' });
    expect(tx.sale.create).not.toHaveBeenCalled();
    expect(state.counterCalls).toBe(0);
  });
});

describe('createSale: pond-side sales', () => {
  it('records the harvest with the sale, links them and marks the batch harvesting', async () => {
    tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 0 } });
    await createSale(input({ pondSide: {}, lines: [{ gradeCode: 'A', weightKg: 100, unitPrice: 2000 }] }), 'u1', ['s1'], 'MANAGER');
    expect(tx.harvestEvent.create.mock.calls[0][0].data).toMatchObject({ batchId: 'b1', type: 'PARTIAL', method: 'pond-side', fishCount: 300, liveWeightKg: 100 });
    expect(created().harvestId).toBe('h1');
    expect(tx.batch.updateMany).toHaveBeenCalledWith({ where: { id: 'b1', status: 'ACTIVE' }, data: { status: 'HARVESTING' } });
  });
  it('a farm hand cannot record a pond-side sale', async () => {
    await expect(createSale(input({ pondSide: {} }), 'u1', ['s1'], 'FARM_HAND')).rejects.toMatchObject({ status: 403 });
  });
  it('pond-side sales are for own-farm sales only', async () => {
    await expect(createSale(input({ saleType: 'AGGREGATED', pondSide: {} }), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
  });
  it('a closed batch takes no pond-side sale', async () => {
    prisma.batch.findUnique.mockResolvedValue({ ...batch, status: 'CLOSED' });
    await expect(createSale(input({ pondSide: {} }), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 409 });
  });
  it('a count the person gave that is far from the average weight asks for confirmation', async () => {
    tx.harvestEvent.aggregate.mockResolvedValue({ _sum: { liveWeightKg: 0 } });
    m.fishCount.mockResolvedValue({ count: 20, estimated: false }); // 100 kg / 20 fish = 5,000 g each vs a 330 g mean
    await expect(createSale(input({ pondSide: { fishCount: 20 } }), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ appCode: 'WEIGHT_CHECK' });
  });
});

describe('createSale: juveniles sold by count', () => {
  const nursery = { ...batch, stage: 'NURSERY' };
  const juv = (o: Record<string, unknown> = {}) => input({ lines: [], juvenile: { fishCount: 1000, avgWeightG: 60, pricePerFish: 300, ...o } });
  beforeEach(() => {
    prisma.batch.findUnique.mockResolvedValue(nursery);
    m.feedState.mockResolvedValue({ weight: { weightG: 55 } });
  });

  it('records one per-fish line, the sale total is count x price, and no weight price is involved', async () => {
    await createSale(juv(), 'u1', ['s1'], 'MANAGER');
    expect(created()).toMatchObject({ totalAmount: 300000, status: 'PAID', paidAmount: 300000 });
    expect(created().lines).toEqual({ create: [{ gradeCode: 'JUVENILE', weightKg: 60, unitPrice: 300, priceBasis: 'FISH', fishCount: 1000, lineTotal: 300000 }] });
  });
  it('takes those fish out of the pond with a partial harvest of the same count and weight', async () => {
    await createSale(juv(), 'u1', ['s1'], 'MANAGER');
    const h = tx.harvestEvent.create.mock.calls[0][0].data;
    expect(h).toMatchObject({ batchId: 'b1', type: 'PARTIAL', fishCount: 1000, liveWeightKg: 60, avgWeightG: 60, notes: 'Juveniles sold by count' });
    expect(h.lines.create[0]).toMatchObject({ gradeCode: 'JUVENILE', count: 1000, weightKg: 60, unitPrice: 5000, lineTotal: 300000 });
    expect(created().harvestId).toBe('h1');
    expect(m.fishCount).not.toHaveBeenCalled(); // the count is given, never estimated
  });
  it('is for managers and owners, own-farm sales and nursery batches only', async () => {
    await expect(createSale(juv(), 'u1', ['s1'], 'FARM_HAND')).rejects.toMatchObject({ status: 403 });
    await expect(createSale({ ...juv(), saleType: 'AGGREGATED' }, 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
    prisma.batch.findUnique.mockResolvedValue({ ...batch, stage: 'GROW_OUT' });
    await expect(createSale(juv(), 'u1', ['s1'], 'MANAGER')).rejects.toThrow(/nursery/);
    expect(tx.sale.create).not.toHaveBeenCalled();
  });
  it('cannot be mixed with weight lines, a harvest or a pond-side sale', async () => {
    await expect(createSale({ ...juv(), lines: [{ gradeCode: 'A', weightKg: 1, unitPrice: 1 }] }, 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
    await expect(createSale({ ...juv(), pondSide: {} }, 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
    await expect(createSale({ ...juv(), harvestId: 'h9' }, 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
  });
  it('refuses bad counts, weights and prices before any record is made', async () => {
    for (const bad of [{ fishCount: 0 }, { avgWeightG: 900 }, { pricePerFish: 0 }]) {
      await expect(createSale(juv(bad), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
    }
    expect(tx.sale.create).not.toHaveBeenCalled();
    expect(tx.harvestEvent.create).not.toHaveBeenCalled();
  });
  it('refuses more fish than the pond holds unless the count is confirmed, and asks about a weight far from the last weigh-in', async () => {
    m.baseline.mockResolvedValue({ survivors: 800 });
    await expect(createSale(juv(), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ appCode: 'OVERCOUNT' });
    m.baseline.mockResolvedValue({ survivors: 4000 });
    m.feedState.mockResolvedValue({ weight: { weightG: 10 } }); // sold at 60 g, pond mean 10 g
    await expect(createSale(juv(), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ appCode: 'WEIGHT_CHECK' });
    expect(tx.sale.create).not.toHaveBeenCalled();
  });
  it('a sale with no lines and no juvenile is refused', async () => {
    await expect(createSale(input({ lines: [] }), 'u1', ['s1'], 'MANAGER')).rejects.toMatchObject({ status: 400 });
  });
  it('a kg sale still records exactly what it did before', async () => {
    prisma.batch.findUnique.mockResolvedValue(batch);
    await createSale(input(), 'u1', ['s1'], 'MANAGER');
    expect(created().lines).toEqual({ create: [{ gradeCode: 'A', weightKg: 100, unitPrice: 2000, lineTotal: 200000 }] });
  });
});
