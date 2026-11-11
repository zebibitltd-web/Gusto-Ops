'use client';
import { useState, use } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export default function CloseoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { submit } = useOnlineMutation<{ finalFcr: number; finalSurvivalPct: number }>('/api/closeout');
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    const res = await submit({ batchId: id });
    setMsg(res.queued ? 'Queued — will run when online'
      : res.error ? `Error: ${res.error}`
      : `Closed: FCR ${res.data?.finalFcr.toFixed(2)}, survival ${res.data?.finalSurvivalPct.toFixed(1)}%`);
  }

  return (
    <div className="space-y-3 max-w-md animate-fade-in">
      <div className="page-header">
        <h1 className="page-title">Close-out batch</h1>
      </div>
      <div className="card p-6 space-y-3">
        <p className="text-sm text-slate-600">Computes final FCR, survival, cost/kg, and reconciliation gap from all data.</p>
        <button onClick={run} className="btn">Run close-out</button>
        {msg && <div className="text-sm text-teal-800">{msg}</div>}
      </div>
    </div>
  );
}
