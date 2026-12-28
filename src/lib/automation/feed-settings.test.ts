import { describe, it, expect } from 'vitest';
import { normalizeFeedSettings, DEFAULT_FEED_SETTINGS, fcrTargetFor, rationFactorFor } from './feed-settings';

describe('normalizeFeedSettings', () => {
  it('returns defaults for empty or junk input', () => {
    expect(normalizeFeedSettings(null)).toEqual(DEFAULT_FEED_SETTINGS);
    expect(normalizeFeedSettings('x')).toEqual(DEFAULT_FEED_SETTINGS);
    expect(normalizeFeedSettings({ rationFactor: 'abc' }).rationFactor).toBe(DEFAULT_FEED_SETTINGS.rationFactor);
  });
  it('clamps out-of-range values to safe limits', () => {
    const s = normalizeFeedSettings({ rationFactor: 5, shortfallTolerance: 0, defaultTempC: 50, fcrTargetGrowout: 0.1, staleWeightDays: 99 });
    expect(s.rationFactor).toBe(1.2);
    expect(s.shortfallTolerance).toBe(0.3);
    expect(s.defaultTempC).toBe(34);
    expect(s.fcrTargetGrowout).toBe(0.8);
    expect(s.staleWeightDays).toBe(21);
  });
  it('accepts valid custom values, including scenarios as text or list', () => {
    expect(normalizeFeedSettings({ rationFactor: 0.9, fcrScenarios: '1.1, 1.3, 1.7' })).toMatchObject({ rationFactor: 0.9, fcrScenarios: [1.1, 1.3, 1.7] });
    expect(normalizeFeedSettings({ fcrScenarios: [1.5, 1.2] }).fcrScenarios).toEqual([1.2, 1.5]);
  });
  it('picks the nursery or grow-out FCR target by stage', () => {
    const s = normalizeFeedSettings({});
    expect(fcrTargetFor('NURSERY', s)).toBe(1.1);
    expect(fcrTargetFor('GROW_OUT', s)).toBe(1.3);
  });
});

describe('ration factor per stage', () => {
  it('nursery follows the grow-out value until it is set separately (older saved settings)', () => {
    expect(normalizeFeedSettings({ rationFactor: 0.9 }).rationFactorNursery).toBe(0.9);
    expect(normalizeFeedSettings({ rationFactor: 0.9, rationFactorNursery: 0.6 }).rationFactorNursery).toBe(0.6);
    expect(normalizeFeedSettings({ rationFactorNursery: 9 }).rationFactorNursery).toBe(1.2);
  });
  it('uses the batch override first, then the farm value for the batch stage', () => {
    const s = normalizeFeedSettings({ rationFactor: 0.7, rationFactorNursery: 0.9 });
    expect(rationFactorFor('NURSERY', null, s)).toBe(0.9);
    expect(rationFactorFor('GROW_OUT', null, s)).toBe(0.7);
    expect(rationFactorFor('NURSERY', 0.5, s)).toBe(0.5);
    expect(rationFactorFor('GROW_OUT', undefined, s)).toBe(0.7);
  });
});
