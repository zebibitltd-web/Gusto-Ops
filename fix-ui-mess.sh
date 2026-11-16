#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Fixing UI Layout..."

# 1. Fix Admin Page (Static Color Classes)
cat > "src/app/(app)/admin/page.tsx" << 'EOF_ADMIN'
import { auth } from '@/auth';
import Link from 'next/link';
import { redirect } from 'next/navigation';

export default async function AdminDashboard() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'OWNER') redirect('/dashboard');

  const sections = [
    {
      title: 'Operations & Inventory',
      items: [
        { href: '/admin/farms', title: 'Farms & Sites', desc: 'Manage physical locations', bg: 'bg-teal-50', text: 'text-teal-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" /></svg> },
        { href: '/admin/vendors', title: 'Vendors', desc: 'Manage suppliers and inputs', bg: 'bg-blue-50', text: 'text-blue-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" /></svg> },
        { href: '/admin/feed-products', title: 'Feed Inventory', desc: 'Manage feed brands and stock', bg: 'bg-amber-50', text: 'text-amber-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg> },
      ]
    },
    {
      title: 'Team & Access',
      items: [
        { href: '/admin/users', title: 'Users & Roles', desc: 'Manage staff and PINs', bg: 'bg-indigo-50', text: 'text-indigo-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg> },
        { href: '/team/performance', title: 'Team Performance', desc: 'Attendance and tasks', bg: 'bg-emerald-50', text: 'text-emerald-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" /></svg> },
      ]
    },
    {
      title: 'Data & Records',
      items: [
        { href: '/admin/buyers', title: 'Buyers', desc: 'Manage customers and credit', bg: 'bg-purple-50', text: 'text-purple-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg> },
        { href: '/admin/content', title: 'Content & Notices', desc: 'Banners and templates', bg: 'bg-rose-50', text: 'text-rose-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9.5a2.5 2.5 0 00-2.5-2.5H15" /></svg> },
        { href: '/admin/audit', title: 'Audit Log', desc: 'System change history', bg: 'bg-slate-100', text: 'text-slate-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg> },
        { href: '/admin/imports', title: 'Bulk Import', desc: 'CSV import for vendors', bg: 'bg-orange-50', text: 'text-orange-600', icon: <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg> },
      ]
    }
  ];

  return (
    <div className="space-y-10 animate-fade-in max-w-5xl mx-auto pb-12">
      <div className="page-header border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Admin Settings</h1>
          <p className="text-sm text-slate-500 mt-2">Manage operations, team, and system records.</p>
        </div>
      </div>

      <div className="space-y-8">
        {sections.map((section) => (
          <div key={section.title}>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">{section.title}</h2>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {section.items.map((item) => (
                <Link key={item.href} href={item.href} className="group relative bg-white border border-slate-200 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all duration-200 flex flex-col">
                  <div className={`w-10 h-10 rounded-xl ${item.bg} ${item.text} flex items-center justify-center mb-4 group-hover:scale-110 transition-transform`}>
                    {item.icon}
                  </div>
                  <h3 className="font-semibold text-slate-900 group-hover:text-teal-700">{item.title}</h3>
                  <p className="text-sm text-slate-500 mt-1">{item.desc}</p>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
EOF_ADMIN

# 2. Fix Nav (Sticky header, no backdrop blur causing clipping)
cat > src/app/components/Nav.tsx << 'EOF_NAV'
import Link from 'next/link';
import { auth } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { CheckInButton } from './CheckInButton';
import { UserMenu } from './UserMenu';
import { NotificationBell } from './NotificationBell';
import { NavLinks } from './NavLinks';
import { MobileMenu } from './MobileMenu';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  const isHand = session.user.role === 'FARM_HAND';

  return (
    <header className="sticky top-0 z-40 w-full bg-white border-b border-slate-200 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        
        {/* Left (Mobile Menu + Logo) */}
        <div className="flex items-center gap-2 shrink-0">
          <MobileMenu user={session.user} />
          <Link href="/dashboard" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white font-bold text-sm">G</div>
            <span className="font-bold text-slate-900 hidden sm:block">Gusto Ops</span>
          </Link>
        </div>
        
        {/* Center (Desktop Nav) */}
        <div className="hidden md:flex flex-1 justify-center">
          <NavLinks role={session.user.role} />
        </div>

        {/* Right (Actions) */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {isHand && <div className="hidden md:block"><CheckInButton /></div>}
          <NotificationBell />
          <OfflineBadge />
          <div className="hidden md:block">
            <UserMenu user={session.user as any} />
          </div>
        </div>
      </div>
    </header>
  );
}
EOF_NAV

# 3. Fix MobileMenu (Proper fixed overlay, fully covering screen)
cat > src/app/components/MobileMenu.tsx << 'EOF_MOBILE'
'use client';
import { useState } from 'react';
import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { NavLinks } from './NavLinks';
import { CheckInButton } from './CheckInButton';

export function MobileMenu({ user }: { user: any }) {
  const [isOpen, setIsOpen] = useState(false);
  const closeMenu = () => setIsOpen(false);
  const initials = user.name?.split(' ').map((n: string) => n[0]).join('').slice(0, 2).toUpperCase();
  const isHand = user.role === 'FARM_HAND';

  return (
    <>
      <button onClick={() => setIsOpen(true)} className="md:hidden p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg">
        <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {isOpen && (
        <div className="fixed inset-0 z-50">
          {/* Backdrop */}
          <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={closeMenu} />
          
          {/* Drawer */}
          <div className="absolute inset-y-0 left-0 w-72 max-w-[80vw] bg-white h-full shadow-2xl flex flex-col animate-slide-in-left">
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
              <button onClick={closeMenu} className="p-2 text-slate-400 hover:bg-slate-100 rounded-lg">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {isHand && <div className="mb-4"><CheckInButton /></div>}
              <NavLinks role={user.role} vertical onClick={closeMenu} />
            </div>

            <div className="p-4 border-t border-slate-100">
              <button onClick={() => signOut({ callbackUrl: '/login' })} className="flex items-center justify-center w-full gap-2 px-4 py-3 rounded-xl text-sm font-medium text-rose-600 bg-rose-50 hover:bg-rose-100">
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
EOF_MOBILE

# 4. Add missing animation to CSS
cat >> src/app/globals.css << 'EOF_ANIM'
@keyframes slide-in-left {
  from { transform: translateX(-100%); }
  to { transform: translateX(0); }
}
.animate-slide-in-left {
  animation: slide-in-left 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
EOF_ANIM

echo "▶ Running typecheck..."
npm run typecheck