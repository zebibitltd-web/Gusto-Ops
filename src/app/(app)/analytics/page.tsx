import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { Card } from '@/app/components/Card';
import { SiteFilter } from '@/app/components/SiteFilter';

export const dynamic = 'force-dynamic';

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const { site } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const sites = await prisma.site.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } });
  const targetSiteIds = site && scope.siteIds.includes(site) ? [site] : scope.siteIds;

  // Fetch Financials & Trading Separately
  const [ownSales, tradingSales, expenses, inputs, utilities, batches, harvests] = await Promise.all([
    prisma.sale.aggregate({ where: { saleType: 'OWN_FARM', status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] }, batch: { pond: { site: { id: { in: targetSiteIds } } } } }, _sum: { totalAmount: true, paidAmount: true } }),
    prisma.sale.aggregate({ where: { saleType: { in: ['AGGREGATED', 'BROKERED'] }, status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] }, referralSiteId: { in: targetSiteIds } }, _sum: { totalAmount: true, paidAmount: true, brokerageFee: true } }),
    prisma.expense.aggregate({ where: { farmId: scope.farmId, status: 'APPROVED', OR: [{ siteId: { in: targetSiteIds } }, { siteId: null }] }, _sum: { amount: true } }),
    prisma.inputReceipt.aggregate({ where: { site: { id: { in: targetSiteIds } } }, _sum: { totalAmount: true } }),
    prisma.pondBill.aggregate({ where: { pond: { site: { id: { in: targetSiteIds } } } }, _sum: { amount: true } }), // <--- ADDED
    prisma.batch.findMany({ where: { pond: { site: { id: { in: targetSiteIds } } }, status: { in: ['CLOSED', 'ARCHIVED'] } }, include: { closeOut: true } }),
    prisma.harvestEvent.aggregate({ where: { batch: { pond: { site: { id: { in: targetSiteIds } } } } }, _sum: { liveWeightKg: true, fishCount: true } }),
  ]);

  const ownRevenue = ownSales._sum.totalAmount ?? 0;
  const tradingRevenue = tradingSales._sum.totalAmount ?? 0;
  const brokerageRevenue = tradingSales._sum.brokerageFee ?? 0;
  const totalRevenue = ownRevenue + tradingRevenue;
  
  const totalExpenses = expenses._sum.amount ?? 0;
  const totalInputs = inputs._sum.totalAmount ?? 0;
  const totalUtilities = utilities._sum.amount ?? 0; // <--- ADDED
  
  const totalCosts = totalExpenses + totalInputs + totalUtilities; // <--- ADDED
  const netProfit = ownRevenue + brokerageRevenue - totalCosts;

  const closedBatches = batches.filter(b => b.closeOut);
  const avgFcr = closedBatches.length ? closedBatches.reduce((a, b) => a + b.closeOut!.finalFcr, 0) / closedBatches.length : 0;
  const avgSurvival = closedBatches.length ? closedBatches.reduce((a, b) => a + b.closeOut!.finalSurvivalPct, 0) / closedBatches.length : 0;
  
  const totalHarvestedKg = harvests._sum.liveWeightKg ?? 0;
  const avgCostPerKg = totalHarvestedKg > 0 ? totalCosts / totalHarvestedKg : 0;
  const totalFishHarvested = harvests._sum.fishCount ?? 0;

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="page-title">Financial Analytics</h1>
          <p className="page-subtitle">Revenue, costs, and trading margins</p>
        </div>
        <SiteFilter sites={sites} />
      </div>

      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-2">Financials</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Total Revenue" value={`₦${totalRevenue.toLocaleString('en-US')}`} sub={`₦${(ownSales._sum.paidAmount ?? 0) + (tradingSales._sum.paidAmount ?? 0)} collected`} trend="up" />
        <Card label="Total Costs" value={`₦${totalCosts.toLocaleString('en-US')}`} sub="Inputs + Expenses + Utilities" trend="down" />
        <Card label="Net Profit" value={`₦${netProfit.toLocaleString('en-US')}`} sub="Own Farm + Brokerage - Costs" trend={netProfit > 0 ? 'up' : 'down'} />
        <Card label="Cost per Kg" value={`₦${Math.round(avgCostPerKg).toLocaleString('en-US')}`} sub="Average production cost" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
        <Card label="Inputs (Feed/Fingerlings)" value={`₦${totalInputs.toLocaleString('en-US')}`} sub="Direct batch costs" />
        <Card label="Utilities (Rent/Power)" value={`₦${totalUtilities.toLocaleString('en-US')}`} sub="Farm-wide & Pond bills" />
        <Card label="Other Expenses" value={`₦${totalExpenses.toLocaleString('en-US')}`} sub="Approved farm expenses" />
        <Card label="Own Farm Revenue" value={`₦${ownRevenue.toLocaleString('en-US')}`} sub="From harvested ponds" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
        <Card label="Trading Volume" value={`₦${tradingRevenue.toLocaleString('en-US')}`} sub="Aggregated & Brokered Sales" />
        <Card label="Brokerage Margin" value={`₦${brokerageRevenue.toLocaleString('en-US')}`} sub="Your actual commission" />
      </div>

      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mt-8 mb-2">Operational Metrics</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Average FCR" value={avgFcr.toFixed(2)} sub="Target: 1.20" trend={avgFcr < 1.3 ? 'up' : 'down'} />
        <Card label="Average Survival" value={`${avgSurvival.toFixed(1)}%`} sub="Across closed batches" />
        <Card label="Total Harvested" value={`${totalHarvestedKg.toLocaleString('en-US')} kg`} sub={`${totalFishHarvested.toLocaleString('en-US')} fish`} />
        <Card label="Batches Completed" value={closedBatches.length.toString()} sub="Historical data set" />
      </div>
    </div>
  );
}
