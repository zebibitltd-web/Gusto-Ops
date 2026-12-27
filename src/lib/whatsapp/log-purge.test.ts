import { describe, it, expect } from 'vitest';
import { purgeCutoff, PURGEABLE_STATUSES, MIN_KEEP_DAYS } from './log-purge';

const now = new Date('2026-12-27T12:00:00.000Z');
describe('purgeCutoff', () => {
  it('goes back the number of days asked', () => { expect(purgeCutoff(90, now).toISOString()).toBe('2026-09-28T12:00:00.000Z'); });
  it('refuses to keep less than the minimum', () => {
    expect(() => purgeCutoff(MIN_KEEP_DAYS - 1, now)).toThrow(/at least 30/);
    expect(purgeCutoff(MIN_KEEP_DAYS, now)).toBeInstanceOf(Date);
  });
  it('refuses fractions and nonsense', () => {
    expect(() => purgeCutoff(45.5, now)).toThrow();
    expect(() => purgeCutoff(NaN, now)).toThrow();
  });
  it('never includes queued messages', () => { expect(PURGEABLE_STATUSES).not.toContain('QUEUED'); expect([...PURGEABLE_STATUSES].sort()).toEqual(['DELIVERED', 'FAILED', 'READ', 'SENT']); });
});
