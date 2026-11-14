import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { DeleteBatchButton } from './DeleteBatchButton';

export default async function BatchDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const b = await prisma.batch.findUnique({
    where: { id },
    include: {
      pond: { include: { site: true } },
      logs: { orderBy: { date: 'desc' }, take: 10 },
      checks: { orderBy: { dayNumber: 'desc' } },
      harvests: true,
      closeOut: true,
      onboarding: true,
    },
  });
  if (!b || !scope.siteIds.includes(b.pond.siteId)) notFound();

  const day = daysBetween(b.stockingDate, new Date()) + 1;
  const needsOnboarding = !b.onboarding && !b.checks.length && day > 7;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="page-title">{b.pond.code} · Day {day}</h1>
          <p className="page-subtitle">
            {b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}% ·
            <span className={`ml-2 badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>{b.status.toLowerCase()}</span>
          </p>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
        <DeleteBatchButton batchId={b.id} status={b.status} />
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

      <div className="flex gap-2 flex-wrap items-center">
        <DeleteBatchButton batchId={b.id} status={b.status} />
        <Link href={`/batches/${b.id}/log`} className="btn">Daily log</Link>
        <Link href={`/batches/${b.id}/growth`} className="btn-secondary">Growth check</Link>
        <Link href={`/batches/${b.id}/harvest`} className="btn-secondary">Record harvest</Link>
        <Link href={`/batches/${b.id}/transfer`} className="btn-secondary">Sort / Transfer</Link>
        <Link href={`/batches/${b.id}/closeout`} className="btn-secondary">Close-out</Link>
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Recent logs</h2>
        {b.logs.length === 0 ? <p className="text-sm text-slate-500">No logs yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Meal</th><th className="text-right">Feed (kg)</th><th className="text-right">pH</th><th className="text-right">TAN</th><th className="text-right">DO</th><th className="text-right">Deaths</th></tr></thead>
            <tbody>
              {b.logs.map(l => (
                <tr key={l.id}><td>{new Date(l.date).toLocaleDateString('en-GB')}</td><td>{l.meal}</td><td className="text-right">{l.feedActualKg ?? '—'}</td><td className="text-right">{l.ph ?? '—'}</td><td className="text-right">{l.tanMgL ?? '—'}</td><td className="text-right">{l.doMgL ?? '—'}</td><td className="text-right">{l.deaths}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Growth checks</h2>
        {b.checks.length === 0 ? <p className="text-sm text-slate-500">No checks yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Day</th><th className="text-right">Mean (g)</th><th className="text-right">SD</th><th className="text-right">Sample</th></tr></thead>
            <tbody>
              {b.checks.map(c => (
                <tr key={c.id}><td>{c.dayNumber}</td><td className="text-right">{c.meanWeightG.toFixed(0)}</td><td className="text-right">{c.sdG?.toFixed(1) ?? '—'}</td><td className="text-right">{c.sampleSize}</td></tr>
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
            <div><dt className="text-slate-500 text-xs">Cost/kg</dt><dd className="text-slate-900">₦{b.closeOut.costPerKg.toLocaleString()}</dd></div>
            <div><dt className="text-slate-500 text-xs">Revenue</dt><dd className="text-slate-900">₦{b.closeOut.totalRevenue.toLocaleString()}</dd></div>
            <div><dt className="text-slate-500 text-xs">Cost</dt><dd className="text-slate-900">₦{b.closeOut.totalCost.toLocaleString()}</dd></div>
            <div><dt className="text-slate-500 text-xs">Reconciliation gap</dt><dd className="text-slate-900">{b.closeOut.reconciliationGapKg.toFixed(1)} kg</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}
