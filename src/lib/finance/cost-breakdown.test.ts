import { describe, it, expect } from 'vitest';
import { buildCostBreakdown, type CostRaw } from './cost-breakdown';

const base: CostRaw = {
  batchFeedCostPerKg: 1000, receipts: [], logs: [], estimatedLayerCost: 0, costRecords: [],
  harvestCosts: 0, bills: [], pondExpenses: 0, onboardingPriorFeedKg: 0,
};
const total = (r: Partial<CostRaw>) => buildCostBreakdown({ ...base, ...r }).total;

describe('buildCostBreakdown', () => {
  it('FIFO feed cost comes from logs, and live feed stock receipts are NOT double counted', () => {
    const r = buildCostBreakdown({
      ...base,
      receipts: [{ itemType: 'FEED', isBackfill: false, unit: 'kg', quantity: 100, totalAmount: 120000 }],
      logs: [{ feedActualKg: 10, feedCost: 11670, productCostPerKg: 1167 }],
    });
    expect(r.total).toBe(11670);
  });
  it('counts backfilled feed receipts as real prior cost and skips the estimate', () => {
    const r = buildCostBreakdown({
      ...base, onboardingPriorFeedKg: 185,
      receipts: [{ itemType: 'FEED', isBackfill: true, unit: 'kg', quantity: 185, totalAmount: 200000 }],
    });
    expect(r.total).toBe(200000);
    expect(r.estimatedTotal).toBe(0);
  });
  it('estimates prior feed at list price when nothing is recorded, and flags it', () => {
    const r = buildCostBreakdown({ ...base, onboardingPriorFeedKg: 185 });
    expect(r.total).toBe(185000);
    expect(r.estimatedTotal).toBe(185000);
    expect(r.warnings.join(' ')).toContain('estimated');
  });
  it('an OPENING_FEED record replaces the estimate', () => {
    const r = buildCostBreakdown({ ...base, onboardingPriorFeedKg: 185, costRecords: [{ category: 'OPENING_FEED', amount: 210000 }] });
    expect(r.total).toBe(210000);
    expect(r.estimatedTotal).toBe(0);
  });
  it('estimates feed logged before FIFO costing', () => {
    const r = buildCostBreakdown({ ...base, logs: [{ feedActualKg: 4, feedCost: null, productCostPerKg: 1167 }] });
    expect(r.total).toBe(4668);
    expect(r.estimatedTotal).toBe(4668);
  });
  it('shows list-priced FIFO shortfall as an estimate without double counting', () => {
    const r = buildCostBreakdown({ ...base, logs: [{ feedActualKg: 5, feedCost: 700, productCostPerKg: 100 }], estimatedLayerCost: 300 });
    expect(r.total).toBe(700);
    expect(r.estimatedTotal).toBe(300);
  });
  it('warns when fingerling cost is missing, not when present', () => {
    expect(buildCostBreakdown(base).warnings.join(' ')).toContain('Fingerling');
    const r = buildCostBreakdown({ ...base, receipts: [{ itemType: 'FINGERLINGS', isBackfill: false, unit: 'pcs', quantity: 500, totalAmount: 90000 }] });
    expect(r.warnings.join(' ')).not.toContain('Fingerling');
    expect(r.total).toBe(90000);
  });
  it('adds utilities, harvest, misc, pond expenses and non-feed inputs', () => {
    expect(total({
      bills: [{ type: 'RENT', amount: 10000 }, { type: 'POWER_ACTUAL', amount: 5000 }],
      harvestCosts: 2000, pondExpenses: 3000,
      costRecords: [{ category: 'LABOUR', amount: 1000 }],
      receipts: [{ itemType: 'MEDICATION', isBackfill: false, unit: 'pcs', quantity: 1, totalAmount: 4000 }],
    })).toBe(25000);
  });
  it('opening costs are kept separate from misc costs', () => {
    const r = buildCostBreakdown({ ...base, costRecords: [{ category: 'OPENING_FINGERLINGS', amount: 80000 }, { category: 'LABOUR', amount: 500 }] });
    expect(r.lines.find(l => l.key === 'fingerlings')?.amount).toBe(80000);
    expect(r.lines.find(l => l.key === 'misc')?.amount).toBe(500);
  });
  it('transferred-in cost adds, transferred-out cost subtracts, and the estimated part stays flagged', () => {
    const dest = buildCostBreakdown({ ...base, costRecords: [{ category: 'TRANSFER_IN', amount: 20000 }, { category: 'TRANSFER_IN_EST', amount: 2000 }] });
    expect(dest.total).toBe(22000);
    expect(dest.estimatedTotal).toBe(2000);
    const src = buildCostBreakdown({ ...base, receipts: [{ itemType: 'FINGERLINGS', isBackfill: false, unit: 'pcs', quantity: 1, totalAmount: 100000 }], costRecords: [{ category: 'TRANSFER_OUT', amount: 20000 }] });
    expect(src.total).toBe(80000);
  });
  it('a transfer moves cost between batches without changing the farm total', () => {
    const src = buildCostBreakdown({ ...base, receipts: [{ itemType: 'FINGERLINGS', isBackfill: false, unit: 'pcs', quantity: 1, totalAmount: 100000 }], costRecords: [{ category: 'TRANSFER_OUT', amount: 30000 }] });
    const dest = buildCostBreakdown({ ...base, costRecords: [{ category: 'TRANSFER_IN', amount: 30000 }] });
    expect(src.total + dest.total).toBe(100000);
  });
});
