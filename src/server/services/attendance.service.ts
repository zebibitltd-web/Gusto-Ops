import { prisma } from '@/lib/prisma';
import { todayFarm } from '@/lib/utils/date';
import { clampDeviceTime } from '@/lib/finance/device-time';

interface Scope { userId: string; siteId?: string | null; siteIds: string[] }
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

/** Check in (first tap of the day wins; a resend never moves the time). `at` is the device time when it was done offline. */
export async function recordCheckIn(scope: Scope, at?: string | null) {
  const siteId = scope.siteId || scope.siteIds[0];
  if (!siteId) throw fail(400, 'You are not assigned to a site.');
  const when = clampDeviceTime(at);
  return prisma.attendanceLog.upsert({
    where: { userId_date: { userId: scope.userId, date: todayFarm() } },
    create: { userId: scope.userId, siteId, date: todayFarm(), checkInAt: when, recordedById: scope.userId },
    update: {},
  });
}

export async function recordCheckOut(scope: Scope, at?: string | null) {
  const log = await prisma.attendanceLog.update({
    where: { userId_date: { userId: scope.userId, date: todayFarm() } },
    data: { checkOutAt: clampDeviceTime(at) },
  }).catch(() => null);
  if (!log) throw fail(404, 'Not checked in today');
  return log;
}
