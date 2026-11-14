'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
export async function getNotifications() {
  const scope = await getSessionScope();
  if (!scope) return null;
  const [alerts, memos, pendingSales] = await Promise.all([
    prisma.alert.count({ where: { acknowledgedAt: null, batch: { pond: { site: { id: { in: scope.siteIds } } } } } }),
    prisma.memo.count({ where: { toUserId: scope.userId, readAt: null } }),
    scope.role !== 'FARM_HAND' ? prisma.sale.count({ where: { status: 'PENDING_APPROVAL', batch: { pond: { site: { id: { in: scope.siteIds } } } } } }) : 0
  ]);
  return { alerts, memos, pendingSales };
}
