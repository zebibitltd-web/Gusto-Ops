import { describe, it, expect } from 'vitest';
import { faoRationPct, bandKey, bandIndex, dailyRation, typicalPelletMm, pelletAdvice } from './ration';
import { unionizedFraction, unionizedAmmonia } from './ammonia';

describe('FAO ration table (Table 9)', () => {
  it('matches the published values at tabulated temperatures', () => {
    expect(faoRationPct(5, 28)).toBe(10);
    expect(faoRationPct(15, 28)).toBe(7);
    expect(faoRationPct(35, 28)).toBe(5.5);
    expect(faoRationPct(75, 28)).toBe(4);
    expect(faoRationPct(200, 28)).toBe(3.5);
    expect(faoRationPct(500, 28)).toBe(3.1);
    expect(faoRationPct(500, 26)).toBe(2.8);
    expect(faoRationPct(60, 26)).toBe(3.6);
  });
  it('interpolates between temperatures', () => {
    expect(faoRationPct(500, 27)).toBeCloseTo(2.95, 5);
    expect(faoRationPct(200, 29)).toBeCloseTo(3.35, 5);
  });
  it('clamps outside 16-32 C and treats bad temperature as 28', () => {
    expect(faoRationPct(500, 40)).toBe(2.8);
    expect(faoRationPct(500, 5)).toBe(0.2);
    expect(faoRationPct(500, NaN)).toBe(3.1);
  });
  it('fish above the top band keep the top band; tiny or invalid weights use the smallest band', () => {
    expect(faoRationPct(1500, 28)).toBe(3.1);
    expect(faoRationPct(0, 28)).toBe(10);
    expect(faoRationPct(-3, 28)).toBe(10);
  });
});

describe('bands', () => {
  it('assigns weight bands by lower-inclusive boundaries', () => {
    expect(bandKey(2)).toBe('1-10');
    expect(bandKey(10)).toBe('10-25');
    expect(bandKey(99.9)).toBe('50-100');
    expect(bandKey(300)).toBe('300+');
    expect(bandIndex(5000)).toBe(5);
  });
});

describe('dailyRation', () => {
  it('applies the farm factor to the FAO reference and scales with biomass', () => {
    const r = dailyRation({ biomassKg: 171.5, weightG: 350, tempC: 28, factor: 0.75 });
    expect(r.referencePct).toBe(3.1);
    expect(r.targetPct).toBe(2.33);
    expect(r.referenceDailyKg).toBeCloseTo(5.32, 2);
    expect(r.targetDailyKg).toBeCloseTo(3.99, 2);
    expect(r.band).toBe('300+');
  });
  it('a 5,000-fish nursery pond is sized by its own biomass, not a fixed table', () => {
    const r = dailyRation({ biomassKg: 9, weightG: 2, tempC: 28, factor: 1 });
    expect(r.referenceDailyKg).toBe(0.9);
  });
});

describe('typicalPelletMm', () => {
  it('steps up with size', () => {
    expect([2, 10, 30, 100, 300, 700].map(typicalPelletMm)).toEqual([1, 2, 3, 4, 6, 6]);
  });
  it('keeps 6 mm as the base and advises 9 mm from 300 g', () => {
    expect(pelletAdvice(200)).toEqual({ baseMm: 6, recommendedMm: null });
    expect(pelletAdvice(299)).toEqual({ baseMm: 6, recommendedMm: null });
    expect(pelletAdvice(300)).toEqual({ baseMm: 6, recommendedMm: 9 });
    expect(pelletAdvice(900)).toEqual({ baseMm: 6, recommendedMm: 9 });
  });
});

describe('un-ionised ammonia', () => {
  it('matches known fractions (about 5.4% at pH 8 and 25 C)', () => {
    expect(unionizedFraction(8, 25)).toBeCloseTo(0.0538, 3);
  });
  it('rises with pH and temperature', () => {
    expect(unionizedFraction(8.5, 28)).toBeGreaterThan(unionizedFraction(8, 28));
    expect(unionizedFraction(8, 30)).toBeGreaterThan(unionizedFraction(8, 25));
  });
  it('converts TAN to NH3-N', () => {
    expect(unionizedAmmonia(2, 8, 25)).toBeCloseTo(0.1076, 3);
  });
});
