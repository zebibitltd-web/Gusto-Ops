'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { computeSurvivors, onboardingLoss } from '@/lib/automation/survivors';
import { getBatchCost } from '@/server/services/cost.service';
import { transferBasis, transferShareByRatio, costSplitRatio, type CostSplit } from '@/lib/finance/transfer-cost';
import { pondDisplayStatus } from '@/lib/pond-status';
import { getBatchFeedState } from '@/server/services/batch-state.service';
import { computeCloseOut } from '@/server/services/closeout.service';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { generateBatchTasks } from '@/server/services/task.service';
import { inheritLot } from '@/lib/automation/lot';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { getFeedSettings } from '@/server/services/feed-settings.service';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner() {
  const scope = await getSessionScope();
  if (!scope) return { error: 'unauthorized' as const };
  if (scope.role !== 'OWNER' && scope.role !== 'MANAGER') return { error: 'forbidden' as const };
  return { scope };
}

const schema = z.object({
  fromBatchId: z.string(),
  toPondId: z.string(),
  fishCount: z.number().int().positive(),
  avgWeightG: z.number().positive(),
  transferDate: z.string(),
  reason: z.string().max(500).optional(),
  /** Default: by weight for grow-out, by count for nursery (small fish of similar size). */
  costSplit: z.enum(['COUNT', 'BIOMASS']).optional(),
  /** The person has seen the weight warning and the number is right (e.g. graded fish). */
  confirmWeight: z.boolean().optional(),
  /** Required when the destination pond is still inside its resting period. */
  restingOverrideReason: z.string().trim().min(5).max(300).optional(),
});

export async function transferFish(input: unknown): Promise<ActionResult<{ newBatchId: string; sourceFishLeft: number; costMoved: number; sourceClosed: boolean }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const source = await prisma.batch.findUnique({
    where: { id: p.data.fromBatchId },
    include: { pond: { include: { site: true } }, onboarding: { select: { priorDeaths: true, actualSurvivors: true } }, children: { select: { id: true } } },
  });
  if (!source) return err('not_found', 'Source batch not found');
  if (!g.scope.siteIds.includes(source.pond.siteId)) return err('forbidden', 'Wrong site');
  // A batch that has had a partial harvest (status Harvesting) can still hand over the fish that remain.
  if (source.status !== 'ACTIVE' && source.status !== 'HARVESTING') return err('conflict', 'Source batch is not active');

  const dest = await prisma.pond.findUnique({
    where: { id: p.data.toPondId },
    include: { site: true, batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } } } },
  });
  if (!dest) return err('not_found', 'Destination pond not found');
  if (!g.scope.siteIds.includes(dest.siteId)) return err('forbidden', 'Destination site not in scope');
  if (dest.batches.length > 0) return err('conflict', 'Destination pond has an active batch');
  // Same rule as stocking: a pond inside its resting period needs a manager's reason, which is audited.
  const destResting = pondDisplayStatus(dest, 0) === 'RESTING';
  if (destResting && !p.data.restingOverrideReason) {
    return err('resting', `Pond ${dest.code} is resting until ${dest.restingUntil!.toISOString().slice(0, 10)}. Enter a reason to override.`);
  }

  const deaths = await prisma.dailyLog.aggregate({
    where: { batchId: source.id }, _sum: { deaths: true },
  });
  const harvested = await prisma.harvestEvent.aggregate({
    where: { batchId: source.id }, _sum: { fishCount: true, harvestMortalityCount: true, liveWeightKg: true },
  });

  const transferDate = new Date(p.data.transferDate);
  if (Number.isNaN(transferDate.getTime())) return err('validation', 'Invalid transfer date');
  if (transferDate.getTime() > Date.now() + 86_400_000) return err('validation', 'Transfer date cannot be in the future');
  if (transferDate.getTime() < source.stockingDate.getTime() - 86_400_000) return err('validation', 'Transfer date is before the source batch was stocked');

  // Plausibility: a typo here would set the new batch's starting weight and the source's FCR for the moved biomass.
  const state = await getBatchFeedState(source.id);
  const estG = state.weight.weightG;
  if (estG > 0 && !p.data.confirmWeight) {
    const r = p.data.avgWeightG / estG;
    if (r < 0.6 || r > 1.6) {
      return err('weight_check', `Average weight ${p.data.avgWeightG} g is far from the source's estimated ${estG.toFixed(estG < 10 ? 1 : 0)} g. Confirm if the fish were graded by size.`);
    }
  }
  const graduationG = (await getFeedSettings(g.scope.farmId)).targetWeightNurseryG;
  const splitMethod: CostSplit = source.stage === 'NURSERY' ? 'COUNT' : (p.data.costSplit ?? 'BIOMASS');

  // Fish-linked cost accumulated so far (feed, fingerlings, inputs, earlier transfers). Pond utilities are
  // location-bound: they stay with the pond, and the destination accrues its own from the transfer date.
  const basis = transferBasis(await getBatchCost(source.id));
  const baseline = await getBatchBaseline(source.id);
  const startAvailable = baseline?.survivors ?? computeSurvivors({
    stocked: source.fingerlingsStocked, transferredOut: source.fishTransferredOut,
    deathsRecorded: (deaths._sum.deaths ?? 0) + onboardingLoss(source.fingerlingsStocked, source.onboarding),
    harvestedFish: harvested._sum.fishCount ?? 0, harvestMortality: harvested._sum.harvestMortalityCount ?? 0,
  });

  try {
    const result = await prisma.$transaction(async (tx) => {
      // R4 Fix: Lock source and destination to prevent over-transferring or double-batching
      await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${source.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${dest.id} FOR UPDATE`;

      // Recalculate inside the lock. The starting headcount is the farm's one headcount (growth-check counts included);
      // fish moved out since it was read are taken off.
      const freshSource = await tx.batch.findUnique({ where: { id: source.id }, select: { fishTransferredOut: true } });
      const available = startAvailable - ((freshSource?.fishTransferredOut ?? 0) - source.fishTransferredOut);

      if (p.data.fishCount > available) {
        throw Object.assign(new Error(`Only ${available} fish available in source batch`), { status: 400 });
      }
      
      const activeDest = await tx.batch.findFirst({ where: { pondId: dest.id, status: { in: ['ACTIVE', 'HARVESTING'] } } });
      if (activeDest) {
        throw Object.assign(new Error('Destination pond has an active batch'), { status: 409 });
      }

      // Fish already harvested shared the cost too and keep their part of it with the source.
      const harvestedFish = (harvested._sum.fishCount ?? 0) + (harvested._sum.harvestMortalityCount ?? 0);
      const ratio = costSplitRatio({
        method: splitMethod, fishMoved: p.data.fishCount, movedAvgWeightG: p.data.avgWeightG,
        fishAvailable: available, sourceWeightG: estG, harvestedFish, harvestedKg: harvested._sum.liveWeightKg ?? 0,
      });
      const share = transferShareByRatio(basis, ratio);
      const siblings = source.children.length + 1;
      const parentCode = source.cohortCode ?? `C-${source.stockingDate.toISOString().slice(2, 10).replace(/-/g, '')}-${source.pond.code}`;
      const newBatch = await tx.batch.create({
        data: {
          pondId: p.data.toPondId,
          stockingDate: transferDate,
          fingerlingsStocked: p.data.fishCount,
          avgStartWeightG: p.data.avgWeightG,
          // The branched batch starts from the weight it was moved at, so growth and FCR are measured from the transfer.
          // Fish that reach the graduation weight (the farm's nursery target, about 60 g) move on to grow-out.
          stage: p.data.avgWeightG >= graduationG ? 'GROW_OUT' : source.stage,
          targetWeightG: p.data.avgWeightG >= graduationG && source.stage === 'NURSERY' ? null : source.targetWeightG,
          ...inheritLot(source),
          feedBrand: source.feedBrand,
          proteinPct: source.proteinPct,
          feedProductId: source.feedProductId,
          targetCycleDays: source.targetCycleDays,
          parentBatchId: source.id,
          // Lineage: the branch keeps the parent's code, so invoices and traces still lead back to the origin batch.
          cohortCode: `${parentCode}-T${siblings}`,
          rationFactor: source.rationFactor,
          status: 'ACTIVE',
        },
      });
      
      await tx.batch.update({
        where: { id: source.id },
        data: { fishTransferredOut: { increment: p.data.fishCount } },
      });
      // Cost travels with the fish: the destination starts with its share, the source gives it up,
      // so the farm total is unchanged. Estimated and recorded parts stay separate.
      const note = `${p.data.fishCount} of ${available} fish moved, ${(share.ratio * 100).toFixed(1)}% of cost by ${splitMethod === 'BIOMASS' ? 'weight' : 'count'}`;
      const records: { batchId: string; category: string; amount: number; note: string }[] = [
        { batchId: newBatch.id, category: 'TRANSFER_IN', amount: share.recorded, note: `From ${source.pond.code}: ${note}` },
        { batchId: newBatch.id, category: 'TRANSFER_IN_EST', amount: share.estimated, note: `From ${source.pond.code}: ${note}` },
        { batchId: source.id, category: 'TRANSFER_OUT', amount: share.recorded, note: `To ${dest.code}: ${note}` },
        { batchId: source.id, category: 'TRANSFER_OUT_EST', amount: share.estimated, note: `To ${dest.code}: ${note}` },
      ];
      for (const rec of records) {
        if (rec.amount > 0) await tx.costRecord.create({ data: { ...rec, date: transferDate } });
      }
      // The destination now holds a live batch; it must no longer read as resting/empty.
      await tx.pond.update({ where: { id: dest.id }, data: { status: 'ACTIVE', restingUntil: null } });
      
      await tx.batchTransfer.create({
        data: {
          fromBatchId: source.id, toBatchId: newBatch.id, transferDate,
          fishCount: p.data.fishCount,
          totalWeightKg: (p.data.fishCount * p.data.avgWeightG) / 1000,
          avgWeightG: p.data.avgWeightG,
          reason: p.data.reason ?? null,
          recordedById: g.scope.userId,
        },
      });
      
      await audit('BatchTransfer', newBatch.id, 'create', g.scope.userId, null,
        { from: source.id, to: newBatch.id, count: p.data.fishCount, costSplit: splitMethod, costShare: share.ratio, avgWeightG: p.data.avgWeightG, weightConfirmed: !!p.data.confirmWeight }, undefined, tx);
      if (destResting) {
        await audit('Pond', dest.id, 'resting_override_transfer', g.scope.userId, null, { reason: p.data.restingOverrideReason, batchId: newBatch.id }, undefined, tx);
      }
      return { newBatch, fishLeft: available - p.data.fishCount, costMoved: share.recorded + share.estimated };
    });

    await generateBatchTasks(result.newBatch.id).catch(() => 0);

    // An emptied source closes on its own: no fish means no rent, power, feeding tasks or missed-log alerts.
    let sourceClosed = false;
    if (result.fishLeft === 0) {
      try {
        await computeCloseOut(source.id, g.scope.userId, g.scope.siteIds, 0);
        await audit('Batch', source.id, 'auto_close_after_transfer', g.scope.userId, null, { toBatch: result.newBatch.id });
        sourceClosed = true;
      } catch { /* the transfer stands; the manager can close it out by hand */ }
    }
    revalidatePath(`/batches/${source.id}`);
    revalidatePath(`/batches/${result.newBatch.id}`);
    revalidatePath('/batches');

    return ok({ newBatchId: result.newBatch.id, sourceFishLeft: result.fishLeft, costMoved: result.costMoved, sourceClosed });
  } catch (e: any) {
    return err('db_error', e.message);
  }
}
