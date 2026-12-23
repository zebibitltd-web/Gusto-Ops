'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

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
