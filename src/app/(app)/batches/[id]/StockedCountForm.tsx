'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { previewStockedCorrection, correctStockedCount } from '@/app/actions/stocked-correction';

type Plan = { delta: number; survivorsBefore: number; survivorsAfter: number; earlyLossBefore: number | null; earlyLossAfter: number | null; notes: string[]; large: boolean };
const n = (x: number) => x.toLocaleString('en-US');

/** Fix a stocked count that was recorded wrongly. Shows the effect first; nothing is saved until the person confirms. */
export function StockedCountForm({ batchId, stocked }: { batchId: string; stocked: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(String(stocked));
  const [reason, setReason] = useState('');
  const [confirmLarge, setConfirmLarge] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const payload = () => ({ batchId, newStocked: Number(count), reason, confirmLarge });
  const reset = () => { setPlan(null); setMsg(''); };

  async function preview(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); reset();
    const res = await previewStockedCorrection(payload());
    setBusy(false);
    if (res.ok) setPlan(res.data); else setMsg(res.message);
  }
  async function save() {
    setBusy(true); setMsg('');
    const res = await correctStockedCount(payload());
    setBusy(false);
    if (res.ok) { setOpen(false); setPlan(null); router.refresh(); } else setMsg(res.message);
  }

  if (!open) return <button onClick={() => setOpen(true)} className="btn-sm">Correct stocked count</button>;
  return (
    <div className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
      <form onSubmit={preview} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className="label">Recorded stocked count</label><div className="input bg-slate-100 text-slate-600">{n(stocked)}</div></div>
        <div><label className="label">Correct stocked count</label><input type="number" min="1" step="1" inputMode="numeric" className="input" value={count} onChange={e => { setCount(e.target.value); reset(); }} /></div>
        <div className="sm:col-span-2"><label className="label">Reason</label><input className="input" maxLength={300} placeholder="For example: hatchery delivered 3,200, counted at stocking" value={reason} onChange={e => { setReason(e.target.value); reset(); }} /></div>
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn flex-1" disabled={busy}>{busy && !plan ? 'Checking…' : 'See the effect'}</button>
          <button type="button" className="btn-secondary" onClick={() => { setOpen(false); reset(); }}>Cancel</button>
        </div>
      </form>

      {plan && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm space-y-2">
          <div className="font-medium text-slate-900">Stocked {n(stocked)} → {n(Number(count))} ({plan.delta > 0 ? '+' : ''}{n(plan.delta)})</div>
          <div className="text-slate-700">Fish alive: {n(plan.survivorsBefore)} → <strong>{n(plan.survivorsAfter)}</strong></div>
          {plan.earlyLossBefore !== null && plan.earlyLossAfter !== null && <div className="text-slate-700">Early loss implied by onboarding: {n(plan.earlyLossBefore)} → {n(plan.earlyLossAfter)}</div>}
          <ul className="list-disc pl-5 text-xs text-slate-600 space-y-0.5">{plan.notes.map(t => <li key={t}>{t}</li>)}</ul>
          <button type="button" className="btn w-full" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save corrected count'}</button>
        </div>
      )}
      {(msg || (!plan && Math.abs(Number(count) - stocked) / Math.max(stocked, 1) > 0.25)) && (
        <div className="space-y-2">
          {msg && <p className="text-sm text-rose-600">{msg}</p>}
          {Math.abs(Number(count) - stocked) / Math.max(stocked, 1) > 0.25 && (
            <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1" checked={confirmLarge} onChange={e => { setConfirmLarge(e.target.checked); reset(); }} />This changes the count by more than 25%, and I have checked it is right.</label>
          )}
        </div>
      )}
    </div>
  );
}
