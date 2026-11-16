#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Restoring Lost Features (Batch B & C) and Fixing Logic..."

# 1. Allow Farm Hands to access Expenses (Action)
cat > src/app/actions/expenses.ts << 'EOF_EXP'
'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function createExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  
  // FARM HANDS CAN NOW LOG EXPENSES
  const schema = z.object({
    siteId: z.string().optional().nullable(),
    category: z.string().min(1).max(50),
    amount: z.number().positive(),
    note: z.string().max(500).optional(),
    date: z.string(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        siteId: p.data.siteId || scope.siteId || scope.siteIds[0] || null,
        category: p.data.category,
        amount: p.data.amount,
        note: p.data.note ?? null,
        date: new Date(p.data.date),
        recordedById: scope.userId,
      },
    });
    await audit('Expense', expense.id, 'create', scope.userId, null, expense);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id: expense.id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
EOF_EXP

# 2. Allow Farm Hands to access Expenses (Page)
cat > "src/app/(app)/expenses/page.tsx" << 'EOF_EXPPG'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ExpensesClient } from './ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  
  // REMOVED FARM_HAND REDIRECT
  const expenses = await prisma.expense.findMany({
    where: { farmId: scope.farmId },
    include: { site: { select: { code: true } }, recordedBy: { select: { name: true } } },
    orderBy: { date: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Operational Expenses</h1>
          <p className="page-subtitle">Track diesel, salaries, repairs, and other farm costs</p>
        </div>
      </div>
      <ExpensesClient initialExpenses={expenses} />
    </div>
  );
}
EOF_EXPPG

# 3. Fix Admin Dashboard Link for Buyers
sed -i "s|{ href: '/admin/buyers', title: 'Buyers'|{ href: '/buyers', title: 'Buyers'|" "src/app/(app)/admin/page.tsx"

# 4. Restore Dashboard Financials (Net Cash)
cat > "src/app/(app)/dashboard/page.tsx" << 'EOF_DASH'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg, plannedFeedForDay } from '@/lib/automation/feed';
import { daysBetween } from '@/lib/utils/date';
import { getActiveNotices } from '@/lib/notices';
import { NoticeBanner } from '@/app/components/NoticeBanner';
import { WeatherWidget } from '@/app/components/WeatherWidget';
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

  // RESTORED FINANCIALS
  let financials = null;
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
  }

  return (
    <div className="space-y-6 animate-fade-in max-w-7xl mx-auto">
      <NoticeBanner notices={notices} />
      <WeatherWidget />

      <div className="page-header">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Good day, {scope.role === 'OWNER' ? 'Boss' : scope.role === 'MANAGER' ? 'Manager' : 'Team'}.</h1>
          <p className="text-sm text-slate-500 mt-1">Here is your overview for today.</p>
        </div>
      </div>

      {financials && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <Card label="Revenue" value={`₦${financials.totalRevenue.toLocaleString()}`} sub={`₦${financials.collected.toLocaleString()} collected`} trend="up" />
          <Card label="Expenses" value={`₦${financials.expenses.toLocaleString()}`} sub="Farm-wide operational" trend="down" />
          <Card label="Input Costs" value={`₦${financials.inputs.toLocaleString()}`} sub="Feed, fingerlings, etc." />
          <Card label="Net Cash" value={`₦${(financials.collected - financials.expenses - financials.inputs).toLocaleString()}`} sub="Collected - Expenses - Inputs" />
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
EOF_DASH

echo "▶ Restoring Buyers Page (Just in case)"
mkdir -p "src/app/(app)/buyers"
cat > "src/app/(app)/buyers/page.tsx" << 'EOF_BUYPAGE'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { BuyersClient } from './BuyersClient';

export const dynamic = 'force-dynamic';

export default async function BuyersPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const buyers = await prisma.buyer.findMany({
    where: { farmId: scope.farmId },
    include: { sales: { select: { totalAmount: true, paidAmount: true } } },
    orderBy: { name: 'asc' },
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-4xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Buyers</h1>
          <p className="page-subtitle">Manage customers and credit limits</p>
        </div>
      </div>
      <BuyersClient buyers={buyers} />
    </div>
  );
}
EOF_BUYPAGE

cat > "src/app/(app)/buyers/BuyersClient.tsx" << 'EOF_BUYCL'
'use client';
import { useState } from 'react';
import { createBuyer, updateBuyerCredit } from '@/app/actions/buyers';
import { useRouter } from 'next/navigation';

export function BuyersClient({ buyers }: { buyers: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createBuyer({ ...form, creditLimit: Number(form.creditLimit) });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' }); router.refresh(); }
  }

  async function handleEditCredit(id: string, currentLimit: number) {
    const val = prompt('Enter new credit limit (₦):', String(currentLimit));
    if (val === null) return;
    const res = await updateBuyerCredit({ buyerId: id, creditLimit: Number(val) });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add Buyer</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <input required placeholder="Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <input placeholder="Phone" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
          <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} className="input">
            <option value="wholesaler">Wholesaler</option>
            <option value="retailer">Retailer</option>
            <option value="restaurant">Restaurant</option>
            <option value="consumer">Consumer</option>
          </select>
          <input type="number" placeholder="Credit Limit (₦)" value={form.creditLimit} onChange={e => setForm({...form, creditLimit: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Buyer'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Name</th><th>Type</th><th>Phone</th><th>Total Spent</th><th>Outstanding</th><th>Credit Limit</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {buyers.map(b => {
              const totalSpent = b.sales.reduce((a: number, s: any) => a + s.totalAmount, 0);
              const outstanding = b.sales.reduce((a: number, s: any) => a + (s.totalAmount - s.paidAmount), 0);
              return (
                <tr key={b.id}>
                  <td className="font-medium text-slate-900">{b.name}</td>
                  <td>{b.type}</td>
                  <td>{b.phone || '—'}</td>
                  <td>₦{totalSpent.toLocaleString()}</td>
                  <td className="text-rose-600 font-medium">₦{outstanding.toLocaleString()}</td>
                  <td>₦{b.creditLimit.toLocaleString()}</td>
                  <td className="text-right"><button onClick={() => handleEditCredit(b.id, b.creditLimit)} className="text-xs text-sky-600 hover:underline">Edit Limit</button></td>
                </tr>
              );
            })}
            {buyers.length === 0 && <tr><td colSpan={7} className="text-center py-4 text-slate-500">No buyers yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
EOF_BUYCL

echo "▶ Running typecheck..."
npm run typecheck