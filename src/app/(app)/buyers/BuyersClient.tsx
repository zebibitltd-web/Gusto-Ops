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
