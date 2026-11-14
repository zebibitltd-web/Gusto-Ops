'use client';
import { useState, useEffect } from 'react';
import { listPending, flush, remove } from '@/lib/offline/queue';
export function SyncClient() {
  const [items, setItems] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  async function load() { setItems(await listPending()); }
  useEffect(() => { load(); }, []);
  async function handleFlush() { setBusy(true); await flush(); await load(); setBusy(false); }
  async function handleDelete(id: string) { await remove(id); await load(); }
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm text-slate-500">{items.length} pending items</p>
        <button onClick={handleFlush} disabled={busy || items.length === 0} className="btn">{busy ? 'Syncing…' : 'Force Sync Now'}</button>
      </div>
      {items.length === 0 ? <div className="card p-8 text-center text-slate-500">All caught up! No pending items in the queue.</div> : (
        <div className="space-y-2">
          {items.map(i => (
            <div key={i.id} className="card p-4 flex justify-between items-center">
              <div>
                <div className="font-semibold text-sm text-slate-900">{i.endpoint}</div>
                <div className="text-xs text-slate-500">Attempts: {i.attempts} · Queued: {new Date(i.createdAt).toLocaleTimeString()}</div>
                {i.lastError && <div className="text-xs text-rose-600 mt-1">Error: {i.lastError}</div>}
              </div>
              <button onClick={() => handleDelete(i.id)} className="btn-sm text-rose-600 hover:bg-rose-50">Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
