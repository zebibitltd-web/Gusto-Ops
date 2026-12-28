'use client';
import { confirmAction, promptText, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { DensityNote } from '@/app/components/DensityNote';
import { useRouter } from 'next/navigation';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

interface PondOpt { id: string; code: string; siteCode: string; hasActiveBatch: boolean; status: string; }
interface FeedOpt { id: string; name: string; brand: string; proteinPct: number; }

export function NewBatchClient({ ponds, feedProducts }: { ponds: PondOpt[], feedProducts: FeedOpt[] }) {
  const router = useRouter();
  const { submit, online } = useOnlineMutation<{ id: string }>('/api/batches');
  const [form, setForm] = useState({
    pondId: ponds.filter(p => !p.hasActiveBatch).length === 1 ? ponds.find(p => !p.hasActiveBatch)!.id : '',
    stockingDate: todayLagos(),
    fingerlingsStocked: '',
    avgStartWeightG: '',
    stage: 'AUTO',
    feedProductId: feedProducts.length === 1 ? feedProducts[0].id : '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedPond = ponds.find(p => p.id === form.pondId);
  const isResting = selectedPond?.status === 'RESTING';

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    
    let forceOverride = false;
    let overrideReason = '';
    if (isResting) {
      const ok = await confirmAction('This pond is resting. Stocking now bypasses the resting period.', { title: 'Pond is resting', confirmLabel: 'Continue', danger: true });
      if (!ok) return;
      const reason = await promptText('Reason for bypassing the resting period', { title: 'Override resting period', multiline: true });
      if (!reason || reason.trim().length < 5) { notify('A reason of at least 5 characters is needed to stock a resting pond.', 'info'); return; }
      forceOverride = true; overrideReason = reason.trim();
    }

    setBusy(true); setMsg(null);
    const res = await submit({
      pondId: form.pondId,
      stockingDate: form.stockingDate,
      fingerlingsStocked: Number(form.fingerlingsStocked),
      avgStartWeightG: Number(form.avgStartWeightG),
      stage: form.stage === 'AUTO' ? undefined : (form.stage as 'NURSERY' | 'GROW_OUT'),
      feedProductId: form.feedProductId,
      forceOverrideResting: forceOverride,
      restingOverrideReason: forceOverride ? overrideReason : undefined,
    });
    setBusy(false);
    if (res.queued) { setMsg('Queued — will sync when online'); return; }
    if (res.error) { setMsg(`Error: ${res.error}`); return; }
    router.push(`/batches/${res.data?.id}`);
  }

  if (ponds.length === 0) {
    return <div className="card p-6 text-sm text-slate-600">No ponds exist. Ask an admin to create a pond in <code className="bg-slate-100 px-1 rounded">/ponds</code> first.</div>;
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div>
        <label className="label">Pond</label>
        <select value={form.pondId} onChange={e => setForm({ ...form, pondId: e.target.value })} className="input" required>
          <option value="">Select pond…</option>
          {ponds.map(p => (
            <option key={p.id} value={p.id} disabled={p.hasActiveBatch}>
              {p.siteCode} · {p.code} {p.status === 'RESTING' ? '(Resting)' : ''} {p.hasActiveBatch ? '(has active batch)' : ''}
            </option>
          ))}
        </select>
        {isResting && <p className="text-xs text-amber-600 mt-1 font-medium">⚠️ This pond is resting. You will be prompted to override.</p>}
      </div>
      <div><label className="label">Stocking date</label><DatePicker value={form.stockingDate} className="input" required onChange={(v) => setForm({ ...form, stockingDate: v })} /></div>
      <div><label className="label">Fingerlings stocked</label><input type="number" value={form.fingerlingsStocked} onChange={e => setForm({ ...form, fingerlingsStocked: e.target.value })} className="input" required min={1} /><DensityNote stage={form.stage === 'AUTO' ? (Number(form.avgStartWeightG) >= 25 ? 'GROW_OUT' : 'NURSERY') : form.stage} count={Number(form.fingerlingsStocked)} className="mt-2" /></div>
      <div><label className="label">Average start weight (g)</label><input type="number" step="0.1" value={form.avgStartWeightG} onChange={e => setForm({ ...form, avgStartWeightG: e.target.value })} className="input" required /></div>
      <div>
        <label className="label">Stage</label>
        <select value={form.stage} onChange={e => setForm({ ...form, stage: e.target.value })} className="input">
          <option value="AUTO">Automatic (nursery if under 25 g)</option>
          <option value="NURSERY">Nursery (fry / fingerlings)</option>
          <option value="GROW_OUT">Grow-out</option>
        </select>
        <p className="text-xs text-slate-500 mt-1">Nursery: small-fish feed band, weekly bulk weigh-ins.</p>
      </div>

      <div>
        <label className="label">Feed Product</label>
        <select value={form.feedProductId} onChange={e => setForm({ ...form, feedProductId: e.target.value })} className="input" required>
          <option value="">— Select Feed from Inventory —</option>
          {feedProducts.map(f => <option key={f.id} value={f.id}>{f.brand} {f.name} ({f.proteinPct}%)</option>)}
        </select>
      </div>

      <button className="btn w-full" disabled={busy}>{busy ? 'Creating…' : 'Create batch'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
