import { describe, it, expect } from 'vitest';
import { recountDeaths } from './recount';

describe('recountDeaths', () => {
  it('does nothing without a count', () => {
    expect(recountDeaths({ fishAccountedFor: 5000, recordedAlive: 4500, counted: null }).status).toBe('NONE');
    expect(recountDeaths({ fishAccountedFor: 5000, recordedAlive: 4500, counted: -3 }).deathsToDate).toBeNull();
  });
  it('turns a lower count into deaths that were never logged', () => {
    const r = recountDeaths({ fishAccountedFor: 5000, recordedAlive: 4500, counted: 3000 });
    expect(r).toMatchObject({ status: 'FEWER', deathsToDate: 2000, difference: -1500 });
    expect(r.message).toMatch(/1,500 fish were lost/);
  });
  it('matches when the count agrees with the records', () => {
    expect(recountDeaths({ fishAccountedFor: 5000, recordedAlive: 4500, counted: 4500 })).toMatchObject({ status: 'MATCH', deathsToDate: 500 });
  });
  it('accepts a higher count, with fewer deaths than were logged', () => {
    expect(recountDeaths({ fishAccountedFor: 5000, recordedAlive: 4500, counted: 4800 })).toMatchObject({ status: 'MORE', deathsToDate: 200, difference: 300 });
  });
  it('refuses a count above the fish ever put in the pond', () => {
    const r = recountDeaths({ fishAccountedFor: 3000, recordedAlive: 2900, counted: 3200 });
    expect(r.status).toBe('IMPOSSIBLE');
    expect(r.deathsToDate).toBeNull();
  });
  it('works for fish moved out earlier (3,000 of 5,000 left, 40 counted)', () => {
    expect(recountDeaths({ fishAccountedFor: 2000, recordedAlive: 2000, counted: 40 }).deathsToDate).toBe(1960);
  });
});
