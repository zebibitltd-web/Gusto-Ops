'use client';
import { EmptyState } from '@/app/components/EmptyState';
import { useState } from 'react';
import { generateMonthlyBills, logSharedUtility, markBillPaid } from '@/app/actions/utilities';
import { useRouter } from 'next/navigation';

export function UtilitiesClient({ initialBills, currentMonth }: { initialBills: any[], currentMonth: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [sharedForm, setSharedForm] = useState({ type: 'POWER_ACTUAL', amount: '', notes: '' });

  async function handleGenerate() {
    setBusy(true); setMsg('');
    const res = await generateMonthlyBills(currentMonth);
    setBusy(false);
    if (res.ok) { setMsg(`Generated ${res.data?.count} fixed bills.`); router.refresh(); }
    else setMsg(res.message);
  }

  async function handleSharedAllocate(e: React.FormEvent) {
    e.preventDefault();
    if (!confirm(`Allocate ₦${Number(sharedForm.amount).toLocaleString()} across active ponds? This will overwrite any existing ${sharedForm.type} bills for ${currentMonth}.`)) return;
    setBusy(true); setMsg('');
    const res = await logSharedUtility({ month: currentMonth, type: sharedForm.type, amount: Number(sharedForm.amount), notes: sharedForm.notes });
    setBusy(false);
    if (res.ok) { setMsg(`Allocated across ${res.data?.count} ponds.`); setSharedForm({ ...sharedForm, amount: '', notes: '' }); router.refresh(); }
    else setMsg(res.message);
  }

  async function handlePay(id: string) {
    if (!confirm('Mark this bill as PAID?')) return;
    setBusy(true);
    await markBillPaid(id);
    setBusy(false);
    router.refresh();
  }

  function changeMonth(e: React.ChangeEvent<HTMLInputElement>) {
    router.push(`/finance/utilities?month=${e.target.value}`);
  }

  const totalPending = initialBills.filter(b => b.status === 'PENDING').reduce((a, b) => a + b.amount, 0);
  const totalPaid = initialBills.filter(b => b.status === 'PAID').reduce((a, b) => a + b.amount, 0);

  return (
    <div className="space-y-6">
      <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex items-center justify-between">
        <div>
          <label className="text-sm font-semibold text-slate-900 block">Select Month</label>
          <p className="text-xs text-slate-500">View and manage bills for any historical month</p>
        </div>
        <input type="month" value={currentMonth} onChange={changeMonth} className="input max-w-[200px]" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="stat-card border-amber-200 bg-amber-50/50">
          <div className="stat-label text-amber-800">Pending Bills ({currentMonth})</div>
          <div className="stat-value text-amber-900">₦{totalPending.toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
        </div>
        <div className="stat-card border-emerald-200 bg-emerald-50/50">
          <div className="stat-label text-emerald-800">Paid Bills ({currentMonth})</div>
          <div className="stat-value text-emerald-900">₦{totalPaid.toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-2">1. Generate Fixed Bills</h2>
          <p className="text-xs text-slate-500 mb-4">Generates pro-rated Rent and Power bills for ponds that were active during {currentMonth}.</p>
          <button onClick={handleGenerate} disabled={busy} className="btn w-full">{busy ? 'Processing...' : 'Generate Fixed Bills'}</button>
        </div>

        <div className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-2">2. Log Farm-Wide Expense</h2>
          <p className="text-xs text-slate-500 mb-4">Diesel is split equally across active ponds. Labor/Water is split by biomass.</p>
          <form onSubmit={handleSharedAllocate} className="space-y-3">
            <div>
              <label className="label">Expense Type</label>
              <select value={sharedForm.type} onChange={e => setSharedForm({...sharedForm, type: e.target.value})} className="input">
                <option value="POWER_ACTUAL">Diesel (Farm-Wide Equal Split)</option>
                <option value="WATER">Water Pumping (Biomass Split)</option>
                <option value="LABOR">Shared Labor (Biomass Split)</option>
                <option value="DEPRECIATION">Equipment Depreciation (Biomass Split)</option>
              </select>
            </div>
            <div><label className="label">Total Bill Amount (₦)</label><input required type="number" value={sharedForm.amount} onChange={e => setSharedForm({...sharedForm, amount: e.target.value})} className="input" placeholder="e.g. 150000" /></div>
            <button type="submit" disabled={busy || !sharedForm.amount} className="btn w-full bg-slate-900 hover:bg-slate-800">{busy ? 'Processing...' : 'Allocate to Active Ponds'}</button>
          </form>
        </div>
      </div>

      {msg && <p className="text-sm font-medium text-teal-700 bg-teal-50 p-3 rounded-lg border border-teal-200">{msg}</p>}

      <div className="card overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <h2 className="font-semibold text-slate-900">Bills for {currentMonth}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Pond</th><th>Type</th><th className="text-right">Amount</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {initialBills.map(b => (
                <tr key={b.id}>
                  <td className="font-semibold text-slate-900">{b.pond.code}</td>
                  <td className="capitalize">{b.type.replace('_', ' ').toLowerCase()}</td>
                  <td className="text-right font-bold">₦{b.amount.toLocaleString('en-US', { maximumFractionDigits: 0 })}</td>
                  <td><span className={`badge ${b.status === 'PAID' ? 'badge-success' : 'badge-warning'}`}>{b.status}</span></td>
                  <td className="text-right">
                    {b.status === 'PENDING' && <button onClick={() => handlePay(b.id)} disabled={busy} className="text-xs text-emerald-600 hover:underline">Mark Paid</button>}
                  </td>
                </tr>
              ))}
              {initialBills.length === 0 && <tr><td colSpan={5} className="p-8"><EmptyState title="No bills generated" message={`There are no bills for ${currentMonth}.`} icon="⚡" /></td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
