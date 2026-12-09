import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { sgr } from '@/lib/automation/metrics';
import { targetWeightForDay } from '@/lib/automation/feed';
import { DeleteBatchButton } from './DeleteBatchButton';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function BatchDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const b = await prisma.batch.findUnique({
    where: { id },
    include: {
      pond: { include: { site: true } },
      logs: { orderBy: { date: 'desc' }, take: 10 },
      checks: { orderBy: { dayNumber: 'asc' } },
      harvests: true,
      closeOut: true,
      onboarding: true,
    },
  });
  if (!b || !scope.siteIds.includes(b.pond.siteId)) notFound();

  const day = daysBetween(b.stockingDate, new Date()) + 1;
  const needsOnboarding = !b.onboarding && !b.checks.length && day > 7;
  
  const latestCheck = b.checks[b.checks.length - 1];
  const currentWeight = latestCheck?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG;
  const cumSgr = sgr(b.avgStartWeightG, currentWeight, day);

  const progressPct = Math.min((day / 133) * 100, 100);
  const daysRemaining = Math.max(133 - day, 0);

  return (
    <div className="space-y-6 animate-fade-in">
<BackButton />
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="page-title">{b.pond.code} · Day {day}</h1>
          <p className="page-subtitle">
            {b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}% ·
            <span className={`ml-2 badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>{b.status.toLowerCase()}</span>
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <a href={`/api/batches/${b.id}/export`} download className="btn-secondary text-sm">Export CSV Log</a>
          <Link href={`/batches/${b.id}/lineage`} className="btn-secondary text-sm">Lineage / Sorting</Link>
        </div>
      </div>

      {needsOnboarding && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm flex items-center justify-between">
          <div><strong className="text-amber-900">Onboarding required.</strong><span className="text-amber-800 ml-1">Batch is {day} days old but has no growth baseline.</span></div>
          <Link href={`/batches/${b.id}/onboard`} className="btn-sm">Onboard</Link>
        </div>
      )}

      <section className="card p-6 bg-gradient-to-br from-slate-800 to-slate-900 text-white">
        <div className="flex justify-between items-end mb-4">
          <div>
            <h2 className="text-lg font-bold">133-Day Grow-Out Timeline</h2>
            <p className="text-slate-400 text-sm">Cumulative SGR: <strong className="text-teal-400">{cumSgr.toFixed(2)}% / day</strong></p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold">{progressPct.toFixed(0)}%</div>
            <div className="text-xs text-slate-400">{daysRemaining} days remaining</div>
          </div>
        </div>
        
        <div className="relative w-full h-4 bg-slate-700 rounded-full overflow-hidden">
          <div className="absolute top-0 left-0 h-full bg-teal-500 transition-all duration-1000" style={{ width: `${progressPct}%` }}></div>
          <div className="absolute top-0 left-[11%] h-full w-0.5 bg-slate-900"></div>
          <div className="absolute top-0 left-[37%] h-full w-0.5 bg-slate-900"></div>
          <div className="absolute top-0 left-[65%] h-full w-0.5 bg-slate-900"></div>
        </div>
        
        <div className="flex justify-between text-[10px] text-slate-400 mt-2">
          <span>Day 1 (60g)</span>
          <span>Day 15 (100g)</span>
          <span>Day 50 (250g)</span>
          <span>Day 87 (500g)</span>
          <span>Day 133 (960g)</span>
        </div>
      </section>

      <div className="flex gap-2 flex-wrap">
        <Link href={`/batches/${b.id}/log`} className="btn">Daily log</Link>
        <Link href={`/batches/${b.id}/growth`} className="btn-secondary">Growth check</Link>
        <Link href={`/batches/${b.id}/harvest`} className="btn-secondary">Record harvest</Link>
        <Link href={`/batches/${b.id}/transfer`} className="btn-secondary">Sort / Transfer</Link>
        <Link href={`/batches/${b.id}/closeout`} className="btn-secondary">Close-out</Link>
        <DeleteBatchButton batchId={b.id} status={b.status} />
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Growth checks & Pace</h2>
        {b.checks.length === 0 ? <p className="text-sm text-slate-500">No checks yet.</p> : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th className="text-right">Actual (g)</th>
                  <th className="text-right">Target (g)</th>
                  <th className="text-right">Interval SGR</th>
                  <th className="text-right">Target SGR</th>
                  <th className="text-center">Pace vs Plan</th>
                </tr>
              </thead>
              <tbody>
                {b.checks.map((c, i) => {
                  const prev = b.checks[i - 1];
                  const intervalDays = prev ? c.dayNumber - prev.dayNumber : c.dayNumber;
                  
                  // Actual SGR for this interval
                  const startActual = prev ? prev.meanWeightG : b.avgStartWeightG;
                  const intervalSgr = prev ? sgr(prev.meanWeightG, c.meanWeightG, intervalDays) : null;
                  
                  // Target SGR for this exact interval
                  const startTarget = targetWeightForDay(prev ? prev.dayNumber : 1);
                  const endTarget = targetWeightForDay(c.dayNumber);
                  const targetSgr = sgr(startTarget, endTarget, intervalDays);
                  
                  // Pace logic (allow 5% variance)
                  let paceBadge = null;
                  if (intervalSgr) {
                    if (intervalSgr >= targetSgr * 1.05) {
                      paceBadge = <span className="badge badge-info">Ahead 🔵</span>;
                    } else if (intervalSgr >= targetSgr * 0.95) {
                      paceBadge = <span className="badge badge-success">On Track 🟢</span>;
                    } else {
                      paceBadge = <span className="badge badge-danger">Lagging 🔴</span>;
                    }
                  }

                  return (
                    <tr key={c.id}>
                      <td>{c.dayNumber}</td>
                      <td className="text-right font-medium">{c.meanWeightG.toFixed(0)}</td>
                      <td className="text-right text-slate-500">{endTarget.toFixed(0)}</td>
                      <td className="text-right text-teal-700 font-medium">
                        {intervalSgr ? `${intervalSgr.toFixed(2)}%` : '—'}
                      </td>
                      <td className="text-right text-slate-500">
                        {targetSgr.toFixed(2)}%
                      </td>
                      <td className="text-center">
                        {paceBadge}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ... Rest of the page (Recent logs, Closeout) ... */}
      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Recent logs</h2>
        {b.logs.length === 0 ? <p className="text-sm text-slate-500">No logs yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Meal</th><th className="text-right">Feed (kg)</th><th className="text-right">pH</th><th className="text-right">TAN</th><th className="text-right">DO</th><th className="text-right">Deaths</th></tr></thead>
            <tbody>
              {b.logs.map(l => (
                <tr key={l.id}><td>{new Date(l.date).toISOString().split('T')[0]}</td><td>{l.meal}</td><td className="text-right">{l.feedActualKg ?? '—'}</td><td className="text-right">{l.ph ?? '—'}</td><td className="text-right">{l.tanMgL ?? '—'}</td><td className="text-right">{l.doMgL ?? '—'}</td><td className="text-right">{l.deaths}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {b.closeOut && (
        <section className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-3">Close-out</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-slate-500 text-xs">Final FCR</dt><dd className="font-semibold text-slate-900">{b.closeOut.finalFcr.toFixed(2)}</dd></div>
            <div><dt className="text-slate-500 text-xs">Survival</dt><dd className="font-semibold text-slate-900">{b.closeOut.finalSurvivalPct.toFixed(1)}%</dd></div>
            <div><dt className="text-slate-500 text-xs">Cost/kg</dt><dd className="text-slate-900">₦{b.closeOut.costPerKg.toLocaleString('en-US')}</dd></div>
            <div><dt className="text-slate-500 text-xs">Revenue</dt><dd className="text-slate-900">₦{b.closeOut.totalRevenue.toLocaleString('en-US')}</dd></div>
            <div><dt className="text-slate-500 text-xs">Cost</dt><dd className="text-slate-900">₦{b.closeOut.totalCost.toLocaleString('en-US')}</dd></div>
            <div><dt className="text-slate-500 text-xs">Reconciliation gap</dt><dd className="text-slate-900">{b.closeOut.reconciliationGapKg.toFixed(1)} kg</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}
