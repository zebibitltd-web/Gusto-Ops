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
    where: {
      status: { in: ['ACTIVE', 'HARVESTING'] },
      pond: { site: { id: { in: scope.siteIds } } },
    },
    include: {
      pond: { include: { site: true } },
      checks: { orderBy: { dayNumber: 'desc' }, take: 2 },
      logs: { select: { deaths: true, feedActualKg: true } },
      alerts: {
        where: { acknowledgedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5,
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  const notices = await getActiveNotices({
    farmId: scope.farmId,
    type: 'DASHBOARD_BANNER',
    roles: [scope.role as any],
  }).catch(() => []);

  if (batches.length === 0) {
    return (
      <div className="space-y-6 animate-fade-in">
        <NoticeBanner notices={notices} />
        <div className="card p-12 text-center">
          <div className="empty-state-icon mx-auto">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
            </svg>
          </div>
          <div className="empty-state-title">No active batch</div>
          <p className="empty-state-desc mx-auto">Create your first batch to start tracking operations.</p>
          {scope.role !== 'FARM_HAND' && (
            <Link href="/batches/new" className="btn mt-4">Create batch</Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <NoticeBanner notices={notices} />

      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">
            {batches.length} active batch{batches.length !== 1 ? 'es' : ''} across {new Set(batches.map(b => b.pond.siteId)).size} site{new Set(batches.map(b => b.pond.siteId)).size !== 1 ? 's' : ''}
          </p>
        </div>
      </div>

      {batches.map(batch => {
        const day = daysBetween(batch.stockingDate, new Date()) + 1;
        const totalDeaths = batch.logs.reduce((a, l) => a + l.deaths, 0);
        const totalFeed = batch.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
        const survivors = Math.max(batch.fingerlingsStocked - batch.fishTransferredOut - totalDeaths, 0);
        const latest = batch.checks[0];
        const prev = batch.checks[1];
        const mean = latest?.meanWeightG ?? batch.avgStartWeightG;
        const bKg = biomassKg(survivors, mean);
        const intervalSgr = latest && prev
          ? sgr(prev.meanWeightG, latest.meanWeightG, latest.dayNumber - prev.dayNumber)
          : 0;
        const gainKg = bKg - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
        const cumFcr = gainKg > 0 ? fcr(totalFeed, gainKg) : 0;
        const plan = plannedFeedForDay(day);
        const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day });
        const openAlerts = batch.alerts.length;

        return (
          <section key={batch.id} className="card p-5 space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {batch.pond.site.code} · Pond {batch.pond.code} · Day {day}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Stocked {new Date(batch.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  {' · '}{batch.fingerlingsStocked} fingerlings
                </p>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Link href={`/batches/${batch.id}/log`} className="btn-sm">Log feed</Link>
                <Link href={`/batches/${batch.id}/growth`} className="btn-sm">Weigh</Link>
                <Link href={`/batches/${batch.id}`} className="btn-sm">Details</Link>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Card
                label="Survivors"
                value={survivors.toString()}
                sub={`${((survivors / Math.max(batch.fingerlingsStocked, 1)) * 100).toFixed(1)}% survival`}
              />
              <Card
                label="Mean weight"
                value={`${mean.toFixed(0)} g`}
                sub={intervalSgr ? `SGR ${intervalSgr.toFixed(2)}%/day` : 'No growth check yet'}
              />
              <Card label="Biomass" value={`${bKg.toFixed(1)} kg`} />
              <Card
                label="Cumulative FCR"
                value={cumFcr ? cumFcr.toFixed(2) : '—'}
                sub="Target 1.20"
              />
            </div>

            <div className="flex items-center justify-between gap-4 text-xs text-slate-600 flex-wrap">
              <div className="flex gap-4">
                <span><strong className="text-slate-900">{plan.pelletMm} mm</strong> · AM {plan.amKg}kg / PM {plan.pmKg}kg</span>
                <span>Recommended: <strong className="text-teal-700">{rec.kg} kg</strong></span>
                <span>Feed to date: <strong className="text-slate-900">{totalFeed.toFixed(1)} kg</strong></span>
              </div>
              {openAlerts > 0 && (
                <Link href="/alerts" className="badge-warning">
                  {openAlerts} open alert{openAlerts !== 1 ? 's' : ''}
                </Link>
              )}
            </div>

            {openAlerts > 0 && (
              <div className="pt-3 border-t border-slate-200">
                <AlertsList alerts={batch.alerts} allowAcknowledge />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
