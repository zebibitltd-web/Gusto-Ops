import { LogForm, type LogPlan } from '@/app/components/forms/LogForm';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import { mealPlan } from '@/lib/automation/feed-plan';
import { getBatchFeedState } from '@/server/services/batch-state.service';
import { BackButton } from '@/app/components/ui/BackButton';
import { WeighInBanner } from '@/app/components/WeighInBanner';
import { getWeighInStatus, hasWeighInOverride } from '@/server/services/weigh-in-gate.service';
import { watDateKey, todayFarm } from '@/lib/utils/date';

export default async function LogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const batch = await prisma.batch.findUnique({
    where: { id },
    select: { id: true, stage: true, stockingDate: true, pond: { select: { siteId: true } }, feedSchedules: true, feedHolds: true },
  });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) notFound();

  const feeds = await prisma.feedProduct.findMany({ where: { farmId: scope.farmId }, orderBy: { name: 'asc' } });

  // Plan from the batch's own weight (progressive, per band), water temperature, schedule and holds.
  const [state, weighStatus] = await Promise.all([getBatchFeedState(id), getWeighInStatus(batch, todayFarm())]);
  const overridden = weighStatus.blocksFeedLog ? await hasWeighInOverride(id, watDateKey()) : false;
  const today = new Date();
  const ration = { targetDailyKg: state.ration.targetDailyKg, referenceDailyKg: state.ration.referenceDailyKg };
  const am = mealPlan({ date: today, meal: 'AM', schedules: batch.feedSchedules, holds: batch.feedHolds, ration });
  const pm = mealPlan({ date: today, meal: 'PM', schedules: batch.feedSchedules, holds: batch.feedHolds, ration });
  const shift = (m: typeof am) => ({ scheduled: m.scheduled, planKg: m.planKg, targetKg: m.targetKg, referenceKg: m.referenceKg });
  const plan: LogPlan = {
    AM: shift(am), PM: shift(pm), hold: { state: am.hold.state, reason: am.hold.reason },
    info: {
      stage: state.stage, weightG: Math.round(state.weight.weightG * 10) / 10, weightEstimated: state.weight.estimated, band: state.band,
      tempC: state.tempC, tempSource: state.tempSource, factor: state.factor, tolerance: state.settings.shortfallTolerance,
      referenceDailyKg: state.ration.referenceDailyKg, targetDailyKg: state.ration.targetDailyKg,
      pelletMm: state.pelletMm, pelletSource: state.pelletSource,
    },
  };

  return (
    <div className="space-y-4 max-w-md animate-fade-in">
      <BackButton href={`/batches/${id}`} label="Batch" />
      <div className="page-header"><h1 className="page-title">Daily log</h1></div>
      <WeighInBanner batchId={id} status={weighStatus} canOverride={scope.role !== 'FARM_HAND'} overridden={overridden} />
      <LogForm batchId={id} feeds={feeds} plan={plan} canOverride={scope.role !== 'FARM_HAND'} />
    </div>
  );
}
