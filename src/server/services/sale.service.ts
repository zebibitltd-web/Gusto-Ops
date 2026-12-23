import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';
import { SaleType } from '@prisma/client';

export interface SaleInput {
  clientId?: string;
  saleType: SaleType;
  batchId?: string;
  referralSiteId?: string;
  brokerageFee?: number;
  buyerId: string; 
  harvestId?: string;
  date: string; 
  paymentTermsDays: number;
  lines: { gradeCode: string; weightKg: number; unitPrice: number }[];
}

export async function createSale(input: SaleInput, userId: string, siteIds: string[], userRole: string) {
  // 1. Validate Batch for Own Farm sales
  if (input.saleType === 'OWN_FARM') {
    if (!input.batchId) throw Object.assign(new Error('Batch is required for own farm sales'), { status: 400 });
    
    const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: { include: { site: true } } } });
    if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
    if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

    if (input.harvestId) {
      const harvest = await prisma.harvestEvent.findUnique({ where: { id: input.harvestId }, include: { sales: { include: { lines: true } } } });
      if (!harvest || harvest.batchId !== input.batchId) {
        throw Object.assign(new Error('Harvest does not belong to this batch'), { status: 400 });
      }
      const alreadySold = harvest.sales.reduce((a, s) => a + s.lines.reduce((x, l) => x + l.weightKg, 0), 0);
      const newWeight = input.lines.reduce((a, l) => a + l.weightKg, 0);
      if (alreadySold + newWeight > harvest.liveWeightKg + 0.1) {
        throw Object.assign(new Error('Sale weight exceeds harvested weight'), { status: 400 });
      }
    }
  } else {
    // 2. Validate Referral Site for Aggregated/Brokered sales
    if (input.referralSiteId) {
      const site = await prisma.site.findUnique({ where: { id: input.referralSiteId } });
      if (!site || !siteIds.includes(site.id)) throw Object.assign(new Error('Invalid referral site'), { status: 403 });
    }
  }

  // 3. Buyer Check
  const buyer = await prisma.buyer.findUnique({ where: { id: input.buyerId } });
  if (!buyer) throw Object.assign(new Error('Buyer not found'), { status: 404 });
  // The buyer must belong to the same farm as the sites being sold from (no cross-farm buyers).
  const saleSite = await prisma.site.findFirst({
    where: { id: { in: input.saleType === 'OWN_FARM' ? siteIds.filter(Boolean) : (input.referralSiteId ? [input.referralSiteId] : siteIds) } },
    select: { farmId: true },
  });
  if (saleSite && saleSite.farmId !== buyer.farmId) throw Object.assign(new Error('Buyer not found'), { status: 404 });

  if (input.clientId) {
    const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  // 4. Setup totals and dates
  const total = input.lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const needsApproval = userRole === 'FARM_HAND';
  const initialStatus = needsApproval ? 'PENDING_APPROVAL' : (input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID');
  const initialPaid = (!needsApproval && input.paymentTermsDays === 0) ? total : 0;

  try {
    return await prisma.$transaction(async (tx) => {
      // Credit Check
      const outstanding = await tx.sale.aggregate({
        where: { buyerId: buyer.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
        _sum: { totalAmount: true, paidAmount: true }
      });
      const currentDebt = (outstanding._sum.totalAmount ?? 0) - (outstanding._sum.paidAmount ?? 0);
      
      if (buyer.creditLimit > 0 && (currentDebt + total) > buyer.creditLimit) {
        throw Object.assign(new Error(`Credit limit exceeded. Limit: ₦${buyer.creditLimit}, Current Debt: ₦${currentDebt}`), { status: 400 });
      }

      // Create Sale
      const sale = await tx.sale.create({
        data: {
          clientId: input.clientId ?? null, 
          saleType: input.saleType,
          batchId: input.batchId ?? null, 
          referralSiteId: input.referralSiteId ?? null,
          brokerageFee: input.brokerageFee ?? 0,
          harvestId: input.harvestId ?? null,
          buyerId: input.buyerId, invoiceNo, date: new Date(input.date), dueDate, totalAmount: total,
          paidAmount: initialPaid, paymentTermsDays: input.paymentTermsDays, status: initialStatus,
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
        },
      });
      
      // Cash payment if Terms = 0
      if (!needsApproval && input.paymentTermsDays === 0) {
        await tx.payment.create({
          data: { clientId: input.clientId ? `${input.clientId}-cash` : null, saleId: sale.id, date: new Date(input.date), amount: total, method: 'cash', recordedById: userId },
        });
      }
      
      await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
      return sale;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}

// ============================================================
// RESTORED RECORD PAYMENT FUNCTION (Fixes the unclosed bracket)
// ============================================================
export async function recordPayment(
  input: { clientId?: string; saleId: string; date: string; amount: number; method: string; reference?: string },
  userId: string,
  siteIds: string[],
) {
  return await prisma.$transaction(async (tx) => {
    // A retried (offline-queued) payment must return the original, not fail the balance check below.
    if (input.clientId) {
      const existing = await tx.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }

    const rows = await tx.$queryRaw<Array<{ paidAmount: number; totalAmount: number; siteId: string | null; referralSiteId: string | null; status: string }>>`
      SELECT s."paidAmount", s."totalAmount", p."siteId", s."referralSiteId", s.status::text
      FROM "Sale" s 
      LEFT JOIN "Batch" b ON b.id = s."batchId" 
      LEFT JOIN "Pond" p ON p.id = b."pondId"
      WHERE s.id = ${input.saleId} FOR UPDATE OF s
    `;
    const sale = rows[0];
    if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
    
    // Own-farm sales are scoped by the batch's site; aggregated/brokered sales by their referral site.
    const scopeSite = sale.siteId ?? sale.referralSiteId;
    if (!scopeSite || !siteIds.includes(scopeSite)) throw Object.assign(new Error('Forbidden'), { status: 403 });
    
    if (sale.status === 'PENDING_APPROVAL' || sale.status === 'REJECTED') {
      throw Object.assign(new Error('Cannot pay an unapproved or rejected sale'), { status: 400 });
    }
    if (sale.paidAmount + input.amount > sale.totalAmount + 0.01) {
      throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });
    }

    const p = await tx.payment.create({
      data: {
        clientId: input.clientId ?? null, saleId: input.saleId,
        date: new Date(input.date), amount: input.amount,
        method: input.method, reference: input.reference, recordedById: userId,
      },
    });
    const newPaid = sale.paidAmount + input.amount;
    const status = newPaid >= sale.totalAmount - 0.01 ? 'PAID' : 'PARTIAL';
    await tx.sale.update({ where: { id: input.saleId }, data: { paidAmount: newPaid, status } });
    await audit('Payment', p.id, 'create', userId, null, p, undefined, tx);
    return p;
  });
}
