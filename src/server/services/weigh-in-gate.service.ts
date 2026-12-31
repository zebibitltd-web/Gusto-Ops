import { prisma } from '@/lib/prisma';
import { daysBetween } from '@/lib/utils/date';
import { weighInStatus, harvestDayNumber, type WeighStatus } from '@/lib/automation/weigh-in-gate';

type BatchLike = { id: string; stage: string; stockingDate: Date };

/** Weigh-in status of a batch as judged on `onDate` (the batch's own day number for that date). Informational: it never blocks a record. */
export async function getWeighInStatus(batch: BatchLike, onDate: Date): Promise<WeighStatus> {
  const last = await prisma.growthCheck.findFirst({ where: { batchId: batch.id }, orderBy: { dayNumber: 'desc' }, select: { dayNumber: true } });
  const dayNumber = Math.max(1, daysBetween(batch.stockingDate, onDate) + 1);
  const harvest = await prisma.harvestEvent.findFirst({ where: { batchId: batch.id, type: 'PARTIAL', date: { lte: onDate } }, orderBy: { date: 'desc' }, select: { date: true } });
  return weighInStatus({ stage: batch.stage, dayNumber, lastCheckDay: last?.dayNumber ?? null, partialHarvestDay: harvest ? harvestDayNumber(batch.stockingDate, harvest.date) : null });
}
