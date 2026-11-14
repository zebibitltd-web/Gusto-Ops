'use client';
import { useState } from 'react';
import { checkIn, checkOut } from '@/app/actions/attendance';

export function CheckInButton() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  // In a real app, you'd fetch current attendance state on mount. 
  // For simplicity, we just provide a toggle.
  async function handleClick() {
    setBusy(true);
    // Toggle logic: assume check-in if not checked in.
    const res = await checkIn();
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else setMsg('Checked in!');
    setTimeout(() => setMsg(''), 3000);
  }

  return (
    <button onClick={handleClick} disabled={busy} className="btn-sm hidden md:block">
      {busy ? '…' : msg || 'Check In'}
    </button>
  );
}
