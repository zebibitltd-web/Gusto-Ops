'use client';
import { useState, useMemo } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

interface Vendor { id: string; name: string; type: string; }
interface BatchOpt { id: string; label: string; }
interface FeedProduct {
  id: string;
  name: string;
  proteinPct: number;
  pelletSizeMm: number | null;
  kgPerBag: number;
  costPerKg: number;
  stockKg: number;
}

const ITEM_TYPES = ['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER'] as const;

export function InputReceiptForm({
  siteId, vendors, batches, feedProducts,
}: {
  siteId: string;
  vendors: Vendor[];
  batches: BatchOpt[];
  feedProducts: FeedProduct[];
}) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/inputs');
  const [form, setForm] = useState({
    vendorId: vendors[0]?.id ?? '',
    batchId: '',
    itemType: 'FINGERLINGS' as typeof ITEM_TYPES[number],
    itemName: '',
    feedProductId: '',
    quantity: '',
    unit: 'fish',
    unitPrice: '',
    deliveryDate: new Date().toISOString().slice(0, 10),
    receiptNo: '',
    notes: '',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const isFeed = form.itemType === 'FEED';
  const selectedFeed = useMemo(
    () => (isFeed ? feedProducts.find(f => f.id === form.feedProductId) : undefined),
    [isFeed, feedProducts, form.feedProductId],
  );

  const units = isFeed ? ['bag', 'kg'] : ['fish', 'bag', 'kg', 'litre', 'piece'];
  const total = (Number(form.quantity) || 0) * (Number(form.unitPrice) || 0);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const blob = await compressImage(f);
    setPhoto({ blob, preview: URL.createObjectURL(blob) });
  }

  function onFeedSelect(feedId: string) {
    const feed = feedProducts.find(f => f.id === feedId);
    setForm(prev => ({
      ...prev,
      feedProductId: feedId,
      itemName: feed ? feed.name : prev.itemName,
      unitPrice: feed ? String(feed.costPerKg) : prev.unitPrice,
    }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isFeed && !form.feedProductId) {
      setMsg('Select a feed product from inventory');
      return;
    }
    const res = await submit(
      {
        siteId, vendorId: form.vendorId, batchId: form.batchId || undefined,
        itemType: form.itemType, itemName: form.itemName,
        feedProductId: isFeed ? form.feedProductId : undefined,
        quantity: Number(form.quantity) || 0, unit: form.unit,
        unitPrice: Number(form.unitPrice) || 0,
        deliveryDate: form.deliveryDate,
        receiptNo: form.receiptNo || undefined,
        notes: form.notes || undefined,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Input recorded');
    if (res.queued === false && !res.error) {
      setForm(prev => ({ ...prev, itemName: '', feedProductId: '', quantity: '', unitPrice: '', receiptNo: '', notes: '' }));
    }
  }

  if (vendors.length === 0) {
    return (
      <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 text-sm text-amber-800">
        No vendors exist. Ask the owner to add vendors in <code className="bg-white px-1 rounded">/admin/vendors</code> first.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Vendor</label>
          <select value={form.vendorId} onChange={e => setForm({ ...form, vendorId: e.target.value })} className="input" required>
            {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Batch (optional)</label>
          <select value={form.batchId} onChange={e => setForm({ ...form, batchId: e.target.value })} className="input">
            <option value="">— none —</option>
            {batches.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Item type</label>
          <select
            value={form.itemType}
            onChange={e => {
              const next = e.target.value as typeof ITEM_TYPES[number];
              setForm({
                ...form, itemType: next, unit: next === 'FEED' ? 'bag' : 'fish',
                feedProductId: '', itemName: next === 'FEED' ? '' : form.itemName,
              });
            }}
            className="input"
          >
            {ITEM_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>

        {isFeed ? (
          <div>
            <label className="label">Feed product</label>
            <select value={form.feedProductId} onChange={e => onFeedSelect(e.target.value)} className="input" required>
              <option value="">— select feed —</option>
              {feedProducts.map(f => (
                <option key={f.id} value={f.id}>
                  {f.name} · {f.proteinPct}% · {f.stockKg.toFixed(0)}kg stock
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div>
            <label className="label">Item name</label>
            <input value={form.itemName} onChange={e => setForm({ ...form, itemName: e.target.value })} className="input" required placeholder="Blue Crown 3mm" />
          </div>
        )}

        {isFeed && selectedFeed && (
          <div className="col-span-2 rounded-lg bg-sky-50 border border-sky-200 p-3 grid grid-cols-3 gap-2 text-xs">
            <div><span className="text-slate-500">Protein:</span> <strong className="text-sky-900">{selectedFeed.proteinPct}%</strong></div>
            <div><span className="text-slate-500">Pellet size:</span> <strong className="text-sky-900">{selectedFeed.pelletSizeMm ? `${selectedFeed.pelletSizeMm} mm` : '—'}</strong></div>
            <div><span className="text-slate-500">Bag size:</span> <strong className="text-sky-900">{selectedFeed.kgPerBag} kg</strong></div>
          </div>
        )}

        <div><label className="label">Quantity</label><input type="number" step="0.01" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="input" required /></div>
        <div>
          <label className="label">Unit</label>
          <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="input">
            {units.map(u => <option key={u}>{u}</option>)}
          </select>
        </div>
        <div><label className="label">Unit price (₦)</label><input type="number" step="1" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} className="input" required /></div>
        <div><label className="label">Total</label><div className="input bg-slate-50 text-slate-900 font-medium">₦{total.toLocaleString()}</div></div>
        <div><label className="label">Delivery date</label><input type="date" value={form.deliveryDate} onChange={e => setForm({ ...form, deliveryDate: e.target.value })} className="input" required /></div>
        <div><label className="label">Receipt no.</label><input value={form.receiptNo} onChange={e => setForm({ ...form, receiptNo: e.target.value })} className="input" maxLength={60} /></div>
      </div>

      <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} /></div>

      <div>
        <label className="label">Photo of invoice (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} className="w-full max-h-40 object-cover rounded-lg border border-slate-200" alt="preview" />
            <button type="button" onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null); }} className="btn-sm">Remove</button>
          </div>
        ) : (
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" />
        )}
      </div>

      <button className="btn">Record input</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
