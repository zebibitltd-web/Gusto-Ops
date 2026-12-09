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
    // FIXED: Bumped z-index to z-50, increased opacity and blur for true glass effect
    <header className="sticky top-0 z-50 w-full bg-white/70 backdrop-blur-lg border-b border-slate-200/80 shadow-sm shrink-0 transition-all duration-300">
      <div className="h-16 flex items-center justify-between px-4 sm:px-6 gap-4">
        
        {/* Mobile Only: Hamburger Menu + Logo */}
        <div className="flex items-center gap-3 md:hidden">
          <MobileMenu user={session.user} />
          <Link href="/dashboard" className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white font-bold text-sm">G</div>
          </Link>
        </div>

        {/* Desktop: Empty Left Space (Sidebar handles nav) */}
        <div className="hidden md:block" />

        {/* Right Side Actions */}
        <div className="flex items-center gap-4">
          <OfflineBadge />
          <NotificationBell />
          {/* Hide UserMenu on mobile, since it's in the hamburger drawer */}
          <div className="hidden md:block border-l border-slate-200 pl-4">
            <UserMenu user={session.user as any} />
          </div>
        </div>
      </div>
    </header>
  );
}
