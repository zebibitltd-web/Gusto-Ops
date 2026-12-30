import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { lineAmount } from '@/lib/finance/money';
import { canVoidSale, planHarvestUndo, planHarvestWeight, scaleLines, VOID_PREFIX } from '@/lib/finance/sale-void';
import { harvestWeightCheck } from '@/lib/finance/sale-guards';
import { getBatchFeedState } from './batch-state.service';
import { computeCloseOut } from './closeout.service';

const fail = (status: number, message: string, code?: string) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
const refreshClosed = (batchId: string | null | undefined, status: string | null | undefined, userId: string, siteIds: string[]) =>
  batchId && status === 'CLOSED' ? computeCloseOut(batchId, userId, siteIds, 0, { refresh: true }).catch(() => null) : Promise.resolve(null);

/**
 * Void an approved sale. It stays on record (invoice number kept) as REJECTED "Voided: reason", so revenue, stock, credit and
 * overdue checks ignore it. Payments must be reversed first. A pond-side harvest created only for this sale is removed with it.
 */
export async function voidSale(saleId: string, reason: string, userId: string, role: string, siteIds: string[]) {
  const out = await prisma.$transaction(async (tx) => {
    const found = await tx.sale.findUnique({ where: { id: saleId }, select: { id: true } });
    if (!found) throw fail(404, 'Sale not found');
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} FOR UPDATE`;
    const sale = await tx.sale.findUnique({ where: { id: saleId }, include: { batch: { select: { id: true, status: true, pond: { select: { siteId: true } } } } } });
    if (!sale) throw fail(404, 'Sale not found');
    const scopeSite = sale.batch ? sale.batch.pond.siteId : sale.referralSiteId;
    if (!scopeSite || !siteIds.includes(scopeSite)) throw fail(403, 'Forbidden');

    const livePayments = await tx.payment.count({ where: { saleId, reversedAt: null } });
    const can = canVoidSale({ role, status: sale.status, livePayments, batchStatus: sale.batch?.status ?? null, reason });
    if (!can.ok) throw fail(can.status, can.message);

    let harvestRemoved = false;
    if (sale.harvestId && sale.batchId) {
      const h = await tx.harvestEvent.findUnique({
        where: { id: sale.harvestId },
        include: { sales: { select: { id: true, status: true } }, _count: { select: { costs: true } } },
      });
      if (h) {
        const otherLive = h.sales.filter(s => s.id !== saleId && s.status !== 'REJECTED').length;
        const otherHarvests = await tx.harvestEvent.count({ where: { batchId: sale.batchId, id: { not: h.id } } });
        const plan = planHarvestUndo({ method: h.method, otherLiveSales: otherLive, costCount: h._count.costs }, otherHarvests, sale.batch?.status ?? null);
        if (plan.removeHarvest) {
          await tx.sale.update({ where: { id: saleId }, data: { harvestId: null } });
          await tx.harvestEvent.delete({ where: { id: h.id } });
          if (plan.reopenBatch) await tx.batch.updateMany({ where: { id: sale.batchId, status: 'HARVESTING' }, data: { status: 'ACTIVE' } });
          await audit('HarvestEvent', h.id, 'remove_with_voided_sale', userId, { fishCount: h.fishCount, liveWeightKg: h.liveWeightKg, saleId }, null, undefined, tx);
          harvestRemoved = true;
        }
      }
    }

    const updated = await tx.sale.update({
      where: { id: saleId },
      data: { status: 'REJECTED', rejectionReason: `${VOID_PREFIX}${reason.trim()}`.slice(0, 500), paidAmount: 0 },
    });
    await audit('Sale', saleId, 'void', userId,
      { status: sale.status, totalAmount: sale.totalAmount, invoiceNo: sale.invoiceNo }, { status: 'REJECTED', reason: reason.trim(), harvestRemoved }, undefined, tx);
    return { sale: updated, harvestRemoved, batchId: sale.batchId, batchStatus: sale.batch?.status ?? null };
  }, { timeout: 20_000, maxWait: 10_000 });
  await refreshClosed(out.batchId, out.batchStatus, userId, siteIds);
  return out;
}

/** Correct the live weight of a harvest (wrong scale reading, typo). Grade lines scale with it; sales already invoiced cap how low it can go. */
export async function correctHarvestWeight(
  input: { harvestId: string; liveWeightKg: number; reason: string; confirmWeight?: boolean }, userId: string, role: string, siteIds: string[],
) {
  const pre = await prisma.harvestEvent.findUnique({ where: { id: input.harvestId }, include: { batch: { select: { status: true, pond: { select: { siteId: true } } } } } });
  if (!pre) throw fail(404, 'Harvest not found');
  if (!siteIds.includes(pre.batch.pond.siteId)) throw fail(403, 'Forbidden');
  const newKg = Math.round(input.liveWeightKg * 100) / 100;

  if (!input.confirmWeight && ['OWNER', 'MANAGER'].includes(role) && newKg > 0) {
    const st = await getBatchFeedState(pre.batchId).catch(() => null);
    const w = harvestWeightCheck((newKg * 1000) / Math.max(pre.fishCount, 1), st?.weight.weightG ?? null, pre.type);
    if (!w.ok) throw fail(409, w.message ?? 'Check the weight.', 'WEIGHT_CHECK');
  }

  const out = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${pre.batchId} FOR UPDATE`;
    const h = await tx.harvestEvent.findUnique({ where: { id: input.harvestId }, include: { lines: { orderBy: { id: 'asc' } } } });
    if (!h) throw fail(404, 'Harvest not found');
    const live = { not: 'REJECTED' as const };
    const [onHarvest, batchHarvested, batchSold] = await Promise.all([
      tx.saleLine.aggregate({ where: { sale: { harvestId: h.id, status: live } }, _sum: { weightKg: true } }),
      tx.harvestEvent.aggregate({ where: { batchId: h.batchId }, _sum: { liveWeightKg: true } }),
      tx.saleLine.aggregate({ where: { sale: { batchId: h.batchId, status: live } }, _sum: { weightKg: true } }),
    ]);
    const plan = planHarvestWeight({
      role, reason: input.reason, oldKg: h.liveWeightKg, newKg, fishCount: h.fishCount,
      soldOnHarvestKg: onHarvest._sum.weightKg ?? 0, batchHarvestedKg: batchHarvested._sum.liveWeightKg ?? 0,
      batchSoldKg: batchSold._sum.weightKg ?? 0, batchStatus: pre.batch.status,
    });
    if (!plan.ok) throw fail(plan.status, plan.message);
    if (plan.unchanged) throw fail(400, 'The weight is the same as recorded.');

    const w = scaleLines(h.lines, plan.factor, newKg);
    for (let i = 0; i < h.lines.length; i++) {
      await tx.harvestLine.update({ where: { id: h.lines[i].id }, data: { weightKg: w[i], lineTotal: lineAmount(w[i], h.lines[i].unitPrice) } });
    }
    const updated = await tx.harvestEvent.update({
      where: { id: h.id },
      data: {
        liveWeightKg: newKg, avgWeightG: plan.avgWeightG,
        notes: `${h.notes ? h.notes + ' | ' : ''}Weight corrected from ${h.liveWeightKg} kg to ${newKg} kg: ${input.reason.trim()}`.slice(0, 1000),
      },
    });
    await audit('HarvestEvent', h.id, 'correct_weight', userId,
      { liveWeightKg: h.liveWeightKg, avgWeightG: h.avgWeightG }, { liveWeightKg: newKg, avgWeightG: plan.avgWeightG, reason: input.reason.trim() }, undefined, tx);
    return updated;
  }, { timeout: 20_000, maxWait: 10_000 });
  await refreshClosed(pre.batchId, pre.batch.status, userId, siteIds);
  return out;
}
