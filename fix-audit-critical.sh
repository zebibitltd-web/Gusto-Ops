#!/usr/bin/env bash
set -euo pipefail
echo "Gusto Ops — Critical + High audit fixes"

# ── Prerequisite: pool fix must exist (from prior response) ──
if ! grep -q "new Pool" src/lib/prisma.ts; then
  echo "✗ Prisma pool fix missing. Apply the fix from 'Neon drops idle connections' first."
  exit 1
fi
echo "✓ Prisma pool fix present"

# ── Prerequisite: getSessionScope importable ──
[ -f "src/lib/sites.ts" ] || { echo "✗ src/lib/sites.ts missing"; exit 1; }
echo "✓ Prerequisites OK"
echo ""

# ============================================================
# FINDING 1 — site scoping in 6 read pages
# ============================================================

# ── dashboard ──
cat > "src/app/(app)/dashboard/page.tsx" <<'DASH'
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

      {projection && <ProjectionCard projection={projection} />}

      <section>
        <div className="page-header mb-4"><h2 className="text-lg font-semibold text-slate-900">Trends</h2></div>
        <DashboardCharts data={chartData} />
      </section>
    </div>
  );
}
DASH
echo "✓ dashboard (site-scoped)"

# ── batches list ──
cat > "src/app/(app)/batches/page.tsx" <<'BATCHES'
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

export default async function BatchesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batches = await prisma.batch.findMany({
    where: { pond: { site: { id: { in: scope.siteIds } } } },
    include: { pond: true },
    orderBy: { createdAt: 'desc' },
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Batches</h1>
          <p className="page-subtitle">All grow-out cycles across your ponds</p>
        </div>
        <Link href="/batches/new" className="btn">+ New batch</Link>
      </div>

      {batches.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="empty-state-icon mx-auto">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
          </div>
          <div className="empty-state-title">No batches yet</div>
          <div className="empty-state-desc mx-auto">Create your first batch to start tracking a grow-out cycle.</div>
          <Link href="/batches/new" className="btn mt-4">Create batch</Link>
        </div>
      ) : (
        <div className="grid gap-3">
          {batches.map(b => {
            const day = daysBetween(b.stockingDate, new Date()) + 1;
            const isActive = b.status === 'ACTIVE' || b.status === 'HARVESTING';
            return (
              <Link key={b.id} href={`/batches/${b.id}`} className="card p-5 flex items-center justify-between gap-4 group hover:shadow-md hover:-translate-y-0.5 transition-all">
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold flex-shrink-0 ${isActive ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>{b.pond.code}</div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}%</div>
                    <div className="text-xs text-slate-500 mt-0.5">Stocked {new Date(b.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}{isActive && ` · Day ${day}`}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className={`badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>{b.status.toLowerCase()}</span>
                  <svg className="w-4 h-4 text-slate-400 group-hover:text-slate-600 group-hover:translate-x-0.5 transition-all" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
BATCHES
echo "✓ batches list (site-scoped)"

# ── batches/[id] ──
cat > "src/app/(app)/batches/[id]/page.tsx" <<'BDET'
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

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
      <div className="page-header">
        <div>
          <h1 className="page-title">{b.pond.code} · Day {day}</h1>
          <p className="page-subtitle">
            {b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}% ·
            <span className={`ml-2 badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>{b.status.toLowerCase()}</span>
          </p>
        </div>
      </div>

      {needsOnboarding && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm flex items-center justify-between">
          <div><strong className="text-amber-900">Onboarding required.</strong><span className="text-amber-800 ml-1">Batch is {day} days old but has no growth baseline.</span></div>
          <Link href={`/batches/${b.id}/onboard`} className="btn-sm">Onboard</Link>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        <Link href={`/batches/${b.id}/log`} className="btn">Daily log</Link>
        <Link href={`/batches/${b.id}/growth`} className="btn-secondary">Growth check</Link>
        <Link href={`/batches/${b.id}/harvest`} className="btn-secondary">Record harvest</Link>
        <Link href={`/batches/${b.id}/closeout`} className="btn-secondary">Close-out</Link>
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Recent logs</h2>
        {b.logs.length === 0 ? <p className="text-sm text-slate-500">No logs yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Meal</th><th className="text-right">Feed (kg)</th><th className="text-right">pH</th><th className="text-right">TAN</th><th className="text-right">DO</th><th className="text-right">Deaths</th></tr></thead>
            <tbody>
              {b.logs.map(l => (
                <tr key={l.id}>
                  <td>{new Date(l.date).toLocaleDateString('en-GB')}</td>
                  <td>{l.meal}</td>
                  <td className="text-right">{l.feedActualKg ?? '—'}</td>
                  <td className="text-right">{l.ph ?? '—'}</td>
                  <td className="text-right">{l.tanMgL ?? '—'}</td>
                  <td className="text-right">{l.doMgL ?? '—'}</td>
                  <td className="text-right">{l.deaths}</td>
                </tr>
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
                <tr key={c.id}>
                  <td>{c.dayNumber}</td>
                  <td className="text-right">{c.meanWeightG.toFixed(0)}</td>
                  <td className="text-right">{c.sdG?.toFixed(1) ?? '—'}</td>
                  <td className="text-right">{c.sampleSize}</td>
                </tr>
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
BDET
echo "✓ batch detail (site-scoped)"

# ── sales list ──
cat > "src/app/(app)/sales/page.tsx" <<'SALES'
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export default async function SalesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const sales = await prisma.sale.findMany({
    where: { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
    include: { buyer: true, batch: { include: { pond: true } } },
    orderBy: { date: 'desc' },
    take: 100,
  });

  const totalRevenue = sales.reduce((a, s) => a + s.totalAmount, 0);
  const totalCollected = sales.reduce((a, s) => a + s.paidAmount, 0);
  const outstanding = totalRevenue - totalCollected;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">{sales.length} invoice{sales.length !== 1 ? 's' : ''} · ₦{totalRevenue.toLocaleString()} total</p>
        </div>
        <Link href="/sales/new" className="btn">+ New sale</Link>
      </div>

      {sales.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="stat-card"><div className="stat-label">Total revenue</div><div className="stat-value">₦{totalRevenue.toLocaleString()}</div></div>
          <div className="stat-card"><div className="stat-label">Collected</div><div className="stat-value text-emerald-700">₦{totalCollected.toLocaleString()}</div></div>
          <div className="stat-card"><div className="stat-label">Outstanding</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div></div>
        </div>
      )}

      {sales.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="empty-state">
            <div className="empty-state-icon mx-auto"><svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg></div>
            <div className="empty-state-title">No sales recorded</div>
            <div className="empty-state-desc mx-auto">Record your first sale from a harvested batch.</div>
            <Link href="/sales/new" className="btn mt-4">New sale</Link>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="data-table">
            <thead><tr><th>Invoice</th><th>Date</th><th>Buyer</th><th>Pond</th><th className="text-right">Total</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
            <tbody>
              {sales.map(s => (
                <tr key={s.id}>
                  <td><Link href={`/sales/${s.id}`} className="font-medium text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                  <td>{new Date(s.date).toLocaleDateString('en-GB')}</td>
                  <td>{s.buyer.name}</td>
                  <td>{s.batch.pond.code}</td>
                  <td className="text-right font-medium">₦{s.totalAmount.toLocaleString()}</td>
                  <td className="text-right">₦{s.paidAmount.toLocaleString()}</td>
                  <td><span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' ? 'badge-danger' : s.status === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>{s.status.toLowerCase()}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
SALES
echo "✓ sales list (site-scoped)"

# ── sales/[id] ──
cat > "src/app/(app)/sales/[id]/page.tsx" <<'SDET'
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { notFound, redirect } from 'next/navigation';
import { PaymentForm } from '@/app/components/forms/PaymentForm';
import { getActiveNotices } from '@/lib/notices';

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const s = await prisma.sale.findUnique({
    where: { id },
    include: { buyer: true, lines: true, payments: true, batch: { include: { pond: true } } },
  });
  if (!s || !scope.siteIds.includes(s.batch.pond.siteId)) notFound();

  const outstanding = s.totalAmount - s.paidAmount;
  const footers = await getActiveNotices({
    farmId: scope.farmId, type: 'INVOICE_FOOTER',
    roles: ['BUYER', 'OWNER', 'MANAGER'] as any,
  }).catch(() => []);

  return (
    <div className="space-y-6 max-w-2xl animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">{s.invoiceNo}</h1>
          <p className="page-subtitle">{s.buyer.name} · {new Date(s.date).toLocaleDateString('en-GB')}</p>
        </div>
        <span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' ? 'badge-danger' : s.status === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>{s.status.toLowerCase()}</span>
      </div>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Invoice summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-500 text-xs">Pond</dt><dd className="text-slate-900">{s.batch.pond.code}</dd></div>
          <div><dt className="text-slate-500 text-xs">Total</dt><dd className="text-slate-900 font-semibold">₦{s.totalAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Paid</dt><dd className="text-slate-900">₦{s.paidAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Outstanding</dt><dd className={outstanding > 0.01 ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-semibold'}>₦{outstanding.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Due</dt><dd className="text-slate-900">{new Date(s.dueDate).toLocaleDateString('en-GB')}</dd></div>
        </dl>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Line items</h2>
        <table className="data-table">
          <thead><tr><th>Grade</th><th className="text-right">Weight</th><th className="text-right">₦/kg</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {s.lines.map(l => (
              <tr key={l.id}><td>{l.gradeCode}</td><td className="text-right">{l.weightKg} kg</td><td className="text-right">₦{l.unitPrice.toLocaleString()}</td><td className="text-right font-medium">₦{l.lineTotal.toLocaleString()}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Payments</h2>
        {s.payments.length === 0 ? <p className="text-sm text-slate-500">None yet.</p> : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {s.payments.map(p => (
                <tr key={p.id}><td>{new Date(p.date).toLocaleDateString('en-GB')}</td><td>{p.method}</td><td>{p.reference ?? '—'}</td><td className="text-right font-medium">₦{p.amount.toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {outstanding > 0.01 && (
        <section><h2 className="font-semibold text-slate-900 mb-3">Record payment</h2><PaymentForm saleId={s.id} outstanding={outstanding} /></section>
      )}

      {footers.length > 0 && (
        <section className="card p-5 text-xs text-slate-600">
          {footers.map(f => <p key={f.id} className="whitespace-pre-wrap">{f.body}</p>)}
        </section>
      )}
    </div>
  );
}
SDET
echo "✓ sale detail (site-scoped)"

# ── alerts ──
cat > "src/app/(app)/alerts/page.tsx" <<'ALERTS'
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { AlertsList } from '@/app/components/AlertsList';
import { redirect } from 'next/navigation';

export default async function AlertsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const alerts = await prisma.alert.findMany({
    where: {
      batch: { pond: { site: { id: { in: scope.siteIds } } } },
      acknowledgedAt: null,
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Alerts</h1>
          <p className="page-subtitle">{alerts.length} open alert{alerts.length !== 1 ? 's' : ''}</p>
        </div>
      </div>
      <div className="card p-5"><AlertsList alerts={alerts} /></div>
    </div>
  );
}
ALERTS
echo "✓ alerts (site-scoped)"
echo ""

# ============================================================
# FINDING 2 — raiseAlerts: drain WhatsApp queue
# ============================================================
cat > src/server/services/alerts.service.ts <<'AL'
import { prisma } from '@/lib/prisma';
import { type AlertDraft } from '@/lib/automation/alerts';
import { enqueueTemplate } from './whatsapp.service';

export async function raiseAlerts(
  batchId: string,
  drafts: AlertDraft[],
  ctx: { pondCode: string },
) {
  if (drafts.length === 0) return;

  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: { pond: { include: { site: { include: { farm: { include: { users: true } } } } } } },
  });
  if (!batch) return;

  const farmId = batch.pond.site.farmId;
  const tpl = await prisma.messageTemplate.findUnique({
    where: { farmId_key_channel: { farmId, key: 'critical_alert', channel: 'whatsapp' } },
  });
  if (tpl && !tpl.enabled) return;

  const recipients = batch.pond.site.farm.users.filter(
    u => u.whatsappOptIn && u.whatsappPhone && (u.role === 'OWNER' || u.role === 'MANAGER'),
  );

  let anyQueued = false;
  for (const d of drafts) {
    const alert = await prisma.alert.create({ data: { batchId, ...d } });
    for (const u of recipients) {
      const exists = await prisma.alertDelivery.findUnique({
        where: { alertId_channel_recipient: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone! } },
      }).catch(() => null);
      if (exists) continue;

      const params = [ctx.pondCode, d.type, String(d.actualValue ?? d.thresholdValue ?? ''), d.message.slice(0, 120)];
      await enqueueTemplate(u.whatsappPhone!, 'critical_alert', params, {
        userId: u.id, alertId: alert.id, batchId,
      });
      await prisma.alertDelivery.create({
        data: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone!, status: 'QUEUED' },
      }).catch(() => {});
      anyQueued = true;
    }
  }

  // CRITICAL FIX: drain immediately so critical alerts reach phones in seconds,
  // not at the next cron (up to 9 hours later). Fire-and-forget so log
  // submission isn't blocked on the WhatsApp API.
  if (anyQueued) {
    void import('./whatsapp.service')
      .then(m => m.drainQueue(20))
      .catch(() => { /* queue survives; cron will retry */ });
  }
}
AL
echo "✓ alerts.service (drains queue after raiseAlerts)"
echo ""

echo "════════════════════════════════════════════"
echo "✓ Critical + High audit fixes applied"
echo "════════════════════════════════════════════"
echo ""
echo "Verify:"
echo "  npm run typecheck"
echo "  rm -rf .next && npm run dev"
echo ""
echo "Finding 3 (proxy enforcement) — test manually:"
echo "  1. Create a test user via /admin/users (after Part 4)"
echo "  2. Log in as that user"
echo "  3. Immediately try /dashboard"
echo "  4. Expected: redirected to /settings/pin"