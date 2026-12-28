import { buildCohortCode } from '@/lib/cohort-code';
import { onboardingLoss } from '@/lib/automation/survivors';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { generateBatchTasks } from './task.service';
import { pondDisplayStatus } from '@/lib/pond-status';

export async function createBatch(
  input: {
    pondId: string; stockingDate: string; fingerlingsStocked: number;
    avgStartWeightG: number; feedProductId: string; parentBatchId?: string;
    forceOverrideResting?: boolean;
    /** Why the resting period is being bypassed (required with forceOverrideResting; written to the audit log). */
    restingOverrideReason?: string;
    /** NURSERY (fry/fingerlings) or GROW_OUT. Inferred from the start weight when omitted. */
    stage?: 'NURSERY' | 'GROW_OUT'; targetWeightG?: number; targetCycleDays?: number;
    /** Where the fish came from: hatchery lot, hatch date (YYYY-MM-DD), supplier and price paid per fish. */
    lotId?: string; hatchDate?: string; supplierName?: string; purchasePricePerFish?: number;
  },
  userId: string,
  siteIds: string[],
) {
  const pond = await prisma.pond.findUnique({ where: { id: input.pondId } });
  if (!pond) throw Object.assign(new Error('Pond not found'), { status: 404 });
  if (!siteIds.includes(pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  // A pond is resting only while its resting period has not ended (a stored RESTING status alone is not enough).
  const resting = pondDisplayStatus(pond, 0) === 'RESTING';
  const overrideReason = (input.restingOverrideReason ?? '').trim();
  if (resting && !input.forceOverrideResting) {
    const until = pond.restingUntil ? pond.restingUntil.toISOString().slice(0, 10) : '';
    throw Object.assign(new Error(`Pond is resting${until ? ` until ${until}` : ''}. Stocking now needs an override.`), { status: 409 });
  }
  if (resting && overrideReason.length < 5) {
    throw Object.assign(new Error('Give a reason (at least 5 characters) for stocking before the resting period ends.'), { status: 400 });
  }

  const feed = await prisma.feedProduct.findUnique({ where: { id: input.feedProductId } });
  if (!feed) throw Object.assign(new Error('Feed product not found'), { status: 404 });

  const daysSinceStocking = daysBetween(new Date(input.stockingDate), todayFarm());
  const stage = input.stage ?? (input.avgStartWeightG < 25 ? 'NURSERY' : 'GROW_OUT');

  const batch = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${pond.id} FOR UPDATE`;
    const active = await tx.batch.findFirst({ where: { pondId: pond.id, status: { in: ['ACTIVE', 'HARVESTING'] } } });
    if (active) throw Object.assign(new Error('Pond already has an active batch.'), { status: 409 });

    // GENERATE COHORT CODE
    // Dated by the stocking date (not the day it was typed in) and unique: a second batch in the same pond on the same day gets -2.
    const baseCode = `C-${new Date(input.stockingDate).toISOString().slice(2, 10).replace(/-/g, '')}-${pond.code}`;
    const taken = await tx.batch.findMany({ where: { cohortCode: { startsWith: baseCode } }, select: { cohortCode: true } });
    const cohortCode = buildCohortCode(new Date(input.stockingDate), pond.code, taken.map(t => t.cohortCode));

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
        lotId: input.lotId || null,
        hatchDate: input.hatchDate ? new Date(`${input.hatchDate}T00:00:00.000Z`) : null,
        supplierName: input.supplierName || null,
        purchasePricePerFish: input.purchasePricePerFish ?? null,
      },
    });

    await tx.pond.update({ where: { id: pond.id }, data: { status: 'ACTIVE', restingUntil: null } });
    await audit('Batch', b.id, 'create', userId, null, b, undefined, tx);
    if (resting) await audit('Pond', pond.id, 'resting_override_stocking', userId, { restingUntil: pond.restingUntil }, { batchId: b.id, reason: overrideReason }, undefined, tx);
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

  const dayNumber = daysBetween(batch.stockingDate, todayFarm()) + 1;
  if (dayNumber <= 7) throw Object.assign(new Error('Batch is too recent to need onboarding.'), { status: 400 });
  if (input.meanWeightG <= 0 || input.survivors <= 0) throw Object.assign(new Error('Invalid baseline'), { status: 400 });
  if (input.meanWeightG > 5000) throw Object.assign(new Error('Average weight looks wrong (over 5 kg per fish).'), { status: 400 });
  const stockedLeft = batch.fingerlingsStocked - batch.fishTransferredOut;
  if (input.survivors > stockedLeft) throw Object.assign(new Error(`Survivors (${input.survivors.toLocaleString('en-US')}) cannot be more than the fish stocked (${stockedLeft.toLocaleString('en-US')}).`), { status: 400 });
  if ((input.priorDeaths ?? 0) > batch.fingerlingsStocked) throw Object.assign(new Error('Prior deaths cannot be more than the fish stocked.'), { status: 400 });

  return prisma.$transaction(async (tx) => {
    await tx.batchOnboarding.create({
      data: {
        batchId: batch.id, actualDayNumber: dayNumber,
        actualMeanWeightG: input.meanWeightG, actualSurvivors: input.survivors,
        priorFeedKg: input.priorFeedKg ?? 0, priorDeaths: input.priorDeaths ?? 0,
        priorRevenue: input.priorRevenue ?? 0, notes: input.notes ?? null, onboardedById: userId,
      },
    });
    const lostBefore = onboardingLoss(batch.fingerlingsStocked, { actualSurvivors: input.survivors, priorDeaths: input.priorDeaths ?? 0 });
    await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: batch.id, dayNumber } },
      create: { batchId: batch.id, dayNumber, sampleSize: 1, meanWeightG: input.meanWeightG, deathsToDate: lostBefore, checkedById: userId, individualWeights: [input.meanWeightG] },
      update: { meanWeightG: input.meanWeightG, deathsToDate: lostBefore },
    });
    await audit('BatchOnboarding', batch.id, 'create', userId, null, { dayNumber, ...input }, undefined, tx);
    return { batchId: batch.id, dayNumber };
  });
}
