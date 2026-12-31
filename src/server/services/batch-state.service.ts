import { prisma } from '@/lib/prisma';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { daysBetween } from '@/lib/utils/date';
import { dailyRation, faoRationPct, bandKey, typicalPelletMm, type Ration } from '@/lib/automation/ration';
import { estimateWeightNow, expectedSgrFromRation, type WeightEstimate, type WeightPoint } from '@/lib/automation/growth-estimate';
import { fcrTargetFor, rationFactorFor, type FeedSettings } from '@/lib/automation/feed-settings';
import { weighInterval } from '@/lib/automation/weigh-in-gate';
import { getFeedSettings } from './feed-settings.service';

const DAY = 86_400_000;

export interface BatchFeedState {
  batchId: string;
  farmId: string;
  stage: string;
  dayNumber: number;
  survivors: number;
  /** Mean weight to feed by: the measured one while fresh, otherwise an estimate (see weight.estimated). */
  weight: WeightEstimate;
  lastMeasuredWeightG: number;
  biomassKg: number;
  tempC: number;
  tempSource: 'LOGGED' | 'DEFAULT';
  factor: number;
  band: string;
  ration: Ration;
  pelletMm: number;
  pelletSource: 'PRODUCT' | 'TYPICAL';
  fcrTarget: number;
  settings: FeedSettings;
}

/**
 * Everything feeding decisions need about a batch, in one place:
 * weight band comes from the batch's own (progressive) weight, never from the day number.
 * Works for new stockings, onboarded legacy batches and branched (transferred) batches alike,
 * because each has its own baseline point.
 */
export async function getBatchFeedState(batchId: string, date: Date = new Date()): Promise<BatchFeedState> {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    select: {
      id: true, stage: true, stockingDate: true, avgStartWeightG: true, rationFactor: true,
      feedProduct: { select: { pelletSizeMm: true } },
      pond: { select: { site: { select: { farmId: true } } } },
      onboarding: { select: { actualDayNumber: true, actualMeanWeightG: true } },
      checks: { orderBy: { dayNumber: 'asc' }, select: { dayNumber: true, meanWeightG: true } },
      logs: { where: { waterTempC: { not: null } }, orderBy: { date: 'desc' }, take: 1, select: { date: true, waterTempC: true } },
    },
  });
  if (!b) throw Object.assign(new Error('Batch not found'), { status: 404 });
  const farmId = b.pond.site.farmId;
  const [settings, baseline] = await Promise.all([getFeedSettings(farmId), getBatchBaseline(batchId)]);

  const points: WeightPoint[] = [];
  if (b.onboarding) points.push({ day: b.onboarding.actualDayNumber, weightG: b.onboarding.actualMeanWeightG });
  for (const c of b.checks) points.push({ day: c.dayNumber, weightG: c.meanWeightG });
  if (points.length === 0) points.push({ day: 1, weightG: b.avgStartWeightG });
  const last = [...points].sort((x, y) => x.day - y.day)[points.length - 1];

  const dayNumber = Math.max(1, daysBetween(b.stockingDate, date) + 1);
  const logged = b.logs[0];
  const tempFresh = !!logged && logged.waterTempC != null && Math.abs(date.getTime() - logged.date.getTime()) <= 3 * DAY;
  const tempC = tempFresh ? (logged!.waterTempC as number) : settings.defaultTempC;
  const factor = rationFactorFor(b.stage, b.rationFactor, settings);

  const expectedSgr = expectedSgrFromRation(faoRationPct(last.weightG, tempC) * factor, fcrTargetFor(b.stage, settings));
  const weight = estimateWeightNow({ points, todayDay: dayNumber, expectedSgrPct: expectedSgr, freshDays: settings.staleWeightDays, maxHorizonDays: weighInterval(b.stage) });
  const survivors = baseline?.survivors ?? 0;
  const biomassKg = (survivors * weight.weightG) / 1000;
  const ration = dailyRation({ biomassKg, weightG: weight.weightG, tempC, factor });
  const productPellet = b.feedProduct?.pelletSizeMm ?? 0;

  return {
    batchId, farmId, stage: b.stage, dayNumber, survivors, weight, lastMeasuredWeightG: last.weightG, biomassKg,
    tempC, tempSource: tempFresh ? 'LOGGED' : 'DEFAULT', factor, band: bandKey(weight.weightG), ration,
    pelletMm: productPellet > 0 ? productPellet : typicalPelletMm(weight.weightG),
    pelletSource: productPellet > 0 ? 'PRODUCT' : 'TYPICAL',
    fcrTarget: fcrTargetFor(b.stage, settings), settings,
  };
}
