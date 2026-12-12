'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { computeSurvivors } from '@/lib/automation/survivors';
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

export async function transferFish(input: unknown): Promise<ActionResult<{ newBatchId: string }>> {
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

      const newBatch = await tx.batch.create({
        data: {
          pondId: p.data.toPondId,
          stockingDate: transferDate,
          fingerlingsStocked: p.data.fishCount,
          avgStartWeightG: p.data.avgWeightG,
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
      return newBatch;
    });

    await generateBatchTasks(result.id).catch(() => 0);
    revalidatePath(`/batches/${source.id}`);
    revalidatePath(`/batches/${result.id}`);
    revalidatePath('/batches');

    return ok({ newBatchId: result.id });
  } catch (e: any) {
    return err('db_error', e.message);
  }
}
