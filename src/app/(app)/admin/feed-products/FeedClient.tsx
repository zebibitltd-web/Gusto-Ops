'use client';
import { confirmAction, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { createFeedProduct, adjustStock, deleteFeedProduct, updateFeedProduct, reconcileStock } from '@/app/actions/admin-feed-products';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { fmtQty } from '@/lib/qty';

export function FeedClient({ feeds }: { feeds: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ 
    name: '', brand: '', proteinPct: '45', pelletSizeMm: '3', kgPerBag: '15', costPerKg: '1200', stockKg: '0', lowStockThresholdKg: '100' 
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [editingFeed, setEditingFeed] = useState<any | null>(null);
  const [stockFeed, setStockFeed] = useState<any | null>(null);
  const [newStock, setNewStock] = useState('');
  const [stockReason, setStockReason] = useState('');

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
      lowStockThresholdKg: Number(form.lowStockThresholdKg)
    });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { 
      setForm({ name: '', brand: '', proteinPct: '45', pelletSizeMm: '3', kgPerBag: '15', costPerKg: '1200', stockKg: '0', lowStockThresholdKg: '100' }); 
      router.refresh(); 
    }
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingFeed) return;
    setBusy(true);
    const res = await updateFeedProduct({ 
      feedProductId: editingFeed.id, 
      name: editingFeed.name, 
      brand: editingFeed.brand, 
      proteinPct: Number(editingFeed.proteinPct), 
      pelletSizeMm: Number(editingFeed.pelletSizeMm), 
      kgPerBag: Number(editingFeed.kgPerBag), 
      costPerKg: Number(editingFeed.costPerKg),
      lowStockThresholdKg: Number(editingFeed.lowStockThresholdKg)
    });
    setBusy(false);
    if (res.ok) { setEditingFeed(null); router.refresh(); } else notify(res.message);
  }

  async function handleReconcile(f: any) {
    const drift = (f.layerKg - f.stockKg).toFixed(1);
    if (!await confirmAction(`Receipts show ${f.layerKg} kg but stock is ${f.stockKg.toFixed(1)} kg. Write ${drift} kg off the oldest receipts (cost recorded as a feed write-off)?`, { title: 'Reconcile stock', confirmLabel: 'Write off', danger: true })) return;
    setBusy(true);
    const res = await reconcileStock(f.id);
    setBusy(false);
    if (res.ok) router.refresh(); else notify(res.message);
  }

  async function handleStockSubmit() {
    if (!stockFeed || !newStock) return;
    setBusy(true);
    const res = await adjustStock({ feedProductId: stockFeed.id, stockKg: Number(newStock), reason: stockReason });
    setBusy(false);
    if (res.ok) { setStockFeed(null); setNewStock(''); setStockReason(''); router.refresh(); } else notify(res.message);
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <form onSubmit={handleCreate} className="card p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Add Feed Product</h2>
          <p className="text-sm text-slate-500">Add a new feed to your inventory.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div><label className="label">Brand</label><input required placeholder="e.g. Blue Crown" value={form.brand} onChange={e => setForm({...form, brand: e.target.value})} className="input" /></div>
          <div><label className="label">Product Name</label><input required placeholder="e.g. 3mm Grower" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" /></div>
          <div><label className="label">Protein %</label><input required type="number" step="0.1" value={form.proteinPct} onChange={e => setForm({...form, proteinPct: e.target.value})} className="input" /></div>
          <div><label className="label">Pellet Size (mm)</label><input required type="number" step="0.1" value={form.pelletSizeMm} onChange={e => setForm({...form, pelletSizeMm: e.target.value})} className="input" /></div>
          <div><label className="label">Bag Size (kg)</label><input required type="number" step="0.1" value={form.kgPerBag} onChange={e => setForm({...form, kgPerBag: e.target.value})} className="input" /></div>
          <div><label className="label">Cost per kg (₦)</label><input required type="number" value={form.costPerKg} onChange={e => setForm({...form, costPerKg: e.target.value})} className="input" /></div>
          <div><label className="label">Initial Stock (kg)</label><input required type="number" value={form.stockKg} onChange={e => setForm({...form, stockKg: e.target.value})} className="input" /></div>
          <div>
            <label className="label">Low Stock Threshold (kg)</label>
            <input required type="number" value={form.lowStockThresholdKg} onChange={e => setForm({ ...form, lowStockThresholdKg: e.target.value })} className="input" placeholder="e.g. 100" />
          </div>
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Feed Product'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Product</th>
                <th className="text-right">Protein</th>
                <th className="text-right">Pellet</th>
                <th className="text-right">Bag</th>
                <th className="text-right">Cost/kg</th>
                <th className="text-right">Stock</th>
                <th className="text-right">Receipts</th>
                <th className="text-right">Alert Threshold</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {feeds.map(f => (
                <tr key={f.id}>
                  <td><div className="font-semibold text-slate-900">{f.brand}</div><div className="text-xs text-slate-500">{f.name}</div></td>
                  <td className="text-right">{f.proteinPct}%</td>
                  <td className="text-right">{f.pelletSizeMm > 0 ? `${f.pelletSizeMm} mm` : '—'}</td>
                  <td className="text-right">{f.kgPerBag} kg</td>
                  <td className="text-right">₦{f.costPerKg.toLocaleString('en-US')}</td>
                  <td className={`text-right font-bold ${f.stockKg < (f.lowStockThresholdKg ?? 100) ? 'text-rose-600' : 'text-emerald-600'}`}>{f.stockKg.toFixed(0)} kg</td>
                  <td className="text-right text-slate-600">
                    {fmtQty(f.layerKg)} kg
                    {Math.abs(f.layerKg - f.stockKg) > 0.05 && f.layerKg > f.stockKg && <button onClick={() => handleReconcile(f)} className="block ml-auto text-[11px] text-amber-700 hover:underline">Reconcile {(f.layerKg - f.stockKg).toFixed(1)} kg</button>}
                    {Math.abs(f.layerKg - f.stockKg) > 0.05 && f.layerKg < f.stockKg && <span className="block text-[11px] text-amber-700">receipts short {(f.stockKg - f.layerKg).toFixed(1)} kg</span>}
                  </td>
                  <td className="text-right text-slate-600">{f.lowStockThresholdKg ?? 100} kg</td>
                  <td className="text-right space-x-3">
                    <button onClick={() => setEditingFeed(f)} className="text-xs text-sky-600 hover:underline">Edit</button>
                    <button onClick={() => { setStockFeed(f); setNewStock(String(f.stockKg)); }} className="text-xs text-amber-600 hover:underline">Set Stock</button>
                    <button onClick={async () => { if(await confirmAction('Delete this feed product?', { title: 'Delete feed product', confirmLabel: 'Delete', danger: true })) { await deleteFeedProduct(f.id); router.refresh(); } }} className="text-xs text-rose-600 hover:underline">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog isOpen={!!editingFeed} onClose={() => setEditingFeed(null)} title="Edit Feed Product">
        {editingFeed && (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div><label className="label">Brand</label><input required value={editingFeed.brand} onChange={e => setEditingFeed({...editingFeed, brand: e.target.value})} className="input" /></div>
              <div><label className="label">Name</label><input required value={editingFeed.name} onChange={e => setEditingFeed({...editingFeed, name: e.target.value})} className="input" /></div>
              <div><label className="label">Protein %</label><input required type="number" value={editingFeed.proteinPct} onChange={e => setEditingFeed({...editingFeed, proteinPct: e.target.value})} className="input" /></div>
              <div><label className="label">Pellet (mm)</label><input required type="number" value={editingFeed.pelletSizeMm} onChange={e => setEditingFeed({...editingFeed, pelletSizeMm: e.target.value})} className="input" /></div>
              <div><label className="label">Bag (kg)</label><input required type="number" value={editingFeed.kgPerBag} onChange={e => setEditingFeed({...editingFeed, kgPerBag: e.target.value})} className="input" /></div>
              <div><label className="label">Cost/kg</label><input required type="number" value={editingFeed.costPerKg} onChange={e => setEditingFeed({...editingFeed, costPerKg: e.target.value})} className="input" /></div>
              <div className="col-span-2">
                <label className="label">Low Stock Threshold (kg)</label>
                <input required type="number" value={editingFeed.lowStockThresholdKg ?? 100} onChange={e => setEditingFeed({...editingFeed, lowStockThresholdKg: e.target.value})} className="input" />
              </div>
            </div>
            <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
          </form>
        )}
      </Dialog>

      <Dialog isOpen={!!stockFeed} onClose={() => setStockFeed(null)} title={`Set Stock for ${stockFeed?.brand}`}>
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Update the physical stock count in the warehouse.</p>
          <div><label className="label">Counted stock (kg)</label><input type="number" value={newStock} onChange={e => setNewStock(e.target.value)} className="input" /></div>
          <div><label className="label">Reason (required)</label><input value={stockReason} onChange={e => setStockReason(e.target.value)} className="input" placeholder="e.g. monthly stock count, spoilage" /></div>
          <p className="text-xs text-slate-500">Difference is written off against receipts, oldest first.</p>
          <button onClick={handleStockSubmit} className="btn w-full" disabled={busy || stockReason.trim().length < 3}>{busy ? 'Saving…' : 'Update Stock'}</button>
        </div>
      </Dialog>
    </div>
  );
}
