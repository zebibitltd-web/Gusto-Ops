'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { assignMissingCohortCodes } from '@/app/actions/batch-settings';

export function AssignCodesButton({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function run() {
    if (busy) return;
    setBusy(true); setMsg('');
    const res = await assignMissingCohortCodes();
    setBusy(false);
    if (res.ok) { setMsg(`${res.data.assigned} code${res.data.assigned === 1 ? '' : 's'} assigned.`); router.refresh(); } else setMsg(res.message);
  }
  return (
    <div className="card p-4 flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50/50">
      <p className="text-sm text-amber-900 flex-1 min-w-[16rem]">{count} batch{count === 1 ? ' has' : 'es have'} no cohort code. Codes appear on invoices and traceability.</p>
      <button type="button" className="btn" disabled={busy} onClick={run}>{busy ? 'Assigning…' : 'Assign codes'}</button>
      {msg && <span className="text-sm text-slate-700" role="status">{msg}</span>}
    </div>
  );
}
