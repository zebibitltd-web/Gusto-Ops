import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { MemoList } from './MemoList';

export const dynamic = 'force-dynamic';

export default async function MemosPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const memos = await prisma.memo.findMany({
    where: {
      OR: [
        { toUserId: scope.userId },
        { fromUserId: scope.userId },
        { siteId: { in: scope.siteIds }, toUserId: null }
      ]
    },
    include: { fromUser: { select: { name: true, role: true } }, toUser: { select: { name: true, role: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-4xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Memos</h1>
          <p className="page-subtitle">Internal notes and requests</p>
        </div>
      </div>
      <MemoList memos={memos} currentUserId={scope.userId} siteIds={scope.siteIds} />
    </div>
  );
}
