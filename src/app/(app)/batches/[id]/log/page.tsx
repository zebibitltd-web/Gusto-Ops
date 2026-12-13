import { LogForm, type LogPlan } from '@/app/components/forms/LogForm';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { daysBetween, todayUTC } from '@/lib/utils/date';
import { mealPlan } from '@/lib/automation/feed-plan';

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batch = await prisma.batch.findUnique({
    where: { id },
    select: { stockingDate: true, pond: { select: { siteId: true } }, feedSchedules: true, feedHolds: true },
  });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) notFound();

  const feeds = await prisma.feedProduct.findMany({ where: { farmId: scope.farmId }, orderBy: { name: 'asc' } });

  const today = todayUTC();
  const dayNumber = Math.max(1, daysBetween(batch.stockingDate, today) + 1);
  const am = mealPlan({ dayNumber, date: today, meal: 'AM', schedules: batch.feedSchedules, holds: batch.feedHolds });
  const pm = mealPlan({ dayNumber, date: today, meal: 'PM', schedules: batch.feedSchedules, holds: batch.feedHolds });
  const plan: LogPlan = {
    AM: { scheduled: am.scheduled, planKg: am.planKg, targetKg: am.targetKg },
    PM: { scheduled: pm.scheduled, planKg: pm.planKg, targetKg: pm.targetKg },
    hold: { state: am.hold.state, reason: am.hold.reason },
  };

  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <div className="page-header"><h1 className="page-title">Daily log</h1></div>
      <LogForm batchId={id} feeds={feeds} plan={plan} />
    </div>
  );
}
