import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg, plannedFeedForDay } from '@/lib/automation/feed';
import { daysBetween } from '@/lib/utils/date';
import { getActiveNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { Card } from '@/app/components/Card';
import { AlertsList } from '@/app/components/AlertsList';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batches = await prisma.batch.findMany({
    where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { site: { id: { in: scope.siteIds } } } },
    include: {
      pond: { include: { site: true } },
      checks: { orderBy: { dayNumber: 'desc' }, take: 2 },
      logs: { select: { deaths: true, feedActualKg: true } },
      alerts: { where: { acknowledgedAt: null }, orderBy: { createdAt: 'desc' }, take: 5 },
    },
    orderBy: { createdAt: 'asc' },
  });

  const notices = await getActiveNotices({ farmId: scope.farmId, type: 'DASHBOARD_BANNER', roles: [scope.role as any] }).catch(() => []);

  // ROLE SPECIFIC DATA
  let financials = null;
  let myTasks: any[] = [];

  if (scope.role === 'OWNER' || scope.role === 'MANAGER') {
    const [revenue, expenses, inputCosts] = await Promise.all([
      prisma.sale.aggregate({ where: { batch: { pond: { site: { farmId: scope.farmId } } }, status: { not: 'PENDING_APPROVAL' } }, _sum: { totalAmount: true, paidAmount: true } }),
      prisma.expense.aggregate({ where: { farmId: scope.farmId }, _sum: { amount: true } }),
      prisma.inputReceipt.aggregate({ where: { site: { farmId: scope.farmId } }, _sum: { totalAmount: true } })
    ]);
    financials = {
      totalRevenue: revenue._sum.totalAmount ?? 0,
      collected: revenue._sum.paidAmount ?? 0,
      expenses: expenses._sum.amount ?? 0,
      inputs: inputCosts._sum.totalAmount ?? 0,
    };
  } else if (scope.role === 'FARM_HAND') {
    myTasks = await prisma.task.findMany({
      where: { assignedToId: scope.userId, status: { in: ['PENDING', 'OVERDUE'] } },
      orderBy: { dueAt: 'asc' },
      take: 5
    });
  }

  if (batches.length === 0 && !financials && myTasks.length === 0) {
    return (
      <div className="space-y-6 animate-fade-in">
        <NoticeBanner notices={notices} />
        <div className="card p-12 text-center flex flex-col items-center justify-center">
          <h3 className="text-lg font-semibold text-slate-900">No active batches</h3>
          {scope.role !== 'FARM_HAND' && <Link href="/batches/new" className="btn mt-5">Create Batch</Link>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <NoticeBanner notices={notices} />

      <div className="page-header">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Good day, {scope.role === 'OWNER' ? 'Boss' : scope.role === 'MANAGER' ? 'Manager' : 'Team'}.</h1>
          <p className="text-sm text-slate-500 mt-1">Here is your overview for today.</p>
        </div>
      </div>

      {financials && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card label="Total Revenue" value={`₦${financials.totalRevenue.toLocaleString()}`} sub={`₦${financials.collected.toLocaleString()} collected`} />
          <Card label="Total Expenses" value={`₦${financials.expenses.toLocaleString()}`} sub="Farm-wide operational" />
          <Card label="Input Costs" value={`₦${financials.inputs.toLocaleString()}`} sub="Feed, fingerlings, etc." />
          <Card label="Net Cash" value={`₦${(financials.collected - financials.expenses - financials.inputs).toLocaleString()}`} sub="Collected - Expenses - Inputs" />
        </div>
      )}

      {scope.role === 'FARM_HAND' && myTasks.length > 0 && (
        <div className="card p-5 mb-6">
          <h2 className="font-semibold text-slate-900 mb-3">Your Pending Tasks</h2>
          <ul className="space-y-2">
            {myTasks.map(t => (
              <li key={t.id} className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border border-slate-100">
                <div>
                  <div className="font-medium text-sm text-slate-900">{t.title}</div>
                  <div className="text-xs text-slate-500">Due {new Date(t.dueAt).toLocaleDateString('en-GB')}</div>
                </div>
                <Link href={`/tasks/${t.id}`} className="btn-sm">View</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {batches.map(batch => {
          const day = daysBetween(batch.stockingDate, new Date()) + 1;
          const totalDeaths = batch.logs.reduce((a, l) => a + l.deaths, 0);
          const totalFeed = batch.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
          const survivors = Math.max(batch.fingerlingsStocked - batch.fishTransferredOut - totalDeaths, 0);
          const latest = batch.checks[0];
          const prev = batch.checks[1];
          const mean = latest?.meanWeightG ?? batch.avgStartWeightG;
          const bKg = biomassKg(survivors, mean);
          const intervalSgr = latest && prev ? sgr(prev.meanWeightG, latest.meanWeightG, latest.dayNumber - prev.dayNumber) : 0;
          const gainKg = bKg - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
          const cumFcr = gainKg > 0 ? fcr(totalFeed, gainKg) : 0;
          const plan = plannedFeedForDay(day);
          const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day });
          const openAlerts = batch.alerts.length;

          return (
            <section key={batch.id} className="bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-5 transition-all duration-200 hover:shadow-md">
              <div className="flex items-center justify-between gap-4 flex-wrap border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">{batch.pond.site.code} · Pond {batch.pond.code} · Day {day}</h2>
                  <p className="text-xs text-slate-500 mt-1">Stocked {new Date(batch.stockingDate).toLocaleDateString('en-GB')} · {batch.fingerlingsStocked} fish</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Link href={`/batches/${batch.id}/log`} className="btn-sm">Log Feed</Link>
                  <Link href={`/batches/${batch.id}/growth`} className="btn-sm">Weigh</Link>
                  <Link href={`/batches/${batch.id}`} className="btn-sm bg-slate-900 text-white hover:bg-slate-800">Details</Link>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Card label="Survivors" value={survivors.toString()} sub={`${((survivors / Math.max(batch.fingerlingsStocked, 1)) * 100).toFixed(1)}% survival`} />
                <Card label="Mean weight" value={`${mean.toFixed(0)} g`} sub={intervalSgr ? `SGR ${intervalSgr.toFixed(2)}%/day` : 'No check yet'} />
                <Card label="Biomass" value={`${bKg.toFixed(1)} kg`} />
                <Card label="FCR" value={cumFcr ? cumFcr.toFixed(2) : '—'} sub="Target 1.20" />
              </div>

              <div className="flex items-center justify-between gap-4 text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="badge-info">{plan.pelletMm} mm</span>
                  <span>AM {plan.amKg}kg / PM {plan.pmKg}kg</span>
                </div>
                <div>Recommended: <strong className="text-teal-700">{rec.kg} kg</strong></div>
                {openAlerts > 0 && <Link href="/alerts" className="badge-warning animate-pulse">{openAlerts} alerts</Link>}
              </div>

              {openAlerts > 0 && (
                <div className="pt-2">
                  <AlertsList alerts={batch.alerts} allowAcknowledge />
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
