'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { checkHarvestCount, harvestWeightCheck } from '@/lib/finance/sale-guards';
import { resolveFishCount, ESTIMATED_COUNT_NOTE } from '@/server/services/fish-count';
import { getBatchFeedState } from '@/server/services/batch-state.service';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

/**
 * For an own-farm sale that was recorded without a harvest (sold straight from the pond):
 * create the matching PARTIAL harvest from the sale's own lines and link the two, so harvested and sold weights agree.
 */
export async function createHarvestFromSale(input: unknown): Promise<ActionResult<{ harvestId: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = z.object({
    saleId: z.string(), fishCount: z.number().int().positive().max(10_000_000).optional(),
    harvestMortalityCount: z.number().int().nonnegative().optional(), confirmCount: z.boolean().optional(), confirmWeight: z.boolean().optional(),
  }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const sale = await prisma.sale.findUnique({ where: { id: p.data.saleId }, include: { lines: true, batch: { include: { pond: true } } } });
  if (!sale || !sale.batch || !scope.siteIds.includes(sale.batch.pond.siteId)) return err('not_found', 'Sale not found');
  if (sale.saleType !== 'OWN_FARM') return err('validation', 'Only own-farm sales can be linked to a harvest');
  if (sale.harvestId) return err('conflict', 'This sale is already linked to a harvest');
  if (sale.status === 'REJECTED') return err('validation', 'This sale was rejected');
  if (sale.batch.status === 'CLOSED' || sale.batch.status === 'ARCHIVED') return err('conflict', 'This batch is closed');

  const kgNow = sale.lines.reduce((a, l) => a + l.weightKg, 0);
  let fc: { count: number; estimated: boolean };
  try { fc = await resolveFishCount(sale.batch.id, kgNow, p.data.fishCount); }
  catch (e) { return err('validation', (e as Error).message); }

  if (!fc.estimated && !p.data.confirmCount) {
    const baseline = await getBatchBaseline(sale.batch.id);
    if (baseline) {
      const c = checkHarvestCount(baseline.survivors, fc.count, p.data.harvestMortalityCount ?? 0);
      if (!c.ok) return err('overcount', c.message ?? 'Fish count is higher than the fish remaining.');
    }
  }
  if (!fc.estimated && !p.data.confirmWeight) {
    const st = await getBatchFeedState(sale.batch.id).catch(() => null);
    const w = harvestWeightCheck((kgNow * 1000) / fc.count, st?.weight.weightG ?? null, 'PARTIAL');
    if (!w.ok) return err('weight_check', w.message ?? 'Check the fish count and weight.');
  }

  try {
    const kg = sale.lines.reduce((a, l) => a + l.weightKg, 0);
    const harvest = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${sale.id} FOR UPDATE`;
      const fresh = await tx.sale.findUnique({ where: { id: sale.id }, select: { harvestId: true } });
      if (fresh?.harvestId) throw Object.assign(new Error('already linked'), { status: 409 });
      const h = await tx.harvestEvent.create({
        data: {
          batchId: sale.batch!.id, date: sale.date, type: 'PARTIAL', method: 'pond-side',
          fishCount: fc.count, liveWeightKg: kg, avgWeightG: (kg * 1000) / fc.count,
          harvestMortalityCount: p.data.harvestMortalityCount ?? 0,
          notes: fc.estimated ? `Recorded from sale ${sale.invoiceNo}. ${ESTIMATED_COUNT_NOTE}` : `Recorded from sale ${sale.invoiceNo}`, enteredById: scope.userId,
          lines: { create: sale.lines.map((l, i) => ({ gradeCode: l.gradeCode, count: i === 0 ? fc.count : 0, weightKg: l.weightKg, unitPrice: l.unitPrice, lineTotal: l.lineTotal })) },
        },
      });
      await tx.sale.update({ where: { id: sale.id }, data: { harvestId: h.id } });
      await tx.batch.updateMany({ where: { id: sale.batch!.id, status: 'ACTIVE' }, data: { status: 'HARVESTING' } });
      await audit('HarvestEvent', h.id, 'create_from_sale', scope.userId, null, { saleId: sale.id, fishCount: fc.count, kg }, undefined, tx);
      return h;
    });
    revalidatePath(`/sales/${sale.id}`);
    revalidatePath(`/batches/${sale.batch.id}`);
    revalidatePath('/analytics');
    return ok({ harvestId: harvest.id });
  } catch (e) {
    const st = (e as { status?: number }).status;
    return err(st === 409 ? 'conflict' : 'db_error', st === 409 ? 'This sale is already linked to a harvest' : 'Internal error');
  }
}

/**
 * Correct the fish count of a harvest (for example one that was estimated from weight). The harvest weight and its sales
 * do not change; the headcount, average weight and the batch's fish remaining do. Manager/Owner, audited.
 */
export async function correctHarvestFishCount(input: unknown): Promise<ActionResult<{ harvestId: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = z.object({
    harvestId: z.string(), fishCount: z.number().int().positive().max(10_000_000), reason: z.string().trim().min(3).max(300),
  }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const h = await prisma.harvestEvent.findUnique({ where: { id: p.data.harvestId }, include: { lines: { orderBy: { id: 'asc' } }, batch: { include: { pond: true } } } });
  if (!h || !scope.siteIds.includes(h.batch.pond.siteId)) return err('not_found', 'Harvest not found');
  if (h.batch.status === 'ARCHIVED') return err('conflict', 'This batch is archived');

  // The new count must fit the fish that were there: those left now plus this harvest's own old count.
  const baseline = await getBatchBaseline(h.batchId);
  if (baseline && p.data.fishCount > baseline.survivors + h.fishCount) {
    return err('validation', `The count cannot be more than the ${(baseline.survivors + h.fishCount).toLocaleString('en-US')} fish that were in the pond.`);
  }
  try {
    await prisma.$transaction(async (tx) => {
      await tx.harvestEvent.update({
        where: { id: h.id },
        data: { fishCount: p.data.fishCount, avgWeightG: (h.liveWeightKg * 1000) / p.data.fishCount, notes: `${h.notes ? h.notes + ' | ' : ''}Fish count corrected from ${h.fishCount} to ${p.data.fishCount}: ${p.data.reason}` },
      });
      if (h.lines[0]) {
        await tx.harvestLine.updateMany({ where: { harvestId: h.id }, data: { count: 0 } });
        await tx.harvestLine.update({ where: { id: h.lines[0].id }, data: { count: p.data.fishCount } });
      }
      await audit('HarvestEvent', h.id, 'correct_fish_count', scope.userId, { fishCount: h.fishCount, avgWeightG: h.avgWeightG }, { fishCount: p.data.fishCount, reason: p.data.reason }, undefined, tx);
    });
    revalidatePath(`/batches/${h.batchId}`); revalidatePath('/sales'); revalidatePath('/dashboard');
    return ok({ harvestId: h.id });
  } catch { return err('db_error', 'Internal error'); }
}
