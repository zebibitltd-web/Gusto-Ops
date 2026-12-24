'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export function OnboardForm({ batchId, dayNumber }: { batchId: string; dayNumber: number }) {
  const { submit } = useOnlineMutation<{ batchId: string; dayNumber: number }>(`/api/batches/${batchId}/onboard`);
  const [form, setForm] = useState({ meanWeightG: '', survivors: '', priorFeedKg: '', priorDeaths: '', priorRevenue: '', notes: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const res = await submit({
      meanWeightG: Number(form.meanWeightG) || 0,
      survivors: Number(form.survivors) || 0,
      priorFeedKg: form.priorFeedKg ? Number(form.priorFeedKg) : undefined,
      priorDeaths: form.priorDeaths ? Number(form.priorDeaths) : undefined,
      priorRevenue: form.priorRevenue ? Number(form.priorRevenue) : undefined,
      notes: form.notes || undefined,
    });
    setBusy(false);
    setMsg(res.queued ? 'Queued offline. It will save when you are back online.' : res.error ? `Error: ${res.error}` : 'Onboarding recorded — logging unlocked.');
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <p className="text-sm text-slate-600">Batch is Day {dayNumber}. Enter the current state so feed recommendations and FCR stay accurate.</p>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Current mean weight (g)</label><input type="number" step="0.1" value={form.meanWeightG} onChange={e => setForm({ ...form, meanWeightG: e.target.value })} className="input" required /></div>
        <div><label className="label">Current survivors</label><input type="number" value={form.survivors} onChange={e => setForm({ ...form, survivors: e.target.value })} className="input" required /></div>
        <div><label className="label">Prior feed (kg, optional)</label><input type="number" step="0.1" value={form.priorFeedKg} onChange={e => setForm({ ...form, priorFeedKg: e.target.value })} className="input" /></div>
        <div><label className="label">Prior deaths (optional)</label><input type="number" value={form.priorDeaths} onChange={e => setForm({ ...form, priorDeaths: e.target.value })} className="input" /></div>
        <div className="col-span-2"><label className="label">Prior revenue (₦, optional)</label><input type="number" value={form.priorRevenue} onChange={e => setForm({ ...form, priorRevenue: e.target.value })} className="input" /></div>
      </div>
      <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} /></div>
      <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Complete onboarding'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
