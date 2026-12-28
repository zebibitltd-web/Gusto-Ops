import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BatchesClient } from './BatchesClient';
import { AssignCodesButton } from './AssignCodesButton';
import { todayFarm } from '@/lib/utils/date';

export const dynamic = 'force-dynamic';

export default async function BatchesPage({ 
  searchParams 
}: { 
  searchParams: Promise<{ status?: string; page?: string; q?: string }> 
}) {
  const { status, page, q } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const filter = status || 'active';
  const currentPage = Math.max(1, Number(page) || 1);
  const PAGE_SIZE = 20;
  const skip = (currentPage - 1) * PAGE_SIZE;

  // Test/demo batches stay in the database for history but are hidden from lists.
  let whereClause: any = { pond: { site: { id: { in: scope.siteIds } } }, isTest: false };
  
  if (filter === 'active') whereClause.status = { in: ['ACTIVE', 'HARVESTING'] };
  if (filter === 'closed') whereClause.status = { in: ['CLOSED', 'ARCHIVED'] };

  if (q) {
    whereClause.OR = [
      { cohortCode: { contains: q, mode: 'insensitive' } },
      { pond: { code: { contains: q, mode: 'insensitive' } } }
    ];
  }

  const [batches, total, missingCodes] = await Promise.all([
    prisma.batch.findMany({
      where: whereClause,
      include: { pond: { include: { site: true } } },
      orderBy: { createdAt: 'desc' },
      skip,
      take: PAGE_SIZE,
    }),
    prisma.batch.count({ where: whereClause }),
    prisma.batch.count({ where: { pond: { siteId: { in: scope.siteIds } }, OR: [{ cohortCode: null }, { cohortCode: '' }] } }),
  ]);

  // Map data to a plain object for the Client Component
  const items = batches.map(b => ({
    id: b.id,
    pondCode: b.pond.code,
    siteCode: b.pond.site.code,
    status: b.status,
    stockingDate: b.stockingDate.toISOString(),
    fingerlingsStocked: b.fingerlingsStocked,
    feedBrand: b.feedBrand,
    proteinPct: b.proteinPct,
    cohortCode: b.cohortCode,
    day: Math.floor((todayFarm().getTime() - new Date(b.stockingDate).getTime()) / 86400000) + 1,
  }));

  return (
    <div className="space-y-6 animate-fade-in max-w-6xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Batches</h1>
          <p className="page-subtitle">Grow-out cycles across your ponds</p>
        </div>
        {scope.role !== 'FARM_HAND' && (
          <div className="flex flex-wrap gap-2">
            <Link href="/batches/scorecard" className="btn-secondary">Scorecard</Link>
            <Link href="/batches/sort" className="btn-secondary">Combined sort</Link>
            <Link href="/batches/new" className="btn">+ New batch</Link>
          </div>
        )}
      </div>

      {scope.role !== 'FARM_HAND' && missingCodes > 0 && <AssignCodesButton count={missingCodes} />}

      <BatchesClient 
        batches={items}
        total={total}
        currentPage={currentPage}
        totalPages={Math.ceil(total / PAGE_SIZE)}
        filter={filter}
        query={q || ''}
        canManage={scope.role !== 'FARM_HAND'}
      />
    </div>
  );
}
