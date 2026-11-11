'use client';
import { useEffect, useState } from 'react';
import { listPending } from '@/lib/offline/queue';

export function OfflineBadge() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const refresh = () => listPending().then(p => setPending(p.length)).catch(() => {});
    setOnline(navigator.onLine);
    refresh();
    const on = () => { setOnline(true); refresh(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const iv = setInterval(refresh, 5000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(iv); };
  }, []);

  if (online && pending === 0) {
    return <span className="flex items-center gap-1.5 text-xs text-emerald-700"><span className="w-2 h-2 rounded-full bg-emerald-500" />Online</span>;
  }
  if (!online) {
    return <span className="flex items-center gap-1.5 text-xs text-amber-700"><span className="w-2 h-2 rounded-full bg-amber-500" />Offline{pending > 0 ? ` · ${pending}` : ''}</span>;
  }
  return <span className="flex items-center gap-1.5 text-xs text-sky-700"><span className="w-2 h-2 rounded-full bg-sky-500" />Syncing {pending}</span>;
}
