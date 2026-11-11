import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';

export interface SaleInput {
  clientId?: string;
  batchId: string; buyerId: string; harvestId?: string;
  date: string; paymentTermsDays: number;
  lines: { gradeCode: string; weightKg: number; unitPrice: number }[];
}

export async function createSale(input: SaleInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  if (input.clientId) {
    const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const total = input.lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${input.batchId.slice(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  try {
    return await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.create({
        data: {
          clientId: input.clientId ?? null,
          batchId: input.batchId, harvestId: input.harvestId ?? null, buyerId: input.buyerId,
          invoiceNo, date: new Date(input.date), dueDate, totalAmount: total,
          paidAmount: input.paymentTermsDays === 0 ? total : 0,
          paymentTermsDays: input.paymentTermsDays,
          status: input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID',
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
        },
      });
      if (input.paymentTermsDays === 0) {
        await tx.payment.create({
          data: {
            clientId: input.clientId ? `${input.clientId}-cash` : null,
            saleId: sale.id, date: new Date(input.date), amount: total,
            method: 'cash', recordedById: userId,
          },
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

export async function recordPayment(
  input: { clientId?: string; saleId: string; date: string; amount: number; method: string; reference?: string },
  userId: string,
) {
  const sale = await prisma.sale.findUnique({ where: { id: input.saleId } });
  if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
  if (sale.paidAmount + input.amount > sale.totalAmount + 0.01) {
    throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });
  }

  if (input.clientId) {
    const existing = await prisma.payment.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  try {
    return await prisma.$transaction(async (tx) => {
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
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
