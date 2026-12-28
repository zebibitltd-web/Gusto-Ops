import { prisma } from '@/lib/prisma';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { fcrTargetFor } from '@/lib/automation/feed-settings';
import { getFeedSettings } from './feed-settings.service';
import { getBatchPerformance } from './performance.service';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { computeSurvivors, onboardingLoss } from '@/lib/automation/survivors';
import { getBatchCost } from './cost.service';
import { pricePerKgOfSale } from '@/lib/finance/juvenile-sale';
import { projectFinance } from '@/lib/finance/projection-finance';
import { holdState, REASON_LABEL, type FeedReason } from '@/lib/automation/feed-plan';

export type Confidence = 'INSUFFICIENT' | 'LOW' | 'MEDIUM' | 'HIGH';
export interface Range3 { point: number; low: number; high: number; }

export interface Projection {
  confidence: Confidence;
  inputs: {
    checksUsed: number; logsUsed: number; daysSinceLastCheck: number;
    currentDay: number; currentWeightG: number; currentSurvivors: number;
    currentBiomassKg: number; currentFcr: number | null;
    currentFeedStockKg: number | null; recentMortalityRate: number;
  };
  harvest: {
    targetWeightG: number; projectedDate: Date; daysFromNow: number;
    weightAtHarvest: Range3; finalSurvivalPct: Range3; finalFcr: Range3;
    finalBiomassKg: Range3; onTrackVsPlan: number;
    /** FCR assumed for the point estimate and where it came from. */
    fcrBasis: 'MEASURED' | 'TARGET'; fcrTarget: number;
  } | null;
  feed: {
    kgRequiredToHarvest: Range3; daysOfStockRemaining: number | null;
    reorderBy: Date | null; currentStockKg: number | null;
    /** Feed needed to harvest at each configured FCR scenario (Admin > Feeding settings). */
    scenarios: { fcr: number; kgRequired: number; feedCost: number | null; costPerKg: number | null }[];
  } | null;
  finance: {
    /** Approved sales so far (plus revenue brought in at onboarding), the live weight already harvested, and the revenue still expected from the fish left. */
    revenueSoFar: number; harvestedKg: number; remainingRevenue: number | null;
    projectedTotalCost: number | null; projectedCostPerKg: number | null;
    projectedRevenue: number | null; projectedProfit: number | null;
    priceUsedPerKg: number | null; totalCostSoFar: number | null;
  } | null;
  warnings: string[];
}

interface CheckPoint { day: number; weight: number; }

/** Straight-line plan from start weight to target over the batch's planned cycle (no hard-coded curve). */
function planWeightForDay(day: number, startG: number, targetG: number, cycleDays: number): number {
  const t = Math.max(0, Math.min(1, (day - 1) / Math.max(cycleDays - 1, 1)));
  return startG + t * (targetG - startG);
}

function fitSgrModel(points: CheckPoint[]): ((w: number) => number) | null {
  if (points.length < 3) return null;
  const xs: number[] = []; const ys: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]; const b = points[i + 1];
    const days = b.day - a.day;
    if (days <= 0 || a.weight <= 0 || b.weight <= 0) continue;
    xs.push(Math.log(Math.sqrt(a.weight * b.weight)));
    ys.push((100 * Math.log(b.weight / a.weight)) / days);
  }
  if (xs.length < 2) return null;
  const n = xs.length;
  const sx = xs.reduce((a, v) => a + v, 0); const sy = ys.reduce((a, v) => a + v, 0);
  const sxx = xs.reduce((a, v) => a + v * v, 0); const sxy = xs.reduce((a, v, i) => a + v * ys[i], 0);
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  return (w: number) => Math.max(0.05, intercept + slope * Math.log(Math.max(w, 1)));
}

function projectHarvestDay(startDay: number, startWeight: number, targetWeight: number, sgrFn: (w: number) => number, maxDays: number): number | null {
  let w = startWeight;
  for (let d = 0; d < maxDays; d++) {
    if (w >= targetWeight) return startDay + d;
    w = w * Math.exp(sgrFn(w) / 100);
  }
  return w >= targetWeight ? startDay + maxDays : null;
}

export async function getProjection(batchId: string, targetWeightOverrideG?: number): Promise<Projection> {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      pond: true, logs: { orderBy: { date: 'asc' } },
      checks: { orderBy: { dayNumber: 'asc' } }, onboarding: true,
      inputReceipts: { where: { itemType: 'FEED', isBackfill: true, unit: 'kg', voidedAt: null } },
      sales: { orderBy: { date: 'desc' }, take: 5, include: { lines: true } },
      costs: true, harvests: { include: { costs: true } },
      feedHolds: true,
    },
  });
  if (!batch) throw new Error('Batch not found');
  const farmId = (await prisma.pond.findUnique({ where: { id: batch.pondId }, select: { site: { select: { farmId: true } } } }))!.site.farmId;
  const settings = await getFeedSettings(farmId);
  const perf = await getBatchPerformance(batchId);
  const fcrTarget = fcrTargetFor(batch.stage, settings);
  const targetWeightG = targetWeightOverrideG ?? batch.targetWeightG
    ?? (batch.stage === 'NURSERY' ? settings.targetWeightNurseryG : settings.targetWeightGrowoutG);

  const currentDay = Math.max(1, daysBetween(batch.stockingDate, todayFarm()) + 1);

  const points: CheckPoint[] = [];
  if (batch.onboarding) points.push({ day: batch.onboarding.actualDayNumber, weight: batch.onboarding.actualMeanWeightG });
  for (const c of batch.checks) points.push({ day: c.dayNumber, weight: c.meanWeightG });
  points.sort((a, b) => a.day - b.day);
  const uniquePoints = points.filter((p, i, arr) => i === 0 || p.day !== arr[i - 1].day);

  const latest = uniquePoints[uniquePoints.length - 1];
  const currentWeightG = latest?.weight ?? batch.avgStartWeightG;
  const daysSinceLastCheck = latest ? currentDay - latest.day : currentDay;

  const priorDeaths = onboardingLoss(batch.fingerlingsStocked, batch.onboarding);
  const dailyDeaths = batch.logs.reduce((a, l) => a + l.deaths, 0);
  const harvestDeaths = batch.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);
  const harvestedFish = batch.harvests.reduce((a, h) => a + h.fishCount, 0);
  // One headcount everywhere: the same baseline the feed plan, alerts and transfers use.
  const baseline = await getBatchBaseline(batchId);
  const currentSurvivors = baseline?.survivors ?? computeSurvivors({
    stocked: batch.fingerlingsStocked, transferredOut: batch.fishTransferredOut,
    deathsRecorded: priorDeaths + dailyDeaths, harvestedFish, harvestMortality: harvestDeaths,
  });
  const currentBiomassKg = (currentSurvivors * currentWeightG) / 1000;

  const fourteenDaysAgo = new Date(Date.now() - 14 * 86_400_000);
  const recentLogs = batch.logs.filter(l => l.date >= fourteenDaysAgo);
  const recentDeaths = recentLogs.reduce((a, l) => a + l.deaths, 0);
  const recentDays = Math.max(new Set(recentLogs.map(l => l.date.toISOString().slice(0, 10))).size, 1);
  const recentMortalityRate = currentSurvivors > 0 ? recentDeaths / recentDays / currentSurvivors : 0;

  const measuredFcr = perf?.sinceBaseline && perf.sinceBaseline.quality === 'OK' ? perf.sinceBaseline.fcr : null;
  const currentFcr = measuredFcr;

  const lastCheckRecent = daysSinceLastCheck <= 10;
  const hasSpike = batch.logs.some(l => l.date >= new Date(Date.now() - 7 * 86_400_000)
    && l.deaths > Math.max(currentSurvivors * 0.01, 5));

  let confidence: Confidence = 'INSUFFICIENT';
  if (uniquePoints.length >= 4 && lastCheckRecent && batch.logs.length >= 20 && !hasSpike) confidence = 'HIGH';
  else if (uniquePoints.length >= 3 && daysSinceLastCheck <= 14 && batch.logs.length >= 10) confidence = 'MEDIUM';
  else if (uniquePoints.length >= 2 && daysSinceLastCheck <= 21 && batch.logs.length >= 5) confidence = 'LOW';

  // A feed hold / stress period pauses growth, so a trend fitted through it is less trustworthy.
  const sevenDaysAgoMs = Date.now() - 7 * 86_400_000;
  const holdNow = holdState(batch.feedHolds, new Date());
  const holdRecent = batch.feedHolds.some(h => !h.endedOn || h.endedOn.getTime() >= sevenDaysAgoMs);
  const shortfallDays = new Set(batch.logs
    .filter(l => l.date.getTime() >= sevenDaysAgoMs && l.feedStatus !== 'NORMAL')
    .map(l => l.date.toISOString().slice(0, 10))).size;
  const feedDisrupted = holdNow.state !== 'NONE' || holdRecent || shortfallDays >= 2;
  if (feedDisrupted) confidence = confidence === 'HIGH' ? 'MEDIUM' : confidence === 'MEDIUM' ? 'LOW' : confidence;

  const rangeFactor = confidence === 'HIGH' ? 0.05 : confidence === 'MEDIUM' ? 0.10 : 0.25;
  const warnings: string[] = [];
  if (holdNow.state === 'HOLD') {
    warnings.push(`Feed hold${holdNow.reason ? ` (${REASON_LABEL[holdNow.reason as FeedReason] ?? holdNow.reason})` : ''}. Harvest date may move later.`);
  } else if (holdNow.state === 'RAMP') {
    warnings.push('Ramp-up after hold. Harvest date may move later.');
  } else if (feedDisrupted) {
    warnings.push('Recent feed cut may understate growth. Re-weigh after normal feeding.');
  }
  if (confidence === 'INSUFFICIENT') warnings.push('Needs 2+ growth checks.');
  if (daysSinceLastCheck > 14 && uniquePoints.length >= 2) warnings.push(`Last weigh-in ${daysSinceLastCheck}d ago. Weigh again.`);
  if (hasSpike) warnings.push('Mortality spike in last 7 days. Confidence lowered.');
  if (currentFcr && currentFcr > fcrTarget * settings.fcrAlertMultiplier) warnings.push(`FCR ${currentFcr.toFixed(2)} is above target ${fcrTarget.toFixed(2)}.`);

  let predictSgr: ((w: number) => number) | null = fitSgrModel(uniquePoints);
  if (!predictSgr && uniquePoints.length >= 2) {
    const a = uniquePoints[uniquePoints.length - 2];
    const b = uniquePoints[uniquePoints.length - 1];
    const days = b.day - a.day;
    if (days > 0) {
      const lastSgr = (100 * Math.log(b.weight / a.weight)) / days;
      predictSgr = (w: number) => Math.max(0.05, lastSgr * Math.pow(b.weight / Math.max(w, 1), 0.15));
    }
  }

  let harvest: Projection['harvest'] = null;
  if (predictSgr && latest) {
    const daysToTarget = projectHarvestDay(latest.day, latest.weight, targetWeightG, predictSgr, 200);
    if (daysToTarget != null) {
      const daysFromNow = Math.max(0, daysToTarget - currentDay);
      let surv = currentSurvivors;
      for (let d = 0; d < daysFromNow; d++) surv = surv * (1 - recentMortalityRate);
      const projectedHarvestWeightG = Math.max(targetWeightG, currentWeightG);
      const finalBiomassKg = (surv * projectedHarvestWeightG) / 1000;
      const fcrBase = currentFcr && currentFcr >= 0.8 ? currentFcr : fcrTarget;
      const survivalPct = (surv / batch.fingerlingsStocked) * 100;

      harvest = {
        targetWeightG: projectedHarvestWeightG,
        projectedDate: new Date(Date.now() + daysFromNow * 86_400_000),
        daysFromNow,
        weightAtHarvest: {
          point: Math.round(projectedHarvestWeightG),
          low: Math.round(projectedHarvestWeightG * (1 - rangeFactor)),
          high: Math.round(projectedHarvestWeightG * (1 + rangeFactor)),
        },
        finalSurvivalPct: {
          point: Math.round(survivalPct * 10) / 10,
          low: Math.max(0, Math.round((survivalPct - 2) * 10) / 10),
          high: Math.min(100, Math.round((survivalPct + 2) * 10) / 10),
        },
        finalFcr: {
          point: Math.round(fcrBase * 100) / 100,
          low: Math.round(fcrBase * (1 - rangeFactor) * 100) / 100,
          high: Math.round(fcrBase * (1 + rangeFactor) * 100) / 100,
        },
        finalBiomassKg: {
          point: Math.round(finalBiomassKg * 10) / 10,
          low: Math.round(finalBiomassKg * (1 - rangeFactor) * 10) / 10,
          high: Math.round(finalBiomassKg * (1 + rangeFactor) * 10) / 10,
        },
        onTrackVsPlan: Math.round(currentWeightG - planWeightForDay(currentDay, batch.avgStartWeightG, targetWeightG, batch.targetCycleDays)),
        fcrBasis: currentFcr && currentFcr >= 0.8 ? 'MEASURED' : 'TARGET', fcrTarget,
      };
    }
  }

  // Use the batch's own feed product; fall back to any farm product only for legacy batches without one.
  const feedProduct = (batch.feedProductId
    ? await prisma.feedProduct.findUnique({ where: { id: batch.feedProductId } })
    : null)
    ?? await prisma.feedProduct.findFirst({
      where: { farm: { sites: { some: { ponds: { some: { id: batch.pondId } } } } } },
    });
  const currentStockKg = feedProduct?.stockKg ?? null;

  let feed: Projection['feed'] = null;
  if (harvest) {
    const gainNeeded = Math.max(0, harvest.finalBiomassKg.point - currentBiomassKg);
    const kgRequired = gainNeeded * harvest.finalFcr.point;
    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);
    const recentFeedLogs = batch.logs.filter(l => l.date >= sevenDaysAgo && l.feedActualKg != null);
    const recentFeedDays = new Set(recentFeedLogs.map(l => l.date.toISOString().slice(0, 10))).size;
    // Stock forecasts should use NORMAL feeding days: hold days (and ramp-ups) would understate what we will use.
    const fourteenDaysAgo2 = new Date(Date.now() - 14 * 86_400_000);
    const normalLogs = batch.logs.filter(l => l.date >= fourteenDaysAgo2 && l.feedActualKg != null && l.feedStatus === 'NORMAL' && (l.feedPlanKg ?? 1) > 0);
    const normalDays = new Set(normalLogs.map(l => l.date.toISOString().slice(0, 10))).size;
    const dailyConsumption = normalDays >= 3
      ? normalLogs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0) / normalDays
      : recentFeedDays > 0
        ? recentFeedLogs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0) / recentFeedDays : null;

    let daysOfStockRemaining: number | null = null;
    let reorderBy: Date | null = null;
    if (currentStockKg != null && dailyConsumption && dailyConsumption > 0) {
      daysOfStockRemaining = Math.floor(currentStockKg / dailyConsumption);
      reorderBy = new Date(Date.now() + Math.max(0, daysOfStockRemaining - 7) * 86_400_000);
    }

    feed = {
      kgRequiredToHarvest: {
        point: Math.round(kgRequired),
        low: Math.round(gainNeeded * harvest.finalFcr.low),
        high: Math.round(gainNeeded * harvest.finalFcr.high),
      },
      daysOfStockRemaining, reorderBy, currentStockKg,
      scenarios: settings.fcrScenarios.map(f => {
        const kg = Math.round(gainNeeded * f);
        const cost = feedProduct?.costPerKg != null ? Math.round(kg * feedProduct.costPerKg) : null;
        return { fcr: f, kgRequired: kg, feedCost: cost,
          costPerKg: cost != null && harvest!.finalBiomassKg.point > 0 ? Math.round(cost / harvest!.finalBiomassKg.point) : null };
      }),
    };
  }

  let finance: Projection['finance'] = null;
  if (harvest && feed) {
    // Same engine as closeout and the batch page, so projected and final costs reconcile.
    const totalCostSoFar = (await getBatchCost(batchId)).total;
    
    const feedUnitPrice = feedProduct?.costPerKg ?? 0;
    // Latest sale priced by weight. A juvenile sale is priced per fish, so it says nothing about the price of a kilogram of grow-out fish.
    const lastKgSale = batch.sales.find(s => pricePerKgOfSale(s.lines) !== null);
    const priceUsedPerKg = lastKgSale ? pricePerKgOfSale(lastKgSale.lines) : null;
    // Money and weight from earlier partial harvests count too: cost so far covers the whole batch.
    const soldAgg = await prisma.sale.aggregate({ where: { batchId, status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] } }, _sum: { totalAmount: true } });
    const revenueSoFar = (soldAgg._sum.totalAmount ?? 0) + (batch.onboarding?.priorRevenue ?? 0);
    const harvestedKg = batch.harvests.reduce((a, h) => a + h.liveWeightKg, 0);
    const pf = projectFinance({
      totalCostSoFar, remainingFeedCost: feed.kgRequiredToHarvest.point * feedUnitPrice, revenueSoFar, harvestedKg,
      remainingBiomassKg: harvest.finalBiomassKg.point, pricePerKg: priceUsedPerKg,
    });

    finance = {
      revenueSoFar: pf.revenueSoFar, harvestedKg: pf.harvestedKg, remainingRevenue: pf.remainingRevenue,
      totalCostSoFar, projectedTotalCost: pf.projectedTotalCost, projectedCostPerKg: pf.projectedCostPerKg,
      projectedRevenue: pf.projectedRevenue, projectedProfit: pf.projectedProfit, priceUsedPerKg,
    };
  }

  return {
    confidence,
    inputs: {
      checksUsed: uniquePoints.length, logsUsed: batch.logs.length, daysSinceLastCheck,
      currentDay, currentWeightG, currentSurvivors, currentBiomassKg, currentFcr,
      currentFeedStockKg: currentStockKg, recentMortalityRate,
    },
    harvest, feed, finance, warnings,
  };
}
