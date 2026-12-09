import Link from 'next/link';
import { auth } from '@/auth';
import { OfflineBadge } from './OfflineBadge';
import { UserMenu } from './UserMenu';
import { NotificationBell } from './NotificationBell';
import { MobileMenu } from './MobileMenu';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;

  return (
    // FIXED: Added bg-white/80 and backdrop-blur-md for the frosted glass effect
    <header className="sticky top-0 z-30 w-full bg-white/80 backdrop-blur-md border-b border-slate-200/80 shadow-sm shrink-0 transition-all duration-300">
      <div className="h-16 flex items-center justify-between px-4 sm:px-6 gap-4">
        
        {/* Mobile Only: Hamburger Menu + Logo */}
        <div className="flex items-center gap-2 md:hidden">
          <MobileMenu user={session.user} />
          <Link href="/dashboard" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white font-bold text-sm">G</div>
            <span className="font-bold text-slate-900">Gusto Ops</span>
          </Link>
        </div>

        {/* Desktop: Empty Left Space (Sidebar handles nav) */}
        <div className="hidden md:block" />

        {/* Right Side Actions */}
        <div className="flex items-center gap-3 sm:gap-4">
          <NotificationBell />
          <OfflineBadge />
          <UserMenu user={session.user as any} />
        </div>
      </div>
    </header>
  );
}
