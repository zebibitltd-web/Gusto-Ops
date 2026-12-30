import { weightedMean } from '@/lib/finance/money';
import { prisma } from '@/lib/prisma';
import { todayLagos } from '@/lib/utils/date-input';
import { resolvePeriod, buildBuckets, inWindow, type Period, type Window } from '@/lib/finance/period';
import { loadCostData, costsInWindow, type CostData } from './cost.service';

export const PIE_KEYS = ['feed', 'fingerlings', 'utilities', 'expenses', 'other'] as const;
export type PieKey = typeof PIE_KEYS[number];
export const PIE_LABELS: Record<PieKey, string> = {
  feed: 'Feed', fingerlings: 'Fingerlings', utilities: 'Rent, power and diesel',
  expenses: 'Pond and general expenses', other: 'Medication, inputs and other',
};

export interface PeriodTotals {
  revenue: number; ownRevenue: number; tradingRevenue: number; brokerage: number;
  collected: number;
  /** Cost by category, all on the same basis as the batch cost engine. */
  pie: Record<PieKey, number>;
  totalCosts: number; estimated: number;
  /** Own-farm revenue + brokerage margin − costs. */
  net: number;
}

export interface AnalyticsData {
  period: Period;
  totals: PeriodTotals;
  buckets: { label: string; revenue: number; collected: number; costs: number }[];
  extras: {
    outstanding: number; feedInventory: number;
    harvestedKg: number; fishHarvested: number; costPerKg: number;
    avgFcr: number; breakEvenPerKg: number; avgSurvival: number; closedCount: number;
    feedWriteOffs: number; overheadExpenses: number; unallocatedInputs: number;
  };
}

interface Loaded {
  costData: CostData;
  sales: { saleType: string; totalAmount: number; brokerageFee: number; date: Date }[];
  payments: { amount: number; date: Date }[];
  expenses: { amount: number; date: Date }[];
  shared: { amount: number; allocatedAmount: number; date: Date }[];
  writeOffs: { quantityKg: number; unitCostPerKg: number; createdAt: Date }[];
  inputs: { totalAmount: number; deliveryDate: Date }[];
}

function totalsFor(L: Loaded, w: Window): PeriodTotals {
  const sales = L.sales.filter(s => inWindow(s.date, w));
  const ownRevenue = sales.filter(s => s.saleType === 'OWN_FARM').reduce((a, s) => a + s.totalAmount, 0);
  const tradingRevenue = sales.filter(s => s.saleType !== 'OWN_FARM').reduce((a, s) => a + s.totalAmount, 0);
  const brokerage = sales.filter(s => s.saleType !== 'OWN_FARM').reduce((a, s) => a + s.brokerageFee, 0);
  const collected = L.payments.filter(p => inWindow(p.date, w)).reduce((a, p) => a + p.amount, 0);

  const { byBatch, attributedPondExpenses } = costsInWindow(L.costData, w);
  const pie: Record<PieKey, number> = { feed: 0, fingerlings: 0, utilities: 0, expenses: 0, other: 0 };
  let batchTotal = 0, estimated = 0;
  for (const bd of byBatch.values()) {
    batchTotal += bd.total; estimated += bd.estimatedTotal;
    for (const l of bd.lines) {
      if (l.key.startsWith('feed')) pie.feed += l.amount;
      else if (l.key === 'fingerlings') pie.fingerlings += l.amount;
      else if (l.key.startsWith('bill_')) pie.utilities += l.amount;
      else if (l.key === 'pond_expenses') pie.expenses += l.amount;
      else pie.other += l.amount;
    }
  }
  // Costs that belong to no batch: general approved expenses, site expenses with no active pond, feed write-offs, loose supplies.
  const expensesAll = L.expenses.filter(e => inWindow(e.date, w)).reduce((a, e) => a + e.amount, 0);
  const generalExpenses = Math.max(expensesAll - attributedPondExpenses, 0);
  const sharedLeft = L.shared.filter(e => inWindow(e.date, w)).reduce((a, e) => a + Math.max(e.amount - e.allocatedAmount, 0), 0);
  const writeOffs = L.writeOffs.filter(x => inWindow(x.createdAt, w)).reduce((a, x) => a + x.quantityKg * x.unitCostPerKg, 0);
  const loose = L.inputs.filter(i => inWindow(i.deliveryDate, w)).reduce((a, i) => a + i.totalAmount, 0);
  pie.expenses += generalExpenses + sharedLeft;
  pie.feed += writeOffs;
  pie.other += loose;

  const totalCosts = batchTotal + generalExpenses + sharedLeft + writeOffs + loose;
  return {
    revenue: ownRevenue + tradingRevenue, ownRevenue, tradingRevenue, brokerage, collected, pie, totalCosts, estimated,
    net: ownRevenue + brokerage - totalCosts,
  };
}

export async function getAnalytics(
  scope: { farmId: string; siteIds: string[] },
  siteFilter: string | undefined,
  q: { range?: string; from?: string; to?: string },
): Promise<AnalyticsData> {
  const siteIds = siteFilter && scope.siteIds.includes(siteFilter) ? [siteFilter] : scope.siteIds;
  const siteBatch = { pond: { site: { id: { in: siteIds } } }, isTest: false };

  const [earliestBatch, batches] = await Promise.all([
    prisma.batch.findFirst({ where: siteBatch, orderBy: { stockingDate: 'asc' }, select: { stockingDate: true } }),
    prisma.batch.findMany({ where: siteBatch, select: { id: true, closeOut: { select: { finalFcr: true, finalSurvivalPct: true, closeDate: true, totalHarvestedKg: true, totalCost: true } } } }),
  ]);
  const today = todayLagos();
  const period = resolvePeriod(q, today, earliestBatch?.stockingDate.toISOString().slice(0, 10));
  const range = period.window;
  const dateIn = { gte: range.from, lt: range.toExclusive };
  const saleScope = { OR: [{ batch: siteBatch }, { saleType: { in: ['AGGREGATED', 'BROKERED'] as ('AGGREGATED' | 'BROKERED')[] }, referralSiteId: { in: siteIds } }] };
  const liveSale = { status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] as ('PENDING_APPROVAL' | 'REJECTED')[] } };

  const [costData, sales, payments, expenses, shared, writeOffs, inputs, outstandingRows, feedStock, harvests] = await Promise.all([
    loadCostData(batches.map(b => b.id)),
    prisma.sale.findMany({ where: { ...liveSale, ...saleScope, date: dateIn }, select: { saleType: true, totalAmount: true, brokerageFee: true, date: true } }),
    prisma.payment.findMany({ where: { date: dateIn, reversedAt: null, sale: { ...liveSale, ...saleScope } }, select: { amount: true, date: true } }),
    prisma.expense.findMany({ where: { farmId: scope.farmId, status: 'APPROVED', date: dateIn, OR: [{ siteId: { in: siteIds } }, { siteId: null }] }, select: { amount: true, date: true } }),
    prisma.sharedExpense.findMany({ where: { siteId: { in: siteIds }, status: 'ACTIVE', date: dateIn }, select: { amount: true, allocatedAmount: true, date: true } }),
    prisma.feedConsumption.findMany({ where: { kind: 'WRITE_OFF', receipt: { siteId: { in: siteIds } }, createdAt: dateIn }, select: { quantityKg: true, unitCostPerKg: true, createdAt: true } }),
    prisma.inputReceipt.findMany({ where: { siteId: { in: siteIds }, batchId: null, voidedAt: null, itemType: { not: 'FEED' }, deliveryDate: dateIn }, select: { totalAmount: true, deliveryDate: true } }),
    // Not period-bound: what customers still owe right now.
    prisma.sale.findMany({ where: { ...liveSale, ...saleScope, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } }, select: { totalAmount: true, paidAmount: true } }),
    prisma.inputReceipt.findMany({ where: { siteId: { in: siteIds }, itemType: 'FEED', voidedAt: null, remainingQty: { gt: 0 } }, select: { remainingQty: true, unitPrice: true } }),
    prisma.harvestEvent.groupBy({ by: ['batchId'], where: { batch: siteBatch, date: dateIn }, _sum: { liveWeightKg: true, fishCount: true } }),
  ]);

  const L: Loaded = { costData, sales, payments, expenses, shared, writeOffs, inputs };
  const totals = totalsFor(L, range);
  const buckets = buildBuckets(period).map(b => {
    const t = totalsFor(L, b.window);
    return { label: b.label, revenue: t.revenue, collected: t.collected, costs: t.totalCosts };
  });

  // Cost per kg: lifetime cost of the batches that harvested in this period, over everything they harvested.
  const harvestedIds = harvests.filter(h => (h._sum.liveWeightKg ?? 0) > 0).map(h => h.batchId);
  const lifetime = costsInWindow(costData).byBatch;
  const lifetimeKg = harvestedIds.length
    ? await prisma.harvestEvent.aggregate({ where: { batchId: { in: harvestedIds } }, _sum: { liveWeightKg: true } })
    : null;
  const lifetimeCost = harvestedIds.reduce((a, id) => a + (lifetime.get(id)?.total ?? 0), 0);
  const costPerKg = (lifetimeKg?._sum.liveWeightKg ?? 0) > 0 ? lifetimeCost / (lifetimeKg!._sum.liveWeightKg ?? 1) : 0;

  const closed = batches.filter(b => b.closeOut && inWindow(b.closeOut.closeDate, range));
  const r = (n: number) => Math.round(n);
  return {
    period, totals, buckets,
    extras: {
      outstanding: outstandingRows.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0),
      feedInventory: feedStock.reduce((a, x) => a + (x.remainingQty ?? 0) * x.unitPrice, 0),
      harvestedKg: harvests.reduce((a, h) => a + (h._sum.liveWeightKg ?? 0), 0),
      fishHarvested: harvests.reduce((a, h) => a + (h._sum.fishCount ?? 0), 0),
      costPerKg: r(costPerKg),
      // Weighted by what each batch harvested: a 300 kg batch must not count the same as a 6,000 kg one.
      avgFcr: weightedMean(closed.map(b => ({ value: b.closeOut!.finalFcr, weight: b.closeOut!.totalHarvestedKg }))),
      // Break-even price: what the closed batches cost in total, per kg they harvested.
      breakEvenPerKg: closed.reduce((a, b) => a + b.closeOut!.totalHarvestedKg, 0) > 0 ? r(closed.reduce((a, b) => a + b.closeOut!.totalCost, 0) / closed.reduce((a, b) => a + b.closeOut!.totalHarvestedKg, 0)) : 0,
      avgSurvival: closed.length ? closed.reduce((a, b) => a + b.closeOut!.finalSurvivalPct, 0) / closed.length : 0,
      closedCount: closed.length,
      feedWriteOffs: writeOffs.reduce((a, x) => a + x.quantityKg * x.unitCostPerKg, 0),
      overheadExpenses: totals.pie.expenses,
      unallocatedInputs: inputs.reduce((a, i) => a + i.totalAmount, 0),
    },
  };
}
