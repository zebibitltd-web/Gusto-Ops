'use client';
import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { changePin } from '@/app/actions/change-pin';
import { BackButton } from '@/app/components/ui/BackButton';

export default function ChangePinPage() {
  const [form, setForm] = useState({ currentPin: '', newPin: '', confirmPin: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await changePin(form);
    setBusy(false);
    if (!res.ok) { setMsg(res.message); return; }
    setMsg('PIN changed. Signing you out to log in again…');
    await signOut({ redirect: false });
    window.location.href = '/login?pin=changed';
  }

  return (
    <div className="max-w-md mx-auto mt-8">
      <BackButton href={"/profile"} label="Profile" />
      <div className="card p-6">
        <h1 className="text-xl font-bold mb-1">Change PIN</h1>
        <p className="text-sm text-slate-600 mb-4">You must change your PIN before continuing. Use 4–12 digits.</p>
        <form onSubmit={submit} className="space-y-3">
          <div><label className="label">Current PIN</label><input type="password" inputMode="numeric" value={form.currentPin} onChange={e => setForm({ ...form, currentPin: e.target.value })} className="input" required minLength={4} maxLength={12} /></div>
          <div><label className="label">New PIN</label><input type="password" inputMode="numeric" value={form.newPin} onChange={e => setForm({ ...form, newPin: e.target.value })} className="input" required minLength={4} maxLength={12} /></div>
          <div><label className="label">Confirm new PIN</label><input type="password" inputMode="numeric" value={form.confirmPin} onChange={e => setForm({ ...form, confirmPin: e.target.value })} className="input" required minLength={4} maxLength={12} /></div>
          <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Change PIN'}</button>
          {msg && <p className="text-sm text-teal-800">{msg}</p>}
        </form>
      </div>
    </div>
  );
}
