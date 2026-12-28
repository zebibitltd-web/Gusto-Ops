import { prisma } from '@/lib/prisma';
import { appError } from '@/lib/api-error';
import { daysBetween } from '@/lib/utils/date';
import { weighInStatus, weighInMessage, harvestDayNumber, type WeighStatus } from '@/lib/automation/weigh-in-gate';

export const WEIGH_OVERRIDE_ACTION = 'weigh_in_override';

type BatchLike = { id: string; stage: string; stockingDate: Date };

/** Weigh-in status of a batch as judged on `onDate` (the batch's own day number for that date). */
export async function getWeighInStatus(batch: BatchLike, onDate: Date): Promise<WeighStatus> {
  const last = await prisma.growthCheck.findFirst({ where: { batchId: batch.id }, orderBy: { dayNumber: 'desc' }, select: { dayNumber: true } });
  const dayNumber = Math.max(1, daysBetween(batch.stockingDate, onDate) + 1);
  const harvest = await prisma.harvestEvent.findFirst({ where: { batchId: batch.id, type: 'PARTIAL', date: { lte: onDate } }, orderBy: { date: 'desc' }, select: { date: true } });
  return weighInStatus({ stage: batch.stage, dayNumber, lastCheckDay: last?.dayNumber ?? null, partialHarvestDay: harvest ? harvestDayNumber(batch.stockingDate, harvest.date) : null });
}

/** A Manager/Owner override exists for that calendar day (YYYY-MM-DD). Valid for that one day only. */
export async function hasWeighInOverride(batchId: string, ymd: string): Promise<boolean> {
  const row = await prisma.auditLog.findFirst({
    where: { entity: 'Batch', entityId: batchId, action: WEIGH_OVERRIDE_ACTION, afterJson: { path: ['validOn'], equals: ymd } },
    select: { id: true },
  });
  return !!row;
}

/**
 * Refuse a NEW feed log when the batch's weigh-in is overdue past the grace period, unless a Manager/Owner overrode that day.
 * Correcting a log already saved for that meal is always allowed. Feeding itself is never blocked, only the record.
 */
export async function assertWeighInGate(batch: BatchLike, ymd: string, logDate: Date, meal: 'AM' | 'PM'): Promise<void> {
  const status = await getWeighInStatus(batch, logDate);
  if (!status.blocksFeedLog) return;
  if (await hasWeighInOverride(batch.id, ymd)) return;
  const existing = await prisma.dailyLog.findUnique({
    where: { batchId_date_meal: { batchId: batch.id, date: logDate, meal } }, select: { id: true },
  });
  if (existing) return;
  throw appError(409, 'WEIGH_IN_REQUIRED', weighInMessage(status));
}
