'use client';
import { confirmAction, promptText, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { createPond, deletePond, setPondRate, forceEndResting } from '@/app/actions/admin-farms';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { pondDisplayStatus, POND_DISPLAY_LABEL } from '@/lib/pond-status';
import { DatePicker } from '@/app/components/ui/DatePicker';

export function PondsClient({ sites, currentSiteId }: { sites: any[], currentSiteId?: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ siteId: sites[0]?.id ?? '', code: '', lengthFt: '', widthFt: '', depthFt: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [editingRate, setEditingRate] = useState<{ pondId: string, type: 'RENT'|'POWER', currentRate?: number } | null>(null);
  const [rateAmount, setRateAmount] = useState('');
  const [rateDate, setRateDate] = useState(new Date().toISOString().slice(0,10));

  // Filter sites based on URL param
  const displaySites = currentSiteId ? sites.filter(s => s.id === currentSiteId) : sites;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createPond({
      siteId: form.siteId, code: form.code, lengthFt: Number(form.lengthFt), widthFt: Number(form.widthFt), depthFt: Number(form.depthFt)
    });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ ...form, code: '', lengthFt: '', widthFt: '', depthFt: '' }); router.refresh(); }
  }

  async function handleSaveRate(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRate || !rateAmount) return;
    setBusy(true);
    const res = await setPondRate({ pondId: editingRate.pondId, type: editingRate.type, amount: Number(rateAmount), effectiveFrom: rateDate });
    setBusy(false);
    if (res.ok) { setEditingRate(null); setRateAmount(''); router.refresh(); } 
    else notify(res.message);
  }

  async function handleForceActive(pondId: string) {
    const reason = await promptText('Reason for ending the resting period early', { title: 'Override resting period', multiline: true });
    if (!reason) return;
    const res = await forceEndResting(pondId, reason);
    if (res.ok) router.refresh(); else notify(res.message);
  }

  return (
    <div className="space-y-8">
      {/* Site Filter */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-xl shadow-sm border border-slate-200">
        <div>
          <label className="text-sm font-semibold text-slate-900">Filter by Site</label>
          <p className="text-xs text-slate-500">View ponds across the farm or filter by location</p>
        </div>
        <select 
          value={currentSiteId || ''} 
          onChange={(e) => {
            const val = e.target.value;
            router.push(val ? `/ponds?siteId=${val}` : '/ponds');
          }}
          className="input max-w-xs"
        >
          <option value="">All Sites</option>
          {sites.map(s => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
        </select>
      </div>

      {/* Add New Pond Form */}
      <details className="card p-5 group [&_summary::-webkit-details-marker]:hidden">
        <summary className="flex cursor-pointer items-center justify-between font-semibold text-slate-900">
          <span>Add New Pond</span>
          <span className="transition group-open:rotate-180">
            <svg fill="none" height="24" shapeRendering="geometricPrecision" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" viewBox="0 0 24 24" width="24"><path d="M6 9l6 6 6-6"></path></svg>
          </span>
        </summary>
        <form onSubmit={handleSubmit} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <select value={form.siteId} onChange={e => setForm({...form, siteId: e.target.value})} className="input">
              {sites.map(s => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
            </select>
            <input required placeholder="Pond Code (e.g. P2)" value={form.code} onChange={e => setForm({...form, code: e.target.value})} className="input uppercase" />
            <input required type="number" placeholder="Length (ft)" value={form.lengthFt} onChange={e => setForm({...form, lengthFt: e.target.value})} className="input" />
            <input required type="number" placeholder="Width (ft)" value={form.widthFt} onChange={e => setForm({...form, widthFt: e.target.value})} className="input" />
            <input required type="number" step="0.1" placeholder="Depth (ft)" value={form.depthFt} onChange={e => setForm({...form, depthFt: e.target.value})} className="input" />
          </div>
          <div className="flex items-center gap-4">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Pond'}</button>
            {msg && <p className="text-sm text-rose-600">{msg}</p>}
          </div>
        </form>
      </details>

      {/* Sites and Grids */}
      {displaySites.map(site => (
        <div key={site.id} className="space-y-4">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-bold text-slate-900">{site.name}</h2>
            <span className="bg-slate-100 text-slate-600 text-xs px-2 py-1 rounded-md font-medium uppercase tracking-wider">{site.code}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {site.ponds.map((p: any) => {
              const activeBatch = p.batches[0];
              const isActive = !!activeBatch;
              const display = pondDisplayStatus({ status: p.status, restingUntil: p.restingUntil ? new Date(p.restingUntil) : null }, p.batches.length);
              const isResting = display === 'RESTING';
              
              const rentRate = p.rates.find((r: any) => r.type === 'RENT');
              const powerRate = p.rates.find((r: any) => r.type === 'POWER');

              let dayNum = 0;
              let targetDays = activeBatch?.targetCycleDays || 133;
              let progressPct = 0;
              if (activeBatch && activeBatch.stockingDate) {
                const start = new Date(activeBatch.stockingDate).getTime();
                const now = new Date().getTime();
                dayNum = Math.max(1, Math.floor((now - start) / (1000 * 60 * 60 * 24)) + 1);
                progressPct = Math.min(100, (dayNum / targetDays) * 100);
              }

              let borderColor = 'bg-slate-300';
              if (isActive) borderColor = 'bg-emerald-500';
              else if (isResting) borderColor = 'bg-sky-500';

              return (
                <div key={p.id} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col transition-all hover:shadow-md">
                  <div className={`h-1.5 w-full ${borderColor}`}></div>
                  
                  <div className="p-5 flex-1 flex flex-col">
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <h3 className="text-xl font-bold text-slate-900">{p.code}</h3>
                        <p className="text-xs text-slate-500">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        isActive ? 'bg-emerald-100 text-emerald-800' : 
                        isResting ? 'bg-sky-100 text-sky-800' : 
                        'bg-slate-100 text-slate-600'
                      }`}>
                        {POND_DISPLAY_LABEL[display]}
                      </span>
                    </div>

                    <div className="mt-4 mb-5 flex-1">
                      {activeBatch ? (
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm">
                            <span className="text-slate-500">Cohort</span>
                            <span className="font-semibold text-slate-900">{activeBatch.cohortCode || 'Active'}</span>
                          </div>
                          <div>
                            <div className="flex justify-between text-xs text-slate-500 mb-1">
                              <span>Day {dayNum}</span>
                              <span>{targetDays} days</span>
                            </div>
                            <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                              <div className="bg-emerald-500 h-2 rounded-full" style={{ width: `${progressPct}%` }}></div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="h-full flex items-center justify-center text-sm text-slate-500 italic py-2">
                          {isResting ? 'Pond is resting' : 'Pond is empty'}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs border-t border-slate-100 pt-4 mb-4">
                      <div>
                        <span className="text-slate-500 block mb-0.5">Rent</span>
                        <span className="font-medium text-slate-900">{rentRate ? `₦${rentRate.amount.toLocaleString()}` : '—'}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block mb-0.5">Power</span>
                        <span className="font-medium text-slate-900">{powerRate ? `₦${powerRate.amount.toLocaleString()}` : '—'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-50 border-t border-slate-200 p-3 flex flex-wrap gap-2">
                    {activeBatch ? (
                      <>
                        
<button onClick={() => router.push(`/batches/${activeBatch.id}/log`)} className="flex-1 bg-white border border-slate-300 text-slate-700 px-3 py-1.5 rounded-md text-xs font-medium hover:bg-slate-100 shadow-sm text-center">Log Feed</button>                        <button onClick={() => router.push(`/batches/${activeBatch.id}`)} className="flex-1 bg-white border border-slate-300 text-slate-700 px-3 py-1.5 rounded-md text-xs font-medium hover:bg-slate-100 shadow-sm text-center">Weigh</button>
                      </>
                    ) : (
                      <button onClick={() => router.push(`/batches/new?pondId=${p.id}`)} className="flex-1 bg-teal-600 text-white px-3 py-1.5 rounded-md text-xs font-medium hover:bg-teal-700 shadow-sm text-center">Stock Pond</button>
                    )}
                    
                    {/* SPLIT RENT AND POWER BUTTONS */}
                    <button onClick={() => { setEditingRate({ pondId: p.id, type: 'RENT' }); setRateAmount(rentRate?.amount || ''); }} className="bg-white border border-slate-300 text-slate-700 px-3 py-1.5 rounded-md text-xs font-medium hover:bg-slate-100 shadow-sm" title="Edit Rent">Rent</button>
                    <button onClick={() => { setEditingRate({ pondId: p.id, type: 'POWER' }); setRateAmount(powerRate?.amount || ''); }} className="bg-white border border-slate-300 text-slate-700 px-3 py-1.5 rounded-md text-xs font-medium hover:bg-slate-100 shadow-sm" title="Edit Power">Power</button>
                    
                    {isResting && <button onClick={() => handleForceActive(p.id)} className="bg-amber-100 text-amber-800 px-3 py-1.5 rounded-md text-xs font-medium hover:bg-amber-200 shadow-sm" title="Force Active">Override</button>}
                    
                    {!isActive && !isResting && (
                      <button onClick={async () => { if(await confirmAction('Delete this pond?', { title: 'Delete pond', confirmLabel: 'Delete', danger: true })) { await deletePond(p.id); router.refresh(); } }} className="bg-rose-50 text-rose-600 px-3 py-1.5 rounded-md text-xs font-medium hover:bg-rose-100 shadow-sm border border-rose-200" title="Delete">Delete</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <Dialog isOpen={!!editingRate} onClose={() => setEditingRate(null)} title={`Set ${editingRate?.type} Rate`}>
        <form onSubmit={handleSaveRate} className="space-y-4">
          <div><label className="label">Amount (₦)</label><input required type="number" value={rateAmount} onChange={e => setRateAmount(e.target.value)} className="input" placeholder="e.g. 50000" /></div>
          <div><label className="label">Effective From</label><DatePicker value={rateDate} className="input" required onChange={(v) => setRateDate(v)} /></div>
          <button type="submit" disabled={busy} className="btn w-full">{busy ? 'Saving…' : 'Save Rate'}</button>
        </form>
      </Dialog>
    </div>
  );
}
