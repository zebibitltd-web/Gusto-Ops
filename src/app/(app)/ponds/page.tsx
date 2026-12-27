import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { PondsClient } from './PondsClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function PondsPage({ 
  searchParams 
}: { 
  searchParams: Promise<{ siteId?: string }> 
}) {
  const { siteId } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const sites = await prisma.site.findMany({
    where: { farmId: scope.farmId, active: true },
    include: { 
      ponds: { 
        include: { 
          batches: { 
  where: { status: { in: ['ACTIVE', 'HARVESTING'] } }, 
  take: 1,
  select: { id: true, cohortCode: true, stockingDate: true, targetCycleDays: true } 
},
          rates: { where: { isTest: false }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }], take: 12 }
        } 
      } 
    },
    orderBy: { code: 'asc' },
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" mobileOnly />
      <div className="page-header">
        <div>
          <h1 className="page-title">Ponds</h1>
          <p className="page-subtitle">Manage physical infrastructure across your sites</p>
        </div>
      </div>
      <PondsClient sites={sites} currentSiteId={siteId} />
    </div>
  );
}
