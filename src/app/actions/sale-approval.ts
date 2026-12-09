'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function approveSale(saleId: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const sale = await prisma.sale.findUnique({ 
    where: { id: saleId }, 
    include: { batch: { include: { pond: { select: { siteId: true } } } } } 
  });
  
  if (!sale) return err('not_found', 'Sale not found');
  
  // FIX: Handle both Own Farm (batch) and Trading (referralSite) sales
  const saleSiteId = sale.batch ? sale.batch.pond.siteId : sale.referralSiteId;
  if (!saleSiteId || !scope.siteIds.includes(saleSiteId)) return err('forbidden', 'Wrong site');
  
  if (sale.status !== 'PENDING_APPROVAL') return err('conflict', 'Sale is not pending approval');

  await prisma.$transaction(async (tx) => {
    await tx.sale.update({ 
      where: { id: saleId }, 
      data: { 
        status: sale.paymentTermsDays === 0 ? 'PAID' : 'UNPAID', 
        paidAmount: sale.paymentTermsDays === 0 ? sale.totalAmount : 0, 
        approvedById: scope.userId, 
        approvedAt: new Date() 
      } 
    });
    if (sale.paymentTermsDays === 0) {
      await tx.payment.create({ 
        data: { saleId: saleId, date: new Date(), amount: sale.totalAmount, method: 'cash', recordedById: scope.userId } 
      });
    }
    await audit('Sale', saleId, 'approve', scope.userId, null, null, undefined, tx);
  });

  revalidatePath('/sales'); revalidatePath(`/sales/${saleId}`);
  return ok({ id: saleId });
}
