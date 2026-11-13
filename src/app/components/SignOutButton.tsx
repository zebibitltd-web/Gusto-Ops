'use client';
import { signOut } from 'next-auth/react';
import { useState } from 'react';

export function SignOutButton() {
  const [busy, setBusy] = useState(false);

  async function handleSignOut() {
    if (busy) return;
    setBusy(true);
    await signOut({ redirect: false });
    window.location.href = '/login';
  }

  return (
    <button
      onClick={handleSignOut}
      disabled={busy}
      className="btn-ghost text-xs disabled:opacity-50"
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  );
}
