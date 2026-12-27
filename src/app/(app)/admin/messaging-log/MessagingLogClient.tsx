'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmAction, notify } from '@/lib/ui/dialogs';
import { countWhatsAppLog, purgeWhatsAppLog } from '@/app/actions/whatsapp-log';

const ORDER = ['QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED'];

export function MessagingLogClient({ counts, defaultDays, minDays }: { counts: Record<string, number>; defaultDays: number; minDays: number }) {
  const router = useRouter();
  const [days, setDays] = useState(String(defaultDays));
  const [preview, setPreview] = useState<{ clearable: number; cutoff: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function check() {
    setBusy(true); setMsg(''); setPreview(null);
    const res = await countWhatsAppLog({ keepDays: Number(days) });
    setBusy(false);
    if (!res.ok) { setMsg(res.message); return; }
    setPreview({ clearable: res.data.clearable, cutoff: res.data.cutoff });
  }

  async function clear() {
    if (!preview || preview.clearable === 0) return;
    if (!(await confirmAction(`Delete ${preview.clearable} messages older than ${preview.cutoff}? This cannot be undone.`, { title: 'Clear message log', confirmLabel: 'Delete', danger: true }))) return;
    setBusy(true);
    const res = await purgeWhatsAppLog({ keepDays: Number(days) });
    setBusy(false);
    if (!res.ok) { notify(res.message); return; }
    setPreview(null); setMsg(`Removed ${res.data.removed} messages.`);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {ORDER.map(s => <div key={s} className="stat-card"><div className="stat-label">{s.toLowerCase()}</div><div className="stat-value">{counts[s] ?? 0}</div></div>)}
      </div>
      <div className="card p-5 space-y-4">
        <div>
          <h2 className="font-semibold text-slate-900">Clear old messages</h2>
          <p className="text-sm text-slate-500">Keeps the last {minDays} days at least. The clean-up is recorded in the audit log.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="sm:w-48"><label className="label" htmlFor="keepDays">Keep the last (days)</label><input id="keepDays" type="number" inputMode="numeric" min={minDays} value={days} onChange={e => { setDays(e.target.value); setPreview(null); }} className="input" /></div>
          <button onClick={check} disabled={busy} className="btn-secondary">Check what would go</button>
        </div>
        {preview && (
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm space-y-3">
            <div>{preview.clearable === 0 ? 'Nothing to clear.' : <><strong>{preview.clearable}</strong> delivered or failed messages from before {preview.cutoff} would be deleted.</>}</div>
            {preview.clearable > 0 && <button onClick={clear} disabled={busy} className="btn bg-rose-600 hover:bg-rose-700">Delete {preview.clearable} messages</button>}
          </div>
        )}
        {msg && <p className="text-sm text-slate-700" role="status">{msg}</p>}
      </div>
    </div>
  );
}
