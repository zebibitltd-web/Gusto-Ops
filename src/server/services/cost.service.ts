import { prisma } from '@/lib/prisma';
import { buildCostBreakdown, type CostBreakdown } from '@/lib/finance/cost-breakdown';

export interface BatchCosts {
  byBatch: Map<string, CostBreakdown>;
  /** Σ approved pond-expenses already attributed to a batch (so overhead can exclude them). */
  attributedPondExpenses: number;
}

/**
 * Loads everything needed and returns one breakdown per batch, using bulk queries
 * (a fixed number of round-trips regardless of how many batches are asked for).
 */
export async function getBatchCosts(batchIds: string[]): Promise<BatchCosts> {
  const byBatch = new Map<string, CostBreakdown>();
  if (batchIds.length === 0) return { byBatch, attributedPondExpenses: 0 };

  const [batches, receipts, logs, estLayers, costRecords, harvestCosts, bills] = await Promise.all([
    prisma.batch.findMany({
      where: { id: { in: batchIds } },
      select: {
        id: true, pondId: true, stockingDate: true, closedAt: true,
        feedProduct: { select: { costPerKg: true } },
        onboarding: { select: { priorFeedKg: true } },
      },
    }),
    prisma.inputReceipt.findMany({
      where: { batchId: { in: batchIds }, voidedAt: null },
      select: { batchId: true, itemType: true, isBackfill: true, unit: true, quantity: true, totalAmount: true },
    }),
    prisma.dailyLog.findMany({
      where: { batchId: { in: batchIds } },
      select: { batchId: true, feedActualKg: true, feedCost: true, feedProductId: true },
    }),
    prisma.feedConsumption.findMany({
      where: { batchId: { in: batchIds }, isEstimate: true },
      select: { batchId: true, quantityKg: true, unitCostPerKg: true },
    }),
    prisma.costRecord.findMany({ where: { batchId: { in: batchIds } }, select: { batchId: true, category: true, amount: true } }),
    prisma.harvestCost.findMany({ where: { harvest: { batchId: { in: batchIds } } }, select: { amount: true, harvest: { select: { batchId: true } } } }),
    prisma.pondBill.findMany({ where: { batchId: { in: batchIds } }, select: { batchId: true, type: true, amount: true } }),
  ]);

  const productIds = [...new Set(logs.map(l => l.feedProductId).filter((x): x is string => !!x))];
  const products = productIds.length
    ? await prisma.feedProduct.findMany({ where: { id: { in: productIds } }, select: { id: true, costPerKg: true } })
    : [];
  const productCost = new Map(products.map(p => [p.id, p.costPerKg]));

  // Approved pond-tagged expenses are attributed to the batch that occupied the pond on that date.
  const pondIds = [...new Set(batches.map(b => b.pondId))];
  const expenses = await prisma.expense.findMany({
    where: { status: 'APPROVED', pondId: { in: pondIds } },
    select: { pondId: true, amount: true, date: true },
  });
  const expenseByBatch = new Map<string, number>();
  let attributedPondExpenses = 0;
  for (const e of expenses) {
    const owner = batches.find(b =>
      b.pondId === e.pondId && e.date >= b.stockingDate && (!b.closedAt || e.date <= b.closedAt));
    if (!owner) continue;
    expenseByBatch.set(owner.id, (expenseByBatch.get(owner.id) ?? 0) + e.amount);
    attributedPondExpenses += e.amount;
  }

  for (const b of batches) {
    const feedCostPerKg = b.feedProduct?.costPerKg ?? 0;
    byBatch.set(b.id, buildCostBreakdown({
      batchFeedCostPerKg: feedCostPerKg,
      receipts: receipts.filter(r => r.batchId === b.id),
      logs: logs.filter(l => l.batchId === b.id).map(l => ({
        feedActualKg: l.feedActualKg, feedCost: l.feedCost,
        productCostPerKg: l.feedProductId ? (productCost.get(l.feedProductId) ?? null) : null,
      })),
      estimatedLayerCost: estLayers.filter(x => x.batchId === b.id).reduce((a, x) => a + x.quantityKg * x.unitCostPerKg, 0),
      costRecords: costRecords.filter(c => c.batchId === b.id),
      harvestCosts: harvestCosts.filter(h => h.harvest.batchId === b.id).reduce((a, h) => a + h.amount, 0),
      bills: bills.filter(x => x.batchId === b.id),
      pondExpenses: expenseByBatch.get(b.id) ?? 0,
      onboardingPriorFeedKg: b.onboarding?.priorFeedKg ?? 0,
    }));
  }
  return { byBatch, attributedPondExpenses };
}

export async function getBatchCost(batchId: string): Promise<CostBreakdown> {
  const { byBatch } = await getBatchCosts([batchId]);
  const r = byBatch.get(batchId);
  if (!r) throw Object.assign(new Error('Batch not found'), { status: 404 });
  return r;
}
