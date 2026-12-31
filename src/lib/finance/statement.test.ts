import { describe, it, expect } from 'vitest';
import { buildLedger, agingBuckets } from './statement';

const sales = [
  { invoiceNo: 'INV-1', date: '2026-10-05', dueDate: '2026-10-19', totalAmount: 1000, paidAmount: 400 },
  { invoiceNo: 'INV-2', date: '2026-12-01', dueDate: '2026-12-15', totalAmount: 500, paidAmount: 0 },
];
const pays = [{ date: '2026-10-20', amount: 400, method: 'transfer', reference: 'TX9', invoiceNo: 'INV-1' }];

describe('buildLedger', () => {
  it('runs a balance through invoices and payments', () => {
    const l = buildLedger(sales, pays, '2026-01-01');
    expect(l.rows.map(r => r.balance)).toEqual([1000, 600, 1100]);
    expect(l.closing).toBe(1100); expect(l.opening).toBe(0);
    expect(l.rows[1].text).toMatch(/Payment \(transfer\) TX9 for INV-1/);
  });
  it('rolls earlier activity into an opening balance', () => {
    const l = buildLedger(sales, pays, '2026-11-01');
    expect(l.opening).toBe(600); expect(l.rows).toHaveLength(1); expect(l.rows[0].balance).toBe(1100);
  });
  it('an invoice and a payment on the same day: invoice first', () => {
    const l = buildLedger([{ invoiceNo: 'A', date: '2026-12-01', dueDate: '2026-12-01', totalAmount: 100, paidAmount: 100 }], [{ date: '2026-12-01', amount: 100, method: 'cash', reference: null, invoiceNo: 'A' }], '2026-01-01');
    expect(l.rows.map(r => r.balance)).toEqual([100, 0]);
  });
  it('empty is zero', () => { expect(buildLedger([], [], '2026-01-01')).toEqual({ opening: 0, rows: [], closing: 0 }); });
});

describe('agingBuckets', () => {
  it('splits unpaid balances by days past due', () => {
    const a = agingBuckets([
      { invoiceNo: '1', date: '', dueDate: '2026-12-31', totalAmount: 100, paidAmount: 0 },
      { invoiceNo: '2', date: '', dueDate: '2026-12-21', totalAmount: 200, paidAmount: 50 },
      { invoiceNo: '3', date: '', dueDate: '2026-11-15', totalAmount: 300, paidAmount: 0 },
      { invoiceNo: '4', date: '', dueDate: '2026-09-01', totalAmount: 400, paidAmount: 0 },
      { invoiceNo: '5', date: '', dueDate: '2026-01-01', totalAmount: 50, paidAmount: 50 },
    ], '2026-12-31');
    expect(a).toEqual({ current: 100, d1_30: 150, d31_60: 300, d61plus: 400, total: 950 });
  });
});
