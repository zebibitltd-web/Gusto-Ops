'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export function GrowthForm({ batchId, defaultDay }: { batchId: string; defaultDay: number }) {
  const { submit, online, pending } = useOnlineMutation<{
    mean: number; intervalSgr: number | null; cumFcr: number | null; recommendedDailyKg: number;
  }>('/api/growth');

  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [rawWeights, setRawWeights] = useState('');
  const [deathsToDate, setDeathsToDate] = useState('0');
  const [msg, setMsg] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const weights = rawWeights.split(/[\s,]+/).map(Number).filter(n => n > 0);
    if (weights.length < 10) { setMsg('Enter at least 10 weights (20 recommended)'); return; }
    const res = await submit({ batchId, dayNumber, weights, deathsToDate: Number(deathsToDate) || 0 });
    setMsg(res.queued ? `Queued offline (${pending + 1})`
      : res.error ? `Error: ${res.error}`
      : `Mean ${res.data?.mean.toFixed(0)}g · SGR ${res.data?.intervalSgr?.toFixed(2)}%/d · FCR ${res.data?.cumFcr?.toFixed(2)} · recommended ${res.data?.recommendedDailyKg} kg/d`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div><label className="label">Day number</label><input type="number" value={dayNumber} onChange={e => setDayNumber(Number(e.target.value))} className="input" required /></div>
      <div>
        <label className="label">Individual weights (g, comma-separated, 20 recommended)</label>
        <textarea value={rawWeights} onChange={e => setRawWeights(e.target.value)} className="input" rows={4} placeholder="95, 98, 92, 101, 96, 99, 94, 100, 97, 93, 98, 95, 96, 100, 94, 99, 97, 92, 101, 96" required />
      </div>
      <div><label className="label">Deaths to date</label><input type="number" value={deathsToDate} onChange={e => setDeathsToDate(e.target.value)} className="input" /></div>
      <button className="btn w-full">Submit</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
