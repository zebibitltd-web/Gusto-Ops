import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { computeSurvivors, onboardingLoss } from '@/lib/automation/survivors';
import { pondDisplayStatus } from '@/lib/pond-status';
import { TransferClient } from './TransferClient';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { getFeedSettings } from '@/server/services/feed-settings.service';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function TransferPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect(`/batches/${id}`);

  const batch = await prisma.batch.findUnique({
    where: { id },
    include: { pond: { include: { site: true } }, onboarding: { select: { priorDeaths: true, actualSurvivors: true } } },
  });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) notFound();
  if (batch.status !== 'ACTIVE' && batch.status !== 'HARVESTING') redirect(`/batches/${id}`);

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
    prisma.harvestEvent.aggregate({ where: { batchId: id }, _sum: { fishCount: true, harvestMortalityCount: true } }),
  ]);

  // Same formula as the transfer action, so the number shown is the number the server will accept.
  const baseline = await getBatchBaseline(id);
  const available = baseline?.survivors ?? computeSurvivors({
    stocked: batch.fingerlingsStocked, transferredOut: batch.fishTransferredOut,
    deathsRecorded: (deathsAgg._sum.deaths ?? 0) + onboardingLoss(batch.fingerlingsStocked, batch.onboarding),
    harvestedFish: harvestAgg._sum.fishCount ?? 0, harvestMortality: harvestAgg._sum.harvestMortalityCount ?? 0,
  });
  const avgWeight = latestCheck?.meanWeightG ?? batch.avgStartWeightG;

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Transfer fish</h1>
          <p className="page-subtitle">Move some fish from this batch to an empty pond to start a new batch</p>
        </div>
      </div>
      <div className="card p-4 bg-sky-50 border-sky-200 text-sm text-sky-800">
        <strong>{available} fish available</strong> in this batch (avg {avgWeight.toFixed(0)} g).
        Moved fish start a new batch in the destination pond. If every fish is moved, this batch closes automatically.
      </div>
      <TransferClient
        fromBatchId={id}
        available={available}
        defaultAvgWeightG={avgWeight}
        ponds={emptyPonds.map(p => ({ id: p.id, code: p.code, siteCode: p.site.code, restingUntil: pondDisplayStatus(p, 0) === 'RESTING' ? p.restingUntil!.toISOString().slice(0, 10) : null }))}
        nursery={batch.stage === 'NURSERY'}
        graduationG={(await getFeedSettings(scope.farmId)).targetWeightNurseryG}
      />
    </div>
  );
}
