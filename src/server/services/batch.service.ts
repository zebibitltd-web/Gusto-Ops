import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { daysBetween, todayUTC } from '@/lib/utils/date';
import { generateBatchTasks } from './task.service';

export async function createBatch(
  input: {
    pondId: string; stockingDate: string; fingerlingsStocked: number;
    avgStartWeightG: number; feedProductId: string; parentBatchId?: string;
    forceOverrideResting?: boolean;
    /** NURSERY (fry/fingerlings) or GROW_OUT. Inferred from the start weight when omitted. */
    stage?: 'NURSERY' | 'GROW_OUT'; targetWeightG?: number; targetCycleDays?: number;
  },
  userId: string,
  siteIds: string[],
) {
  const pond = await prisma.pond.findUnique({ where: { id: input.pondId } });
  if (!pond) throw Object.assign(new Error('Pond not found'), { status: 404 });
  if (!siteIds.includes(pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  if (pond.status === 'RESTING' && !input.forceOverrideResting) {
    throw Object.assign(new Error('Pond is currently resting. Override required.'), { status: 409 });
  }

  const feed = await prisma.feedProduct.findUnique({ where: { id: input.feedProductId } });
  if (!feed) throw Object.assign(new Error('Feed product not found'), { status: 404 });

  const daysSinceStocking = daysBetween(new Date(input.stockingDate), todayUTC());
  const stage = input.stage ?? (input.avgStartWeightG < 25 ? 'NURSERY' : 'GROW_OUT');

  const batch = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${pond.id} FOR UPDATE`;
    const active = await tx.batch.findFirst({ where: { pondId: pond.id, status: { in: ['ACTIVE', 'HARVESTING'] } } });
    if (active) throw Object.assign(new Error('Pond already has an active batch.'), { status: 409 });

    // GENERATE COHORT CODE
    const cohortCode = `C-${new Date().toISOString().slice(2,10).replace(/-/g,'')}-${pond.code}`;

    const b = await tx.batch.create({
      data: {
        pondId: input.pondId, stockingDate: new Date(input.stockingDate),
        fingerlingsStocked: input.fingerlingsStocked,
        avgStartWeightG: input.avgStartWeightG,
        feedProductId: input.feedProductId,
        feedBrand: feed.brand, proteinPct: feed.proteinPct,
        parentBatchId: input.parentBatchId ?? null,
        stage, targetWeightG: input.targetWeightG ?? null,
        ...(input.targetCycleDays ? { targetCycleDays: input.targetCycleDays } : stage === 'NURSERY' ? { targetCycleDays: 42 } : {}),
        cohortCode,
      },
    });

    await tx.pond.update({ where: { id: pond.id }, data: { status: 'ACTIVE', restingUntil: null } });
    await audit('Batch', b.id, 'create', userId, null, b, undefined, tx);
    return b;
  });

  await generateBatchTasks(batch.id).catch(() => 0);
  return batch;
}

export async function onboardBatch(
  input: {
    batchId: string; meanWeightG: number; survivors: number;
    priorFeedKg?: number; priorDeaths?: number; priorRevenue?: number; notes?: string;
  },
  userId: string,
  siteIds: string[],
) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true, onboarding: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.onboarding) throw Object.assign(new Error('Batch already onboarded'), { status: 409 });

  const existingFeedReceipts = await prisma.inputReceipt.count({ where: { batchId: input.batchId, itemType: 'FEED', isBackfill: true, voidedAt: null } });
  if (existingFeedReceipts > 0 && (input.priorFeedKg ?? 0) > 0) {
    throw Object.assign(new Error(`This batch has ${existingFeedReceipts} backfilled feed receipt(s). Leave priorFeedKg at 0.`), { status: 409 });
  }

  const dayNumber = daysBetween(batch.stockingDate, todayUTC()) + 1;
  if (dayNumber <= 7) throw Object.assign(new Error('Batch is too recent to need onboarding.'), { status: 400 });
  if (input.meanWeightG <= 0 || input.survivors <= 0) throw Object.assign(new Error('Invalid baseline'), { status: 400 });

  return prisma.$transaction(async (tx) => {
    await tx.batchOnboarding.create({
      data: {
        batchId: batch.id, actualDayNumber: dayNumber,
        actualMeanWeightG: input.meanWeightG, actualSurvivors: input.survivors,
        priorFeedKg: input.priorFeedKg ?? 0, priorDeaths: input.priorDeaths ?? 0,
        priorRevenue: input.priorRevenue ?? 0, notes: input.notes ?? null, onboardedById: userId,
      },
    });
    await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: batch.id, dayNumber } },
      create: { batchId: batch.id, dayNumber, sampleSize: 20, meanWeightG: input.meanWeightG, deathsToDate: input.priorDeaths ?? 0, checkedById: userId, individualWeights: [input.meanWeightG] },
      update: { meanWeightG: input.meanWeightG, deathsToDate: input.priorDeaths ?? 0 },
    });
    await audit('BatchOnboarding', batch.id, 'create', userId, null, { dayNumber, ...input }, undefined, tx);
    return { batchId: batch.id, dayNumber };
  });
}
