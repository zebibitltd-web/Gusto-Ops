import { getSessionScope } from '@/lib/sites';
import { getFarmAnalytics } from '@/app/actions/analytics';
import { redirect } from 'next/navigation';
import { Card } from '@/app/components/Card';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function AnalyticsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const data = await getFarmAnalytics();
  if (!data) return null;

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header flex items-center justify-between">
        <div>
          <h1 className="page-title">Farm Analytics</h1>
          <p className="page-subtitle">Historical performance and key metrics</p>
        </div>
        <Link href="/dashboard" className="btn-secondary">Back to Dashboard</Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Total Revenue" value={`₦${data.revenue.toLocaleString('en-US')}`} sub="Lifetime collected" trend="up" />
        <Card label="Total Costs" value={`₦${data.expenses.toLocaleString('en-US')}`} sub="Inputs & Expenses" trend="down" />
        <Card label="Net Profit" value={`₦${data.profit.toLocaleString('en-US')}`} sub="Revenue - Costs" trend={data.profit > 0 ? 'up' : 'down'} />
        <Card label="Cost per Kg" value={`₦${Math.round(data.avgCostPerKg).toLocaleString('en-US')}`} sub="Average production cost" />
      </div>

      <h2 className="text-lg font-semibold text-slate-900 mt-8 mb-4 border-b border-slate-200 pb-2">Operational Metrics</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Average FCR" value={data.avgFcr.toFixed(2)} sub="Target: 1.20" trend={data.avgFcr < 1.3 ? 'up' : 'down'} />
        <Card label="Average Survival" value={`${data.avgSurvival.toFixed(1)}%`} sub="Across closed batches" />
        <Card label="Total Harvested" value={`${data.totalHarvestedKg.toLocaleString('en-US')} kg`} sub={`${data.totalFishHarvested.toLocaleString('en-US')} fish`} />
        <Card label="Batches Completed" value={data.closedBatchCount.toString()} sub="Historical data set" />
      </div>
    </div>
  );
}
