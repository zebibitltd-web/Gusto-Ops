import { describe, it, expect } from 'vitest';
import { scoreBatch, weightAtAge, withWeightAtAge, groupByOrigin, median, survivorsOf, type ScoreInput } from './scorecard';

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const base = (o: Partial<ScoreInput> = {}): ScoreInput => ({
  id: 'b1', label: 'B1', pond: 'P1', site: 'S', stage: 'NURSERY', status: 'ACTIVE', parentBatchId: null, lotId: 'L1', supplierName: 'Hatch Co',
  hatchDate: d('2026-07-16'), purchasePricePerFish: 27, stockingDate: d('2026-09-14'), stocked: 5000, avgStartWeightG: 1,
  transferredOut: 0, transfersOut: [], harvestedFish: 0, harvestMortality: 0, logs: [], checks: [], onboarding: null, ...o,
});

describe('weightAtAge', () => {
  const pts = [{ age: 60, day: 1, weightG: 2 }, { age: 100, day: 41, weightG: 32 }];
  it('interpolates on the log scale between two measured points', () => {
    expect(weightAtAge(pts, 80)).toBeCloseTo(8, 5); // geometric midpoint of 2 and 32
  });
  it('returns exact points and never extrapolates', () => {
    expect(weightAtAge(pts, 60)).toBe(2);
    expect(weightAtAge(pts, 100)).toBe(32);
    expect(weightAtAge(pts, 50)).toBeNull();
    expect(weightAtAge(pts, 120)).toBeNull();
  });
});

describe('survivors and survival', () => {
  it('matches the farm headcount: recorded deaths, then a recount, then deaths logged after it', () => {
    const logs = [{ date: d('2026-10-01'), deaths: 10 }, { date: d('2026-11-20'), deaths: 5 }];
    // day 60 = 2026-11-12; recount says 200 dead to date; 5 more logged after
    expect(survivorsOf(base({ logs, checks: [{ dayNumber: 60, meanWeightG: 5, deathsToDate: 200 }] }))).toBe(5000 - 200 - 5);
    expect(survivorsOf(base({ logs }))).toBe(5000 - 15);
  });
  it('onboarding headcount replaces the stocked figure and onboarding loss is flagged as estimated', () => {
    const r = scoreBatch(base({ onboarding: { actualDayNumber: 50, actualMeanWeightG: 4, actualSurvivors: 3000, priorDeaths: 0 } }), d('2026-12-28'));
    expect(r.survivors).toBe(3000);
    expect(r.deaths).toBe(2000);
    expect(r.estimatedLoss).toBe(2000);
    expect(r.survivalPct).toBeCloseTo(60, 5);
    expect(r.flags.map(f => f.code)).toContain('ESTIMATED_LOSS');
  });
  it('a recount can never undo the loss onboarding established', () => {
    const ob = { actualDayNumber: 40, actualMeanWeightG: 4, actualSurvivors: 3000, priorDeaths: 0 };
    expect(survivorsOf(base({ onboarding: ob, checks: [{ dayNumber: 50, meanWeightG: 5, deathsToDate: 100 }] }))).toBe(3000);
  });
  it('fish sent on are not deaths', () => {
    const r = scoreBatch(base({ transferredOut: 1000, transfersOut: [{ fishCount: 1000, avgWeightG: 12 }], logs: [{ date: d('2026-10-01'), deaths: 100 }] }), d('2026-12-28'));
    expect(r.deaths).toBe(100);
    expect(r.survivors).toBe(3900);
    expect(r.survivalPct).toBeCloseTo(98, 5);
    expect(r.sentOnAvgG).toBe(12);
    expect(r.sentOnShare).toBeCloseTo((1000 / 4900) * 100, 5);
  });
  it('harvest mortality counts as deaths, harvested fish do not', () => {
    const r = scoreBatch(base({ harvestedFish: 1000, harvestMortality: 20 }), d('2026-12-28'));
    expect(r.deaths).toBe(20);
    expect(r.survivors).toBe(3980);
  });
});

describe('judging rules', () => {
  it('a young batch is shown but not ready to judge', () => {
    const r = scoreBatch(base({ stockingDate: d('2026-12-20') }), d('2026-12-28'));
    expect(r.readyToJudge).toBe(false);
    expect(r.flags.map(f => f.code)).toContain('TOO_EARLY');
  });
  it('needs a weigh-in after the starting weight', () => {
    const r = scoreBatch(base(), d('2026-12-28'));
    expect(r.readyToJudge).toBe(false);
    expect(r.flags.map(f => f.code)).toContain('NO_WEIGHINS');
    expect(r.sgrPct).toBeNull();
  });
  it('flags thin daily logs and a missing hatch date', () => {
    const r = scoreBatch(base({ hatchDate: null, logs: [{ date: d('2026-10-01'), deaths: 0 }] }), d('2026-12-28'));
    const codes = r.flags.map(f => f.code);
    expect(codes).toContain('FEW_LOGS');
    expect(codes).toContain('NO_HATCH');
    expect(r.ageBasis).toBe('STOCKING');
  });
  it('computes SGR only between weigh-ins at least a week apart', () => {
    const near = scoreBatch(base({ checks: [{ dayNumber: 4, meanWeightG: 2, deathsToDate: 0 }] }), d('2026-12-28'));
    expect(near.sgrPct).toBeNull();
    const far = scoreBatch(base({ avgStartWeightG: 1, checks: [{ dayNumber: 31, meanWeightG: Math.E ** 0.3, deathsToDate: 0 }] }), d('2026-12-28'));
    expect(far.sgrPct).toBeCloseTo(1, 5); // ln(e^0.3)=0.3 over 30 days = 1 %/day
    expect(far.readyToJudge).toBe(true);
  });
  it('uses the onboarding weigh-in, not the unknown stocking weight, as the growth start', () => {
    const r = scoreBatch(base({ avgStartWeightG: 1, onboarding: { actualDayNumber: 40, actualMeanWeightG: 5, actualSurvivors: 4500, priorDeaths: 0 }, checks: [{ dayNumber: 70, meanWeightG: 10, deathsToDate: 500 }] }), d('2026-12-28'));
    expect(r.sgrPct).toBeCloseTo((100 * Math.log(2)) / 30, 5);
  });
});

describe('weight at the same age', () => {
  it('compares batches at one age counted from hatching, whatever day they were stocked', () => {
    const a = base({ id: 'a', stockingDate: d('2026-09-14'), checks: [{ dayNumber: 61, meanWeightG: 10, deathsToDate: 0 }] });
    const b = base({ id: 'b', stockingDate: d('2026-10-14'), avgStartWeightG: 4, checks: [{ dayNumber: 31, meanWeightG: 10, deathsToDate: 0 }] });
    const asOf = d('2026-12-28');
    const rows = withWeightAtAge([scoreBatch(a, asOf), scoreBatch(b, asOf)], [a, b], asOf, 120);
    // a: hatch 16 Jul, stocked at age 60 (1 g), day 61 = age 120 (10 g). b: stocked at age 90 (4 g), day 31 = age 120 (10 g).
    expect(rows[0].weightAtAgeG).toBeCloseTo(10, 5);
    expect(rows[1].weightAtAgeG).toBeCloseTo(10, 5);
    // at age 90 only a has a measurement range covering it
    const at90 = withWeightAtAge([scoreBatch(a, asOf), scoreBatch(b, asOf)], [a, b], asOf, 90);
    expect(at90[0].weightAtAgeG).not.toBeNull();
    expect(at90[1].weightAtAgeG).toBe(4);
  });
  it('is null outside the measured range', () => {
    const a = base({ checks: [{ dayNumber: 31, meanWeightG: 5, deathsToDate: 0 }] });
    const rows = withWeightAtAge([scoreBatch(a, d('2026-12-28'))], [a], d('2026-12-28'), 200);
    expect(rows[0].weightAtAgeG).toBeNull();
  });
});

describe('groupByOrigin', () => {
  const asOf = d('2026-12-28');
  const lots = new Map([['L1', { supplierName: 'Hatch Co', hatchDate: d('2026-07-16'), purchasePricePerFish: 27 }]]);
  it('counts fish in once, at the first batches, so a moved fish is not double counted', () => {
    // root: 5000 in, 1000 deaths, 2000 sent on, 2000 alive. child: 2000 in, 100 deaths, 1900 alive.
    const root = base({ id: 'r', transferredOut: 2000, transfersOut: [{ fishCount: 2000, avgWeightG: 10 }], logs: [{ date: d('2026-10-01'), deaths: 1000 }] });
    const child = base({ id: 'c', parentBatchId: 'r', stocked: 2000, logs: [{ date: d('2026-11-01'), deaths: 100 }] });
    const rows = [scoreBatch(root, asOf), scoreBatch(child, asOf)];
    const [g] = groupByOrigin(rows, lots);
    expect(g.boughtIn).toBe(5000);
    expect(g.deaths).toBe(1100);
    expect(g.alive).toBe(3900);
    expect(g.unaccounted).toBe(0);
    expect(g.survivalPct).toBeCloseTo(78, 5);
    expect(g.sentOnShare).toBeCloseTo((2000 / 4000) * 100, 5);
    expect(g.supplierName).toBe('Hatch Co');
  });
  it('reports fish that records do not account for', () => {
    const root = base({ id: 'r', transferredOut: 2000 }); // 2000 sent on but no child batch holds them
    const [g] = groupByOrigin([scoreBatch(root, asOf)], lots);
    expect(g.boughtIn - g.deaths - g.alive - g.harvested).toBe(g.unaccounted);
    expect(g.unaccounted).toBe(2000);
  });
  it('puts batches without a lot in their own group', () => {
    const [g] = groupByOrigin([scoreBatch(base({ lotId: null }), asOf)], lots);
    expect(g.lotId).toBeNull();
    expect(g.supplierName).toBeNull();
  });
});

describe('median', () => {
  it('handles empty, odd and even lists', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});
