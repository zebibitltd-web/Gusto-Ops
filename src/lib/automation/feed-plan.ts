/**
 * Effective feeding plan = daily ration (from biomass, weight band, temperature, farm factor)
 *                          x feeding schedule (which shifts, ration %, day/evening split)
 *                          x feed hold / ramp.
 * Pure: callers load schedule + hold rows and the ration, and pass them in. Everything that cares about
 * "what should this batch be fed in this shift" (log service, cron, dashboard, forms) uses this module.
 *
 * Shifts: AM = the day shift, PM = the evening shift.
 */
export type Meals = 'BOTH' | 'AM_ONLY' | 'PM_ONLY';
export type Meal = 'AM' | 'PM';
export const SHIFT_LABEL: Record<Meal, string> = { AM: 'Day', PM: 'Evening' };
export const MEALS_LABEL: Record<Meals, string> = { BOTH: 'Day and evening', AM_ONLY: 'Day shift only', PM_ONLY: 'Evening shift only' };

export const FEED_REASONS = ['MEDICATION', 'WATER_STRESS', 'LOW_APPETITE', 'WEATHER', 'HANDLING', 'PRE_HARVEST', 'OTHER'] as const;
export type FeedReason = (typeof FEED_REASONS)[number];
export const REASON_LABEL: Record<FeedReason, string> = {
  MEDICATION: 'Medication', WATER_STRESS: 'Water-quality stress', LOW_APPETITE: 'Low appetite',
  WEATHER: 'Weather', HANDLING: 'Handling / weighing', PRE_HARVEST: 'Pre-harvest fast', OTHER: 'Other',
};
export type FeedStatus = 'NORMAL' | 'REDUCED' | 'WITHHELD';

/** Default: an entry below this share of the operational target counts as REDUCED (farm-configurable). */
export const SHORTFALL_TOLERANCE = 0.75;
/** Default day-shift share when both shifts feed and no split is set. */
export const DEFAULT_AM_SHARE_PCT = 40;

export interface ScheduleRow { effectiveFrom: Date; meals: string; rationPct: number; amSharePct?: number | null; createdAt: Date }
export interface HoldRow { startedOn: Date; endedOn: Date | null; levelPct: number; reason: string; rampPcts: string | null }

const DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const r2 = (n: number) => Math.round(n * 100) / 100;

function asMeals(m: string): Meals { return m === 'AM_ONLY' || m === 'PM_ONLY' ? m : 'BOTH'; }

export function parseRamp(s: string | null | undefined): number[] {
  if (!s) return [];
  return s.split(',').map(x => Number(x.trim())).filter(n => Number.isFinite(n) && n >= 0 && n <= 100);
}

export interface ScheduleState { meals: Meals; rationPct: number; amSharePct: number }

/** Schedule in force on `day`: latest effectiveFrom <= day, ties -> newest. Default: both shifts, 100%, 40/60. */
export function scheduleInForce(rows: ScheduleRow[], day: Date): ScheduleState {
  let best: ScheduleRow | null = null;
  for (const r of rows) {
    if (utcDay(r.effectiveFrom) > utcDay(day)) continue;
    if (!best || utcDay(r.effectiveFrom) > utcDay(best.effectiveFrom)
      || (utcDay(r.effectiveFrom) === utcDay(best.effectiveFrom) && r.createdAt.getTime() > best.createdAt.getTime())) best = r;
  }
  if (!best) return { meals: 'BOTH', rationPct: 100, amSharePct: DEFAULT_AM_SHARE_PCT };
  const share = best.amSharePct;
  return {
    meals: asMeals(best.meals), rationPct: best.rationPct,
    amSharePct: share != null && share > 0 && share < 100 ? share : DEFAULT_AM_SHARE_PCT,
  };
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

/** Share of the daily ration given in this shift. */
export function splitFor(meals: Meals, meal: Meal, amSharePct: number = DEFAULT_AM_SHARE_PCT): number {
  if (meals === 'AM_ONLY') return meal === 'AM' ? 1 : 0;
  if (meals === 'PM_ONLY') return meal === 'PM' ? 1 : 0;
  const am = Math.min(Math.max(amSharePct, 1), 99) / 100;
  return meal === 'AM' ? am : 1 - am;
}

export function requiredMeals(meals: Meals): Meal[] {
  return meals === 'AM_ONLY' ? ['AM'] : meals === 'PM_ONLY' ? ['PM'] : ['AM', 'PM'];
}

export interface DailyRationKg {
  /** Operational daily target for the whole batch (FAO reference x farm factor). */
  targetDailyKg: number;
  /** FAO satiation reference for the whole batch. */
  referenceDailyKg: number;
}

export interface MealPlan {
  scheduled: boolean;
  /** Operational plan for this shift (schedule ration % and shift share applied, hold NOT applied). */
  planKg: number;
  /** What should actually be fed (hold / ramp applied). */
  targetKg: number;
  /** FAO reference for this shift, for comparison. */
  referenceKg: number;
  meals: Meals;
  hold: HoldState;
}

export function mealPlan(o: { date: Date; meal: Meal; schedules: ScheduleRow[]; holds: HoldRow[]; ration: DailyRationKg }): MealPlan {
  const sched = scheduleInForce(o.schedules, o.date);
  const hold = holdState(o.holds, o.date);
  const split = splitFor(sched.meals, o.meal, sched.amSharePct);
  const k = (sched.rationPct / 100) * split;
  const planKg = r2(o.ration.targetDailyKg * k);
  return {
    scheduled: split > 0, planKg, targetKg: r2(planKg * hold.multiplier),
    referenceKg: r2(o.ration.referenceDailyKg * k), meals: sched.meals, hold,
  };
}

/** Whole-day plan (all scheduled shifts), used for recommendations and dashboards. */
export function dailyPlan(o: { date: Date; schedules: ScheduleRow[]; holds: HoldRow[]; ration: DailyRationKg }) {
  const am = mealPlan({ ...o, meal: 'AM' });
  const pm = mealPlan({ ...o, meal: 'PM' });
  return {
    am, pm, meals: am.meals, hold: am.hold,
    planKg: r2(am.planKg + pm.planKg), targetKg: r2(am.targetKg + pm.targetKg), referenceKg: r2(am.referenceKg + pm.referenceKg),
  };
}

export function classifyFeed(o: { actualKg: number; planKg: number; tolerance?: number }): FeedStatus {
  if (o.planKg <= 0) return 'NORMAL';           // unscheduled shift: nothing was expected
  if (o.actualKg <= 0) return 'WITHHELD';
  return o.actualKg < o.planKg * (o.tolerance ?? SHORTFALL_TOLERANCE) ? 'REDUCED' : 'NORMAL';
}

/** A reason is needed when a scheduled shift came in short and no active hold already explains it. */
export function resolveReason(o: { status: FeedStatus; inputReason?: string | null; hold: HoldState }):
  { reason: string | null; missing: boolean } {
  if (o.status === 'NORMAL') return { reason: o.inputReason ?? null, missing: false };
  const reason = o.inputReason ?? o.hold.reason;
  return { reason: reason ?? null, missing: !reason };
}

/** Ramp applied after a hold when the manager picks "standard": 50% then 75%, then full. */
export const STANDARD_RAMP = [50, 75];
