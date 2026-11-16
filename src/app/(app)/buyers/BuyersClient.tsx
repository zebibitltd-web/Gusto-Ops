'use client';
import { useState } from 'react';
import { createBuyer, updateBuyerCredit, toggleBuyerActive, calculateCreditLimit } from '@/app/actions/buyers';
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

  async function handleCalculate(id: string) {
    if (!confirm('This will analyze their purchase history and automatically update their credit limit. Continue?')) return;
    setBusy(true);
    const res = await calculateCreditLimit(id);
    setBusy(false);
    if (res.ok) {
      alert(`Limit updated to ₦${res.data?.limit.toLocaleString()}\n\nReasoning: ${res.data?.reasoning}`);
      router.refresh();
    } else {
      alert(res.message);
    }
  }

  async function handleToggleActive(id: string, currentActive: boolean) {
    const res = await toggleBuyerActive({ buyerId: id, active: !currentActive });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="card p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-slate-900 text-lg">Add Buyer</h2>
          <p className="text-sm text-slate-500">Register a new customer and set their initial credit limit.</p>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="label">Business Name</label>
            <input required placeholder="e.g. Ikeja Retail" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          </div>
          <div>
            <label className="label">Phone Number</label>
            <input type="tel" placeholder="+234..." value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
          </div>
          <div>
            <label className="label">Buyer Type</label>
            <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} className="input">
              <option value="wholesaler">Wholesaler</option>
              <option value="retailer">Retailer</option>
              <option value="restaurant">Restaurant</option>
              <option value="institution">Institution</option>
              <option value="consumer">Consumer</option>
            </select>
          </div>
          <div>
            <label className="label">Initial Credit Limit (₦)</label>
            <input required type="number" min="0" placeholder="0" value={form.creditLimit} onChange={e => setForm({...form, creditLimit: e.target.value})} className="input" />
          </div>
        </div>
        
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Buyer'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Buyer</th>
                <th>Type</th>
                <th>Phone</th>
                <th className="text-right">Spent</th>
                <th className="text-right">Outstanding</th>
                <th className="text-right">Credit Limit</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {buyers.map(b => {
                const totalSpent = b.sales.reduce((a: number, s: any) => a + s.totalAmount, 0);
                const outstanding = b.sales.reduce((a: number, s: any) => a + (s.totalAmount - s.paidAmount), 0);
                return (
                  <tr key={b.id} className={!b.active ? 'opacity-60' : ''}>
                    <td className="font-medium text-slate-900 whitespace-nowrap">{b.name}</td>
                    <td className="capitalize">{b.type}</td>
                    <td>{b.phone || '—'}</td>
                    <td className="text-right">₦{totalSpent.toLocaleString('en-US')}</td>
                    <td className={`text-right font-medium ${outstanding > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                      ₦{outstanding.toLocaleString('en-US')}
                    </td>
                    <td className="text-right font-semibold text-slate-900">₦{b.creditLimit.toLocaleString('en-US')}</td>
                    <td>
                      <span className={`badge ${b.active ? 'badge-success' : 'badge-danger'}`}>
                        {b.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-3">
                        <button onClick={() => handleCalculate(b.id)} className="text-xs text-purple-600 hover:underline font-medium">Auto-Score</button>
                        <button onClick={() => handleEditCredit(b.id, b.creditLimit)} className="text-xs text-sky-600 hover:underline">Manual</button>
                        <button onClick={() => handleToggleActive(b.id, b.active)} className="text-xs text-amber-600 hover:underline">
                          {b.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {buyers.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-slate-500">No buyers added yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
