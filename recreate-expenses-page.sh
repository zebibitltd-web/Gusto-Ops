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
  git checkout -b fix/expenses-page
  echo "  ✓ Created branch fix/expenses-page"
elif [ "$CURRENT_BRANCH" != "fix/expenses-page" ]; then
  echo "✗ Switch to main."
  exit 1
fi

echo "▶ 1. Creating Expenses Action (Backend)"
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
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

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
        siteId: p.data.siteId || scope.siteIds[0] || null,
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

echo "▶ 2. Creating Expenses Client UI"
mkdir -p "src/app/(app)/expenses"
cat > "src/app/(app)/expenses/ExpensesClient.tsx" << 'EOF_EXPCL'
'use client';
import { useState } from 'react';
import { createExpense } from '@/app/actions/expenses';
import { useRouter } from 'next/navigation';

export function ExpensesClient({ initialExpenses }: { initialExpenses: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ category: 'Diesel / Fuel', amount: '', note: '', date: new Date().toISOString().slice(0,10) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const total = initialExpenses.reduce((a, e) => a + e.amount, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createExpense({ ...form, amount: Number(form.amount) });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ ...form, amount: '', note: '' }); router.refresh(); }
  }

  return (
    <div className="space-y-6">
      <div className="stat-card">
        <div className="stat-label">Total Expenses (All Time)</div>
        <div className="stat-value text-rose-700">₦{total.toLocaleString()}</div>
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
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Logged By</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {initialExpenses.map(e => (
              <tr key={e.id}>
                <td>{new Date(e.date).toLocaleDateString('en-GB')}</td>
                <td className="font-medium">{e.category}</td>
                <td className="text-slate-500">{e.note || '—'}</td>
                <td>{e.recordedBy?.name || 'System'}</td>
                <td className="text-right font-bold text-rose-700">₦{e.amount.toLocaleString()}</td>
              </tr>
            ))}
            {initialExpenses.length === 0 && <tr><td colSpan={5} className="text-center py-4 text-slate-500">No expenses logged.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
EOF_EXPCL

echo "▶ 3. Creating Expenses Page Route"
cat > "src/app/(app)/expenses/page.tsx" << 'EOF_EXPPG'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { ExpensesClient } from './ExpensesClient';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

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

echo ""
echo "▶ Running typecheck..."
if npm run typecheck; then
  echo ""
  echo "════════════════════════════════════════════════════════"
  echo "  ✓ Expenses page recreated and typecheck passed!"
  echo "════════════════════════════════════════════════════════"
else
  echo "✗ typecheck FAILED"
  exit 1
fi