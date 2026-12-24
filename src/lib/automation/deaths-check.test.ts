import { describe, it, expect } from 'vitest';
import { checkDeaths } from './deaths-check';
describe('checkDeaths', () => {
  it('accepts a normal day', () => { expect(checkDeaths(2, 500).level).toBe('OK'); });
  it('blocks more deaths than fish in the pond', () => { expect(checkDeaths(900, 500).level).toBe('BLOCK'); });
  it('asks to confirm a large loss', () => { expect(checkDeaths(40, 500).level).toBe('CONFIRM'); });
  it('does not count deaths already saved in the same log', () => { expect(checkDeaths(40, 500, 40).level).toBe('OK'); });
  it('asks to confirm deaths when no fish are recorded', () => { expect(checkDeaths(3, 0).level).toBe('CONFIRM'); });
  it('small ponds only confirm at 10 or more', () => { expect(checkDeaths(5, 60).level).toBe('OK'); expect(checkDeaths(10, 60).level).toBe('CONFIRM'); });
});
