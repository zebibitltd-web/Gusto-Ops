'use client';
import { confirmAction } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { deleteOrArchiveBatch } from '@/app/actions/batch-lifecycle';
import { useRouter } from 'next/navigation';

export function DeleteBatchButton({ batchId, status }: { batchId: string, status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  if (status === 'ACTIVE' || status === 'HARVESTING') return null;

  async function handleDelete() {
    if (!await confirmAction('Delete this batch? A batch with any records (logs, weigh-ins, feed, sales, transfers) is archived instead and stays in your reports.', { title: 'Delete batch', confirmLabel: 'Delete', danger: true })) return;
    setBusy(true);
    const res = await deleteOrArchiveBatch(batchId);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else router.push('/batches?status=closed');
  }

  return (
    <div className="flex items-center gap-2">
      <button onClick={handleDelete} disabled={busy} className="btn-secondary text-rose-600 hover:bg-rose-50 border-rose-200 text-sm">
        {busy ? 'Processing…' : 'Delete Batch'}
      </button>
      {msg && <span className="text-xs text-rose-600">{msg}</span>}
    </div>
  );
}
