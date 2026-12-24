import { describe, it, expect } from 'vitest';
import { buildCohortCode } from './cohort-code';

const d = new Date('2026-12-05T00:00:00Z');
describe('buildCohortCode', () => {
  it('dates the code by the stocking date', () => { expect(buildCohortCode(d, 'P3', [])).toBe('C-261205-P3'); });
  it('adds a suffix when the code is taken', () => {
    expect(buildCohortCode(d, 'P3', ['C-261205-P3'])).toBe('C-261205-P3-2');
    expect(buildCohortCode(d, 'P3', ['C-261205-P3', 'C-261205-P3-2'])).toBe('C-261205-P3-3');
  });
  it('ignores other ponds, days and empty values', () => { expect(buildCohortCode(d, 'P3', ['C-261205-P4', null, undefined, ''])).toBe('C-261205-P3'); });
});
