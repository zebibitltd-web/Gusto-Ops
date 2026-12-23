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
