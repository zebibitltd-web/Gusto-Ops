import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { Card } from '@/app/components/Card';
import { SiteFilter } from '@/app/components/SiteFilter';
import { getFeedSettings } from '@/server/services/feed-settings.service';
import { getAnalytics, PIE_KEYS, PIE_LABELS } from '@/server/services/analytics.service';
import { PeriodPicker } from './PeriodPicker';
import { CostPie, RevenueVsCosts } from './AnalyticsCharts';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ site?: string; range?: string; from?: string; to?: string }> }) {
  const q = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const [feedSettings, sites, data] = await Promise.all([
    getFeedSettings(scope.farmId),
    prisma.site.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } }),
    getAnalytics(scope, q.site, q),
  ]);
  const { period, totals: t, buckets, extras: x } = data;
  const slices = PIE_KEYS.map(k => ({ key: k, label: PIE_LABELS[k], amount: t.pie[k] }));

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" mobileOnly />
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="page-title">Financial Analytics</h1>
          <p className="page-subtitle">{period.label} · revenue by sale date, costs by when they were incurred (FIFO feed costing)</p>
        </div>
        <SiteFilter sites={sites} />
      </div>

      <PeriodPicker preset={period.preset} from={period.from} to={period.to} />

      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-2">Financials</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Revenue (sales)" value={naira(t.revenue)} sub={`${naira(t.collected)} cash collected`} trend="up" />
        <Card label="Total Costs" value={naira(t.totalCosts)} sub={t.estimated > 0 ? `Incl. ${naira(t.estimated)} estimated` : 'Batch costs + overhead'} trend="down" />
        <Card label="Net Profit" value={naira(t.net)} sub="Own farm + brokerage − costs" trend={t.net > 0 ? 'up' : 'down'} />
        <Card label="Cost per Kg" value={naira(x.costPerKg)} sub="Batches harvested in period" />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <section className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-3">Where the money went</h2>
          <CostPie slices={slices} />
        </section>
        <section className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-3">Revenue vs costs</h2>
          <RevenueVsCosts buckets={buckets} />
        </section>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Own Farm Revenue" value={naira(t.ownRevenue)} sub="Sales dated in period" />
        <Card label="Trading Volume" value={naira(t.tradingRevenue)} sub="Aggregated & brokered sales" />
        <Card label="Brokerage Margin" value={naira(t.brokerage)} sub="Your commission" />
        <Card label="Owed by Buyers" value={naira(x.outstanding)} sub="Unpaid balance today (all dates)" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Overhead Expenses" value={naira(x.overheadExpenses)} sub={x.feedWriteOffs !== 0 ? 'Pond & general expenses' : 'Approved, in period'} />
        <Card label="Unallocated Inputs" value={naira(x.unallocatedInputs)} sub="Non-feed supplies, no batch" />
        <Card label="Feed in Stock" value={naira(x.feedInventory)} sub="Inventory at cost today (not a cost yet)" />
        <Card label="Feed Write-offs" value={naira(x.feedWriteOffs)} sub="Shrinkage and spoilage" />
      </div>

      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-500 mt-8 mb-2">Operational Metrics</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card label="Average FCR" value={x.avgFcr.toFixed(2)} sub={`Target: ${feedSettings.fcrTargetGrowout.toFixed(2)} · batches closed in period`} trend={x.avgFcr > 0 && x.avgFcr <= feedSettings.fcrTargetGrowout * feedSettings.fcrAlertMultiplier ? 'up' : 'down'} />
        <Card label="Break-even Price" value={naira(x.breakEvenPerKg)} sub="Total cost per kg harvested, batches closed in period" />
        <Card label="Average Survival" value={`${x.avgSurvival.toFixed(1)}%`} sub="Batches closed in period" />
        <Card label="Harvested" value={`${Math.round(x.harvestedKg).toLocaleString('en-US')} kg`} sub={`${x.fishHarvested.toLocaleString('en-US')} fish in period`} />
        <Card label="Batches Closed" value={x.closedCount.toString()} sub="In period" />
      </div>

      <p className="text-xs text-slate-500">
        Monthly rent and power bills are spread evenly over the days of the month, so partial months and weekly bars add up exactly.
        Revenue counts approved sales on their sale date; cash collected counts payments on the day they were received.
      </p>
    </div>
  );
}
