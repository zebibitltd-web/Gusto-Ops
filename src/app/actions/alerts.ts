'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function acknowledgeAlert(alertId: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in required');

  const alert = await prisma.alert.findUnique({
    where: { id: alertId },
    include: { batch: { include: { pond: { select: { siteId: true } } } } },
  });
  if (!alert) return err('not_found', 'Alert not found');
  if (alert.farmId && alert.farmId !== scope.farmId) return err('forbidden', 'Wrong farm');
  if (alert.batch && !scope.siteIds.includes(alert.batch.pond.siteId)) {
    return err('forbidden', 'Wrong site');
  }
  // REMOVED: The Farm Hand restriction. Anyone can dismiss alerts they can see.
  
  if (alert.acknowledgedAt) return ok({ id: alertId });

  try {
    await prisma.alert.update({
      where: { id: alertId },
      data: { acknowledgedById: scope.userId, acknowledgedAt: new Date() },
    });
    await audit('Alert', alertId, 'acknowledge', scope.userId, null, null);
    revalidatePath('/alerts');
    revalidatePath('/dashboard');
    return ok({ id: alertId });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function acknowledgeAllAlerts(): Promise<ActionResult<{ count: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in required');

  try {
    const r = await prisma.alert.updateMany({
      where: {
        acknowledgedAt: null,
        // Batch alerts for the user's sites, plus farm-level alerts (e.g. low stock) that the bell also counts.
        OR: [
          { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
          { farmId: scope.farmId, batchId: null },
        ],
      },
      data: { acknowledgedById: scope.userId, acknowledgedAt: new Date() },
    });
    revalidatePath('/alerts');
    revalidatePath('/dashboard');
    return ok({ count: r.count });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
