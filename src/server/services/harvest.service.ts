import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export interface HarvestInput {
  batchId: string; date: string; type: 'PARTIAL' | 'FINAL';
  method?: string; fishCount: number; liveWeightKg: number;
  deliveredWeightKg?: number; harvestMortalityCount?: number; cullWeightKg?: number;
  lines: { gradeCode: string; count: number; weightKg: number; unitPrice: number }[];
  photoUrl?: string; clientId?: string;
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

  const avgWeightG = (input.liveWeightKg * 1000) / Math.max(input.fishCount, 1);

  try {
    return await prisma.$transaction(async (tx) => {
      const h = await tx.harvestEvent.create({
        data: {
          clientId: input.clientId ?? null,
          batchId: input.batchId, date: new Date(input.date), type: input.type, method: input.method,
          fishCount: input.fishCount, liveWeightKg: input.liveWeightKg,
          deliveredWeightKg: input.deliveredWeightKg ?? null, avgWeightG,
          harvestMortalityCount: input.harvestMortalityCount ?? 0,
          cullWeightKg: input.cullWeightKg ?? 0,
          photoUrl: input.photoUrl ?? null, enteredById: userId,
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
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
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.harvestEvent.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
