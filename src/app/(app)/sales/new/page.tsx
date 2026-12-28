import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { SaleForm } from '@/app/components/forms/SaleForm';
import { redirect } from 'next/navigation';
import { QuickAddBuyer } from '@/app/components/forms/QuickAddBuyer';
import { BackButton } from '@/app/components/ui/BackButton';
import { getFeedSettings } from '@/server/services/feed-settings.service';

export const dynamic = 'force-dynamic';

export default async function NewSalePage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const [buyers, batches, sites, settings] = await Promise.all([
    prisma.buyer.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } }),
    prisma.batch.findMany({ 
      where: { pond: { site: { farmId: scope.farmId } }, status: { in: ['HARVESTING', 'ACTIVE'] } },
      include: { pond: true, onboarding: { select: { actualMeanWeightG: true } }, checks: { orderBy: { dayNumber: 'desc' }, take: 1, select: { meanWeightG: true } } },
    }),
    prisma.site.findMany({ where: { farmId: scope.farmId }, orderBy: { name: 'asc' } }),
    getFeedSettings(scope.farmId),
  ]);

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <BackButton href={"/sales"} label="Sales" />
      <div className="page-header"><h1 className="page-title">New sale</h1></div>
      
      {buyers.length === 0 ? (
        <div className="card p-6">
          <p className="text-sm text-slate-600 mb-3">No buyers exist yet. Add one below.</p>
          <QuickAddBuyer />
        </div>
      ) : (
        <div className="space-y-4">
          <SaleForm 
            batches={batches.map(b => ({ id: b.id, label: `${b.pond.code} · ${b.cohortCode || b.id.slice(0,6).toUpperCase()}`, stage: b.stage, lastWeightG: b.checks[0]?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG }))} 
            buyers={buyers.map(b => ({ id: b.id, name: b.name, creditLimit: b.creditLimit }))} 
            sites={sites.map(s => ({ id: s.id, name: s.name }))}
            canOverride={scope.role !== 'FARM_HAND'}
            juvenilePriceHint={settings.juvenilePriceBenchmark}
          />
          <div className="text-center"><QuickAddBuyer /></div>
        </div>
      )}
    </div>
  );
}
