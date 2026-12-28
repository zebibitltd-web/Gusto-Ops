import { describe, it, expect } from 'vitest';
import { planJuvenileSale, pricePerKgOfSale, describeLine } from './juvenile-sale';

describe('planJuvenileSale', () => {
  it('prices by the fish and keeps the weight for stock totals', () => {
    expect(planJuvenileSale({ fishCount: 1000, avgWeightG: 60, pricePerFish: 300 })).toEqual({ ok: true, fishCount: 1000, weightKg: 60, pricePerFish: 300, lineTotal: 300000, pricePerKgEquivalent: 5000 });
  });
  it('rounds the money to the kobo and the weight to the gram', () => {
    expect(planJuvenileSale({ fishCount: 3, avgWeightG: 33.3333, pricePerFish: 12.345 })).toMatchObject({ ok: true, weightKg: 0.1, lineTotal: 37.04 });
  });
  it.each([
    [{ fishCount: 0, avgWeightG: 60, pricePerFish: 300 }],
    [{ fishCount: 10.5, avgWeightG: 60, pricePerFish: 300 }],
    [{ fishCount: 10, avgWeightG: 0, pricePerFish: 300 }],
    [{ fishCount: 10, avgWeightG: 800, pricePerFish: 300 }],
    [{ fishCount: 10, avgWeightG: 60, pricePerFish: 0 }],
    [{ fishCount: 10, avgWeightG: 60, pricePerFish: 500000 }],
  ])('refuses %j', (i) => { expect(planJuvenileSale(i).ok).toBe(false); });
});

describe('pricePerKgOfSale', () => {
  it('uses the line totals, so a rounded line cannot skew the price', () => {
    expect(pricePerKgOfSale([{ weightKg: 10, unitPrice: 2000, lineTotal: 20000 }, { weightKg: 10, unitPrice: 3000, lineTotal: 30000 }])).toBe(2500);
  });
  it('is null for a per-fish sale, which has no price per kg', () => {
    expect(pricePerKgOfSale([{ weightKg: 60, unitPrice: 300, lineTotal: 300000, priceBasis: 'FISH' }])).toBeNull();
    expect(pricePerKgOfSale([])).toBeNull();
  });
});

describe('describeLine', () => {
  it('shows fish and price per fish for juveniles, kg and price per kg otherwise', () => {
    expect(describeLine({ weightKg: 60, unitPrice: 300, priceBasis: 'FISH', fishCount: 1000 })).toEqual({ qty: '1,000 fish', price: '₦300 per fish' });
    expect(describeLine({ weightKg: 12.5, unitPrice: 2000 })).toEqual({ qty: '12.5 kg', price: '₦2,000 per kg' });
  });
});
