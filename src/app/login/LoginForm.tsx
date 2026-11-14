'use client';
import { signIn } from 'next-auth/react';
import { useState } from 'react';

export function LoginForm() {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(''); setBusy(true);
    const res = await signIn('credentials', { phone, pin, redirect: false });
    setBusy(false);
    if (res?.error) setErr('Invalid phone or PIN');
    else window.location.href = '/dashboard';
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label">Phone number</label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-medium border-r border-slate-200 pr-3">
            +234
          </span>
          <input 
            className="input pl-[4.5rem]" 
            placeholder="800 000 0000" 
            value={phone} 
            onChange={e => setPhone(e.target.value)} 
            required 
            autoFocus 
            type="tel"
          />
        </div>
      </div>
      <div>
        <label className="label">PIN</label>
        <input 
          className="input" 
          placeholder="••••••" 
          type="password" 
          value={pin} 
          onChange={e => setPin(e.target.value)} 
          required 
        />
      </div>
      {err && <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{err}</div>}
      <button className="btn w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
