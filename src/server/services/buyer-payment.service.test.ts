import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => {
  const tx = { $queryRaw: vi.fn(), buyer: { findUnique: vi.fn() }, payment: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() }, sale: { update: vi.fn() } };
  return { tx, prisma: { $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) }, audit: vi.fn() };
});
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
vi.mock('@/lib/audit', () => ({ audit: m.audit }));
import { recordBuyerPayment } from './sale.service';
const { tx } = m;

const row = (id: string, total: number, paid: number, due: string, site: string | null = 's1') => ({ id, invoiceNo: `INV-${id}`, totalAmount: total, paidAmount: paid, dueDate: new Date(due), date: new Date('2026-11-01'), siteId: site, referralSiteId: null });
const input = { clientId: 'k1', buyerId: 'b1', date: '2026-12-30', amount: 700, method: 'transfer' };

beforeEach(() => {
  vi.clearAllMocks();
  tx.payment.findMany.mockResolvedValue([]); tx.payment.findFirst.mockResolvedValue(null);
  tx.buyer.findUnique.mockResolvedValue({ id: 'b1', farmId: 'f1' });
  tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([row('a', 500, 0, '2026-12-01'), row('b', 400, 100, '2026-12-10'), row('x', 900, 0, '2026-11-01', 'other-site')]);
  tx.payment.create.mockImplementation(async ({ data }: { data: { saleId: string; amount: number } }) => ({ id: `p-${data.saleId}`, ...data }));
});

describe('recordBuyerPayment', () => {
  it('pays oldest due first, updates each invoice, ignores invoices at sites the user cannot see', async () => {
    const r = await recordBuyerPayment(input, 'u1', 'f1', ['s1']);
    expect(r.allocations).toEqual([{ saleId: 'a', invoiceNo: 'INV-a', amount: 500 }, { saleId: 'b', invoiceNo: 'INV-b', amount: 200 }]);
    expect(tx.payment.create.mock.calls.map(c => c[0].data.clientId)).toEqual(['k1:a', 'k1:b']);
    expect(tx.sale.update.mock.calls[0][0]).toMatchObject({ where: { id: 'a' }, data: { paidAmount: 500, status: 'PAID' } });
    expect(tx.sale.update.mock.calls[1][0]).toMatchObject({ where: { id: 'b' }, data: { paidAmount: 300, status: 'PARTIAL' } });
    expect(m.audit).toHaveBeenCalledTimes(2);
  });
  it('refuses more than is owed and saves nothing', async () => {
    await expect(recordBuyerPayment({ ...input, amount: 801 }, 'u1', 'f1', ['s1'])).rejects.toMatchObject({ status: 400 });
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
  it('a retry with the same key returns the first result and records nothing new', async () => {
    tx.payment.findMany.mockResolvedValue([{ id: 'p1', saleId: 'a', amount: 500 }]);
    const r = await recordBuyerPayment(input, 'u1', 'f1', ['s1']);
    expect(r.allocations).toEqual([{ saleId: 'a', amount: 500 }]);
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
  it('rejects a mistyped or future payment date before touching anything', async () => {
    await expect(recordBuyerPayment({ ...input, date: '2062-12-30' }, 'u1', 'f1', ['s1'])).rejects.toMatchObject({ status: 400, appCode: 'BAD_DATE' });
    await expect(recordBuyerPayment({ ...input, date: '2026-02-31' }, 'u1', 'f1', ['s1'])).rejects.toMatchObject({ status: 400 });
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('rejects a buyer from another farm', async () => {
    tx.buyer.findUnique.mockResolvedValue({ id: 'b1', farmId: 'other' });
    await expect(recordBuyerPayment(input, 'u1', 'f1', ['s1'])).rejects.toMatchObject({ status: 404 });
  });
  it('a repeated reference needs confirmation, and confirming lets it through', async () => {
    tx.payment.findFirst.mockResolvedValue({ id: 'old' });
    await expect(recordBuyerPayment({ ...input, reference: 'TX1' }, 'u1', 'f1', ['s1'])).rejects.toMatchObject({ status: 409 });
    tx.$queryRaw.mockReset().mockResolvedValueOnce([]).mockResolvedValueOnce([row('a', 500, 0, '2026-12-01')]);
    const r = await recordBuyerPayment({ ...input, amount: 500, reference: 'TX1', confirmDuplicate: true }, 'u1', 'f1', ['s1']);
    expect(r.payments).toHaveLength(1);
  });
});
