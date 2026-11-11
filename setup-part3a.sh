#!/usr/bin/env bash
set -euo pipefail
echo "Gusto Ops v3 — Part 3a (dashboard, batches, tasks, alerts, charts)"

[ -f "src/server/services/chart-data.service.ts" ] || { echo "✗ Run setup-part2a.sh first"; exit 1; }
[ -f "src/server/services/projection.service.ts" ] || { echo "✗ Part 2a incomplete"; exit 1; }
echo "✓ Prerequisites OK"

mkdir -p src/app/components/charts
mkdir -p "src/app/(app)/batches/new"
mkdir -p "src/app/(app)/batches/[id]/log"
mkdir -p "src/app/(app)/batches/[id]/growth"
mkdir -p "src/app/(app)/batches/[id]/harvest"
mkdir -p "src/app/(app)/batches/[id]/closeout"
mkdir -p "src/app/(app)/batches/[id]/onboard"
mkdir -p "src/app/(app)/tasks"
mkdir -p "src/app/(app)/alerts"

# ============================================================
# CHARTS — client component
# ============================================================
cat > src/app/components/charts/DashboardCharts.tsx <<'CHART'
'use client';
import {
  LineChart, Line, BarChart, Bar, ComposedChart,
  XAxis, YAxis, Tooltip, Legend, ReferenceLine,
  ResponsiveContainer, CartesianGrid,
} from 'recharts';
import type { ChartData } from '@/server/services/chart-data.service';

const C = {
  teal: '#0d9488', amber: '#d97706', red: '#dc2626',
  green: '#16a34a', slate: '#64748b', blue: '#2563eb',
};

export function DashboardCharts({ data }: { data: ChartData }) {
  if (!data.hasData) {
    return (
      <div className="card p-8 text-center">
        <p className="text-sm text-slate-500">No data yet. Submit a daily log or growth check to start seeing trends.</p>
      </div>
    );
  }
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <GrowthChart data={data.growth} />
      <FcrChart data={data.fcr} />
      <FeedChart data={data.feed} />
      <MortalityChart data={data.mortality} />
      <WaterChart data={data.water} />
    </div>
  );
}

function ChartCard({ title, hint, children, tall }: { title: string; hint?: string; children: React.ReactNode; tall?: boolean }) {
  return (
    <div className={`card p-5 ${tall ? 'md:col-span-2' : ''}`}>
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      </div>
      <div className="h-56">{children}</div>
    </div>
  );
}

function Empty({ msg }: { msg: string }) {
  return <div className="h-full flex items-center justify-center text-sm text-slate-400">{msg}</div>;
}

function GrowthChart({ data }: { data: ChartData['growth'] }) {
  if (data.filter(p => p.actual != null).length < 1) return <ChartCard title="Growth vs plan"><Empty msg="No growth checks yet" /></ChartCard>;
  return (
    <ChartCard title="Growth vs plan" hint="Actual mean weight vs phase target">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Line type="monotone" dataKey="target" stroke={C.slate} strokeDasharray="4 4" dot={false} name="Target (g)" />
          <Line type="monotone" dataKey="actual" stroke={C.teal} dot={{ r: 3 }} connectNulls name="Actual (g)" />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function FcrChart({ data }: { data: ChartData['fcr'] }) {
  if (data.filter(p => p.fcr != null).length < 1) return <ChartCard title="FCR trend"><Empty msg="Needs at least 1 growth check" /></ChartCard>;
  return (
    <ChartCard title="FCR trend" hint="Cumulative FCR vs 1.20 target">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="day" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} domain={['auto', 'auto']} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <ReferenceLine y={1.2} stroke={C.amber} strokeDasharray="4 4" label={{ value: 'Target 1.20', fontSize: 10, fill: C.amber, position: 'insideTopRight' }} />
          <Line type="monotone" dataKey="fcr" stroke={C.teal} dot={{ r: 3 }} connectNulls name="FCR" />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function FeedChart({ data }: { data: ChartData['feed'] }) {
  if (data.length < 2) return <ChartCard title="Feed target vs actual"><Empty msg="Need 2+ days of logs" /></ChartCard>;
  return (
    <ChartCard title="Feed target vs actual" hint="Last 14 days, kg per day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={d => d.slice(5)} />
          <YAxis tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="target" fill={C.slate} name="Target" radius={[4, 4, 0, 0]} />
          <Bar dataKey="actual" fill={C.teal} name="Actual" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function MortalityChart({ data }: { data: ChartData['mortality'] }) {
  if (data.length === 0) return <ChartCard title="Mortality"><Empty msg="No deaths recorded" /></ChartCard>;
  return (
    <ChartCard title="Mortality" hint="Daily bars + cumulative line">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="date" tick={{ fontSize: 10 }} tickFormatter={d => d.slice(5)} />
          <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
          <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
          <Tooltip contentStyle={{ fontSize: 12 }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar yAxisId="left" dataKey="daily" fill={C.red} name="Daily" radius={[4, 4, 0, 0]} />
          <Line yAxisId="right" type="monotone" dataKey="cumulative" stroke={C.amber} dot={false} name="Cumulative" />
        </ComposedChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

function WaterChart({ data }: { data: ChartData['water'] }) {
  if (data.length < 2) return <ChartCard title="Water quality"><Empty msg="Need 2+ days of readings" /></ChartCard>;
  return (
    <ChartCard title="Water quality" hint="pH / TAN / DO · daily averages, last 30 days" tall>
      <div className="grid grid-cols-3 gap-3 h-full">
        <Mini data={data} dataKey="ph" color={C.blue} label="pH" refY={7.5} refLabel="7.5" />
        <Mini data={data} dataKey="tan" color={C.amber} label="TAN (mg/L)" refY={1} refLabel="1.0" />
        <Mini data={data} dataKey="do" color={C.green} label="DO (mg/L)" refY={3} refLabel="3.0" />
      </div>
    </ChartCard>
  );
}

function Mini({ data, dataKey, color, label, refY, refLabel }: {
  data: ChartData['water']; dataKey: 'ph' | 'tan' | 'do';
  color: string; label: string; refY: number; refLabel: string;
}) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-600 mb-1">{label}</div>
      <ResponsiveContainer width="100%" height={160}>
        <LineChart data={data}>
          <XAxis dataKey="date" tick={{ fontSize: 9 }} tickFormatter={d => d.slice(5)} />
          <YAxis tick={{ fontSize: 9 }} domain={['auto', 'auto']} />
          <Tooltip contentStyle={{ fontSize: 11 }} />
          <ReferenceLine y={refY} stroke={C.slate} strokeDasharray="3 3" label={{ value: refLabel, fontSize: 9, fill: C.slate, position: 'insideTopRight' }} />
          <Line type="monotone" dataKey={dataKey} stroke={color} dot={false} connectNulls />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
CHART

# ============================================================
# PROJECTION CARD — server component
# ============================================================
cat > src/app/components/ProjectionCard.tsx <<'PROJ'
import type { Projection, Range3 } from '@/server/services/projection.service';

const STYLE: Record<string, string> = {
  HIGH: 'badge-success',
  MEDIUM: 'badge-info',
  LOW: 'badge-warning',
  INSUFFICIENT: 'badge-neutral',
};

function fmtDate(d: Date | string) {
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function Range({ value, unit = '' }: { value: Range3; unit?: string }) {
  return (
    <span>
      <span className="font-semibold text-slate-900">{value.point.toLocaleString()}{unit}</span>
      <span className="text-xs text-slate-500"> ({value.low.toLocaleString()}–{value.high.toLocaleString()}{unit})</span>
    </span>
  );
}

export function ProjectionCard({ projection }: { projection: Projection }) {
  const { confidence, inputs, harvest, feed, finance, warnings } = projection;

  return (
    <div className="card p-5">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-lg font-semibold text-slate-900">Projections</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Day {inputs.currentDay}</span>
          <span className={STYLE[confidence] ?? STYLE.INSUFFICIENT}>{confidence.toLowerCase()}</span>
        </div>
      </div>

      {confidence === 'INSUFFICIENT' || !harvest ? (
        <div className="text-sm text-slate-600 space-y-1">
          <p>Not enough data to project. Submit logs and complete a growth check to unlock projections.</p>
          <p className="text-xs text-slate-500">{inputs.checksUsed} checks · {inputs.logsUsed} logs · last check {inputs.daysSinceLastCheck}d ago</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Harvest outlook</h3>
            <dl className="text-sm space-y-1.5">
              <div className="flex justify-between"><dt className="text-slate-600">Harvest date</dt><dd className="font-semibold text-slate-900">{fmtDate(harvest.projectedDate)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Days from now</dt><dd className="font-semibold text-slate-900">~{harvest.daysFromNow}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Final weight</dt><dd><Range value={harvest.weightAtHarvest} unit="g" /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Survival</dt><dd><Range value={harvest.finalSurvivalPct} unit="%" /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Final FCR</dt><dd><Range value={harvest.finalFcr} /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Biomass</dt><dd><Range value={harvest.finalBiomassKg} unit="kg" /></dd></div>
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <dt className="text-slate-600">On-track vs plan</dt>
                <dd className={`font-semibold ${harvest.onTrackVsPlan < -20 ? 'text-rose-600' : harvest.onTrackVsPlan < 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {harvest.onTrackVsPlan > 0 ? '+' : ''}{harvest.onTrackVsPlan} g
                </dd>
              </div>
            </dl>
          </section>
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Inputs & economics</h3>
            {feed && (
              <dl className="text-sm space-y-1.5">
                <div className="flex justify-between"><dt className="text-slate-600">Feed to harvest</dt><dd><Range value={feed.kgRequiredToHarvest} unit=" kg" /></dd></div>
                {feed.currentStockKg != null && (
                  <>
                    <div className="flex justify-between"><dt className="text-slate-600">Stock on hand</dt><dd className="text-slate-900">{feed.currentStockKg.toFixed(0)} kg</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-600">Days of stock</dt><dd className={feed.daysOfStockRemaining != null && feed.daysOfStockRemaining < 14 ? 'text-rose-600 font-semibold' : 'text-slate-900'}>{feed.daysOfStockRemaining != null ? `${feed.daysOfStockRemaining} days` : '—'}</dd></div>
                    {feed.reorderBy && <div className="flex justify-between"><dt className="text-slate-600">Reorder by</dt><dd className="font-semibold text-slate-900">{fmtDate(feed.reorderBy)}</dd></div>}
                  </>
                )}
              </dl>
            )}
            {finance && (
              <dl className="text-sm space-y-1.5 mt-4 pt-4 border-t border-slate-200">
                <div className="flex justify-between"><dt className="text-slate-600">Cost so far</dt><dd className="text-slate-900">₦{(finance.totalCostSoFar ?? 0).toLocaleString()}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-600">Projected cost</dt><dd className="text-slate-900">₦{(finance.projectedTotalCost ?? 0).toLocaleString()}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-600">Cost/kg</dt><dd className="text-slate-900">₦{(finance.projectedCostPerKg ?? 0).toLocaleString()}</dd></div>
                {finance.projectedProfit != null && (
                  <div className="flex justify-between"><dt className="text-slate-600">Projected profit</dt><dd className={`font-semibold ${finance.projectedProfit < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>₦{finance.projectedProfit.toLocaleString()}</dd></div>
                )}
                {finance.priceUsedPerKg != null && <p className="text-xs text-slate-500 mt-2">Price: ₦{Math.round(finance.priceUsedPerKg).toLocaleString()}/kg</p>}
              </dl>
            )}
          </section>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="mt-4 pt-4 border-t border-slate-200 text-xs text-amber-800 space-y-1">
          {warnings.map((w, i) => <p key={i}>⚠ {w}</p>)}
        </div>
      )}
      <p className="text-xs text-slate-400 mt-3">Projections use {inputs.checksUsed} checks + {inputs.logsUsed} logs. Weigh every 14 days for accuracy.</p>
    </div>
  );
}
PROJ

# ============================================================
# DASHBOARD
# ============================================================
cat > "src/app/(app)/dashboard/page.tsx" <<'DASH'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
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
  const session = await auth();
  if (!session?.user) redirect('/login');

  const batch = await prisma.batch.findFirst({
    where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { site: { farmId: session.user.farmId } } },
    include: {
      pond: true,
      checks: { orderBy: { dayNumber: 'desc' }, take: 2 },
      logs: true,
      alerts: { where: { acknowledgedAt: null }, orderBy: { createdAt: 'desc' }, take: 5 },
    },
  });

  const notices = await getActiveNotices({ farmId: session.user.farmId, type: 'DASHBOARD_BANNER', roles: [session.user.role as any] }).catch(() => []);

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
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Morning</div>
              <div className="text-lg font-semibold text-slate-900">{plan.amKg} kg</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Evening</div>
              <div className="text-lg font-semibold text-slate-900">{plan.pmKg} kg</div>
            </div>
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-3">
              <div className="text-xs text-teal-700">Recommended</div>
              <div className="text-lg font-semibold text-teal-900">{rec.kg} kg</div>
            </div>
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
        <div className="page-header mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Trends</h2>
        </div>
        <DashboardCharts data={chartData} />
      </section>
    </div>
  );
}
DASH

# ============================================================
# BATCHES LIST
# ============================================================
cat > "src/app/(app)/batches/page.tsx" <<'BATCHES'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

export default async function BatchesPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const batches = await prisma.batch.findMany({
    where: { pond: { site: { farmId: session.user.farmId } } },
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
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold flex-shrink-0 ${isActive ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>
                    {b.pond.code}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}%</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Stocked {new Date(b.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                      {isActive && ` · Day ${day}`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className={`badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>
                    {b.status.toLowerCase()}
                  </span>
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

# ============================================================
# BATCHES NEW
# ============================================================
cat > "src/app/(app)/batches/new/page.tsx" <<'NEWB'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { NewBatchClient } from './NewBatchClient';

export const dynamic = 'force-dynamic';

export default async function NewBatchPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role === 'FARM_HAND') redirect('/batches');

  const ponds = await prisma.pond.findMany({
    where: { site: { farmId: session.user.farmId, active: true } },
    include: {
      site: true,
      batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } }, select: { id: true } },
    },
    orderBy: { code: 'asc' },
  });

  return (
    <div className="space-y-4 max-w-lg animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">New batch</h1>
          <p className="page-subtitle">Start a new grow-out cycle on an empty pond</p>
        </div>
      </div>
      <NewBatchClient
        ponds={ponds.map(p => ({ id: p.id, code: p.code, siteCode: p.site.code, hasActiveBatch: p.batches.length > 0 }))}
      />
    </div>
  );
}
NEWB

cat > "src/app/(app)/batches/new/NewBatchClient.tsx" <<'NEWBC'
'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useOnlineMutation } from '@/lib/offline/useMutation';

interface PondOpt { id: string; code: string; siteCode: string; hasActiveBatch: boolean; }

export function NewBatchClient({ ponds }: { ponds: PondOpt[] }) {
  const router = useRouter();
  const { submit, online } = useOnlineMutation<{ id: string }>('/api/batches');
  const [form, setForm] = useState({
    pondId: ponds.find(p => !p.hasActiveBatch)?.id ?? '',
    stockingDate: new Date().toISOString().slice(0, 10),
    fingerlingsStocked: '800',
    avgStartWeightG: '60',
    feedBrand: 'Blue Crown',
    proteinPct: '45',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await submit({
      pondId: form.pondId,
      stockingDate: form.stockingDate,
      fingerlingsStocked: Number(form.fingerlingsStocked),
      avgStartWeightG: Number(form.avgStartWeightG),
      feedBrand: form.feedBrand,
      proteinPct: Number(form.proteinPct),
    });
    setBusy(false);
    if (res.queued) { setMsg('Queued — will sync when online'); return; }
    if (res.error) { setMsg(`Error: ${res.error}`); return; }
    router.push(`/batches/${res.data?.id}`);
  }

  if (ponds.length === 0) {
    return <div className="card p-6 text-sm text-slate-600">No ponds exist. Ask an admin to create a pond in <code className="bg-slate-100 px-1 rounded">/admin/farms</code> first.</div>;
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div>
        <label className="label">Pond</label>
        <select value={form.pondId} onChange={e => setForm({ ...form, pondId: e.target.value })} className="input" required>
          {ponds.map(p => (
            <option key={p.id} value={p.id} disabled={p.hasActiveBatch}>
              {p.siteCode} · {p.code}{p.hasActiveBatch ? ' (has active batch)' : ''}
            </option>
          ))}
        </select>
      </div>
      <div><label className="label">Stocking date</label><input type="date" value={form.stockingDate} onChange={e => setForm({ ...form, stockingDate: e.target.value })} className="input" required /></div>
      <div><label className="label">Fingerlings stocked</label><input type="number" value={form.fingerlingsStocked} onChange={e => setForm({ ...form, fingerlingsStocked: e.target.value })} className="input" required min={1} /></div>
      <div><label className="label">Average start weight (g)</label><input type="number" step="0.1" value={form.avgStartWeightG} onChange={e => setForm({ ...form, avgStartWeightG: e.target.value })} className="input" required /></div>
      <div><label className="label">Feed brand</label><input value={form.feedBrand} onChange={e => setForm({ ...form, feedBrand: e.target.value })} className="input" required /></div>
      <div><label className="label">Protein %</label><input type="number" value={form.proteinPct} onChange={e => setForm({ ...form, proteinPct: e.target.value })} className="input" required min={0} max={100} /></div>
      <button className="btn w-full" disabled={busy}>{busy ? 'Creating…' : 'Create batch'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
NEWBC

# ============================================================
# BATCH DETAIL — async params
# ============================================================
cat > "src/app/(app)/batches/[id]/page.tsx" <<'BDET'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

export default async function BatchDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');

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
  if (!b || b.pond.site.farmId !== session.user.farmId) notFound();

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
          <div>
            <strong className="text-amber-900">Onboarding required.</strong>
            <span className="text-amber-800 ml-1">Batch is {day} days old but has no growth baseline.</span>
          </div>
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
        {b.logs.length === 0 ? (
          <p className="text-sm text-slate-500">No logs yet.</p>
        ) : (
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
        {b.checks.length === 0 ? (
          <p className="text-sm text-slate-500">No checks yet.</p>
        ) : (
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

# ============================================================
# Sub-pages — async params required
# ============================================================
cat > "src/app/(app)/batches/[id]/log/page.tsx" <<'LOG'
import { LogForm } from '@/app/components/forms/LogForm';

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Daily log</h1>
      </div>
      <LogForm batchId={id} />
    </div>
  );
}
LOG

cat > "src/app/(app)/batches/[id]/growth/page.tsx" <<'GRW'
import { GrowthForm } from '@/app/components/forms/GrowthForm';
import { prisma } from '@/lib/prisma';
import { daysBetween } from '@/lib/utils/date';

const SCHEDULED = [14, 28, 42, 56, 70, 84, 98, 112, 126, 133];

export default async function GrowthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await prisma.batch.findUnique({ where: { id } });
  const currentDay = b ? daysBetween(b.stockingDate, new Date()) + 1 : 1;
  const suggestedDay = SCHEDULED.find(d => d >= currentDay) ?? currentDay;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Growth check</h1>
      </div>
      <GrowthForm batchId={id} defaultDay={suggestedDay} />
    </div>
  );
}
GRW

cat > "src/app/(app)/batches/[id]/harvest/page.tsx" <<'HRV'
import { HarvestForm } from '@/app/components/forms/HarvestForm';

export default async function HarvestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Record harvest</h1>
      </div>
      <HarvestForm batchId={id} />
    </div>
  );
}
HRV

cat > "src/app/(app)/batches/[id]/closeout/page.tsx" <<'CO'
'use client';
import { useState, use } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export default function CloseoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { submit } = useOnlineMutation<{ finalFcr: number; finalSurvivalPct: number }>('/api/closeout');
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    const res = await submit({ batchId: id });
    setMsg(res.queued ? 'Queued — will run when online'
      : res.error ? `Error: ${res.error}`
      : `Closed: FCR ${res.data?.finalFcr.toFixed(2)}, survival ${res.data?.finalSurvivalPct.toFixed(1)}%`);
  }

  return (
    <div className="space-y-3 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Close-out batch</h1>
      </div>
      <div className="card p-6 space-y-3">
        <p className="text-sm text-slate-600">Computes final FCR, survival, cost/kg, and reconciliation gap from all data.</p>
        <button onClick={run} className="btn">Run close-out</button>
        {msg && <div className="text-sm text-teal-800">{msg}</div>}
      </div>
    </div>
  );
}
CO

cat > "src/app/(app)/batches/[id]/onboard/page.tsx" <<'ONB'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { OnboardForm } from '@/app/components/forms/OnboardForm';

export const dynamic = 'force-dynamic';

export default async function OnboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');

  const b = await prisma.batch.findUnique({
    where: { id },
    include: { pond: { include: { site: true } }, onboarding: true },
  });
  if (!b || b.pond.site.farmId !== session.user.farmId) notFound();
  if (b.onboarding) redirect(`/batches/${id}`);

  const day = daysBetween(b.stockingDate, new Date()) + 1;
  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Onboard batch — Day {day}</h1>
      </div>
      <div className="card p-6">
        <OnboardForm batchId={b.id} dayNumber={day} />
      </div>
    </div>
  );
}
ONB

# ============================================================
# TASKS
# ============================================================
cat > src/app/components/TaskList.tsx <<'TASKLIST'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export interface TaskItem {
  id: string; title: string; description: string | null;
  dueAt: string; status: string; type: string;
  pondCode: string | null; siteCode: string;
}

export function TaskList({ tasks: initial }: { tasks: TaskItem[] }) {
  const [tasks, setTasks] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { submit, online } = useOnlineMutation<{ id: string; status: string }>('/api/tasks/complete');

  async function complete(id: string) {
    setBusy(id); setMsg(null);
    const res = await submit({ taskId: id });
    if (res.queued) {
      setTasks(ts => ts.map(t => t.id === id ? { ...t, status: 'COMPLETED' } : t));
      setMsg('Task queued — will sync when online.');
    } else if (res.error) setMsg(`Failed: ${res.error}`);
    else {
      setTasks(ts => ts.map(t => t.id === id ? { ...t, status: 'COMPLETED' } : t));
      setMsg('Task completed.');
    }
    setBusy(null);
  }

  if (tasks.length === 0) {
    return (
      <div className="card p-12">
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <div className="empty-state-title">No pending tasks</div>
          <div className="empty-state-desc">You&apos;re all caught up.</div>
        </div>
      </div>
    );
  }

  const now = Date.now();
  return (
    <div className="space-y-2">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — completions will sync'}</div>
      {msg && <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-sm text-sky-800">{msg}</div>}
      {tasks.map(t => {
        const due = new Date(t.dueAt).getTime();
        const overdue = t.status === 'PENDING' && due < now;
        return (
          <div key={t.id} className={`card p-4 flex items-center justify-between gap-3 ${overdue ? 'border-rose-200 bg-rose-50/50' : ''}`}>
            <div className="flex items-start gap-3 flex-1 min-w-0">
              <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${overdue ? 'bg-rose-100 text-rose-600' : 'bg-slate-100 text-slate-600'}`}>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-900 text-sm">{t.pondCode ? `${t.pondCode} · ` : ''}{t.title}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {new Date(t.dueAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  <span className="mx-1.5">·</span>{t.type.toLowerCase().replace(/_/g, ' ')}
                  <span className="mx-1.5">·</span>{t.siteCode}
                </div>
                {t.description && <div className="text-xs text-slate-400 mt-1">{t.description}</div>}
              </div>
            </div>
            {t.status === 'PENDING' || t.status === 'OVERDUE' || t.status === 'IN_PROGRESS' ? (
              <button className="btn-sm" disabled={busy === t.id} onClick={() => complete(t.id)}>
                {busy === t.id ? '…' : 'Mark done'}
              </button>
            ) : (
              <span className="badge-success">{t.status.toLowerCase()}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
TASKLIST

cat > "src/app/(app)/tasks/page.tsx" <<'TASKSP'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { TaskList, type TaskItem } from '@/app/components/TaskList';

export const dynamic = 'force-dynamic';

export default async function TasksPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const tasks = await prisma.task.findMany({
    where: { siteId: { in: scope.siteIds }, status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } },
    include: { pond: { select: { code: true } }, site: { select: { code: true } } },
    orderBy: { dueAt: 'asc' },
    take: 100,
  });

  const items: TaskItem[] = tasks.map(t => ({
    id: t.id, title: t.title, description: t.description,
    dueAt: t.dueAt.toISOString(), status: t.status, type: t.type,
    pondCode: t.pond ? t.pond.code : null, siteCode: t.site.code,
  }));

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tasks</h1>
          <p className="page-subtitle">Pending and overdue across all your sites</p>
        </div>
      </div>
      <TaskList tasks={items} />
    </div>
  );
}
TASKSP

# ============================================================
# ALERTS
# ============================================================
cat > "src/app/(app)/alerts/page.tsx" <<'ALRTSP'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { AlertsList } from '@/app/components/AlertsList';
import { redirect } from 'next/navigation';

export default async function AlertsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const alerts = await prisma.alert.findMany({
    where: { batch: { pond: { site: { farmId: session.user.farmId } } }, acknowledgedAt: null },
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
      <div className="card p-5">
        <AlertsList alerts={alerts} />
      </div>
    </div>
  );
}
ALRTSP

echo ""
echo "════════════════════════════════════════════"
echo "✓ Part 3a complete — 17 files"
echo "════════════════════════════════════════════"
echo ""
echo "Verify:"
echo "  npm run typecheck"
echo ""
echo "Expected errors: LogForm, GrowthForm, HarvestForm, OnboardForm missing"
echo "  — these are in Part 3b, delivered next"
echo ""
echo "Don't run 'npm run dev' yet — 4 forms still missing."
echo "Reply 'continue' for Part 3b (forms + sales + inputs)."