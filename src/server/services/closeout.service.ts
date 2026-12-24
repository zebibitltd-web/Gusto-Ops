import { onboardingLoss } from '@/lib/automation/survivors';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { closeoutFcr } from '@/lib/automation/performance';
import { getBatchPerformance } from './performance.service';
import { getBatchCost } from './cost.service';

/**
 * Close a batch and store its final figures. With `refresh`, an already closed batch's stored figures are recomputed (after a
 * receipt correction, say) without touching its status, pond, tasks or close date.
 */
export async function computeCloseOut(batchId: string, userId: string, siteIds: string[], wastageKgIn: number = 0, opts: { refresh?: boolean } = {}) {
  let wastageKg = wastageKgIn;
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      pond: true, logs: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      harvests: { include: { lines: true, costs: true } },
      // Revenue counts approved sales only: sales waiting for approval or rejected are not revenue.
      sales: { where: { status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] } } }, costs: true,
      onboarding: true, inputReceipts: { where: { voidedAt: null } }, closeOut: true,
      children: { select: { fingerlingsStocked: true, avgStartWeightG: true } },
    },
  });
  if (!b) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(b.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (opts.refresh) {
    if (b.status !== 'CLOSED' || !b.closeOut) return null;
    wastageKg = b.closeOut.wastageKg ?? 0;
  } else if (b.status === 'CLOSED') throw Object.assign(new Error('Batch already closed'), { status: 409 });

  const systemFeedKg = b.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
  const backfilledFeedKg = b.inputReceipts
    .filter(i => i.itemType === 'FEED' && i.isBackfill && i.unit === 'kg')
    .reduce((a, i) => a + i.quantity, 0);
  const priorFeedKg = backfilledFeedKg > 0 ? backfilledFeedKg : (b.onboarding?.priorFeedKg ?? 0);
  const totalFeed = systemFeedKg + priorFeedKg;

  // One shared cost engine: FIFO feed, fingerlings, inputs, utilities, harvest, pond expenses.
  const breakdown = await getBatchCost(batchId);
  const cost = breakdown.total;

  const harvestedKg = b.harvests.reduce((a, h) => a + h.liveWeightKg, 0);

  const harvestDeaths = b.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);
  const dailyDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  const priorDeaths = onboardingLoss(b.fingerlingsStocked, b.onboarding);
  const survivors = Math.max(b.fingerlingsStocked - b.fishTransferredOut - (dailyDeaths + harvestDeaths + priorDeaths), 0);
  // Survival counts fish that died; fish moved alive to another pond, or sold, did survive in this batch.
  const survivalPct = (Math.max(b.fingerlingsStocked - (dailyDeaths + harvestDeaths + priorDeaths), 0) / Math.max(b.fingerlingsStocked, 1)) * 100;
  const mean = b.checks[0]?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG;

  const mortalityBiomass = (harvestDeaths * mean) / 1000;
  // One FCR definition everywhere: measured from the batch's own baseline (stocking, or onboarding weigh-in
  // for legacy batches, whose earlier feed history is not mixed in). Fish moved alive to another pond count as output.
  const perf = await getBatchPerformance(batchId);
  const onboarded = !!b.onboarding;
  const finalFcr = closeoutFcr({
    onboarded,
    baselineWeightG: perf?.baseline.weightG ?? b.avgStartWeightG,
    baselineSurvivors: perf?.baseline.survivors ?? b.fingerlingsStocked,
    harvestedKg, harvestMortalityKg: mortalityBiomass,
    systemFeedKg, priorFeedKg,
    transferredOutKg: b.children.reduce((a, c) => a + (c.fingerlingsStocked * c.avgStartWeightG) / 1000, 0),
  });
  const revenue = b.sales.reduce((a, s) => a + s.totalAmount, 0) + (b.onboarding?.priorRevenue ?? 0);
  
  const expectedKg = (survivors * mean) / 1000;
  const gapKg = expectedKg - (harvestedKg + wastageKg);

  return prisma.$transaction(async (tx) => {
    if (opts.refresh) {
      const upd = await tx.batchCloseOut.update({
        where: { batchId },
        data: { totalHarvestedKg: harvestedKg, totalRevenue: revenue, totalCost: cost, finalFcr, finalSurvivalPct: survivalPct, costPerKg: harvestedKg > 0 ? cost / harvestedKg : 0, breakEvenPrice: harvestedKg > 0 ? cost / harvestedKg : 0, reconciliationGapKg: gapKg },
      });
      await audit('BatchCloseOut', batchId, 'refresh', userId, b.closeOut, upd, undefined, tx);
      return upd;
    }
    const co = await tx.batchCloseOut.upsert({
      where: { batchId },
      create: {
        batchId, closeDate: new Date(), totalHarvestedKg: harvestedKg, totalRevenue: revenue,
        totalCost: cost, finalFcr, finalSurvivalPct: survivalPct,
        costPerKg: harvestedKg > 0 ? cost / harvestedKg : 0, breakEvenPrice: harvestedKg > 0 ? cost / harvestedKg : 0,
        reconciliationGapKg: gapKg, closedById: userId, wastageKg,
      },
      update: {
        totalHarvestedKg: harvestedKg, totalRevenue: revenue, totalCost: cost, finalFcr,
        finalSurvivalPct: survivalPct, reconciliationGapKg: gapKg, wastageKg,
      },
    });

    await tx.batch.update({
      where: { id: batchId },
      data: { status: 'CLOSED', closedAt: co.closeDate },
    });

    await tx.pond.update({
      where: { id: b.pondId },
      data: { 
        status: 'RESTING', 
        restingUntil: new Date(new Date().getTime() + 14 * 24 * 60 * 60 * 1000) 
      },
    });

    await tx.task.updateMany({
      where: { batchId, status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS', 'PENDING_VERIFICATION'] } },
      data: { status: 'SKIPPED', notes: 'Batch closed out' },
    });

    await audit('BatchCloseOut', batchId, 'upsert', userId, null, co, undefined, tx);
    return co;
  });
}
