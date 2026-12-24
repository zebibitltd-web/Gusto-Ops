'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createHarvestFromSale } from '@/app/actions/sale-harvest';

export function LinkHarvestForm({ saleId, totalKg }: { saleId: string; totalKg: number }) {
  const router = useRouter();
  const [fish, setFish] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState(false);

  async function send(confirmCount?: boolean) {
    setBusy(true); setMsg(null);
    const res = await createHarvestFromSale({ saleId, fishCount: Math.floor(Number(fish)), confirmCount });
    setBusy(false);
    if (res.ok) { setMsg('Partial harvest recorded and linked to this sale.'); router.refresh(); return; }
    if (res.code === 'overcount') { setNeedsConfirm(true); setMsg(res.message); return; }
    setMsg(res.message);
  }

  return (
    <section className="card p-5 space-y-3 border-amber-200 bg-amber-50/40">
      <h2 className="font-semibold text-slate-900">No harvest linked to this sale</h2>
      <p className="text-sm text-slate-600">
        These {totalKg.toLocaleString('en-US')} kg were sold without a harvest record. Enter how many fish were sold and a partial harvest of the
        same weight will be recorded and linked, so harvested and sold weights match.
      </p>
      <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
        <div className="flex-1"><label className="label">Fish sold (count)</label><input type="number" min={1} value={fish} onChange={e => { setFish(e.target.value); setNeedsConfirm(false); }} className="input" placeholder="e.g. 250" /></div>
        <button type="button" className="btn" disabled={busy || !(Number(fish) > 0)} onClick={() => send()}>{busy ? 'Saving…' : 'Record partial harvest'}</button>
      </div>
      {Number(fish) > 0 && <p className="text-xs text-slate-500">Average {Math.round((totalKg * 1000) / Number(fish))} g per fish</p>}
      {needsConfirm && <button type="button" className="btn-secondary" disabled={busy} onClick={() => send(true)}>The count is right. Record anyway</button>}
      {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
    </section>
  );
}
