import { prisma } from '@/lib/prisma';
import { dateOfBatchDay } from '@/lib/automation/survivors';
import { windowPerformance, fcrBenchmark, classifyFcr, type WindowResult, type FcrBenchmark, type FcrClass } from '@/lib/automation/performance';
import { faoRationPct } from '@/lib/automation/ration';
import { expectedSgrFromRation } from '@/lib/automation/growth-estimate';
import { fcrTargetFor, rationFactorFor } from '@/lib/automation/feed-settings';
import { getFeedSettings } from './feed-settings.service';

const DAY = 86_400_000;
const utc = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

export interface PerformancePoint { day: number; date: Date; weightG: number; survivors: number }
export interface BatchPerformance {
  stage: string;
  baseline: { kind: 'STOCKING' | 'ONBOARDING'; day: number; date: Date; weightG: number; survivors: number };
  /** Measured points only (baseline + weigh-ins), oldest first. */
  points: PerformancePoint[];
  sinceBaseline: WindowResult | null;
  lastInterval: WindowResult | null;
  benchmark: FcrBenchmark;
  fcrTarget: number;
  fcrClass: FcrClass | null;
  /** Feed-limited growth ceiling at the last measured weight: FAO ration x farm factor / target FCR. */
  expectedSgr: number;
  /** FCR from the baseline to each later weigh-in (harvested and transferred fish accounted for), for the chart. */
  cumulative: { day: number; fcr: number | null }[];
  note: string | null;
}

/**
 * SGR and FCR from MEASURED weigh-ins only (never from estimates), on one consistent definition:
 * the baseline is the stocking (or the transfer, for branched batches) or, for onboarded legacy batches,
 * the onboarding weigh-in, because earlier history is unknown and must not be mixed with later feed.
 */
export async function getBatchPerformance(batchId: string): Promise<BatchPerformance | null> {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    select: {
      stage: true, stockingDate: true, avgStartWeightG: true, fingerlingsStocked: true, rationFactor: true,
      pond: { select: { site: { select: { farmId: true } } } },
      onboarding: { select: { actualDayNumber: true, actualMeanWeightG: true, actualSurvivors: true } },
      checks: { orderBy: { dayNumber: 'asc' }, select: { dayNumber: true, meanWeightG: true, deathsToDate: true } },
      logs: { select: { date: true, feedActualKg: true, deaths: true } },
      harvests: { select: { date: true, liveWeightKg: true, fishCount: true, harvestMortalityCount: true } },
      children: { select: { stockingDate: true, fingerlingsStocked: true, avgStartWeightG: true } },
    },
  });
  if (!b) return null;
  const settings = await getFeedSettings(b.pond.site.farmId);

  const movedOutBy = (date: Date) => b.children.filter(c => utc(c.stockingDate) <= utc(date)).reduce((a, c) => a + c.fingerlingsStocked, 0);
  const harvestedBy = (date: Date) => b.harvests.filter(h => utc(h.date) <= utc(date)).reduce((a, h) => a + h.fishCount + h.harvestMortalityCount, 0);
  const survivorsAt = (date: Date, deathsToDate: number) => Math.max(b.fingerlingsStocked - movedOutBy(date) - deathsToDate - harvestedBy(date), 0);

  const ob = b.onboarding;
  const baseline = ob
    ? { kind: 'ONBOARDING' as const, day: ob.actualDayNumber, weightG: ob.actualMeanWeightG, survivors: ob.actualSurvivors }
    : { kind: 'STOCKING' as const, day: 1, weightG: b.avgStartWeightG, survivors: b.fingerlingsStocked };
  const baselineDate = dateOfBatchDay(b.stockingDate, baseline.day);

  const points: PerformancePoint[] = [{ ...baseline, date: baselineDate }];
  for (const c of b.checks) {
    if (c.dayNumber <= baseline.day) continue; // the baseline point already represents that day
    const date = dateOfBatchDay(b.stockingDate, c.dayNumber);
    points.push({ day: c.dayNumber, date, weightG: c.meanWeightG, survivors: survivorsAt(date, c.deathsToDate) });
  }

  const windowBetween = (from: PerformancePoint, to: PerformancePoint): WindowResult => {
    const inWin = (d: Date) => utc(d) > utc(from.date) && utc(d) <= utc(to.date);
    const feedKg = b.logs.filter(l => inWin(l.date)).reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
    const deadFish = b.logs.filter(l => inWin(l.date)).reduce((a, l) => a + l.deaths, 0);
    const harvestKg = b.harvests.filter(h => inWin(h.date)).reduce((a, h) => a + h.liveWeightKg, 0);
    const movedKg = b.children.filter(c => inWin(c.stockingDate)).reduce((a, c) => a + (c.fingerlingsStocked * c.avgStartWeightG) / 1000, 0);
    return windowPerformance({
      startWeightG: from.weightG, startSurvivors: from.survivors, endWeightG: to.weightG, endSurvivors: to.survivors,
      days: Math.max(Math.round((utc(to.date) - utc(from.date)) / DAY), 0), feedKg, removedBiomassKg: harvestKg + movedKg, deadFish,
    });
  };

  const last = points[points.length - 1];
  const sinceBaseline = points.length >= 2 ? windowBetween(points[0], last) : null;
  const lastInterval = points.length >= 2 ? windowBetween(points[points.length - 2], last) : null;
  const target = fcrTargetFor(b.stage, settings);
  const factor = rationFactorFor(b.stage, b.rationFactor, settings);
  const headline = lastInterval?.fcr ?? sinceBaseline?.fcr ?? null;

  let note: string | null = null;
  if (points.length < 2) note = 'Needs a weigh-in after the baseline.';
  else if (sinceBaseline?.quality === 'NO_GAIN') note = 'No weight gain between weigh-ins. Check sample, feeding and water.';
  else if (lastInterval?.quality === 'SHORT') note = 'Weigh-ins under 7 days apart. FCR is indicative.';

  const cumulative = points.slice(1).map((pt) => ({ day: pt.day, fcr: windowBetween(points[0], pt).fcr ?? null }));

  return {
    stage: b.stage, cumulative, baseline: { ...baseline, date: baselineDate }, points, sinceBaseline, lastInterval,
    benchmark: fcrBenchmark(last.weightG), fcrTarget: target, fcrClass: classifyFcr(headline, target, settings.fcrAlertMultiplier),
    expectedSgr: expectedSgrFromRation(faoRationPct(last.weightG, settings.defaultTempC) * factor, target), note,
  };
}
