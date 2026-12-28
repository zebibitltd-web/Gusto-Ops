import { describe, it, expect } from 'vitest';
import { projectFinance } from './projection-finance';

describe('projectFinance', () => {
  it('counts what was already sold and spreads cost over all the fish, not just those left', () => {
    const r = projectFinance({ totalCostSoFar: 600_000, remainingFeedCost: 100_000, revenueSoFar: 900_000, harvestedKg: 300, remainingBiomassKg: 200, pricePerKg: 3000 });
    expect(r.projectedTotalCost).toBe(700_000);
    expect(r.totalKg).toBe(500);
    expect(r.projectedCostPerKg).toBe(1400);
    expect(r.remainingRevenue).toBe(600_000);
    expect(r.projectedRevenue).toBe(1_500_000);
    expect(r.projectedProfit).toBe(800_000);
  });
  it('before any harvest it behaves as before', () => {
    const r = projectFinance({ totalCostSoFar: 400_000, remainingFeedCost: 50_000, revenueSoFar: 0, harvestedKg: 0, remainingBiomassKg: 300, pricePerKg: 3000 });
    expect(r.projectedRevenue).toBe(900_000);
    expect(r.projectedProfit).toBe(450_000);
    expect(r.projectedCostPerKg).toBe(1500);
  });
  it('shows no revenue when nothing was sold and there is no price, but keeps revenue already earned', () => {
    expect(projectFinance({ totalCostSoFar: 1, remainingFeedCost: 0, revenueSoFar: 0, harvestedKg: 0, remainingBiomassKg: 10, pricePerKg: null }).projectedProfit).toBeNull();
    const r = projectFinance({ totalCostSoFar: 500_000, remainingFeedCost: 0, revenueSoFar: 800_000, harvestedKg: 250, remainingBiomassKg: 0, pricePerKg: null });
    expect(r.projectedRevenue).toBe(800_000);
    expect(r.projectedProfit).toBe(300_000);
  });
  it('does not divide by zero', () => {
    expect(projectFinance({ totalCostSoFar: 10, remainingFeedCost: 0, revenueSoFar: 0, harvestedKg: 0, remainingBiomassKg: 0, pricePerKg: 100 }).projectedCostPerKg).toBe(0);
  });
});
