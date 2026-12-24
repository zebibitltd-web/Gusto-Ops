import { onboardingLoss } from '@/lib/automation/survivors';
import { prisma } from '@/lib/prisma';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { fcrTargetFor } from '@/lib/automation/feed-settings';
import { getFeedSettings } from './feed-settings.service';
import { getBatchPerformance } from './performance.service';

export interface GrowthPoint { day: number; actual: number | null; target: number; }
export interface FcrPoint    { day: number; fcr: number | null; target: number; }
export interface FeedPoint   { date: string; target: number; actual: number; }
export interface MortalityPoint { date: string; daily: number; cumulative: number; }
export interface WaterPoint  { date: string; ph: number | null; tan: number | null; do: number | null; }

export interface ChartData {
  growth: GrowthPoint[];
  fcr: FcrPoint[];
  feed: FeedPoint[];
  mortality: MortalityPoint[];
  water: WaterPoint[];
  fcrTarget: number;
  hasData: boolean;
}

const EMPTY: ChartData = { growth: [], fcr: [], feed: [], mortality: [], water: [], fcrTarget: 1.3, hasData: false };

/** Straight-line plan from the batch's start weight to its target weight over its planned cycle. */
function planWeight(day: number, startG: number, targetG: number, cycleDays: number): number {
  const t = Math.max(0, Math.min(1, (day - 1) / Math.max(cycleDays - 1, 1)));
  return Math.round((startG + t * (targetG - startG)) * 10) / 10;
}

export async function getChartData(batchId: string): Promise<ChartData> {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      logs: { orderBy: [{ date: 'asc' }, { meal: 'asc' }] },
      checks: { orderBy: { dayNumber: 'asc' } },
      onboarding: true,
    },
  });
  if (!batch) return EMPTY;

  const currentDay = Math.max(1, daysBetween(batch.stockingDate, todayFarm()) + 1);
  const farmId = (await prisma.pond.findUnique({ where: { id: batch.pondId }, select: { site: { select: { farmId: true } } } }))!.site.farmId;
  const settings = await getFeedSettings(farmId);
  const fcrTarget = fcrTargetFor(batch.stage, settings);
  const targetG = batch.targetWeightG ?? (batch.stage === 'NURSERY' ? settings.targetWeightNurseryG : settings.targetWeightGrowoutG);
  const perf = await getBatchPerformance(batchId);

  const checkByDay = new Map<number, number>();
  for (const c of batch.checks) checkByDay.set(c.dayNumber, c.meanWeightG);
  if (batch.onboarding && !checkByDay.has(batch.onboarding.actualDayNumber)) {
    checkByDay.set(batch.onboarding.actualDayNumber, batch.onboarding.actualMeanWeightG);
  }
  const growth: GrowthPoint[] = [];
  for (let d = 1; d <= currentDay; d++) {
    growth.push({ day: d, target: planWeight(d, batch.avgStartWeightG, targetG, batch.targetCycleDays), actual: checkByDay.get(d) ?? null });
  }

  const fcr: FcrPoint[] = [];
  // Same function as the performance panel, so harvested and transferred fish are accounted for here too.
  if (perf) {
    for (const pt of perf.cumulative) {
      fcr.push({ day: pt.day, fcr: pt.fcr != null ? Math.round(pt.fcr * 100) / 100 : null, target: fcrTarget });
    }
  }

  const feedMap = new Map<string, { target: number; actual: number }>();
  for (const log of batch.logs) {
    const key = log.date.toISOString().slice(0, 10);
    const cur = feedMap.get(key) ?? { target: 0, actual: 0 };
    feedMap.set(key, {
      target: cur.target + log.feedTargetKg,
      actual: cur.actual + (log.feedActualKg ?? 0),
    });
  }
  const feed: FeedPoint[] = Array.from(feedMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, v]) => ({
      date,
      target: Math.round(v.target * 10) / 10,
      actual: Math.round(v.actual * 10) / 10,
    }));

  const deathsMap = new Map<string, number>();
  for (const log of batch.logs) {
    if (log.deaths > 0) {
      const key = log.date.toISOString().slice(0, 10);
      deathsMap.set(key, (deathsMap.get(key) ?? 0) + log.deaths);
    }
  }
  let cumulative = onboardingLoss(batch.fingerlingsStocked, batch.onboarding);
  const mortality: MortalityPoint[] = [];
  for (const [date, daily] of Array.from(deathsMap.entries()).sort(([a], [b]) => a.localeCompare(b))) {
    cumulative += daily;
    mortality.push({ date, daily, cumulative });
  }

  const waterMap = new Map<string, { ph: number[]; tan: number[]; do: number[] }>();
  for (const log of batch.logs) {
    const key = log.date.toISOString().slice(0, 10);
    const cur = waterMap.get(key) ?? { ph: [], tan: [], do: [] };
    if (log.ph != null) cur.ph.push(log.ph);
    if (log.tanMgL != null) cur.tan.push(log.tanMgL);
    if (log.doMgL != null) cur.do.push(log.doMgL);
    waterMap.set(key, cur);
  }
  const avg = (a: number[]): number | null =>
    a.length ? Math.round((a.reduce((s, v) => s + v, 0) / a.length) * 100) / 100 : null;
  const water: WaterPoint[] = Array.from(waterMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([date, v]) => ({ date, ph: avg(v.ph), tan: avg(v.tan), do: avg(v.do) }));

  return {
    growth, fcr, feed, mortality, water, fcrTarget,
    hasData: batch.logs.length > 0 || batch.checks.length > 0,
  };
}
