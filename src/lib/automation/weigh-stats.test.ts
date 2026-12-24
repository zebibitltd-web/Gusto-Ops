import { describe, it, expect } from 'vitest';
import { summarizeWeights, summarizeBulk, plausibilityWarnings, sgrMarginPctPerDay, tCritical95 } from './weigh-stats';

describe('summarizeWeights', () => {
  it('uses the sample (n-1) standard deviation', () => {
    const s = summarizeWeights([10, 12, 14])!;
    expect(s.meanG).toBe(12);
    expect(s.sdG).toBeCloseTo(2, 6);
  });
  it('margin shrinks with more fish', () => {
    const base = [95, 98, 92, 101, 96, 99, 94, 100, 97, 93];
    const small = summarizeWeights(base)!;
    const big = summarizeWeights([...base, ...base, ...base])!;
    expect(big.marginPct).toBeLessThan(small.marginPct);
  });
  it('rates a tight sample HIGH and a noisy small one LOW', () => {
    expect(summarizeWeights([95, 98, 92, 101, 96, 99, 94, 100, 97, 93, 98, 95, 96, 100, 94])!.rating).toBe('HIGH');
    expect(summarizeWeights([20, 200, 60, 150, 30, 180, 90, 40, 120, 70])!.rating).toBe('LOW');
  });
  it('flags a decimal slip as an outlier', () => {
    const w = [95, 98, 92, 101, 96, 950, 94, 100, 97, 93];
    expect(summarizeWeights(w)!.outliers).toEqual([5]);
  });
  it('says how many more fish are needed for 5%', () => {
    const s = summarizeWeights([20, 200, 60, 150, 30, 180, 90, 40, 120, 70])!;
    expect(s.moreFishFor5Pct).toBeGreaterThan(20);
    expect(summarizeWeights([95, 98, 92, 101, 96, 99, 94, 100, 97, 93, 98, 95])!.moreFishFor5Pct).toBe(0);
  });
  it('finite population correction tightens the margin', () => {
    const w = [95, 98, 92, 101, 96, 99, 94, 100, 97, 93];
    expect(summarizeWeights(w, 20)!.marginPct).toBeLessThan(summarizeWeights(w)!.marginPct);
  });
  it('needs at least two fish', () => { expect(summarizeWeights([5])).toBeNull(); });
  it('t critical values', () => { expect(tCritical95(9)).toBeCloseTo(2.262, 3); expect(tCritical95(500)).toBe(1.96); });
});

describe('summarizeBulk', () => {
  it('pools scoops into one mean', () => {
    const s = summarizeBulk([{ count: 50, totalG: 100 }, { count: 50, totalG: 110 }])!;
    expect(s.meanG).toBeCloseTo(2.1, 6);
    expect(s.n).toBe(100);
  });
  it('one scoop gives no spread estimate and rates LOW', () => {
    const s = summarizeBulk([{ count: 50, totalG: 100 }])!;
    expect(s.rating).toBe('LOW');
    expect(s.marginPct).toBe(0);
  });
  it('agreeing scoops rate HIGH', () => {
    const s = summarizeBulk([{ count: 50, totalG: 100 }, { count: 50, totalG: 101 }, { count: 50, totalG: 99 }])!;
    expect(s.rating).toBe('HIGH');
  });
});

describe('plausibilityWarnings', () => {
  const last = { meanG: 100, days: 14, deathsToDate: 10 };
  it('is quiet for normal growth', () => { expect(plausibilityWarnings({ meanG: 140, last, deathsToDate: 12, stage: 'GROW_OUT' })).toEqual([]); });
  it('flags a drop of more than 10%', () => { expect(plausibilityWarnings({ meanG: 80, last, deathsToDate: 12, stage: 'GROW_OUT' }).length).toBe(1); });
  it('flags impossible growth', () => { expect(plausibilityWarnings({ meanG: 1000, last, deathsToDate: 12, stage: 'GROW_OUT' }).length).toBe(1); });
  it('flags deaths going backwards', () => { expect(plausibilityWarnings({ meanG: 140, last, deathsToDate: 5, stage: 'GROW_OUT' }).length).toBe(1); });
  it('first weigh-in has nothing to compare', () => { expect(plausibilityWarnings({ meanG: 5, deathsToDate: 0, stage: 'NURSERY' })).toEqual([]); });
});

describe('sgrMarginPctPerDay', () => {
  it('shrinks as the interval lengthens', () => {
    const a = { meanG: 100, seG: 3 }, b = { meanG: 150, seG: 4 };
    expect(sgrMarginPctPerDay(a, b, 28)!).toBeLessThan(sgrMarginPctPerDay(a, b, 14)!);
  });
  it('null on bad input', () => { expect(sgrMarginPctPerDay({ meanG: 0, seG: 1 }, { meanG: 1, seG: 1 }, 7)).toBeNull(); });
});
