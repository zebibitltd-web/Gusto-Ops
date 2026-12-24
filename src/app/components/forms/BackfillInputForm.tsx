'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

interface Vendor { id: string; name: string; type: string; }
const ITEM_TYPES = ['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER'] as const;

export function BackfillInputForm({ batchId, vendors, onSaved }: {
  batchId: string; vendors: Vendor[]; onSaved?: () => void;
}) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>(`/api/batches/${batchId}/inputs/backfill`);
  const [form, setForm] = useState({
    vendorId: vendors[0]?.id ?? '',
    itemType: 'FEED' as typeof ITEM_TYPES[number],
    itemName: '', quantity: '', unit: 'kg', unitPrice: '',
    deliveryDate: '', dueDate: '', receiptNo: '', notes: '',
    source: 'receipt' as 'receipt' | 'estimate',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isFeed = form.itemType === 'FEED';
  const todayIso = todayLagos();

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const blob = await compressImage(f);
    setPhoto({ blob, preview: URL.createObjectURL(blob) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await submit(
      {
        vendorId: form.vendorId, itemType: form.itemType, itemName: form.itemName,
        quantity: Number(form.quantity) || 0, unit: form.unit,
        unitPrice: Number(form.unitPrice) || 0,
        deliveryDate: form.deliveryDate,
        dueDate: form.dueDate || undefined,
        receiptNo: form.receiptNo || undefined,
        notes: form.notes || undefined,
        source: form.source,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    setBusy(false);
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Historical input recorded');
    if (res.queued === false && !res.error) onSaved?.();
  }

  if (vendors.length === 0) {
    return <p className="text-sm text-slate-500">No vendors exist yet. Add vendors in <code className="bg-slate-100 px-1 rounded">/admin/vendors</code>.</p>;
  }

  return (
    <form onSubmit={onSubmit} className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Vendor</label>
          <select value={form.vendorId} onChange={e => setForm({ ...form, vendorId: e.target.value })} className="input" required>
            {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div><label className="label">Item type</label>
          <select value={form.itemType} onChange={e => {
            const next = e.target.value as typeof ITEM_TYPES[number];
            setForm({ ...form, itemType: next, unit: next === 'FEED' ? 'kg' : 'fish' });
          }} className="input">
            {ITEM_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="col-span-2"><label className="label">Item name</label><input value={form.itemName} onChange={e => setForm({ ...form, itemName: e.target.value })} className="input" required placeholder="Blue Crown 4mm" /></div>
        <div><label className="label">Quantity</label><input type="number" step="0.01" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="input" required /></div>
        <div><label className="label">Unit</label>
          <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="input" disabled={isFeed}>
            {isFeed ? <option value="kg">kg (required for backfilled feed)</option> : ['fish', 'bag', 'kg', 'litre', 'piece'].map(u => <option key={u}>{u}</option>)}
          </select>
        </div>
        <div><label className="label">Unit price (₦)</label><input type="number" step="1" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} className="input" required /></div>
        <div><label className="label">Total</label><div className="input bg-white text-slate-900 font-medium">₦{((Number(form.quantity) || 0) * (Number(form.unitPrice) || 0)).toLocaleString()}</div></div>
        <div><label className="label">Delivery date (must be past)</label><DatePicker value={form.deliveryDate} max={todayIso} className="input" required onChange={(v) => setForm({ ...form, deliveryDate: v })} /></div>
        <div><label className="label">Due date (if credit)</label><DatePicker value={form.dueDate} className="input" onChange={(v) => setForm({ ...form, dueDate: v })} /></div>
        <div><label className="label">Receipt no.</label><input value={form.receiptNo} onChange={e => setForm({ ...form, receiptNo: e.target.value })} className="input" maxLength={60} /></div>
        <div><label className="label">Source</label>
          <select value={form.source} onChange={e => setForm({ ...form, source: e.target.value as 'receipt' | 'estimate' })} className="input">
            <option value="receipt">Invoice available</option>
            <option value="estimate">Estimate</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label">Photo of invoice (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} className="w-full max-h-40 object-cover rounded-lg border" alt="preview" />
            <button type="button" onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null); }} className="btn-sm">Remove</button>
          </div>
        ) : <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" />}
      </div>
      <button className="btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Add historical input'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
