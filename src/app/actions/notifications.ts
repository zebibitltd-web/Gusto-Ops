'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export async function getNotifications() {
  const scope = await getSessionScope();
  if (!scope) return null;

  const now = new Date();
  
  // Tasks due within 5 days from now
  const fiveDaysFromNow = new Date(now);
  fiveDaysFromNow.setDate(now.getDate() + 5);
  
  // Tasks that became overdue up to 3 days ago
  const threeDaysAgo = new Date(now);
  threeDaysAgo.setDate(now.getDate() - 3);

  const [alerts, memos, pendingSales, tasks] = await Promise.all([
    prisma.alert.count({ 
      where: { acknowledgedAt: null, batch: { pond: { site: { id: { in: scope.siteIds } } } } } 
    }),
    prisma.memo.count({ 
      where: { toUserId: scope.userId, readAt: null } 
    }),
    scope.role !== 'FARM_HAND' 
      ? prisma.sale.count({ 
          where: { status: 'PENDING_APPROVAL', batch: { pond: { site: { id: { in: scope.siteIds } } } } } 
        })
      : 0,
    prisma.task.count({
      where: {
        assignedToId: scope.userId,
        status: { in: ['PENDING', 'OVERDUE'] },
        dueAt: {
          gte: threeDaysAgo,
          lte: fiveDaysFromNow,
        },
      },
    }),
  ]);

  return { alerts, memos, pendingSales, tasks };
}
