import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { costsInWindow, type CostData } from './cost.service';
import { buildBuckets, resolvePeriod } from '@/lib/finance/period';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

const data: CostData = {
  productCost: new Map([['p1', 1000]]),
  expenses: [
    { pondId: 'pond1', amount: 5000, date: d('2026-11-10') },
    { pondId: 'pond1', amount: 7000, date: d('2026-12-05') },
  ],
  rows: {
    batches: [{ id: 'b1', pondId: 'pond1', stockingDate: d('2026-10-01'), closedAt: null, feedProduct: { costPerKg: 1000 }, onboarding: null }],
    receipts: [
      { batchId: 'b1', itemType: 'FINGERLINGS', isBackfill: false, unit: 'fish', quantity: 1000, totalAmount: 300000, deliveryDate: d('2026-10-01') },
      { batchId: 'b1', itemType: 'MEDICATION', isBackfill: false, unit: 'piece', quantity: 1, totalAmount: 20000, deliveryDate: d('2026-11-15') },
    ],
    logs: [
      { batchId: 'b1', date: d('2026-10-20'), feedActualKg: 10, feedCost: 10000, feedProductId: 'p1' },
      { batchId: 'b1', date: d('2026-11-20'), feedActualKg: 20, feedCost: 20000, feedProductId: 'p1' },
      { batchId: 'b1', date: d('2026-12-10'), feedActualKg: 30, feedCost: 30000, feedProductId: 'p1' },
    ],
    estLayers: [],
    costRecords: [],
    harvestCosts: [],
    bills: [
      { batchId: 'b1', type: 'RENT', amount: 30000, month: '2026-11' },
      { batchId: 'b1', type: 'RENT', amount: 31000, month: '2026-12' },
    ],
  },
} as unknown as CostData;

describe('costsInWindow', () => {
  const lifetime = costsInWindow(data).byBatch.get('b1')!.total;

  it('lifetime = fingerlings + medication + feed + rent + pond expenses', () => {
    expect(lifetime).toBe(300000 + 20000 + 60000 + 61000 + 12000);
  });

  it('counts only what falls in the window', () => {
    const nov = resolvePeriod({ range: 'custom', from: '2026-11-01', to: '2026-11-30' }, '2026-12-23').window;
    const r = costsInWindow(data, nov).byBatch.get('b1')!;
    // November: medication 20000 + feed 20000 + whole November rent 30000 + pond expense 5000
    expect(r.total).toBeCloseTo(20000 + 20000 + 30000 + 5000, 4);
  });

  it('monthly buckets over the whole span add up exactly to the lifetime cost', () => {
    const p = resolvePeriod({ range: 'custom', from: '2026-10-01', to: '2026-12-31' }, '2026-12-23');
    const sum = buildBuckets(p).reduce((a, b) => a + costsInWindow(data, b.window).byBatch.get('b1')!.total, 0);
    expect(sum).toBeCloseTo(lifetime, 4);
  });

  it('weekly buckets inside December add up to the whole-December window', () => {
    const p = resolvePeriod({ range: 'custom', from: '2026-12-01', to: '2026-12-31' }, '2026-12-23');
    const weekly = buildBuckets(p);
    expect(weekly.length).toBeGreaterThan(1);
    const sum = weekly.reduce((a, b) => a + costsInWindow(data, b.window).byBatch.get('b1')!.total, 0);
    expect(sum).toBeCloseTo(costsInWindow(data, p.window).byBatch.get('b1')!.total, 4);
    expect(sum).toBeCloseTo(30000 + 31000 + 7000, 4); // December feed + December rent + December pond expense
  });
});
