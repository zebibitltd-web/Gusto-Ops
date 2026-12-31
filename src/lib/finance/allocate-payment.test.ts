import { describe, it, expect } from 'vitest';
import { allocatePayment, owedTotal, type OpenInvoice } from './allocate-payment';

const inv = (id: string, balance: number, dueDate: string, date = '2026-11-01'): OpenInvoice => ({ id, invoiceNo: `INV-${id}`, balance, dueDate, date });
const open = [inv('c', 300, '2026-12-20'), inv('a', 500, '2026-12-01'), inv('b', 200, '2026-12-10')];

describe('allocatePayment', () => {
  it('pays the oldest due date first and fills each invoice before the next', () => {
    const r = allocatePayment(600, open);
    expect(r).toMatchObject({ ok: true, owed: 1000 });
    expect(r.ok && r.allocations).toEqual([{ saleId: 'a', invoiceNo: 'INV-a', amount: 500 }, { saleId: 'b', invoiceNo: 'INV-b', amount: 100 }]);
  });
  it('clears everything when the amount equals what is owed', () => {
    const r = allocatePayment(1000, open);
    expect(r.ok && r.allocations.map(a => a.amount)).toEqual([500, 200, 300]);
  });
  it('allocations always add up to the payment (cents)', () => {
    const r = allocatePayment(333.33, [inv('x', 100.1, '2026-12-01'), inv('y', 400, '2026-12-02')]);
    expect(r.ok && Math.round(r.allocations.reduce((a, x) => a + x.amount, 0) * 100) / 100).toBe(333.33);
  });
  it('refuses more than is owed, zero, negative and no open invoices', () => {
    expect(allocatePayment(1000.5, open).ok).toBe(false);
    expect(allocatePayment(0, open).ok).toBe(false);
    expect(allocatePayment(-5, open).ok).toBe(false);
    expect(allocatePayment(10, []).ok).toBe(false);
    expect(allocatePayment(10, [inv('z', 0, '2026-12-01')]).ok).toBe(false);
  });
  it('tolerates a one-kobo rounding difference', () => { expect(allocatePayment(1000.01, open).ok).toBe(true); });
  it('equal due dates are settled by invoice date, then number', () => {
    const r = allocatePayment(50, [inv('b', 100, '2026-12-01', '2026-11-05'), inv('a', 100, '2026-12-01', '2026-11-01')]);
    expect(r.ok && r.allocations[0].saleId).toBe('a');
  });
  it('owedTotal ignores negative balances', () => { expect(owedTotal([inv('a', 100, 'x'), inv('b', -5, 'x')])).toBe(100); });
});
