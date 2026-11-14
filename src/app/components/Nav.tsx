import Link from 'next/link';
import { auth } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { CheckInButton } from './CheckInButton';
import { UserMenu } from './UserMenu';
import { NotificationBell } from './NotificationBell';
import { NavLinks } from './NavLinks';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  
  const isHand = session.user.role === 'FARM_HAND';

  return (
    <header className="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b border-slate-200/80 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-6">
        <Link href="/dashboard" className="flex items-center gap-2 shrink-0 group">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-teal-500 to-teal-700 flex items-center justify-center text-white font-bold text-sm shadow-sm group-hover:shadow-md transition-all duration-200 group-active:scale-95">G</div>
          <span className="font-bold text-slate-900 hidden sm:block tracking-tight">Gusto Ops</span>
        </Link>
        
        <NavLinks role={session.user.role} />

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
