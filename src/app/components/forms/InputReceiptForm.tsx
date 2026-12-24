'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';
import { ImageUploader } from '../ui/ImageUploader'; // IMPORTED UPLOADER

interface Vendor { id: string; name: string; type: string; }
interface BatchOpt { id: string; label: string; }
interface FeedProduct { id: string; name: string; brand: string; proteinPct: number; kgPerBag: number; costPerKg: number; stockKg: number; }

const ITEM_TYPES = ['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER'] as const;

export function InputReceiptForm({ siteId, vendors, batches, feedProducts }: { siteId: string; vendors: Vendor[]; batches: BatchOpt[]; feedProducts: FeedProduct[]; }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/inputs');
  const [form, setForm] = useState({
    vendorId: vendors.length === 1 ? vendors[0].id : '', batchId: '', itemType: 'FINGERLINGS' as typeof ITEM_TYPES[number],
    itemName: '', feedProductId: '', quantity: '', unit: 'fish', unitPrice: '',
    deliveryDate: todayLagos(), receiptNo: '', notes: '', photoUrl: ''
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set when the server says this looks like a receipt that was just recorded.
  const [dupMsg, setDupMsg] = useState<string | null>(null);

  const isFeed = form.itemType === 'FEED';
  const units = isFeed ? ['bag', 'kg'] : ['fish', 'bag', 'kg', 'litre', 'piece'];
  const total = (Number(form.quantity) || 0) * (Number(form.unitPrice) || 0);

  // Feed is bought by the bag but a product's price is stored per kg: the unit price must follow the chosen unit.
  const priceFor = (feed: FeedProduct, unit: string) => unit === 'bag' ? Math.round(feed.costPerKg * (feed.kgPerBag || 1) * 100) / 100 : feed.costPerKg;

  function onFeedSelect(feedId: string) {
    const feed = feedProducts.find(f => f.id === feedId);
    setForm(prev => ({ ...prev, feedProductId: feedId, itemName: feed ? feed.name : prev.itemName, unitPrice: feed ? String(priceFor(feed, prev.unit)) : prev.unitPrice }));
  }

  function onUnitChange(unit: string) {
    const feed = isFeed ? feedProducts.find(f => f.id === form.feedProductId) : undefined;
    setForm(prev => ({ ...prev, unit, unitPrice: feed ? String(priceFor(feed, unit)) : prev.unitPrice }));
  }

  async function send(confirmDuplicate?: boolean) {
    if (busy) return;
    if (isFeed && !form.feedProductId) { setMsg('Select a feed product from inventory'); return; }
    setBusy(true); setMsg(null);
    const res = await submit({
      siteId, vendorId: form.vendorId, batchId: form.batchId || undefined,
      itemType: form.itemType, itemName: form.itemName, feedProductId: isFeed ? form.feedProductId : undefined,
      quantity: Number(form.quantity) || 0, unit: form.unit, unitPrice: Number(form.unitPrice) || 0,
      deliveryDate: form.deliveryDate, receiptNo: form.receiptNo || undefined, notes: form.notes || undefined,
      photoUrl: form.photoUrl || undefined, confirmDuplicate: confirmDuplicate || undefined,
    });
    setBusy(false);
    if (res.code === 'DUPLICATE') { setDupMsg(res.error ?? 'This looks like a receipt that was just recorded.'); return; }
    setDupMsg(null);
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Input recorded');
    if (res.queued === false && !res.error) { setForm(prev => ({ ...prev, itemName: '', feedProductId: '', quantity: '', unitPrice: '', receiptNo: '', notes: '', photoUrl: '' })); }
  }

  async function onSubmit(e: React.FormEvent) { e.preventDefault(); await send(); }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div><label className="label">Vendor</label><select value={form.vendorId} onChange={e => setForm({ ...form, vendorId: e.target.value })} className="input" required><option value="">Select vendor…</option>{vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>
        <div><label className="label">Batch (optional)</label><select value={form.batchId} onChange={e => setForm({ ...form, batchId: e.target.value })} className="input"><option value="">— none —</option>{batches.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></div>
        <div><label className="label">Item type</label><select value={form.itemType} onChange={e => { const next = e.target.value as typeof ITEM_TYPES[number]; setForm({ ...form, itemType: next, unit: next === 'FEED' ? 'bag' : 'fish' }); }} className="input">{ITEM_TYPES.map(t => <option key={t}>{t}</option>)}</select></div>
        {isFeed ? (
          <div><label className="label">Feed product</label><select value={form.feedProductId} onChange={e => onFeedSelect(e.target.value)} className="input" required><option value="">— select feed —</option>{feedProducts.map(f => <option key={f.id} value={f.id}>{f.brand} {f.name} ({f.stockKg.toFixed(0)}kg left)</option>)}</select></div>
        ) : (
          <div><label className="label">Item name</label><input value={form.itemName} onChange={e => setForm({ ...form, itemName: e.target.value })} className="input" required placeholder="Item name" /></div>
        )}
        <div><label className="label">Quantity</label><input type="number" step="0.01" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="input" required /></div>
        <div><label className="label">Unit</label><select value={form.unit} onChange={e => onUnitChange(e.target.value)} className="input">{units.map(u => <option key={u}>{u}</option>)}</select></div>
        <div><label className="label">Unit price (₦)</label><input type="number" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} className="input" required /></div>
        <div><label className="label">Total</label><div className="input bg-slate-50 text-slate-900 font-medium">₦{total.toLocaleString('en-US')}</div></div>
        <div><label className="label">Delivery date</label><DatePicker value={form.deliveryDate} className="input" required onChange={(v) => setForm({ ...form, deliveryDate: v })} /></div>
        <div><label className="label">Receipt no.</label><input value={form.receiptNo} onChange={e => setForm({ ...form, receiptNo: e.target.value })} className="input" maxLength={60} /></div>
      </div>
      <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} /></div>
      
      {/* NEW UPLOADER */}
      <ImageUploader onUploaded={(url: string) => setForm({ ...form, photoUrl: url })} currentUrl={form.photoUrl} label="Invoice Photo" />
      
      {dupMsg && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
          <p>{dupMsg}</p>
          <div className="flex gap-2">
            <button type="button" className="btn-sm" disabled={busy} onClick={() => send(true)}>Record anyway</button>
            <button type="button" className="btn-sm" onClick={() => setDupMsg(null)}>Cancel</button>
          </div>
        </div>
      )}
      <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Record input'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
