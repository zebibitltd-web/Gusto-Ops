'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export async function getNotifications() {
  const scope = await getSessionScope();
  if (!scope) return null;

  const now = new Date();
  const fiveDaysFromNow = new Date(now); fiveDaysFromNow.setDate(now.getDate() + 5);
  const threeDaysAgo = new Date(now); threeDaysAgo.setDate(now.getDate() - 3);

  const [alerts, memos, pendingSales, tasks] = await Promise.all([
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
        thread: {
          farmId: scope.farmId,
          OR: [{ targetRole: 'ALL' }, { targetRole: scope.role }]
        },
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
  ]);

  return { alerts, memos, pendingSales, tasks };
}
