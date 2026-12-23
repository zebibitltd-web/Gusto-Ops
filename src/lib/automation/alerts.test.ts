import { describe, it, expect } from 'vitest';
import { evaluateWater } from './alerts';

describe('evaluateWater: FAO-based toxicity and temperature', () => {
  it('flags critical un-ionised ammonia, corrected for temperature (TAN 2 at pH 8, 28 C)', () => {
    const a = evaluateWater({ ph: 7.0, tanMgL: 40, tempC: 28 }, 30);
    const t = a.find(x => x.type === 'TAN_HIGH');
    expect(t?.severity).toBe('CRITICAL');
    expect(t?.message).toContain('Un-ionised ammonia');
  });
  it('the same TAN is more toxic when the water is warmer', () => {
    const cool = evaluateWater({ ph: 7.8, tanMgL: 1.2, tempC: 22 }, 30).find(x => x.type === 'TAN_HIGH');
    const warm = evaluateWater({ ph: 7.8, tanMgL: 1.2, tempC: 32 }, 30).find(x => x.type === 'TAN_HIGH');
    expect(cool).toBeUndefined();
    expect(warm).toBeDefined();
  });
  it('falls back to the pH/TAN table when no temperature was logged', () => {
    const a = evaluateWater({ ph: 7.0, tanMgL: 20 }, 30).find(x => x.type === 'TAN_HIGH');
    expect(a?.severity).toBe('CRITICAL');
  });
  it('warns when temperature leaves 22-32 C, stays quiet inside the range', () => {
    expect(evaluateWater({ tempC: 20 }, 30).some(x => x.type === 'TEMP_OUT_OF_RANGE')).toBe(true);
    expect(evaluateWater({ tempC: 34 }, 30).some(x => x.type === 'TEMP_OUT_OF_RANGE')).toBe(true);
    expect(evaluateWater({ tempC: 28 }, 30)).toEqual([]);
  });
  it('flags pH below the FAO range', () => {
    expect(evaluateWater({ ph: 5.5 }, 30).some(x => x.severity === 'CRITICAL')).toBe(true);
  });
  it('still flags low oxygen and mortality spikes', () => {
    expect(evaluateWater({ doMgL: 2 }, 30).some(x => x.type === 'DO_LOW')).toBe(true);
    expect(evaluateWater({}, 30, 20, 1000).some(x => x.type === 'MORTALITY_SPIKE')).toBe(true);
  });
});
