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
