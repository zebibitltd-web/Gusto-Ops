'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createVendor, toggleVendorActive } from '@/app/actions/admin-vendors';

interface VendorRow {
  id: string; name: string; type: string; phone: string | null;
  email: string | null; address: string | null; active: boolean;
}

const TYPES = ['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER'] as const;

export function VendorsClient({ vendors }: { vendors: VendorRow[] }) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(vendors.length === 0);
  const [form, setForm] = useState({
    name: '', type: 'FEED_SUPPLIER' as typeof TYPES[number],
    phone: '', email: '', address: '', notes: '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createVendor({
      name: form.name, type: form.type,
      phone: form.phone || undefined, email: form.email || undefined,
      address: form.address || undefined, notes: form.notes || undefined,
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Vendor created.');
    setForm({ ...form, name: '', phone: '', email: '', address: '', notes: '' });
    router.refresh();
  }

  async function toggle(id: string, active: boolean) {
    await toggleVendorActive({ vendorId: id, active });
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">{msg}</div>
      )}

      {showForm ? (
        <form onSubmit={save} className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Add vendor</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Name</label>
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="input" required maxLength={120} />
            </div>
            <div><label className="label">Type</label>
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as any })} className="input">
                {TYPES.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
            <div><label className="label">Phone</label>
              <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="input" maxLength={30} placeholder="+234..." />
            </div>
            <div><label className="label">Email</label>
              <input value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className="input" maxLength={120} />
            </div>
            <div className="col-span-2"><label className="label">Address</label>
              <input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} className="input" maxLength={200} />
            </div>
            <div className="col-span-2"><label className="label">Notes</label>
              <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="input" rows={2} maxLength={500} />
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Add vendor'}</button>
            {vendors.length > 0 && <button type="button" className="btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>}
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setShowForm(true)}>+ Add vendor</button>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th><th>Type</th><th>Phone</th>
              <th>Email</th><th>Status</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {vendors.map(v => (
              <tr key={v.id}>
                <td className="font-medium text-slate-900">{v.name}</td>
                <td className="text-slate-600">{v.type.replace(/_/g, ' ')}</td>
                <td className="text-slate-600">{v.phone ?? '—'}</td>
                <td className="text-slate-600">{v.email ?? '—'}</td>
                <td>
                  <span className={`badge ${v.active ? 'badge-success' : 'badge-neutral'}`}>
                    {v.active ? 'active' : 'inactive'}
                  </span>
                </td>
                <td>
                  <button className="btn-sm" onClick={() => toggle(v.id, !v.active)}>
                    {v.active ? 'Deactivate' : 'Activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
