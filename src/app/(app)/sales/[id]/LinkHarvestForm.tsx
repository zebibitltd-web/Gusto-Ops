'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createHarvestFromSale } from '@/app/actions/sale-harvest';

export function LinkHarvestForm({ saleId, totalKg }: { saleId: string; totalKg: number }) {
  const router = useRouter();
  const [fish, setFish] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [needsConfirm, setNeedsConfirm] = useState<'overcount' | 'weight_check' | null>(null);
  const [okWeight, setOkWeight] = useState(false);

  async function send(confirmCount?: boolean, confirmWeight?: boolean) {
    if (busy) return;
    setBusy(true); setMsg(null);
    const w = okWeight || !!confirmWeight;
    if (w) setOkWeight(true);
    const res = await createHarvestFromSale({ saleId, fishCount: Number(fish) > 0 ? Math.floor(Number(fish)) : undefined, confirmCount, confirmWeight: w || undefined });
    setBusy(false);
    if (res.ok) { setMsg('Partial harvest recorded and linked to this sale.'); router.refresh(); return; }
    if (res.code === 'overcount' || res.code === 'weight_check') { setNeedsConfirm(res.code); setMsg(res.message); return; }
    setMsg(res.message);
  }

  return (
    <section className="card p-5 space-y-3 border-amber-200 bg-amber-50/40">
      <h2 className="font-semibold text-slate-900">No harvest linked to this sale</h2>
      <p className="text-sm text-slate-600">
        These {totalKg.toLocaleString('en-US')} kg were sold without a harvest record. A partial harvest of the same weight will be recorded and linked, so harvested and sold weights match. If you sell by weight, leave the count blank: it is estimated from the batch's average weight and marked as an estimate.
      </p>
      <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
        <div className="flex-1"><label className="label">Fish sold (count, optional)</label><input type="number" min={1} value={fish} onChange={e => { setFish(e.target.value); setNeedsConfirm(null); setOkWeight(false); }} className="input" placeholder="e.g. 250" /></div>
        <button type="button" className="btn" disabled={busy} onClick={() => send()}>{busy ? 'Saving…' : 'Record partial harvest'}</button>
      </div>
      {Number(fish) > 0 && <p className="text-xs text-slate-500">Average {Math.round((totalKg * 1000) / Number(fish))} g per fish</p>}
      {needsConfirm && <button type="button" className="btn-secondary" disabled={busy} onClick={() => send(needsConfirm === 'overcount' ? true : undefined, needsConfirm === 'weight_check' ? true : undefined)}>The count is right. Record anyway</button>}
      {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
    </section>
  );
}
