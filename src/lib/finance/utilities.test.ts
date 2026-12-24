import { describe, it, expect } from 'vitest';
import { computeFixedBills, allocateShares, activeOn, rateInForce, isValidMonth, monthRange, type BillRate } from './utilities';

const D = (s: string) => new Date(`${s}T00:00:00Z`);
const rate = (id: string, pondId: string, type: string, amount: number, from: string, created = '2026-01-01T00:00:00Z'): BillRate =>
  ({ id, pondId, type, amount, effectiveFrom: D(from), createdAt: new Date(created) });

describe('computeFixedBills', () => {
  it('bills a full month at the monthly rate for a pond active all month', () => {
    const r = computeFixedBills({
      month: '2026-11', today: D('2026-12-15'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2026-09-11'), closedAt: null }],
      rates: [rate('r1', 'p1', 'RENT', 30000, '2026-01-01'), rate('r2', 'p1', 'POWER', 15000, '2026-01-01')],
    });
    expect(r.bills.find(b => b.type === 'RENT')?.amount).toBe(30000);
    expect(r.bills.find(b => b.type === 'POWER')?.amount).toBe(15000);
    expect(r.missing).toEqual([]);
  });
  it('pro-rates by active days, stocking day inclusive', () => {
    const r = computeFixedBills({
      month: '2026-11', today: D('2026-12-15'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2026-11-11'), closedAt: null }],
      rates: [rate('r1', 'p1', 'RENT', 30000, '2026-01-01')],
    });
    // Nov 11..30 = 20 days of 30
    expect(r.bills[0]).toMatchObject({ type: 'RENT', amount: 20000, activeDays: 20 });
  });
  it('accrues the current month only up to today', () => {
    const r = computeFixedBills({
      month: '2026-12', today: D('2026-12-10'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2026-09-01'), closedAt: null }],
      rates: [rate('r1', 'p1', 'RENT', 31000, '2026-01-01')],
    });
    expect(r.bills[0].amount).toBe(10000); // 10 of 31 days
  });
  it('stops billing at the closing day (inclusive) and never bills an empty pond', () => {
    const closed = computeFixedBills({
      month: '2026-12', today: D('2026-12-31'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2026-09-01'), closedAt: D('2026-12-09') }],
      rates: [rate('r1', 'p1', 'RENT', 31000, '2026-01-01')],
    });
    expect(closed.bills[0].amount).toBe(9000);
    const before = computeFixedBills({
      month: '2026-12', today: D('2026-12-31'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2027-01-05'), closedAt: null }],
      rates: [rate('r1', 'p1', 'RENT', 31000, '2026-01-01')],
    });
    expect(before.bills).toEqual([]);
  });
  it('uses the rate in force on each day when a rate changes mid-month', () => {
    const r = computeFixedBills({
      month: '2026-11', today: D('2026-12-31'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2026-01-01'), closedAt: null }],
      rates: [rate('r1', 'p1', 'RENT', 30000, '2026-01-01'), rate('r2', 'p1', 'RENT', 60000, '2026-11-16')],
    });
    // 15 days @30000/30 + 15 days @60000/30 = 15000 + 30000
    expect(r.bills[0].amount).toBe(45000);
  });
  it('reports ponds that are active but have no rate set, instead of silently billing 0', () => {
    const r = computeFixedBills({
      month: '2026-11', today: D('2026-12-31'),
      batches: [{ id: 'b1', pondId: 'p1', stockingDate: D('2026-01-01'), closedAt: null }],
      rates: [rate('r1', 'p1', 'RENT', 30000, '2026-01-01')],
    });
    expect(r.missing).toEqual([{ pondId: 'p1', batchId: 'b1', type: 'POWER' }]);
    expect(r.bills.map(b => b.type)).toEqual(['RENT']);
  });
  it('gives each batch of the same pond its own bill in a changeover month', () => {
    const r = computeFixedBills({
      month: '2026-11', today: D('2026-12-31'),
      batches: [
        { id: 'old', pondId: 'p1', stockingDate: D('2026-06-01'), closedAt: D('2026-11-10') },
        { id: 'new', pondId: 'p1', stockingDate: D('2026-11-20'), closedAt: null },
      ],
      rates: [rate('r1', 'p1', 'RENT', 30000, '2026-01-01')],
    });
    expect(r.bills.map(b => [b.batchId, b.amount])).toEqual([['old', 10000], ['new', 11000]]);
  });
});

describe('rateInForce', () => {
  it('breaks same-day ties by newest creation time', () => {
    const rates = [rate('a', 'p1', 'RENT', 10000, '2026-12-09', '2026-12-09T08:00:00Z'), rate('b', 'p1', 'RENT', 11000, '2026-12-09', '2026-12-09T09:00:00Z')];
    expect(rateInForce(rates, 'p1', 'RENT', Date.UTC(2026, 11, 20))?.amount).toBe(11000);
  });
  it('ignores rates not yet effective', () => {
    expect(rateInForce([rate('a', 'p1', 'RENT', 1, '2027-01-01')], 'p1', 'RENT', Date.UTC(2026, 11, 20))).toBeNull();
  });
});

describe('allocateShares', () => {
  it('splits equally and sums exactly (no lost kobo)', () => {
    const s = allocateShares(100, [1, 1, 1]);
    expect(s.reduce((a, x) => a + x, 0)).toBeCloseTo(100, 2);
    expect(s.sort()).toEqual([33.33, 33.33, 33.34]);
  });
  it('splits by weight', () => {
    expect(allocateShares(1000, [1, 3])).toEqual([250, 750]);
  });
  it('falls back to equal when all weights are zero, and handles no targets', () => {
    expect(allocateShares(10, [0, 0])).toEqual([5, 5]);
    expect(allocateShares(10, [])).toEqual([]);
  });
});

describe('activeOn / isValidMonth', () => {
  it('finds batches holding a pond on a date, inclusive of stocking and closing day', () => {
    const bs = [
      { id: 'a', stockingDate: D('2026-09-01'), closedAt: D('2026-12-09') },
      { id: 'b', stockingDate: D('2026-12-10'), closedAt: null },
    ];
    expect(activeOn(bs, D('2026-12-09')).map(x => x.id)).toEqual(['a']);
    expect(activeOn(bs, D('2026-12-10')).map(x => x.id)).toEqual(['b']);
  });
  it('validates month strings', () => {
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('26-12')).toBe(false);
  });
});

describe('monthRange', () => {
  it('lists months inclusively across a year boundary', () => {
    expect(monthRange('2026-10', '2027-01')).toEqual(['2026-10', '2026-11', '2026-12', '2027-01']);
    expect(monthRange('2026-12', '2026-12')).toEqual(['2026-12']);
  });
  it('returns nothing for bad or reversed input and caps the length', () => {
    expect(monthRange('2026-12', '2026-01')).toEqual([]);
    expect(monthRange('x', '2026-01')).toEqual([]);
    expect(monthRange('2010-01', '2026-12')).toHaveLength(36);
  });
});

describe('changeover day', () => {
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  it('bills the changeover day once (to the new batch)', () => {
    const rates = [{ id: 'r', pondId: 'p', type: 'RENT', amount: 3100, effectiveFrom: day('2026-01-01'), createdAt: day('2026-01-01') }];
    const batches = [
      { id: 'a', pondId: 'p', stockingDate: day('2026-12-01'), closedAt: day('2026-12-10') },
      { id: 'b', pondId: 'p', stockingDate: day('2026-12-10'), closedAt: null },
    ];
    const r = computeFixedBills({ month: '2026-12', today: day('2026-12-31'), batches, rates });
    const rent = (id: string) => r.bills.find(x => x.batchId === id && x.type === 'RENT')!.amount;
    expect(rent('a')).toBe(900);   // 9 days
    expect(rent('b')).toBe(2200);  // 22 days, 10th to 31st
  });
  it('activeOn gives the changeover day to the newer batch only', () => {
    const batches = [
      { id: 'a', pondId: 'p', stockingDate: day('2026-12-01'), closedAt: day('2026-12-10') },
      { id: 'b', pondId: 'p', stockingDate: day('2026-12-10'), closedAt: null },
    ];
    expect(activeOn(batches, day('2026-12-10')).map(b => b.id)).toEqual(['b']);
    expect(activeOn(batches, day('2026-12-09')).map(b => b.id)).toEqual(['a']);
  });
});
