'use client';
import { confirmAction, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { createBuyer, updateBuyerCredit, toggleBuyerActive, calculateCreditLimit } from '@/app/actions/buyers';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';
import { useListView, ListToolbar, ShowMore, CollapsibleCard } from '@/app/components/ui/ListView';

export function BuyersClient({ buyers }: { buyers: any[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const owed = (b: any) => b.sales.reduce((a: number, s: any) => a + (s.totalAmount - s.paidAmount), 0);
  const spent = (b: any) => b.sales.reduce((a: number, s: any) => a + s.totalAmount, 0);
  const filters = [
    { key: 'all', label: 'All', test: () => true },
    { key: 'owes', label: 'Owes money', test: (b: any) => owed(b) > 0 },
    { key: 'active', label: 'Active', test: (b: any) => b.active },
    { key: 'inactive', label: 'Inactive', test: (b: any) => !b.active },
  ];
  const sorts = [
    { key: 'name', label: 'Name', compare: (a: any, b: any) => a.name.localeCompare(b.name) },
    { key: 'owed', label: 'Owes most', compare: (a: any, b: any) => owed(b) - owed(a) },
    { key: 'spent', label: 'Spent most', compare: (a: any, b: any) => spent(b) - spent(a) },
  ];
  const view = useListView<any>(buyers, { text: b => `${b.name} ${b.phone ?? ''} ${b.type}`, filters, sorts });
  const totalOwed = buyers.reduce((a: number, b: any) => a + owed(b), 0);

  const [editingLimit, setEditingLimit] = useState<any | null>(null);
  const [newLimit, setNewLimit] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createBuyer({ ...form, creditLimit: Number(form.creditLimit) });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', phone: '', type: 'wholesaler', creditLimit: '0' }); router.refresh(); }
  }

  async function handleEditLimit() {
    if (!editingLimit || !newLimit) return;
    setBusy(true);
    const res = await updateBuyerCredit({ buyerId: editingLimit.id, creditLimit: Number(newLimit) });
    setBusy(false);
    if (res.ok) { setEditingLimit(null); router.refresh(); } else notify(res.message);
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <CollapsibleCard title="Add buyer" subtitle="Register a new customer and set their initial credit limit.">
      <form onSubmit={handleCreate} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div><label className="label">Business Name</label><input required placeholder="e.g. Ikeja Retail" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" /></div>
          <div><label className="label">Phone Number</label><input type="tel" placeholder="+234..." value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" /></div>
          <div><label className="label">Buyer Type</label><select value={form.type} onChange={e => setForm({...form, type: e.target.value})} className="input"><option value="wholesaler">Wholesaler</option><option value="retailer">Retailer</option><option value="restaurant">Restaurant</option><option value="institution">Institution</option><option value="consumer">Consumer</option></select></div>
          <div><label className="label">Initial Credit Limit (₦)</label><input required type="number" min="0" value={form.creditLimit} onChange={e => setForm({...form, creditLimit: e.target.value})} className="input" /></div>
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add Buyer'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>
      </CollapsibleCard>

      <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
        <h2 className="font-semibold text-slate-900">{buyers.length} buyers</h2>
        <span className="text-sm text-slate-500">Outstanding in total: <span className={totalOwed > 0 ? 'font-semibold text-rose-600' : ''}>₦{totalOwed.toLocaleString('en-US')}</span></span>
      </div>
      <ListToolbar view={view} items={buyers} filters={filters} sorts={sorts} placeholder="Search name, phone or type" />

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead><tr><th data-summary>Buyer</th><th>Type</th><th>Phone</th><th className="text-right">Spent</th><th className="text-right" data-summary>Outstanding</th><th className="text-right">Credit Limit</th><th data-summary>Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {view.rows.map(b => {
                const totalSpent = spent(b);
                const outstanding = owed(b);
                return (
                  <tr key={b.id} className={!b.active ? 'opacity-60' : ''}>
                    <td className="font-medium text-slate-900 whitespace-nowrap">{b.name}</td>
                    <td className="capitalize">{b.type}</td>
                    <td>{b.phone || '—'}</td>
                    <td className="text-right">₦{totalSpent.toLocaleString('en-US')}</td>
                    <td className={`text-right font-medium ${outstanding > 0 ? 'text-rose-600' : 'text-slate-500'}`}>₦{outstanding.toLocaleString('en-US')}</td>
                    <td className="text-right font-semibold text-slate-900">{b.creditLimit > 0 ? `₦${b.creditLimit.toLocaleString('en-US')}` : <span className="text-amber-700 font-medium" title="Credit sales to this buyer are not capped">No limit set</span>}</td>
                    <td><span className={`badge ${b.active ? 'badge-success' : 'badge-danger'}`}>{b.active ? 'Active' : 'Inactive'}</span></td>
                    <td className="text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-3">
                        <button onClick={async () => { if(await confirmAction('Set the credit limit from payment history?', { title: 'Auto-score buyer', confirmLabel: 'Calculate' })) { await calculateCreditLimit(b.id); router.refresh(); } }} className="text-xs text-purple-600 hover:underline font-medium">Auto-Score</button>
                        <button onClick={() => { setEditingLimit(b); setNewLimit(String(b.creditLimit)); }} className="text-xs text-sky-600 hover:underline">Edit Limit</button>
                        <button onClick={() => toggleBuyerActive({ buyerId: b.id, active: !b.active })} className="text-xs text-amber-600 hover:underline">{b.active ? 'Deactivate' : 'Activate'}</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </div>
      </div>
      <ShowMore view={view} noun="buyers" />

      <Dialog isOpen={!!editingLimit} onClose={() => setEditingLimit(null)} title={`Edit Credit Limit: ${editingLimit?.name}`}>
        <div className="space-y-4">
          <div><label className="label">New Credit Limit (₦)</label><input type="number" value={newLimit} onChange={e => setNewLimit(e.target.value)} className="input" /></div>
          <button onClick={handleEditLimit} className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Save Limit'}</button>
        </div>
      </Dialog>
    </div>
  );
}
