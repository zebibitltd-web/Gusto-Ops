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

  const isGreen = online && pending === 0;
  const isAmber = !online;
  
  return (
    <div className="flex items-center gap-1.5 text-xs font-medium cursor-default">
      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${isGreen ? 'bg-emerald-500' : isAmber ? 'bg-amber-500' : 'bg-sky-500'}`} />
      {/* Hide text on mobile, show on desktop */}
      <span className={`hidden sm:inline ${isGreen ? 'text-emerald-700' : isAmber ? 'text-amber-700' : 'text-sky-700'}`}>
        {isGreen ? 'Online' : isAmber ? 'Offline' : `Syncing ${pending}`}
      </span>
    </div>
  );
}
