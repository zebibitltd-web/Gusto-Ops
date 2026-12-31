import { describe, it, expect } from 'vitest';
import { estimateWeightNow, sgrPctPerDay, expectedSgrFromRation } from './growth-estimate';

describe('sgrPctPerDay', () => {
  it('computes percent per day', () => {
    expect(sgrPctPerDay(100, 200, 30)).toBeCloseTo(2.31, 2);
  });
  it('returns null for invalid inputs', () => {
    expect(sgrPctPerDay(0, 10, 5)).toBeNull();
    expect(sgrPctPerDay(10, 10, 0)).toBeNull();
  });
});

describe('estimateWeightNow', () => {
  it('uses the measured weight while it is fresh', () => {
    const e = estimateWeightNow({ points: [{ day: 89, weightG: 350 }], todayDay: 91, expectedSgrPct: 1.8 });
    expect(e).toMatchObject({ weightG: 350, estimated: false, basis: 'MEASURED' });
  });
  it('extrapolates conservatively from a single point and flags it', () => {
    const e = estimateWeightNow({ points: [{ day: 89, weightG: 350 }], todayDay: 97, expectedSgrPct: 2.0 });
    expect(e.estimated).toBe(true);
    expect(e.basis).toBe('EXPECTED_SGR');
    // 8 days at half of 2.0%/day = 1%/day
    expect(e.weightG).toBeCloseTo(350 * Math.exp(0.01 * 8), 4);
  });
  it('uses the observed trend when two points are far enough apart, capped by the feed-limited ceiling', () => {
    const e = estimateWeightNow({ points: [{ day: 70, weightG: 200 }, { day: 84, weightG: 300 }], todayDay: 90, expectedSgrPct: 5 });
    expect(e.basis).toBe('OBSERVED_SGR');
    expect(e.sgrPctPerDay).toBeCloseTo((100 * Math.log(1.5)) / 14, 4);
    const capped = estimateWeightNow({ points: [{ day: 70, weightG: 200 }, { day: 84, weightG: 300 }], todayDay: 90, expectedSgrPct: 1 });
    expect(capped.sgrPctPerDay).toBe(1);
  });
  it('never extrapolates beyond the horizon and never shrinks the fish', () => {
    const e = estimateWeightNow({ points: [{ day: 10, weightG: 100 }], todayDay: 100, expectedSgrPct: 2, maxHorizonDays: 14 });
    expect(e.weightG).toBeCloseTo(100 * Math.exp(0.01 * 14), 4);
    const shrinking = estimateWeightNow({ points: [{ day: 70, weightG: 300 }, { day: 84, weightG: 250 }], todayDay: 95, expectedSgrPct: 2 });
    expect(shrinking.weightG).toBeGreaterThanOrEqual(250);
  });
  it('handles no points', () => {
    expect(estimateWeightNow({ points: [], todayDay: 5, expectedSgrPct: 2 }).weightG).toBe(0);
  });
});

describe('expectedSgrFromRation', () => {
  it('is ration percent divided by target FCR', () => {
    expect(expectedSgrFromRation(2.33, 1.3)).toBeCloseTo(1.79, 2);
    expect(expectedSgrFromRation(2, 0)).toBe(0);
  });
});

describe('estimateWeightNow horizon', () => {
  const base = { points: [{ day: 10, weightG: 50 }], expectedSgrPct: 4, freshDays: 3 };
  it('stops growing at the horizon: a weigh-in that is far overdue does not keep raising the ration', () => {
    const at7 = estimateWeightNow({ ...base, todayDay: 17, maxHorizonDays: 7 }).weightG;
    const at20 = estimateWeightNow({ ...base, todayDay: 30, maxHorizonDays: 7 }).weightG;
    expect(at20).toBeCloseTo(at7, 6);
    expect(estimateWeightNow({ ...base, todayDay: 30, maxHorizonDays: 7 }).estimated).toBe(true);
  });
  it('a longer horizon keeps growing', () => {
    expect(estimateWeightNow({ ...base, todayDay: 30, maxHorizonDays: 14 }).weightG).toBeGreaterThan(estimateWeightNow({ ...base, todayDay: 30, maxHorizonDays: 7 }).weightG);
  });
});
