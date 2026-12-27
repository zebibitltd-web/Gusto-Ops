'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { overrideWeighInGate } from '@/app/actions/weigh-in-override';

/** Manager/Owner only: let feed logs through for today on a batch whose weigh-in is overdue. A reason is required and the override is audited. */
export function WeighInOverride({ batchId, onDone }: { batchId: string; onDone?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function go() {
    if (busy) return;
    setBusy(true); setMsg(null);
    const res = await overrideWeighInGate({ batchId, reason });
    setBusy(false);
    if (!res.ok) { setMsg(res.message); return; }
    setOpen(false); setReason('');
    onDone?.();
    router.refresh();
  }

  if (!open) return <button type="button" onClick={() => setOpen(true)} className="btn-secondary">Override for today</button>;
  return (
    <div className="space-y-2 w-full">
      <label className="block text-xs font-medium text-slate-700" htmlFor={`wr-${batchId}`}>Reason (recorded in the audit log)</label>
      <textarea id={`wr-${batchId}`} value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={300} className="input w-full" placeholder="e.g. Scale broken, weigh-in tomorrow" />
      {msg && <div role="alert" className="text-xs text-rose-700">{msg}</div>}
      <div className="flex gap-2">
        <button type="button" onClick={go} disabled={busy || reason.trim().length < 5} className="btn">{busy ? 'Saving…' : 'Allow logging today'}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">Cancel</button>
      </div>
    </div>
  );
}
