import { describe, it, expect } from 'vitest';
import { round2, lineAmount, sumAmounts, formatInvoiceNo } from './money';

describe('money', () => {
  it('rounds to the kobo', () => { expect(round2(0.1 + 0.2)).toBe(0.3); expect(round2(1.005)).toBe(1.01); expect(round2(2.345)).toBe(2.35); });
  it('multiplies without drift', () => { expect(lineAmount(33.3, 1300)).toBe(43290); expect(lineAmount(0.7, 0.1)).toBe(0.07); });
  it('sums rounded amounts', () => { expect(sumAmounts([0.1, 0.2, 0.3])).toBe(0.6); expect(sumAmounts([])).toBe(0); });
  it('formats sequential invoice numbers', () => { expect(formatInvoiceNo(2026, 7)).toBe('INV-2026-0007'); expect(formatInvoiceNo(2026, 12345)).toBe('INV-2026-12345'); });
});

import { weightedMean } from './money';
describe('weightedMean', () => {
  it('weights by size: a big batch outweighs a small one', () => expect(weightedMean([{ value: 1.2, weight: 6000 }, { value: 2, weight: 300 }])).toBeCloseTo(1.238, 3));
  it('is zero with nothing', () => expect(weightedMean([])).toBe(0));
  it('falls back to a plain mean when no weights', () => expect(weightedMean([{ value: 1, weight: 0 }, { value: 3, weight: 0 }])).toBe(2));
});
