import { describe, it, expect } from 'vitest';
import { computeSurvivors, dateOfBatchDay, deathsAfter } from './survivors';

describe('computeSurvivors', () => {
  it('subtracts every way fish can leave a batch', () => {
    expect(computeSurvivors({
      stocked: 1000, transferredOut: 100, deathsRecorded: 20,
      deathsSinceBaseline: 5, harvestedFish: 200, harvestMortality: 3,
    })).toBe(672);
  });
  it('never goes negative', () => {
    expect(computeSurvivors({ stocked: 10, transferredOut: 0, deathsRecorded: 50 })).toBe(0);
  });
  it('treats optional fields as zero', () => {
    expect(computeSurvivors({ stocked: 500, transferredOut: 0, deathsRecorded: 10 })).toBe(490);
  });
});

describe('dateOfBatchDay', () => {
  it('day 1 is the stocking date', () => {
    expect(dateOfBatchDay(new Date('2026-09-11T00:00:00Z'), 1).toISOString().slice(0, 10)).toBe('2026-09-11');
  });
  it('day 89 of a 2026-09-11 batch is 2026-12-08', () => {
    expect(dateOfBatchDay(new Date('2026-09-11T00:00:00Z'), 89).toISOString().slice(0, 10)).toBe('2026-12-08');
  });
});

describe('deathsAfter', () => {
  it('counts only logs strictly after the baseline date', () => {
    const base = new Date('2026-12-08T00:00:00Z');
    const logs = [
      { date: new Date('2026-12-08T00:00:00Z'), deaths: 4 },
      { date: new Date('2026-12-09T00:00:00Z'), deaths: 1 },
      { date: new Date('2026-12-10T00:00:00Z'), deaths: 2 },
    ];
    expect(deathsAfter(logs, base)).toBe(3);
  });
});

import { onboardingLoss } from './survivors';
describe('onboardingLoss', () => {
  it('is zero without onboarding', () => { expect(onboardingLoss(5000, null)).toBe(0); });
  it('uses the headcount when prior deaths were left blank', () => { expect(onboardingLoss(5000, { actualSurvivors: 4500, priorDeaths: 0 })).toBe(500); });
  it('keeps larger typed prior deaths', () => { expect(onboardingLoss(500, { actualSurvivors: 500, priorDeaths: 10 })).toBe(10); });
});
