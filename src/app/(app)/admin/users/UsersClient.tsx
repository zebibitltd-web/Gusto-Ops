'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createUser, toggleUserActive, resetUserPin, changeUserRole } from '@/app/actions/admin-users';

interface UserRow {
  id: string; name: string; phone: string; role: string; active: boolean;
  siteCode: string; siteId: string; mustChangePin: boolean;
  whatsappPhone: string | null; createdAt: string;
}
interface SiteOpt { id: string; code: string; name: string; }

export function UsersClient({
  users, sites, currentUserId,
}: {
  users: UserRow[]; sites: SiteOpt[]; currentUserId: string;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: '', phone: '', role: 'MANAGER' as 'OWNER' | 'MANAGER' | 'FARM_HAND',
    pin: '', siteId: sites[0]?.id ?? '', whatsappPhone: '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createUser({
      name: form.name, phone: form.phone, role: form.role,
      pin: form.pin, siteId: form.siteId,
      whatsappPhone: form.whatsappPhone || undefined,
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg(`User created. They log in with ${form.phone} / PIN ${form.pin} and will be forced to change it.`);
    setForm({ ...form, name: '', phone: '', pin: '', whatsappPhone: '' });
    router.refresh();
  }

  async function toggle(id: string, active: boolean) {
    await toggleUserActive({ userId: id, active });
    router.refresh();
  }

  async function resetPin(id: string, name: string) {
    const newPin = prompt(`Set new PIN for ${name} (4-12 digits):`);
    if (!newPin) return;
    const res = await resetUserPin({ userId: id, newPin });
    alert(res.ok ? 'PIN reset. User must change it on next login.' : `Error: ${res.message}`);
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
          {msg}
        </div>
      )}

      {showForm ? (
        <form onSubmit={save} className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Create user</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Name</label>
              <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="input" required maxLength={120} />
            </div>
            <div><label className="label">Phone (login ID)</label>
              <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className="input" required maxLength={20} placeholder="+234..." />
            </div>
            <div><label className="label">Role</label>
              <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value as any })} className="input">
                <option value="OWNER">Owner</option>
                <option value="MANAGER">Manager</option>
                <option value="FARM_HAND">Farm hand</option>
              </select>
            </div>
            <div><label className="label">Initial PIN</label>
              <input value={form.pin} onChange={e => setForm({ ...form, pin: e.target.value })} className="input" required minLength={4} maxLength={12} />
            </div>
            <div><label className="label">Site</label>
              <select value={form.siteId} onChange={e => setForm({ ...form, siteId: e.target.value })} className="input" required>
                {sites.map(s => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            </div>
            <div><label className="label">WhatsApp (optional)</label>
              <input value={form.whatsappPhone} onChange={e => setForm({ ...form, whatsappPhone: e.target.value })} className="input" maxLength={20} placeholder="+234..." />
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create user'}</button>
            <button type="button" className="btn-ghost" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setShowForm(true)}>+ Add user</button>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th><th>Phone</th><th>Role</th>
              <th>Site</th><th>Status</th><th>PIN</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id}>
                <td className="font-medium text-slate-900">{u.name}</td>
                <td className="text-slate-600">{u.phone}</td>
                <td>
                  <span className={`badge ${u.role === 'OWNER' ? 'badge-info' : u.role === 'MANAGER' ? 'badge-warning' : 'badge-neutral'}`}>
                    {u.role.toLowerCase().replace('_', ' ')}
                  </span>
                </td>
                <td className="text-slate-600">{u.siteCode}</td>
                <td>
                  <span className={`badge ${u.active ? 'badge-success' : 'badge-neutral'}`}>
                    {u.active ? 'active' : 'inactive'}
                  </span>
                </td>
                <td className="text-xs text-slate-500">{u.mustChangePin ? 'must change' : 'set'}</td>
                <td>
                  <div className="flex gap-1">
                    <button className="btn-sm" onClick={() => resetPin(u.id, u.name)}>Reset PIN</button>
                    <button
                      className="btn-sm"
                      onClick={() => toggle(u.id, !u.active)}
                      disabled={u.id === currentUserId}
                    >
                      {u.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
