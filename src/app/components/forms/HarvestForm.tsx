'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { ImageUploader } from '../ui/ImageUploader';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

interface Line { gradeCode: string; count: number; weightKg: number; unitPrice: number; }

export function HarvestForm({ batchId }: { batchId: string }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/harvests');
  const [form, setForm] = useState({
    date: todayLagos(), type: 'PARTIAL' as 'PARTIAL' | 'FINAL',
    method: 'seine', fishCount: 0, liveWeightKg: 0, deliveredWeightKg: '',
    harvestMortalityCount: 0, cullWeightKg: 0, photoUrl: ''
  });
  const [lines, setLines] = useState<Line[]>([{ gradeCode: '0.8-1.0', count: 0, weightKg: 0, unitPrice: 0 }]);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmNeeded, setConfirmNeeded] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Confirmations the person has already given for this record (duplicate / fish count, and weight).
  const [okDup, setOkDup] = useState(false);
  const [okWeight, setOkWeight] = useState(false);
  const [closeHint, setCloseHint] = useState(false);

  const updateLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));
  const totalKg = lines.reduce((a, l) => a + l.weightKg, 0);
  const mismatch = Math.abs(totalKg - form.liveWeightKg) > Math.max(form.liveWeightKg * 0.01, 0.5);

  async function send(confirmCode?: string) {
    if (busy) return;
    const dup = okDup || confirmCode === 'DUPLICATE' || confirmCode === 'OVERCOUNT';
    const weight = okWeight || confirmCode === 'WEIGHT_CHECK';
    if (dup) setOkDup(true);
    if (weight) setOkWeight(true);
    if (mismatch) { setMsg('Grade weights must sum to live weight (±1%)'); return; }
    setBusy(true); setMsg(null);
    const res = await submit({
      confirmDuplicate: dup ? true : undefined,
      confirmWeight: weight ? true : undefined,
      batchId, date: form.date, type: form.type, method: form.method,
      fishCount: form.fishCount > 0 ? form.fishCount : undefined, liveWeightKg: form.liveWeightKg,
      deliveredWeightKg: form.deliveredWeightKg ? Number(form.deliveredWeightKg) : undefined,
      harvestMortalityCount: form.harvestMortalityCount, cullWeightKg: form.cullWeightKg,
      lines: lines.filter(l => l.weightKg > 0),
      photoUrl: form.photoUrl || undefined,
    });
    setBusy(false);
    if (res.code === 'DUPLICATE' || res.code === 'OVERCOUNT' || res.code === 'WEIGHT_CHECK') { setConfirmNeeded({ code: res.code, message: res.error ?? '' }); return; }
    setConfirmNeeded(null);
    if (!res.error) { setOkDup(false); setOkWeight(false); }
    if ((res.data as { suggestClose?: boolean } | undefined)?.suggestClose) setCloseHint(true);
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Harvest recorded');
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    await send();
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-4">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div><label className="label">Date</label><DatePicker value={form.date} className="input" required onChange={(v) => setForm({ ...form, date: v })} /></div>
        <div><label className="label">Type</label><select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as any })} className="input"><option value="PARTIAL">Partial</option><option value="FINAL">Final</option></select></div>
        <div><label className="label">Method</label><input value={form.method} onChange={e => setForm({ ...form, method: e.target.value })} className="input" /></div>
        <div><label className="label">Fish count (optional)</label><input type="number" value={form.fishCount || ''} onChange={e => setForm({ ...form, fishCount: Number(e.target.value) })} className="input" placeholder="Blank if sold by weight" /></div>
        <div><label className="label">Live weight (kg)</label><input type="number" step="0.1" value={form.liveWeightKg || ''} onChange={e => setForm({ ...form, liveWeightKg: Number(e.target.value) })} className="input" required /></div>
        <div><label className="label">Delivered weight (kg)</label><input type="number" step="0.1" value={form.deliveredWeightKg} onChange={e => setForm({ ...form, deliveredWeightKg: e.target.value })} className="input" /></div>
        <div><label className="label">Harvest mortality</label><input type="number" value={form.harvestMortalityCount || ''} onChange={e => setForm({ ...form, harvestMortalityCount: Number(e.target.value) })} className="input" /></div>
        <div><label className="label">Cull weight (kg)</label><input type="number" step="0.1" value={form.cullWeightKg || ''} onChange={e => setForm({ ...form, cullWeightKg: Number(e.target.value) })} className="input" /></div>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <div className="flex justify-between items-center mb-3">
          <span className="text-sm font-semibold text-slate-900">Grade lines</span>
          <button type="button" onClick={() => setLines(ls => [...ls, { gradeCode: '', count: 0, weightKg: 0, unitPrice: 0 }])} className="btn-sm">+ Add grade</button>
        </div>
        
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
              <div className="col-span-2 md:col-span-1"><label className="label text-xs">Grade</label><input placeholder="Grade" value={l.gradeCode} onChange={e => updateLine(i, { gradeCode: e.target.value })} className="input" /></div>
              <div><label className="label text-xs">Count</label><input type="number" placeholder="Count" value={l.count || ''} onChange={e => updateLine(i, { count: Number(e.target.value) })} className="input" /></div>
              <div><label className="label text-xs">Weight (kg)</label><input type="number" step="0.1" placeholder="kg" value={l.weightKg || ''} onChange={e => updateLine(i, { weightKg: Number(e.target.value) })} className="input" /></div>
              <div><label className="label text-xs">Price (₦/kg)</label><input type="number" placeholder="₦" value={l.unitPrice || ''} onChange={e => updateLine(i, { unitPrice: Number(e.target.value) })} className="input" /></div>
            </div>
          ))}
        </div>
        <p className={`text-xs font-medium mt-2 ${mismatch ? 'text-rose-600' : 'text-slate-500'}`}>Grade total: {totalKg.toFixed(1)} kg / Live: {form.liveWeightKg.toFixed(1)} kg</p>
      </div>

      <ImageUploader onUploaded={(url) => setForm({ ...form, photoUrl: url })} currentUrl={form.photoUrl} />

      {closeHint && <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">No fish are left in this pond. Once every sale is recorded, close the batch out so rent and power stop accruing.</div>}
      {confirmNeeded && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2" role="alert">
          <p className="text-sm text-amber-900">{confirmNeeded.message}</p>
          <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => send(confirmNeeded.code)}>
            {confirmNeeded.code === 'DUPLICATE' ? 'Yes, this is a separate harvest. Record it' : confirmNeeded.code === 'WEIGHT_CHECK' ? 'The count and weight are right. Record anyway' : 'The count is right. Record anyway'}
          </button>
        </div>
      )}

      <button className="btn w-full" disabled={mismatch || busy}>Record harvest</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
