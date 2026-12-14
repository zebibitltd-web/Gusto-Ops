import { describe, it, expect } from 'vitest';
import { planReceiptEdit, planPayment, planVoid, paymentStatusFor, kgPerUnit, type ReceiptState } from './receipt-edit';

const feed = (o: Partial<ReceiptState> = {}): ReceiptState => ({
  itemType: 'FEED', unit: 'bag', quantity: 10, remainingQty: 8, unitPrice: 15000,
  paidAmount: 0, feedProductId: 'p1', kgPerBag: 15, voided: false, ...o,
});

describe('planReceiptEdit', () => {
  it('blocks quantity below what has been consumed', () => {
    const r = planReceiptEdit(feed(), { quantity: 1 });
    expect(r.ok).toBe(false);
  });
  it('allows quantity down to exactly the consumed amount and recomputes remaining and stock', () => {
    const r = planReceiptEdit(feed(), { quantity: 2 });
    expect(r).toMatchObject({ ok: true, remainingQty: 0, totalAmount: 30000, stockKgDelta: (2 - 10) * 15 });
  });
  it('increasing quantity adds remaining and stock', () => {
    const r = planReceiptEdit(feed(), { quantity: 12 });
    expect(r).toMatchObject({ ok: true, remainingQty: 10, stockKgDelta: 30 });
  });
  it('a price change re-prices layers at the per-kg cost', () => {
    const r = planReceiptEdit(feed(), { unitPrice: 18000 });
    expect(r).toMatchObject({ ok: true, repriceLayers: true, unitCostPerKg: 1200, totalAmount: 180000 });
  });
  it('does not reprice layers when the price is unchanged', () => {
    const r = planReceiptEdit(feed(), { quantity: 12 });
    expect(r.ok && r.repriceLayers).toBe(false);
  });
  it('blocks a total lower than what is already paid', () => {
    const r = planReceiptEdit(feed({ paidAmount: 100000 }), { unitPrice: 5000 });
    expect(r.ok).toBe(false);
  });
  it('keeps payment status consistent with the new total', () => {
    const r = planReceiptEdit(feed({ paidAmount: 150000 }), { quantity: 10 });
    expect(r.ok && r.paymentStatus).toBe('PAID');
    const r2 = planReceiptEdit(feed({ paidAmount: 150000 }), { quantity: 12 });
    expect(r2.ok && r2.paymentStatus).toBe('PARTIAL');
  });
  it('non-feed receipts never touch stock or layers', () => {
    const r = planReceiptEdit({ ...feed(), itemType: 'MEDICATION', feedProductId: null, unit: 'pcs', remainingQty: 5, quantity: 5 }, { quantity: 8, unitPrice: 100 });
    expect(r).toMatchObject({ ok: true, stockKgDelta: 0, repriceLayers: false });
  });
  it('rejects bad numbers and voided receipts', () => {
    expect(planReceiptEdit(feed(), { quantity: 0 }).ok).toBe(false);
    expect(planReceiptEdit(feed(), { unitPrice: -1 }).ok).toBe(false);
    expect(planReceiptEdit(feed({ voided: true }), { quantity: 5 }).ok).toBe(false);
  });
});

describe('payments', () => {
  it('derives status from paid vs total', () => {
    expect(paymentStatusFor(0, 100)).toBe('UNPAID');
    expect(paymentStatusFor(40, 100)).toBe('PARTIAL');
    expect(paymentStatusFor(100, 100)).toBe('PAID');
  });
  it('accepts a payment up to the outstanding balance, never beyond', () => {
    expect(planPayment(100, 40, 60)).toMatchObject({ ok: true, newPaid: 100, status: 'PAID' });
    expect(planPayment(100, 40, 61).ok).toBe(false);
    expect(planPayment(100, 0, 0).ok).toBe(false);
  });
});

describe('planVoid', () => {
  it('voids an untouched unpaid feed receipt and removes its stock', () => {
    const r = planVoid(feed({ remainingQty: 10 }), 500);
    expect(r).toMatchObject({ ok: true, stockKgDelta: -150 });
  });
  it('refuses when consumed, paid, or when stock would go negative', () => {
    expect(planVoid(feed(), 500).ok).toBe(false);
    expect(planVoid(feed({ remainingQty: 10, paidAmount: 1 }), 500).ok).toBe(false);
    expect(planVoid(feed({ remainingQty: 10 }), 100).ok).toBe(false);
  });
});

describe('kgPerUnit', () => {
  it('maps units to kg', () => {
    expect(kgPerUnit({ unit: 'kg', kgPerBag: 15 })).toBe(1);
    expect(kgPerUnit({ unit: 'bag', kgPerBag: 15 })).toBe(15);
    expect(kgPerUnit({ unit: 'pcs', kgPerBag: 15 })).toBe(0);
  });
});
