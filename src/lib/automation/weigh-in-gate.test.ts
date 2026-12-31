import { describe, it, expect } from 'vitest';
import { weighInStatus, weighInterval, weighInMessage, weighAlertAction } from './weigh-in-gate';

describe('weighInStatus', () => {
  it('uses a 14-day interval for grow-out and 7 for nursery', () => {
    expect(weighInterval('GROW_OUT')).toBe(14);
    expect(weighInterval('NURSERY')).toBe(7);
    expect(weighInterval('SOMETHING_ELSE')).toBe(14);
  });
  it('counts the first interval from stocking when nothing has been weighed', () => {
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 5, lastCheckDay: null })).toMatchObject({ state: 'OK', dueDay: 14 });
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 12, lastCheckDay: null }).state).toBe('DUE_SOON');
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 14, lastCheckDay: null }).state).toBe('DUE_TODAY');
  });
  it('walks OK -> DUE_SOON -> DUE_TODAY -> OVERDUE -> STALE around the due day, and never blocks logging', () => {
    const at = (d: number) => weighInStatus({ stage: 'GROW_OUT', dayNumber: d, lastCheckDay: 10 }); // due day 24
    expect(at(21).state).toBe('OK');
    expect(at(22).state).toBe('DUE_SOON');
    expect(at(24).state).toBe('DUE_TODAY');
    expect(at(25).state).toBe('OVERDUE');
    expect(at(28).state).toBe('OVERDUE'); // 4 days late
    expect(at(29).state).toBe('STALE'); // 5 days late
    expect(at(60).state).toBe('STALE');
    expect('blocksFeedLog' in at(60)).toBe(false);
  });
  it('is cleared by recording a growth check', () => {
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 47, lastCheckDay: 28 }).state).toBe('STALE');
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 47, lastCheckDay: 47 }).state).toBe('OK');
  });
  it('nursery batches are due weekly', () => {
    expect(weighInStatus({ stage: 'NURSERY', dayNumber: 36, lastCheckDay: 28 })).toMatchObject({ state: 'OVERDUE', daysToDue: -1 });
    expect(weighInStatus({ stage: 'NURSERY', dayNumber: 40, lastCheckDay: 28 }).state).toBe('STALE');
  });
  it('writes a readable message for each state', () => {
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 26, lastCheckDay: 10 }))).toMatch(/overdue by 2 days/);
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 25, lastCheckDay: 10 }))).toMatch(/overdue by 1 day\./);
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 24, lastCheckDay: 10 }))).toBe('Weigh-in due today.');
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 26, lastCheckDay: 10 }))).toMatch(/Keep logging feed as usual/);
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 31, lastCheckDay: 10 }))).toMatch(/held at the last estimate/);
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 31, lastCheckDay: 10 }))).not.toMatch(/stops|stopped|override/i);
  });
});

describe('weigh-in after a partial harvest', () => {
  it('brings the due day forward to 2 days after the harvest when no check followed it', () => {
    const s = weighInStatus({ stage: 'GROW_OUT', dayNumber: 40, lastCheckDay: 30, partialHarvestDay: 38 });
    expect(s.afterHarvest).toBe(true);
    expect(s.dueDay).toBe(40);
    expect(s.state).toBe('DUE_TODAY');
  });
  it('turns overdue and then stale like any other missed weigh-in', () => {
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 41, lastCheckDay: 30, partialHarvestDay: 38 }).state).toBe('OVERDUE');
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 45, lastCheckDay: 30, partialHarvestDay: 38 }).state).toBe('STALE');
  });
  it('is satisfied by a check on or after the harvest day', () => {
    const s = weighInStatus({ stage: 'GROW_OUT', dayNumber: 41, lastCheckDay: 38, partialHarvestDay: 38 });
    expect(s.afterHarvest).toBe(false);
    expect(s.dueDay).toBe(52);
  });
  it('keeps the regular due day when it falls sooner than the harvest rule', () => {
    const s = weighInStatus({ stage: 'GROW_OUT', dayNumber: 41, lastCheckDay: 29, partialHarvestDay: 41 });
    expect(s.afterHarvest).toBe(false);
    expect(s.dueDay).toBe(43);
  });
  it('explains itself in the message', () => {
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 40, lastCheckDay: 30, partialHarvestDay: 38 }))).toMatch(/harvested/);
  });
});

describe('weighAlertAction', () => {
  it('raises one warning when overdue and nothing is open', () => {
    expect(weighAlertAction('OVERDUE', [])).toBe('CREATE_WARNING');
    expect(weighAlertAction('OVERDUE', ['WARNING'])).toBe('NONE');
  });
  it('escalates once to critical, even while the warning is open, and never repeats it', () => {
    expect(weighAlertAction('STALE', [])).toBe('CREATE_CRITICAL');
    expect(weighAlertAction('STALE', ['WARNING'])).toBe('CREATE_CRITICAL');
    expect(weighAlertAction('STALE', ['CRITICAL'])).toBe('NONE');
  });
  it('clears open alerts once the weigh-in is back on schedule', () => {
    for (const st of ['OK', 'DUE_SOON', 'DUE_TODAY'] as const) { expect(weighAlertAction(st, ['WARNING'])).toBe('CLEAR'); expect(weighAlertAction(st, [])).toBe('NONE'); }
  });
});
