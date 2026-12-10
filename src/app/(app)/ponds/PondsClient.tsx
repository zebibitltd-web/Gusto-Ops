'use client';
import { useState } from 'react';
import { createPond, deletePond, setPondRate, forceEndResting } from '@/app/actions/admin-farms';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';

export function PondsClient({ sites }: { sites: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ siteId: sites[0]?.id ?? '', code: '', lengthFt: '', widthFt: '', depthFt: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [editingRate, setEditingRate] = useState<{ pondId: string, type: 'RENT'|'POWER', currentRate?: number } | null>(null);
  const [rateAmount, setRateAmount] = useState('');
  const [rateDate, setRateDate] = useState(new Date().toISOString().slice(0,10));

  const [expandedPond, setExpandedPond] = useState<string | null>(null);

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
    else alert(res.message);
  }

  async function handleForceActive(pondId: string) {
    const reason = prompt('Enter reason for overriding resting period:');
    if (!reason) return;
    const res = await forceEndResting(pondId, reason);
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New Pond</h2>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <select value={form.siteId} onChange={e => setForm({...form, siteId: e.target.value})} className="input">
            {sites.map(s => <option key={s.id} value={s.id}>{s.code} - {s.name}</option>)}
          </select>
          <input required placeholder="Pond Code (e.g. P2)" value={form.code} onChange={e => setForm({...form, code: e.target.value})} className="input uppercase" />
          <input required type="number" placeholder="Length (ft)" value={form.lengthFt} onChange={e => setForm({...form, lengthFt: e.target.value})} className="input" />
          <input required type="number" placeholder="Width (ft)" value={form.widthFt} onChange={e => setForm({...form, widthFt: e.target.value})} className="input" />
          <input required type="number" step="0.1" placeholder="Depth (ft)" value={form.depthFt} onChange={e => setForm({...form, depthFt: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Pond'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      {sites.map(site => (
        <div key={site.id} className="card overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200">
            <h3 className="font-semibold text-slate-900">{site.name} ({site.code})</h3>
          </div>
          
          {/* DESKTOP TABLE */}
          <div className="hidden md:block overflow-x-auto">
            <div className="overflow-x-auto w-full"><table className="data-table">
              <thead>
                <tr>
                  <th>Pond</th><th>Size</th><th>Status</th><th>Current Batch</th>
                  <th className="text-right">Rent</th><th className="text-right">Power</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {site.ponds.map((p: any) => {
                  const rentRate = p.rates.find((r: any) => r.type === 'RENT');
                  const powerRate = p.rates.find((r: any) => r.type === 'POWER');
                  return (
                    <tr key={p.id}>
                      <td className="font-bold">{p.code}</td>
                      <td className="text-xs">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</td>
                      <td><span className={`badge ${p.batches.length > 0 ? 'badge-warning' : p.status === 'RESTING' ? 'badge-info' : 'badge-success'}`}>{p.status}</span></td>
                      <td>{p.batches[0] ? <span className="text-xs font-medium">{p.batches[0].cohortCode || 'Active'}</span> : '—'}</td>
                      <td className="text-right">{rentRate ? `₦${rentRate.amount.toLocaleString()}` : '—'}</td>
                      <td className="text-right">{powerRate ? `₦${powerRate.amount.toLocaleString()}` : '—'}</td>
                      <td className="text-right space-x-2">
                        <button onClick={() => { setEditingRate({ pondId: p.id, type: 'RENT', currentRate: rentRate?.amount }); setRateAmount(rentRate?.amount || ''); }} className="text-xs text-sky-600 hover:underline">Set Rent</button>
                        <button onClick={() => { setEditingRate({ pondId: p.id, type: 'POWER', currentRate: powerRate?.amount }); setRateAmount(powerRate?.amount || ''); }} className="text-xs text-sky-600 hover:underline">Set Power</button>
                        {p.status === 'RESTING' && <button onClick={() => handleForceActive(p.id)} className="text-xs text-amber-600 hover:underline">Force Active</button>}
                        {p.batches.length === 0 && p.status !== 'RESTING' && <button onClick={async () => { if(confirm('Delete?')) { await deletePond(p.id); router.refresh(); } }} className="text-xs text-rose-600 hover:underline">Delete</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          </div>

          {/* MOBILE LIST */}
          <div className="md:hidden divide-y divide-slate-100">
            {site.ponds.map((p: any) => {
              const rentRate = p.rates.find((r: any) => r.type === 'RENT');
              const powerRate = p.rates.find((r: any) => r.type === 'POWER');
              const isExpanded = expandedPond === p.id;
              return (
                <div key={p.id} className="bg-white">
                  <div className="p-4 flex items-center justify-between cursor-pointer" onClick={() => setExpandedPond(isExpanded ? null : p.id)}>
                    <div>
                      <div className="font-bold text-slate-900">{p.code}</div>
                      <div className="text-xs text-slate-500">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`badge ${p.batches.length > 0 ? 'badge-warning' : p.status === 'RESTING' ? 'badge-info' : 'badge-success'}`}>{p.status}</span>
                      <svg className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-3 bg-slate-50 border-t border-slate-100 pt-3">
                      <div className="flex justify-between text-xs text-slate-600"><span>Current Cohort:</span> <strong>{p.batches[0]?.cohortCode || 'Empty'}</strong></div>
                      <div className="flex justify-between text-xs text-slate-600"><span>Rent:</span> <strong>{rentRate ? `₦${rentRate.amount.toLocaleString()}` : 'Not Set'}</strong></div>
                      <div className="flex justify-between text-xs text-slate-600"><span>Power:</span> <strong>{powerRate ? `₦${powerRate.amount.toLocaleString()}` : 'Not Set'}</strong></div>
                      <div className="flex gap-3 pt-2 border-t border-slate-200">
                        <button onClick={() => { setEditingRate({ pondId: p.id, type: 'RENT' }); setRateAmount(rentRate?.amount || ''); }} className="text-xs text-sky-600 font-medium">Set Rent</button>
                        <button onClick={() => { setEditingRate({ pondId: p.id, type: 'POWER' }); setRateAmount(powerRate?.amount || ''); }} className="text-xs text-sky-600 font-medium">Set Power</button>
                        {p.status === 'RESTING' && <button onClick={() => handleForceActive(p.id)} className="text-xs text-amber-600 font-medium">Force Active</button>}
                        {p.batches.length === 0 && p.status !== 'RESTING' && <button onClick={async () => { if(confirm('Delete?')) { await deletePond(p.id); router.refresh(); } }} className="text-xs text-rose-600 font-medium">Delete</button>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <Dialog isOpen={!!editingRate} onClose={() => setEditingRate(null)} title={`Set ${editingRate?.type} Rate`}>
        <form onSubmit={handleSaveRate} className="space-y-4">
          <div><label className="label">Amount (₦)</label><input required type="number" value={rateAmount} onChange={e => setRateAmount(e.target.value)} className="input" placeholder="e.g. 50000" /></div>
          <div><label className="label">Effective From</label><input required type="date" value={rateDate} onChange={e => setRateDate(e.target.value)} className="input" /></div>
          <button type="submit" disabled={busy} className="btn w-full">{busy ? 'Saving…' : 'Save Rate'}</button>
        </form>
      </Dialog>
    </div>
  );
}
