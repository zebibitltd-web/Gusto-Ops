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
    where: { id: batchId, pond: { siteId: { in: scope.siteIds } } },
    include: { _count: { select: { sales: true, harvests: true, inputReceipts: true, costs: true, logs: true, checks: true, transfersOut: true, transfersIn: true, children: true } } }
  });

  if (!batch) return err('not_found', 'Batch not found');
  if (batch.status === 'ACTIVE' || batch.status === 'HARVESTING') {
    return err('conflict', 'Cannot delete an active batch. Close it out first.');
  }

  // A batch with any history (money, daily logs that drew feed from stock, weigh-ins, transfers, lineage) is archived,
  // never deleted: deleting it would erase feed consumption without putting the feed back into stock.
  const c = batch._count;
  const hasHistory = c.sales + c.harvests + c.inputReceipts + c.costs + c.logs + c.checks + c.transfersOut + c.transfersIn + c.children > 0;

  if (hasHistory) {
    await prisma.batch.update({ where: { id: batchId }, data: { status: 'ARCHIVED' } });
    await audit('Batch', batchId, 'archive', scope.userId, null, null);
    revalidatePath('/batches');
    return ok({ action: 'archived' });
  }

  try {
    await prisma.batch.delete({ where: { id: batchId } });
  } catch {
    return err('conflict', 'This batch still has linked records, so it cannot be deleted. It has been left as it is.');
  }
  await audit('Batch', batchId, 'delete', scope.userId, null, null);
  revalidatePath('/batches');
  return ok({ action: 'deleted' });
}
