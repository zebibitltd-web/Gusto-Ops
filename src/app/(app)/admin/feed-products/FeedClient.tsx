'use client';
import { useState } from 'react';
import { createFeedProduct, adjustStock, deleteFeedProduct, updateFeedProduct } from '@/app/actions/admin-feed-products';
import { useRouter } from 'next/navigation';

export function FeedClient({ feeds }: { feeds: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', brand: '', proteinPct: '45', pelletSizeMm: '3', kgPerBag: '15', costPerKg: '1200', stockKg: '0' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createFeedProduct({
      ...form,
      proteinPct: Number(form.proteinPct),
      pelletSizeMm: Number(form.pelletSizeMm),
      kgPerBag: Number(form.kgPerBag),
      costPerKg: Number(form.costPerKg),
      stockKg: Number(form.stockKg),
    });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', brand: '', proteinPct: '45', pelletSizeMm: '3', kgPerBag: '15', costPerKg: '1200', stockKg: '0' }); router.refresh(); }
  }

  async function handleEdit(f: any) {
    const name = prompt('Enter new Feed Name:', f.name); if (!name) return;
    const brand = prompt('Enter new Brand:', f.brand); if (!brand) return;
    const cost = prompt('Enter new Cost per kg (₦):', String(f.costPerKg)); if (!cost) return;
    const res = await updateFeedProduct({ feedProductId: f.id, name, brand, proteinPct: f.proteinPct, pelletSizeMm: f.pelletSizeMm, kgPerBag: f.kgPerBag, costPerKg: Number(cost) });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  async function handleStock(id: string, currentStock: number) {
    const val = prompt('Enter new physical stock (kg):', String(currentStock));
    if (val === null) return;
    const res = await adjustStock({ feedProductId: id, stockKg: Number(val) });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  async function handleDelete(id: string) {
    if (!confirm('Are you sure? This only works if the feed has never been used.')) return;
    const res = await deleteFeedProduct(id);
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add Feed Product</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          <input required placeholder="Brand (e.g. Blue Crown)" value={form.brand} onChange={e => setForm({...form, brand: e.target.value})} className="input" />
          <input required placeholder="Name (e.g. Grower)" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <input required type="number" placeholder="Protein %" value={form.proteinPct} onChange={e => setForm({...form, proteinPct: e.target.value})} className="input" />
          <input required type="number" step="0.1" placeholder="Pellet Size (mm)" value={form.pelletSizeMm} onChange={e => setForm({...form, pelletSizeMm: e.target.value})} className="input" />
          <input required type="number" step="0.1" placeholder="Bag Size (kg)" value={form.kgPerBag} onChange={e => setForm({...form, kgPerBag: e.target.value})} className="input" />
          <input required type="number" placeholder="Cost/kg (₦)" value={form.costPerKg} onChange={e => setForm({...form, costPerKg: e.target.value})} className="input" />
          <input required type="number" placeholder="Initial Stock (kg)" value={form.stockKg} onChange={e => setForm({...form, stockKg: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Feed'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Brand</th><th>Name</th><th>Protein</th><th>Pellet</th><th>Bag</th><th>Cost/kg</th><th>Stock</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {feeds.map(f => (
              <tr key={f.id}>
                <td className="font-medium text-slate-900">{f.brand}</td>
                <td>{f.name}</td>
                <td>{f.proteinPct}%</td>
                <td>{f.pelletSizeMm ? `${f.pelletSizeMm} mm` : '—'}</td>
                <td>{f.kgPerBag} kg</td>
                <td>₦{f.costPerKg.toLocaleString()}</td>
                <td className={`font-bold ${f.stockKg < 50 ? 'text-rose-600' : 'text-emerald-600'}`}>{f.stockKg.toFixed(0)} kg</td>
                <td className="text-right space-x-2 whitespace-nowrap">
                  <button onClick={() => handleEdit(f)} className="text-xs text-sky-600 hover:underline">Edit</button>
                  <button onClick={() => handleStock(f.id, f.stockKg)} className="text-xs text-amber-600 hover:underline">Set Stock</button>
                  <button onClick={() => handleDelete(f.id)} className="text-xs text-rose-600 hover:underline">Delete</button>
                </td>
              </tr>
            ))}
            {feeds.length === 0 && <tr><td colSpan={8} className="text-center py-4 text-slate-500">No feed products yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
