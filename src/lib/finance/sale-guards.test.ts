import { describe, it, expect } from 'vitest';
import { checkSaleStock, isLikelyDuplicateSale, isLikelyDuplicatePayment, isLikelyDuplicateHarvest, checkHarvestCount } from './sale-guards';

const d = (s: string) => new Date(`${s}T12:00:00Z`);

describe('checkSaleStock', () => {
  it('allows selling what is left', () => expect(checkSaleStock(500, 300, 200).ok).toBe(true));
  it('allows a small rounding overshoot', () => expect(checkSaleStock(500, 300, 202).ok).toBe(true));
  it('blocks selling more than was harvested', () => {
    const r = checkSaleStock(500, 300, 400);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('200 kg');
  });
  it('blocks any sale when nothing has been harvested', () => {
    const r = checkSaleStock(0, 0, 10);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('No harvest');
  });
  it('counts earlier sales (800 kg sold of 500 harvested leaves nothing)', () => expect(checkSaleStock(500, 800, 20).ok).toBe(false));
});

describe('isLikelyDuplicateSale', () => {
  const base = { buyerId: 'b1', date: d('2026-12-20'), totalAmount: 650000 };
  const now = d('2026-12-21');
  it('same buyer, day and total entered yesterday', () => expect(isLikelyDuplicateSale(base, { ...base, createdAt: d('2026-12-20') }, now)).toBe(true));
  it('different buyer is fine', () => expect(isLikelyDuplicateSale(base, { ...base, buyerId: 'b2', createdAt: d('2026-12-20') }, now)).toBe(false));
  it('different total is fine', () => expect(isLikelyDuplicateSale(base, { ...base, totalAmount: 700000, createdAt: d('2026-12-20') }, now)).toBe(false));
  it('old matching sale (over 7 days) is fine', () => expect(isLikelyDuplicateSale(base, { ...base, createdAt: d('2026-12-01') }, now)).toBe(false));
});

describe('isLikelyDuplicatePayment', () => {
  const now = new Date('2026-12-21T10:10:00Z');
  const inc = { amount: 100000, method: 'transfer', date: d('2026-12-21'), reference: 'TRX123' };
  it('same reference is a duplicate whenever it was entered', () =>
    expect(isLikelyDuplicatePayment(inc, { ...inc, amount: 5, createdAt: new Date('2026-11-01') }, now)).toBe(true));
  it('same amount, method and day within minutes (double tap)', () =>
    expect(isLikelyDuplicatePayment({ ...inc, reference: '' }, { ...inc, reference: '', createdAt: new Date('2026-12-21T10:05:00Z') }, now)).toBe(true));
  it('same amount an hour later is allowed', () =>
    expect(isLikelyDuplicatePayment({ ...inc, reference: '' }, { ...inc, reference: '', createdAt: new Date('2026-12-21T08:00:00Z') }, now)).toBe(false));
});

describe('isLikelyDuplicateHarvest', () => {
  const h = { date: d('2026-12-20'), fishCount: 400, liveWeightKg: 380 };
  it('same day, count and weight', () => expect(isLikelyDuplicateHarvest(h, h)).toBe(true));
  it('different weight is a separate harvest', () => expect(isLikelyDuplicateHarvest(h, { ...h, liveWeightKg: 200 })).toBe(false));
});

describe('checkHarvestCount', () => {
  it('within survivors', () => expect(checkHarvestCount(1000, 600, 5).ok).toBe(true));
  it('more fish than remain', () => expect(checkHarvestCount(1000, 1500, 0).ok).toBe(false));
  it('small slack for counting error', () => expect(checkHarvestCount(1000, 1010, 0).ok).toBe(true));
});

import { isLikelyDuplicateInput, isInvoiceOverdue, creditCheck } from './sale-guards';
describe('isLikelyDuplicateInput', () => {
  const now = new Date('2026-12-24T10:00:00Z');
  const base = { vendorId: 'v1', itemName: 'Aqua D', quantity: 10, unitPrice: 5000, deliveryDate: new Date('2026-12-24T00:00:00Z'), receiptNo: null };
  const earlier = (mins: number, extra = {}) => ({ ...base, ...extra, recordedAt: new Date(now.getTime() - mins * 60_000) });
  it('flags the same receipt entered twice within 15 minutes', () => { expect(isLikelyDuplicateInput(base, earlier(1), now)).toBe(true); });
  it('ignores the same receipt entered an hour apart', () => { expect(isLikelyDuplicateInput(base, earlier(60), now)).toBe(false); });
  it('ignores a different quantity', () => { expect(isLikelyDuplicateInput(base, earlier(1, { quantity: 11 }), now)).toBe(false); });
  it('ignores a different vendor', () => { expect(isLikelyDuplicateInput(base, earlier(1, { vendorId: 'v2' }), now)).toBe(false); });
  it('flags a reused vendor receipt number at any time', () => {
    expect(isLikelyDuplicateInput({ ...base, receiptNo: 'R-77' }, earlier(5000, { receiptNo: ' r-77 ', quantity: 3 }), now)).toBe(true);
  });
});
describe('isInvoiceOverdue', () => {
  it('is not overdue on the due day itself', () => { expect(isInvoiceOverdue(new Date('2026-12-24T00:00:00Z'), new Date('2026-12-24T00:00:00Z'))).toBe(false); });
  it('is overdue the day after', () => { expect(isInvoiceOverdue(new Date('2026-12-24T00:00:00Z'), new Date('2026-12-25T00:00:00Z'))).toBe(true); });
});
describe('creditCheck', () => {
  it('counts invoices waiting for approval', () => { expect(creditCheck(100, 40, 50, 20).ok).toBe(false); });
  it('passes within the limit', () => { expect(creditCheck(100, 40, 20, 20).ok).toBe(true); });
  it('treats 0 as no limit set', () => { const r = creditCheck(0, 1e6, 0, 1e6); expect(r.ok).toBe(true); expect(r.unlimited).toBe(true); });
});

import { harvestWeightCheck } from './sale-guards';
describe('harvestWeightCheck', () => {
  it('accepts a final harvest near the mean', () => { expect(harvestWeightCheck(1050, 1000, 'FINAL').ok).toBe(true); });
  it('flags a final harvest far from the mean', () => { expect(harvestWeightCheck(2000, 1000, 'FINAL').ok).toBe(false); });
  it('lets a partial harvest pick larger fish', () => { expect(harvestWeightCheck(1800, 1000, 'PARTIAL').ok).toBe(true); });
  it('flags an implausibly large partial average', () => { expect(harvestWeightCheck(5000, 1000, 'PARTIAL').ok).toBe(false); });
  it('does not judge without a known mean weight', () => { expect(harvestWeightCheck(5000, null).ok).toBe(true); });
});

import { estimateFishCount } from './sale-guards';
describe('estimateFishCount', () => {
  it('divides weight by the mean fish weight', () => { expect(estimateFishCount(199, 800)).toBe(249); });
  it('never exceeds the fish remaining', () => { expect(estimateFishCount(199, 800, 100)).toBe(100); });
  it('is null without a mean weight', () => { expect(estimateFishCount(199, null)).toBeNull(); });
  it('is at least one fish', () => { expect(estimateFishCount(0.01, 800)).toBe(1); });
});

import { canApproveSale } from './sale-guards';
describe('canApproveSale', () => {
  it('blocks the person who recorded the sale', () => expect(canApproveSale('u1', 'u1').ok).toBe(false));
  it('lets someone else approve', () => expect(canApproveSale('u1', 'u2').ok).toBe(true));
  it('allows an old sale with no recorded maker', () => expect(canApproveSale(null, 'u2').ok).toBe(true));
});
