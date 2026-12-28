import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { getBatchFeedState } from '@/server/services/batch-state.service';
import { getBatchPerformance } from '@/server/services/performance.service';
import { dailyPlan, scheduleInForce } from '@/lib/automation/feed-plan';
import { computeSurvivors } from '@/lib/automation/survivors';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { getActiveNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { WeatherWidget } from '@/app/components/WeatherWidget';
import { Card } from '@/app/components/Card';
import { Stat } from '@/app/components/Stat';
import { AlertsList } from '@/app/components/AlertsList';
import { WeighInPanel } from '@/app/components/WeighInPanel';
import { weighInStatus, harvestDayNumber } from '@/lib/automation/weigh-in-gate';
import { CheckInButton } from '@/app/components/CheckInButton';
import { DismissibleBanner } from '@/app/components/DismissibleBanner';
import { SiteFilter } from '@/app/components/SiteFilter';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const { site } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) return null;

  const sites = await prisma.site.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } });
  const targetSiteIds = site && scope.siteIds.includes(site) ? [site] : scope.siteIds;

  const today = todayFarm();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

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
    where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { site: { id: { in: targetSiteIds } } } },
    include: {
      pond: { include: { site: true } },
      checks: { orderBy: { dayNumber: 'desc' }, take: 2 },
      logs: { select: { deaths: true, feedActualKg: true } },
      harvests: { select: { fishCount: true, harvestMortalityCount: true, date: true, type: true } },
      onboarding: { select: { priorDeaths: true } },
      feedSchedules: true,
      feedHolds: true,
      alerts: { where: { acknowledgedAt: null }, orderBy: { createdAt: 'desc' }, take: 5 },
    },
    orderBy: { createdAt: 'asc' },
  });

  const notices = await getActiveNotices({ farmId: scope.farmId, type: 'DASHBOARD_BANNER', roles: [scope.role as any] }).catch(() => []);

  // Calculate Operations Metrics
  let totalBiomass = 0;
  let totalFeedNeeded = 0;
  let totalAlerts = 0;

  // One consistent source for weight band, ration, SGR and FCR (see batch-state and performance services).
  const batchStats = await Promise.all(batches.map(async batch => {
    const [state, perf] = await Promise.all([getBatchFeedState(batch.id), getBatchPerformance(batch.id)]);
    const eff = dailyPlan({
      date: todayFarm(), schedules: batch.feedSchedules, holds: batch.feedHolds,
      ration: { targetDailyKg: state.ration.targetDailyKg, referenceDailyKg: state.ration.referenceDailyKg },
    });
    const sched = scheduleInForce(batch.feedSchedules, todayFarm());
    // Whole-batch target for today after the schedule's ration % and any active hold / ramp.
    const recKg = Math.round(state.ration.targetDailyKg * (sched.rationPct / 100) * eff.hold.multiplier * 100) / 100;
    const headFcr = perf?.lastInterval?.fcr ?? perf?.sinceBaseline?.fcr ?? null;
    const headSgr = perf?.lastInterval?.sgr ?? perf?.sinceBaseline?.sgr ?? null;

    totalBiomass += state.biomassKg;
    totalFeedNeeded += recKg;
    totalAlerts += batch.alerts.length;

    return { batch, day: state.dayNumber, survivors: state.survivors, state, perf, eff, recKg, headFcr, headSgr };
  }));

  const weighRows = batchStats.map(({ batch, day }) => ({
    batchId: batch.id, pondCode: batch.pond.code,
    status: weighInStatus({ stage: batch.stage, dayNumber: day, lastCheckDay: batch.checks[0]?.dayNumber ?? null, partialHarvestDay: latestPartialDay(batch) }),
  }));

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <NoticeBanner notices={notices} />
      <WeighInPanel rows={weighRows} />
      <WeatherWidget />

      {scope.role === 'FARM_HAND' && (
        <div className="space-y-4">
          {missedYesterday && (
            <DismissibleBanner id={`absence_${today.toISOString().split("T")[0]}`}>
              <strong>Absent yesterday.</strong> Check in daily.
            </DismissibleBanner>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {needsCheckIn ? (
              <div className="card p-6 bg-gradient-to-br from-teal-600 to-teal-800 text-white border-0 flex flex-col justify-center">
                <h2 className="text-xl font-bold mb-1">Welcome to your shift!</h2>
                <p className="text-teal-100 text-sm mb-4">Check in to log today's attendance.</p>
                <div><CheckInButton /></div>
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
              <div><Link href="/expenses" className="btn-secondary">Go to Expenses</Link></div>
            </div>
          </div>
        </div>
      )}

      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Operations Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">Live overview of pond health and daily tasks.</p>
        </div>
        {scope.role !== 'FARM_HAND' && <SiteFilter sites={sites} />}
      </div>

      {/* OPERATIONS METRICS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card label="Active Batches" value={batches.length.toString()} sub="Currently in ponds" />
        <Card label="Total Biomass" value={`${totalBiomass.toFixed(1)} kg`} sub="Estimated live weight" />
        <Card label="Feed Needed Today" value={`${totalFeedNeeded.toFixed(1)} kg`} sub="Across all meals" />
        <Card label="Open Alerts" value={totalAlerts.toString()} sub="Requires attention" trend={totalAlerts > 0 ? 'down' : 'neutral'} />
      </div>

      {batchStats.length === 0 ? (
        <div className="card p-12 text-center flex flex-col items-center justify-center">
          <h3 className="text-lg font-semibold text-slate-900">No active batches</h3>
          {scope.role !== 'FARM_HAND' && <Link href="/batches/new" className="btn mt-5">Create Batch</Link>}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {batchStats.map(({ batch, day, survivors, state, perf, eff, recKg, headFcr, headSgr }) => {
            const openAlerts = batch.alerts.length;
            return (
              <section key={batch.id} className="flex flex-col gap-4 bg-white border border-slate-200 rounded-2xl shadow-sm p-5 transition-shadow duration-200 hover:shadow-md">
                <header className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2 flex-wrap">
                      <span>{batch.pond.site.code} · Pond {batch.pond.code}</span>
                      <span className="badge-neutral">Day {day}</span>
                      {batch.cohortCode && <span className="badge-info">{batch.cohortCode}</span>}
                      {openAlerts > 0 && <Link href="/alerts" className="badge-warning">{openAlerts} {openAlerts === 1 ? 'alert' : 'alerts'}</Link>}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">Stocked {new Date(batch.stockingDate).toISOString().split('T')[0]} · {batch.fingerlingsStocked.toLocaleString('en-US')} fish</p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Link href={`/batches/${batch.id}/log`} className="btn-sm">Log feed</Link>
                    <Link href={`/batches/${batch.id}/growth`} className="btn-sm">Weigh</Link>
                    <Link href={`/batches/${batch.id}`} className="btn-sm bg-slate-900 text-white hover:bg-slate-800">Details</Link>
                  </div>
                </header>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <Stat label="Survivors" value={survivors.toLocaleString('en-US')} sub={`${((survivors / Math.max(batch.fingerlingsStocked, 1)) * 100).toFixed(1)}% survival`} />
                  <Stat label={state.weight.estimated ? 'Weight (est.)' : 'Weight'} value={`${state.weight.weightG.toFixed(state.weight.weightG < 10 ? 1 : 0)} g`} sub={headSgr != null ? `SGR ${headSgr.toFixed(2)}%/day` : 'Weigh for SGR'} trend={headSgr != null && headSgr > 0 ? 'up' : 'neutral'} />
                  <Stat label="Biomass" value={`${state.biomassKg.toFixed(1)} kg`} sub={state.stage === 'NURSERY' ? 'Nursery' : 'Grow-out'} />
                  <Stat label="FCR" value={headFcr != null ? headFcr.toFixed(2) : '—'} sub={headFcr != null ? `Target ${state.fcrTarget}` : 'Needs a weigh-in'} trend={perf?.fcrClass === 'GOOD' ? 'up' : perf?.fcrClass ? 'down' : 'neutral'} />
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-600 space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-semibold text-slate-900">
                      {eff.meals === 'AM_ONLY' ? `Day ${eff.am.targetKg} kg` : eff.meals === 'PM_ONLY' ? `Evening ${eff.pm.targetKg} kg` : `Day ${eff.am.targetKg} kg · Evening ${eff.pm.targetKg} kg`}
                    </span>
                    <span className="flex items-center gap-1.5">
                      {eff.hold.state === 'HOLD' && <span className="badge-warning">Feed hold</span>}
                      {eff.hold.state === 'RAMP' && <span className="badge-info">Ramp-up</span>}
                      <span className="badge-neutral">{state.pelletMm} mm</span>
                    </span>
                  </div>
                  <div className="text-slate-500">Target {recKg} kg/day · FAO {eff.referenceKg} kg · {state.band} g band · {state.tempC} °C{state.tempSource === 'DEFAULT' ? ' (default)' : ''}</div>
                </div>

                {openAlerts > 0 && <AlertsList alerts={batch.alerts} allowAcknowledge limit={1} />}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function latestPartialDay(batch: { stockingDate: Date; harvests: { date: Date; type: string }[] }): number | null {
  const partial = batch.harvests.filter(h => h.type === 'PARTIAL').sort((a, b) => b.date.getTime() - a.date.getTime())[0];
  return partial ? harvestDayNumber(batch.stockingDate, partial.date) : null;
}
