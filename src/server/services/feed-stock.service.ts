import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import type { Prisma } from '@prisma/client';
import { planFifo } from '@/lib/automation/fifo';
import { kgPerUnit } from '@/lib/finance/receipt-edit';

type Tx = Prisma.TransactionClient;
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const TOL = 0.05; // kg

async function lockProduct(tx: Tx, productId: string, farmId: string) {
  await tx.$queryRaw`SELECT id FROM "FeedProduct" WHERE id = ${productId} FOR UPDATE`;
  const p = await tx.feedProduct.findFirst({ where: { id: productId, farmId } });
  if (!p) throw fail(404, 'Feed product not found');
  return p;
}

const liveReceipts = (tx: Tx, productId: string) =>
  tx.inputReceipt.findMany({
    where: { feedProductId: productId, itemType: 'FEED', voidedAt: null },
    orderBy: [{ deliveryDate: 'asc' }, { recordedAt: 'asc' }],
    include: { feedProduct: { select: { kgPerBag: true } } },
  });

/** kg still sitting in receipt layers (what FIFO can draw from). */
export async function layerKgByProduct(productIds: string[]): Promise<Map<string, number>> {
  const rows = await prisma.inputReceipt.findMany({
    where: { feedProductId: { in: productIds }, itemType: 'FEED', voidedAt: null, remainingQty: { gt: 0 } },
    select: { feedProductId: true, remainingQty: true, unit: true, feedProduct: { select: { kgPerBag: true } } },
  });
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = kgPerUnit({ unit: r.unit, kgPerBag: r.feedProduct?.kgPerBag ?? null });
    m.set(r.feedProductId!, (m.get(r.feedProductId!) ?? 0) + (r.remainingQty ?? 0) * k);
  }
  return m;
}

/** Write feed off the oldest receipts first, recording the cost (shrinkage, spoilage, count corrections). */
async function writeOffFifo(tx: Tx, productId: string, kg: number, costPerKg: number, touchStock: boolean) {
  const receipts = (await liveReceipts(tx, productId)).filter(r => (r.remainingQty ?? 0) > 0);
  const slices = planFifo(
    receipts.map(r => ({ id: r.id, remainingUnits: r.remainingQty ?? 0, unitPrice: r.unitPrice, kgPerUnit: kgPerUnit({ unit: r.unit, kgPerBag: r.feedProduct?.kgPerBag ?? null }) || 1 })),
    kg, costPerKg,
  );
  let cost = 0;
  for (const s of slices) {
    if (s.receiptId) await tx.inputReceipt.update({ where: { id: s.receiptId }, data: { remainingQty: { decrement: s.unitsTaken } } });
    await tx.feedConsumption.create({
      data: { receiptId: s.receiptId, feedProductId: productId, quantityKg: s.quantityKg, unitCostPerKg: s.unitCostPerKg, isEstimate: s.isEstimate, kind: 'WRITE_OFF' },
    });
    cost += s.quantityKg * s.unitCostPerKg;
  }
  if (touchStock) await tx.feedProduct.update({ where: { id: productId }, data: { stockKg: { decrement: kg } } });
  return cost;
}

/** Put feed back on the newest receipts that were consumed (a count found MORE feed than the books show). */
async function restoreToLayers(tx: Tx, productId: string, kg: number) {
  const receipts = (await liveReceipts(tx, productId)).reverse();
  let left = kg;
  let cost = 0;
  for (const r of receipts) {
    if (left <= 1e-9) break;
    const k = kgPerUnit({ unit: r.unit, kgPerBag: r.feedProduct?.kgPerBag ?? null }) || 1;
    const consumedKg = Math.max(r.quantity - (r.remainingQty ?? r.quantity), 0) * k;
    const back = Math.min(consumedKg, left);
    if (back <= 1e-9) continue;
    await tx.inputReceipt.update({ where: { id: r.id }, data: { remainingQty: { increment: back / k } } });
    await tx.feedConsumption.create({
      data: { receiptId: r.id, feedProductId: productId, quantityKg: -back, unitCostPerKg: r.unitPrice / k, isEstimate: false, kind: 'WRITE_OFF' },
    });
    cost -= back * (r.unitPrice / k);
    left -= back;
  }
  if (left > 1e-9) {
    throw fail(400, `That is ${left.toFixed(1)} kg more than all recorded deliveries account for. Record the missing delivery as a receipt first, then set stock.`);
  }
  return cost;
}

/** Physical count correction. Every kg moved is written against the receipt layers and audited with a reason. */
export async function setFeedStock(productId: string, newStockKg: number, reason: string, userId: string, farmId: string) {
  return prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, productId, farmId);
    const delta = Math.round((newStockKg - p.stockKg) * 1000) / 1000;
    let cost = 0;
    if (delta < -TOL) cost = await writeOffFifo(tx, productId, -delta, p.costPerKg, false);
    else if (delta > TOL) cost = await restoreToLayers(tx, productId, delta);
    await tx.feedProduct.update({ where: { id: productId }, data: { stockKg: newStockKg } });
    await audit('FeedProduct', productId, 'adjust_stock', userId, { stockKg: p.stockKg }, { stockKg: newStockKg, deltaKg: delta, writeOffCost: cost, reason }, undefined, tx);
    return { deltaKg: delta, writeOffCost: cost };
  }, { timeout: 20_000, maxWait: 10_000 });
}

/** Bring the receipt layers in line with the product stock total (the count on the shelf is the truth). */
export async function reconcileFeedStock(productId: string, userId: string, farmId: string) {
  return prisma.$transaction(async (tx) => {
    const p = await lockProduct(tx, productId, farmId);
    const layers = (await liveReceipts(tx, productId)).reduce((a, r) =>
      a + Math.max(r.remainingQty ?? 0, 0) * (kgPerUnit({ unit: r.unit, kgPerBag: r.feedProduct?.kgPerBag ?? null }) || 1), 0);
    const drift = Math.round((layers - p.stockKg) * 1000) / 1000;
    if (Math.abs(drift) <= TOL) return { driftKg: 0, writeOffCost: 0 };
    if (drift < 0) {
      throw fail(400, `Stock (${p.stockKg.toFixed(1)} kg) is ${(-drift).toFixed(1)} kg MORE than the receipts show. Record the missing delivery as a receipt.`);
    }
    const cost = await writeOffFifo(tx, productId, drift, p.costPerKg, false);
    await audit('FeedProduct', productId, 'reconcile_stock', userId, { layerKg: layers, stockKg: p.stockKg }, { writtenOffKg: drift, writeOffCost: cost }, undefined, tx);
    return { driftKg: drift, writeOffCost: cost };
  }, { timeout: 20_000, maxWait: 10_000 });
}
