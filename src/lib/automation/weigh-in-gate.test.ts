import { describe, it, expect } from 'vitest';
import { weighInStatus, weighInterval, weighInMessage } from './weigh-in-gate';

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
  it('walks OK -> DUE_SOON -> DUE_TODAY -> OVERDUE -> BLOCKED around the due day', () => {
    const at = (d: number) => weighInStatus({ stage: 'GROW_OUT', dayNumber: d, lastCheckDay: 10 }); // due day 24
    expect(at(21).state).toBe('OK');
    expect(at(22).state).toBe('DUE_SOON');
    expect(at(24).state).toBe('DUE_TODAY');
    expect(at(25).state).toBe('OVERDUE');
    expect(at(25).blocksFeedLog).toBe(false);
    expect(at(26).state).toBe('BLOCKED');
    expect(at(26).blocksFeedLog).toBe(true);
    expect(at(40).blocksFeedLog).toBe(true);
  });
  it('is cleared by recording a growth check', () => {
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 46, lastCheckDay: 28 }).state).toBe('BLOCKED');
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 46, lastCheckDay: 46 }).state).toBe('OK');
  });
  it('nursery batches are due weekly', () => {
    expect(weighInStatus({ stage: 'NURSERY', dayNumber: 36, lastCheckDay: 28 })).toMatchObject({ state: 'OVERDUE', daysToDue: -1 });
    expect(weighInStatus({ stage: 'NURSERY', dayNumber: 37, lastCheckDay: 28 }).blocksFeedLog).toBe(true);
  });
  it('writes a readable message for each state', () => {
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 26, lastCheckDay: 10 }))).toMatch(/overdue by 2 days/);
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 25, lastCheckDay: 10 }))).toMatch(/overdue by 1 day\./);
    expect(weighInMessage(weighInStatus({ stage: 'GROW_OUT', dayNumber: 24, lastCheckDay: 10 }))).toBe('Weigh-in due today.');
  });
});

describe('weigh-in after a partial harvest', () => {
  it('brings the due day forward to 2 days after the harvest when no check followed it', () => {
    const s = weighInStatus({ stage: 'GROW_OUT', dayNumber: 40, lastCheckDay: 30, partialHarvestDay: 38 });
    expect(s.afterHarvest).toBe(true);
    expect(s.dueDay).toBe(40);
    expect(s.state).toBe('DUE_TODAY');
  });
  it('turns overdue and then blocks like any other missed weigh-in', () => {
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 41, lastCheckDay: 30, partialHarvestDay: 38 }).state).toBe('OVERDUE');
    expect(weighInStatus({ stage: 'GROW_OUT', dayNumber: 42, lastCheckDay: 30, partialHarvestDay: 38 }).blocksFeedLog).toBe(true);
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
