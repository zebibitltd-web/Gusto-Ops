'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { todayFarm } from '@/lib/utils/date';
import { revalidatePath } from 'next/cache';

export async function checkIn(): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  
  const targetSiteId = scope.siteId || scope.siteIds[0];
  if (!targetSiteId) return err('validation', 'You are not assigned to a site.');

  const today = todayFarm();
  
  const log = await prisma.attendanceLog.upsert({
    where: { userId_date: { userId: scope.userId, date: today } },
    create: { userId: scope.userId, siteId: targetSiteId, date: today, checkInAt: new Date(), recordedById: scope.userId },
    update: {}, // a second tap must not move the first check-in time
  });
  
  revalidatePath('/dashboard');
  revalidatePath('/team/performance');
  return ok({ id: log.id });
}

export async function checkOut(): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const today = todayFarm();
  
  const log = await prisma.attendanceLog.update({
    where: { userId_date: { userId: scope.userId, date: today } },
    data: { checkOutAt: new Date() },
  }).catch(() => null);
  
  if (!log) return err('not_found', 'Not checked in today');
  revalidatePath('/dashboard');
  revalidatePath('/team/performance');
  return ok({ id: log.id });
}
