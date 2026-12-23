'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export function GrowthForm({ batchId, defaultDay, stage = 'GROW_OUT' }: { batchId: string; defaultDay: number; stage?: string }) {
  const { submit, online, pending } = useOnlineMutation<{
    mean: number; intervalSgr: number | null; cumFcr: number | null; recommendedDailyKg: number;
  }>('/api/growth');

  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [rawWeights, setRawWeights] = useState('');
  const [deathsToDate, setDeathsToDate] = useState('0');
  // Nursery fingerlings are too small to weigh one by one: weigh a counted sample together.
  const [mode, setMode] = useState<'INDIVIDUAL' | 'BULK'>(stage === 'NURSERY' ? 'BULK' : 'INDIVIDUAL');
  const [bulkCount, setBulkCount] = useState('');
  const [bulkTotalG, setBulkTotalG] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    let payload: Record<string, unknown>;
    if (mode === 'BULK') {
      const count = Math.floor(Number(bulkCount)); const totalG = Number(bulkTotalG);
      if (!(count >= 20) || !(totalG > 0)) { setMsg('Enter the number of fish weighed together (at least 20) and their total weight in grams'); return; }
      payload = { batchId, dayNumber, bulk: { count, totalG }, deathsToDate: Number(deathsToDate) || 0 };
    } else {
      const weights = rawWeights.split(/[\s,]+/).map(Number).filter(n => n > 0);
      if (weights.length < 10) { setMsg('Enter at least 10 weights (20 recommended)'); return; }
      payload = { batchId, dayNumber, weights, deathsToDate: Number(deathsToDate) || 0 };
    }
    const res = await submit(payload);
    setMsg(res.queued ? `Queued offline (${pending + 1})`
      : res.error ? `Error: ${res.error}`
      : `Mean ${res.data?.mean.toFixed(0)}g · SGR ${res.data?.intervalSgr?.toFixed(2)}%/d · FCR ${res.data?.cumFcr?.toFixed(2)} · recommended ${res.data?.recommendedDailyKg} kg/d`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div><label className="label">Day number</label><input type="number" value={dayNumber} onChange={e => setDayNumber(Number(e.target.value))} className="input" required /></div>
      <div className="flex gap-2 text-sm">
        <button type="button" onClick={() => setMode('INDIVIDUAL')} className={mode === 'INDIVIDUAL' ? 'btn' : 'btn-secondary'}>Individual weights</button>
        <button type="button" onClick={() => setMode('BULK')} className={mode === 'BULK' ? 'btn' : 'btn-secondary'}>Bulk sample{stage === 'NURSERY' ? ' (nursery)' : ''}</button>
      </div>
      {mode === 'BULK' ? (
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Fish weighed together (count)</label><input type="number" min={20} value={bulkCount} onChange={e => setBulkCount(e.target.value)} className="input" placeholder="50" required /></div>
          <div><label className="label">Total weight (g)</label><input type="number" step="any" min={0} value={bulkTotalG} onChange={e => setBulkTotalG(e.target.value)} className="input" placeholder="120" required /></div>
          <p className="col-span-2 text-xs text-slate-500">Mean weight = total weight ÷ count. Use 50 or more fish for a reliable nursery average.</p>
        </div>
      ) : (
      <div>
        <label className="label">Individual weights (g, comma-separated, 20 recommended)</label>
        <textarea value={rawWeights} onChange={e => setRawWeights(e.target.value)} className="input" rows={4} placeholder="95, 98, 92, 101, 96, 99, 94, 100, 97, 93, 98, 95, 96, 100, 94, 99, 97, 92, 101, 96" required />
      </div>
      )}
      <div><label className="label">Deaths to date</label><input type="number" value={deathsToDate} onChange={e => setDeathsToDate(e.target.value)} className="input" /></div>
      <button className="btn w-full">Submit</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
