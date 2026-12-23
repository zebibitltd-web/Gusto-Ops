import { describe, it, expect } from 'vitest';
import { scheduleInForce, holdState, mealPlan, dailyPlan, classifyFeed, resolveReason, requiredMeals, parseRamp, splitFor, type ScheduleRow, type HoldRow } from './feed-plan';

const ration = { targetDailyKg: 10, referenceDailyKg: 14 };

const D = (s: string) => new Date(`${s}T00:00:00Z`);
const sched = (from: string, meals: string, rationPct = 100, created = '2026-01-01T00:00:00Z', amSharePct: number | null = null): ScheduleRow =>
  ({ effectiveFrom: D(from), meals, rationPct, amSharePct, createdAt: new Date(created) });
const hold = (start: string, end: string | null, level = 0, ramp: string | null = null, reason = 'MEDICATION'): HoldRow =>
  ({ startedOn: D(start), endedOn: end ? D(end) : null, levelPct: level, reason, rampPcts: ramp });

describe('scheduleInForce', () => {
  it('defaults to both meals at 100%', () => {
    expect(scheduleInForce([], D('2026-12-10'))).toEqual({ meals: 'BOTH', rationPct: 100, amSharePct: 40 });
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
  const date = D('2026-12-10');
  it('splits 40/60 by default when both shifts feed, and the shares add up to the daily target', () => {
    const am = mealPlan({ date, meal: 'AM', schedules: [], holds: [], ration });
    const pm = mealPlan({ date, meal: 'PM', schedules: [], holds: [], ration });
    expect(am.planKg).toBe(4);
    expect(pm.planKg).toBe(6);
    expect(am.planKg + pm.planKg).toBe(ration.targetDailyKg);
    expect(am.scheduled && pm.scheduled).toBe(true);
  });
  it('the day/evening split is configurable per batch', () => {
    const s = [sched('2026-12-01', 'BOTH', 100, '2026-01-01T00:00:00Z', 70)];
    expect(mealPlan({ date, meal: 'AM', schedules: s, holds: [], ration }).planKg).toBe(7);
    expect(mealPlan({ date, meal: 'PM', schedules: s, holds: [], ration }).planKg).toBe(3);
    expect(splitFor('BOTH', 'AM', 50)).toBe(0.5);
  });
  it('a one-shift schedule puts the whole ration in that shift; the other is not scheduled', () => {
    const am = [sched('2026-12-01', 'AM_ONLY')];
    expect(mealPlan({ date, meal: 'AM', schedules: am, holds: [], ration }).planKg).toBe(10);
    expect(mealPlan({ date, meal: 'PM', schedules: am, holds: [], ration }).scheduled).toBe(false);
    const pm = [sched('2026-12-01', 'PM_ONLY')];
    expect(mealPlan({ date, meal: 'PM', schedules: pm, holds: [], ration }).planKg).toBe(10);
  });
  it('ration % scales the plan and the FAO reference share, not the reference itself', () => {
    const m = mealPlan({ date, meal: 'AM', schedules: [sched('2026-12-01', 'AM_ONLY', 80)], holds: [], ration });
    expect(m.planKg).toBe(8);
    expect(m.referenceKg).toBe(11.2);
  });
  it('a withheld hold zeroes the target but keeps the plan', () => {
    const m = mealPlan({ date, meal: 'AM', schedules: [], holds: [hold('2026-12-09', null)], ration });
    expect(m.targetKg).toBe(0);
    expect(m.planKg).toBeGreaterThan(0);
  });
  it('scales with the batch: the same schedule on a bigger ration gives a bigger plan', () => {
    const big = mealPlan({ date, meal: 'AM', schedules: [], holds: [], ration: { targetDailyKg: 100, referenceDailyKg: 140 } });
    expect(big.planKg).toBe(40);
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
    expect(classifyFeed({ actualKg: 3.9, planKg: 5 })).toBe('NORMAL');      // 78% is within the default 75% tolerance
    expect(classifyFeed({ actualKg: 3.9, planKg: 5, tolerance: 0.9 })).toBe('REDUCED'); // stricter farm setting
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
  it('dailyPlan sums scheduled shifts', () => {
    const p = dailyPlan({ date: D('2026-12-10'), schedules: [sched('2026-12-01', 'PM_ONLY')], holds: [], ration });
    expect(p.am.planKg).toBe(0);
    expect(p.planKg).toBe(10);
    expect(p.referenceKg).toBe(14);
  });
});
