'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

/** Works offline: the tap is queued with the time on the phone and sent when the signal returns. */
export function CheckInButton() {
  const { submit } = useOnlineMutation<{ id: string }>('/api/attendance');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [isCheckedIn, setIsCheckedIn] = useState(false);

  async function handleClick() {
    setBusy(true);
    const kind = isCheckedIn ? 'out' : 'in';
    const r = await submit({ kind, at: new Date().toISOString() });
    setBusy(false);
    if (r.error) setMsg(r.error === 'session_expired' ? 'Sign in again' : 'Could not save');
    else {
      setIsCheckedIn(!isCheckedIn);
      setMsg(r.queued ? (kind === 'in' ? 'Saved offline' : 'Saved offline') : (kind === 'in' ? 'Checked in' : 'Checked out'));
    }
    setTimeout(() => setMsg(''), 3000);
  }

  return (
    <button onClick={handleClick} disabled={busy} className={`btn-sm ${isCheckedIn ? 'bg-emerald-100 text-emerald-800' : ''}`}>
      {busy ? '…' : msg || (isCheckedIn ? 'Check Out' : 'Check In')}
    </button>
  );
}
