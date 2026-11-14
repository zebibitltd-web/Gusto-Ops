'use client';
import { useState } from 'react';
import { createVendor, toggleVendorActive, deleteVendor, updateVendor } from '@/app/actions/admin-vendors';
import { useRouter } from 'next/navigation';

export function VendorsClient({ vendors }: { vendors: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', type: 'FEED_SUPPLIER', phone: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createVendor(form);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', type: 'FEED_SUPPLIER', phone: '' }); router.refresh(); }
  }

  async function handleEdit(v: any) {
    const name = prompt('Enter new vendor name:', v.name); if (!name) return;
    const phone = prompt('Enter new phone (or leave empty):', v.phone || '');
    const res = await updateVendor({ vendorId: v.id, name, type: v.type, phone: phone || undefined });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  async function handleDelete(id: string) {
    if (!confirm('Are you sure? This only works if the vendor has no purchase history.')) return;
    const res = await deleteVendor(id);
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New Vendor</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <input required placeholder="Vendor Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} className="input">
            <option value="FEED_SUPPLIER">Feed Supplier</option>
            <option value="FINGERLING_SUPPLIER">Fingerling Supplier</option>
            <option value="MEDICATION">Medication</option>
            <option value="EQUIPMENT">Equipment</option>
            <option value="OTHER">Other</option>
          </select>
          <input placeholder="Phone (optional)" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Vendor'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Name</th><th>Type</th><th>Phone</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {vendors.map(v => (
              <tr key={v.id}>
                <td className="font-medium text-slate-900">{v.name}</td>
                <td>{v.type.replace(/_/g, ' ')}</td>
                <td>{v.phone || '—'}</td>
                <td><span className={`badge ${v.active ? 'badge-success' : 'badge-danger'}`}>{v.active ? 'Active' : 'Inactive'}</span></td>
                <td className="text-right space-x-2 whitespace-nowrap">
                  <button onClick={() => handleEdit(v)} className="text-xs text-sky-600 hover:underline">Edit</button>
                  <button onClick={() => toggleVendorActive({ vendorId: v.id, active: !v.active })} className="text-xs text-amber-600 hover:underline">{v.active ? 'Deactivate' : 'Activate'}</button>
                  <button onClick={() => handleDelete(v.id)} className="text-xs text-rose-600 hover:underline">Delete</button>
                </td>
              </tr>
            ))}
            {vendors.length === 0 && <tr><td colSpan={5} className="text-center py-4 text-slate-500">No vendors yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
