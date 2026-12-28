'use client';
import { useState } from 'react';
import { DensityNote } from '@/app/components/DensityNote';
import { useRouter } from 'next/navigation';
import { transferFish } from '@/app/actions/batch-transfer';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { notify } from '@/lib/ui/dialogs';
import { todayLagos } from '@/lib/utils/date-input';

interface PondOpt { id: string; code: string; siteCode: string; restingUntil: string | null; }

export function TransferClient({
  fromBatchId, available, defaultAvgWeightG, ponds, nursery, graduationG,
}: {
  fromBatchId: string;
  available: number;
  defaultAvgWeightG: number;
  ponds: PondOpt[];
  nursery: boolean;
  /** Mean weight at which nursery fish move on to grow-out (farm setting). */
  graduationG: number;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    toPondId: ponds[0]?.id ?? '',
    fishCount: '',
    avgWeightG: defaultAvgWeightG.toFixed(0),
    transferDate: todayLagos(),
    reason: '',
    costSplit: 'BIOMASS' as 'BIOMASS' | 'COUNT',
    restingReason: '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [weightWarn, setWeightWarn] = useState<string | null>(null);
  const dest = ponds.find(p => p.id === form.toPondId);
  const emptiesSource = Number(form.fishCount) === available;

  async function send(confirmWeight: boolean) {
    setBusy(true); setMsg(null);
    const res = await transferFish({
      fromBatchId, toPondId: form.toPondId,
      fishCount: Number(form.fishCount) || 0,
      avgWeightG: Number(form.avgWeightG) || 0,
      transferDate: form.transferDate,
      reason: form.reason || undefined,
      costSplit: nursery ? undefined : form.costSplit,
      confirmWeight: confirmWeight || undefined,
      restingOverrideReason: dest?.restingUntil ? form.restingReason : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.code === 'weight_check') { setWeightWarn(res.message); return; }
      setMsg(res.message); return;
    }
    if (res.data?.sourceClosed) notify('All fish moved. The source batch was closed out.', 'success');
    router.push(`/batches/${res.data?.newBatchId}`);
  }

  function onSubmit(e: React.FormEvent) { e.preventDefault(); setWeightWarn(null); void send(false); }

  if (ponds.length === 0) {
    return (
      <div className="card p-6 text-sm text-slate-600">
        No empty ponds available. Create a pond in <a href="/admin/farms" className="text-teal-700 underline">/admin/farms</a> first.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <p className="text-xs text-slate-600">Fish-linked cost moves with the fish. Rent and power start in the new pond from the transfer date. The source closes automatically when empty.</p>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Destination pond</label>
          <select value={form.toPondId} onChange={e => setForm({ ...form, toPondId: e.target.value })} className="input" required>
            {ponds.map(p => <option key={p.id} value={p.id}>{p.siteCode} · {p.code}{p.restingUntil ? ` (resting until ${p.restingUntil})` : ''}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Fish count (max {available})</label>
          <input type="number" min={1} max={available} value={form.fishCount} onChange={e => setForm({ ...form, fishCount: e.target.value })} className="input" required />
          <DensityNote stage={Number(form.avgWeightG) >= graduationG ? 'GROW_OUT' : (nursery ? 'NURSERY' : 'GROW_OUT')} count={Number(form.fishCount)} className="mt-2" />
        </div>
        <div>
          <label className="label">Average weight (g)</label>
          <input type="number" step="0.1" value={form.avgWeightG} onChange={e => setForm({ ...form, avgWeightG: e.target.value })} className="input" required />
          {nursery && Number(form.avgWeightG) > 0 && (Number(form.avgWeightG) >= graduationG
            ? <p className="mt-2 text-xs text-teal-700">At or above {graduationG} g: the new batch starts as grow-out.</p>
            : <p className="mt-2 text-xs text-slate-500">Below the {graduationG} g graduation weight: the new batch stays in the nursery stage.</p>)}
        </div>
        <div>
          <label className="label">Transfer date</label>
          <DatePicker value={form.transferDate} className="input" required onChange={(v) => setForm({ ...form, transferDate: v })} />
        </div>
      </div>
      {dest?.restingUntil && (
        <div>
          <label className="label">Reason for using a resting pond</label>
          <input value={form.restingReason} onChange={e => setForm({ ...form, restingReason: e.target.value })} className="input" minLength={5} maxLength={300} required placeholder="Why the rest period is being cut short" />
        </div>
      )}
      {!nursery && (
        <div>
          <label className="label">Split cost by</label>
          <select value={form.costSplit} onChange={e => setForm({ ...form, costSplit: e.target.value as 'BIOMASS' | 'COUNT' })} className="input">
            <option value="BIOMASS">Weight (fish count × average weight)</option>
            <option value="COUNT">Fish count</option>
          </select>
        </div>
      )}
      <div>
        <label className="label">Reason (optional)</label>
        <input value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} className="input" placeholder="Sorting by size, thinning, disease containment" maxLength={500} />
      </div>
      {emptiesSource && <p className="text-xs text-amber-800">This moves every fish. The source batch will be closed out.</p>}
      {weightWarn && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-2">
          <div>{weightWarn}</div>
          <button type="button" disabled={busy} onClick={() => { setWeightWarn(null); void send(true); }} className="btn-secondary !py-1">Weight is correct. Transfer</button>
        </div>
      )}
      <button className="btn" disabled={busy}>{busy ? 'Transferring…' : 'Transfer fish'}</button>
      {msg && <p role="alert" className="text-sm text-rose-700">{msg}</p>}
    </form>
  );
}
