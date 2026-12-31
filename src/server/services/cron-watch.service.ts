import { prisma } from '@/lib/prisma';
import { missingRuns, cronAlertMessage } from '@/lib/automation/cron-watch';

/** Missing scheduled runs right now (empty = healthy). */
export async function findMissingRuns(now = new Date()) {
  const since = new Date(now.getTime() - 4 * 86_400_000);
  const done = await prisma.cronRun.findMany({ where: { job: { in: ['missed_am', 'missed_pm'] }, createdAt: { gte: since } }, select: { job: true, dateKey: true } });
  return missingRuns(now, done);
}

/**
 * Each scheduled job calls this at its end, so the morning job notices a missed evening job and the other way round.
 * One alert per farm per 20 hours, however often it runs. A brand-new install (no runs recorded at all) is left alone.
 */
export async function raiseCronAlerts(now = new Date()): Promise<{ missing: number; alerted: number }> {
  const missing = await findMissingRuns(now);
  if (missing.length === 0) return { missing: 0, alerted: 0 };
  if ((await prisma.cronRun.count()) === 0) return { missing: missing.length, alerted: 0 };
  const farms = await prisma.farm.findMany({ select: { id: true } });
  let alerted = 0;
  for (const f of farms) {
    const dup = await prisma.alert.findFirst({
      where: { type: 'SYSTEM_CHECK', farmId: f.id, createdAt: { gte: new Date(now.getTime() - 20 * 3_600_000) } }, select: { id: true },
    });
    if (dup) continue;
    await prisma.alert.create({ data: { type: 'SYSTEM_CHECK', severity: 'WARNING', farmId: f.id, message: cronAlertMessage(missing) } });
    alerted++;
  }
  return { missing: missing.length, alerted };
}
