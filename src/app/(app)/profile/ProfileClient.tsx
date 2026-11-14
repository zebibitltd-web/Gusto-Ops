'use client';
import { useState } from 'react';
import { updateProfile } from '@/app/actions/profile';
import { signOut } from 'next-auth/react';

export function ProfileClient({ user }: { user: any }) {
  const [form, setForm] = useState({ name: user.name, whatsappPhone: user.whatsappPhone || '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await updateProfile(form);
    setBusy(false);
    setMsg(res.ok ? 'Profile updated successfully.' : res.message);
  }

  return (
    <div className="card p-6 space-y-4">
      <div>
        <label className="label">Phone (Login ID - Cannot change)</label>
        <input disabled value={user.phone} className="input bg-slate-50" />
      </div>
      <div>
        <label className="label">Role</label>
        <input disabled value={user.role} className="input bg-slate-50" />
      </div>
      <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-200 pt-4">
        <div>
          <label className="label">Full Name</label>
          <input required value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
        </div>
        <div>
          <label className="label">WhatsApp Number (for alerts)</label>
          <input value={form.whatsappPhone} onChange={e => setForm({...form, whatsappPhone: e.target.value})} className="input" placeholder="+234..." />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
        {msg && <p className={`text-sm ${msg.includes('success') ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</p>}
      </form>
      <div className="border-t border-slate-200 pt-4">
        <button onClick={() => signOut({ callbackUrl: '/login' })} className="btn-secondary w-full text-rose-600">Sign Out</button>
      </div>
    </div>
  );
}
