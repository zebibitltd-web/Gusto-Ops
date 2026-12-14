import { describe, it, expect } from 'vitest';
import { transferBasis, transferShare } from './transfer-cost';
import type { CostBreakdown } from './cost-breakdown';

const bd = (lines: [string, number, boolean?][]): CostBreakdown => ({
  lines: lines.map(([key, amount, isEstimate]) => ({ key, label: key, amount, isEstimate: !!isEstimate })),
  total: 0, estimatedTotal: 0, warnings: [], feedFifoCost: 0,
});

describe('transferBasis', () => {
  it('moves fish-linked cost only, not pond utilities, pond expenses or harvest costs', () => {
    const b = transferBasis(bd([['fingerlings', 100000], ['feed_fifo', 60000], ['bill_RENT', 30000], ['pond_expenses', 5000], ['harvest', 2000]]));
    expect(b).toEqual({ recorded: 160000, estimated: 0 });
  });
  it('keeps estimated and recorded cost separate', () => {
    const b = transferBasis(bd([['fingerlings', 100000], ['feed_prior_est', 40000, true]]));
    expect(b).toEqual({ recorded: 100000, estimated: 40000 });
  });
  it('includes earlier transfers so chained moves stay consistent (and never goes negative)', () => {
    expect(transferBasis(bd([['fingerlings', 100000], ['transfer_out', -20000]])).recorded).toBe(80000);
    expect(transferBasis(bd([['transfer_out', -20000]])).recorded).toBe(0);
  });
});

describe('transferShare', () => {
  it('is proportional to fish moved out of fish available', () => {
    expect(transferShare({ recorded: 100000, estimated: 10000 }, 200, 1000)).toEqual({ ratio: 0.2, recorded: 20000, estimated: 2000 });
  });
  it('multiple transfers conserve total cost', () => {
    let basis = { recorded: 100000, estimated: 0 };
    let available = 1000;
    let moved = 0;
    for (const n of [200, 400]) {
      const s = transferShare(basis, n, available);
      moved += s.recorded; basis = { recorded: basis.recorded - s.recorded, estimated: 0 }; available -= n;
    }
    expect(moved).toBe(60000);       // 20,000 then 40,000
    expect(basis.recorded).toBe(40000);
    expect(moved + basis.recorded).toBe(100000);
  });
  it('moving every remaining fish moves the whole basis; no fish available moves nothing', () => {
    expect(transferShare({ recorded: 50000, estimated: 0 }, 300, 300).recorded).toBe(50000);
    expect(transferShare({ recorded: 50000, estimated: 0 }, 10, 0).recorded).toBe(0);
  });
});
