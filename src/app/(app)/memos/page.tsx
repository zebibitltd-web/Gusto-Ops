import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { memoThreadWhere } from '@/lib/memo-access';
import { MemoClient } from './MemoClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function MemosPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  // Fetch threads relevant to the user's role and farm
  const threads = await prisma.memoThread.findMany({
    where: memoThreadWhere(scope),
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { fromUser: { select: { name: true } } }
      }
    },
    orderBy: { updatedAt: 'desc' },
  });

  const sites = await prisma.site.findMany({ where: { farmId: scope.farmId, id: { in: scope.siteIds } }, select: { id: true, name: true } });

  return (
    <div className="h-[calc(100vh-14rem)] md:h-[calc(100vh-8rem)] animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" mobileOnly />
      <MemoClient 
        initialThreads={threads} 
        currentUserId={scope.userId} 
        sites={sites} 
        role={scope.role}
      />
    </div>
  );
}
