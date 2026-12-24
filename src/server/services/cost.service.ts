import { prisma } from '@/lib/prisma';
import { buildCostBreakdown, type CostBreakdown } from '@/lib/finance/cost-breakdown';

export interface BatchCosts {
  byBatch: Map<string, CostBreakdown>;
  /** Σ approved pond-expenses already attributed to a batch (so overhead can exclude them). */
  attributedPondExpenses: number;
}

import { inWindow, billShare, type Window } from '@/lib/finance/period';

type Rows = Awaited<ReturnType<typeof queryRows>>;

async function queryRows(batchIds: string[]) {
  const [batches, receipts, logs, estLayers, costRecords, harvestCosts, bills] = await Promise.all([
    prisma.batch.findMany({
      where: { id: { in: batchIds } },
      select: {
        id: true, pondId: true, stockingDate: true, closedAt: true,
        feedProduct: { select: { costPerKg: true } },
        onboarding: { select: { priorFeedKg: true, onboardedAt: true } },
      },
    }),
    prisma.inputReceipt.findMany({
      where: { batchId: { in: batchIds }, voidedAt: null },
      select: { batchId: true, itemType: true, isBackfill: true, unit: true, quantity: true, totalAmount: true, deliveryDate: true },
    }),
    prisma.dailyLog.findMany({
      where: { batchId: { in: batchIds } },
      select: { batchId: true, date: true, feedActualKg: true, feedCost: true, feedProductId: true },
    }),
    prisma.feedConsumption.findMany({
      where: { batchId: { in: batchIds }, isEstimate: true },
      select: { batchId: true, quantityKg: true, unitCostPerKg: true, createdAt: true, dailyLog: { select: { date: true } } },
    }),
    prisma.costRecord.findMany({ where: { batchId: { in: batchIds } }, select: { batchId: true, category: true, amount: true, date: true } }),
    prisma.harvestCost.findMany({ where: { harvest: { batchId: { in: batchIds } } }, select: { amount: true, harvest: { select: { batchId: true, date: true } } } }),
    prisma.pondBill.findMany({ where: { batchId: { in: batchIds } }, select: { batchId: true, type: true, amount: true, month: true } }),
  ]);
  return { batches, receipts, logs, estLayers, costRecords, harvestCosts, bills };
}

/** Everything the cost engine needs for a set of batches, loaded once (a fixed number of round-trips). */
export interface CostData {
  rows: Rows;
  productCost: Map<string, number>;
  expenses: { pondId: string | null; amount: number; date: Date }[];
}

export async function loadCostData(batchIds: string[]): Promise<CostData> {
  if (batchIds.length === 0) {
    return { rows: { batches: [], receipts: [], logs: [], estLayers: [], costRecords: [], harvestCosts: [], bills: [] }, productCost: new Map(), expenses: [] };
  }
  const rows = await queryRows(batchIds);
  const productIds = [...new Set(rows.logs.map(l => l.feedProductId).filter((x): x is string => !!x))];
  const products = productIds.length
    ? await prisma.feedProduct.findMany({ where: { id: { in: productIds } }, select: { id: true, costPerKg: true } })
    : [];
  const pondIds = [...new Set(rows.batches.map(b => b.pondId))];
  const expenses = await prisma.expense.findMany({
    where: { status: 'APPROVED', pondId: { in: pondIds } },
    select: { pondId: true, amount: true, date: true },
  });
  return { rows, productCost: new Map(products.map(p => [p.id, p.costPerKg])), expenses };
}

/**
 * One breakdown per batch. With a window, only cost that belongs to that window is counted:
 * dated records by their own date, feed by the log's date, and monthly bills spread evenly over the month's days.
 * Without a window it is the lifetime cost (what closeout and the batch page show).
 */
export function costsInWindow(data: CostData, w?: Window): BatchCosts {
  const byBatch = new Map<string, CostBreakdown>();
  const { batches, receipts, logs, estLayers, costRecords, harvestCosts, bills } = data.rows;
  const keep = (d: Date | null | undefined) => !w || inWindow(d, w);

  const expenseByBatch = new Map<string, number>();
  let attributedPondExpenses = 0;
  for (const e of data.expenses) {
    if (!keep(e.date)) continue;
    const owner = batches.find(b =>
      b.pondId === e.pondId && e.date >= b.stockingDate && (!b.closedAt || e.date <= b.closedAt));
    if (!owner) continue;
    expenseByBatch.set(owner.id, (expenseByBatch.get(owner.id) ?? 0) + e.amount);
    attributedPondExpenses += e.amount;
  }

  for (const b of batches) {
    const feedCostPerKg = b.feedProduct?.costPerKg ?? 0;
    const priorFeedIn = !w || (b.onboarding?.onboardedAt ? inWindow(b.onboarding.onboardedAt, w) : inWindow(b.stockingDate, w));
    byBatch.set(b.id, buildCostBreakdown({
      batchFeedCostPerKg: feedCostPerKg,
      receipts: receipts.filter(r => r.batchId === b.id && keep(r.deliveryDate)),
      logs: logs.filter(l => l.batchId === b.id && keep(l.date)).map(l => ({
        feedActualKg: l.feedActualKg, feedCost: l.feedCost,
        productCostPerKg: l.feedProductId ? (data.productCost.get(l.feedProductId) ?? null) : null,
      })),
      estimatedLayerCost: estLayers
        .filter(x => x.batchId === b.id && keep(x.dailyLog?.date ?? x.createdAt))
        .reduce((a, x) => a + x.quantityKg * x.unitCostPerKg, 0),
      costRecords: costRecords.filter(c => c.batchId === b.id && keep(c.date)),
      harvestCosts: harvestCosts.filter(h => h.harvest.batchId === b.id && keep(h.harvest.date)).reduce((a, h) => a + h.amount, 0),
      bills: bills.filter(x => x.batchId === b.id)
        .map(x => ({ type: x.type, amount: w ? x.amount * billShare(x.month, w) : x.amount }))
        .filter(x => x.amount > 0),
      pondExpenses: expenseByBatch.get(b.id) ?? 0,
      onboardingPriorFeedKg: priorFeedIn ? (b.onboarding?.priorFeedKg ?? 0) : 0,
    }));
  }
  return { byBatch, attributedPondExpenses };
}

export async function getBatchCosts(batchIds: string[]): Promise<BatchCosts> {
  if (batchIds.length === 0) return { byBatch: new Map(), attributedPondExpenses: 0 };
  return costsInWindow(await loadCostData(batchIds));
}

export async function getBatchCost(batchId: string): Promise<CostBreakdown> {
  const { byBatch } = await getBatchCosts([batchId]);
  const r = byBatch.get(batchId);
  if (!r) throw Object.assign(new Error('Batch not found'), { status: 404 });
  return r;
}
