'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function deleteOrArchiveBatch(batchId: string): Promise<ActionResult<{ action: 'deleted' | 'archived' }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const batch = await prisma.batch.findUnique({
    where: { id: batchId, pond: { site: { farmId: scope.farmId } } },
    include: { _count: { select: { sales: true, harvests: true, inputReceipts: true, costs: true } } }
  });

  if (!batch) return err('not_found', 'Batch not found');
  if (batch.status === 'ACTIVE' || batch.status === 'HARVESTING') {
    return err('conflict', 'Cannot delete an active batch. Close it out first.');
  }

  // If it has financial records, we CANNOT delete it. We archive it.
  const hasFinancials = batch._count.sales > 0 || batch._count.harvests > 0 || batch._count.inputReceipts > 0 || batch._count.costs > 0;
  
  if (hasFinancials) {
    await prisma.batch.update({ where: { id: batchId }, data: { status: 'ARCHIVED' } });
    await audit('Batch', batchId, 'archive', scope.userId, null, null);
    revalidatePath('/batches');
    return ok({ action: 'archived' });
  }

  // Otherwise, safe to hard delete (cascades will clean up logs, tasks, etc.)
  await prisma.batch.delete({ where: { id: batchId } });
  await audit('Batch', batchId, 'delete', scope.userId, null, null);
  revalidatePath('/batches');
  return ok({ action: 'deleted' });
}
