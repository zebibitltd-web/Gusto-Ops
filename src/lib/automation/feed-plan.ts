/**
 * Effective feeding plan = base daily plan x feeding schedule (which meals, ration %) x feed hold / ramp.
 * Pure: callers load schedule + hold rows and pass them in. Everything that cares about "what should
 * this batch be fed today" (log service, cron, dashboard, projection, forms) must use this module.
 */
import { plannedFeedForDay } from './feed';

export type Meals = 'BOTH' | 'AM_ONLY' | 'PM_ONLY';
export type Meal = 'AM' | 'PM';
export const FEED_REASONS = ['MEDICATION', 'WATER_STRESS', 'LOW_APPETITE', 'WEATHER', 'HANDLING', 'PRE_HARVEST', 'OTHER'] as const;
export type FeedReason = (typeof FEED_REASONS)[number];
export const REASON_LABEL: Record<FeedReason, string> = {
  MEDICATION: 'Medication', WATER_STRESS: 'Water-quality stress', LOW_APPETITE: 'Low appetite',
  WEATHER: 'Weather', HANDLING: 'Handling / weighing', PRE_HARVEST: 'Pre-harvest fast', OTHER: 'Other',
};
export type FeedStatus = 'NORMAL' | 'REDUCED' | 'WITHHELD';

/** An entry below this share of plan counts as REDUCED. */
export const SHORTFALL_TOLERANCE = 0.9;

export interface ScheduleRow { effectiveFrom: Date; meals: string; rationPct: number; createdAt: Date }
export interface HoldRow { startedOn: Date; endedOn: Date | null; levelPct: number; reason: string; rampPcts: string | null }

const DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const r2 = (n: number) => Math.round(n * 100) / 100;

function asMeals(m: string): Meals { return m === 'AM_ONLY' || m === 'PM_ONLY' ? m : 'BOTH'; }

export function parseRamp(s: string | null | undefined): number[] {
  if (!s) return [];
  return s.split(',').map(x => Number(x.trim())).filter(n => Number.isFinite(n) && n >= 0 && n <= 100);
}

/** Schedule in force on `day`: latest effectiveFrom <= day, ties -> newest. Default: both meals, 100%. */
export function scheduleInForce(rows: ScheduleRow[], day: Date): { meals: Meals; rationPct: number } {
  let best: ScheduleRow | null = null;
  for (const r of rows) {
    if (utcDay(r.effectiveFrom) > utcDay(day)) continue;
    if (!best || utcDay(r.effectiveFrom) > utcDay(best.effectiveFrom)
      || (utcDay(r.effectiveFrom) === utcDay(best.effectiveFrom) && r.createdAt.getTime() > best.createdAt.getTime())) best = r;
  }
  return best ? { meals: asMeals(best.meals), rationPct: best.rationPct } : { meals: 'BOTH', rationPct: 100 };
}

export interface HoldState {
  state: 'NONE' | 'HOLD' | 'RAMP';
  /** Share of plan to feed (1 = full). */
  multiplier: number;
  reason: string | null;
}

/** Hold covers startedOn .. endedOn-1 (open-ended if endedOn is null); ramp covers the days from endedOn. */
export function holdState(rows: HoldRow[], day: Date): HoldState {
  const d = utcDay(day);
  let out: HoldState = { state: 'NONE', multiplier: 1, reason: null };
  for (const h of rows) {
    if (utcDay(h.startedOn) > d) continue;
    const end = h.endedOn ? utcDay(h.endedOn) : null;
    let cand: HoldState | null = null;
    if (end === null || d < end) {
      cand = { state: 'HOLD', multiplier: Math.max(0, Math.min(100, h.levelPct)) / 100, reason: h.reason };
    } else {
      const ramp = parseRamp(h.rampPcts);
      const idx = Math.round((d - end) / DAY);
      if (idx < ramp.length) cand = { state: 'RAMP', multiplier: ramp[idx] / 100, reason: h.reason };
    }
    if (cand && cand.multiplier <= out.multiplier) out = cand;
  }
  return out;
}

export function splitFor(meals: Meals, meal: Meal): number {
  if (meals === 'AM_ONLY') return meal === 'AM' ? 1 : 0;
  if (meals === 'PM_ONLY') return meal === 'PM' ? 1 : 0;
  return meal === 'AM' ? 0.4 : 0.6;
}

export function requiredMeals(meals: Meals): Meal[] {
  return meals === 'AM_ONLY' ? ['AM'] : meals === 'PM_ONLY' ? ['PM'] : ['AM', 'PM'];
}

export interface MealPlan {
  scheduled: boolean;
  /** Full plan for this meal (schedule + ration applied, hold NOT applied). */
  planKg: number;
  /** What should actually be fed (hold / ramp applied). */
  targetKg: number;
  meals: Meals;
  hold: HoldState;
}

export function mealPlan(o: { dayNumber: number; date: Date; meal: Meal; schedules: ScheduleRow[]; holds: HoldRow[] }): MealPlan {
  const sched = scheduleInForce(o.schedules, o.date);
  const hold = holdState(o.holds, o.date);
  const split = splitFor(sched.meals, o.meal);
  const total = plannedFeedForDay(o.dayNumber).totalKg * (sched.rationPct / 100);
  const planKg = r2(total * split);
  return { scheduled: split > 0, planKg, targetKg: r2(planKg * hold.multiplier), meals: sched.meals, hold };
}

/** Whole-day plan (all scheduled meals), used for recommendations and dashboards. */
export function dailyPlan(o: { dayNumber: number; date: Date; schedules: ScheduleRow[]; holds: HoldRow[] }) {
  const am = mealPlan({ ...o, meal: 'AM' });
  const pm = mealPlan({ ...o, meal: 'PM' });
  return { am, pm, planKg: r2(am.planKg + pm.planKg), targetKg: r2(am.targetKg + pm.targetKg), meals: am.meals, hold: am.hold };
}

export function classifyFeed(o: { actualKg: number; planKg: number }): FeedStatus {
  if (o.planKg <= 0) return 'NORMAL';           // unscheduled meal: nothing was expected
  if (o.actualKg <= 0) return 'WITHHELD';
  return o.actualKg < o.planKg * SHORTFALL_TOLERANCE ? 'REDUCED' : 'NORMAL';
}

/** A reason is needed when a scheduled meal came in short and no active hold already explains it. */
export function resolveReason(o: { status: FeedStatus; inputReason?: string | null; hold: HoldState }):
  { reason: string | null; missing: boolean } {
  if (o.status === 'NORMAL') return { reason: o.inputReason ?? null, missing: false };
  const reason = o.inputReason ?? o.hold.reason;
  return { reason: reason ?? null, missing: !reason };
}

/** Ramp applied after a hold when the manager picks "standard": 50% then 75%, then full. */
export const STANDARD_RAMP = [50, 75];
