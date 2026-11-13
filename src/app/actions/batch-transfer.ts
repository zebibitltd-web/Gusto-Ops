'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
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
    include: { pond: { include: { site: true } } },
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
    where: { batchId: source.id }, _sum: { fishCount: true },
  });
  const available = source.fingerlingsStocked - source.fishTransferredOut -
    (deaths._sum.deaths ?? 0) - (harvested._sum.fishCount ?? 0);

  if (p.data.fishCount > available) {
    return err('validation', `Only ${available} fish available in source batch`);
  }

  const transferDate = new Date(p.data.transferDate);

  const result = await prisma.$transaction(async (tx) => {
    const newBatch = await tx.batch.create({
      data: {
        pondId: p.data.toPondId,
        stockingDate: transferDate,
        fingerlingsStocked: p.data.fishCount,
        avgStartWeightG: p.data.avgWeightG,
        feedBrand: source.feedBrand,
        proteinPct: source.proteinPct,
        parentBatchId: source.id,
        status: 'ACTIVE',
      },
    });
    await tx.batch.update({
      where: { id: source.id },
      data: { fishTransferredOut: { increment: p.data.fishCount } },
    });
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
}
