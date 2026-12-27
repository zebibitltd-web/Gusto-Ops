'use client';
import { confirmAction, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { createVendor, toggleVendorActive, deleteVendor, updateVendor } from '@/app/actions/admin-vendors';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { useListView, ListToolbar, ShowMore, CollapsibleCard } from '@/app/components/ui/ListView';

export function VendorsClient({ vendors }: { vendors: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', type: 'FEED_SUPPLIER', phone: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const filters = [
    { key: 'all', label: 'All', test: () => true },
    { key: 'active', label: 'Active', test: (v: any) => v.active },
    { key: 'inactive', label: 'Inactive', test: (v: any) => !v.active },
  ];
  const view = useListView<any>(vendors, { text: v => `${v.name} ${v.phone ?? ''} ${v.type.replace(/_/g, ' ')}`, filters });

  const [editingVendor, setEditingVendor] = useState<any | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createVendor(form);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', type: 'FEED_SUPPLIER', phone: '' }); router.refresh(); }
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingVendor) return;
    setBusy(true);
    const res = await updateVendor({ vendorId: editingVendor.id, name: editingVendor.name, type: editingVendor.type, phone: editingVendor.phone || undefined });
    setBusy(false);
    if (res.ok) { setEditingVendor(null); router.refresh(); } else notify(res.message);
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <CollapsibleCard title="Add new vendor">
      <form onSubmit={handleCreate} className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <input required placeholder="Vendor Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <select value={form.type} onChange={e => setForm({...form, type: e.target.value})} className="input">
            <option value="FEED_SUPPLIER">Feed Supplier</option><option value="FINGERLING_SUPPLIER">Fingerling Supplier</option><option value="MEDICATION">Medication</option><option value="EQUIPMENT">Equipment</option><option value="OTHER">Other</option>
          </select>
          <input placeholder="Phone (optional)" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Vendor'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>
      </CollapsibleCard>

      <ListToolbar view={view} items={vendors} filters={filters} placeholder="Search name, phone or type" />

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th data-summary>Name</th><th data-summary>Type</th><th>Phone</th><th data-summary>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {view.rows.map(v => (
              <tr key={v.id}>
                <td className="font-medium text-slate-900">{v.name}</td>
                <td>{v.type.replace(/_/g, ' ')}</td>
                <td>{v.phone || '—'}</td>
                <td><span className={`badge ${v.active ? 'badge-success' : 'badge-danger'}`}>{v.active ? 'Active' : 'Inactive'}</span></td>
                <td className="text-right space-x-2 whitespace-nowrap">
                  <button onClick={() => setEditingVendor(v)} className="text-xs text-sky-600 hover:underline">Edit</button>
                  <button onClick={() => toggleVendorActive({ vendorId: v.id, active: !v.active })} className="text-xs text-amber-600 hover:underline">{v.active ? 'Deactivate' : 'Activate'}</button>
                  <button onClick={async () => { if(await confirmAction('Delete this vendor?', { title: 'Delete vendor', confirmLabel: 'Delete', danger: true })) { await deleteVendor(v.id); router.refresh(); } }} className="text-xs text-rose-600 hover:underline">Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
      <ShowMore view={view} noun="vendors" />

      <Dialog isOpen={!!editingVendor} onClose={() => setEditingVendor(null)} title="Edit Vendor">
        {editingVendor && (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div><label className="label">Name</label><input required value={editingVendor.name} onChange={e => setEditingVendor({...editingVendor, name: e.target.value})} className="input" /></div>
            <div><label className="label">Phone</label><input value={editingVendor.phone || ''} onChange={e => setEditingVendor({...editingVendor, phone: e.target.value})} className="input" /></div>
            <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
          </form>
        )}
      </Dialog>
    </div>
  );
}
