'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { creditCheck, canApproveSale } from '@/lib/finance/sale-guards';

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

  // Four eyes: whoever recorded the sale (from the audit trail) cannot approve it.
  const made = await prisma.auditLog.findFirst({ where: { entity: 'Sale', entityId: saleId, action: 'create' }, select: { userId: true }, orderBy: { createdAt: 'asc' } });
  const who = canApproveSale(made?.userId, scope.userId);
  if (!who.ok) return err('forbidden', who.message ?? 'Someone else must approve this sale.');

  const outcome = await prisma.$transaction(async (tx) => {
    // Lock the sale and re-read its status inside the transaction: two simultaneous approvals must not both pay it.
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} FOR UPDATE`;
    const fresh = await tx.sale.findUnique({ where: { id: saleId }, select: { status: true } });
    if (fresh?.status !== 'PENDING_APPROVAL') return 'already' as const;

    // A farm hand's credit sale was never checked against the limit as debt: check it now, as it becomes a receivable.
    if (sale.paymentTermsDays > 0) {
      await tx.$queryRaw`SELECT id FROM "Buyer" WHERE id = ${sale.buyerId} FOR UPDATE`;
      const buyer = await tx.buyer.findUnique({ where: { id: sale.buyerId }, select: { creditLimit: true, name: true } });
      const [open, waiting] = await Promise.all([
        tx.sale.aggregate({ where: { buyerId: sale.buyerId, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } }, _sum: { totalAmount: true, paidAmount: true } }),
        tx.sale.aggregate({ where: { buyerId: sale.buyerId, status: 'PENDING_APPROVAL', id: { not: saleId } }, _sum: { totalAmount: true } }),
      ]);
      const owed = (open._sum.totalAmount ?? 0) - (open._sum.paidAmount ?? 0);
      const cc = creditCheck(buyer?.creditLimit ?? 0, owed, waiting._sum.totalAmount ?? 0, sale.totalAmount);
      if (!cc.ok) return `credit:${buyer?.name ?? 'This buyer'}:${Math.round(buyer?.creditLimit ?? 0)}:${Math.round(cc.exposure)}` as const;
    }

    await tx.sale.update({
      where: { id: saleId },
      data: {
        status: sale.paymentTermsDays === 0 ? 'PAID' : 'UNPAID',
        paidAmount: sale.paymentTermsDays === 0 ? sale.totalAmount : 0,
        approvedById: scope.userId,
        approvedAt: new Date(),
      },
    });
    if (sale.paymentTermsDays === 0) {
      // Cash sale: the money is taken to have been received when the manager approves it.
      await tx.payment.create({
        data: { saleId, date: new Date(), amount: sale.totalAmount, method: 'cash', reference: 'Cash sale, recorded on approval', recordedById: scope.userId },
      });
    }
    await audit('Sale', saleId, 'approve', scope.userId, null, null, undefined, tx);
    return 'ok' as const;
  });

  if (outcome === 'already') return err('conflict', 'Sale is not pending approval');
  if (outcome.startsWith('credit:')) {
    const [, name, limit, exposure] = outcome.split(':');
    return err('credit_limit', `Approving this would take what ${name} owes to ₦${Number(exposure).toLocaleString('en-US')}, above the ₦${Number(limit).toLocaleString('en-US')} limit. Raise the limit first, or reject the sale.`);
  }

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

  const rejected = await prisma.$transaction(async (tx) => {
    const r = await tx.sale.updateMany({ where: { id: saleId, status: 'PENDING_APPROVAL' }, data: { status: 'REJECTED', rejectionReason: reason.slice(0, 500) } });
    if (r.count === 0) return false;
    await audit('Sale', saleId, 'reject', scope.userId, { status: 'PENDING_APPROVAL' }, { status: 'REJECTED', reason }, undefined, tx);
    return true;
  });
  if (!rejected) return err('conflict', 'Sale is not pending approval');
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
    await prisma.$transaction(async (tx) => {
      await tx.sale.delete({ where: { id: saleId } });
      await audit('Sale', saleId, 'delete', scope.userId, { invoiceNo: sale.invoiceNo, totalAmount: sale.totalAmount, status: sale.status }, null, undefined, tx);
    });
    revalidatePath('/sales');
    return ok({ id: saleId });
  } catch (e) { 
    return err('db_error', 'Internal error'); 
  }
}
