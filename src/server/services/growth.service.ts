import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { scheduleInForce, holdState } from '@/lib/automation/feed-plan';
import { getBatchFeedState } from './batch-state.service';
import { getBatchPerformance } from './performance.service';

export interface GrowthInput {
  batchId: string; dayNumber: number; deathsToDate: number;
  /** Individually weighed fish (at least 10). */
  weights?: number[];
  /** Bulk weigh for small (nursery) fish: how many fish were weighed together and their total weight in grams. */
  bulk?: { count: number; totalG: number };
}

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

export async function submitGrowth(input: GrowthInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw fail(404, 'Batch not found');
  if (!siteIds.includes(batch.pond.siteId)) throw fail(403, 'Forbidden');
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw fail(409, 'This batch is closed and no longer accepts new records.');

  let mean: number, sd: number, sampleSize: number, weights: number[];
  if (input.bulk) {
    if (input.bulk.count < 20) throw fail(400, 'Weigh at least 20 fish together for a bulk sample.');
    if (!(input.bulk.totalG > 0)) throw fail(400, 'Enter the total weight of the sample.');
    mean = input.bulk.totalG / input.bulk.count; sd = 0; sampleSize = input.bulk.count; weights = [];
  } else {
    const w = input.weights ?? [];
    if (w.length < 10) throw fail(400, 'Require at least 10 weights (or use a bulk weigh for small fish)');
    mean = w.reduce((a, b) => a + b, 0) / w.length;
    sd = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / w.length);
    sampleSize = w.length; weights = w;
  }

  const check = await prisma.$transaction(async (tx) => {
    const c = await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: input.batchId, dayNumber: input.dayNumber } },
      create: {
        batchId: input.batchId, dayNumber: input.dayNumber, sampleSize, meanWeightG: mean, sdG: sd,
        individualWeights: weights, deathsToDate: input.deathsToDate, checkedById: userId,
      },
      update: { sampleSize, meanWeightG: mean, sdG: sd, individualWeights: weights, deathsToDate: input.deathsToDate, checkedById: userId },
    });

    // A weigh task is only done when weights are recorded: completing it here ties the two together.
    const open = await tx.task.findMany({
      where: { batchId: input.batchId, type: 'WEIGH', status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } },
      select: { id: true, title: true, notes: true },
    });
    for (const t of open) {
      const m = /Day (\d+)/.exec(t.title);
      if (m && Math.abs(Number(m[1]) - input.dayNumber) <= 4) {
        await tx.task.update({
          where: { id: t.id },
          data: { status: 'COMPLETED', completedAt: new Date(), completedById: userId, notes: `${t.notes ? t.notes + ' | ' : ''}Completed by the growth check for day ${input.dayNumber}` },
        });
      }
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

  await audit('GrowthCheck', check.id, 'upsert', userId, null, check);
  return {
    id: check.id, mean, sd,
    intervalSgr: perf?.lastInterval?.sgr ?? null,
    cumFcr: perf?.sinceBaseline?.fcr ?? null,
    intervalFcr: perf?.lastInterval?.fcr ?? null,
    fcrNote: perf?.note ?? null,
    recommendedDailyKg, referenceDailyKg: state.ration.referenceDailyKg, band: state.band,
  };
}
