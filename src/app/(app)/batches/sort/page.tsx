import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { redirect } from 'next/navigation';
import { pondDisplayStatus } from '@/lib/pond-status';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { getFeedSettings } from '@/server/services/feed-settings.service';
import { lotAgeDays } from '@/lib/automation/lot';
import { BackButton } from '@/app/components/ui/BackButton';
import { SortClient } from './SortClient';

export const dynamic = 'force-dynamic';

export default async function SortPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/batches');

  const [active, emptyPonds, settings] = await Promise.all([
    prisma.batch.findMany({
      where: { status: { in: ['ACTIVE', 'HARVESTING'] }, isTest: false, pond: { siteId: { in: scope.siteIds } } },
      include: { pond: { include: { site: { select: { code: true } } } } },
      orderBy: [{ stage: 'asc' }, { stockingDate: 'asc' }],
    }),
    prisma.pond.findMany({
      where: { siteId: { in: scope.siteIds }, active: true, batches: { none: { status: { in: ['ACTIVE', 'HARVESTING'] } } } },
      include: { site: { select: { code: true } } }, orderBy: { code: 'asc' },
    }),
    getFeedSettings(scope.farmId),
  ]);
  const now = new Date();
  const batches = (await Promise.all(active.map(async b => {
    const base = await getBatchBaseline(b.id);
    return {
      id: b.id, label: b.cohortCode ?? b.id, pond: b.pond.code, site: b.pond.site.code, stage: b.stage,
      available: base?.survivors ?? 0, meanWeightG: base?.meanWeightG ?? b.avgStartWeightG, lotId: b.lotId, ageDays: lotAgeDays(b.hatchDate, now),
    };
  }))).filter(b => b.available > 0);

  return (
    <div className="space-y-4 max-w-3xl animate-fade-in">
      <BackButton href="/batches" label="Batches" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Combined sort</h1>
          <p className="page-subtitle">Count the best fish out of several ponds and keep them together in one pond as a new batch</p>
        </div>
      </div>
      <SortClient
        batches={batches}
        ponds={emptyPonds.map(p => ({ id: p.id, code: p.code, siteCode: p.site.code, restingUntil: pondDisplayStatus(p, 0) === 'RESTING' ? p.restingUntil!.toISOString().slice(0, 10) : null }))}
        graduationG={settings.targetWeightNurseryG}
      />
    </div>
  );
}
