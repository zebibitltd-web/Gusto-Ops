import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { appError } from '@/lib/api-error';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { isLikelyDuplicateHarvest, checkHarvestCount, harvestWeightCheck } from '@/lib/finance/sale-guards';
import { lineAmount } from '@/lib/finance/money';
import { getBatchFeedState } from './batch-state.service';
import { resolveFishCount, ESTIMATED_COUNT_NOTE } from './fish-count';

export interface HarvestInput {
  batchId: string; date: string; type: 'PARTIAL' | 'FINAL';
  method?: string; /** Leave out when sold by weight: it is estimated from the average weight. */ fishCount?: number; liveWeightKg: number;
  deliveredWeightKg?: number; harvestMortalityCount?: number; cullWeightKg?: number;
  lines: { gradeCode: string; count: number; weightKg: number; unitPrice: number }[];
  photoUrl?: string; clientId?: string;
  confirmDuplicate?: boolean;
  /** The person confirmed the average fish weight, although it is far from the batch's latest weigh-in. */
  confirmWeight?: boolean;
}

export async function recordHarvest(input: HarvestInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw Object.assign(new Error('This batch is closed and no longer accepts new records.'), { status: 409 });

  const lineSum = input.lines.reduce((a, l) => a + l.weightKg, 0);
  if (Math.abs(lineSum - input.liveWeightKg) > Math.max(input.liveWeightKg * 0.01, 0.5)) {
    throw Object.assign(new Error('Grade weights must sum to live weight (±1%)'), { status: 400 });
  }

  if (input.clientId) {
    const existing = await prisma.harvestEvent.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const fc = await resolveFishCount(input.batchId, input.liveWeightKg, input.fishCount);
  const fishCount = fc.count;

  // Double-recording guard: same batch, day, fish count and weight.
  if (!input.confirmDuplicate) {
    const sameDay = await prisma.harvestEvent.findMany({
      where: { batchId: input.batchId, date: { gte: new Date(`${input.date.slice(0, 10)}T00:00:00.000Z`), lt: new Date(new Date(`${input.date.slice(0, 10)}T00:00:00.000Z`).getTime() + 86_400_000) } },
      select: { date: true, fishCount: true, liveWeightKg: true },
    });
    const incoming = { date: new Date(input.date), fishCount, liveWeightKg: input.liveWeightKg };
    if (sameDay.some(h => isLikelyDuplicateHarvest(incoming, h))) {
      throw appError(409, 'DUPLICATE', 'A harvest with the same date, fish count and weight is already recorded for this batch. If this is a second, separate harvest, confirm below.');
    }
    // Counting guard: cannot harvest more fish than are believed to remain.
    const baseline = await getBatchBaseline(input.batchId);
    if (baseline) {
      const c = checkHarvestCount(baseline.survivors, fishCount, input.harvestMortalityCount ?? 0);
      if (!c.ok) throw appError(409, 'OVERCOUNT', c.message ?? 'Fish count is higher than the fish remaining.');
    }
  }

  const avgWeightG = (input.liveWeightKg * 1000) / Math.max(fishCount, 1);

  // Plausibility: the average fish weight against the batch's latest weigh-in (a slipped digit in a count or weight).
  if (!input.confirmWeight && !fc.estimated) {
    const st = await getBatchFeedState(input.batchId).catch(() => null);
    const w = harvestWeightCheck(avgWeightG, st?.weight.weightG ?? null, input.type);
    if (!w.ok) throw appError(409, 'WEIGHT_CHECK', w.message ?? 'Check the fish count and weight.');
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const h = await tx.harvestEvent.create({
        data: {
          clientId: input.clientId ?? null,
          batchId: input.batchId, date: new Date(input.date), type: input.type, method: input.method,
          fishCount, liveWeightKg: input.liveWeightKg, notes: fc.estimated ? ESTIMATED_COUNT_NOTE : null,
          deliveredWeightKg: input.deliveredWeightKg ?? null, avgWeightG,
          harvestMortalityCount: input.harvestMortalityCount ?? 0,
          cullWeightKg: input.cullWeightKg ?? 0,
          photoUrl: input.photoUrl ?? null, enteredById: userId,
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: lineAmount(l.weightKg, l.unitPrice) })) },
        },
      });

      // G4 Fix: Do not regress batch status if already CLOSED. Only set HARVESTING if currently ACTIVE.
      if (batch.status === 'ACTIVE') {
        await tx.batch.update({
          where: { id: input.batchId },
          data: { status: 'HARVESTING' },
        });
      }

      await audit('HarvestEvent', h.id, 'create', userId, null, h, undefined, tx);
      return h;
    });
    // No fish left: the batch should be closed once its sales are recorded (closing earlier would freeze revenue at what is entered now).
    const after = await getBatchBaseline(input.batchId).catch(() => null);
    const suggestClose = !!after && after.survivors <= Math.max(5, Math.round(batch.fingerlingsStocked * 0.002));
    return Object.assign(created, { suggestClose });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.harvestEvent.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
