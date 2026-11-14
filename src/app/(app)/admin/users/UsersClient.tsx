'use client';
import { useState } from 'react';
import { createUser, toggleUserActive, resetUserPin, changeUserRole, updateUser, deleteUser } from '@/app/actions/admin-users';
import { useRouter } from 'next/navigation';

export function UsersClient({ users, sites, currentUserId }: { users: any[], sites: any[], currentUserId: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', phone: '', role: 'FARM_HAND', pin: '', siteId: sites[0]?.id || '', whatsappPhone: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const isOwnerRole = form.role === 'OWNER';

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    
    // Explicitly build payload without siteId if Owner
    const payload: any = {
      name: form.name,
      phone: form.phone,
      role: form.role,
      pin: form.pin,
      whatsappPhone: form.whatsappPhone || undefined
    };
    
    if (!isOwnerRole) {
      payload.siteId = form.siteId;
    }

    const res = await createUser(payload);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', phone: '', role: 'FARM_HAND', pin: '', siteId: sites[0]?.id, whatsappPhone: '' }); router.refresh(); }
  }

  async function handleEdit(u: any) {
    const name = prompt('Enter new name:', u.name); if (!name) return;
    
    let siteId = u.siteId;
    if (u.role !== 'OWNER') {
      siteId = prompt('Enter new Site ID:', u.siteId || ''); 
      if (!siteId) return;
    }
    
    const wa = prompt('Enter new WhatsApp number:', u.whatsappPhone || '');
    const res = await updateUser({ userId: u.id, name, siteId, whatsappPhone: wa || undefined });
    if (res.ok) router.refresh(); else alert(res.message);
  }

  async function handleDelete(userId: string) {
    if (!confirm('Are you sure? This only works if the user has no history.')) return;
    const res = await deleteUser(userId);
    if (res.ok) router.refresh(); else alert(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New User</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <input required placeholder="Full Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <input required placeholder="Phone Number" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
          
          <select value={form.role} onChange={e => setForm({...form, role: e.target.value as any})} className="input">
            <option value="OWNER">OWNER</option>
            <option value="MANAGER">MANAGER</option>
            <option value="FARM_HAND">FARM_HAND</option>
          </select>
          
          <input required type="password" placeholder="Initial PIN" value={form.pin} onChange={e => setForm({...form, pin: e.target.value})} className="input" />
          
          {/* Site Selector - conditionally rendered and NOT required for Owners */}
          {!isOwnerRole ? (
            <select value={form.siteId} onChange={e => setForm({...form, siteId: e.target.value})} className="input" required>
              <option value="" disabled>Select a Site</option>
              {sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          ) : (
            <input disabled value="Farm-Wide (No Site Required)" className="input bg-slate-50 text-slate-500 italic" />
          )}

          <input placeholder="WhatsApp Number (optional)" value={form.whatsappPhone} onChange={e => setForm({...form, whatsappPhone: e.target.value})} className="input" />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Add User'}</button>
        {msg && <p className="text-sm text-rose-600">{msg}</p>}
      </form>

      <div className="card overflow-hidden p-0">
        <table className="data-table">
          <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Site</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
          <tbody>
            {users.map(u => {
              const isSelf = u.id === currentUserId;
              return (
                <tr key={u.id}>
                  <td className="font-medium text-slate-900">{u.name} {isSelf && <span className="text-xs text-teal-600">(You)</span>}</td>
                  <td>{u.phone}</td>
                  <td>
                    <select
                      defaultValue={u.role}
                      disabled={isSelf}
                      onChange={(e) => changeUserRole({ userId: u.id, role: e.target.value as any })}
                      className="bg-transparent text-sm font-medium border-none focus:ring-0 cursor-pointer hover:bg-slate-100 rounded p-1 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="OWNER">OWNER</option>
                      <option value="MANAGER">MANAGER</option>
                      <option value="FARM_HAND">FARM_HAND</option>
                    </select>
                  </td>
                  <td>{u.role === 'OWNER' ? <span className="text-slate-400 italic">Farm-Wide</span> : u.siteCode}</td>
                  <td><span className={`badge ${u.active ? 'badge-success' : 'badge-danger'}`}>{u.active ? 'Active' : 'Inactive'}</span></td>
                  <td className="text-right space-x-2 whitespace-nowrap">
                    <button onClick={() => handleEdit(u)} className="text-xs text-sky-600 hover:underline">Edit</button>
                    {!isSelf && (
                      <>
                        <button onClick={() => toggleUserActive({ userId: u.id, active: !u.active })} className="text-xs text-amber-600 hover:underline">{u.active ? 'Deactivate' : 'Activate'}</button>
                        <button onClick={() => resetUserPin({ userId: u.id, newPin: prompt('Enter new PIN') || '' })} className="text-xs text-teal-600 hover:underline">Reset PIN</button>
                        <button onClick={() => handleDelete(u.id)} className="text-xs text-rose-600 hover:underline">Delete</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
