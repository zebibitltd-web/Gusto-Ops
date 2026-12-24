'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { correctHarvestFishCount } from '@/app/actions/sale-harvest';

export function CorrectFishCount({ harvestId, fishCount, estimated }: { harvestId: string; fishCount: number; estimated: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(estimated);
  const [count, setCount] = useState('');
  const [reason, setReason] = useState(estimated ? 'Estimated count replaced with an actual figure' : '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function save() {
    if (busy) return;
    setBusy(true); setMsg('');
    const res = await correctHarvestFishCount({ harvestId, fishCount: Math.floor(Number(count)), reason });
    setBusy(false);
    if (res.ok) { setMsg('Fish count corrected.'); setOpen(false); router.refresh(); } else setMsg(res.message);
  }

  return (
    <section className={`card p-5 space-y-3 ${estimated ? 'border-amber-200 bg-amber-50/40' : ''}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold text-slate-900">Fish count: {fishCount.toLocaleString('en-US')}{estimated ? ' (estimated)' : ''}</h2>
        {!open && <button type="button" className="btn-sm" onClick={() => setOpen(true)}>Correct</button>}
      </div>
      {estimated && <p className="text-sm text-slate-600">This count was estimated from weight. Enter the real number of fish sold when you know it; the fish remaining in the pond update with it.</p>}
      {open && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:items-end">
          <div><label className="label">Fish sold (count)</label><input type="number" min={1} className="input" value={count} onChange={e => setCount(e.target.value)} placeholder="e.g. 250" /></div>
          <div className="sm:col-span-2"><label className="label">Reason</label><input className="input" value={reason} onChange={e => setReason(e.target.value)} /></div>
          <div className="sm:col-span-3 flex gap-2">
            <button type="button" className="btn" disabled={busy || !(Number(count) > 0) || reason.trim().length < 3} onClick={save}>{busy ? 'Saving…' : 'Save count'}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
    </section>
  );
}
