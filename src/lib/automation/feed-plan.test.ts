import { describe, it, expect } from 'vitest';
import { scheduleInForce, holdState, mealPlan, dailyPlan, classifyFeed, resolveReason, requiredMeals, parseRamp, type ScheduleRow, type HoldRow } from './feed-plan';
import { plannedFeedForDay } from './feed';

const D = (s: string) => new Date(`${s}T00:00:00Z`);
const sched = (from: string, meals: string, ration = 100, created = '2026-01-01T00:00:00Z'): ScheduleRow =>
  ({ effectiveFrom: D(from), meals, rationPct: ration, createdAt: new Date(created) });
const hold = (start: string, end: string | null, level = 0, ramp: string | null = null, reason = 'MEDICATION'): HoldRow =>
  ({ startedOn: D(start), endedOn: end ? D(end) : null, levelPct: level, reason, rampPcts: ramp });

describe('scheduleInForce', () => {
  it('defaults to both meals at 100%', () => {
    expect(scheduleInForce([], D('2026-12-10'))).toEqual({ meals: 'BOTH', rationPct: 100 });
  });
  it('is effective-dated: past days keep the old schedule', () => {
    const rows = [sched('2026-11-01', 'BOTH'), sched('2026-12-05', 'AM_ONLY')];
    expect(scheduleInForce(rows, D('2026-12-04')).meals).toBe('BOTH');
    expect(scheduleInForce(rows, D('2026-12-05')).meals).toBe('AM_ONLY');
  });
  it('newest wins a same-day tie', () => {
    const rows = [sched('2026-12-05', 'AM_ONLY', 100, '2026-12-05T08:00:00Z'), sched('2026-12-05', 'PM_ONLY', 100, '2026-12-05T09:00:00Z')];
    expect(scheduleInForce(rows, D('2026-12-06')).meals).toBe('PM_ONLY');
  });
});

describe('mealPlan', () => {
  const day = 90;
  const total = plannedFeedForDay(day).totalKg;
  it('splits 40/60 when both meals are fed', () => {
    const am = mealPlan({ dayNumber: day, date: D('2026-12-10'), meal: 'AM', schedules: [], holds: [] });
    const pm = mealPlan({ dayNumber: day, date: D('2026-12-10'), meal: 'PM', schedules: [], holds: [] });
    expect(am.planKg + pm.planKg).toBeCloseTo(total, 1);
    expect(am.scheduled && pm.scheduled).toBe(true);
  });
  it('AM-only puts the whole ration in AM and nothing is scheduled for PM', () => {
    const s = [sched('2026-12-01', 'AM_ONLY')];
    const am = mealPlan({ dayNumber: day, date: D('2026-12-10'), meal: 'AM', schedules: s, holds: [] });
    const pm = mealPlan({ dayNumber: day, date: D('2026-12-10'), meal: 'PM', schedules: s, holds: [] });
    expect(am.planKg).toBeCloseTo(total, 1);
    expect(pm.scheduled).toBe(false);
    expect(pm.planKg).toBe(0);
  });
  it('ration % scales the plan', () => {
    const am = mealPlan({ dayNumber: day, date: D('2026-12-10'), meal: 'AM', schedules: [sched('2026-12-01', 'AM_ONLY', 80)], holds: [] });
    expect(am.planKg).toBeCloseTo(total * 0.8, 1);
  });
  it('a withheld hold zeroes the target but keeps the plan', () => {
    const m = mealPlan({ dayNumber: day, date: D('2026-12-10'), meal: 'AM', schedules: [], holds: [hold('2026-12-09', null)] });
    expect(m.targetKg).toBe(0);
    expect(m.planKg).toBeGreaterThan(0);
  });
});

describe('holdState', () => {
  it('open-ended hold stays active until ended', () => {
    expect(holdState([hold('2026-12-01', null)], D('2026-12-30')).state).toBe('HOLD');
  });
  it('a hold covers its days and stops on the resume day', () => {
    const h = [hold('2026-12-05', '2026-12-08')];
    expect(holdState(h, D('2026-12-07')).state).toBe('HOLD');
    expect(holdState(h, D('2026-12-08')).state).toBe('NONE');
  });
  it('ramps back up after resume, then returns to normal', () => {
    const h = [hold('2026-12-05', '2026-12-08', 0, '50,75')];
    expect(holdState(h, D('2026-12-08'))).toMatchObject({ state: 'RAMP', multiplier: 0.5 });
    expect(holdState(h, D('2026-12-09'))).toMatchObject({ state: 'RAMP', multiplier: 0.75 });
    expect(holdState(h, D('2026-12-10')).state).toBe('NONE');
  });
  it('reduced-level hold scales the target', () => {
    expect(holdState([hold('2026-12-05', null, 50)], D('2026-12-06')).multiplier).toBe(0.5);
  });
  it('is not active before it starts', () => {
    expect(holdState([hold('2026-12-20', null)], D('2026-12-10')).state).toBe('NONE');
  });
});

describe('classifyFeed / resolveReason', () => {
  it('classifies against the PLAN, not the hold-reduced target', () => {
    expect(classifyFeed({ actualKg: 0, planKg: 5 })).toBe('WITHHELD');
    expect(classifyFeed({ actualKg: 2, planKg: 5 })).toBe('REDUCED');
    expect(classifyFeed({ actualKg: 4.6, planKg: 5 })).toBe('NORMAL');
  });
  it('an unscheduled meal is never a shortfall', () => {
    expect(classifyFeed({ actualKg: 0, planKg: 0 })).toBe('NORMAL');
  });
  it('requires a reason only when short and no hold explains it', () => {
    const none = { state: 'NONE' as const, multiplier: 1, reason: null };
    const active = { state: 'HOLD' as const, multiplier: 0, reason: 'MEDICATION' };
    expect(resolveReason({ status: 'WITHHELD', hold: none })).toEqual({ reason: null, missing: true });
    expect(resolveReason({ status: 'WITHHELD', hold: active })).toEqual({ reason: 'MEDICATION', missing: false });
    expect(resolveReason({ status: 'REDUCED', inputReason: 'LOW_APPETITE', hold: none })).toEqual({ reason: 'LOW_APPETITE', missing: false });
    expect(resolveReason({ status: 'NORMAL', hold: none }).missing).toBe(false);
  });
});

describe('misc', () => {
  it('requiredMeals follows the schedule', () => {
    expect(requiredMeals('BOTH')).toEqual(['AM', 'PM']);
    expect(requiredMeals('AM_ONLY')).toEqual(['AM']);
    expect(requiredMeals('PM_ONLY')).toEqual(['PM']);
  });
  it('parseRamp ignores junk', () => {
    expect(parseRamp('50, 75,x,150')).toEqual([50, 75]);
    expect(parseRamp(null)).toEqual([]);
  });
  it('dailyPlan sums scheduled meals', () => {
    const p = dailyPlan({ dayNumber: 90, date: D('2026-12-10'), schedules: [sched('2026-12-01', 'PM_ONLY')], holds: [] });
    expect(p.am.planKg).toBe(0);
    expect(p.planKg).toBeCloseTo(plannedFeedForDay(90).totalKg, 1);
  });
});
