import { describe, it, expect } from 'vitest';
import { expectedRuns, missingRuns, cronAlertMessage } from './cron-watch';

const at = (iso: string) => new Date(iso);
const all = (d: string) => [{ job: 'missed_am', dateKey: `${d}:AM` }, { job: 'missed_pm', dateKey: `${d}:PM` }];

describe('expectedRuns', () => {
  it('early morning: only yesterday is due', () => {
    expect(expectedRuns(at('2026-12-31T08:00:00Z')).map(r => r.dateKey)).toEqual(['2026-12-30:AM', '2026-12-30:PM']);
  });
  it('after the morning slack today AM is due, after the evening slack PM too', () => {
    expect(expectedRuns(at('2026-12-31T11:30:00Z')).map(r => r.dateKey)).toContain('2026-12-31:AM');
    expect(expectedRuns(at('2026-12-31T11:30:00Z')).map(r => r.dateKey)).not.toContain('2026-12-31:PM');
    expect(expectedRuns(at('2026-12-31T20:30:00Z')).map(r => r.dateKey)).toContain('2026-12-31:PM');
  });
  it('uses the Lagos date: 23:30 UTC is already the next day', () => {
    expect(expectedRuns(at('2026-12-31T23:30:00Z')).map(r => r.dateKey)).toContain('2027-01-01:AM'.replace('2027-01-01', '2027-01-01'));
  });
});

describe('missingRuns', () => {
  it('nothing missing when every due run is recorded', () => {
    expect(missingRuns(at('2026-12-31T21:00:00Z'), [...all('2026-12-30'), ...all('2026-12-31')])).toEqual([]);
  });
  it('flags the evening run that never happened', () => {
    const m = missingRuns(at('2026-12-31T09:30:00Z'), [{ job: 'missed_am', dateKey: '2026-12-30:AM' }]);
    expect(m.map(x => x.dateKey)).toEqual(['2026-12-30:PM']);
    expect(cronAlertMessage(m)).toMatch(/evening check of 2026-12-30/);
  });
  it('flags everything when nothing has run', () => { expect(missingRuns(at('2026-12-31T21:00:00Z'), [])).toHaveLength(4); });
  it('month and year boundaries', () => {
    expect(expectedRuns(at('2027-01-01T08:00:00Z')).map(r => r.dateKey)).toEqual(['2026-12-31:AM', '2026-12-31:PM']);
  });
});
