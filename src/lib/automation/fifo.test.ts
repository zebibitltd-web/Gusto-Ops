import { describe, it, expect } from 'vitest';
import { planFifo, sliceCost } from './fifo';

const bag = (id: string, units: number, price: number) => ({ id, remainingUnits: units, unitPrice: price, kgPerUnit: 15 });
const kg = (id: string, units: number, price: number) => ({ id, remainingUnits: units, unitPrice: price, kgPerUnit: 1 });

describe('planFifo', () => {
  it('takes from the oldest receipt first', () => {
    const s = planFifo([kg('a', 10, 100), kg('b', 10, 200)], 4, 999);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ receiptId: 'a', quantityKg: 4, unitCostPerKg: 100, isEstimate: false });
  });
  it('spans receipts and prices each slice at its own receipt cost', () => {
    const s = planFifo([kg('a', 3, 100), kg('b', 10, 200)], 5, 999);
    expect(s.map(x => [x.receiptId, x.quantityKg])).toEqual([['a', 3], ['b', 2]]);
    expect(sliceCost(s)).toBe(3 * 100 + 2 * 200);
  });
  it('converts bag receipts to kg correctly', () => {
    const s = planFifo([bag('a', 2, 15000)], 15, 0); // 2 bags of 15kg @ 15000/bag = 1000/kg
    expect(s[0].unitCostPerKg).toBe(1000);
    expect(s[0].unitsTaken).toBe(1);
    expect(sliceCost(s)).toBe(15000);
  });
  it('prices any shortfall at list cost and flags it as an estimate', () => {
    const s = planFifo([kg('a', 2, 100)], 5, 150);
    expect(s).toHaveLength(2);
    expect(s[1]).toMatchObject({ receiptId: null, quantityKg: 3, unitCostPerKg: 150, isEstimate: true });
  });
  it('is a no-op for zero kg', () => {
    expect(planFifo([kg('a', 2, 100)], 0, 150)).toEqual([]);
  });
  it('skips empty receipts', () => {
    const s = planFifo([kg('a', 0, 100), kg('b', 5, 200)], 2, 0);
    expect(s[0].receiptId).toBe('b');
  });
});
