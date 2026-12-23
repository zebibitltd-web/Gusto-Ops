'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { computeSurvivors } from '@/lib/automation/survivors';
import { getBatchCost } from '@/server/services/cost.service';
import { transferBasis, transferShare } from '@/lib/finance/transfer-cost';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { generateBatchTasks } from '@/server/services/task.service';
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
});

export async function transferFish(input: unknown): Promise<ActionResult<{ newBatchId: string; sourceFishLeft: number; costMoved: number }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const source = await prisma.batch.findUnique({
    where: { id: p.data.fromBatchId },
    include: { pond: { include: { site: true } }, onboarding: { select: { priorDeaths: true } } },
  });
  if (!source) return err('not_found', 'Source batch not found');
  if (!g.scope.siteIds.includes(source.pond.siteId)) return err('forbidden', 'Wrong site');
  if (source.status !== 'ACTIVE') return err('conflict', 'Source batch not active');

  const dest = await prisma.pond.findUnique({
    where: { id: p.data.toPondId },
    include: { site: true, batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } } } },
  });
  if (!dest) return err('not_found', 'Destination pond not found');
  if (!g.scope.siteIds.includes(dest.siteId)) return err('forbidden', 'Destination site not in scope');
  if (dest.batches.length > 0) return err('conflict', 'Destination pond has an active batch');

  const deaths = await prisma.dailyLog.aggregate({
    where: { batchId: source.id }, _sum: { deaths: true },
  });
  const harvested = await prisma.harvestEvent.aggregate({
    where: { batchId: source.id }, _sum: { fishCount: true, harvestMortalityCount: true },
  });

  const transferDate = new Date(p.data.transferDate);
  if (Number.isNaN(transferDate.getTime())) return err('validation', 'Invalid transfer date');
  if (transferDate.getTime() > Date.now() + 86_400_000) return err('validation', 'Transfer date cannot be in the future');
  if (transferDate.getTime() < source.stockingDate.getTime() - 86_400_000) return err('validation', 'Transfer date is before the source batch was stocked');

  // Fish-linked cost accumulated so far (feed, fingerlings, inputs, earlier transfers). Pond utilities are
  // location-bound: they stay with the pond, and the destination accrues its own from the transfer date.
  const basis = transferBasis(await getBatchCost(source.id));

  try {
    const result = await prisma.$transaction(async (tx) => {
      // R4 Fix: Lock source and destination to prevent over-transferring or double-batching
      await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${source.id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${dest.id} FOR UPDATE`;

      // Recalculate inside the lock
      const freshSource = await tx.batch.findUnique({ where: { id: source.id }, select: { fishTransferredOut: true } });
      // Same rule as feed/alerts/projection: includes onboarding prior deaths and harvest mortality.
      const available = computeSurvivors({
        stocked: source.fingerlingsStocked,
        transferredOut: freshSource?.fishTransferredOut ?? 0,
        deathsRecorded: (deaths._sum.deaths ?? 0) + (source.onboarding?.priorDeaths ?? 0),
        harvestedFish: harvested._sum.fishCount ?? 0,
        harvestMortality: harvested._sum.harvestMortalityCount ?? 0,
      });

      if (p.data.fishCount > available) {
        throw Object.assign(new Error(`Only ${available} fish available in source batch`), { status: 400 });
      }
      
      const activeDest = await tx.batch.findFirst({ where: { pondId: dest.id, status: { in: ['ACTIVE', 'HARVESTING'] } } });
      if (activeDest) {
        throw Object.assign(new Error('Destination pond has an active batch'), { status: 409 });
      }

      const share = transferShare(basis, p.data.fishCount, available);
      const newBatch = await tx.batch.create({
        data: {
          pondId: p.data.toPondId,
          stockingDate: transferDate,
          fingerlingsStocked: p.data.fishCount,
          avgStartWeightG: p.data.avgWeightG,
          // The branched batch starts from the weight it was moved at, so growth and FCR are measured from the transfer.
          stage: p.data.avgWeightG >= 25 ? 'GROW_OUT' : source.stage,
          targetWeightG: p.data.avgWeightG >= 25 && source.stage === 'NURSERY' ? null : source.targetWeightG,
          feedBrand: source.feedBrand,
          proteinPct: source.proteinPct,
          feedProductId: source.feedProductId,
          targetCycleDays: source.targetCycleDays,
          parentBatchId: source.id,
          status: 'ACTIVE',
        },
      });
      
      await tx.batch.update({
        where: { id: source.id },
        data: { fishTransferredOut: { increment: p.data.fishCount } },
      });
      // Cost travels with the fish: the destination starts with its share, the source gives it up,
      // so the farm total is unchanged. Estimated and recorded parts stay separate.
      const note = `${p.data.fishCount} of ${available} fish moved (${(share.ratio * 100).toFixed(1)}%)`;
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
        { from: source.id, to: newBatch.id, count: p.data.fishCount }, undefined, tx);
      return { newBatch, fishLeft: available - p.data.fishCount, costMoved: share.recorded + share.estimated };
    });

    await generateBatchTasks(result.newBatch.id).catch(() => 0);
    revalidatePath(`/batches/${source.id}`);
    revalidatePath(`/batches/${result.newBatch.id}`);
    revalidatePath('/batches');

    return ok({ newBatchId: result.newBatch.id, sourceFishLeft: result.fishLeft, costMoved: result.costMoved });
  } catch (e: any) {
    return err('db_error', e.message);
  }
}
