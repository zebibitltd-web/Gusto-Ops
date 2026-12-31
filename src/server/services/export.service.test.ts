import { describe, it, expect, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ prisma: { sale: { findMany: vi.fn() }, payment: { findMany: vi.fn() }, expense: { findMany: vi.fn() }, inputReceipt: { findMany: vi.fn() } } }));
vi.mock('@/lib/prisma', () => ({ prisma: m.prisma }));
import { buildExport } from './export.service';

const sc = { farmId: 'f1', siteIds: ['s1'] };
const from = new Date('2026-01-01'), to = new Date('2026-12-31');
beforeEach(() => vi.clearAllMocks());

describe('buildExport', () => {
  it('always limits queries to the farm and the caller\'s sites', async () => {
    m.prisma.sale.findMany.mockResolvedValue([]); m.prisma.payment.findMany.mockResolvedValue([]); m.prisma.expense.findMany.mockResolvedValue([]); m.prisma.inputReceipt.findMany.mockResolvedValue([]);
    for (const k of ['sales', 'payments', 'expenses', 'vendor-receipts', 'receivables'] as const) await buildExport(k, sc, from, to);
    const text = JSON.stringify([m.prisma.sale.findMany.mock.calls, m.prisma.payment.findMany.mock.calls, m.prisma.expense.findMany.mock.calls, m.prisma.inputReceipt.findMany.mock.calls]);
    expect(text).toContain('f1'); expect(text).toContain('s1');
    for (const c of [...m.prisma.sale.findMany.mock.calls, ...m.prisma.payment.findMany.mock.calls, ...m.prisma.inputReceipt.findMany.mock.calls]) expect(c[0].take).toBe(50_000);
  });
  it('marks voided sales and does not count rejected balances', async () => {
    const base = { buyer: { name: 'Mama T' }, batch: null, lines: [{ weightKg: 10 }], date: new Date('2026-05-01'), dueDate: new Date('2026-05-15'), saleType: 'DIRECT', paymentTermsDays: 14, totalAmount: 1000, paidAmount: 0 };
    m.prisma.sale.findMany.mockResolvedValue([
      { ...base, invoiceNo: 'INV-1', status: 'PAID', rejectionReason: null },
      { ...base, invoiceNo: 'INV-2', status: 'REJECTED', rejectionReason: 'Voided: wrong buyer' },
    ]);
    const csv = await buildExport('sales', sc, from, to);
    expect(csv).toContain('VOIDED'); expect(csv).toContain('INV-2');
    const line = csv.split('\r\n').find(l => l.includes('INV-2'))!;
    expect(line).toContain(',0,'); // balance 0 for a rejected sale
  });
  it('marks reversed payments as not counted and guards against spreadsheet formulas', async () => {
    m.prisma.payment.findMany.mockResolvedValue([
      { date: new Date('2026-05-02'), sale: { invoiceNo: 'INV-1', buyer: { name: '=HYPERLINK("x")' } }, method: 'cash', reference: null, amount: 500, reversedAt: new Date('2026-05-03'), reverseReason: 'bounced' },
    ]);
    const csv = await buildExport('payments', sc, from, to);
    expect(csv).toContain('Reversed (not counted)');
    expect(csv).toContain("'=HYPERLINK");
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
  });
});
