'use client';
import { useState } from 'react';
import { createExpense, approveExpense, rejectExpense } from '@/app/actions/expenses';
import { useRouter } from 'next/navigation';

export function ExpensesClient({ initialExpenses, ponds, role }: { initialExpenses: any[], ponds: any[], role: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ category: 'Diesel / Fuel', amount: '', note: '', date: new Date().toISOString().slice(0,10), pondId: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState("ALL");

  const isManager = role === 'OWNER' || role === 'MANAGER';
  const filtered = initialExpenses.filter(e => filter === "ALL" ? true : e.status === filter);
  const total = initialExpenses.filter(e => e.status === 'APPROVED').reduce((a, e) => a + e.amount, 0);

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
        <div className="stat-label">Total Approved Expenses</div>
        <div className="stat-value text-rose-700">₦{total.toLocaleString('en-US')}</div>
      </div>

      <form onSubmit={handleSubmit} className="card p-5 space-y-4">
        <h2 className="font-semibold text-slate-900 text-lg">Log New Expense</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div><label className="label">Category</label><select value={form.category} onChange={e => setForm({...form, category: e.target.value})} className="input"><option>Diesel / Fuel</option><option>Electricity</option><option>Salaries</option><option>Pond Repairs</option><option>Transport</option><option>Other</option></select></div>
          <div><label className="label">Amount (₦)</label><input required type="number" placeholder="0" value={form.amount} onChange={e => setForm({...form, amount: e.target.value})} className="input" /></div>
          <div><label className="label">Date</label><input required type="date" value={form.date} onChange={e => setForm({...form, date: e.target.value})} className="input" /></div>
          <div><label className="label">Pond Allocation</label><select value={form.pondId} onChange={e => setForm({...form, pondId: e.target.value})} className="input"><option value="">— Farm-wide —</option>{ponds.map(p => <option key={p.id} value={p.id}>Pond {p.code}</option>)}</select></div>
          <div className="md:col-span-2"><label className="label">Note</label><input placeholder="e.g. Filled generator" value={form.note} onChange={e => setForm({...form, note: e.target.value})} className="input" /></div>
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Expense'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="flex gap-2 mb-6 border-b border-slate-200 pb-2 overflow-x-auto">
        <button onClick={() => setFilter("PENDING")} className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap ${filter === "PENDING" ? "bg-amber-50 text-amber-700" : "text-slate-600"}`}>Pending Approval</button>
        <button onClick={() => setFilter("APPROVED")} className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap ${filter === "APPROVED" ? "bg-emerald-50 text-emerald-700" : "text-slate-600"}`}>Approved</button>
        <button onClick={() => setFilter("ALL")} className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap ${filter === "ALL" ? "bg-slate-100 text-slate-900" : "text-slate-600"}`}>All</button>
      </div>

      {/* MOBILE CARDS */}
      <div className="md:hidden space-y-3">
        {filtered.map(e => (
          <div key={e.id} className="card p-4">
            <div className="flex justify-between items-start mb-2">
              <div>
                <div className="font-semibold text-slate-900">{e.category}</div>
                <div className="text-xs text-slate-500">{e.pond ? `Pond ${e.pond.code}` : 'Farm-wide'} · {new Date(e.date).toISOString().split('T')[0]}</div>
              </div>
              <span className={`badge ${e.status === 'APPROVED' ? 'badge-success' : e.status === 'PENDING' ? 'badge-warning' : 'badge-danger'}`}>{e.status}</span>
            </div>
            <div className="flex justify-between items-end mt-4 pt-3 border-t border-slate-100">
              <div className="text-xs text-slate-500">{e.recordedBy?.name || 'System'}</div>
              <div className="text-right">
                <div className="font-bold text-rose-700">₦{e.amount.toLocaleString('en-US')}</div>
                {isManager && e.status === 'PENDING' && (
                  <div className="flex gap-2 mt-2">
                    <button onClick={async () => { await approveExpense(e.id); router.refresh(); }} className="text-xs text-emerald-600 hover:underline">Approve</button>
                    <button onClick={async () => { await rejectExpense(e.id); router.refresh(); }} className="text-xs text-rose-600 hover:underline">Reject</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* DESKTOP TABLE */}
      <div className="hidden md:block card overflow-hidden">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Date</th><th>Category</th><th>Allocation</th><th>Logged By</th><th>Status</th><th className="text-right">Amount</th>{isManager && <th className="text-right">Actions</th>}</tr></thead>
          <tbody>
            {filtered.map(e => (
              <tr key={e.id}>
                <td>{new Date(e.date).toISOString().split('T')[0]}</td>
                <td className="font-medium">{e.category}</td>
                <td className="text-slate-500 text-xs">{e.pond ? `Pond ${e.pond.code}` : 'Farm-wide'}</td>
                <td>{e.recordedBy?.name || 'System'}</td>
                <td><span className={`badge ${e.status === 'APPROVED' ? 'badge-success' : e.status === 'PENDING' ? 'badge-warning' : 'badge-danger'}`}>{e.status}</span></td>
                <td className="text-right font-bold text-rose-700">₦{e.amount.toLocaleString('en-US')}</td>
                {isManager && (
                  <td className="text-right space-x-2">
                    {e.status === 'PENDING' && (
                      <>
                        <button onClick={async () => { await approveExpense(e.id); router.refresh(); }} className="text-xs text-emerald-600 hover:underline">Approve</button>
                        <button onClick={async () => { await rejectExpense(e.id); router.refresh(); }} className="text-xs text-rose-600 hover:underline">Reject</button>
                      </>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}
