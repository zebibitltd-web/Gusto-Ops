'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { correctHarvestWeightAction } from '@/app/actions/sale-void';

/** Manager/Owner: fix a wrong harvest weight. Grade weights scale with it; invoiced weight sets how low it can go. */
export function CorrectHarvestWeight({ harvestId, liveWeightKg, fishCount, label = 'Correct weight' }: { harvestId: string; liveWeightKg: number; fishCount: number; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kg, setKg] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState(false);

  const n = Number(kg);
  const avg = n > 0 && fishCount > 0 ? Math.round((n * 1000) / fishCount) : null;

  async function save(confirmWeight?: boolean) {
    if (busy) return;
    setBusy(true); setMsg('');
    const r = await correctHarvestWeightAction({ harvestId, liveWeightKg: n, reason, confirmWeight: confirmWeight ? true : undefined });
    setBusy(false);
    if (r.ok) { setOpen(false); setConfirm(false); router.refresh(); return; }
    setConfirm(r.code === 'weight_check');
    setMsg(r.message);
  }

  return (
    <>
      <button type="button" className="btn-sm" onClick={() => { setOpen(true); setKg(String(liveWeightKg)); setReason(''); setMsg(''); setConfirm(false); }}>{label}</button>
      <Dialog isOpen={open} onClose={() => setOpen(false)} title="Correct harvest weight">
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); save(); }}>
          <p className="text-xs text-slate-600">Recorded: <strong>{liveWeightKg.toLocaleString('en-US')} kg</strong> for {fishCount.toLocaleString('en-US')} fish. The grade weights scale with the new total.</p>
          <div><label className="label">Correct live weight (kg)</label><input type="number" step="any" min="0" className="input" value={kg} onChange={e => { setKg(e.target.value); setConfirm(false); }} autoFocus />{avg !== null && <p className="text-xs text-slate-500 mt-1">About {avg.toLocaleString('en-US')} g per fish</p>}</div>
          <div><label className="label">Reason (required)</label><input className="input" value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. scale misread" /></div>
          {msg && <p className={`text-sm ${confirm ? 'text-amber-800' : 'text-rose-600'}`} role="status">{msg}</p>}
          <div className="flex gap-2">
            {confirm
              ? <button type="button" className="btn flex-1" disabled={busy} onClick={() => save(true)}>Weight is correct. Save</button>
              : <button className="btn flex-1" disabled={busy || !(n > 0) || reason.trim().length < 3}>{busy ? 'Saving…' : 'Save weight'}</button>}
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
