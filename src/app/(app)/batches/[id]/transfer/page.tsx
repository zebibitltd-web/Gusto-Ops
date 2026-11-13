import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { TransferClient } from './TransferClient';

export const dynamic = 'force-dynamic';

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect(`/batches/${id}`);

  const batch = await prisma.batch.findUnique({
    where: { id },
    include: { pond: { include: { site: true } } },
  });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) notFound();
  if (batch.status !== 'ACTIVE') redirect(`/batches/${id}`);

  const [emptyPonds, latestCheck, deathsAgg, harvestAgg] = await Promise.all([
    prisma.pond.findMany({
      where: {
        siteId: { in: scope.siteIds },
        id: { not: batch.pondId },
        batches: { none: { status: { in: ['ACTIVE', 'HARVESTING'] } } },
      },
      include: { site: { select: { code: true } } },
      orderBy: { code: 'asc' },
    }),
    prisma.growthCheck.findFirst({ where: { batchId: id }, orderBy: { dayNumber: 'desc' } }),
    prisma.dailyLog.aggregate({ where: { batchId: id }, _sum: { deaths: true } }),
    prisma.harvestEvent.aggregate({ where: { batchId: id }, _sum: { fishCount: true } }),
  ]);

  const available = Math.max(
    batch.fingerlingsStocked -
    batch.fishTransferredOut -
    (deathsAgg._sum.deaths ?? 0) -
    (harvestAgg._sum.fishCount ?? 0),
    0
  );
  const avgWeight = latestCheck?.meanWeightG ?? batch.avgStartWeightG;

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <Link href={`/batches/${id}`} className="text-sm text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
        ← {batch.pond.code}
      </Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">Transfer fish</h1>
          <p className="page-subtitle">Move some fish from this batch to an empty pond to start a new batch</p>
        </div>
      </div>
      <div className="card p-4 bg-sky-50 border-sky-200 text-sm text-sky-800">
        <strong>{available} fish available</strong> in this batch (avg {avgWeight.toFixed(0)} g).
        Transferred fish start as a new batch in the destination pond with their own timeline.
      </div>
      <TransferClient
        fromBatchId={id}
        available={available}
        defaultAvgWeightG={avgWeight}
        ponds={emptyPonds.map(p => ({ id: p.id, code: p.code, siteCode: p.site.code }))}
      />
    </div>
  );
}
