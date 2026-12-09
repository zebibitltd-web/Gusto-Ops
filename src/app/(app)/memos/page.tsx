import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { MemoClient } from './MemoClient';

export const dynamic = 'force-dynamic';

export default async function MemosPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  // Fetch threads relevant to the user's role and farm
  const threads = await prisma.memoThread.findMany({
    where: { 
      farmId: scope.farmId,
      OR: [
        { targetRole: 'ALL' },
        { targetRole: scope.role }
      ]
    },
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: { fromUser: { select: { name: true } } }
      }
    },
    orderBy: { updatedAt: 'desc' },
  });

  const sites = await prisma.site.findMany({ where: { farmId: scope.farmId }, select: { id: true, name: true } });

  return (
    <div className="h-[calc(100vh-8rem)] animate-fade-in">
      <MemoClient 
        initialThreads={threads} 
        currentUserId={scope.userId} 
        sites={sites} 
        role={scope.role}
      />
    </div>
  );
}
