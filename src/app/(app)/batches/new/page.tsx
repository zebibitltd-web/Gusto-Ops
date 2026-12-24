import { pondDisplayStatus } from '@/lib/pond-status';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { NewBatchClient } from './NewBatchClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function NewBatchPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  if (session.user.role === 'FARM_HAND') redirect('/batches');

  const [ponds, feedProducts] = await Promise.all([
    prisma.pond.findMany({
      where: { site: { farmId: session.user.farmId, active: true } },
      include: { site: true, batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } }, select: { id: true } } },
      orderBy: { code: 'asc' },
    }),
    prisma.feedProduct.findMany({
      where: { farmId: session.user.farmId },
      orderBy: { name: 'asc' },
    })
  ]);

  return (
    <div className="space-y-4 max-w-lg animate-fade-in">
      <BackButton href={"/batches"} label="Batches" />
      <div className="page-header">
        <div>
          <h1 className="page-title">New batch</h1>
          <p className="page-subtitle">Start a new grow-out cycle on an empty pond</p>
        </div>
      </div>
      <NewBatchClient
        // FIX: We are now passing the status property
        ponds={ponds.map(p => ({ id: p.id, code: p.code, siteCode: p.site.code, hasActiveBatch: p.batches.length > 0, status: pondDisplayStatus({ status: p.status, restingUntil: p.restingUntil }, p.batches.length) }))}
        feedProducts={feedProducts}
      />
    </div>
  );
}
