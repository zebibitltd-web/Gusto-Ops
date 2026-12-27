'use client';
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { NavLinks } from './NavLinks';

export function MobileMenu({ user }: { user: any }) {
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  // The bottom tab bar's "More" button opens this drawer.
  useEffect(() => {
    const open = () => setIsOpen(true);
    window.addEventListener('gusto:open-menu', open);
    return () => window.removeEventListener('gusto:open-menu', open);
  }, []);

  const closeMenu = () => setIsOpen(false);
  const initials = user.name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();

  const drawer = isOpen ? (
    <div className="fixed inset-0 z-[100] flex md:hidden">
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm" onClick={closeMenu} />
      
      <div className="relative w-72 max-w-[80vw] bg-white h-full shadow-2xl flex flex-col animate-slide-in-left">
        <div className="flex items-center justify-between p-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-teal-100 flex items-center justify-center text-sm font-bold text-teal-800">
              {initials}
            </div>
            <div>
              <div className="font-semibold text-slate-900">{user.name}</div>
              <div className="text-xs text-slate-500">{user.role}</div>
            </div>
          </div>
          <button onClick={closeMenu} aria-label="Close menu" className="p-2 text-slate-500 hover:bg-slate-100 rounded-lg">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <NavLinks role={user.role} vertical onClick={closeMenu} />
          
          <div className="w-full h-px bg-slate-100 my-4" />
          
          <div className="flex flex-col gap-1">
            <Link href="/profile" onClick={closeMenu} className="flex items-center gap-3 px-4 py-3 rounded-xl text-base font-medium text-slate-600 hover:bg-slate-50">
              My Profile
            </Link>
            <Link href="/memos" onClick={closeMenu} className="flex items-center gap-3 px-4 py-3 rounded-xl text-base font-medium text-slate-600 hover:bg-slate-50">
              Memos
            </Link>
            <Link href="/sync" onClick={closeMenu} className="flex items-center gap-3 px-4 py-3 rounded-xl text-base font-medium text-slate-600 hover:bg-slate-50">
              Sync Status
            </Link>
            {user.role !== 'FARM_HAND' && (
              <Link href="/team/performance" onClick={closeMenu} className="flex items-center gap-3 px-4 py-3 rounded-xl text-base font-medium text-slate-600 hover:bg-slate-50">
                Team Performance
              </Link>
            )}
            {user.role === 'OWNER' && (
              <Link href="/admin" onClick={closeMenu} className="flex items-center gap-3 px-4 py-3 rounded-xl text-base font-medium text-teal-700 bg-teal-50 hover:bg-teal-100">
                Admin Settings
              </Link>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-slate-100">
          <button onClick={() => signOut({ callbackUrl: '/login' })} className="flex items-center justify-center w-full gap-2 px-4 py-3 rounded-xl text-sm font-medium text-rose-600 bg-rose-50 hover:bg-rose-100">
            Sign out
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button onClick={() => setIsOpen(true)} aria-label="Open menu" className="md:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg">
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>
      {/* RENDER VIA PORTAL TO ESCAPE THE BACKDROP-BLUR TRAP */}
      {mounted && isOpen && createPortal(drawer, document.body)}
    </>
  );
}
