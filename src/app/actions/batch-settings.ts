'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { buildCohortCode } from '@/lib/cohort-code';

const schema = z.object({
  batchId: z.string().min(1),
  stage: z.enum(['NURSERY', 'GROW_OUT']),
  /** Target harvest/graduation weight; null clears it (farm default applies). */
  targetWeightG: z.number().positive().max(5000).nullable(),
  /** Share of the FAO ration used for THIS batch; null clears it (farm factor applies). */
  rationFactor: z.number().min(0.3).max(1.2).nullable(),
});

/** Change a batch's stage, target weight and ration factor (Manager/Owner). Audited. */
export async function updateBatchSettings(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const batch = await prisma.batch.findUnique({ where: { id: p.data.batchId }, include: { pond: { select: { siteId: true } } } });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return err('forbidden', 'Wrong site');
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') return err('conflict', 'Batch is closed');

  try {
    const updated = await prisma.batch.update({
      where: { id: batch.id },
      data: { stage: p.data.stage, targetWeightG: p.data.targetWeightG, rationFactor: p.data.rationFactor },
    });
    await audit('Batch', batch.id, 'update_settings', scope.userId,
      { stage: batch.stage, targetWeightG: batch.targetWeightG, rationFactor: batch.rationFactor },
      { stage: updated.stage, targetWeightG: updated.targetWeightG, rationFactor: updated.rationFactor });
    revalidatePath(`/batches/${batch.id}`); revalidatePath('/dashboard');
    return ok({ id: batch.id });
  } catch { return err('db_error', 'Internal error'); }
}

/** Give every batch without a cohort code one (stocking date + pond), unique across the farm. Manager/Owner, audited. */
export async function assignMissingCohortCodes(): Promise<ActionResult<{ assigned: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  try {
    const assigned = await prisma.$transaction(async (tx) => {
      const missing = await tx.batch.findMany({
        where: { pond: { siteId: { in: scope.siteIds } }, OR: [{ cohortCode: null }, { cohortCode: '' }] },
        select: { id: true, stockingDate: true, createdAt: true, pond: { select: { code: true } } },
        orderBy: [{ stockingDate: 'asc' }, { createdAt: 'asc' }],
      });
      let n = 0;
      for (const b of missing) {
        const base = buildCohortCode(b.stockingDate, b.pond.code, []);
        const taken = await tx.batch.findMany({ where: { cohortCode: { startsWith: base } }, select: { cohortCode: true } });
        const code = buildCohortCode(b.stockingDate, b.pond.code, taken.map(t => t.cohortCode));
        await tx.batch.update({ where: { id: b.id }, data: { cohortCode: code } });
        await audit('Batch', b.id, 'assign_cohort_code', scope.userId, { cohortCode: null }, { cohortCode: code }, undefined, tx);
        n++;
      }
      return n;
    });
    revalidatePath('/batches'); revalidatePath('/dashboard');
    return ok({ assigned });
  } catch { return err('db_error', 'Internal error'); }
}

const lotSchema = z.object({
  batchId: z.string().min(1),
  lotId: z.string().trim().max(60).nullable(),
  hatchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  supplierName: z.string().trim().max(80).nullable(),
  purchasePricePerFish: z.number().min(0).max(100000).nullable(),
});

/** Record where a batch's fish came from (lot ID, hatch date, supplier, price per fish). Manager/Owner, audited. Allowed on closed batches too: it is a record, not an operation. */
export async function updateBatchLot(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = lotSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const batch = await prisma.batch.findUnique({ where: { id: p.data.batchId }, include: { pond: { select: { siteId: true } } } });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return err('forbidden', 'Wrong site');
  const hatch = p.data.hatchDate ? new Date(`${p.data.hatchDate}T00:00:00.000Z`) : null;
  if (hatch && hatch.getTime() > batch.stockingDate.getTime()) return err('validation', 'The hatch date cannot be after the stocking date.');
  if (hatch && hatch.getTime() > Date.now()) return err('validation', 'The hatch date cannot be in the future.');

  try {
    const updated = await prisma.batch.update({
      where: { id: batch.id },
      data: { lotId: p.data.lotId || null, hatchDate: hatch, supplierName: p.data.supplierName || null, purchasePricePerFish: p.data.purchasePricePerFish },
    });
    await audit('Batch', batch.id, 'update_lot', scope.userId,
      { lotId: batch.lotId, hatchDate: batch.hatchDate, supplierName: batch.supplierName, purchasePricePerFish: batch.purchasePricePerFish },
      { lotId: updated.lotId, hatchDate: updated.hatchDate, supplierName: updated.supplierName, purchasePricePerFish: updated.purchasePricePerFish });
    revalidatePath(`/batches/${batch.id}`);
    return ok({ id: batch.id });
  } catch { return err('db_error', 'Internal error'); }
}
