'use client';
import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { signOut } from 'next-auth/react';

export function UserMenu({ user }: { user: any }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 hover:bg-slate-100 p-1.5 rounded-lg transition-colors">
        <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-xs font-medium text-slate-700">
          {user.name?.slice(0, 1).toUpperCase()}
        </div>
        <div className="text-xs text-left leading-tight hidden sm:block">
          <div className="font-medium text-slate-900">{user.name}</div>
          <div className="text-slate-500">{user.role}</div>
        </div>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50 animate-fade-in">
          <div className="px-4 py-2 border-b border-slate-100 sm:hidden">
            <div className="font-medium text-slate-900">{user.name}</div>
            <div className="text-xs text-slate-500">{user.role}</div>
          </div>
          <Link href="/profile" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">My Profile</Link>
          <Link href="/memos" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">Memos</Link>
          {user.role !== 'FARM_HAND' && (
            <Link href="/team/performance" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">Team Performance</Link>
          )}
          {user.role === 'OWNER' && (
            <>
              <div className="w-full h-px bg-slate-100 my-1" />
              <Link href="/admin" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-teal-700 font-medium hover:bg-teal-50">Admin Settings</Link>
            </>
          )}
          <div className="w-full h-px bg-slate-100 my-1" />
          <button onClick={() => signOut({ callbackUrl: '/login' })} className="block w-full text-left px-4 py-2 text-sm text-rose-600 hover:bg-rose-50">Sign out</button>
        </div>
      )}
    </div>
  );
}
