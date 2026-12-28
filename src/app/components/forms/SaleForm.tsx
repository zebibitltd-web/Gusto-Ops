'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { DatePicker } from '@/app/components/ui/DatePicker';
import { todayLagos } from '@/lib/utils/date-input';

interface Line { gradeCode: string; weightKg: number; unitPrice: number; }
interface Buyer { id: string; name: string; creditLimit?: number; }
interface BatchOpt { id: string; label: string; stage?: string; lastWeightG?: number | null; }
interface SiteOpt { id: string; name: string; }

export function SaleForm({ batches, buyers, sites, canOverride = false, juvenilePriceHint = null }: { batches: BatchOpt[], buyers: Buyer[], sites: SiteOpt[], canOverride?: boolean, juvenilePriceHint?: number | null }) {
  const { submit, online, pending } = useOnlineMutation<{ id: string; invoiceNo: string }>('/api/sales');
  
  const [form, setForm] = useState({ 
    saleType: 'OWN_FARM' as 'OWN_FARM' | 'AGGREGATED' | 'BROKERED',
    // Pre-select only when there is no choice to make; otherwise the person must pick (a wrong default sells from the wrong pond).
    batchId: batches.length === 1 ? batches[0].id : '',
    referralSiteId: sites[0]?.id ?? '',
    brokerageFee: '',
    buyerId: buyers.length === 1 ? buyers[0].id : '',
    date: todayLagos(), 
    paymentTermsDays: '0' as string,
  });
  
  const [lines, setLines] = useState<Line[]>([{ gradeCode: '0.8-1.0', weightKg: 0, unitPrice: 0 }]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set when the server asks for confirmation (possible duplicate) or a manager override (selling beyond the harvest).
  const [needs, setNeeds] = useState<{ code: 'DUPLICATE' | 'OVERSELL' | 'OVERCOUNT' | 'WEIGHT_CHECK'; message: string } | null>(null);
  // Pond-side sale: fish sold straight from the pond, recorded together with a partial harvest of the same weight.
  const [pondSide, setPondSide] = useState(false);
  const [fishCount, setFishCount] = useState('');
  const [reason, setReason] = useState('');
  const [okWeight, setOkWeight] = useState(false);
  // Juveniles sold by the fish from a nursery batch (managers and owners).
  const [byCount, setByCount] = useState(false);
  const [juv, setJuv] = useState({ fishCount: '', avgWeightG: '', pricePerFish: '' });

  const updateLine = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));
  const juvTotal = Math.round(Number(juv.fishCount) * Number(juv.pricePerFish) * 100) / 100;
  const total = byCount ? (juvTotal > 0 ? juvTotal : 0) : lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);

  const isOwnFarm = form.saleType === 'OWN_FARM';
  const isBrokered = form.saleType === 'BROKERED';
  const chosen = batches.find(b => b.id === form.batchId);
  const canSellJuveniles = isOwnFarm && canOverride && chosen?.stage === 'NURSERY';
  const juvenileMode = byCount && canSellJuveniles;

  async function onSubmit(e: React.FormEvent, confirm?: { duplicate?: boolean; oversell?: boolean; weight?: boolean }) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setMsg(null);
    const weightOk = okWeight || !!confirm?.weight;
    if (weightOk) setOkWeight(true);

    // Validation
    if (isOwnFarm && !form.batchId) {
      setMsg('Select a batch.');
      setBusy(false);
      return;
    }

    if (juvenileMode && !(Number(juv.fishCount) > 0 && Number(juv.avgWeightG) > 0 && Number(juv.pricePerFish) > 0)) {
      setMsg('Enter the number of fish, their average weight in grams and the price per fish.');
      setBusy(false);
      return;
    }

    const res = await submit({ 
      ...form,
      paymentTermsDays: Math.max(0, Math.floor(Number(form.paymentTermsDays))),
      batchId: isOwnFarm ? form.batchId : undefined,
      referralSiteId: !isOwnFarm ? form.referralSiteId : undefined,
      brokerageFee: isBrokered ? Number(form.brokerageFee) : undefined,
      lines: juvenileMode ? [] : lines.filter(l => l.weightKg > 0),
      juvenile: juvenileMode ? { fishCount: Math.floor(Number(juv.fishCount)), avgWeightG: Number(juv.avgWeightG), pricePerFish: Number(juv.pricePerFish) } : undefined,
      confirmDuplicate: confirm?.duplicate ? true : undefined,
      confirmWeight: weightOk ? true : undefined,
      pondSide: isOwnFarm && !juvenileMode && pondSide ? { fishCount: Number(fishCount) > 0 ? Math.floor(Number(fishCount)) : undefined } : undefined,
      oversellReason: confirm?.oversell ? reason.trim() : undefined,
    });
    setBusy(false);
    if (res.code === 'DUPLICATE' || res.code === 'OVERSELL' || res.code === 'OVERCOUNT' || res.code === 'WEIGHT_CHECK') {
      setNeeds({ code: res.code, message: res.error ?? '' });
      return;
    }
    setNeeds(null);
    if (!res.error) setOkWeight(false);
    setMsg(res.queued ? `Queued offline (${pending + 1})` : res.error ? `Error: ${res.error}` : `Sale ${res.data?.invoiceNo} created`);
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-4">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — queued'}</div>
      
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* SALE TYPE SELECTOR */}
        <div className="sm:col-span-2">
          <label className="label">Sale Type</label>
          <select 
            value={form.saleType} 
            onChange={e => setForm({ ...form, saleType: e.target.value as any })} 
            className="input font-medium text-teal-800 bg-teal-50/50"
          >
            <option value="OWN_FARM">Own Farm (Selling our own harvested fish)</option>
            <option value="AGGREGATED">Aggregated (Buying from others & reselling)</option>
            <option value="BROKERED">Brokered (Taking a commission/fee)</option>
          </select>
        </div>

        {/* CONDITIONAL BATCH OR REFERRAL SITE */}
        {isOwnFarm ? (
          <div>
            <label className="label">Batch</label>
            <select value={form.batchId} onChange={e => { setForm({ ...form, batchId: e.target.value }); setByCount(false); setNeeds(null); }} className="input" required>
              <option value="">Select batch…</option>
              {batches.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          </div>
        ) : (
          <div>
            <label className="label">Referral Site</label>
            <select value={form.referralSiteId} onChange={e => setForm({ ...form, referralSiteId: e.target.value })} className="input" required>
              {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}

        <div>
          <label className="label">Buyer</label>
          <select value={form.buyerId} onChange={e => setForm({ ...form, buyerId: e.target.value })} className="input" required>
            <option value="">Select buyer…</option>
            {buyers.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>

        <div><label className="label">Date</label><DatePicker value={form.date} className="input" required onChange={(v) => setForm({ ...form, date: v })} /></div>
        {Number(form.paymentTermsDays) > 0 && (buyers.find(b => b.id === form.buyerId)?.creditLimit ?? 0) <= 0 && (
          <p className="sm:col-span-2 text-xs text-amber-700">This buyer has no credit limit set, so credit sales to them are not capped. Set one on the Buyers page.</p>
        )}
        <div><label className="label">Terms (days, 0 = cash)</label><input type="number" min={0} step={1} value={form.paymentTermsDays} onChange={e => setForm({ ...form, paymentTermsDays: e.target.value })} className="input" required /></div>
        
        {/* BROKERAGE FEE FIELD */}
        {isBrokered && (
          <div className="sm:col-span-2 rounded-xl bg-purple-50 border border-purple-200 p-4">
            <label className="label text-purple-900">Brokerage Fee (₦) *</label>
            <input required type="number" placeholder="Enter your commission" value={form.brokerageFee} onChange={e => setForm({ ...form, brokerageFee: e.target.value })} className="input border-purple-300 focus:border-purple-500 focus:ring-purple-500/20" />
            <p className="text-xs text-purple-700 mt-2">Your share. The remainder is owed to the farmer.</p>
          </div>
        )}
      </div>

      {canSellJuveniles && (
        <label className="flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/50 p-4 text-sm text-slate-800 cursor-pointer">
          <input type="checkbox" checked={byCount} onChange={e => { setByCount(e.target.checked); setNeeds(null); }} className="mt-1" />
          <span><strong>Sell juveniles by count</strong> (priced per fish, not per kg). Records the sale and takes exactly those fish out of the pond.</span>
        </label>
      )}

      {juvenileMode ? (
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div><label className="label">Fish sold (count)</label><input type="number" min={1} step={1} inputMode="numeric" value={juv.fishCount} onChange={e => setJuv({ ...juv, fishCount: e.target.value })} className="input" /></div>
            <div><label className="label">Average weight (g)</label><input type="number" min={0.1} step="0.1" inputMode="decimal" value={juv.avgWeightG} onChange={e => setJuv({ ...juv, avgWeightG: e.target.value })} className="input" placeholder={chosen?.lastWeightG ? `Last weigh-in ${Math.round(chosen.lastWeightG)} g` : 'grams'} /></div>
            <div><label className="label">Price per fish (₦)</label><input type="number" min={0} step="0.5" inputMode="decimal" value={juv.pricePerFish} onChange={e => setJuv({ ...juv, pricePerFish: e.target.value })} className="input" placeholder={juvenilePriceHint ? `Benchmark ₦${juvenilePriceHint}` : '₦'} /></div>
          </div>
          <p className="text-xs text-slate-500">Weigh a sample of the fish being sold and enter their average. Sold juveniles are removed from the pond&apos;s headcount, and the batch is due a re-weigh within 2 days.</p>
          <div className="text-right"><p className="text-sm font-medium text-slate-900">Invoice Total: <strong className="text-lg text-teal-700">₦{total.toLocaleString('en-US')}</strong></p></div>
        </div>
      ) : (
      <>
      <div className="border-t border-slate-100 pt-4">
        <div className="flex justify-between items-center mb-3">
          <span className="text-sm font-semibold text-slate-900">Grade lines</span>
          <button type="button" onClick={() => setLines(ls => [...ls, { gradeCode: '', weightKg: 0, unitPrice: 0 }])} className="btn-sm">+ Add</button>
        </div>
        
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-2 md:grid-cols-3 gap-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
              <div>
                <label className="label text-xs">Grade</label>
                <input placeholder="Grade" value={l.gradeCode} onChange={e => updateLine(i, { gradeCode: e.target.value })} className="input" />
              </div>
              <div>
                <label className="label text-xs">Weight (kg)</label>
                <input type="number" step="0.1" placeholder="kg" value={l.weightKg || ''} onChange={e => updateLine(i, { weightKg: Number(e.target.value) })} className="input" />
              </div>
              <div className="col-span-2 md:col-span-1">
                <label className="label text-xs">Price (₦/kg)</label>
                <input type="number" placeholder="₦" value={l.unitPrice || ''} onChange={e => updateLine(i, { unitPrice: Number(e.target.value) })} className="input" />
              </div>
            </div>
          ))}
        </div>
        
        <div className="mt-3 text-right">
          <p className="text-sm font-medium text-slate-900">Invoice Total: <strong className="text-lg text-teal-700">₦{total.toLocaleString('en-US')}</strong></p>
          {isBrokered && Number(form.brokerageFee) > 0 && (
            <p className="text-xs text-purple-700 mt-1">Your Revenue: ₦{Number(form.brokerageFee).toLocaleString('en-US')}</p>
          )}
        </div>
      </div>

      {isOwnFarm && canOverride && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
          <label className="flex items-start gap-2 text-sm text-slate-800 cursor-pointer">
            <input type="checkbox" checked={pondSide} onChange={e => setPondSide(e.target.checked)} className="mt-1" />
            <span><strong>Sold straight from the pond</strong> (partial harvest). Records a partial harvest for exactly the weight below, together with this sale. Use it when the fish were sold before a harvest was entered.</span>
          </label>
          {pondSide && (
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Fish sold (count, optional)</label><input type="number" min={1} value={fishCount} onChange={e => setFishCount(e.target.value)} className="input" placeholder="Leave blank if sold by weight" /></div>
              <div className="text-xs text-slate-600 self-end pb-2">
                {Number(fishCount) > 0 && lines.reduce((a, l) => a + l.weightKg, 0) > 0
                  ? `Average ${Math.round((lines.reduce((a, l) => a + l.weightKg, 0) * 1000) / Number(fishCount))} g per fish`
                  : 'Sold by weight: the fish count is estimated from the average weight'}
              </div>
            </div>
          )}
        </div>
      )}

      </>
      )}

      {needs && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-3" role="alert">
          <p className="text-sm text-amber-900">{needs.message}</p>
          {needs.code === 'OVERCOUNT' && (
            <button type="button" className="btn-secondary w-full" disabled={busy} onClick={e => onSubmit(e as any, { duplicate: true })}>
              The fish count is right. Record anyway
            </button>
          )}
          {needs.code === 'WEIGHT_CHECK' && (
            <button type="button" className="btn-secondary w-full" disabled={busy} onClick={e => onSubmit(e as any, { weight: true })}>
              The count and weight are right. Record anyway
            </button>
          )}
          {needs.code === 'DUPLICATE' && (
            <button type="button" className="btn-secondary w-full" disabled={busy} onClick={e => onSubmit(e as any, { duplicate: true })}>
              Yes, this is a different sale. Record it
            </button>
          )}
          {needs.code === 'OVERSELL' && (canOverride ? (
            <div className="space-y-2">
              <p className="text-xs text-amber-800">Or tick “Sold straight from the pond” to record the harvest with this sale.</p>
              <label className="label">Reason for selling more than the recorded harvest</label>
              <input value={reason} onChange={e => setReason(e.target.value)} className="input" placeholder="e.g. pond-side sale, harvest not yet entered" />
              <button type="button" className="btn-secondary w-full" disabled={busy || reason.trim().length < 5} onClick={e => onSubmit(e as any, { oversell: true, duplicate: true })}>
                Record anyway (manager override, logged)
              </button>
            </div>
          ) : (
            <p className="text-xs text-amber-800">Ask a manager to record the harvest or a pond-side sale.</p>
          ))}
        </div>
      )}

      <button className="btn w-full" disabled={busy}>{busy ? 'Processing…' : 'Create sale'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
