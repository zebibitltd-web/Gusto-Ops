import Link from 'next/link';
import { auth, signOut } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { CheckInButton } from './CheckInButton';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  const isOwner = session.user.role === 'OWNER';
  const isManager = session.user.role === 'MANAGER' || isOwner;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-sm">G</div>
          <span className="font-semibold text-slate-900">Gusto Ops</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm overflow-x-auto">
          <NavLink href="/dashboard">Dashboard</NavLink>
          <NavLink href="/batches">Batches</NavLink>
          <NavLink href="/tasks">Tasks</NavLink>
          <NavLink href="/memos">Memos</NavLink>
          {isManager && <NavLink href="/team/performance">Performance</NavLink>}
          <NavLink href="/inputs">Inputs</NavLink>
          <NavLink href="/sales">Sales</NavLink>
          <NavLink href="/alerts">Alerts</NavLink>
          {isOwner && (
            <>
              <div className="w-px h-5 bg-slate-200 mx-2" />
              <NavLink href="/admin/users">Users</NavLink>
              <NavLink href="/admin/vendors">Vendors</NavLink>
            </>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <CheckInButton />
          <OfflineBadge />
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-xs font-medium text-slate-700">
              {session.user.name?.slice(0, 1).toUpperCase()}
            </div>
            <div className="text-xs leading-tight hidden sm:block">
              <div className="font-medium text-slate-900">{session.user.name}</div>
              <div className="text-slate-500">{session.user.role}</div>
            </div>
          </div>
          <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }); }}>
            <button className="btn-ghost text-xs">Sign out</button>
          </form>
        </div>
      </div>
    </header>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="px-3 py-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap">
      {children}
    </Link>
  );
}
