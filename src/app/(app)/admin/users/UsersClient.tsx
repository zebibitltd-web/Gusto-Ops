'use client';
import { confirmAction, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { createUser, toggleUserActive, resetUserPin, changeUserRole, updateUser, deleteUser } from '@/app/actions/admin-users';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/app/components/ui/Dialog';

export function UsersClient({ users, sites, currentUserId }: { users: any[], sites: any[], currentUserId: string }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', phone: '', role: 'FARM_HAND', pin: '', siteId: sites[0]?.id || '', whatsappPhone: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [resetPinUser, setResetPinUser] = useState<any | null>(null);
  const [newPin, setNewPin] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const payload = { ...form, siteId: form.role === 'OWNER' ? null : form.siteId };
    const res = await createUser(payload);
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else { setForm({ name: '', phone: '', role: 'FARM_HAND', pin: '', siteId: sites[0]?.id, whatsappPhone: '' }); router.refresh(); }
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setBusy(true);
    const res = await updateUser({ userId: editingUser.id, name: editingUser.name, siteId: editingUser.role === 'OWNER' ? null : editingUser.siteId, whatsappPhone: editingUser.whatsappPhone || undefined });
    setBusy(false);
    if (res.ok) { setEditingUser(null); router.refresh(); } else notify(res.message);
  }

  async function handleResetPin() {
    if (!resetPinUser || !newPin) return;
    setBusy(true);
    const res = await resetUserPin({ userId: resetPinUser.id, newPin });
    setBusy(false);
    if (res.ok) { setResetPinUser(null); setNewPin(''); notify('PIN updated. User must change it on next login.', 'success'); } else notify(res.message);
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="card p-5 space-y-3">
        <h2 className="font-semibold text-slate-900">Add New User</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <input required placeholder="Full Name" value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
          <input required placeholder="Phone Number" value={form.phone} onChange={e => setForm({...form, phone: e.target.value})} className="input" />
          <select value={form.role} onChange={e => setForm({...form, role: e.target.value as any})} className="input">
            <option value="OWNER">OWNER</option><option value="MANAGER">MANAGER</option><option value="FARM_HAND">FARM_HAND</option>
          </select>
          <input required type="password" placeholder="Initial PIN" value={form.pin} onChange={e => setForm({...form, pin: e.target.value})} className="input" />
          {form.role !== 'OWNER' ? (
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

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Site</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
            <tbody>
              {users.map(u => {
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id}>
                    <td className="font-medium text-slate-900">{u.name} {isSelf && <span className="text-xs text-teal-600">(You)</span>}</td>
                    <td>{u.phone}</td>
                    <td>
                      <select defaultValue={u.role} disabled={isSelf} onChange={(e) => changeUserRole({ userId: u.id, role: e.target.value as any })} className="bg-transparent text-sm font-medium border-none focus:ring-0 cursor-pointer hover:bg-slate-100 rounded p-1 disabled:opacity-50">
                        <option value="OWNER">OWNER</option><option value="MANAGER">MANAGER</option><option value="FARM_HAND">FARM_HAND</option>
                      </select>
                    </td>
                    <td>{u.role === 'OWNER' ? <span className="text-slate-500 italic">Farm-Wide</span> : u.siteCode}</td>
                    <td><span className={`badge ${u.active ? 'badge-success' : 'badge-danger'}`}>{u.active ? 'Active' : 'Inactive'}</span></td>
                    <td className="text-right space-x-2 whitespace-nowrap">
                      <button onClick={() => setEditingUser(u)} className="text-xs text-sky-600 hover:underline">Edit</button>
                      {!isSelf && (
                        <>
                          <button onClick={() => toggleUserActive({ userId: u.id, active: !u.active })} className="text-xs text-amber-600 hover:underline">{u.active ? 'Deactivate' : 'Activate'}</button>
                          <button onClick={() => setResetPinUser(u)} className="text-xs text-teal-600 hover:underline">Reset PIN</button>
                          <button onClick={async () => { if(await confirmAction('Delete this user? Only works if they have no history.', { title: 'Delete user', confirmLabel: 'Delete', danger: true })) { await deleteUser(u.id); router.refresh(); } }} className="text-xs text-rose-600 hover:underline">Delete</button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </div>
      </div>

      {/* EDIT DIALOG */}
      <Dialog isOpen={!!editingUser} onClose={() => setEditingUser(null)} title="Edit User">
        {editingUser && (
          <form onSubmit={handleEditSubmit} className="space-y-4">
            <div><label className="label">Name</label><input required value={editingUser.name} onChange={e => setEditingUser({...editingUser, name: e.target.value})} className="input" /></div>
            <div><label className="label">WhatsApp Number</label><input value={editingUser.whatsappPhone || ''} onChange={e => setEditingUser({...editingUser, whatsappPhone: e.target.value})} className="input" /></div>
            {editingUser.role !== 'OWNER' && (
              <div><label className="label">Site</label><select value={editingUser.siteId} onChange={e => setEditingUser({...editingUser, siteId: e.target.value})} className="input">{sites.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
            )}
            <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
          </form>
        )}
      </Dialog>

      {/* RESET PIN DIALOG */}
      <Dialog isOpen={!!resetPinUser} onClose={() => setResetPinUser(null)} title={`Reset PIN for ${resetPinUser?.name}`}>
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Enter a new 4-6 digit PIN. The user will be forced to change it on their next login.</p>
          <div><label className="label">New PIN</label><input type="password" value={newPin} onChange={e => setNewPin(e.target.value)} className="input" placeholder="••••" /></div>
          <button onClick={handleResetPin} className="btn w-full" disabled={!newPin || busy}>{busy ? 'Saving…' : 'Reset PIN'}</button>
        </div>
      </Dialog>
    </div>
  );
}
