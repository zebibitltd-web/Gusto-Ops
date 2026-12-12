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
  
  // Handle both Own Farm (batch) and Trading (referralSite) sales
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

  revalidatePath('/sales'); 
  revalidatePath(`/sales/${saleId}`);
  return ok({ id: saleId });
}

export async function rejectSale(saleId: string, reason: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { batch: { include: { pond: { select: { siteId: true } } } } },
  });
  if (!sale) return err('not_found', 'Sale not found');
  const rejectSiteId = sale.batch ? sale.batch.pond.siteId : sale.referralSiteId;
  if (!rejectSiteId || !scope.siteIds.includes(rejectSiteId)) return err('forbidden', 'Wrong site');
  if (sale.status !== 'PENDING_APPROVAL') return err('conflict', 'Not pending');

  await prisma.sale.update({ 
    where: { id: saleId }, 
    data: { status: 'REJECTED', rejectionReason: reason.slice(0, 500) } 
  });
  
  await audit('Sale', saleId, 'reject', scope.userId, null, { reason });
  revalidatePath('/sales');
  return ok({ id: saleId });
}

export async function deleteSale(saleId: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role !== 'OWNER') return err('forbidden', 'Owner only');
  
  const sale = await prisma.sale.findUnique({
    where: { id: saleId },
    include: { payments: true, batch: { include: { pond: { select: { siteId: true } } } } },
  });
  if (!sale) return err('not_found', 'Sale not found');
  const deleteSiteId = sale.batch ? sale.batch.pond.siteId : sale.referralSiteId;
  if (!deleteSiteId || !scope.siteIds.includes(deleteSiteId)) return err('forbidden', 'Wrong site');
  if (sale.payments.length > 0) return err('conflict', 'Cannot delete a sale with payments.');
  if (sale.status !== 'REJECTED' && sale.status !== 'PENDING_APPROVAL') return err('conflict', 'Can only delete rejected or pending sales.');
  
  try {
    await prisma.sale.delete({ where: { id: saleId } });
    await audit('Sale', saleId, 'delete', scope.userId, null, null);
    revalidatePath('/sales');
    return ok({ id: saleId });
  } catch (e) { 
    return err('db_error', 'Internal error'); 
  }
}
