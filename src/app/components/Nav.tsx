import Link from 'next/link';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { OfflineBadge } from './OfflineBadge';
import { UserMenu } from './UserMenu';
import { NotificationBell } from './NotificationBell';
import { NavLinks } from './NavLinks';
import { MobileMenu } from './MobileMenu';

export async function Nav() {
  const session = await auth();
  if (!session?.user) return null;
  
  const farm = await prisma.farm.findUnique({ where: { id: session.user.farmId }, select: { name: true, logoUrl: true } });

  return (
    <header className="sticky top-0 z-40 w-full bg-white border-b border-slate-200 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        
        <div className="flex items-center gap-2 shrink-0">
          <MobileMenu user={session.user} />
          <Link href="/dashboard" className="flex items-center gap-2">
            {farm?.logoUrl ? (
              <img src={farm.logoUrl} alt={farm.name} className="w-8 h-8 rounded-xl object-cover border border-slate-200" />
            ) : (
              <div className="w-8 h-8 rounded-xl bg-teal-600 flex items-center justify-center text-white font-bold text-sm">G</div>
            )}
            <span className="font-bold text-slate-900 hidden sm:block">{farm?.name || 'Gusto Ops'}</span>
          </Link>
        </div>
        
        <div className="hidden md:flex flex-1 justify-center">
          <NavLinks role={session.user.role} />
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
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
