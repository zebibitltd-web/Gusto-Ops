import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { round2 } from '@/lib/finance/money';
import { computeCloseOut } from './closeout.service';
import type { Prisma } from '@prisma/client';
import { isLikelyDuplicatePayment } from '@/lib/finance/sale-guards';
import { canReversePayment, reasonOk, remainingPaid, receiptAfterReversal } from '@/lib/finance/payment-reversal';
import { planReceiptEdit, planPayment, planVoid, type ReceiptState } from '@/lib/finance/receipt-edit';

type Tx = Prisma.TransactionClient;
/** A corrected or voided receipt changes a closed batch's cost: refresh its stored close-out so the two cannot disagree. */
async function refreshClosedSnapshot(batchId: string | null | undefined, userId: string, siteIds: string[]) {
  if (!batchId) return;
  await computeCloseOut(batchId, userId, siteIds, 0, { refresh: true }).catch(() => null);
}
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

async function load(tx: Tx, id: string, siteIds: string[]) {
  const r = await tx.inputReceipt.findUnique({
    where: { id },
    include: { feedProduct: { select: { id: true, kgPerBag: true, stockKg: true } } },
  });
  if (!r) throw fail(404, 'Receipt not found');
  if (!siteIds.includes(r.siteId)) throw fail(403, 'Forbidden');
  if (r.feedProductId) await tx.$queryRaw`SELECT id FROM "FeedProduct" WHERE id = ${r.feedProductId} FOR UPDATE`;
  const state: ReceiptState = {
    itemType: r.itemType, unit: r.unit, quantity: r.quantity, remainingQty: r.remainingQty, unitPrice: r.unitPrice,
    paidAmount: r.paidAmount, feedProductId: r.feedProductId, kgPerBag: r.feedProduct?.kgPerBag ?? null, voided: !!r.voidedAt,
  };
  return { r, state };
}

/** Correct quantity / price / delivery date without breaking FIFO costing or stock. */
async function updateReceiptCore(
  id: string, edit: { quantity?: number; unitPrice?: number; deliveryDate?: string }, userId: string, siteIds: string[],
) {
  return prisma.$transaction(async (tx) => {
    const { r, state } = await load(tx, id, siteIds);
    const plan = planReceiptEdit(state, { quantity: edit.quantity, unitPrice: edit.unitPrice });
    if (!plan.ok) throw fail(400, plan.message);

    let deliveryDate: Date | undefined;
    if (edit.deliveryDate) {
      deliveryDate = new Date(edit.deliveryDate);
      if (Number.isNaN(deliveryDate.getTime())) throw fail(400, 'Invalid delivery date');
      if (deliveryDate.getTime() > Date.now() + 86_400_000) throw fail(400, 'Delivery date cannot be in the future');
    }
    const dateChanged = !!deliveryDate && deliveryDate.getTime() !== r.deliveryDate.getTime();
    if (!plan.changed && !dateChanged) return r;

    if (plan.stockKgDelta !== 0 && r.feedProduct && r.feedProduct.stockKg + plan.stockKgDelta < -1e-9) {
      throw fail(400, 'This change would make feed stock negative. Adjust stock first.');
    }

    const updated = await tx.inputReceipt.update({
      where: { id },
      data: {
        quantity: plan.quantity, remainingQty: plan.remainingQty, unitPrice: plan.unitPrice,
        totalAmount: plan.totalAmount, paymentStatus: plan.paymentStatus,
        ...(deliveryDate ? { deliveryDate } : {}),
      },
    });

    if (plan.stockKgDelta !== 0 && r.feedProductId) {
      await tx.feedProduct.update({ where: { id: r.feedProductId }, data: { stockKg: { increment: plan.stockKgDelta } } });
    }

    // A price change re-prices every consumption layer drawn from this receipt, then each affected log's cost.
    if (plan.repriceLayers) {
      await tx.feedConsumption.updateMany({ where: { receiptId: id }, data: { unitCostPerKg: plan.unitCostPerKg } });
      const logs = await tx.feedConsumption.findMany({
        where: { receiptId: id, dailyLogId: { not: null } }, select: { dailyLogId: true }, distinct: ['dailyLogId'],
      });
      for (const l of logs) {
        const layers = await tx.feedConsumption.findMany({ where: { dailyLogId: l.dailyLogId! }, select: { quantityKg: true, unitCostPerKg: true } });
        const cost = layers.reduce((a, x) => a + x.quantityKg * x.unitCostPerKg, 0);
        await tx.dailyLog.update({ where: { id: l.dailyLogId! }, data: { feedCost: cost } });
      }
    }

    await audit('InputReceipt', id, 'edit', userId, r, updated, undefined, tx);
    return updated;
  }, { timeout: 20_000, maxWait: 10_000 });
}

/** Record a payment in the ledger; paid amount and status are derived from it. */
export async function recordReceiptPayment(
  id: string, pay: { amount: number; date: string; method: string; reference?: string; confirmDuplicate?: boolean }, userId: string, siteIds: string[],
) {
  return prisma.$transaction(async (tx) => {
    // Lock the receipt so two simultaneous payments cannot both read the same paid amount.
    await tx.$queryRaw`SELECT id FROM "InputReceipt" WHERE id = ${id} FOR UPDATE`;
    const { r, state } = await load(tx, id, siteIds);
    if (state.voided) throw fail(400, 'This receipt is voided.');
    pay = { ...pay, amount: round2(pay.amount) };
    const plan = planPayment(r.totalAmount, r.paidAmount, pay.amount);
    if (!plan.ok) throw fail(400, plan.message);
    const date = new Date(pay.date);
    if (Number.isNaN(date.getTime())) throw fail(400, 'Invalid payment date');
    if (date.getTime() > Date.now() + 36 * 3_600_000) throw fail(400, 'The payment date cannot be in the future.');
    if (!pay.confirmDuplicate) {
      const earlier = await tx.inputPayment.findMany({ where: { inputId: id, reversedAt: null }, select: { amount: true, method: true, date: true, reference: true, createdAt: true } });
      if (earlier.some(e => isLikelyDuplicatePayment({ amount: pay.amount, method: pay.method, date, reference: pay.reference }, e))) {
        throw Object.assign(new Error('This looks like a payment that was already recorded (same reference, or the same amount just now). If it is a different payment, confirm below.'), { status: 409, code: 'DUPLICATE' });
      }
    }
    const payment = await tx.inputPayment.create({
      data: { inputId: id, date, amount: pay.amount, method: pay.method, reference: pay.reference ?? null, recordedById: userId },
    });
    const updated = await tx.inputReceipt.update({ where: { id }, data: { paidAmount: plan.newPaid, paymentStatus: plan.status } });
    await audit('InputReceipt', id, 'payment', userId, { paidAmount: r.paidAmount, status: r.paymentStatus }, { payment, paidAmount: plan.newPaid, status: plan.status }, undefined, tx);
    return updated;
  });
}

/** Void (never delete) an untouched, unpaid receipt. Removes its stock and excludes it from all costs. */
async function voidReceiptCore(id: string, reason: string, userId: string, siteIds: string[]) {
  return prisma.$transaction(async (tx) => {
    const { r, state } = await load(tx, id, siteIds);
    const plan = planVoid(state, r.feedProduct?.stockKg ?? null);
    if (!plan.ok) throw fail(400, plan.message);
    const updated = await tx.inputReceipt.update({
      where: { id }, data: { voidedAt: new Date(), voidReason: reason, voidedById: userId, remainingQty: 0 },
    });
    if (plan.stockKgDelta !== 0 && r.feedProductId) {
      await tx.feedProduct.update({ where: { id: r.feedProductId }, data: { stockKg: { increment: plan.stockKgDelta } } });
    }
    await audit('InputReceipt', id, 'void', userId, r, { voided: true, reason }, undefined, tx);
    return updated;
  });
}

export async function updateReceipt(id: string, edit: { quantity?: number; unitPrice?: number; deliveryDate?: string }, userId: string, siteIds: string[]) {
  const r = await updateReceiptCore(id, edit, userId, siteIds);
  await refreshClosedSnapshot(r.batchId, userId, siteIds);
  return r;
}

export async function voidReceipt(id: string, reason: string, userId: string, siteIds: string[]) {
  const r = await voidReceiptCore(id, reason, userId, siteIds);
  await refreshClosedSnapshot(r.batchId, userId, siteIds);
  return r;
}

/** Reverse a recorded vendor payment. Kept for audit; paid amount and status are recomputed from the payments that still count. */
export async function reverseReceiptPayment(paymentId: string, reason: string, userId: string, role: string, siteIds: string[]) {
  const why = reasonOk(reason);
  if (!why.ok) throw fail(400, why.message);
  return prisma.$transaction(async (tx) => {
    const pay = await tx.inputPayment.findUnique({ where: { id: paymentId } });
    if (!pay) throw fail(404, 'Payment not found');
    await tx.$queryRaw`SELECT id FROM "InputReceipt" WHERE id = ${pay.inputId} FOR UPDATE`;
    const r = await tx.inputReceipt.findUnique({ where: { id: pay.inputId }, select: { id: true, siteId: true, batchId: true, totalAmount: true, paidAmount: true, paymentStatus: true } });
    if (!r) throw fail(404, 'Receipt not found');
    if (!siteIds.includes(r.siteId)) throw fail(403, 'Forbidden');
    const fresh = await tx.inputPayment.findUnique({ where: { id: paymentId }, select: { reversedAt: true } });
    const can = canReversePayment({ reversedAt: fresh?.reversedAt ?? null }, role);
    if (!can.ok) throw fail(can.message.startsWith('Manager') ? 403 : 409, can.message);

    const all = await tx.inputPayment.findMany({ where: { inputId: pay.inputId }, select: { id: true, amount: true, reversedAt: true } });
    const plan = receiptAfterReversal(r.totalAmount, remainingPaid(all, paymentId));
    await tx.inputPayment.update({ where: { id: paymentId }, data: { reversedAt: new Date(), reversedById: userId, reverseReason: reason.trim() } });
    await tx.inputReceipt.update({ where: { id: r.id }, data: { paidAmount: plan.paidAmount, paymentStatus: plan.status } });
    await audit('InputReceipt', r.id, 'payment_reverse', userId,
      { paidAmount: r.paidAmount, status: r.paymentStatus, paymentId, amount: pay.amount }, { reason: reason.trim(), paidAmount: plan.paidAmount, status: plan.status }, undefined, tx);
    return { receiptId: r.id };
  });
}
