'use client';
import { confirmAction, promptText, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { createSite, createPond, toggleSiteActive, updateSite, deleteSite } from '@/app/actions/admin-farms';
import { useRouter } from 'next/navigation';

export function FarmsClient({ sites }: { sites: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ code: '', name: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createSite(form);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ code: '', name: '', address: '' }); router.refresh(); }
  }

  async function handleEdit(siteId: string, currentCode: string, currentName: string) {
    const newName = await promptText('New site name', { title: 'Edit site', defaultValue: currentName });
    if (!newName) return;
    const newCode = await promptText('New site code', { title: 'Edit site', defaultValue: currentCode });
    if (!newCode) return;
    const res = await updateSite({ siteId, name: newName, code: newCode });
    if (res.ok) router.refresh(); else notify(res.message);
  }

  async function handleDelete(siteId: string) {
    if (!await confirmAction('Delete this site? Only works if it has no ponds or users.', { title: 'Delete site', confirmLabel: 'Delete', danger: true })) return;
    const res = await deleteSite(siteId);
    if (res.ok) router.refresh(); else notify(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New Site</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input required placeholder="Site Code (e.g. MAIN)" value={form.code} onChange={e => setForm({...form, code: e.target.value})} className="input" />
          <input required placeholder="Site Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <input placeholder="Address (optional)" value={form.address} onChange={e => setForm({...form, address: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Site'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      {sites.map(site => (
        <div key={site.id} className="card p-5">
          <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-3">
            <div>
              <h3 className="font-semibold text-slate-900">{site.name} <span className="text-sm font-normal text-slate-500">({site.code})</span></h3>
              <p className="text-xs text-slate-500">Address: {site.address || '—'}</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => handleEdit(site.id, site.code, site.name)} className="btn-sm">Edit</button>
              <button onClick={() => handleDelete(site.id)} className="btn-sm text-rose-600 hover:bg-rose-50">Delete</button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {site.ponds.map((p: any) => (
              <div key={p.id} className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex items-center justify-between">
                <div>
                  <div className="font-medium text-slate-900">{p.code}</div>
                  <div className="text-xs text-slate-500">{p.lengthFt}x{p.widthFt}x{p.depthFt} ft</div>
                </div>
                <span className={`badge ${p.batches?.length > 0 ? 'badge-warning' : 'badge-success'}`}>
                  {p.batches?.length > 0 ? 'Stocked' : 'Empty'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
