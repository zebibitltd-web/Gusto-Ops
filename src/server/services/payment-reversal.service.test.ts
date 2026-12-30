import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => {
  const tx = {
    $queryRaw: vi.fn(),
    payment: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    sale: { update: vi.fn() },
    inputPayment: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    inputReceipt: { findUnique: vi.fn(), update: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  return { tx, prisma, audit: vi.fn() };
});
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
vi.mock('@/lib/audit', () => ({ audit: m.audit }));
vi.mock('./batch-state.service', () => ({ getBatchFeedState: vi.fn() }));
vi.mock('./fish-count', () => ({ resolveFishCount: vi.fn(), ESTIMATED_COUNT_NOTE: '' }));
vi.mock('@/lib/automation/baseline', () => ({ getBatchBaseline: vi.fn() }));
vi.mock('./closeout.service', () => ({ computeCloseOut: vi.fn() }));

import { reverseSalePayment } from './sale.service';
import { reverseReceiptPayment } from './receipt.service';

const { tx } = m;
beforeEach(() => { vi.clearAllMocks(); });

describe('reverseSalePayment', () => {
  const pay = { id: 'p1', saleId: 'sale1', amount: 200000, reversedAt: null };
  const sale = (o = {}) => [{ totalAmount: 200000, siteId: 's1', referralSiteId: null, status: 'PAID', ...o }];
  beforeEach(() => {
    tx.payment.findUnique.mockResolvedValue(pay);
    tx.$queryRaw.mockResolvedValue(sale());
    tx.payment.findMany.mockResolvedValue([{ id: 'p1', amount: 200000, reversedAt: null }]);
    tx.payment.update.mockImplementation(async ({ data }: { data: object }) => ({ ...pay, ...data }));
  });

  it('marks the payment reversed, resets the sale to unpaid and audits it', async () => {
    const r = await reverseSalePayment('p1', 'entered twice', 'u1', 'MANAGER', ['s1']);
    expect(tx.payment.update.mock.calls[0][0].data).toMatchObject({ reversedById: 'u1', reverseReason: 'entered twice' });
    expect(tx.payment.update.mock.calls[0][0].data.reversedAt).toBeInstanceOf(Date);
    expect(tx.sale.update).toHaveBeenCalledWith({ where: { id: 'sale1' }, data: { paidAmount: 0, status: 'UNPAID' } });
    expect(r).toMatchObject({ paidAmount: 0, status: 'UNPAID' });
    expect(m.audit).toHaveBeenCalledWith('Payment', 'p1', 'reverse', 'u1', expect.anything(), expect.objectContaining({ reason: 'entered twice' }), undefined, tx);
  });
  it('keeps the other payments counting', async () => {
    tx.payment.findMany.mockResolvedValue([{ id: 'p1', amount: 80000, reversedAt: null }, { id: 'p2', amount: 120000, reversedAt: null }]);
    await reverseSalePayment('p1', 'wrong amount', 'u1', 'OWNER', ['s1']);
    expect(tx.sale.update.mock.calls[0][0].data).toEqual({ paidAmount: 120000, status: 'PARTIAL' });
  });
  it('refuses a farm hand, a wrong site, a short reason, a missing payment and a second reversal', async () => {
    await expect(reverseSalePayment('p1', 'wrong amount', 'u1', 'FARM_HAND', ['s1'])).rejects.toMatchObject({ status: 403 });
    await expect(reverseSalePayment('p1', 'wrong amount', 'u1', 'MANAGER', ['other'])).rejects.toMatchObject({ status: 403 });
    await expect(reverseSalePayment('p1', 'x', 'u1', 'MANAGER', ['s1'])).rejects.toMatchObject({ status: 400 });
    tx.payment.findUnique.mockResolvedValueOnce(null);
    await expect(reverseSalePayment('nope', 'wrong amount', 'u1', 'MANAGER', ['s1'])).rejects.toMatchObject({ status: 404 });
    tx.payment.findUnique.mockResolvedValue({ ...pay, reversedAt: new Date() });
    await expect(reverseSalePayment('p1', 'wrong amount', 'u1', 'MANAGER', ['s1'])).rejects.toMatchObject({ status: 409 });
    expect(tx.sale.update).not.toHaveBeenCalled();
  });
  it('brokered sales are scoped by their referral site', async () => {
    tx.$queryRaw.mockResolvedValue(sale({ siteId: null, referralSiteId: 's2' }));
    await expect(reverseSalePayment('p1', 'wrong amount', 'u1', 'MANAGER', ['s1'])).rejects.toMatchObject({ status: 403 });
    await expect(reverseSalePayment('p1', 'wrong amount', 'u1', 'MANAGER', ['s2'])).resolves.toBeTruthy();
  });
});

describe('reverseReceiptPayment', () => {
  beforeEach(() => {
    tx.inputPayment.findUnique.mockResolvedValue({ id: 'ip1', inputId: 'r1', amount: 5000, reversedAt: null });
    tx.$queryRaw.mockResolvedValue([]);
    tx.inputReceipt.findUnique.mockResolvedValue({ id: 'r1', siteId: 's1', batchId: null, totalAmount: 5000, paidAmount: 5000, paymentStatus: 'PAID' });
    tx.inputPayment.findMany.mockResolvedValue([{ id: 'ip1', amount: 5000, reversedAt: null }]);
  });
  it('recomputes the receipt as unpaid', async () => {
    await reverseReceiptPayment('ip1', 'wrong vendor', 'u1', 'MANAGER', ['s1']);
    expect(tx.inputReceipt.update).toHaveBeenCalledWith({ where: { id: 'r1' }, data: { paidAmount: 0, paymentStatus: 'UNPAID' } });
    expect(tx.inputPayment.update.mock.calls[0][0].data).toMatchObject({ reversedById: 'u1', reverseReason: 'wrong vendor' });
  });
  it('refuses a farm hand, another site and a second reversal', async () => {
    await expect(reverseReceiptPayment('ip1', 'wrong vendor', 'u1', 'FARM_HAND', ['s1'])).rejects.toMatchObject({ status: 403 });
    await expect(reverseReceiptPayment('ip1', 'wrong vendor', 'u1', 'MANAGER', ['zz'])).rejects.toMatchObject({ status: 403 });
    tx.inputPayment.findUnique.mockResolvedValue({ id: 'ip1', inputId: 'r1', amount: 5000, reversedAt: new Date() });
    await expect(reverseReceiptPayment('ip1', 'wrong vendor', 'u1', 'MANAGER', ['s1'])).rejects.toMatchObject({ status: 409 });
  });
});
