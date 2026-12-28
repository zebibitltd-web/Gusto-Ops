'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { planCombinedSort, MAX_SORT_SOURCES } from '@/lib/automation/sort-event';
import { inheritLot } from '@/lib/automation/lot';
import { getBatchCost } from '@/server/services/cost.service';
import { transferBasis, transferShareByRatio, costSplitRatio, type CostSplit } from '@/lib/finance/transfer-cost';
import { pondDisplayStatus } from '@/lib/pond-status';
import { getBatchFeedState } from '@/server/services/batch-state.service';
import { computeCloseOut } from '@/server/services/closeout.service';
import { getFeedSettings } from '@/server/services/feed-settings.service';
import { generateBatchTasks } from '@/server/services/task.service';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

const schema = z.object({
  toPondId: z.string(),
  transferDate: z.string(),
  sources: z.array(z.object({ batchId: z.string(), fishCount: z.number().int().positive(), avgWeightG: z.number().positive() })).min(1).max(MAX_SORT_SOURCES),
  reason: z.string().trim().max(500).optional(),
  /** The person has seen the weight warning and the numbers are right (graded fish). */
  confirmWeight: z.boolean().optional(),
  restingOverrideReason: z.string().trim().min(5).max(300).optional(),
});

/**
 * Combined sort (Manager/Owner): count the best fish out of several batches and start ONE new batch from them in an empty pond.
 * Each source keeps the fish it did not give up. Cost follows the fish from every source, by count of fish alive. Audited.
 */
export async function combineSort(input: unknown): Promise<ActionResult<{ newBatchId: string; totalFish: number; costMoved: number; sourcesClosed: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const transferDate = new Date(p.data.transferDate);
  if (Number.isNaN(transferDate.getTime())) return err('validation', 'Invalid sort date');
  if (transferDate.getTime() > Date.now() + 86_400_000) return err('validation', 'The sort date cannot be in the future');

  const ids = p.data.sources.map(s => s.batchId);
  const batches = await prisma.batch.findMany({ where: { id: { in: ids } }, include: { pond: { include: { site: true } }, children: { select: { id: true } } } });
  if (batches.length !== new Set(ids).size) return err('not_found', 'A batch was not found');
  for (const b of batches) {
    if (!scope.siteIds.includes(b.pond.siteId)) return err('forbidden', 'Wrong site');
    if (b.status !== 'ACTIVE' && b.status !== 'HARVESTING') return err('conflict', `${b.cohortCode ?? 'A batch'} is not active`);
    if (b.stockingDate.getTime() > transferDate.getTime() + 86_400_000) return err('validation', 'The sort date is before one of the batches was stocked');
  }

  const dest = await prisma.pond.findUnique({ where: { id: p.data.toPondId }, include: { site: true, batches: { where: { status: { in: ['ACTIVE', 'HARVESTING'] } } } } });
  if (!dest) return err('not_found', 'Destination pond not found');
  if (!scope.siteIds.includes(dest.siteId)) return err('forbidden', 'Destination site not in scope');
  if (dest.batches.length > 0) return err('conflict', 'The destination pond already has an active batch');
  if (ids.some(id => batches.find(b => b.id === id)!.pondId === dest.id)) return err('validation', 'The destination pond cannot be one of the source ponds');
  const destResting = pondDisplayStatus(dest, 0) === 'RESTING';
  if (destResting && !p.data.restingOverrideReason) {
    return err('resting', `Pond ${dest.code} is resting until ${dest.restingUntil!.toISOString().slice(0, 10)}. Enter a reason to override.`);
  }

  // One headcount everywhere: the same baseline the feed plan, alerts and the batch page use.
  const prepared: { src: (typeof p.data.sources)[number]; batch: (typeof batches)[number]; available: number; weightG: number; basis: ReturnType<typeof transferBasis>; xferAtRead: number }[] = [];
  for (const s of p.data.sources) {
    const batch = batches.find(b => b.id === s.batchId)!;
    const baseline = await getBatchBaseline(batch.id);
    const available = baseline?.survivors ?? 0;
    const state = await getBatchFeedState(batch.id).catch(() => null);
    const weightG = state?.weight.weightG ?? 0;
    prepared.push({ src: s, batch, available, weightG, basis: transferBasis(await getBatchCost(batch.id)), xferAtRead: batch.fishTransferredOut });
  }

  const plan = planCombinedSort(prepared.map(x => ({ batchId: x.src.batchId, fishCount: x.src.fishCount, avgWeightG: x.src.avgWeightG, available: x.available, lotId: x.batch.lotId })));
  if (!plan.ok) return err('validation', plan.message);

  if (!p.data.confirmWeight) {
    for (const x of prepared) {
      if (x.weightG > 0) {
        const r = x.src.avgWeightG / x.weightG;
        if (r < 0.6 || r > 1.6) return err('weight_check', `${x.batch.cohortCode ?? 'A batch'}: average weight ${x.src.avgWeightG} g is far from the estimated ${x.weightG.toFixed(x.weightG < 10 ? 1 : 0)} g. Confirm if the fish were graded by size.`);
      }
    }
  }

  const lead = prepared[plan.leadIndex].batch;
  const graduationG = (await getFeedSettings(scope.farmId)).targetWeightNurseryG;
  const graduates = plan.avgWeightG >= graduationG;
  const splitMethod: CostSplit = prepared.every(x => x.batch.stage === 'NURSERY') ? 'COUNT' : 'BIOMASS';
  const leadCode = lead.cohortCode ?? `C-${lead.stockingDate.toISOString().slice(2, 10).replace(/-/g, '')}-${lead.pond.code}`;
  const mixedNote = plan.mixedLots ? ` Fish from different lots (${[...new Set(prepared.map(x => x.batch.lotId ?? 'no lot'))].join(', ')}); lot and age follow the largest group.` : '';

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Lock in a fixed order so two sorts that share a batch cannot deadlock.
      for (const id of [...ids].sort()) await tx.$queryRaw`SELECT id FROM "Batch" WHERE id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "Pond" WHERE id = ${dest.id} FOR UPDATE`;
      if (await tx.batch.findFirst({ where: { pondId: dest.id, status: { in: ['ACTIVE', 'HARVESTING'] } } })) {
        throw Object.assign(new Error('The destination pond already has an active batch'), { status: 409 });
      }
      // Fish may have been moved since the headcount was read: take that off before checking the counts again.
      for (const x of prepared) {
        const fresh = await tx.batch.findUnique({ where: { id: x.batch.id }, select: { fishTransferredOut: true } });
        const left = x.available - ((fresh?.fishTransferredOut ?? 0) - x.xferAtRead);
        if (x.src.fishCount > left) throw Object.assign(new Error(`Only ${left} fish are left in ${x.batch.cohortCode ?? 'a batch'}`), { status: 400 });
      }

      const siblings = lead.children.length + 1;
      const newBatch = await tx.batch.create({
        data: {
          pondId: dest.id, stockingDate: transferDate, fingerlingsStocked: plan.totalFish, avgStartWeightG: plan.avgWeightG,
          stage: graduates ? 'GROW_OUT' : lead.stage,
          targetWeightG: graduates && lead.stage === 'NURSERY' ? null : lead.targetWeightG,
          feedBrand: lead.feedBrand, proteinPct: lead.proteinPct, feedProductId: lead.feedProductId, targetCycleDays: lead.targetCycleDays,
          parentBatchId: lead.id, cohortCode: `${leadCode}-T${siblings}`, rationFactor: lead.rationFactor,
          ...inheritLot(lead), status: 'ACTIVE',
        },
      });

      let costMoved = 0;
      for (const x of prepared) {
        const ratio = costSplitRatio({
          method: splitMethod, fishMoved: x.src.fishCount, movedAvgWeightG: x.src.avgWeightG, fishAvailable: x.available, sourceWeightG: x.weightG, harvestedFish: 0, harvestedKg: 0,
        });
        const share = transferShareByRatio(x.basis, ratio);
        const note = `Combined sort: ${x.src.fishCount} of ${x.available} fish moved, ${(share.ratio * 100).toFixed(1)}% of cost by ${splitMethod === 'BIOMASS' ? 'weight' : 'count'}`;
        await tx.batch.update({ where: { id: x.batch.id }, data: { fishTransferredOut: { increment: x.src.fishCount } } });
        const records = [
          { batchId: newBatch.id, category: 'TRANSFER_IN', amount: share.recorded, note: `From ${x.batch.pond.code}: ${note}` },
          { batchId: newBatch.id, category: 'TRANSFER_IN_EST', amount: share.estimated, note: `From ${x.batch.pond.code}: ${note}` },
          { batchId: x.batch.id, category: 'TRANSFER_OUT', amount: share.recorded, note: `To ${dest.code}: ${note}` },
          { batchId: x.batch.id, category: 'TRANSFER_OUT_EST', amount: share.estimated, note: `To ${dest.code}: ${note}` },
        ];
        for (const rec of records) if (rec.amount > 0) await tx.costRecord.create({ data: { ...rec, date: transferDate } });
        costMoved += share.recorded + share.estimated;
        await tx.batchTransfer.create({
          data: {
            fromBatchId: x.batch.id, toBatchId: newBatch.id, transferDate, fishCount: x.src.fishCount,
            totalWeightKg: (x.src.fishCount * x.src.avgWeightG) / 1000, avgWeightG: x.src.avgWeightG,
            reason: `Combined sort of ${prepared.length} batch${prepared.length > 1 ? 'es' : ''}.${p.data.reason ? ' ' + p.data.reason : ''}`, recordedById: scope.userId,
          },
        });
      }
      await tx.pond.update({ where: { id: dest.id }, data: { status: 'ACTIVE', restingUntil: null } });
      await audit('Batch', newBatch.id, 'combine_sort', scope.userId, null, {
        sources: prepared.map(x => ({ batchId: x.batch.id, fishCount: x.src.fishCount, avgWeightG: x.src.avgWeightG, availableBefore: x.available })),
        totalFish: plan.totalFish, avgWeightG: plan.avgWeightG, costSplit: splitMethod, mixedLots: plan.mixedLots, note: mixedNote.trim() || null,
      }, undefined, tx);
      if (destResting) await audit('Pond', dest.id, 'resting_override_transfer', scope.userId, null, { reason: p.data.restingOverrideReason, batchId: newBatch.id }, undefined, tx);
      return { newBatch, costMoved };
    });

    await generateBatchTasks(result.newBatch.id).catch(() => 0);

    // A source that gave up every fish closes on its own, as with a single transfer.
    let sourcesClosed = 0;
    for (const x of prepared) {
      if (x.src.fishCount === x.available) {
        try {
          await computeCloseOut(x.batch.id, scope.userId, scope.siteIds, 0);
          await audit('Batch', x.batch.id, 'auto_close_after_transfer', scope.userId, null, { toBatch: result.newBatch.id });
          sourcesClosed++;
        } catch { /* the sort stands; the manager can close it out by hand */ }
      }
    }
    for (const x of prepared) revalidatePath(`/batches/${x.batch.id}`);
    revalidatePath(`/batches/${result.newBatch.id}`); revalidatePath('/batches'); revalidatePath('/dashboard');
    return ok({ newBatchId: result.newBatch.id, totalFish: plan.totalFish, costMoved: result.costMoved, sourcesClosed });
  } catch (e: unknown) {
    const st = (e as { status?: number }).status;
    return err(st === 409 ? 'conflict' : st === 400 ? 'validation' : 'db_error', st ? (e as Error).message : 'Internal error');
  }
}
