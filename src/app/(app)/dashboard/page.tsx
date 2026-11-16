import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg, plannedFeedForDay } from '@/lib/automation/feed';
import { daysBetween, todayUTC } from '@/lib/utils/date';
import { getActiveNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { WeatherWidget } from '@/app/components/WeatherWidget';
import { Card } from '@/app/components/Card';
import { AlertsList } from '@/app/components/AlertsList';
import { CheckInButton } from '@/app/components/CheckInButton';
import { DismissibleBanner } from '@/app/components/DismissibleBanner';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function Dashboard() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const today = todayUTC();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  // Check Attendance for Farm Hand
  let needsCheckIn = false;
  let missedYesterday = false;
  
  if (scope.role === 'FARM_HAND') {
    const [todayLog, yesterdayLog] = await Promise.all([
      prisma.attendanceLog.findUnique({ where: { userId_date: { userId: scope.userId, date: today } } }),
      prisma.attendanceLog.findUnique({ where: { userId_date: { userId: scope.userId, date: yesterday } } })
    ]);
    needsCheckIn = !todayLog;
    missedYesterday = !yesterdayLog;
  }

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

  let financials = null;
  if (scope.role === 'OWNER' || scope.role === 'MANAGER') {
    const [revenue, expenses, inputCosts] = await Promise.all([
      prisma.sale.aggregate({ where: { batch: { pond: { site: { farmId: scope.farmId } } }, status: { not: 'PENDING_APPROVAL' } }, _sum: { totalAmount: true, paidAmount: true } }),
      prisma.expense.aggregate({ where: { farmId: scope.farmId, status: 'APPROVED' }, _sum: { amount: true } }),
      prisma.inputReceipt.aggregate({ where: { site: { farmId: scope.farmId } }, _sum: { totalAmount: true } })
    ]);
    financials = {
      totalRevenue: revenue._sum.totalAmount ?? 0,
      collected: revenue._sum.paidAmount ?? 0,
      expenses: expenses._sum?.amount ?? 0,
      inputs: inputCosts._sum.totalAmount ?? 0,
    };
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <NoticeBanner notices={notices} />
      <WeatherWidget />

      {/* FARM HAND HERO SECTION */}
      {scope.role === 'FARM_HAND' && (
        <div className="space-y-4">
          {missedYesterday && (
            <DismissibleBanner id={`absence_${new Date().toISOString().split("T")[0]}`}>
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800 flex items-center gap-3">
              <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
              <div><strong>Absence Recorded:</strong> You did not check in yesterday. Please ensure you check in daily.</div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {needsCheckIn ? (
              <div className="card p-6 bg-gradient-to-br from-teal-600 to-teal-800 text-white border-0 flex flex-col justify-center">
                <h2 className="text-xl font-bold mb-1">Welcome to your shift!</h2>
                <p className="text-teal-100 text-sm mb-4">Please check in to log your attendance for today.</p>
                <div>
                  <CheckInButton />
                </div>
              </div>
            ) : (
              <div className="card p-6 bg-emerald-50 border-emerald-200 flex flex-col justify-center">
                <h2 className="text-xl font-bold text-emerald-900 mb-1 flex items-center gap-2">
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                  Checked In
                </h2>
                <p className="text-emerald-700 text-sm mb-4">You are marked present for today. Have a great shift!</p>
              </div>
            )}
            
            <div className="card p-6 flex flex-col justify-center">
              <h3 className="font-semibold text-slate-900 text-lg">Need to log an expense?</h3>
              <p className="text-sm text-slate-500 mt-1 mb-4">Record diesel, transport, or repair costs.</p>
              <div>
                <Link href="/expenses" className="btn-secondary">Go to Expenses</Link>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="page-header">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Good day, {scope.role === 'OWNER' ? 'Boss' : scope.role === 'MANAGER' ? 'Manager' : 'Team'}.</h1>
          <p className="text-sm text-slate-500 mt-1">Here is your overview for today.</p>
        </div>
      </div>

      {financials && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card label="Revenue" value={`₦${financials.totalRevenue.toLocaleString('en-US')}`} sub={`₦${financials.collected.toLocaleString('en-US')} collected`} trend="up" />
          <Card label="Expenses" value={`₦${financials.expenses.toLocaleString('en-US')}`} sub="Farm-wide operational" trend="down" />
          <Card label="Input Costs" value={`₦${financials.inputs.toLocaleString('en-US')}`} sub="Feed, fingerlings, etc." />
          <Card label="Net Cash" value={`₦${(financials.collected - financials.expenses - financials.inputs).toLocaleString('en-US')}`} sub="Collected - Expenses - Inputs" />
        </div>
      )}

      {batches.length === 0 ? (
        <div className="card p-12 text-center flex flex-col items-center justify-center">
          <h3 className="text-lg font-semibold text-slate-900">No active batches</h3>
          {scope.role !== 'FARM_HAND' && <Link href="/batches/new" className="btn mt-5">Create Batch</Link>}
        </div>
      ) : (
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
                    {/* HYDRATION FIX: UTC date */}
                    <p className="text-xs text-slate-500 mt-1">Stocked {new Date(batch.stockingDate).toISOString().split('T')[0]} · {batch.fingerlingsStocked} fish</p>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    <Link href={`/batches/${batch.id}/log`} className="btn-sm">Log Feed</Link>
                    <Link href={`/batches/${batch.id}/growth`} className="btn-sm">Weigh</Link>
                    <Link href={`/batches/${batch.id}`} className="btn-sm bg-slate-900 text-white hover:bg-slate-800">Details</Link>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <Card label="Survivors" value={survivors.toString()} sub={`${((survivors / Math.max(batch.fingerlingsStocked, 1)) * 100).toFixed(1)}% survival`} />
                  <Card label="Mean weight" value={`${mean.toFixed(0)} g`} sub={intervalSgr ? `SGR ${intervalSgr.toFixed(2)}%/day` : 'No check yet'} trend={intervalSgr > 0 ? 'up' : 'neutral'} />
                  <Card label="Biomass" value={`${bKg.toFixed(1)} kg`} />
                  <Card label="FCR" value={cumFcr ? cumFcr.toFixed(2) : '—'} sub="Target 1.20" trend={cumFcr > 1.2 ? 'down' : 'up'} />
                </div>

                <div className="flex items-center justify-between gap-4 text-xs text-slate-600 bg-slate-50/80 p-3 rounded-xl border border-slate-100 flex-wrap">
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
      )}
    </div>
  );
}
