import Link from 'next/link';
import { auth } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { NavLink } from './NavLink';
import { SignOutButton } from './SignOutButton';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  const role = session.user.role;
  const isOwner = role === 'OWNER';
  const isManagerOrOwner = role === 'OWNER' || role === 'MANAGER';
  const canInputs = role !== 'FARM_HAND';

  return (
    <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-200/70">
      <div className="max-w-7xl mx-auto px-6 py-3 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2 flex-shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-sm shadow-sm">
            G
          </div>
          <span className="font-semibold text-slate-900 tracking-tight">Gusto Ops</span>
        </Link>
        <nav className="flex items-center gap-0.5 text-sm overflow-x-auto">
          <NavLink href="/dashboard">Dashboard</NavLink>
          <NavLink href="/batches">Batches</NavLink>
          <NavLink href="/tasks">Tasks</NavLink>
          {canInputs && <NavLink href="/inputs">Inputs</NavLink>}
          <NavLink href="/sales">Sales</NavLink>
          {isManagerOrOwner && <NavLink href="/buyers">Buyers</NavLink>}
          <NavLink href="/alerts">Alerts</NavLink>
          {isOwner && (
            <>
              <div className="w-px h-5 bg-slate-200 mx-2 flex-shrink-0" />
              <NavLink href="/admin">Admin</NavLink>
            </>
          )}
        </nav>
        <div className="ml-auto flex items-center gap-3 flex-shrink-0">
          <OfflineBadge />
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-slate-100 to-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700 border border-slate-200/70">
              {session.user.name?.slice(0, 1).toUpperCase()}
            </div>
            <div className="text-xs leading-tight hidden sm:block">
              <div className="font-medium text-slate-900">{session.user.name}</div>
              <div className="text-slate-500">{session.user.role}</div>
            </div>
          </div>
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
