'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

interface FeedProduct {
  id: string;
  name: string;
  brand: string;
  pelletSizeMm: number | null;
  stockKg: number;
}

export function LogForm({ batchId, feeds }: { batchId: string; feeds: FeedProduct[] }) {
  const { submit, pending, online } = useOnlineMutation<any>('/api/logs');
  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    meal: 'AM' as 'AM' | 'PM',
    feedProductId: feeds[0]?.id ?? '',
    feedActualKg: '', ph: '', tanMgL: '', doMgL: '', flowHp: '', deaths: '0', notes: '',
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

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(
      {
        batchId, date: form.date, meal: form.meal, feedProductId: form.feedProductId || undefined,
        feedActualKg: Number(form.feedActualKg) || 0, ph: form.ph ? Number(form.ph) : undefined,
        tanMgL: form.tanMgL ? Number(form.tanMgL) : undefined, doMgL: form.doMgL ? Number(form.doMgL) : undefined,
        flowHp: form.flowHp ? Number(form.flowHp) : undefined, deaths: Number(form.deaths) || 0, notes: form.notes || undefined,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : `Saved · recommended ${res.data?.recommendedKg ?? 0} kg today`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — entries queue locally'}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div><label className="label">Meal</label><select value={form.meal} onChange={e => setForm({ ...form, meal: e.target.value as 'AM' | 'PM' })} className="input"><option value="AM">AM (09:00)</option><option value="PM">PM (17:30)</option></select></div>
      </div>
      {feeds.length > 0 ? (
        <div><label className="label">Feed Used</label><select value={form.feedProductId} onChange={e => setForm({ ...form, feedProductId: e.target.value })} className="input"><option value="">— None / Not tracking —</option>{feeds.map(f => <option key={f.id} value={f.id} disabled={f.stockKg <= 0}>{f.brand} {f.name} · {f.pelletSizeMm ?? 0}mm ({f.stockKg.toFixed(0)}kg left)</option>)}</select></div>
      ) : <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200">No feed products in inventory. Add them in Admin Settings.</div>}
      <div><label className="label">Feed actual (kg)</label><input type="number" step="0.01" value={form.feedActualKg} onChange={e => setForm({ ...form, feedActualKg: e.target.value })} className="input" required placeholder="2.50" /></div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
