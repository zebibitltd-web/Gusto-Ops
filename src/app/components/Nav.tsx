import Link from 'next/link';
import { auth } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { CheckInButton } from './CheckInButton';
import { UserMenu } from './UserMenu';
import { NotificationBell } from './NotificationBell';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  
  const isOwner = session.user.role === 'OWNER';
  const isManager = session.user.role === 'MANAGER' || isOwner;
  const isHand = session.user.role === 'FARM_HAND';

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-sm">G</div>
          <span className="font-semibold text-slate-900 hidden sm:block">Gusto Ops</span>
        </Link>
        
        <nav className="flex items-center gap-1 text-sm overflow-x-auto no-scrollbar">
          <NavLink href="/dashboard">Dashboard</NavLink>
          <NavLink href="/batches">Batches</NavLink>
          {isManager && <NavLink href="/ponds">Ponds</NavLink>}
          <NavLink href="/tasks">Tasks</NavLink>
          {isManager && <NavLink href="/sales">Sales</NavLink>}
          {isManager && <NavLink href="/inputs">Inputs</NavLink>}
          {isManager && <NavLink href="/expenses">Expenses</NavLink>}
          <NavLink href="/alerts">Alerts</NavLink>
        </nav>

        <div className="ml-auto flex items-center gap-3 shrink-0">
          {isHand && <CheckInButton />}
          <NotificationBell />
          <OfflineBadge />
          <UserMenu user={session.user as any} />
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
