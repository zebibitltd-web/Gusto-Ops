import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';

export async function createSale(input: any, userId: string, siteIds: string[], userRole: string) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const buyer = await prisma.buyer.findUnique({ where: { id: input.buyerId } });
  if (!buyer) throw Object.assign(new Error('Buyer not found'), { status: 404 });
  
  const outstanding = await prisma.sale.aggregate({
    where: { buyerId: buyer.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
    _sum: { totalAmount: true, paidAmount: true }
  });
  const currentDebt = (outstanding._sum.totalAmount ?? 0) - (outstanding._sum.paidAmount ?? 0);
  const saleTotal = input.lines.reduce((a: number, l: any) => a + l.weightKg * l.unitPrice, 0);

  if (buyer.creditLimit > 0 && (currentDebt + saleTotal) > buyer.creditLimit) {
    throw Object.assign(new Error(`Credit limit exceeded. Limit: ₦${buyer.creditLimit}, Current Debt: ₦${currentDebt}`), { status: 400 });
  }

  const needsApproval = userRole === 'FARM_HAND';
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${input.batchId.slice(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const initialStatus = needsApproval ? 'PENDING_APPROVAL' : (input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID');
  const initialPaid = (!needsApproval && input.paymentTermsDays === 0) ? saleTotal : 0;

  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.create({
      data: {
        clientId: input.clientId ?? null, batchId: input.batchId, harvestId: input.harvestId ?? null,
        buyerId: input.buyerId, invoiceNo, date: new Date(input.date), dueDate, totalAmount: saleTotal,
        paidAmount: initialPaid, paymentTermsDays: input.paymentTermsDays, status: initialStatus,
        lines: { create: input.lines.map((l: any) => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
      },
    });
    if (!needsApproval && input.paymentTermsDays === 0) {
      await tx.payment.create({
        data: { clientId: input.clientId ? `${input.clientId}-cash` : null, saleId: sale.id, date: new Date(input.date), amount: saleTotal, method: 'cash', recordedById: userId },
      });
    }
    await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
    return sale;
  });
}

export async function recordPayment(input: any, userId: string, siteIds: string[]) {
  return await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ paidAmount: number; totalAmount: number; siteId: string; status: string }>>`
      SELECT s."paidAmount", s."totalAmount", p."siteId", s.status::text
      FROM "Sale" s JOIN "Batch" b ON b.id = s."batchId" JOIN "Pond" p ON p.id = b."pondId"
      WHERE s.id = ${input.saleId} FOR UPDATE OF s
    `;
    const sale = rows[0];
    if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
    if (!siteIds.includes(sale.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
    if (sale.status === 'PENDING_APPROVAL' || sale.status === 'REJECTED') throw Object.assign(new Error('Cannot pay an unapproved sale'), { status: 400 });
    if (sale.paidAmount + input.amount > sale.totalAmount + 0.01) throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });

    if (input.clientId) {
      const existing = await tx.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }

    const p = await tx.payment.create({
      data: {
        clientId: input.clientId ?? null, saleId: input.saleId, date: new Date(input.date), amount: input.amount,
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
