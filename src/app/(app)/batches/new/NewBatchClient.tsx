'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useOnlineMutation } from '@/lib/offline/useMutation';

interface PondOpt { id: string; code: string; siteCode: string; hasActiveBatch: boolean; }

export function NewBatchClient({ ponds }: { ponds: PondOpt[] }) {
  const router = useRouter();
  const { submit, online } = useOnlineMutation<{ id: string }>('/api/batches');
  const [form, setForm] = useState({
    pondId: ponds.find(p => !p.hasActiveBatch)?.id ?? '',
    stockingDate: new Date().toISOString().slice(0, 10),
    fingerlingsStocked: '800',
    avgStartWeightG: '60',
    feedBrand: 'Blue Crown',
    proteinPct: '45',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await submit({
      pondId: form.pondId,
      stockingDate: form.stockingDate,
      fingerlingsStocked: Number(form.fingerlingsStocked),
      avgStartWeightG: Number(form.avgStartWeightG),
      feedBrand: form.feedBrand,
      proteinPct: Number(form.proteinPct),
    });
    setBusy(false);
    if (res.queued) { setMsg('Queued — will sync when online'); return; }
    if (res.error) { setMsg(`Error: ${res.error}`); return; }
    router.push(`/batches/${res.data?.id}`);
  }

  if (ponds.length === 0) {
    return <div className="card p-6 text-sm text-slate-600">No ponds exist. Ask an admin to create a pond in <code className="bg-slate-100 px-1 rounded">/admin/farms</code> first.</div>;
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div>
        <label className="label">Pond</label>
        <select value={form.pondId} onChange={e => setForm({ ...form, pondId: e.target.value })} className="input" required>
          {ponds.map(p => (
            <option key={p.id} value={p.id} disabled={p.hasActiveBatch}>
              {p.siteCode} · {p.code}{p.hasActiveBatch ? ' (has active batch)' : ''}
            </option>
          ))}
        </select>
      </div>
      <div><label className="label">Stocking date</label><input type="date" value={form.stockingDate} onChange={e => setForm({ ...form, stockingDate: e.target.value })} className="input" required /></div>
      <div><label className="label">Fingerlings stocked</label><input type="number" value={form.fingerlingsStocked} onChange={e => setForm({ ...form, fingerlingsStocked: e.target.value })} className="input" required min={1} /></div>
      <div><label className="label">Average start weight (g)</label><input type="number" step="0.1" value={form.avgStartWeightG} onChange={e => setForm({ ...form, avgStartWeightG: e.target.value })} className="input" required /></div>
      <div><label className="label">Feed brand</label><input value={form.feedBrand} onChange={e => setForm({ ...form, feedBrand: e.target.value })} className="input" required /></div>
      <div><label className="label">Protein %</label><input type="number" value={form.proteinPct} onChange={e => setForm({ ...form, proteinPct: e.target.value })} className="input" required min={0} max={100} /></div>
      <button className="btn w-full" disabled={busy}>{busy ? 'Creating…' : 'Create batch'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
