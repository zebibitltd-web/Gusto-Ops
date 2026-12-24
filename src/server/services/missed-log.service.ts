import { prisma } from '@/lib/prisma';
import { requiredMeals, scheduleInForce, holdState, REASON_LABEL, type FeedReason } from '@/lib/automation/feed-plan';

const DAY = 86_400_000;

/**
 * Raise MISSED_LOG alerts for the given meal, but only for batches whose feeding schedule
 * actually includes that meal today (AM-only / PM-only batches are not nagged for the other one).
 */
export async function checkMissedLogs(meal: 'AM' | 'PM', deadline: string, today: Date) {
  const active = await prisma.batch.findMany({
    where: { status: { in: ['ACTIVE', 'HARVESTING'] } },
    include: { feedSchedules: true, feedHolds: true },
  });
  const due = active.filter(b => requiredMeals(scheduleInForce(b.feedSchedules, today).meals).includes(meal));
  const logged = await prisma.dailyLog.findMany({
    where: { batchId: { in: due.map(b => b.id) }, date: today, meal },
    select: { batchId: true },
  });
  const have = new Set(logged.map(l => l.batchId));
  let alerted = 0;
  for (const b of due) {
    if (have.has(b.id)) continue;
    // One missed-log alert per batch, meal and day, however many times the job runs.
    const dup = await prisma.alert.findFirst({
      where: { batchId: b.id, type: 'MISSED_LOG', message: { startsWith: `${meal} log` }, createdAt: { gte: new Date(Date.now() - 20 * 3_600_000) } },
      select: { id: true },
    });
    if (dup) continue;
    const underHold = holdState(b.feedHolds, today).state === 'HOLD';
    await prisma.alert.create({
      data: {
        batchId: b.id, type: 'MISSED_LOG', severity: 'WARNING',
        message: `${meal} log not submitted by ${deadline}${underHold ? ' (feed hold active: record 0 kg and the water readings)' : ''}`,
      },
    });
    alerted++;
  }
  return { checked: due.length, alerted };
}

/** One open alert per batch when a feed hold has been running 3+ days. */
export async function checkProlongedHolds(today: Date) {
  const open = await prisma.feedHold.findMany({
    where: { endedOn: null, batch: { status: { in: ['ACTIVE', 'HARVESTING'] } } },
  });
  let raised = 0;
  for (const h of open) {
    const days = Math.round((today.getTime() - h.startedOn.getTime()) / DAY);
    if (days < 3) continue;
    const exists = await prisma.alert.findFirst({
      where: { batchId: h.batchId, type: 'FEED_HOLD_PROLONGED', acknowledgedAt: null }, select: { id: true },
    });
    if (exists) continue;
    const why = REASON_LABEL[h.reason as FeedReason] ?? h.reason;
    await prisma.alert.create({
      data: {
        batchId: h.batchId, type: 'FEED_HOLD_PROLONGED', severity: 'WARNING',
        message: `Feed hold open for ${days} days (${why}). Check the fish, consider a weigh-in, then resume or review the hold.`,
      },
    });
    raised++;
  }
  return raised;
}

/** Missed-log alerts older than `days` are history, not action items: close them so real alerts stay visible. */
export async function expireStaleMissedLogAlerts(days = 3): Promise<number> {
  const r = await prisma.alert.updateMany({
    where: { type: 'MISSED_LOG', acknowledgedAt: null, createdAt: { lt: new Date(Date.now() - days * DAY) } },
    data: { acknowledgedAt: new Date() },
  });
  return r.count;
}
