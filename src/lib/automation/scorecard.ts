/**
 * Pond scorecard: survival, growth at the same age and share sent on, per batch and per fish origin (lot).
 * Pure functions over plain records. Every figure comes from counted or weighed records; where a figure leans on an
 * estimate, or too few records, the row says so instead of ranking it.
 */
import { dateOfBatchDay, onboardingLoss } from './survivors';
import { lotAgeDays } from './lot';

const DAY = 86_400_000;
const utc = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Under this many days since stocking a pond has too little history to judge. */
export const MIN_DAYS_TO_JUDGE = 14;
/** SGR is only reported between weigh-ins at least this far apart. */
export const MIN_DAYS_FOR_SGR = 7;
/** Daily logs on fewer than this share of days means recorded deaths are probably too low. */
export const MIN_LOG_COVERAGE = 0.5;

export type AgeBasis = 'HATCH' | 'STOCKING';
export type FlagCode = 'ESTIMATED_LOSS' | 'FEW_LOGS' | 'NO_WEIGHINS' | 'TOO_EARLY' | 'NO_HATCH';
export interface ScoreFlag { code: FlagCode; text: string }

export interface ScoreInput {
  id: string;
  label: string;
  pond: string;
  site: string;
  stage: string;
  status: string;
  parentBatchId: string | null;
  lotId: string | null;
  supplierName: string | null;
  hatchDate: Date | null;
  purchasePricePerFish: number | null;
  stockingDate: Date;
  stocked: number;
  avgStartWeightG: number;
  /** Batch.fishTransferredOut: the same figure the farm headcount uses. */
  transferredOut: number;
  /** Individual transfers, only for the average weight of the fish sent on. */
  transfersOut: { fishCount: number; avgWeightG: number }[];
  harvestedFish: number;
  harvestMortality: number;
  logs: { date: Date; deaths: number }[];
  checks: { dayNumber: number; meanWeightG: number; deathsToDate: number }[];
  onboarding: { actualDayNumber: number; actualMeanWeightG: number; actualSurvivors: number; priorDeaths: number } | null;
}

export interface ScoreRow {
  id: string; label: string; pond: string; site: string; stage: string; status: string;
  lotId: string | null; isRoot: boolean;
  ageDays: number; ageBasis: AgeBasis;
  stocked: number; survivors: number; deaths: number; estimatedLoss: number; harvestedFish: number; sentOn: number;
  survivalPct: number | null;
  weightNowG: number | null; weightAtAgeG: number | null; sgrPct: number | null;
  sentOnAvgG: number | null; sentOnShare: number | null;
  flags: ScoreFlag[];
  /** False when the row is too young or has no weigh-in after the baseline: it is shown, never ranked. */
  readyToJudge: boolean;
}

export interface WeightPoint { age: number; day: number; weightG: number }

/** Weight at `age` by interpolating between the two surrounding measured points (on the log scale). Never extrapolates. */
export function weightAtAge(points: WeightPoint[], age: number): number | null {
  const pts = [...points].sort((a, b) => a.age - b.age);
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].age === age) return pts[i].weightG;
    if (pts[i].age > age) {
      if (i === 0) return null;
      const a = pts[i - 1], b = pts[i];
      if (a.weightG <= 0 || b.weightG <= 0 || b.age === a.age) return null;
      const t = (age - a.age) / (b.age - a.age);
      return Math.exp(Math.log(a.weightG) + t * (Math.log(b.weightG) - Math.log(a.weightG)));
    }
  }
  return null;
}

/** Measured weights only: the onboarding weigh-in replaces the stocking weight (earlier history is unknown), then every growth check. */
export function weightPoints(i: ScoreInput, ageOfDay: (day: number) => number): WeightPoint[] {
  const raw: { day: number; weightG: number }[] = [];
  const baseDay = i.onboarding ? i.onboarding.actualDayNumber : 1;
  raw.push({ day: baseDay, weightG: i.onboarding ? i.onboarding.actualMeanWeightG : i.avgStartWeightG });
  for (const c of i.checks) if (c.dayNumber > baseDay) raw.push({ day: c.dayNumber, weightG: c.meanWeightG });
  const byDay = new Map<number, number>();
  for (const r of raw) byDay.set(r.day, r.weightG);
  return [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, weightG]) => ({ day, weightG, age: ageOfDay(day) }));
}

/** Survivors on the same rules as the farm's single headcount (getBatchBaseline), from plain records. */
export function survivorsOf(i: ScoreInput): number {
  const latest = i.checks.length ? i.checks.reduce((a, c) => (c.dayNumber > a.dayNumber ? c : a)) : null;
  const sentOut = i.transferredOut;
  const after = (from: Date) => i.logs.reduce((a, l) => (utc(l.date) > utc(from) ? a + l.deaths : a), 0);
  let base: number;
  if (latest) {
    const loss = i.onboarding && latest.dayNumber >= i.onboarding.actualDayNumber ? onboardingLoss(i.stocked, i.onboarding) : 0;
    base = i.stocked - sentOut - Math.max(latest.deathsToDate, loss) - after(dateOfBatchDay(i.stockingDate, latest.dayNumber));
  } else if (i.onboarding) {
    base = i.onboarding.actualSurvivors - sentOut - after(dateOfBatchDay(i.stockingDate, i.onboarding.actualDayNumber));
  } else {
    base = i.stocked - sentOut - after(new Date(0));
  }
  return Math.max(base - i.harvestedFish - i.harvestMortality, 0);
}

export function scoreBatch(i: ScoreInput, asOf: Date): ScoreRow {
  const sentOut = i.transferredOut;
  const survivors = survivorsOf(i);
  const deaths = Math.max(i.stocked - sentOut - i.harvestedFish - survivors, 0);
  const estimatedLoss = i.onboarding ? Math.min(onboardingLoss(i.stocked, i.onboarding), deaths) : 0;

  const hatchAge = lotAgeDays(i.hatchDate, asOf);
  const basis: AgeBasis = hatchAge !== null ? 'HATCH' : 'STOCKING';
  const daysSinceStocking = Math.max(Math.round((utc(asOf) - utc(i.stockingDate)) / DAY), 0);
  const ageDays = basis === 'HATCH' ? (hatchAge as number) : daysSinceStocking;
  const ageOfDay = (day: number) => {
    const date = dateOfBatchDay(i.stockingDate, day);
    if (basis === 'HATCH') return lotAgeDays(i.hatchDate, date) ?? 0;
    return day - 1;
  };
  const points = weightPoints(i, ageOfDay);
  const first = points[0], last = points[points.length - 1];
  const spanDays = last && first ? last.day - first.day : 0;
  const sgrPct = points.length >= 2 && spanDays >= MIN_DAYS_FOR_SGR && first.weightG > 0 && last.weightG > 0
    ? (100 * Math.log(last.weightG / first.weightG)) / spanDays : null;

  const movedFish = i.transfersOut.reduce((a, t) => a + t.fishCount, 0);
  const sentOnWeight = movedFish > 0 ? i.transfersOut.reduce((a, t) => a + t.fishCount * t.avgWeightG, 0) / movedFish : null;
  const denom = sentOut + survivors + i.harvestedFish;

  const logDays = new Set(i.logs.map(l => utc(l.date))).size;
  const flags: ScoreFlag[] = [];
  const tooEarly = daysSinceStocking < MIN_DAYS_TO_JUDGE;
  if (tooEarly) flags.push({ code: 'TOO_EARLY', text: `Under ${MIN_DAYS_TO_JUDGE} days since stocking: too early to judge.` });
  if (estimatedLoss > 0) flags.push({ code: 'ESTIMATED_LOSS', text: `${estimatedLoss.toLocaleString('en-US')} early losses are estimated, so survival is approximate.` });
  if (!tooEarly && daysSinceStocking > 0 && logDays / daysSinceStocking < MIN_LOG_COVERAGE) {
    flags.push({ code: 'FEW_LOGS', text: `Daily logs on ${logDays} of ${daysSinceStocking} days: recorded deaths may be low.` });
  }
  if (points.length < 2) flags.push({ code: 'NO_WEIGHINS', text: 'No weigh-in after the starting weight, so growth is unknown.' });
  if (basis === 'STOCKING') flags.push({ code: 'NO_HATCH', text: 'No hatch date: age counts from stocking, not from hatching.' });

  return {
    id: i.id, label: i.label, pond: i.pond, site: i.site, stage: i.stage, status: i.status, lotId: i.lotId, isRoot: !i.parentBatchId,
    ageDays, ageBasis: basis, stocked: i.stocked, survivors, deaths, estimatedLoss, harvestedFish: i.harvestedFish, sentOn: sentOut,
    survivalPct: i.stocked > 0 ? Math.max(0, 1 - deaths / i.stocked) * 100 : null,
    weightNowG: last ? last.weightG : null, weightAtAgeG: null, sgrPct,
    sentOnAvgG: sentOnWeight, sentOnShare: sentOut > 0 && denom > 0 ? (sentOut / denom) * 100 : null,
    flags, readyToJudge: !tooEarly && points.length >= 2,
  };
}

/** Fills `weightAtAgeG` for every row at one common age. Needs the inputs again for their measured points. */
export function withWeightAtAge(rows: ScoreRow[], inputs: ScoreInput[], asOf: Date, age: number): ScoreRow[] {
  const byId = new Map(inputs.map(i => [i.id, i]));
  return rows.map(r => {
    const i = byId.get(r.id);
    if (!i) return r;
    const ageOfDay = (day: number) => {
      const date = dateOfBatchDay(i.stockingDate, day);
      return r.ageBasis === 'HATCH' ? (lotAgeDays(i.hatchDate, date) ?? 0) : day - 1;
    };
    return { ...r, weightAtAgeG: weightAtAge(weightPoints(i, ageOfDay), age) };
  });
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface OriginGroup {
  key: string;
  lotId: string | null;
  supplierName: string | null;
  hatchDate: Date | null;
  purchasePricePerFish: number | null;
  batches: number;
  /** Fish that entered the farm in this lot (batches with no parent). */
  boughtIn: number;
  deaths: number;
  estimatedLoss: number;
  alive: number;
  harvested: number;
  /** Fish bought in minus deaths, alive and harvested. Not zero means records disagree, or lots were mixed in a combined sort. */
  unaccounted: number;
  survivalPct: number | null;
  /** First sort: fish sent on from the lot's first batches, as a share of the live fish they held. */
  sentOnShare: number | null;
  /** Mean weight of today's live fish, weighted by headcount. */
  meanWeightG: number | null;
}

/** Groups by fish origin. Only first batches count fish in, so a fish moved from pond to pond is never counted twice. */
export function groupByOrigin(rows: ScoreRow[], lots: Map<string, { supplierName: string | null; hatchDate: Date | null; purchasePricePerFish: number | null }>): OriginGroup[] {
  const groups = new Map<string, ScoreRow[]>();
  for (const r of rows) {
    const k = r.lotId ?? '__none';
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: OriginGroup[] = [];
  for (const [key, rs] of groups) {
    const roots = rs.filter(r => r.isRoot);
    const boughtIn = roots.reduce((a, r) => a + r.stocked, 0);
    const deaths = rs.reduce((a, r) => a + r.deaths, 0);
    const alive = rs.reduce((a, r) => a + r.survivors, 0);
    const harvested = rs.reduce((a, r) => a + r.harvestedFish, 0);
    const rootOut = roots.reduce((a, r) => a + r.sentOn, 0);
    const rootDenom = roots.reduce((a, r) => a + r.sentOn + r.survivors + r.harvestedFish, 0);
    const weighted = rs.filter(r => r.survivors > 0 && r.weightNowG !== null);
    const wFish = weighted.reduce((a, r) => a + r.survivors, 0);
    const lot = key === '__none' ? undefined : lots.get(key);
    out.push({
      key, lotId: key === '__none' ? null : key,
      supplierName: lot?.supplierName ?? null, hatchDate: lot?.hatchDate ?? null, purchasePricePerFish: lot?.purchasePricePerFish ?? null,
      batches: rs.length, boughtIn, deaths,
      estimatedLoss: rs.reduce((a, r) => a + r.estimatedLoss, 0), alive, harvested,
      unaccounted: boughtIn - deaths - alive - harvested,
      survivalPct: boughtIn > 0 ? Math.max(0, 1 - deaths / boughtIn) * 100 : null,
      sentOnShare: rootOut > 0 && rootDenom > 0 ? (rootOut / rootDenom) * 100 : null,
      meanWeightG: wFish > 0 ? weighted.reduce((a, r) => a + r.survivors * (r.weightNowG as number), 0) / wFish : null,
    });
  }
  return out.sort((a, b) => b.boughtIn - a.boughtIn);
}
