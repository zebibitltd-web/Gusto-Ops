'use client';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { combineSort } from '@/app/actions/sort-event';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { DensityNote } from '@/app/components/DensityNote';
import { notify } from '@/lib/ui/dialogs';
import { todayLagos } from '@/lib/utils/date-input';
import { planCombinedSort } from '@/lib/automation/sort-event';

export interface SortBatch { id: string; label: string; pond: string; site: string; stage: string; available: number; meanWeightG: number; lotId: string | null; ageDays: number | null }
export interface SortPond { id: string; code: string; siteCode: string; restingUntil: string | null }

export function SortClient({ batches, ponds, graduationG }: { batches: SortBatch[]; ponds: SortPond[]; graduationG: number }) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, { on: boolean; count: string; weight: string }>>(
    () => Object.fromEntries(batches.map(b => [b.id, { on: false, count: '', weight: b.meanWeightG ? String(Math.round(b.meanWeightG * 10) / 10) : '' }])),
  );
  const [form, setForm] = useState({ toPondId: ponds[0]?.id ?? '', date: todayLagos(), reason: '', resting: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [weightWarn, setWeightWarn] = useState<string | null>(null);

  const picked = useMemo(() => batches.filter(b => rows[b.id]?.on).map(b => ({
    b, count: Math.floor(Number(rows[b.id].count)) || 0, weight: Number(rows[b.id].weight) || 0,
  })), [batches, rows]);
  const plan = useMemo(() => picked.length === 0 ? null : planCombinedSort(picked.map(x => ({ batchId: x.b.id, fishCount: x.count, avgWeightG: x.weight, available: x.b.available, lotId: x.b.lotId }))), [picked]);
  const dest = ponds.find(p => p.id === form.toPondId);
  const graduates = plan?.ok ? plan.avgWeightG >= graduationG : false;
  const allNursery = picked.length > 0 && picked.every(x => x.b.stage === 'NURSERY');
  const resultStage = graduates ? 'GROW_OUT' : (picked[0]?.b.stage ?? 'NURSERY');

  async function send(confirmWeight: boolean) {
    if (!plan || !plan.ok) { setMsg(plan && !plan.ok ? plan.message : 'Pick the batches to take fish from.'); return; }
    setBusy(true); setMsg(null);
    const res = await combineSort({
      toPondId: form.toPondId, transferDate: form.date, reason: form.reason || undefined,
      sources: picked.map(x => ({ batchId: x.b.id, fishCount: x.count, avgWeightG: x.weight })),
      confirmWeight: confirmWeight || undefined, restingOverrideReason: dest?.restingUntil ? form.resting : undefined,
    });
    setBusy(false);
    if (!res.ok) { if (res.code === 'weight_check') { setWeightWarn(res.message); return; } setMsg(res.message); return; }
    if (res.data.sourcesClosed > 0) notify(`${res.data.sourcesClosed} source batch${res.data.sourcesClosed > 1 ? 'es were' : ' was'} emptied and closed out.`, 'success');
    router.push(`/batches/${res.data.newBatchId}`);
  }
  function onSubmit(e: React.FormEvent) { e.preventDefault(); setWeightWarn(null); void send(false); }

  if (ponds.length === 0) return <div className="card p-6 text-sm text-slate-600">No empty pond is available for the sorted fish. Empty one first, or add a pond in <a href="/admin/farms" className="text-teal-700 underline">/admin/farms</a>.</div>;
  if (batches.length === 0) return <div className="card p-6 text-sm text-slate-600">There are no active batches to sort.</div>;

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="card p-4 space-y-3">
        <h2 className="font-semibold text-slate-900">1. Fish taken from each batch</h2>
        <p className="text-xs text-slate-500">Tick the batches, then enter how many of the best fish you counted out and their average weight. Fish you leave behind stay in their own pond.</p>
        <div className="space-y-2">
          {batches.map(b => {
            const r = rows[b.id];
            return (
              <div key={b.id} className={`rounded-lg border p-3 ${r.on ? 'border-teal-300 bg-teal-50/40' : 'border-slate-200'}`}>
                <label className="flex items-start gap-3 min-h-11 cursor-pointer">
                  <input type="checkbox" className="h-5 w-5 mt-0.5" checked={r.on} onChange={e => setRows({ ...rows, [b.id]: { ...r, on: e.target.checked } })} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-slate-900">{b.pond} <span className="font-normal text-slate-500">· {b.site}</span></span>
                    <span className="block text-xs text-slate-500">{b.available.toLocaleString('en-US')} fish · about {Math.round(b.meanWeightG)} g · {b.stage === 'NURSERY' ? 'nursery' : 'grow-out'}{b.ageDays != null ? ` · ${b.ageDays} days old` : ''}{b.lotId ? ` · lot ${b.lotId}` : ''}</span>
                  </span>
                </label>
                {r.on && (
                  <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div><label className="label">Fish taken (max {b.available.toLocaleString('en-US')})</label><input type="number" min={1} max={b.available} inputMode="numeric" className="input" value={r.count} onChange={e => setRows({ ...rows, [b.id]: { ...r, count: e.target.value } })} required /></div>
                    <div><label className="label">Their average weight (g)</label><input type="number" step="0.1" min={0.1} inputMode="decimal" className="input" value={r.weight} onChange={e => setRows({ ...rows, [b.id]: { ...r, weight: e.target.value } })} required /></div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="card p-4 space-y-3">
        <h2 className="font-semibold text-slate-900">2. Where they go</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="label">Empty pond</label>
            <select className="input" value={form.toPondId} onChange={e => setForm({ ...form, toPondId: e.target.value })} required>
              {ponds.map(p => <option key={p.id} value={p.id}>{p.code} · {p.siteCode}{p.restingUntil ? ` (resting until ${p.restingUntil})` : ''}</option>)}
            </select>
          </div>
          <div><label className="label">Sort date</label><DatePicker value={form.date} className="input" required onChange={v => setForm({ ...form, date: v })} /></div>
        </div>
        {dest?.restingUntil && <div><label className="label">Reason for using a resting pond</label><input className="input" minLength={5} maxLength={300} required value={form.resting} onChange={e => setForm({ ...form, resting: e.target.value })} /></div>}
        <div><label className="label">Note (optional)</label><input className="input" maxLength={500} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} placeholder="Best of Pond 003 and Pond 004 for grow-out" /></div>
      </div>

      {plan && (
        <div className="card p-4 space-y-2">
          <h2 className="font-semibold text-slate-900">3. The new batch</h2>
          {plan.ok ? (
            <>
              <p className="text-sm text-slate-800"><strong>{plan.totalFish.toLocaleString('en-US')} fish</strong> at an average <strong>{plan.avgWeightG} g</strong> ({plan.totalKg.toLocaleString('en-US')} kg). It starts as <strong>{resultStage === 'GROW_OUT' ? 'grow-out' : 'nursery'}</strong>{allNursery ? (graduates ? `, because the mean is at or above the ${graduationG} g graduation weight.` : `, because the mean is below the ${graduationG} g graduation weight.`) : '.'}</p>
              {plan.mixedLots && <p className="text-xs text-amber-800">These fish come from different lots. The new batch takes the lot and age of the batch giving the most fish.</p>}
              <p className="text-xs text-slate-500">Cost follows the fish from each batch. Any batch emptied by the sort closes automatically.</p>
              <DensityNote stage={resultStage} count={plan.totalFish} />
            </>
          ) : <p className="text-sm text-rose-700">{plan.message}</p>}
        </div>
      )}

      {weightWarn && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-2">
          <div>{weightWarn}</div>
          <button type="button" disabled={busy} onClick={() => { setWeightWarn(null); void send(true); }} className="btn-secondary !py-1">Weights are correct. Sort</button>
        </div>
      )}
      <button className="btn w-full sm:w-auto" disabled={busy || !plan || !plan.ok}>{busy ? 'Sorting…' : 'Combine and start new batch'}</button>
      {msg && <p role="alert" className="text-sm text-rose-700">{msg}</p>}
    </form>
  );
}
