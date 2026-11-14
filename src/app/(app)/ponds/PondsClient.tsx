'use client';
import { useState } from 'react';
import { createPond, deletePond } from '@/app/actions/admin-farms';
import { useRouter } from 'next/navigation';

export function PondsClient({ sites }: { sites: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ siteId: sites[0]?.id ?? '', code: '', lengthFt: '', widthFt: '', depthFt: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createPond({
      siteId: form.siteId, code: form.code,
      lengthFt: Number(form.lengthFt), widthFt: Number(form.widthFt), depthFt: Number(form.depthFt)
    });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ ...form, code: '', lengthFt: '', widthFt: '', depthFt: '' }); router.refresh(); }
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
            {site.ponds.map((p: any) => (
              <div key={p.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-900">{p.code}</div>
                  <div className="text-xs text-slate-500">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</div>
                  {p.batches.length === 0 && <button onClick={() => deletePond(p.id)} className="text-xs text-rose-500 hover:underline mt-1">Delete</button>}
                </div>
                <span className={`badge ${p.batches.length > 0 ? 'badge-warning' : 'badge-success'}`}>
                  {p.batches.length > 0 ? 'Stocked' : 'Empty'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
