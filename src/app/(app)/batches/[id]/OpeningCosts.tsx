'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { setOpeningCosts } from '@/app/actions/batch-costs';

export function OpeningCosts({ batchId, initial }: { batchId: string; initial: { feed: number; fingerlings: number; other: number } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [f, setF] = useState({ feed: String(initial.feed || ''), fingerlings: String(initial.fingerlings || ''), other: String(initial.other || '') });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await setOpeningCosts({ batchId, feed: Number(f.feed || 0), fingerlings: Number(f.fingerlings || 0), other: Number(f.other || 0) });
    setBusy(false);
    if (!res.ok) { setMsg(res.message); return; }
    setOpen(false); router.refresh();
  }

  if (!open) return <button onClick={() => setOpen(true)} className="btn-sm">Edit opening costs</button>;
  return (
    <form onSubmit={save} className="mt-3 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="text-xs text-slate-600">What this batch cost BEFORE it was onboarded. Real figures replace the list-price estimates. Leave blank or 0 to remove.</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div><label className="label">Prior feed (₦)</label><input type="number" min="0" value={f.feed} onChange={e => setF({ ...f, feed: e.target.value })} className="input" /></div>
        <div><label className="label">Fingerlings (₦)</label><input type="number" min="0" value={f.fingerlings} onChange={e => setF({ ...f, fingerlings: e.target.value })} className="input" /></div>
        <div><label className="label">Other (₦)</label><input type="number" min="0" value={f.other} onChange={e => setF({ ...f, other: e.target.value })} className="input" /></div>
      </div>
      <div className="flex gap-2">
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">Cancel</button>
      </div>
      {msg && <p className="text-sm text-rose-600">{msg}</p>}
    </form>
  );
}
