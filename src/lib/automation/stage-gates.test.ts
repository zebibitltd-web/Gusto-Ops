import { describe, it, expect } from 'vitest';
import { nurseryGate, growOutSortGate, juvenileCost } from './stage-gates';
import { lotAgeDays, inheritLot } from './lot';

describe('nurseryGate', () => {
  it('is ready at the graduation weight', () => {
    expect(nurseryGate({ meanWeightG: 60, targetG: 60, daysInStage: 50, expectedDays: 60 }).ready).toBe(true);
    expect(nurseryGate({ meanWeightG: 75, targetG: 60, daysInStage: 50, expectedDays: 60 }).progressPct).toBe(100);
  });
  it('reports grams to go and progress', () => {
    const g = nurseryGate({ meanWeightG: 15, targetG: 60, daysInStage: 20, expectedDays: 60 });
    expect(g.ready).toBe(false);
    expect(g.gramsToGo).toBe(45);
    expect(g.progressPct).toBe(25);
    expect(g.message).toMatch(/45 g to go/);
  });
  it('says so when it is behind the expected timeline', () => {
    const g = nurseryGate({ meanWeightG: 10, targetG: 60, daysInStage: 75, expectedDays: 60 });
    expect(g.message).toMatch(/15 days past/);
  });
});

describe('growOutSortGate', () => {
  it('triggers at 300 g and not before', () => {
    expect(growOutSortGate({ meanWeightG: 299, triggerG: 300 }).due).toBe(false);
    expect(growOutSortGate({ meanWeightG: 300, triggerG: 300 }).due).toBe(true);
  });
});

describe('juvenileCost', () => {
  it('compares the cost of a surviving fish with the supplier price', () => {
    expect(juvenileCost({ totalCost: 352_600, survivors: 6040, benchmark: 300 })).toMatchObject({ perFish: 58.38, savingPerFish: 241.62, verdict: 'CHEAPER' });
    expect(juvenileCost({ totalCost: 400_000, survivors: 1000, benchmark: 300 })?.verdict).toBe('DEARER');
    expect(juvenileCost({ totalCost: 300_000, survivors: 1000, benchmark: 300 })?.verdict).toBe('LEVEL');
  });
  it('gives nothing without fish or a benchmark', () => {
    expect(juvenileCost({ totalCost: 1, survivors: 0, benchmark: 300 })).toBeNull();
    expect(juvenileCost({ totalCost: 1, survivors: 5, benchmark: 0 })).toBeNull();
  });
});

describe('lot age', () => {
  it('counts whole days from hatching', () => {
    expect(lotAgeDays(new Date('2026-07-16T00:00:00Z'), new Date('2026-09-14T10:00:00Z'))).toBe(60);
  });
  it('is unknown without a hatch date or when hatching is after the date', () => {
    expect(lotAgeDays(null, new Date())).toBeNull();
    expect(lotAgeDays(new Date('2026-12-01'), new Date('2026-11-01'))).toBeNull();
  });
  it('hands the lot on to the next batch', () => {
    expect(inheritLot({ lotId: 'L1', hatchDate: new Date('2026-07-16'), purchasePricePerFish: 27 })).toEqual({ lotId: 'L1', hatchDate: new Date('2026-07-16'), supplierName: null, purchasePricePerFish: 27 });
    expect(inheritLot({})).toEqual({ lotId: null, hatchDate: null, supplierName: null, purchasePricePerFish: null });
  });
});
