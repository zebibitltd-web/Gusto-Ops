'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';
import { FEED_REASONS, REASON_LABEL, SHIFT_LABEL, type FeedReason } from '@/lib/automation/feed-plan';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

interface FeedProduct {
  id: string;
  name: string;
  brand: string;
  pelletSizeMm: number | null;
  stockKg: number;
}

export interface ShiftPlan { scheduled: boolean; planKg: number; targetKg: number; referenceKg: number }
export interface LogPlan {
  AM: ShiftPlan;
  PM: ShiftPlan;
  hold: { state: 'NONE' | 'HOLD' | 'RAMP'; reason: string | null };
  info: {
    stage: string; weightG: number; weightEstimated: boolean; band: string;
    tempC: number; tempSource: 'LOGGED' | 'DEFAULT'; factor: number; tolerance: number;
    referenceDailyKg: number; targetDailyKg: number; pelletMm: number; pelletSource: 'PRODUCT' | 'TYPICAL';
  };
}

export function LogForm({ batchId, feeds, plan }: { batchId: string; feeds: FeedProduct[]; plan?: LogPlan }) {
  const { submit, pending, online } = useOnlineMutation<any>('/api/logs');
  const [form, setForm] = useState({
    date: todayLagos(),
    // Start on the first meal this batch is actually fed (AM-only / PM-only schedules).
    meal: (plan && !plan.AM.scheduled && plan.PM.scheduled ? 'PM' : 'AM') as 'AM' | 'PM',
    feedReason: '' as '' | FeedReason,
    // No silent default: a wrong default product mis-costs the feed (FIFO runs per product).
    feedProductId: '',
    feedActualKg: '', waterTempC: '', ph: '', tanMgL: '', doMgL: '', flowHp: '', deaths: '0', notes: '',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setCompressing(true);
    try { const blob = await compressImage(file); setPhoto({ blob, preview: URL.createObjectURL(blob) }); }
    catch { setMsg('Could not read image'); } finally { setCompressing(false); }
  }

  function removePhoto() { if (photo) URL.revokeObjectURL(photo.preview); setPhoto(null); }

  const mp = plan?.[form.meal];
  const fed = Number(form.feedActualKg) || 0;
  // Mirrors the server rule: a scheduled shift fed below the farm's tolerance share of its plan needs a reason unless a hold explains it.
  const short = !!mp && mp.planKg > 0 && fed < mp.planKg * (plan?.info.tolerance ?? 0.75);
  const needsReason = short && plan?.hold.state === 'NONE';

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (needsReason && !form.feedReason) { setMsg('Feed is below plan: choose a reason.'); return; }
    if (fed > 0 && feeds.length > 0 && !form.feedProductId) { setMsg('Choose which feed was used (or "Not tracking stock").'); return; }
    const res = await submit(
      {
        batchId, date: form.date, meal: form.meal, feedProductId: form.feedProductId && form.feedProductId !== 'NONE' ? form.feedProductId : undefined,
        feedActualKg: Number(form.feedActualKg) || 0, ph: form.ph ? Number(form.ph) : undefined,
        tanMgL: form.tanMgL ? Number(form.tanMgL) : undefined, doMgL: form.doMgL ? Number(form.doMgL) : undefined,
        flowHp: form.flowHp ? Number(form.flowHp) : undefined, waterTempC: form.waterTempC ? Number(form.waterTempC) : undefined, deaths: Number(form.deaths) || 0, notes: form.notes || undefined,
        feedReason: short && form.feedReason ? form.feedReason : undefined,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : `Saved · recommended ${res.data?.recommendedKg ?? 0} kg today`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — entries queue locally'}</div>
      {plan && (
        <div className="space-y-2">
          {plan.hold.state === 'HOLD' && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 border border-amber-200"><strong>Feed hold active</strong>{plan.hold.reason ? ` (${REASON_LABEL[plan.hold.reason as FeedReason] ?? plan.hold.reason})` : ''}. Enter the kg actually fed (0 if withheld) and the water readings.</div>}
          {plan.hold.state === 'RAMP' && <div className="rounded-lg bg-sky-50 p-3 text-xs text-sky-900 border border-sky-200"><strong>Ramping back up</strong> after a hold: today's target is reduced.</div>}
          {mp && !mp.scheduled && <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 border border-slate-200">The {SHIFT_LABEL[form.meal].toLowerCase()} shift is not a feeding shift for this batch. You can still record water readings (feed 0 kg).</div>}
          {plan.info.stage === 'NURSERY' && <div className="rounded-lg bg-sky-50 p-3 text-xs text-sky-900 border border-sky-200"><strong>Nursery pond.</strong> Feed is sized from the small-fish band and re-counted fish. Use a bulk weigh (count + total weight) at each growth check.</div>}
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 border border-slate-200 space-y-1">
            <div>Fish ≈ <strong>{plan.info.weightG} g</strong>{plan.info.weightEstimated ? ' (estimated since the last weigh-in)' : ' (measured)'} · band {plan.info.band} g · water <strong>{plan.info.tempC} °C</strong>{plan.info.tempSource === 'DEFAULT' ? ' (assumed: log a reading)' : ''}</div>
            <div>FAO ration {plan.info.referenceDailyKg} kg/day · your target {plan.info.targetDailyKg} kg/day ({Math.round(plan.info.factor * 100)}% of FAO) · pellet ~{plan.info.pelletMm} mm{plan.info.pelletSource === 'TYPICAL' ? ' (typical: follow the product label)' : ''}</div>
          </div>
          {mp && mp.scheduled && <div className="text-xs text-slate-600">{SHIFT_LABEL[form.meal]} shift plan: <strong>{mp.planKg} kg</strong>{mp.targetKg !== mp.planKg && <> · target <strong>{mp.targetKg} kg</strong></>} <span className="text-slate-400">(FAO reference {mp.referenceKg} kg)</span></div>}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className="label">Date</label><DatePicker value={form.date} className="input" required onChange={(v) => setForm({ ...form, date: v })} /></div>
        <div><label className="label">Meal</label><select value={form.meal} onChange={e => setForm({ ...form, meal: e.target.value as 'AM' | 'PM' })} className="input"><option value="AM">Day shift (AM)</option><option value="PM">Evening shift (PM)</option></select></div>
      </div>
      {feeds.length > 0 ? (
        <div><label className="label">Feed Used</label><select value={form.feedProductId} onChange={e => setForm({ ...form, feedProductId: e.target.value })} className="input"><option value="" disabled>Select the feed used…</option><option value="NONE">Not tracking stock</option>{feeds.map(f => <option key={f.id} value={f.id} disabled={f.stockKg <= 0}>{f.brand} {f.name} · {f.pelletSizeMm ?? 0}mm ({f.stockKg.toFixed(0)}kg left)</option>)}</select></div>
      ) : <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200">No feed products in inventory. Add them in Admin Settings.</div>}
      <div><label className="label">Feed actual (kg)</label><input type="number" step="0.01" value={form.feedActualKg} onChange={e => setForm({ ...form, feedActualKg: e.target.value })} className="input" required placeholder="2.50" /></div>
      {needsReason && (
        <div><label className="label">Why was feed below plan? (required)</label>
          <select className="input" value={form.feedReason} onChange={e => setForm({ ...form, feedReason: e.target.value as FeedReason })} required>
            <option value="">Select a reason…</option>{FEED_REASONS.map(r => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
          </select>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div><label className="label">Water temp (°C)</label><input type="number" step="0.1" value={form.waterTempC} onChange={e => setForm({ ...form, waterTempC: e.target.value })} className="input" placeholder="28" /></div>
        <div><label className="label">pH</label><input type="number" step="0.1" value={form.ph} onChange={e => setForm({ ...form, ph: e.target.value })} className="input" /></div>
        <div><label className="label">TAN (mg/L)</label><input type="number" step="0.01" value={form.tanMgL} onChange={e => setForm({ ...form, tanMgL: e.target.value })} className="input" /></div>
        <div><label className="label">DO (mg/L)</label><input type="number" step="0.1" value={form.doMgL} onChange={e => setForm({ ...form, doMgL: e.target.value })} className="input" /></div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className="label">Flow (hp)</label><input type="number" step="0.1" value={form.flowHp} onChange={e => setForm({ ...form, flowHp: e.target.value })} className="input" /></div>
        <div><label className="label">Deaths</label><input type="number" value={form.deaths} onChange={e => setForm({ ...form, deaths: e.target.value })} className="input" /></div>
      </div>
      
<div><label className="label">Shift Handover Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} placeholder="E.g., Aerator fixed, fish appetite low..." /></div>      <div>
        <label className="label">Photo (optional)</label>
        {photo ? (
          <div className="space-y-2"><img src={photo.preview} alt="preview" className="w-full max-h-48 object-cover rounded-lg border border-slate-200" /><button type="button" onClick={removePhoto} className="btn-sm">Remove photo</button></div>
        ) : <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer transition-colors"><div className="flex flex-col items-center justify-center pt-5 pb-6"><svg className="w-8 h-8 text-slate-400 mb-2" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg><p className="text-sm text-slate-500"><span className="font-semibold text-teal-600">Click to upload</span> or take photo</p></div><input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="hidden" disabled={compressing} /></label>}
        {compressing && <p className="text-xs text-slate-500 mt-1">Compressing…</p>}
        {photo && !online && <p className="text-xs text-amber-700 mt-1">Photo queued — will upload when online.</p>}
      </div>
      <button className="btn w-full" disabled={compressing}>{compressing ? 'Preparing…' : 'Submit log'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
