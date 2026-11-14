'use client';
import { useState } from 'react';
import { updateProfile } from '@/app/actions/profile';
import { signOut } from 'next-auth/react';
import Link from 'next/link';

export function ProfileClient({ user }: { user: any }) {
  const [form, setForm] = useState({ name: user.name, whatsappPhone: user.whatsappPhone || '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const initials = user.name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase() || 'U';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await updateProfile(form);
    setBusy(false);
    setMsg(res.ok ? 'Profile updated successfully.' : res.message);
  }

  return (
    <div className="space-y-6">
      {/* Profile Header */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="h-32 bg-gradient-to-r from-teal-500 via-teal-600 to-slate-800 relative">
          <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10"></div>
        </div>
        <div className="px-6 pb-6 relative">
          <div className="flex flex-col sm:flex-row items-start sm:items-end gap-4 -mt-12 mb-4">
            <div className="w-24 h-24 rounded-2xl bg-white p-1 shadow-lg shrink-0">
              <div className="w-full h-full rounded-xl bg-gradient-to-br from-teal-100 to-teal-200 flex items-center justify-center text-3xl font-bold text-teal-800 border-2 border-white">
                {initials}
              </div>
            </div>
            <div className="pb-1">
              <h1 className="text-2xl font-bold text-slate-900">{user.name}</h1>
              <div className="flex items-center gap-2 mt-1">
                <span className="badge-info">{user.role}</span>
                <span className="text-sm text-slate-500">{user.phone}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Profile Form */}
      <div className="card p-6">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 border-b border-slate-100 pb-3">Personal Information</h2>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="label">Full Name</label>
              <input required value={form.name} onChange={e => setForm({...form, name: e.target.value})} className="input" />
            </div>
            <div>
              <label className="label">Phone Number (Login ID)</label>
              <input disabled value={user.phone} className="input opacity-60" />
            </div>
            <div>
              <label className="label">WhatsApp Number (For Alerts)</label>
              <input value={form.whatsappPhone} onChange={e => setForm({...form, whatsappPhone: e.target.value})} className="input" placeholder="+234..." />
              <p className="text-xs text-slate-500 mt-1.5">We'll send critical farm alerts to this number.</p>
            </div>
            <div>
              <label className="label">System Role</label>
              <input disabled value={user.role} className="input opacity-60" />
            </div>
          </div>
          
          <div className="flex items-center gap-3 pt-2">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
            {msg && <p className={`text-sm font-medium ${msg.includes('success') ? 'text-emerald-600' : 'text-rose-600'}`}>{msg}</p>}
          </div>
        </form>
      </div>

      {/* Security & Account */}
      <div className="card p-6 border-rose-100">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 border-b border-slate-100 pb-3">Security & Account</h2>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="font-medium text-slate-900">Change PIN</div>
            <div className="text-sm text-slate-500">Update your 6-digit security PIN.</div>
          </div>
          <Link href="/settings/pin" className="btn-secondary">Change PIN</Link>
        </div>
        <div className="w-full h-px bg-slate-100 my-4"></div>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="font-medium text-rose-600">Sign Out</div>
            <div className="text-sm text-slate-500">Log out of this device securely.</div>
          </div>
          <button onClick={() => signOut({ callbackUrl: '/login' })} className="btn-secondary text-rose-600 border-rose-200 hover:bg-rose-50">Sign Out</button>
        </div>
      </div>
    </div>
  );
}
