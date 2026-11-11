import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg, plannedFeedForDay } from '@/lib/automation/feed';
import { daysBetween } from '@/lib/utils/date';
import { getActiveNotices } from '@/lib/notices';
import { getChartData, type ChartData } from '@/server/services/chart-data.service';
import { getProjection, type Projection } from '@/server/services/projection.service';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { Card } from '@/app/components/Card';
import { AlertsList } from '@/app/components/AlertsList';
import { DashboardCharts } from '@/app/components/charts/DashboardCharts';
import { ProjectionCard } from '@/app/components/ProjectionCard';
import Link from 'next/link';
import { redirect } from 'next/navigation';

const EMPTY: ChartData = { growth: [], fcr: [], feed: [], mortality: [], water: [], hasData: false };

export default async function Dashboard() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batch = await prisma.batch.findFirst({
    where: {
      status: { in: ['ACTIVE', 'HARVESTING'] },
      pond: { site: { id: { in: scope.siteIds } } },
    },
    include: {
      pond: true,
      checks: { orderBy: { dayNumber: 'desc' }, take: 2 },
      logs: true,
      alerts: { where: { acknowledgedAt: null }, orderBy: { createdAt: 'desc' }, take: 5 },
    },
  });

  const notices = await getActiveNotices({ farmId: scope.farmId, type: 'DASHBOARD_BANNER', roles: [scope.role as any] }).catch(() => []);
  const now = new Date();
  const in7Days = new Date(Date.now() + 7 * 86_400_000);
  const [taskOpenCount, taskOverdueCount, tasksDueSoon] = await Promise.all([
    prisma.task.count({
      where: { siteId: { in: scope.siteIds }, status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } },
    }),
    prisma.task.count({
      where: { siteId: { in: scope.siteIds }, status: 'OVERDUE' },
    }),
    prisma.task.findMany({
      where: {
        siteId: { in: scope.siteIds },
        status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] },
        dueAt: { lte: in7Days },
      },
      include: { pond: { select: { code: true } } },
      orderBy: { dueAt: 'asc' },
      take: 5,
    }),
  ]);

  if (!batch) {
    return (
      <div className="space-y-6 animate-fade-in">
        <NoticeBanner notices={notices} />
        <div className="card p-12 text-center">
          <div className="empty-state-icon mx-auto">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
          </div>
          <div className="empty-state-title">No active batch</div>
          <p className="empty-state-desc mx-auto">Create your first batch to start tracking operations.</p>
          <Link href="/batches/new" className="btn mt-4">Create batch</Link>
        </div>
      </div>
    );
  }

  let chartData: ChartData = EMPTY;
  let projection: Projection | null = null;
  try { chartData = await getChartData(batch.id); } catch {}
  try { projection = await getProjection(batch.id); } catch {}

  const day = daysBetween(batch.stockingDate, new Date()) + 1;
  const [latest, prev] = batch.checks;
  const totalFeed = batch.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
  const totalDeaths = batch.logs.reduce((a, l) => a + l.deaths, 0);
  const survivors = Math.max(batch.fingerlingsStocked - totalDeaths, 0);
  const mean = latest?.meanWeightG ?? batch.avgStartWeightG;
  const bKg = biomassKg(survivors, mean);
  const intervalSgr = latest && prev ? sgr(prev.meanWeightG, latest.meanWeightG, latest.dayNumber - prev.dayNumber) : 0;
  const gainKg = bKg - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const cumFcr = gainKg > 0 ? fcr(totalFeed, gainKg) : 0;
  const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day });
  const plan = plannedFeedForDay(day);

  return (
    <div className="space-y-6 animate-fade-in">
      <NoticeBanner notices={notices} />
      <div className="page-header">
        <div>
          <h1 className="page-title">Pond {batch.pond.code} · Day {day}</h1>
          <p className="page-subtitle">
            Stocked {new Date(batch.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} · {batch.fingerlingsStocked} fingerlings
          </p>
        </div>
        <div className="flex gap-2">
          <Link href={`/batches/${batch.id}/log`} className="btn">Log feed</Link>
          <Link href={`/batches/${batch.id}/growth`} className="btn-secondary">Weigh</Link>
        </div>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card label="Survivors" value={survivors.toString()} sub={`${((survivors / batch.fingerlingsStocked) * 100).toFixed(1)}% survival`} />
        <Card label="Mean weight" value={`${mean.toFixed(0)} g`} sub={`SGR ${intervalSgr.toFixed(2)}%/day`} />
        <Card label="Biomass" value={`${bKg.toFixed(1)} kg`} />
        <Card label="Cumulative FCR" value={cumFcr ? cumFcr.toFixed(2) : '—'} sub="Target 1.20" />
      </section>

      <section className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 card p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-slate-900">Today&apos;s plan · {plan.pelletMm} mm pellets</h2>
            <span className="badge-info">Total {plan.totalKg} kg</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">Morning</div><div className="text-lg font-semibold text-slate-900">{plan.amKg} kg</div></div>
            <div className="rounded-lg bg-slate-50 p-3"><div className="text-xs text-slate-500">Evening</div><div className="text-lg font-semibold text-slate-900">{plan.pmKg} kg</div></div>
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-3"><div className="text-xs text-teal-700">Recommended</div><div className="text-lg font-semibold text-teal-900">{rec.kg} kg</div></div>
          </div>
          <div className="text-xs text-slate-500 mt-3">
            Feed to date: <strong className="text-slate-900">{totalFeed.toFixed(1)} kg</strong> · Deaths: <strong className="text-slate-900">{totalDeaths}</strong>
          </div>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-3">Open alerts</h2>
          <AlertsList alerts={batch.alerts} />
        </div>
      </section>
      <section className="card p-5">
        <div className="flex justify-between items-center mb-3">
          <h2 className="font-semibold text-slate-900">Tasks</h2>
          <Link href="/tasks" className="btn-sm">All tasks</Link>
        </div>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Open</div>
            <div className="text-lg font-semibold text-slate-900">{taskOpenCount}</div>
          </div>
          <div className={`rounded-lg p-3 ${taskOverdueCount > 0 ? 'bg-rose-50 border border-rose-200' : 'bg-slate-50'}`}>
            <div className={`text-xs ${taskOverdueCount > 0 ? 'text-rose-700' : 'text-slate-500'}`}>Overdue</div>
            <div className={`text-lg font-semibold ${taskOverdueCount > 0 ? 'text-rose-700' : 'text-slate-900'}`}>{taskOverdueCount}</div>
          </div>
        </div>
        {tasksDueSoon.length > 0 ? (
          <ul className="space-y-1">
            {tasksDueSoon.map(t => (
              <li key={t.id} className="text-sm flex items-center justify-between">
                <Link href={`/tasks/${t.id}`} className="text-slate-900 hover:text-teal-700 truncate">
                  {t.pond && <span className="text-slate-500">{t.pond.code} · </span>}
                  {t.title}
                </Link>
                <span className={`text-xs ml-2 whitespace-nowrap ${new Date(t.dueAt) < now ? 'text-rose-600' : 'text-slate-500'}`}>
                  {new Date(t.dueAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No tasks due in the next 7 days.</p>
        )}
      </section>

      {projection && <ProjectionCard projection={projection} />}

      <section>
        <div className="page-header mb-4"><h2 className="text-lg font-semibold text-slate-900">Trends</h2></div>
        <DashboardCharts data={chartData} />
      </section>
    </div>
  );
}
