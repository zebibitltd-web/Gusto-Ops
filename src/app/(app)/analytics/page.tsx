import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { Card } from '@/app/components/Card';
import { SiteFilter } from '@/app/components/SiteFilter';
import { getBatchCosts } from '@/server/services/cost.service';
import { getFeedSettings } from '@/server/services/feed-settings.service';

export const dynamic = 'force-dynamic';

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const { site } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const feedSettings = await getFeedSettings(scope.farmId);
  const sites = await prisma.site.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } });
  const targetSiteIds = site && scope.siteIds.includes(site) ? [site] : scope.siteIds;
  const siteBatch = { pond: { site: { id: { in: targetSiteIds } } }, isTest: false };

  const [ownSales, tradingSales, expenses, unallocatedInputs, feedStock, batches, harvestByBatch, sharedEvents, writeOffs] = await Promise.all([
    prisma.sale.aggregate({ where: { saleType: 'OWN_FARM', status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] }, batch: siteBatch }, _sum: { totalAmount: true, paidAmount: true } }),
    prisma.sale.aggregate({ where: { saleType: { in: ['AGGREGATED', 'BROKERED'] }, status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] }, referralSiteId: { in: targetSiteIds } }, _sum: { totalAmount: true, paidAmount: true, brokerageFee: true } }),
    prisma.expense.aggregate({ where: { farmId: scope.farmId, status: 'APPROVED', OR: [{ siteId: { in: targetSiteIds } }, { siteId: null }] }, _sum: { amount: true } }),
    // Non-feed purchases not tied to any batch (site-level supplies): a real cost, but not a batch cost.
    prisma.inputReceipt.aggregate({ where: { siteId: { in: targetSiteIds }, batchId: null, voidedAt: null, itemType: { not: 'FEED' } }, _sum: { totalAmount: true } }),
    // Feed bought but not yet fed out is inventory (an asset), not a cost.
    prisma.inputReceipt.findMany({ where: { siteId: { in: targetSiteIds }, itemType: 'FEED', voidedAt: null, remainingQty: { gt: 0 } }, select: { remainingQty: true, unitPrice: true } }),
    prisma.batch.findMany({ where: siteBatch, select: { id: true, status: true, closeOut: { select: { finalFcr: true, finalSurvivalPct: true } } } }),
    prisma.harvestEvent.groupBy({ by: ['batchId'], where: { batch: siteBatch }, _sum: { liveWeightKg: true, fishCount: true } }),
    // Site expenses (e.g. diesel) with no active pond that day stay as overhead instead of vanishing.
    prisma.sharedExpense.findMany({ where: { siteId: { in: targetSiteIds }, status: 'ACTIVE' }, select: { amount: true, allocatedAmount: true } }),
    // Feed written off in stock counts (shrinkage/spoilage): a real cost that belongs to no batch.
    prisma.feedConsumption.findMany({ where: { kind: 'WRITE_OFF', receipt: { siteId: { in: targetSiteIds } } }, select: { quantityKg: true, unitCostPerKg: true } }),
  ]);

  const { byBatch, attributedPondExpenses } = await getBatchCosts(batches.map(b => b.id));

  let batchCostTotal = 0, estimated = 0, feedCost = 0, stockCost = 0, utilityCost = 0, otherBatchCost = 0;
  for (const bd of byBatch.values()) {
    batchCostTotal += bd.total; estimated += bd.estimatedTotal;
    for (const l of bd.lines) {
      if (l.key.startsWith('feed')) feedCost += l.amount;
      else if (l.key === 'fingerlings') stockCost += l.amount;
      else if (l.key.startsWith('bill_')) utilityCost += l.amount;
      else otherBatchCost += l.amount;
    }
  }

  const ownRevenue = ownSales._sum.totalAmount ?? 0;
  const tradingRevenue = tradingSales._sum.totalAmount ?? 0;
  const brokerageRevenue = tradingSales._sum.brokerageFee ?? 0;
  const totalRevenue = ownRevenue + tradingRevenue;
  const collected = (ownSales._sum.paidAmount ?? 0) + (tradingSales._sum.paidAmount ?? 0);

  // Overhead = approved expenses that are not already inside a batch's cost.
  const unallocatedShared = sharedEvents.reduce((a, e) => a + Math.max(e.amount - e.allocatedAmount, 0), 0);
  const feedWriteOffs = writeOffs.reduce((a, w) => a + w.quantityKg * w.unitCostPerKg, 0);
  const overhead = Math.max((expenses._sum.amount ?? 0) - attributedPondExpenses, 0) + unallocatedShared + feedWriteOffs;
  const unallocated = unallocatedInputs._sum.totalAmount ?? 0;
  const totalCosts = batchCostTotal + overhead + unallocated;
  const netProfit = ownRevenue + brokerageRevenue - totalCosts;
  const feedInventory = feedStock.reduce((a, r) => a + (r.remainingQty ?? 0) * r.unitPrice, 0);

  const closed = batches.filter(b => b.closeOut);
  const avgFcr = closed.length ? closed.reduce((a, b) => a + b.closeOut!.finalFcr, 0) / closed.length : 0;
  const avgSurvival = closed.length ? closed.reduce((a, b) => a + b.closeOut!.finalSurvivalPct, 0) / closed.length : 0;

  const totalHarvestedKg = harvestByBatch.reduce((a, h) => a + (h._sum.liveWeightKg ?? 0), 0);
  const totalFishHarvested = harvestByBatch.reduce((a, h) => a + (h._sum.fishCount ?? 0), 0);
  // Cost per kg only over batches that have actually harvested, so running batches don't distort it.
  const harvestedIds = new Set(harvestByBatch.filter(h => (h._sum.liveWeightKg ?? 0) > 0).map(h => h.batchId));
  const harvestedCost = [...byBatch.entries()].filter(([id]) => harvestedIds.has(id)).reduce((a, [, bd]) => a + bd.total, 0);
  const avgCostPerKg = totalHarvestedKg > 0 ? harvestedCost / totalHarvestedKg : 0;

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="page-title">Financial Analytics</h1>
          <p className="page-subtitle">Revenue, costs, and trading margins (accrual basis, FIFO feed costing)</p>
        </div>
        <SiteFilter sites={sites} />
      </div>

      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-2">Financials</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Total Revenue" value={naira(totalRevenue)} sub={`${naira(collected)} collected`} trend="up" />
        <Card label="Total Costs" value={naira(totalCosts)} sub={estimated > 0 ? `Incl. ${naira(estimated)} estimated` : 'Batch costs + overhead'} trend="down" />
        <Card label="Net Profit" value={naira(netProfit)} sub="Own Farm + Brokerage - Costs" trend={netProfit > 0 ? 'up' : 'down'} />
        <Card label="Cost per Kg" value={naira(avgCostPerKg)} sub="Batches with harvests" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
        <Card label="Feed (FIFO)" value={naira(feedCost)} sub="Consumed by batches" />
        <Card label="Fingerlings" value={naira(stockCost)} sub="Stocking cost" />
        <Card label="Utilities" value={naira(utilityCost)} sub="Rent, power, diesel" />
        <Card label="Other Batch Costs" value={naira(otherBatchCost)} sub="Inputs, harvest, pond expenses" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
        <Card label="Overhead Expenses" value={naira(overhead)} sub={feedWriteOffs !== 0 ? `Incl. ${naira(feedWriteOffs)} feed write-offs` : 'Approved, not tied to a batch'} />
        <Card label="Unallocated Inputs" value={naira(unallocated)} sub="Non-feed supplies, no batch" />
        <Card label="Feed in Stock" value={naira(feedInventory)} sub="Inventory at cost (not a cost yet)" />
        <Card label="Own Farm Revenue" value={naira(ownRevenue)} sub="From harvested ponds" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
        <Card label="Trading Volume" value={naira(tradingRevenue)} sub="Aggregated & Brokered Sales" />
        <Card label="Brokerage Margin" value={naira(brokerageRevenue)} sub="Your actual commission" />
      </div>

      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mt-8 mb-2">Operational Metrics</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Average FCR" value={avgFcr.toFixed(2)} sub={`Target: ${feedSettings.fcrTargetGrowout.toFixed(2)}`} trend={avgFcr > 0 && avgFcr <= feedSettings.fcrTargetGrowout * feedSettings.fcrAlertMultiplier ? 'up' : 'down'} />
        <Card label="Average Survival" value={`${avgSurvival.toFixed(1)}%`} sub="Across closed batches" />
        <Card label="Total Harvested" value={`${totalHarvestedKg.toLocaleString('en-US')} kg`} sub={`${totalFishHarvested.toLocaleString('en-US')} fish`} />
        <Card label="Batches Completed" value={closed.length.toString()} sub="Historical data set" />
      </div>
    </div>
  );
}
