import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg } from '@/lib/automation/feed';
import { computeSurvivors } from '@/lib/automation/survivors';
import { scheduleInForce, holdState } from '@/lib/automation/feed-plan';

export interface GrowthInput {
  batchId: string; dayNumber: number; weights: number[]; deathsToDate: number;
}

export async function submitGrowth(input: GrowthInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw Object.assign(new Error('This batch is closed and no longer accepts new records.'), { status: 409 });
  if (input.weights.length < 10) throw Object.assign(new Error('Require at least 10 weights'), { status: 400 });

  const mean = input.weights.reduce((a, b) => a + b, 0) / input.weights.length;
  const sd = Math.sqrt(input.weights.reduce((a, b) => a + (b - mean) ** 2, 0) / input.weights.length);

  const check = await prisma.$transaction(async (tx) => {
    const c = await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: input.batchId, dayNumber: input.dayNumber } },
      create: {
        batchId: input.batchId, dayNumber: input.dayNumber, sampleSize: input.weights.length,
        meanWeightG: mean, sdG: sd, individualWeights: input.weights,
        deathsToDate: input.deathsToDate, checkedById: userId,
      },
      update: {
        sampleSize: input.weights.length, meanWeightG: mean, sdG: sd,
        individualWeights: input.weights, deathsToDate: input.deathsToDate, checkedById: userId,
      },
    });

    const pelletSwitches = [
      { weight: 100, title: 'Switch to 4mm Pellets', desc: 'Fish have hit 100g. Time to increase pellet size to 4mm.' },
      { weight: 250, title: 'Switch to 6mm Pellets', desc: 'Fish have hit 250g. Time to increase pellet size to 6mm.' },
      { weight: 500, title: 'Switch to 9mm Pellets', desc: 'Fish have hit 500g. Time to increase pellet size to 9mm.' },
    ];

    for (const ps of pelletSwitches) {
      if (mean >= ps.weight) {
        const exists = await tx.task.findFirst({
          where: { batchId: input.batchId, title: ps.title },
        });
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
    return c;
  });

  const prev = await prisma.growthCheck.findFirst({
    where: { batchId: input.batchId, dayNumber: { lt: input.dayNumber } },
    orderBy: { dayNumber: 'desc' },
  });
  const intervalSgr = prev ? sgr(prev.meanWeightG, mean, input.dayNumber - prev.dayNumber) : null;
  const harvested = await prisma.harvestEvent.aggregate({ where: { batchId: input.batchId }, _sum: { fishCount: true, harvestMortalityCount: true } });
  const survivors = computeSurvivors({
    stocked: batch.fingerlingsStocked, transferredOut: batch.fishTransferredOut, deathsRecorded: input.deathsToDate,
    harvestedFish: harvested._sum.fishCount ?? 0, harvestMortality: harvested._sum.harvestMortalityCount ?? 0,
  });
  const feed = await prisma.dailyLog.aggregate({ where: { batchId: input.batchId }, _sum: { feedActualKg: true } });
  const gainKg = biomassKg(survivors, mean) - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const cumFcr = gainKg > 0 ? fcr(feed._sum.feedActualKg ?? 0, gainKg) : null;
  const baseRec = recommendedFeedKg({ survivors, meanWeightG: mean, day: input.dayNumber });
  // Respect the batch's feeding schedule (ration %) and any active hold/ramp, like the dashboard and log form.
  const [schedRows, holdRows] = await Promise.all([
    prisma.feedSchedule.findMany({ where: { batchId: input.batchId } }),
    prisma.feedHold.findMany({ where: { batchId: input.batchId } }),
  ]);
  const rec = { ...baseRec, kg: Math.round(baseRec.kg * (scheduleInForce(schedRows, new Date()).rationPct / 100) * holdState(holdRows, new Date()).multiplier * 100) / 100 };

  await audit('GrowthCheck', check.id, 'upsert', userId, null, check);
  return { id: check.id, mean, sd, intervalSgr, cumFcr, recommendedDailyKg: rec.kg };
}
