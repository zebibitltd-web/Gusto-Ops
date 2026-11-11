import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg } from '@/lib/automation/feed';

export interface GrowthInput {
  batchId: string; dayNumber: number; weights: number[]; deathsToDate: number;
}

export async function submitGrowth(input: GrowthInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (input.weights.length < 10) {
    throw Object.assign(new Error('Growth checks require at least 10 weights. Aim for 20.'), { status: 400 });
  }

  const mean = input.weights.reduce((a, b) => a + b, 0) / input.weights.length;
  const sd = Math.sqrt(input.weights.reduce((a, b) => a + (b - mean) ** 2, 0) / input.weights.length);

  const check = await prisma.growthCheck.upsert({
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

  const prev = await prisma.growthCheck.findFirst({
    where: { batchId: input.batchId, dayNumber: { lt: input.dayNumber } },
    orderBy: { dayNumber: 'desc' },
  });
  const intervalSgr = prev ? sgr(prev.meanWeightG, mean, input.dayNumber - prev.dayNumber) : null;
  const survivors = Math.max(batch.fingerlingsStocked - input.deathsToDate, 0);
  const feed = await prisma.dailyLog.aggregate({
    where: { batchId: input.batchId }, _sum: { feedActualKg: true },
  });
  const gainKg = biomassKg(survivors, mean) - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const cumFcr = gainKg > 0 ? fcr(feed._sum.feedActualKg ?? 0, gainKg) : null;
  const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day: input.dayNumber });

  await audit('GrowthCheck', check.id, 'upsert', userId, null, check);
  return { id: check.id, mean, sd, intervalSgr, cumFcr, recommendedDailyKg: rec.kg };
}
