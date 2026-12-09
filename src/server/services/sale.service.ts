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
  // If it's an OWN_FARM sale, it MUST have a batch and we check permissions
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
    // For Aggregated/Brokered, ensure Referral Site belongs to Farm
    if (input.referralSiteId) {
      const site = await prisma.site.findUnique({ where: { id: input.referralSiteId } });
      if (!site || !siteIds.includes(site.id)) throw Object.assign(new Error('Invalid referral site'), { status: 403 });
    }
  }

  const buyer = await prisma.buyer.findUnique({ where: { id: input.buyerId } });
  if (!buyer) throw Object.assign(new Error('Buyer not found'), { status: 404 });

  if (input.clientId) {
    const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const total = input.lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const needsApproval = userRole === 'FARM_HAND';
  const initialStatus = needsApproval ? 'PENDING_APPROVAL' : (input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID');
  const initialPaid = (!needsApproval && input.paymentTermsDays === 0) ? total : 0;

  try {
    return await prisma.$transaction(async (tx) => {
      const outstanding = await tx.sale.aggregate({
        where: { buyerId: buyer.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
        _sum: { totalAmount: true, paidAmount: true }
      });
      const currentDebt = (outstanding._sum.totalAmount ?? 0) - (outstanding._sum.paidAmount ?? 0);
      
      if (buyer.creditLimit > 0 && (currentDebt + total) > buyer.creditLimit) {
        throw Object.assign(new Error(`Credit limit exceeded. Limit: ₦${buyer.creditLimit}, Current Debt: ₦${currentDebt}`), { status: 400 });
      }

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
