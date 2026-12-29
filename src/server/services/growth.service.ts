import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { scheduleInForce, holdState } from '@/lib/automation/feed-plan';
import { getBatchFeedState } from './batch-state.service';
import { getBatchPerformance } from './performance.service';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { dateOfBatchDay, onboardingLoss } from '@/lib/automation/survivors';
import { appError } from '@/lib/api-error';
import { settleWeighTasks } from '@/lib/automation/weigh-task';
import { summarizeWeights, summarizeBulk, plausibilityWarnings, sgrMarginPctPerDay, tCritical95, type WeighSummary } from '@/lib/automation/weigh-stats';

export interface GrowthInput {
  batchId: string; dayNumber: number; deathsToDate: number;
  /** Individually weighed fish (at least 10). */
  weights?: number[];
  /** Bulk weigh for small (nursery) fish: how many fish were weighed together and their total weight in grams. */
  bulk?: { count: number; totalG: number };
  /** Several counted scoops weighed together. Two or more give a real precision estimate. */
  bulkSamples?: { count: number; totalG: number }[];
  /** The person has seen the warnings (outliers, implausible change) and wants to save anyway. */
  confirm?: boolean;
}

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

export async function submitGrowth(input: GrowthInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw fail(404, 'Batch not found');
  if (!siteIds.includes(batch.pond.siteId)) throw fail(403, 'Forbidden');
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw fail(409, 'This batch is closed and no longer accepts new records.');

  const today = daysBetween(batch.stockingDate, todayFarm()) + 1;
  if (input.dayNumber > today) throw fail(400, `Day ${input.dayNumber} is in the future. This batch is on day ${today}.`);

  let summary: WeighSummary, weights: number[];
  const scoops = input.bulkSamples ?? (input.bulk ? [input.bulk] : null);
  if (scoops) {
    if (scoops.some(x => x.count < 20)) throw fail(400, 'Weigh at least 20 fish in each bulk sample.');
    if (scoops.some(x => !(x.totalG > 0))) throw fail(400, 'Enter the total weight of each sample.');
    summary = summarizeBulk(scoops)!; weights = [];
  } else {
    const w = input.weights ?? [];
    if (w.length < 10) throw fail(400, 'Require at least 10 weights (or use a bulk weigh for small fish)');
    summary = summarizeWeights(w)!; weights = w;
  }
  const mean = summary.meanG, sd = summary.sdG, sampleSize = summary.n;

  // Soft checks: things that are usually typing slips or a bad sample. The person can confirm and save anyway.
  const prior = await prisma.growthCheck.findFirst({
    where: { batchId: input.batchId, dayNumber: { lt: input.dayNumber } }, orderBy: { dayNumber: 'desc' },
    select: { dayNumber: true, meanWeightG: true, sdG: true, sampleSize: true, deathsToDate: true },
  });
  const warnings = plausibilityWarnings({
    meanG: mean, deathsToDate: input.deathsToDate, stage: batch.stage,
    last: prior ? { meanG: prior.meanWeightG, days: input.dayNumber - prior.dayNumber, deathsToDate: prior.deathsToDate } : undefined,
  });
  if (summary.outliers.length) {
    const shown = scoops ? summary.outliers.map(i => `sample ${i + 1}`) : summary.outliers.slice(0, 5).map(i => `${weights[i]} g`);
    warnings.push(`Unusual ${scoops ? 'samples' : 'weights'}: ${shown.join(', ')}. Check for typing slips.`);
  }
  if (warnings.length && !input.confirm) throw appError(409, 'WEIGHT_CHECK', warnings.join(' '));

  // Deaths to date can never be lower than what the daily logs (and onboarding) already record: leaving the field at 0
  // would otherwise bring every earlier death back to life in the survivor count.
  const [loggedDeaths, onboardRow] = await Promise.all([
    prisma.dailyLog.aggregate({ where: { batchId: input.batchId, date: { lte: dateOfBatchDay(batch.stockingDate, input.dayNumber) } }, _sum: { deaths: true } }),
    prisma.batchOnboarding.findUnique({ where: { batchId: input.batchId }, select: { priorDeaths: true, actualSurvivors: true, actualDayNumber: true } }),
  ]);
  const deathsFloor = (loggedDeaths._sum.deaths ?? 0) + (onboardRow && input.dayNumber >= onboardRow.actualDayNumber ? onboardingLoss(batch.fingerlingsStocked, onboardRow) : 0);
  const deathsToDate = Math.max(input.deathsToDate, deathsFloor);
  const deathsAdjusted = deathsToDate > input.deathsToDate ? deathsToDate : null;

  const check = await prisma.$transaction(async (tx) => {
    const c = await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: input.batchId, dayNumber: input.dayNumber } },
      create: {
        batchId: input.batchId, dayNumber: input.dayNumber, sampleSize, meanWeightG: mean, sdG: sd,
        individualWeights: weights, deathsToDate, checkedById: userId,
      },
      update: { sampleSize, meanWeightG: mean, sdG: sd, individualWeights: weights, deathsToDate, checkedById: userId },
    });

    // A weigh task is only done when weights are recorded: completing it here ties the two together.
    const open = await tx.task.findMany({
      where: { batchId: input.batchId, type: 'WEIGH', status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } },
      select: { id: true, title: true, notes: true },
    });
    const { completed, superseded } = settleWeighTasks(open, input.dayNumber);
    const note = (t: { notes: string | null }, text: string) => `${t.notes ? t.notes + ' | ' : ''}${text}`;
    for (const t of completed) {
      await tx.task.update({
        where: { id: t.id },
        data: { status: 'COMPLETED', completedAt: new Date(), completedById: userId, notes: note(t, `Completed by the growth check for day ${input.dayNumber}`) },
      });
    }
    // A weigh-in that came well after the due day closes the overdue task, but is not recorded as done on time.
    for (const t of superseded) {
      await tx.task.update({
        where: { id: t.id },
        data: { status: 'SKIPPED', completedAt: new Date(), completedById: userId, notes: note(t, `Late: closed by the growth check on day ${input.dayNumber}`) },
      });
    }

    // Typical pellet-size reminders are for grow-out fish; nursery pellets follow the small-fish band.
    if (batch.stage !== 'NURSERY') {
      const pelletSwitches = [
        { weight: 100, title: 'Switch to 4mm Pellets', desc: 'Fish have hit 100g. Time to increase pellet size to 4mm.' },
        { weight: 250, title: 'Switch to 6mm Pellets', desc: 'Fish have hit 250g. Time to increase pellet size to 6mm.' },
        { weight: 500, title: 'Switch to 9mm Pellets', desc: 'Fish have hit 500g. Time to increase pellet size to 9mm.' },
      ];
      for (const ps of pelletSwitches) {
        if (mean >= ps.weight) {
          const exists = await tx.task.findFirst({ where: { batchId: input.batchId, title: ps.title } });
          if (!exists) {
            await tx.task.create({
              data: {
                siteId: batch.pond.siteId, pondId: batch.pondId, batchId: input.batchId,
                title: ps.title, description: ps.desc, type: 'CUSTOM', dueAt: new Date(),
                status: 'PENDING', createdById: userId,
              },
            });
          }
        }
      }
    }
    await audit('GrowthCheck', c.id, input.confirm && warnings.length ? 'upsert_confirmed_warnings' : 'upsert', userId, null, { ...c, warnings }, undefined, tx);
    return c;
  });

  // One consistent definition of SGR/FCR (measured weigh-ins, baseline-aware) and the ration for the new weight.
  const [state, perf, schedRows, holdRows] = await Promise.all([
    getBatchFeedState(input.batchId),
    getBatchPerformance(input.batchId),
    prisma.feedSchedule.findMany({ where: { batchId: input.batchId } }),
    prisma.feedHold.findMany({ where: { batchId: input.batchId } }),
  ]);
  const now = new Date();
  const recommendedDailyKg = Math.round(state.ration.targetDailyKg * (scheduleInForce(schedRows, now).rationPct / 100) * holdState(holdRows, now).multiplier * 100) / 100;


  // Uncertainty of the growth rate since the previous weigh-in.
  let sgrMarginPct: number | null = null;
  if (prior) {
    const df = Math.max((scoops ? scoops.length : summary.n) - 1, 1);
    const seNow = summary.marginG / tCritical95(df);
    const priorSe = prior.sdG && prior.sampleSize > 1 ? prior.sdG / Math.sqrt(prior.sampleSize) : 0;
    if (seNow > 0 || priorSe > 0) {
      sgrMarginPct = sgrMarginPctPerDay({ meanG: prior.meanWeightG, seG: priorSe }, { meanG: mean, seG: seNow }, input.dayNumber - prior.dayNumber, df);
    }
  }
  return {
    id: check.id, mean, sd, sgrMarginPct, deathsAdjusted,
    precision: { n: summary.n, cvPct: summary.cvPct, marginPct: summary.marginPct, rating: summary.rating, moreFishFor5Pct: summary.moreFishFor5Pct },
    intervalSgr: perf?.lastInterval?.sgr ?? null,
    cumFcr: perf?.sinceBaseline?.fcr ?? null,
    intervalFcr: perf?.lastInterval?.fcr ?? null,
    fcrNote: perf?.note ?? null,
    recommendedDailyKg, referenceDailyKg: state.ration.referenceDailyKg, band: state.band,
  };
}
