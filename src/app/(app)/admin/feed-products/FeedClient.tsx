'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createFeedProduct, adjustStock } from '@/app/actions/admin-feed-products';

interface FeedRow {
  id: string; name: string; proteinPct: number;
  kgPerBag: number; costPerKg: number; stockKg: number;
}

export function FeedClient({ feeds }: { feeds: FeedRow[] }) {
  const router = useRouter();
  const [show, setShow] = useState(feeds.length === 0);
  const [form, setForm] = useState({ name: '', proteinPct: '45', kgPerBag: '15', costPerKg: '1200', stockKg: '0' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createFeedProduct({
      name: form.name,
      proteinPct: Number(form.proteinPct),
      kgPerBag: Number(form.kgPerBag),
      costPerKg: Number(form.costPerKg),
      stockKg: Number(form.stockKg),
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Feed product created.');
    setForm({ name: '', proteinPct: '45', kgPerBag: '15', costPerKg: '1200', stockKg: '0' });
    router.refresh();
  }

  async function adjust(id: string, current: number) {
    const input = prompt('New stock level in kg:', String(current));
    if (input === null) return;
    const n = Number(input);
    if (isNaN(n) || n < 0) { alert('Invalid number'); return; }
    const res = await adjustStock({ feedProductId: id, stockKg: n });
    if (!res.ok) alert(`Error: ${res.message}`);
    else router.refresh();
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">{msg}</div>
      )}

      {show ? (
        <form onSubmit={save} className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Add feed product</h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><label className="label">Name</label><input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="input" required maxLength={120} placeholder="Blue Crown 3mm" /></div>
            <div><label className="label">Protein %</label><input type="number" value={form.proteinPct} onChange={e => setForm({ ...form, proteinPct: e.target.value })} className="input" required min={0} max={100} /></div>
            <div><label className="label">Kg per bag</label><input type="number" step="0.1" value={form.kgPerBag} onChange={e => setForm({ ...form, kgPerBag: e.target.value })} className="input" required min={1} /></div>
            <div><label className="label">Cost per kg (₦)</label><input type="number" value={form.costPerKg} onChange={e => setForm({ ...form, costPerKg: e.target.value })} className="input" required min={0} /></div>
            <div><label className="label">Initial stock (kg)</label><input type="number" value={form.stockKg} onChange={e => setForm({ ...form, stockKg: e.target.value })} className="input" min={0} /></div>
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create feed product'}</button>
            {feeds.length > 0 && <button type="button" className="btn-ghost" onClick={() => setShow(false)}>Cancel</button>}
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setShow(true)}>+ Add feed product</button>
      )}

      {feeds.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {feeds.map(f => (
            <div key={f.id} className="card p-5">
              <div className="flex justify-between items-start">
                <div>
                  <div className="font-semibold text-slate-900">{f.name}</div>
                  <div className="text-xs text-slate-500 mt-1">{f.proteinPct}% protein · {f.kgPerBag} kg/bag · ₦{f.costPerKg.toLocaleString()}/kg</div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-500">Stock</div>
                  <div className={`text-lg font-semibold ${f.stockKg < 50 ? 'text-rose-600' : 'text-slate-900'}`}>{f.stockKg.toFixed(0)} kg</div>
                </div>
              </div>
              <button onClick={() => adjust(f.id, f.stockKg)} className="btn-ghost text-xs mt-3">Adjust stock</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
