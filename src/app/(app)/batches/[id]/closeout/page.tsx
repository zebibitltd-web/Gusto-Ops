'use client';
import { useState, use } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { BackButton } from '@/app/components/ui/BackButton';

export default function CloseoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { submit } = useOnlineMutation<{ finalFcr: number; finalSurvivalPct: number; reconciliationGapKg: number }>('/api/closeout');
  const [wastage, setWastage] = useState('0');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const res = await submit({ batchId: id, wastageKg: Number(wastage) || 0 });
    setBusy(false);
    setMsg(res.queued ? 'Queued — will run when online'
      : res.error ? `Error: ${res.error}`
      : `Closed: FCR ${res.data?.finalFcr.toFixed(2)}, survival ${res.data?.finalSurvivalPct.toFixed(1)}%. Gap: ${res.data?.reconciliationGapKg.toFixed(1)}kg`);
  }

  return (
    <div className="space-y-3 max-w-md animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header"><h1 className="page-title">Close-out batch</h1></div>
      <div className="card p-6 space-y-4">
        <p className="text-sm text-slate-600">Computes final FCR, survival, and cost/kg. Provide wastage for accurate reconciliation.</p>
        <div>
          <label className="label">Wastage / Unsold dead weight (kg)</label>
          <input type="number" step="0.1" value={wastage} onChange={e => setWastage(e.target.value)} className="input" />
          <p className="text-xs text-slate-500 mt-1">Weight of fish harvested but not sold (spoilage, giveaways).</p>
        </div>
        <button onClick={run} disabled={busy} className="btn w-full">{busy ? 'Processing…' : 'Run close-out'}</button>
        {msg && <div className="text-sm text-teal-800 p-3 bg-teal-50 rounded-lg">{msg}</div>}
      </div>
    </div>
  );
}
