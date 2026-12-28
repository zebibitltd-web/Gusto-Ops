'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { updateBatchLot } from '@/app/actions/batch-settings';
import { DatePicker } from '@/app/components/ui/DatePicker';

export function LotForm({ batchId, lotId, hatchDate, supplierName, purchasePricePerFish }: {
  batchId: string; lotId: string | null; hatchDate: string | null; supplierName: string | null; purchasePricePerFish: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ lotId: lotId ?? '', hatchDate: hatchDate ?? '', supplierName: supplierName ?? '', price: purchasePricePerFish != null ? String(purchasePricePerFish) : '' });

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg('');
    const res = await updateBatchLot({
      batchId, lotId: f.lotId.trim() || null, hatchDate: f.hatchDate || null, supplierName: f.supplierName.trim() || null,
      purchasePricePerFish: f.price ? Number(f.price) : null,
    });
    setBusy(false);
    if (res.ok) { setOpen(false); router.refresh(); } else setMsg(res.message);
  }

  if (!open) return <button onClick={() => setOpen(true)} className="btn-sm">Edit lot details</button>;
  return (
    <form onSubmit={save} className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div><label className="label">Hatch date</label><DatePicker value={f.hatchDate} className="input" onChange={v => setF({ ...f, hatchDate: v })} /></div>
      <div><label className="label">Lot ID</label><input className="input" maxLength={60} value={f.lotId} onChange={e => setF({ ...f, lotId: e.target.value })} /></div>
      <div><label className="label">Supplier</label><input className="input" maxLength={80} value={f.supplierName} onChange={e => setF({ ...f, supplierName: e.target.value })} /></div>
      <div><label className="label">Price per fish (₦)</label><input type="number" min="0" step="0.5" className="input" value={f.price} onChange={e => setF({ ...f, price: e.target.value })} /></div>
      <div className="flex gap-2 sm:col-span-2"><button className="btn flex-1" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button></div>
      {msg && <p className="text-sm text-rose-600 sm:col-span-2">{msg}</p>}
    </form>
  );
}
