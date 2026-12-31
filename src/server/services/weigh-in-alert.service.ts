import { prisma } from '@/lib/prisma';
import { daysBetween } from '@/lib/utils/date';
import { weighInStatus, weighAlertAction, harvestDayNumber } from '@/lib/automation/weigh-in-gate';

/**
 * Daily: chase late weigh-ins instead of blocking the feed log.
 * Overdue 1-4 days: one Warning for the batch. 5+ days: one Critical. Back on schedule: open alerts are closed.
 */
export async function raiseWeighInAlerts(today: Date = new Date()): Promise<{ raised: number; cleared: number }> {
  const batches = await prisma.batch.findMany({
    where: { status: { in: ['ACTIVE', 'HARVESTING'] }, isTest: false },
    select: {
      id: true, stage: true, stockingDate: true, pond: { select: { code: true } },
      checks: { orderBy: { dayNumber: 'desc' }, take: 1, select: { dayNumber: true } },
      harvests: { where: { type: 'PARTIAL' }, orderBy: { date: 'desc' }, take: 1, select: { date: true } },
      alerts: { where: { type: 'WEIGH_IN_OVERDUE', acknowledgedAt: null }, select: { id: true, severity: true } },
    },
  });
  let raised = 0, cleared = 0;
  for (const b of batches) {
    const status = weighInStatus({
      stage: b.stage, dayNumber: Math.max(1, daysBetween(b.stockingDate, today) + 1), lastCheckDay: b.checks[0]?.dayNumber ?? null,
      partialHarvestDay: b.harvests[0] ? harvestDayNumber(b.stockingDate, b.harvests[0].date) : null,
    });
    const action = weighAlertAction(status.state, b.alerts.map(a => a.severity));
    if (action === 'CLEAR') {
      await prisma.alert.updateMany({ where: { id: { in: b.alerts.map(a => a.id) } }, data: { acknowledgedAt: new Date(), actionTaken: 'Weighed: back on schedule' } });
      cleared += b.alerts.length;
    } else if (action === 'CREATE_WARNING' || action === 'CREATE_CRITICAL') {
      const late = -status.daysToDue;
      const critical = action === 'CREATE_CRITICAL';
      await prisma.alert.create({
        data: {
          batchId: b.id, type: 'WEIGH_IN_OVERDUE', severity: critical ? 'CRITICAL' : 'WARNING', actualValue: late, thresholdValue: 0,
          message: critical
            ? `${b.pond.code}: weigh-in ${late} days overdue. Rations are held at the last estimate until 20 fish are weighed.`
            : `${b.pond.code}: weigh-in ${late} day${late === 1 ? '' : 's'} overdue. Weigh 20 fish; feed logging continues as usual.`,
        },
      });
      if (critical && b.alerts.length > 0) {
        await prisma.alert.updateMany({ where: { id: { in: b.alerts.map(a => a.id) } }, data: { acknowledgedAt: new Date(), actionTaken: 'Escalated to critical' } });
      }
      raised++;
    }
  }
  return { raised, cleared };
}
