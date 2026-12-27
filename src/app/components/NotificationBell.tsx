'use client';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { getNotifications } from '@/app/actions/notifications';

export function NotificationBell() {
  const [data, setData] = useState<{ alerts: number, memos: number, pendingSales: number, tasks: number, weighIns: number } | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getNotifications().then(setData);
    const interval = setInterval(() => getNotifications().then(setData), 15000); // Poll every 15s
    function handleClickOutside(event: MouseEvent) { if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", handleClickOutside);
    return () => { clearInterval(interval); document.removeEventListener("mousedown", handleClickOutside); };
  }, []);

  const total = (data?.alerts || 0) + (data?.memos || 0) + (data?.pendingSales || 0) + (data?.tasks || 0) + (data?.weighIns || 0);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} aria-label={total > 0 ? `Notifications (${total} new)` : 'Notifications'} aria-expanded={open} className="relative p-2 text-slate-500 hover:bg-slate-100 rounded-full transition-colors">
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /></svg>
        {total > 0 && <span className="absolute top-1 right-1 flex h-2.5 w-2.5"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span><span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span></span>}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-lg py-2 z-50 animate-slide-down">
          <div className="px-4 py-2 border-b border-slate-100 font-semibold text-sm">Notifications</div>
          {data?.weighIns ? <Link href="/dashboard" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-3 hover:bg-slate-50 text-sm font-semibold text-rose-700"><span>Weigh-ins due</span><span className="badge-danger">{data.weighIns}</span></Link> : null}
          {data?.tasks ? <Link href="/tasks" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Tasks Due Soon</span><span className="badge-info">{data.tasks}</span></Link> : null}
          {data?.alerts ? <Link href="/alerts" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Alerts</span><span className="badge-warning">{data.alerts}</span></Link> : null}
          {data?.memos ? <Link href="/memos" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Unread Memos</span><span className="badge-info">{data.memos}</span></Link> : null}
          {data?.pendingSales ? <Link href="/sales" onClick={() => setOpen(false)} className="flex justify-between items-center px-4 py-2 hover:bg-slate-50 text-sm"><span>Sales to Approve</span><span className="badge-danger">{data.pendingSales}</span></Link> : null}
          {total === 0 && <div className="px-4 py-6 text-center text-sm text-slate-500">You're all caught up!</div>}
        </div>
      )}
    </div>
  );
}
