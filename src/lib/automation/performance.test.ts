import { describe, it, expect } from 'vitest';
import { sgrPctPerDay, windowPerformance, fcrBenchmark, classifyFcr, parseScenarios, closeoutFcr } from './performance';

describe('windowPerformance', () => {
  it('computes SGR and economic FCR over a window', () => {
    const w = windowPerformance({ startWeightG: 100, startSurvivors: 1000, endWeightG: 200, endSurvivors: 980, days: 30, feedKg: 130 });
    expect(w.startBiomassKg).toBe(100);
    expect(w.endBiomassKg).toBeCloseTo(196, 6);
    expect(w.gainKg).toBeCloseTo(96, 6);
    expect(w.fcr).toBeCloseTo(130 / 96, 6);
    expect(w.sgr).toBeCloseTo(2.31, 2);
    expect(w.quality).toBe('OK');
  });
  it('counts biomass that was harvested or moved to another pond as gain, not loss', () => {
    const w = windowPerformance({ startWeightG: 300, startSurvivors: 500, endWeightG: 400, endSurvivors: 300, days: 20, feedKg: 90, removedBiomassKg: 80 });
    expect(w.gainKg).toBeCloseTo(120 + 80 - 150, 6);
  });
  it('the biological FCR also counts dead fish, so it is never higher than the economic one', () => {
    const w = windowPerformance({ startWeightG: 100, startSurvivors: 1000, endWeightG: 150, endSurvivors: 900, days: 14, feedKg: 60, deadFish: 100 });
    expect(w.fcr).not.toBeNull();
    expect(w.fcrBiological!).toBeLessThan(w.fcr!);
  });
  it('flags windows that cannot give a trustworthy FCR instead of returning nonsense', () => {
    expect(windowPerformance({ startWeightG: 350, startSurvivors: 500, endWeightG: 350, endSurvivors: 490, days: 10, feedKg: 30 })).toMatchObject({ fcr: null, quality: 'NO_GAIN' });
    expect(windowPerformance({ startWeightG: 100, startSurvivors: 100, endWeightG: 120, endSurvivors: 100, days: 3, feedKg: 5 }).quality).toBe('SHORT');
    expect(windowPerformance({ startWeightG: 100, startSurvivors: 100, endWeightG: 120, endSurvivors: 100, days: 10, feedKg: 0 }).quality).toBe('NO_FEED');
  });
});

describe('sgr', () => {
  it('is null for invalid input', () => { expect(sgrPctPerDay(0, 5, 3)).toBeNull(); });
});

describe('FAO benchmarks and classification', () => {
  it('nursery fish have a tighter benchmark than grow-out fish', () => {
    expect(fcrBenchmark(10).achievable).toBe(1.0);
    expect(fcrBenchmark(300).achievable).toBe(1.2);
  });
  it('classifies against a farm-set target and alert multiplier', () => {
    expect(classifyFcr(1.25, 1.3, 1.25)).toBe('GOOD');
    expect(classifyFcr(1.5, 1.3, 1.25)).toBe('WATCH');
    expect(classifyFcr(1.7, 1.3, 1.25)).toBe('HIGH');
    expect(classifyFcr(null, 1.3, 1.25)).toBeNull();
  });
});

describe('parseScenarios', () => {
  it('parses, validates, sorts and limits', () => {
    expect(parseScenarios('1.6, 1.2,1.4')).toEqual([1.2, 1.4, 1.6]);
    expect(parseScenarios([1.4, 1.4, 9, 0.1, 1.3])).toEqual([1.3, 1.4]);
    expect(parseScenarios('1.0 1.1 1.2 1.3 1.4 1.5 1.6')).toHaveLength(5);
  });
  it('falls back to defaults when nothing valid is given', () => {
    expect(parseScenarios('abc')).toEqual([1.2, 1.4, 1.6]);
    expect(parseScenarios(null)).toEqual([1.2, 1.4, 1.6]);
  });
});

describe('closeoutFcr', () => {
  it('onboarded batch: measured from onboarding, prior feed NOT mixed in', () => {
    const f = closeoutFcr({ onboarded: true, baselineWeightG: 350, baselineSurvivors: 490, harvestedKg: 440, harvestMortalityKg: 0, systemFeedKg: 330, priorFeedKg: 185 });
    expect(f).toBeCloseTo(330 / (440 - 171.5), 6);
  });
  it('stocked batch: measured from stocking and includes prior backfilled feed', () => {
    const f = closeoutFcr({ onboarded: false, baselineWeightG: 60, baselineSurvivors: 1000, harvestedKg: 820, harvestMortalityKg: 5, systemFeedKg: 900, priorFeedKg: 50 });
    expect(f).toBeCloseTo(950 / (825 - 60), 6);
  });
  it('returns 0 when there is no usable gain', () => {
    expect(closeoutFcr({ onboarded: true, baselineWeightG: 350, baselineSurvivors: 500, harvestedKg: 100, harvestMortalityKg: 0, systemFeedKg: 50, priorFeedKg: 0 })).toBe(0);
  });
});

describe('closeoutFcr transferred-out biomass', () => {
  const base = { onboarded: false, baselineWeightG: 100, baselineSurvivors: 1000, harvestedKg: 150, harvestMortalityKg: 0, systemFeedKg: 100, priorFeedKg: 50 };
  it('without transfers: 150 kg feed / (150 - 100) kg gain', () => {
    expect(closeoutFcr(base)).toBeCloseTo(3, 5);
  });
  it('fish moved alive to another pond count as output', () => {
    expect(closeoutFcr({ ...base, transferredOutKg: 50 })).toBeCloseTo(1.5, 5);
  });
});
