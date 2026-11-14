#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Preflight"
if git status --porcelain | grep -vE '^\?\?' | grep -q .; then
  echo "✗ Working tree has modified tracked files."
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b fix/hotfixes-and-requests
  echo "  ✓ Created branch fix/hotfixes-and-requests"
elif [ "$CURRENT_BRANCH" != "fix/hotfixes-and-requests" ]; then
  echo "✗ Currently on '$CURRENT_BRANCH'. Switch to main."
  exit 1
fi

echo "▶ Regenerating Prisma Client"
npx prisma generate >/dev/null
echo "  ✓ Prisma Client regenerated"

# 1. Fix Pending Tasks on Closeout
echo "  [1/7] server/services/closeout.service.ts"
cat > src/server/services/closeout.service.ts << 'EOF_CLOSEOUT'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { fcr } from '@/lib/automation/metrics';

export async function computeCloseOut(batchId: string, userId: string, siteIds: string[]) {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      pond: true, logs: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      harvests: { include: { lines: true, costs: true } }, sales: true, costs: true,
      onboarding: true, inputReceipts: true,
    },
  });
  if (!b) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(b.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (b.status === 'CLOSED') throw Object.assign(new Error('Batch already closed'), { status: 409 });

  const systemFeedKg = b.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
  const backfilledFeedKg = b.inputReceipts
    .filter(i => i.itemType === 'FEED' && i.isBackfill && i.unit === 'kg')
    .reduce((a, i) => a + i.quantity, 0);
  const priorFeedKg = backfilledFeedKg > 0 ? backfilledFeedKg : (b.onboarding?.priorFeedKg ?? 0);
  const totalFeed = systemFeedKg + priorFeedKg;

  const inputCost = b.inputReceipts.reduce((a, i) => a + i.totalAmount, 0);
  const miscCost = b.costs.reduce((a, c) => a + c.amount, 0);
  const harvestCost = b.harvests.reduce((a, h) => a + h.costs.reduce((x, c) => x + c.amount, 0), 0);
  const cost = inputCost + miscCost + harvestCost;

  const harvestedKg = b.harvests.reduce((a, h) => a + h.liveWeightKg, 0);
  const harvestDeaths = b.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);
  const dailyDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  const priorDeaths = b.onboarding?.priorDeaths ?? 0;
  const survivors = Math.max(b.fingerlingsStocked - b.fishTransferredOut - (dailyDeaths + harvestDeaths + priorDeaths), 0);
  const mean = b.checks[0]?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG;

  const mortalityBiomass = (harvestDeaths * mean) / 1000;
  const initialBiomass = (b.fingerlingsStocked * b.avgStartWeightG) / 1000;
  const gain = harvestedKg + mortalityBiomass - initialBiomass;
  const finalFcr = gain > 0 ? fcr(totalFeed, gain) : 0;
  const revenue = b.sales.reduce((a, s) => a + s.totalAmount, 0) + (b.onboarding?.priorRevenue ?? 0);
  const expectedKg = (survivors * mean) / 1000;
  const gapKg = expectedKg - harvestedKg;

  return prisma.$transaction(async (tx) => {
    const co = await tx.batchCloseOut.upsert({
      where: { batchId },
      create: {
        batchId, closeDate: new Date(), totalHarvestedKg: harvestedKg, totalRevenue: revenue,
        totalCost: cost, finalFcr, finalSurvivalPct: (survivors / b.fingerlingsStocked) * 100,
        costPerKg: harvestedKg > 0 ? cost / harvestedKg : 0, breakEvenPrice: harvestedKg > 0 ? cost / harvestedKg : 0,
        reconciliationGapKg: gapKg, closedById: userId,
      },
      update: {
        totalHarvestedKg: harvestedKg, totalRevenue: revenue, totalCost: cost, finalFcr,
        finalSurvivalPct: (survivors / b.fingerlingsStocked) * 100, reconciliationGapKg: gapKg,
      },
    });

    await tx.batch.update({
      where: { id: batchId },
      data: { status: 'CLOSED', closedAt: co.closeDate },
    });

    // FIX 5: Auto-skip any pending tasks for this batch
    await tx.task.updateMany({
      where: { batchId, status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } },
      data: { status: 'SKIPPED', notes: 'Batch closed out' },
    });

    await audit('BatchCloseOut', batchId, 'upsert', userId, null, co, undefined, tx);
    return co;
  });
}
EOF_CLOSEOUT

# 2. Fix Dashboard Layout for Multiple Batches
echo "  [2/7] (app)/dashboard/page.tsx"
cat > "src/app/(app)/dashboard/page.tsx" << 'EOF_DASH'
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

  if (batches.length === 0) {
    return (
      <div className="space-y-6 animate-fade-in">
        <NoticeBanner notices={notices} />
        <div className="card p-12 text-center">
          <div className="empty-state-icon mx-auto">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
          </div>
          <div className="empty-state-title">No active batch</div>
          {scope.role !== 'FARM_HAND' && <Link href="/batches/new" className="btn mt-4">Create batch</Link>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <NoticeBanner notices={notices} />

      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">{batches.length} active batch{batches.length !== 1 ? 'es' : ''} across {new Set(batches.map(b => b.pond.siteId)).size} site{new Set(batches.map(b => b.pond.siteId)).size !== 1 ? 's' : ''}</p>
        </div>
      </div>

      {/* FIX 2: Use a responsive grid so multiple batches look good */}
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
            <section key={batch.id} className="card p-5 space-y-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">{batch.pond.site.code} · Pond {batch.pond.code} · Day {day}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Stocked {new Date(batch.stockingDate).toLocaleDateString('en-GB')} · {batch.fingerlingsStocked} fish</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Link href={`/batches/${batch.id}/log`} className="btn-sm">Log</Link>
                  <Link href={`/batches/${batch.id}/growth`} className="btn-sm">Weigh</Link>
                  <Link href={`/batches/${batch.id}`} className="btn-sm">Details</Link>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Card label="Survivors" value={survivors.toString()} sub={`${((survivors / Math.max(batch.fingerlingsStocked, 1)) * 100).toFixed(1)}% survival`} />
                <Card label="Mean weight" value={`${mean.toFixed(0)} g`} sub={intervalSgr ? `SGR ${intervalSgr.toFixed(2)}%/day` : 'No check yet'} />
                <Card label="Biomass" value={`${bKg.toFixed(1)} kg`} />
                <Card label="FCR" value={cumFcr ? cumFcr.toFixed(2) : '—'} sub="Target 1.20" />
              </div>

              <div className="flex items-center justify-between gap-4 text-xs text-slate-600 bg-slate-50 p-2 rounded-lg flex-wrap">
                <span><strong>{plan.pelletMm} mm</strong> · AM {plan.amKg}kg / PM {plan.pmKg}kg</span>
                <span>Rec: <strong className="text-teal-700">{rec.kg} kg</strong></span>
                {openAlerts > 0 && <Link href="/alerts" className="badge-warning">{openAlerts} alerts</Link>}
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
EOF_DASH

# 3. CSV Export API
echo "  [3/7] api/batches/[id]/export/route.ts"
mkdir -p "src/app/api/batches/[id]/export"
cat > "src/app/api/batches/[id]/export/route.ts" << 'EOF_EXPORT'
import { NextResponse } from 'next/server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) return new NextResponse('Unauthorized', { status: 401 });

  const batch = await prisma.batch.findUnique({
    where: { id },
    include: { pond: true, logs: { orderBy: { date: 'asc' } }, checks: { orderBy: { dayNumber: 'asc' } }, harvests: true, sales: true }
  });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return new NextResponse('Not found', { status: 404 });

  let csv = 'Date,Type,Details,Weight/Amount,Notes\n';
  
  batch.logs.forEach(l => {
    csv += `${new Date(l.date).toISOString().split('T')[0]},Log (${l.meal}),Feed: ${l.feedActualKg}kg | Deaths: ${l.deaths},"pH: ${l.ph||''} TAN: ${l.tanMgL||''} DO: ${l.doMgL||''}","${(l.notes||'').replace(/"/g, '""')}"\n`;
  });
  batch.checks.forEach(c => {
    csv += `${new Date(batch.stockingDate.getTime() + c.dayNumber*86400000).toISOString().split('T')[0]},Growth Check,Day ${c.dayNumber},Mean: ${c.meanWeightG}g (SD ${c.sdG?.toFixed(1)||''}),""\n`;
  });
  batch.harvests.forEach(h => {
    csv += `${new Date(h.date).toISOString().split('T')[0]},Harvest (${h.type}),Fish: ${h.fishCount} | Wt: ${h.liveWeightKg}kg,,${h.notes||''}\n`;
  });
  batch.sales.forEach(s => {
    csv += `${new Date(s.date).toISOString().split('T')[0]},Sale (${s.invoiceNo}),Amount: NGN ${s.totalAmount},Status: ${s.status},${s.status === 'PENDING_APPROVAL' ? 'Needs Approval' : ''}\n`;
  });

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="batch-${batch.pond.code}-${batch.id.slice(0,6)}.csv"`,
    },
  });
}
EOF_EXPORT

# 4. Batch Lineage / Tracking Page
echo "  [4/7] (app)/batches/[id]/lineage/page.tsx"
mkdir -p "src/app/(app)/batches/[id]/lineage"
cat > "src/app/(app)/batches/[id]/lineage/page.tsx" << 'EOF_LINEAGE'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { daysBetween } from '@/lib/utils/date';

export default async function LineagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batch = await prisma.batch.findUnique({
    where: { id },
    include: {
      pond: true,
      checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      onboarding: true,
      parentBatch: { include: { pond: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 } } },
      children: { include: { pond: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 } } },
    }
  });

  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) notFound();

  const currentAge = daysBetween(batch.stockingDate, new Date());
  const currentWt = batch.checks[0]?.meanWeightG ?? batch.onboarding?.actualMeanWeightG ?? batch.avgStartWeightG;

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Batch Lineage & Tracking</h1>
          <p className="page-subtitle">Tracking Pond {batch.pond.code} through sorting and transfers</p>
        </div>
        <Link href={`/batches/${batch.id}`} className="btn-secondary">Back to Batch</Link>
      </div>

      <div className="space-y-4 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-300 before:to-transparent">
        
        {batch.parentBatch && (
          <div className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
            <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-slate-200 text-slate-500 shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
            </div>
            <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-slate-200 bg-white shadow">
              <div className="text-xs font-bold text-slate-500 mb-1">Source Batch (Parent)</div>
              <h3 className="font-semibold text-slate-900">Pond {batch.parentBatch.pond.code}</h3>
              <p className="text-sm text-slate-600">Age: {daysBetween(batch.parentBatch.stockingDate, new Date())} days</p>
              <p className="text-sm text-slate-600">Weight: {batch.parentBatch.checks[0]?.meanWeightG || batch.parentBatch.avgStartWeightG}g</p>
              <Link href={`/batches/${batch.parentBatch.id}`} className="text-xs text-teal-600 hover:underline mt-2 block">View Parent</Link>
            </div>
          </div>
        )}

        <div className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
          <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-teal-500 text-white shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
          </div>
          <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-teal-200 bg-teal-50 shadow">
            <div className="text-xs font-bold text-teal-600 mb-1">Current Batch</div>
            <h3 className="font-semibold text-teal-900">Pond {batch.pond.code}</h3>
            <p className="text-sm text-teal-800">Age: {currentAge} days</p>
            <p className="text-sm text-teal-800 font-medium">Weight: {currentWt.toFixed(0)}g</p>
            <p className="text-sm text-teal-800">Stock: {batch.fingerlingsStocked} fish</p>
          </div>
        </div>

        {batch.children.map(child => (
          <div key={child.id} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
            <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-sky-200 text-sky-700 shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" /></svg>
            </div>
            <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] p-4 rounded border border-slate-200 bg-white shadow">
              <div className="text-xs font-bold text-slate-500 mb-1">Sorted / Transfer Out (Child)</div>
              <h3 className="font-semibold text-slate-900">Pond {child.pond.code}</h3>
              <p className="text-sm text-slate-600">Age: {daysBetween(child.stockingDate, new Date())} days</p>
              <p className="text-sm text-slate-600">Weight: {child.checks[0]?.meanWeightG || child.avgStartWeightG}g</p>
              <p className="text-sm text-slate-600">Stock: {child.fingerlingsStocked} fish</p>
              <Link href={`/batches/${child.id}`} className="text-xs text-teal-600 hover:underline mt-2 block">View Child</Link>
            </div>
          </div>
        ))}

      </div>
    </div>
  );
}
EOF_LINEAGE

# 5. Add Export & Lineage buttons to Batch Detail Page
echo "  [5/7] (app)/batches/[id]/page.tsx"
cat > "src/app/(app)/batches/[id]/page.tsx" << 'EOF_BDET'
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

      <div className="flex gap-2 flex-wrap">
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
EOF_BDET

# 6. Vendor Detail Page
echo "  [6/7] (app)/admin/vendors/[id]/page.tsx"
mkdir -p "src/app/(app)/admin/vendors/[id]"
cat > "src/app/(app)/admin/vendors/[id]/page.tsx" << 'EOF_VDET'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';

export default async function VendorDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role !== 'OWNER') redirect('/dashboard');

  const vendor = await prisma.vendor.findUnique({
    where: { id, farmId: scope.farmId },
    include: { inputs: { orderBy: { deliveryDate: 'desc' } } },
  });
  if (!vendor) notFound();

  const totalSpent = vendor.inputs.reduce((a, i) => a + i.totalAmount, 0);
  const outstanding = vendor.inputs.reduce((a, i) => a + (i.totalAmount - i.paidAmount), 0);

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">{vendor.name}</h1>
          <p className="page-subtitle">{vendor.type.replace(/_/g, ' ')} · {vendor.phone || 'No phone'}</p>
        </div>
        <Link href="/admin/vendors" className="btn-secondary">Back to Vendors</Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card"><div className="stat-label">Total Purchases</div><div className="stat-value">₦{totalSpent.toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-label">Outstanding Balance</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-label">Total Deliveries</div><div className="stat-value">{vendor.inputs.length}</div></div>
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Purchase History</h2>
        <table className="data-table">
          <thead><tr><th>Date</th><th>Item</th><th>Qty</th><th className="text-right">Amount</th><th>Status</th></tr></thead>
          <tbody>
            {vendor.inputs.map(i => (
              <tr key={i.id}>
                <td>{new Date(i.deliveryDate).toLocaleDateString('en-GB')}</td>
                <td>{i.itemType} - {i.itemName}</td>
                <td>{i.quantity} {i.unit}</td>
                <td className="text-right">₦{i.totalAmount.toLocaleString()}</td>
                <td><span className={`badge ${i.paymentStatus === 'PAID' ? 'badge-success' : 'badge-warning'}`}>{i.paymentStatus}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
EOF_VDET

# 7. Buyer Detail Page
echo "  [7/7] (app)/buyers/[id]/page.tsx"
mkdir -p "src/app/(app)/buyers/[id]"
cat > "src/app/(app)/buyers/[id]/page.tsx" << 'EOF_BUDET'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';

export default async function BuyerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const buyer = await prisma.buyer.findUnique({
    where: { id, farmId: scope.farmId },
    include: { sales: { orderBy: { date: 'desc' } } },
  });
  if (!buyer) notFound();

  const totalSpent = buyer.sales.reduce((a, s) => a + s.totalAmount, 0);
  const outstanding = buyer.sales.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0);
  const creditUsedPct = buyer.creditLimit > 0 ? (outstanding / buyer.creditLimit) * 100 : 0;

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">{buyer.name}</h1>
          <p className="page-subtitle">{buyer.type} · {buyer.phone || 'No phone'}</p>
        </div>
        <Link href="/buyers" className="btn-secondary">Back to Buyers</Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card"><div className="stat-label">Total Purchases</div><div className="stat-value">₦{totalSpent.toLocaleString()}</div></div>
        <div className="stat-card"><div className="stat-label">Outstanding</div><div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div></div>
        <div className="stat-card">
          <div className="stat-label">Credit Used</div>
          <div className="stat-value">{creditUsedPct.toFixed(0)}%</div>
          <div className="stat-sub">Limit: ₦{buyer.creditLimit.toLocaleString()}</div>
        </div>
      </div>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Purchase History</h2>
        <table className="data-table">
          <thead><tr><th>Invoice</th><th>Date</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
          <tbody>
            {buyer.sales.map(s => (
              <tr key={s.id}>
                <td><Link href={`/sales/${s.id}`} className="text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                <td>{new Date(s.date).toLocaleDateString('en-GB')}</td>
                <td className="text-right">₦{s.totalAmount.toLocaleString()}</td>
                <td className="text-right">₦{s.paidAmount.toLocaleString()}</td>
                <td><span className={`badge ${s.status === 'PAID' ? 'badge-success' : 'badge-warning'}`}>{s.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
EOF_BUDET

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Hotfixes applied and typecheck passed"
  echo "════════════════════════════════════════════════════════"
  echo ""
  echo "  Next steps:"
  echo "    1. git add -A"
  echo "    2. git commit -m 'fix: edge cases, lineage tracking, CSV export, and vendor/buyer details'"
  echo "    3. git push -u origin fix/hotfixes-and-requests"
  echo ""
else
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✗ typecheck FAILED"
  echo "════════════════════════════════════════════════════════"
  exit 1
fi