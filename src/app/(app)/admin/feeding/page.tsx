import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { FeedingSettingsClient } from './FeedingSettingsClient';
import { getFeedSettings } from '@/server/services/feed-settings.service';
import { scheduleInForce, MEALS_LABEL } from '@/lib/automation/feed-plan';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function FeedingSettingsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const [settings, batches] = await Promise.all([
    getFeedSettings(scope.farmId),
    prisma.batch.findMany({
      where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { siteId: { in: scope.siteIds } }, isTest: false },
      select: { id: true, stage: true, pond: { select: { code: true, site: { select: { code: true } } } }, feedSchedules: true },
      orderBy: [{ pond: { site: { code: 'asc' } } }, { pond: { code: 'asc' } }],
    }),
  ]);
  const now = new Date();
  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header"><div><h1 className="page-title">Feeding settings</h1><p className="page-subtitle">Farm defaults on top of the FAO catfish references</p></div></div>
      <FeedingSettingsClient
        settings={{ ...settings, fcrScenarios: settings.fcrScenarios.join(', ') }}
        batches={batches.map(b => {
          const s = scheduleInForce(b.feedSchedules, now);
          return { id: b.id, label: `${b.pond.site.code} · ${b.pond.code}`, stage: b.stage, schedule: `${MEALS_LABEL[s.meals]}${s.meals === 'BOTH' ? ` (${Math.round(s.amSharePct)}/${Math.round(100 - s.amSharePct)})` : ''}${s.rationPct !== 100 ? ` · ${s.rationPct}%` : ''}` };
        })}
      />
    </div>
  );
}
