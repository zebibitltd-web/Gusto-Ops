#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Preflight"
if git status --porcelain | grep -vE '^\?\?' | grep -q .; then
  echo "✗ Working tree has modified tracked files. Commit or stash first."
  exit 1
fi

CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" = "main" ]; then
  git checkout -b fix/final-hydration-fix
  echo "  ✓ Created branch fix/final-hydration-fix"
elif [ "$CURRENT_BRANCH" != "fix/final-hydration-fix" ]; then
  echo "✗ Switch to main."
  exit 1
fi

echo "▶ 1. Fixing Expenses Page (Allow Farm Hands & Fix Hydration)"
cat > "src/app/(app)/expenses/page.tsx" << 'EOF_EXPPG'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ExpensesClient } from './ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  
  // Explicitly removed any FARM_HAND redirects here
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
      <ExpensesClient initialExpenses={expenses} role={scope.role} />
    </div>
  );
}
EOF_EXPPG

cat > "src/app/(app)/expenses/ExpensesClient.tsx" << 'EOF_EXPCL'
'use client';
import { useState } from 'react';
import { createExpense, approveExpense, rejectExpense } from '@/app/actions/expenses';
import { useRouter } from 'next/navigation';

export function ExpensesClient({ initialExpenses, role }: { initialExpenses: any[], role: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ category: 'Diesel / Fuel', amount: '', note: '', date: new Date().toISOString().slice(0,10) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const isManager = role === 'OWNER' || role === 'MANAGER';
  
  // HYDRATION FIX: Force 'en-US' locale for numbers
  const total = initialExpenses.filter(e => e.status === 'APPROVED').reduce((a, e) => a + e.amount, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createExpense({ ...form, amount: Number(form.amount) });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ ...form, amount: '', note: '' }); router.refresh(); }
  }

  async function handleApprove(id: string) {
    await approveExpense(id);
    router.refresh();
  }

  async function handleReject(id: string) {
    if (!confirm('Are you sure you want to reject this expense?')) return;
    await rejectExpense(id);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="stat-card">
        <div className="stat-label">Total Approved Expenses</div>
        <div className="stat-value text-rose-700">₦{total.toLocaleString('en-US')}</div>
      </div>

      <form onSubmit={handleSubmit} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Log New Expense</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <select value={form.category} onChange={e => setForm({...form, category: e.target.value})} className="input">
            <option>Diesel / Fuel</option>
            <option>Electricity</option>
            <option>Salaries</option>
            <option>Pond Repairs</option>
            <option>Transport</option>
            <option>Other</option>
          </select>
          <input required type="number" placeholder="Amount (₦)" value={form.amount} onChange={e => setForm({...form, amount: e.target.value})} className="input" />
          <input required type="date" value={form.date} onChange={e => setForm({...form, date: e.target.value})} className="input" />
          <input placeholder="Note (optional)" value={form.note} onChange={e => setForm({...form, note: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Expense'}</button>
        {!isManager && <p className="text-xs text-amber-600">Note: Farm Hand expenses require Manager approval.</p>}
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Logged By</th><th>Status</th><th className="text-right">Amount</th>{isManager && <th className="text-right">Actions</th>}</tr></thead>
          <tbody>
            {initialExpenses.map(e => (
              <tr key={e.id}>
                {/* HYDRATION FIX: ISO string instead of toLocaleDateString */}
                <td>{new Date(e.date).toISOString().split('T')[0]}</td>
                <td className="font-medium">{e.category}</td>
                <td className="text-slate-500">{e.note || '—'}</td>
                <td>{e.recordedBy?.name || 'System'}</td>
                <td>
                  <span className={`badge ${e.status === 'APPROVED' ? 'badge-success' : e.status === 'PENDING' ? 'badge-warning' : 'badge-danger'}`}>
                    {e.status}
                  </span>
                </td>
                <td className="text-right font-bold text-rose-700">₦{e.amount.toLocaleString('en-US')}</td>
                {isManager && (
                  <td className="text-right space-x-2">
                    {e.status === 'PENDING' && (
                      <>
                        <button onClick={() => handleApprove(e.id)} className="text-xs text-emerald-600 hover:underline">Approve</button>
                        <button onClick={() => handleReject(e.id)} className="text-xs text-rose-600 hover:underline">Reject</button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {initialExpenses.length === 0 && <tr><td colSpan={isManager ? 7 : 6} className="text-center py-4 text-slate-500">No expenses logged.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
EOF_EXPCL

echo "▶ 2. Fixing Buyers UI (Hydration Fix)"
sed -i "s/totalSpent.toLocaleString()/totalSpent.toLocaleString('en-US')/g" "src/app/(app)/buyers/BuyersClient.tsx"
sed -i "s/outstanding.toLocaleString()/outstanding.toLocaleString('en-US')/g" "src/app/(app)/buyers/BuyersClient.tsx"
sed -i "s/b.creditLimit.toLocaleString()/b.creditLimit.toLocaleString('en-US')/g" "src/app/(app)/buyers/BuyersClient.tsx"

echo "▶ 3. Fixing Dashboard (Hydration Fix)"
sed -i "s/financials.totalRevenue.toLocaleString()/financials.totalRevenue.toLocaleString('en-US')/g" "src/app/(app)/dashboard/page.tsx"
sed -i "s/financials.collected.toLocaleString()/financials.collected.toLocaleString('en-US')/g" "src/app/(app)/dashboard/page.tsx"
sed -i "s/financials.expenses.toLocaleString()/financials.expenses.toLocaleString('en-US')/g" "src/app/(app)/dashboard/page.tsx"
sed -i "s/financials.inputs.toLocaleString()/financials.inputs.toLocaleString('en-US')/g" "src/app/(app)/dashboard/page.tsx"
sed -i "s/(financials.collected - financials.expenses - financials.inputs).toLocaleString()/(financials.collected - financials.expenses - financials.inputs).toLocaleString('en-US')/g" "src/app/(app)/dashboard/page.tsx"

echo "▶ Running typecheck..."
if npm run typecheck; then
  echo "✓ Typecheck passed!"
else
  echo "✗ Typecheck failed. Do NOT push."
  exit 1
fi