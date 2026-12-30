import { describe, it, expect } from 'vitest';
import { reasonOk, canReversePayment, remainingPaid, saleAfterReversal, receiptAfterReversal } from './payment-reversal';

describe('reason', () => {
  it('needs at least 3 characters', () => {
    expect(reasonOk('').ok).toBe(false);
    expect(reasonOk('  a ').ok).toBe(false);
    expect(reasonOk(undefined).ok).toBe(false);
    expect(reasonOk('typo').ok).toBe(true);
  });
});

describe('who and when', () => {
  it('only a manager or owner', () => {
    expect(canReversePayment({ reversedAt: null }, 'FARM_HAND').ok).toBe(false);
    expect(canReversePayment({ reversedAt: null }, 'MANAGER').ok).toBe(true);
    expect(canReversePayment({ reversedAt: null }, 'OWNER').ok).toBe(true);
  });
  it('not twice', () => {
    const r = canReversePayment({ reversedAt: new Date() }, 'OWNER');
    expect(r.ok).toBe(false);
  });
});

describe('remaining paid', () => {
  const pays = [
    { id: 'a', amount: 1000, reversedAt: null },
    { id: 'b', amount: 500.5, reversedAt: null },
    { id: 'c', amount: 700, reversedAt: new Date() },
  ];
  it('skips the one being reversed and ones already reversed', () => {
    expect(remainingPaid(pays, 'a')).toBe(500.5);
    expect(remainingPaid(pays, 'b')).toBe(1000);
  });
  it('is zero when nothing else counts', () => {
    expect(remainingPaid([{ id: 'a', amount: 10, reversedAt: null }], 'a')).toBe(0);
  });
  it('does not drift on cents', () => {
    expect(remainingPaid([{ id: 'x', amount: 0.1, reversedAt: null }, { id: 'y', amount: 0.2, reversedAt: null }, { id: 'z', amount: 1, reversedAt: null }], 'z')).toBe(0.3);
  });
});

describe('sale after reversal', () => {
  it('fully paid sale goes back to unpaid when its only payment is reversed', () => {
    expect(saleAfterReversal(200000, 0, 'PAID')).toEqual({ ok: true, paidAmount: 0, status: 'UNPAID' });
  });
  it('one of two payments reversed leaves it partial', () => {
    expect(saleAfterReversal(200000, 120000, 'PAID')).toEqual({ ok: true, paidAmount: 120000, status: 'PARTIAL' });
  });
  it('still fully covered by the others stays paid', () => {
    expect(saleAfterReversal(100, 100, 'PAID')).toEqual({ ok: true, paidAmount: 100, status: 'PAID' });
  });
  it('an overdue sale is recomputed the same way (nightly check re-flags it)', () => {
    expect(saleAfterReversal(100, 40, 'OVERDUE')).toMatchObject({ status: 'PARTIAL', paidAmount: 40 });
  });
  it('cannot reverse on an unapproved or rejected sale', () => {
    expect(saleAfterReversal(100, 0, 'PENDING_APPROVAL').ok).toBe(false);
    expect(saleAfterReversal(100, 0, 'REJECTED').ok).toBe(false);
  });
  it('never goes negative or above the total', () => {
    expect(saleAfterReversal(100, -5, 'PAID')).toMatchObject({ paidAmount: 0 });
    expect(saleAfterReversal(100, 150, 'PAID')).toMatchObject({ paidAmount: 100, status: 'PAID' });
  });
});

describe('receipt after reversal', () => {
  it('follows the same status rule', () => {
    expect(receiptAfterReversal(5000, 0)).toEqual({ paidAmount: 0, status: 'UNPAID' });
    expect(receiptAfterReversal(5000, 2000)).toEqual({ paidAmount: 2000, status: 'PARTIAL' });
    expect(receiptAfterReversal(5000, 5000)).toEqual({ paidAmount: 5000, status: 'PAID' });
  });
});
