import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { dailyRation } from '@/lib/automation/ration';
import { mealPlan, classifyFeed } from '@/lib/automation/feed-plan';
import { getBatchFeedState } from './batch-state.service';

/**
 * Re-compute plan, target and feed status of recent logs with the current rules (weight band, temperature,
 * farm factor and tolerance). Used to fix entries that were judged against an earlier, wrongly scaled plan:
 * a reason that was only requested because of that plan is cleared when the entry is actually normal.
 */
export async function reevaluateFeedLogs(siteIds: string[], sinceDays: number, userId: string) {
  const since = new Date(Date.now() - sinceDays * 86_400_000);
  const logs = await prisma.dailyLog.findMany({
    where: { date: { gte: since }, batch: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { siteId: { in: siteIds } } } },
    include: { batch: { select: { id: true, feedSchedules: true, feedHolds: true } } },
    orderBy: { date: 'asc' },
  });

  const stateCache = new Map<string, Awaited<ReturnType<typeof getBatchFeedState>>>();
  let changed = 0, toNormal = 0;
  const changes: { id: string; before: Record<string, unknown>; after: Record<string, unknown> }[] = [];
  for (const l of logs) {
    const day = new Date(`${l.date.toISOString().slice(0, 10)}T12:00:00.000Z`);
    const key = `${l.batchId}|${l.date.toISOString().slice(0, 10)}`;
    let state = stateCache.get(key);
    if (!state) { state = await getBatchFeedState(l.batchId, day); stateCache.set(key, state); }
    const ration = l.waterTempC != null
      ? dailyRation({ biomassKg: state.biomassKg, weightG: state.weight.weightG, tempC: l.waterTempC, factor: state.factor })
      : state.ration;
    const mp = mealPlan({ date: day, meal: l.meal, schedules: l.batch.feedSchedules, holds: l.batch.feedHolds, ration: { targetDailyKg: ration.targetDailyKg, referenceDailyKg: ration.referenceDailyKg } });
    const status = classifyFeed({ actualKg: l.feedActualKg ?? 0, planKg: mp.planKg, tolerance: state.settings.shortfallTolerance });
    const reason = status === 'NORMAL' ? null : l.feedReason;
    if (status !== l.feedStatus || reason !== l.feedReason || Math.abs((l.feedPlanKg ?? 0) - mp.planKg) > 0.005 || Math.abs((l.feedTargetKg ?? 0) - mp.targetKg) > 0.005) {
      await prisma.dailyLog.update({ where: { id: l.id }, data: { feedPlanKg: mp.planKg, feedTargetKg: mp.targetKg, feedStatus: status, feedReason: reason } });
      changed++;
      changes.push({
        id: l.id,
        before: { status: l.feedStatus, reason: l.feedReason, plan: l.feedPlanKg, target: l.feedTargetKg },
        after: { status, reason, plan: mp.planKg, target: mp.targetKg },
      });
      if (status === 'NORMAL' && l.feedStatus !== 'NORMAL') toNormal++;
    }
  }
  await audit('DailyLog', 'bulk', 'reevaluate_feed', userId, null, { sinceDays, checked: logs.length, changed, toNormal, changes: changes.slice(0, 500) });
  return { checked: logs.length, changed, toNormal };
}
