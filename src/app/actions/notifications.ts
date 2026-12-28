'use server';
import { memoThreadWhere } from '@/lib/memo-access';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { weighInStatus, harvestDayNumber } from '@/lib/automation/weigh-in-gate';
import { daysBetween, todayFarm } from '@/lib/utils/date';

export async function getNotifications() {
  const scope = await getSessionScope();
  if (!scope) return null;

  const now = new Date();
  const fiveDaysFromNow = new Date(now); fiveDaysFromNow.setDate(now.getDate() + 5);
  const threeDaysAgo = new Date(now); threeDaysAgo.setDate(now.getDate() - 3);

  const [alerts, memos, pendingSales, tasks, weighBatches] = await Promise.all([
    prisma.alert.count({
      where: {
        acknowledgedAt: null,
        OR: [
          { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
          { farmId: scope.farmId } // <--- Captures the new Low Stock farm alerts
        ]
      }
    }),
    prisma.memoMessage.count({
      where: {
        thread: memoThreadWhere(scope),
        deletedAt: null,
        NOT: { readBy: { has: scope.userId } }
      }
    }),
    scope.role !== 'FARM_HAND'
      ? prisma.sale.count({
          where: {
            status: 'PENDING_APPROVAL',
            OR: [
              { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
              { referralSiteId: { in: scope.siteIds } }
            ]
          }
        })
      : 0,
    prisma.task.count({
      where: { assignedToId: scope.userId, status: { in: ['PENDING', 'OVERDUE'] }, dueAt: { gte: threeDaysAgo, lte: fiveDaysFromNow } }
    }),
    prisma.batch.findMany({
      where: { status: { in: ['ACTIVE', 'HARVESTING'] }, pond: { siteId: { in: scope.siteIds } } },
      select: { stage: true, stockingDate: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1, select: { dayNumber: true } }, harvests: { where: { type: 'PARTIAL' }, orderBy: { date: 'desc' }, take: 1, select: { date: true } } },
    }),
  ]);

  const today = todayFarm();
  const weighIns = weighBatches.filter(b => weighInStatus({ stage: b.stage, dayNumber: Math.max(1, daysBetween(b.stockingDate, today) + 1), lastCheckDay: b.checks[0]?.dayNumber ?? null, partialHarvestDay: b.harvests[0] ? harvestDayNumber(b.stockingDate, b.harvests[0].date) : null }).state !== 'OK').length;

  return { alerts, memos, pendingSales, tasks, weighIns };
}
