'use client';
import { useState } from 'react';
import { createPond, deletePond, setPondRate, forceEndResting } from '@/app/actions/admin-farms';
import { useRouter } from 'next/navigation';

export function PondsClient({ sites }: { sites: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ siteId: sites[0]?.id ?? '', code: '', lengthFt: '', widthFt: '', depthFt: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  // State for inline rate editing
  const [editingRate, setEditingRate] = useState<{ pondId: string, type: 'RENT'|'POWER' } | null>(null);
  const [rateAmount, setRateAmount] = useState('');
  const [rateDate, setRateDate] = useState(new Date().toISOString().slice(0,10));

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
        <div key={site.id} className="card p-5">
          <h3 className="font-semibold text-slate-900 mb-3">{site.name} ({site.code})</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {site.ponds.map((p: any) => {
              const rentRate = p.rates.find((r: any) => r.type === 'RENT');
              const powerRate = p.rates.find((r: any) => r.type === 'POWER');
              
              // Are we currently editing a rate for this specific pond?
              const isEditing = editingRate?.pondId === p.id;

              return (
                <div key={p.id} className="border border-slate-200 rounded-lg p-4 bg-slate-50 flex flex-col justify-between">
                  <div className="flex justify-between items-start mb-2">
                    <div className="font-bold text-slate-900">{p.code}</div>
                    <span className={`badge ${p.batches.length > 0 ? 'badge-warning' : p.status === 'RESTING' ? 'badge-info' : 'badge-success'}`}>
                      {p.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mb-3">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</div>
                  
                  <div className="text-xs space-y-1 mb-3 bg-white p-2 rounded border border-slate-100">
                    <div className="flex justify-between"><span>Rent:</span> <strong>{rentRate ? `₦${rentRate.amount.toLocaleString()}` : 'Not Set'}</strong></div>
                    <div className="flex justify-between"><span>Power:</span> <strong>{powerRate ? `₦${powerRate.amount.toLocaleString()}` : 'Not Set'}</strong></div>
                  </div>

                  {/* INLINE RATE FORM */}
                  {isEditing ? (
                    <form onSubmit={handleSaveRate} className="bg-white p-3 rounded border border-teal-200 mb-2 space-y-2">
                      {/* FIX: Added ? to editingRate */}
                      <div className="text-xs font-semibold text-teal-800 mb-1">Set {editingRate?.type} Rate</div>
                      <input required type="number" placeholder="Amount (₦)" value={rateAmount} onChange={e => setRateAmount(e.target.value)} className="input py-1 text-sm" />
                      <input required type="date" value={rateDate} onChange={e => setRateDate(e.target.value)} className="input py-1 text-sm" />
                      <div className="flex gap-2">
                        <button type="submit" disabled={busy} className="btn-sm flex-1">Save</button>
                        <button type="button" onClick={() => setEditingRate(null)} className="btn-sm bg-slate-200 flex-1">Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-2 mt-auto">
                      <button onClick={() => { setEditingRate({ pondId: p.id, type: 'RENT' }); setRateAmount(rentRate?.amount || ''); }} className="text-xs text-sky-600 hover:underline">Set Rent</button>
                      <button onClick={() => { setEditingRate({ pondId: p.id, type: 'POWER' }); setRateAmount(powerRate?.amount || ''); }} className="text-xs text-sky-600 hover:underline">Set Power</button>
                      {p.status === 'RESTING' && <button onClick={() => handleForceActive(p.id)} className="text-xs text-amber-600 hover:underline">Force Active</button>}
                      {p.batches.length === 0 && p.status !== 'RESTING' && <button onClick={async () => { if(confirm('Delete?')) { await deletePond(p.id); router.refresh(); } }} className="text-xs text-rose-600 hover:underline">Delete</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
