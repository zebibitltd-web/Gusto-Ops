'use client';
const LABELS: Record<string, string> = { '/api/expenses': 'Expense', '/api/attendance': 'Check-in / out', '/api/payments': 'Payment', '/api/sales': 'Sale', '/api/logs': 'Daily log', '/api/harvests': 'Harvest', '/api/inputs': 'Vendor receipt' };
const endpointLabel = (e: string) => LABELS[e] ?? e;
import { confirmAction, promptText } from '@/lib/ui/dialogs';
import { useState, useEffect } from 'react';
import { listPending, flush, remove, retry, resendConfirmed } from '@/lib/offline/queue';
import { confirmPatchFor } from '@/lib/offline/retry-policy';
export function SyncClient() {
  const [items, setItems] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  async function load() { setItems(await listPending()); }
  useEffect(() => { load(); }, []);
  async function handleFlush() { setBusy(true); await flush(); await load(); setBusy(false); }
  async function handleDelete(id: string) {
    if (!await confirmAction('Discard this record? It was never saved on the server.', { title: 'Discard record', confirmLabel: 'Discard', danger: true })) return;
    await remove(id); await load();
  }
  async function handleRetry(id: string) { await retry(id); await load(); }
  // A record the server held back for a check (duplicate, oversell, odd weight, many deaths) can be confirmed here and resent.
  async function handleConfirm(i: { id: string; lastCode?: string; lastError?: string }) {
    let reason: string | undefined;
    if (i.lastCode === 'OVERSELL') {
      const r = await promptText(`${i.lastError ?? 'This sale is more than the fish left.'}\n\nWhy is this correct? (at least 5 characters)`, { title: 'Confirm oversell', placeholder: 'Reason', confirmLabel: 'Confirm and resend' });
      if (!r) return;
      reason = r;
    }
    const patch = confirmPatchFor(i.lastCode, reason);
    if (!patch) return;
    await resendConfirmed(i.id, patch);
    setBusy(true); await flush(); await load(); setBusy(false);
  }
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm text-slate-500">{items.length} pending items{items.some(i => i.dead) ? ` · ${items.filter(i => i.dead).length} need attention` : ''}</p>
        <button onClick={handleFlush} disabled={busy || items.length === 0} className="btn">{busy ? 'Syncing…' : 'Force Sync Now'}</button>
      </div>
      {items.length === 0 ? <div className="card p-8 text-center text-slate-500">All caught up! No pending items in the queue.</div> : (
        <div className="space-y-2">
          {items.map(i => (
            <div key={i.id} className="card p-4 flex justify-between items-center">
              <div>
                <div className="font-semibold text-sm text-slate-900">{endpointLabel(i.endpoint)}</div>
                <div className="text-xs text-slate-500">Attempts: {i.attempts} · Queued: {new Date(i.createdAt).toLocaleTimeString()}</div>
                {i.dead && <div className="text-xs font-semibold text-amber-700 mt-1">Rejected by server. Fix, then retry.</div>}
                {i.lastError && <div className="text-xs text-rose-600 mt-1">Error: {i.lastError}</div>}
              </div>
              <div className="flex gap-2">
                {i.dead && confirmPatchFor(i.lastCode, 'xxxxx') && <button onClick={() => handleConfirm(i)} className="btn-sm">Confirm and resend</button>}
                {i.dead && <button onClick={() => handleRetry(i.id)} className="btn-sm">Retry</button>}
                <button onClick={() => handleDelete(i.id)} className="btn-sm text-rose-600 hover:bg-rose-50">Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
