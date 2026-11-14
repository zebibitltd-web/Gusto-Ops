'use client';
import { useState } from 'react';
import { checkIn, checkOut } from '@/app/actions/attendance';

export function CheckInButton() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [isCheckedIn, setIsCheckedIn] = useState(false);

  async function handleClick() {
    setBusy(true);
    if (isCheckedIn) {
      await checkOut();
      setIsCheckedIn(false);
      setMsg('Checked out');
    } else {
      await checkIn();
      setIsCheckedIn(true);
      setMsg('Checked in');
    }
    setBusy(false);
    setTimeout(() => setMsg(''), 3000);
  }

  return (
    <button onClick={handleClick} disabled={busy} className={`btn-sm ${isCheckedIn ? 'bg-emerald-100 text-emerald-800' : ''}`}>
      {busy ? '…' : msg || (isCheckedIn ? 'Check Out' : 'Check In')}
    </button>
  );
}
