#!/usr/bin/env bash
set -euo pipefail
echo "Gusto Ops v3 — Part 3b (forms + sales + inputs)"

[ -f "src/server/services/input.service.ts" ] || { echo "✗ Part 2a not run"; exit 1; }
[ -d "src/app/components/forms" ] || mkdir -p src/app/components/forms
mkdir -p "src/app/(app)/inputs"
mkdir -p "src/app/(app)/sales/new"
mkdir -p "src/app/(app)/sales/[id]"

# ============================================================
# LogForm
# ============================================================
cat > src/app/components/forms/LogForm.tsx <<'F_LOG'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

export function LogForm({ batchId }: { batchId: string }) {
  const { submit, pending, online } = useOnlineMutation<{
    id: string; alerts: number; recommendedKg: number;
    baselineStale?: boolean; daysSinceBaseline?: number;
  }>('/api/logs');

  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    meal: 'AM' as 'AM' | 'PM',
    feedActualKg: '', ph: '', tanMgL: '', doMgL: '', flowHp: '', deaths: '0', notes: '',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setCompressing(true);
    try { const blob = await compressImage(file); setPhoto({ blob, preview: URL.createObjectURL(blob) }); }
    catch { setMsg('Could not read image'); }
    finally { setCompressing(false); }
  }

  function removePhoto() { if (photo) URL.revokeObjectURL(photo.preview); setPhoto(null); }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(
      {
        batchId, date: form.date, meal: form.meal,
        feedActualKg: Number(form.feedActualKg) || 0,
        ph: form.ph ? Number(form.ph) : undefined,
        tanMgL: form.tanMgL ? Number(form.tanMgL) : undefined,
        doMgL: form.doMgL ? Number(form.doMgL) : undefined,
        flowHp: form.flowHp ? Number(form.flowHp) : undefined,
        deaths: Number(form.deaths) || 0,
        notes: form.notes || undefined,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})`
      : res.error ? `Error: ${res.error}`
      : `Saved · recommended ${res.data?.recommendedKg ?? 0} kg today`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — entries queue locally'}</div>

      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div>
          <label className="label">Meal</label>
          <select value={form.meal} onChange={e => setForm({ ...form, meal: e.target.value as 'AM' | 'PM' })} className="input">
            <option value="AM">AM (09:00)</option>
            <option value="PM">PM (17:30)</option>
          </select>
        </div>
      </div>

      <div><label className="label">Feed actual (kg)</label><input type="number" step="0.01" value={form.feedActualKg} onChange={e => setForm({ ...form, feedActualKg: e.target.value })} className="input" required placeholder="2.50" /></div>

      <div className="grid grid-cols-3 gap-3">
        <div><label className="label">pH</label><input type="number" step="0.1" value={form.ph} onChange={e => setForm({ ...form, ph: e.target.value })} className="input" /></div>
        <div><label className="label">TAN (mg/L)</label><input type="number" step="0.01" value={form.tanMgL} onChange={e => setForm({ ...form, tanMgL: e.target.value })} className="input" /></div>
        <div><label className="label">DO (mg/L)</label><input type="number" step="0.1" value={form.doMgL} onChange={e => setForm({ ...form, doMgL: e.target.value })} className="input" /></div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Flow (hp)</label><input type="number" step="0.1" value={form.flowHp} onChange={e => setForm({ ...form, flowHp: e.target.value })} className="input" /></div>
        <div><label className="label">Deaths</label><input type="number" value={form.deaths} onChange={e => setForm({ ...form, deaths: e.target.value })} className="input" /></div>
      </div>

      <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} /></div>

      <div>
        <label className="label">Photo (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} alt="preview" className="w-full max-h-48 object-cover rounded-lg border border-slate-200" />
            <button type="button" onClick={removePhoto} className="btn-sm">Remove photo</button>
          </div>
        ) : (
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" disabled={compressing} />
        )}
        {compressing && <p className="text-xs text-slate-500 mt-1">Compressing…</p>}
        {photo && !online && <p className="text-xs text-amber-700 mt-1">Photo queued — will upload when online.</p>}
      </div>

      <button className="btn w-full" disabled={compressing}>{compressing ? 'Preparing…' : 'Submit log'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_LOG

# ============================================================
# GrowthForm
# ============================================================
cat > src/app/components/forms/GrowthForm.tsx <<'F_GR'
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
F_GR

# ============================================================
# HarvestForm
# ============================================================
cat > src/app/components/forms/HarvestForm.tsx <<'F_HV'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

interface Line { gradeCode: string; count: number; weightKg: number; unitPrice: number; }

export function HarvestForm({ batchId }: { batchId: string }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/harvests');
  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10), type: 'PARTIAL' as 'PARTIAL' | 'FINAL',
    method: 'seine', fishCount: 0, liveWeightKg: 0, deliveredWeightKg: '',
    harvestMortalityCount: 0, cullWeightKg: 0,
  });
  const [lines, setLines] = useState<Line[]>([{ gradeCode: '0.8-1.0', count: 0, weightKg: 0, unitPrice: 1300 }]);
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const updateLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));
  const totalKg = lines.reduce((a, l) => a + l.weightKg, 0);
  const mismatch = Math.abs(totalKg - form.liveWeightKg) > Math.max(form.liveWeightKg * 0.01, 0.5);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const blob = await compressImage(f);
    setPhoto({ blob, preview: URL.createObjectURL(blob) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mismatch) { setMsg('Grade weights must sum to live weight (±1%)'); return; }
    const res = await submit(
      {
        batchId, date: form.date, type: form.type, method: form.method,
        fishCount: form.fishCount, liveWeightKg: form.liveWeightKg,
        deliveredWeightKg: form.deliveredWeightKg ? Number(form.deliveredWeightKg) : undefined,
        harvestMortalityCount: form.harvestMortalityCount, cullWeightKg: form.cullWeightKg,
        lines: lines.filter(l => l.weightKg > 0),
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Harvest recorded');
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div>
          <label className="label">Type</label>
          <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as any })} className="input">
            <option value="PARTIAL">Partial</option>
            <option value="FINAL">Final</option>
          </select>
        </div>
        <div><label className="label">Method</label><input value={form.method} onChange={e => setForm({ ...form, method: e.target.value })} className="input" /></div>
        <div><label className="label">Fish count</label><input type="number" value={form.fishCount || ''} onChange={e => setForm({ ...form, fishCount: Number(e.target.value) })} className="input" required /></div>
        <div><label className="label">Live weight (kg)</label><input type="number" step="0.1" value={form.liveWeightKg || ''} onChange={e => setForm({ ...form, liveWeightKg: Number(e.target.value) })} className="input" required /></div>
        <div><label className="label">Delivered weight (kg)</label><input type="number" step="0.1" value={form.deliveredWeightKg} onChange={e => setForm({ ...form, deliveredWeightKg: e.target.value })} className="input" /></div>
        <div><label className="label">Harvest mortality</label><input type="number" value={form.harvestMortalityCount || ''} onChange={e => setForm({ ...form, harvestMortalityCount: Number(e.target.value) })} className="input" /></div>
        <div><label className="label">Cull weight (kg)</label><input type="number" step="0.1" value={form.cullWeightKg || ''} onChange={e => setForm({ ...form, cullWeightKg: Number(e.target.value) })} className="input" /></div>
      </div>

      <div>
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm font-medium text-slate-700">Grade lines</span>
          <button type="button" onClick={() => setLines(ls => [...ls, { gradeCode: '', count: 0, weightKg: 0, unitPrice: 0 }])} className="btn-sm">+ Add grade</button>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 mb-2">
            <input placeholder="Grade" value={l.gradeCode} onChange={e => updateLine(i, { gradeCode: e.target.value })} className="input col-span-3" />
            <input type="number" placeholder="Count" value={l.count || ''} onChange={e => updateLine(i, { count: Number(e.target.value) })} className="input col-span-3" />
            <input type="number" step="0.1" placeholder="Weight kg" value={l.weightKg || ''} onChange={e => updateLine(i, { weightKg: Number(e.target.value) })} className="input col-span-3" />
            <input type="number" placeholder="₦/kg" value={l.unitPrice || ''} onChange={e => updateLine(i, { unitPrice: Number(e.target.value) })} className="input col-span-3" />
          </div>
        ))}
        <p className={`text-xs mt-1 ${mismatch ? 'text-rose-600' : 'text-slate-500'}`}>
          Grade total: {totalKg.toFixed(1)} kg / Live: {form.liveWeightKg.toFixed(1)} kg
        </p>
      </div>

      <div>
        <label className="label">Photo (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} className="w-full max-h-40 object-cover rounded-lg border border-slate-200" alt="preview" />
            <button type="button" onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null); }} className="btn-sm">Remove</button>
          </div>
        ) : (
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" />
        )}
      </div>

      <button className="btn w-full" disabled={mismatch}>Record harvest</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_HV

# ============================================================
# SaleForm
# ============================================================
cat > src/app/components/forms/SaleForm.tsx <<'F_SL'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

interface Line { gradeCode: string; weightKg: number; unitPrice: number; }
interface Buyer { id: string; name: string; }

export function SaleForm({ batchId, buyers }: { batchId: string; buyers: Buyer[] }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string; invoiceNo: string }>('/api/sales');
  const [form, setForm] = useState({ buyerId: buyers[0]?.id ?? '', date: new Date().toISOString().slice(0, 10), paymentTermsDays: 0 });
  const [lines, setLines] = useState<Line[]>([{ gradeCode: '0.8-1.0', weightKg: 0, unitPrice: 1300 }]);
  const [msg, setMsg] = useState<string | null>(null);

  const updateLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));
  const total = lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit({ batchId, ...form, lines: lines.filter(l => l.weightKg > 0) });
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : `Sale ${res.data?.invoiceNo} created`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div>
        <label className="label">Buyer</label>
        <select value={form.buyerId} onChange={e => setForm({ ...form, buyerId: e.target.value })} className="input" required>
          {buyers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div><label className="label">Terms (days, 0 = cash)</label><input type="number" min={0} value={form.paymentTermsDays} onChange={e => setForm({ ...form, paymentTermsDays: Number(e.target.value) })} className="input" /></div>
      </div>

      <div>
        <div className="flex justify-between items-center mb-2">
          <span className="text-sm font-medium text-slate-700">Grade lines</span>
          <button type="button" onClick={() => setLines(ls => [...ls, { gradeCode: '', weightKg: 0, unitPrice: 0 }])} className="btn-sm">+ Add</button>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-12 gap-2 mb-2">
            <input placeholder="Grade" value={l.gradeCode} onChange={e => updateLine(i, { gradeCode: e.target.value })} className="input col-span-4" />
            <input type="number" step="0.1" placeholder="Weight kg" value={l.weightKg || ''} onChange={e => updateLine(i, { weightKg: Number(e.target.value) })} className="input col-span-4" />
            <input type="number" placeholder="₦/kg" value={l.unitPrice || ''} onChange={e => updateLine(i, { unitPrice: Number(e.target.value) })} className="input col-span-4" />
          </div>
        ))}
        <p className="text-sm text-slate-700 mt-2">Total: <strong>₦{total.toLocaleString()}</strong></p>
      </div>

      <button className="btn w-full">Create sale</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_SL

# ============================================================
# PaymentForm
# ============================================================
cat > src/app/components/forms/PaymentForm.tsx <<'F_PA'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export function PaymentForm({ saleId, outstanding }: { saleId: string; outstanding: number }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/payments');
  const [form, setForm] = useState({ date: new Date().toISOString().slice(0, 10), amount: '', method: 'transfer', reference: '' });
  const [msg, setMsg] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit({ saleId, date: form.date, amount: Number(form.amount) || 0, method: form.method, reference: form.reference || undefined });
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Payment recorded');
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'} · Outstanding: <strong>₦{outstanding.toLocaleString()}</strong></div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="input" required /></div>
        <div><label className="label">Amount (₦)</label><input type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="input" required max={outstanding} /></div>
      </div>
      <div>
        <label className="label">Method</label>
        <select value={form.method} onChange={e => setForm({ ...form, method: e.target.value })} className="input">
          <option value="cash">Cash</option>
          <option value="transfer">Bank transfer</option>
          <option value="pos">POS</option>
        </select>
      </div>
      <div><label className="label">Reference</label><input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} className="input" /></div>
      <button className="btn">Record payment</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_PA

# ============================================================
# OnboardForm
# ============================================================
cat > src/app/components/forms/OnboardForm.tsx <<'F_ON'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export function OnboardForm({ batchId, dayNumber }: { batchId: string; dayNumber: number }) {
  const { submit } = useOnlineMutation<{ batchId: string; dayNumber: number }>(`/api/batches/${batchId}/onboard`);
  const [form, setForm] = useState({ meanWeightG: '', survivors: '', priorFeedKg: '', priorDeaths: '', priorRevenue: '', notes: '' });
  const [msg, setMsg] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit({
      meanWeightG: Number(form.meanWeightG) || 0,
      survivors: Number(form.survivors) || 0,
      priorFeedKg: form.priorFeedKg ? Number(form.priorFeedKg) : undefined,
      priorDeaths: form.priorDeaths ? Number(form.priorDeaths) : undefined,
      priorRevenue: form.priorRevenue ? Number(form.priorRevenue) : undefined,
      notes: form.notes || undefined,
    });
    setMsg(res.error ? `Error: ${res.error}` : 'Onboarding recorded — logging unlocked.');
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
      <button className="btn w-full">Complete onboarding</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_ON

# ============================================================
# InputReceiptForm
# ============================================================
cat > src/app/components/forms/InputReceiptForm.tsx <<'F_IN'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

interface Vendor { id: string; name: string; type: string; }
interface BatchOpt { id: string; label: string; }

const ITEM_TYPES = ['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER'] as const;

export function InputReceiptForm({ siteId, vendors, batches }: { siteId: string; vendors: Vendor[]; batches: BatchOpt[] }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>('/api/inputs');
  const [form, setForm] = useState({
    vendorId: vendors[0]?.id ?? '', batchId: '',
    itemType: 'FINGERLINGS' as typeof ITEM_TYPES[number],
    itemName: '', quantity: '', unit: 'fish', unitPrice: '',
    deliveryDate: new Date().toISOString().slice(0, 10), receiptNo: '', notes: '',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const isFeed = form.itemType === 'FEED';
  const units = isFeed ? ['bag', 'kg'] : ['fish', 'bag', 'kg', 'litre', 'piece'];
  const total = (Number(form.quantity) || 0) * (Number(form.unitPrice) || 0);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const blob = await compressImage(f);
    setPhoto({ blob, preview: URL.createObjectURL(blob) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(
      {
        siteId, vendorId: form.vendorId,
        batchId: form.batchId || undefined,
        itemType: form.itemType, itemName: form.itemName,
        quantity: Number(form.quantity) || 0, unit: form.unit,
        unitPrice: Number(form.unitPrice) || 0,
        deliveryDate: form.deliveryDate,
        receiptNo: form.receiptNo || undefined,
        notes: form.notes || undefined,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Input recorded');
  }

  if (vendors.length === 0) {
    return (
      <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 text-sm text-amber-800">
        No vendors exist. Ask the owner to add vendors in <code className="bg-white px-1 rounded">/admin/vendors</code> first.
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Vendor</label>
          <select value={form.vendorId} onChange={e => setForm({ ...form, vendorId: e.target.value })} className="input" required>
            {vendors.map(v => <option key={v.id} value={v.id}>{v.name} ({v.type.replace(/_/g, ' ')})</option>)}
          </select>
        </div>
        <div>
          <label className="label">Batch (optional)</label>
          <select value={form.batchId} onChange={e => setForm({ ...form, batchId: e.target.value })} className="input">
            <option value="">— none —</option>
            {batches.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Item type</label>
          <select
            value={form.itemType}
            onChange={e => {
              const next = e.target.value as typeof ITEM_TYPES[number];
              setForm({ ...form, itemType: next, unit: next === 'FEED' ? 'bag' : 'fish' });
            }}
            className="input"
          >
            {ITEM_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div><label className="label">Item name</label><input value={form.itemName} onChange={e => setForm({ ...form, itemName: e.target.value })} className="input" required placeholder="Blue Crown 3mm" /></div>
        <div><label className="label">Quantity</label><input type="number" step="0.01" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="input" required /></div>
        <div>
          <label className="label">Unit</label>
          <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="input">
            {units.map(u => <option key={u}>{u}</option>)}
          </select>
        </div>
        <div><label className="label">Unit price (₦)</label><input type="number" step="1" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} className="input" required /></div>
        <div><label className="label">Total</label><div className="input bg-slate-50 text-slate-900 font-medium">₦{total.toLocaleString()}</div></div>
        <div><label className="label">Delivery date</label><input type="date" value={form.deliveryDate} onChange={e => setForm({ ...form, deliveryDate: e.target.value })} className="input" required /></div>
        <div><label className="label">Receipt no.</label><input value={form.receiptNo} onChange={e => setForm({ ...form, receiptNo: e.target.value })} className="input" maxLength={60} /></div>
      </div>

      <div><label className="label">Notes</label><textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} /></div>

      <div>
        <label className="label">Photo of invoice (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} className="w-full max-h-40 object-cover rounded-lg border border-slate-200" alt="preview" />
            <button type="button" onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null); }} className="btn-sm">Remove</button>
          </div>
        ) : (
          <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" />
        )}
      </div>

      <button className="btn">Record input</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_IN

# ============================================================
# BackfillInputForm
# ============================================================
cat > src/app/components/forms/BackfillInputForm.tsx <<'F_BF'
'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { compressImage } from '@/lib/utils/image';

interface Vendor { id: string; name: string; type: string; }
const ITEM_TYPES = ['FINGERLINGS', 'FEED', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'PACKAGING', 'ICE', 'TRANSPORT', 'OTHER'] as const;

export function BackfillInputForm({ batchId, vendors, onSaved }: {
  batchId: string; vendors: Vendor[]; onSaved?: () => void;
}) {
  const { submit, online, pending } = useOnlineMutation<{ id: string }>(`/api/batches/${batchId}/inputs/backfill`);
  const [form, setForm] = useState({
    vendorId: vendors[0]?.id ?? '',
    itemType: 'FEED' as typeof ITEM_TYPES[number],
    itemName: '', quantity: '', unit: 'kg', unitPrice: '',
    deliveryDate: '', dueDate: '', receiptNo: '', notes: '',
    source: 'receipt' as 'receipt' | 'estimate',
  });
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const isFeed = form.itemType === 'FEED';
  const todayIso = new Date().toISOString().slice(0, 10);

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; if (!f) return;
    const blob = await compressImage(f);
    setPhoto({ blob, preview: URL.createObjectURL(blob) });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const res = await submit(
      {
        vendorId: form.vendorId, itemType: form.itemType, itemName: form.itemName,
        quantity: Number(form.quantity) || 0, unit: form.unit,
        unitPrice: Number(form.unitPrice) || 0,
        deliveryDate: form.deliveryDate,
        dueDate: form.dueDate || undefined,
        receiptNo: form.receiptNo || undefined,
        notes: form.notes || undefined,
        source: form.source,
      },
      photo ? { blob: photo.blob, fieldName: 'photoUrl' } : undefined,
    );
    if (photo && !res.queued) { URL.revokeObjectURL(photo.preview); setPhoto(null); }
    setMsg(res.queued ? `Queued (${pending + 1})` : res.error ? `Error: ${res.error}` : 'Historical input recorded');
    if (res.queued === false && !res.error) onSaved?.();
  }

  if (vendors.length === 0) {
    return <p className="text-sm text-slate-500">No vendors exist yet. Add vendors in <code className="bg-slate-100 px-1 rounded">/admin/vendors</code>.</p>;
  }

  return (
    <form onSubmit={onSubmit} className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Vendor</label>
          <select value={form.vendorId} onChange={e => setForm({ ...form, vendorId: e.target.value })} className="input" required>
            {vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div><label className="label">Item type</label>
          <select value={form.itemType} onChange={e => {
            const next = e.target.value as typeof ITEM_TYPES[number];
            setForm({ ...form, itemType: next, unit: next === 'FEED' ? 'kg' : 'fish' });
          }} className="input">
            {ITEM_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="col-span-2"><label className="label">Item name</label><input value={form.itemName} onChange={e => setForm({ ...form, itemName: e.target.value })} className="input" required placeholder="Blue Crown 4mm" /></div>
        <div><label className="label">Quantity</label><input type="number" step="0.01" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="input" required /></div>
        <div><label className="label">Unit</label>
          <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} className="input" disabled={isFeed}>
            {isFeed ? <option value="kg">kg (required for backfilled feed)</option> : ['fish', 'bag', 'kg', 'litre', 'piece'].map(u => <option key={u}>{u}</option>)}
          </select>
        </div>
        <div><label className="label">Unit price (₦)</label><input type="number" step="1" value={form.unitPrice} onChange={e => setForm({ ...form, unitPrice: e.target.value })} className="input" required /></div>
        <div><label className="label">Total</label><div className="input bg-white text-slate-900 font-medium">₦{((Number(form.quantity) || 0) * (Number(form.unitPrice) || 0)).toLocaleString()}</div></div>
        <div><label className="label">Delivery date (must be past)</label><input type="date" value={form.deliveryDate} onChange={e => setForm({ ...form, deliveryDate: e.target.value })} className="input" max={todayIso} required /></div>
        <div><label className="label">Due date (if credit)</label><input type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} className="input" /></div>
        <div><label className="label">Receipt no.</label><input value={form.receiptNo} onChange={e => setForm({ ...form, receiptNo: e.target.value })} className="input" maxLength={60} /></div>
        <div><label className="label">Source</label>
          <select value={form.source} onChange={e => setForm({ ...form, source: e.target.value as 'receipt' | 'estimate' })} className="input">
            <option value="receipt">Invoice available</option>
            <option value="estimate">Estimate</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label">Photo of invoice (optional)</label>
        {photo ? (
          <div className="space-y-2">
            <img src={photo.preview} className="w-full max-h-40 object-cover rounded-lg border" alt="preview" />
            <button type="button" onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null); }} className="btn-sm">Remove</button>
          </div>
        ) : <input type="file" accept="image/*" capture="environment" onChange={onPhoto} className="text-sm" />}
      </div>
      <button className="btn-sm">Add historical input</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
F_BF

# ============================================================
# BackfillInputsSection
# ============================================================
cat > src/app/components/BackfillInputsSection.tsx <<'BF_SEC'
'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BackfillInputForm } from './forms/BackfillInputForm';

interface ReceiptRow {
  id: string; vendor: string; itemType: string; itemName: string;
  quantity: number; unit: string; totalAmount: number;
  deliveryDate: string; receiptNo: string | null;
}

export function BackfillInputsSection({
  batchId, vendors, initialReceipts,
}: {
  batchId: string; vendors: { id: string; name: string; type: string }[]; initialReceipts: ReceiptRow[];
}) {
  const [showForm, setShowForm] = useState(initialReceipts.length === 0);
  const router = useRouter();
  const feedCount = initialReceipts.filter(r => r.itemType === 'FEED').length;

  function handleSaved() { router.refresh(); }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Add past purchases from vendors. They appear in the batch cost, FCR close-out, and vendor ledger.
      </p>

      {feedCount > 0 && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
          <strong>{feedCount} feed receipt{feedCount !== 1 ? 's' : ''}</strong> backfilled. Leave &quot;Feed already fed&quot; at <strong>0</strong> in Step 2 to avoid double-counting.
        </div>
      )}

      {initialReceipts.length > 0 && (
        <div className="overflow-x-auto border border-slate-200 rounded-lg">
          <table className="data-table">
            <thead><tr><th>Date</th><th>Vendor</th><th>Item</th><th className="text-right">Qty</th><th className="text-right">Amount</th><th>Receipt</th></tr></thead>
            <tbody>
              {initialReceipts.map(r => (
                <tr key={r.id}>
                  <td>{r.deliveryDate}</td>
                  <td>{r.vendor}</td>
                  <td>{r.itemType} — {r.itemName}</td>
                  <td className="text-right">{r.quantity} {r.unit}</td>
                  <td className="text-right">₦{r.totalAmount.toLocaleString()}</td>
                  <td>{r.receiptNo ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showForm
        ? <BackfillInputForm batchId={batchId} vendors={vendors} onSaved={handleSaved} />
        : <button type="button" className="btn-sm" onClick={() => setShowForm(true)}>+ Add another historical input</button>}
    </div>
  );
}
BF_SEC

# ============================================================
# inputs page
# ============================================================
cat > "src/app/(app)/inputs/page.tsx" <<'PG_IN'
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';
import { InputReceiptForm } from '@/app/components/forms/InputReceiptForm';

export const dynamic = 'force-dynamic';

export default async function InputsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const [vendors, batches, receipts] = await Promise.all([
    prisma.vendor.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } }),
    prisma.batch.findMany({
      where: { pond: { siteId: { in: scope.siteIds } }, status: { in: ['ACTIVE', 'HARVESTING'] } },
      include: { pond: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.inputReceipt.findMany({
      where: { siteId: { in: scope.siteIds } },
      include: { vendor: true, batch: { include: { pond: true } } },
      orderBy: { deliveryDate: 'desc' },
      take: 50,
    }),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Inputs</h1>
          <p className="page-subtitle">Vendor receipts for fingerlings, feed, medication, and supplies</p>
        </div>
      </div>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-4">Record input</h2>
        <InputReceiptForm
          siteId={scope.siteId}
          vendors={vendors.map(v => ({ id: v.id, name: v.name, type: v.type }))}
          batches={batches.map(b => ({ id: b.id, label: `${b.pond.code} · Day ${daysBetween(b.stockingDate, new Date()) + 1}` }))}
        />
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-4">Recent receipts</h2>
        {receipts.length === 0 ? (
          <p className="text-sm text-slate-500">No inputs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th><th>Vendor</th><th>Item</th>
                  <th className="text-right">Qty</th><th className="text-right">Total</th>
                  <th>Batch</th><th>Status</th><th>Source</th>
                </tr>
              </thead>
              <tbody>
                {receipts.map(r => (
                  <tr key={r.id}>
                    <td>{new Date(r.deliveryDate).toLocaleDateString('en-GB')}</td>
                    <td>{r.vendor.name}</td>
                    <td>{r.itemType} — {r.itemName}</td>
                    <td className="text-right">{r.quantity} {r.unit}</td>
                    <td className="text-right">₦{r.totalAmount.toLocaleString()}</td>
                    <td>{r.batch ? r.batch.pond.code : '—'}</td>
                    <td>
                      <span className={`badge ${r.paymentStatus === 'PAID' ? 'badge-success' : r.paymentStatus === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>
                        {r.paymentStatus.toLowerCase()}
                      </span>
                    </td>
                    <td>{r.isBackfill ? <span className="badge-info">backfill</span> : 'live'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
PG_IN

# ============================================================
# sales page
# ============================================================
cat > "src/app/(app)/sales/page.tsx" <<'PG_SL'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export default async function SalesPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const sales = await prisma.sale.findMany({
    where: { buyer: { farmId: session.user.farmId } },
    include: { buyer: true, batch: { include: { pond: true } } },
    orderBy: { date: 'desc' },
    take: 100,
  });
  const totalRevenue = sales.reduce((a, s) => a + s.totalAmount, 0);
  const totalCollected = sales.reduce((a, s) => a + s.paidAmount, 0);
  const outstanding = totalRevenue - totalCollected;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">{sales.length} invoice{sales.length !== 1 ? 's' : ''} · ₦{totalRevenue.toLocaleString()} total</p>
        </div>
        <Link href="/sales/new" className="btn">+ New sale</Link>
      </div>

      {sales.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="stat-card">
            <div className="stat-label">Total revenue</div>
            <div className="stat-value">₦{totalRevenue.toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Collected</div>
            <div className="stat-value text-emerald-700">₦{totalCollected.toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Outstanding</div>
            <div className="stat-value text-rose-700">₦{outstanding.toLocaleString()}</div>
          </div>
        </div>
      )}

      {sales.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="empty-state">
            <div className="empty-state-icon mx-auto">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
            </div>
            <div className="empty-state-title">No sales recorded</div>
            <div className="empty-state-desc mx-auto">Record your first sale from a harvested batch.</div>
            <Link href="/sales/new" className="btn mt-4">New sale</Link>
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="data-table">
            <thead><tr><th>Invoice</th><th>Date</th><th>Buyer</th><th>Pond</th><th className="text-right">Total</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
            <tbody>
              {sales.map(s => (
                <tr key={s.id}>
                  <td><Link href={`/sales/${s.id}`} className="font-medium text-teal-700 hover:underline">{s.invoiceNo}</Link></td>
                  <td>{new Date(s.date).toLocaleDateString('en-GB')}</td>
                  <td>{s.buyer.name}</td>
                  <td>{s.batch.pond.code}</td>
                  <td className="text-right font-medium">₦{s.totalAmount.toLocaleString()}</td>
                  <td className="text-right">₦{s.paidAmount.toLocaleString()}</td>
                  <td>
                    <span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' ? 'badge-danger' : s.status === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>
                      {s.status.toLowerCase()}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
PG_SL

# ============================================================
# sales/new
# ============================================================
cat > "src/app/(app)/sales/new/page.tsx" <<'PG_NEW'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { SaleForm } from '@/app/components/forms/SaleForm';
import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default async function NewSalePage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  const [buyers, batch] = await Promise.all([
    prisma.buyer.findMany({ where: { farmId: session.user.farmId }, orderBy: { name: 'asc' } }),
    prisma.batch.findFirst({
      where: { pond: { site: { farmId: session.user.farmId } }, status: { in: ['HARVESTING', 'ACTIVE'] } },
    }),
  ]);

  if (!batch) {
    return (
      <div className="space-y-4 max-w-2xl animate-fade-in">
        <div className="page-header"><h1 className="page-title">New sale</h1></div>
        <div className="card p-6 text-sm text-slate-600">No active or harvesting batch. Create a batch first.</div>
      </div>
    );
  }

  if (buyers.length === 0) {
    return (
      <div className="space-y-4 max-w-2xl animate-fade-in">
        <div className="page-header"><h1 className="page-title">New sale</h1></div>
        <div className="card p-6 text-sm text-slate-600">
          No buyers exist. Ask the owner to add buyers in <code className="bg-slate-100 px-1 rounded">/admin/buyers</code> first.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <div className="page-header"><h1 className="page-title">New sale</h1></div>
      <SaleForm batchId={batch.id} buyers={buyers.map(b => ({ id: b.id, name: b.name }))} />
    </div>
  );
}
PG_NEW

# ============================================================
# sales/[id] — async params + invoice footer
# ============================================================
cat > "src/app/(app)/sales/[id]/page.tsx" <<'PG_DET'
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { PaymentForm } from '@/app/components/forms/PaymentForm';
import { getActiveNotices } from '@/lib/notices';

export default async function SaleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user) redirect('/login');

  const s = await prisma.sale.findUnique({
    where: { id },
    include: { buyer: true, lines: true, payments: true, batch: { include: { pond: true } } },
  });
  if (!s || s.buyer.farmId !== session.user.farmId) notFound();

  const outstanding = s.totalAmount - s.paidAmount;
  const footers = await getActiveNotices({
    farmId: session.user.farmId,
    type: 'INVOICE_FOOTER',
    roles: ['BUYER', 'OWNER', 'MANAGER'] as any,
  }).catch(() => []);

  return (
    <div className="space-y-6 max-w-2xl animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">{s.invoiceNo}</h1>
          <p className="page-subtitle">{s.buyer.name} · {new Date(s.date).toLocaleDateString('en-GB')}</p>
        </div>
        <span className={`badge ${s.status === 'PAID' ? 'badge-success' : s.status === 'OVERDUE' ? 'badge-danger' : s.status === 'PARTIAL' ? 'badge-warning' : 'badge-neutral'}`}>
          {s.status.toLowerCase()}
        </span>
      </div>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Invoice summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-slate-500 text-xs">Pond</dt><dd className="text-slate-900">{s.batch.pond.code}</dd></div>
          <div><dt className="text-slate-500 text-xs">Total</dt><dd className="text-slate-900 font-semibold">₦{s.totalAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Paid</dt><dd className="text-slate-900">₦{s.paidAmount.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Outstanding</dt><dd className={outstanding > 0.01 ? 'text-rose-700 font-semibold' : 'text-emerald-700 font-semibold'}>₦{outstanding.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Due</dt><dd className="text-slate-900">{new Date(s.dueDate).toLocaleDateString('en-GB')}</dd></div>
        </dl>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Line items</h2>
        <table className="data-table">
          <thead><tr><th>Grade</th><th className="text-right">Weight</th><th className="text-right">₦/kg</th><th className="text-right">Total</th></tr></thead>
          <tbody>
            {s.lines.map(l => (
              <tr key={l.id}>
                <td>{l.gradeCode}</td>
                <td className="text-right">{l.weightKg} kg</td>
                <td className="text-right">₦{l.unitPrice.toLocaleString()}</td>
                <td className="text-right font-medium">₦{l.lineTotal.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Payments</h2>
        {s.payments.length === 0 ? (
          <p className="text-sm text-slate-500">None yet.</p>
        ) : (
          <table className="data-table">
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {s.payments.map(p => (
                <tr key={p.id}>
                  <td>{new Date(p.date).toLocaleDateString('en-GB')}</td>
                  <td>{p.method}</td>
                  <td>{p.reference ?? '—'}</td>
                  <td className="text-right font-medium">₦{p.amount.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {outstanding > 0.01 && (
        <section>
          <h2 className="font-semibold text-slate-900 mb-3">Record payment</h2>
          <PaymentForm saleId={s.id} outstanding={outstanding} />
        </section>
      )}

      {footers.length > 0 && (
        <section className="card p-5 text-xs text-slate-600">
          {footers.map(f => <p key={f.id} className="whitespace-pre-wrap">{f.body}</p>)}
        </section>
      )}
    </div>
  );
}
PG_DET

echo ""
echo "════════════════════════════════════════════"
echo "✓ Part 3b complete — 13 files"
echo "════════════════════════════════════════════"
echo ""
echo "Verify:"
echo "  npm run typecheck    # must be silent"
echo "  npm run dev"
echo ""
echo "The app should now be fully functional."