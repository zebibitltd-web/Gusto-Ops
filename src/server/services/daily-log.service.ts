import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { plannedFeedForDay, recommendedFeedKg } from '@/lib/automation/feed';
import { evaluateWater } from '@/lib/automation/alerts';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { raiseAlerts } from './alerts.service';

export interface LogInput {
  batchId: string; date: string; meal: 'AM' | 'PM';
  feedProductId?: string;
  feedActualKg: number; ph?: number; tanMgL?: number; doMgL?: number; flowHp?: number;
  deaths: number; notes?: string; photoUrl?: string;
}

export async function submitLog(input: LogInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw Object.assign(new Error('This batch is closed and no longer accepts new records.'), { status: 409 });

  const baseline = await getBatchBaseline(input.batchId);
  if (!baseline) throw Object.assign(new Error('Batch not found'), { status: 404 });

  const day = baseline.dayNumber;
  const plan = plannedFeedForDay(day);
  const feedTarget = input.meal === 'AM' ? plan.amKg : plan.pmKg;
  const safeDate = new Date(`${input.date}T12:00:00.000Z`);

  const log = await prisma.$transaction(async (tx) => {
    // FIX H2-R2: Read existing log INSIDE the transaction to prevent race conditions
    const existing = await tx.dailyLog.findUnique({
      where: { batchId_date_meal: { batchId: input.batchId, date: safeDate, meal: input.meal } },
      select: { deaths: true, feedActualKg: true, feedProductId: true },
    });
    const priorDeaths = existing?.deaths ?? 0;
    const priorFeed = existing?.feedActualKg ?? 0;
    const deathDelta = input.deaths - priorDeaths;
    const survivorsAfterToday = Math.max(baseline.survivors - deathDelta, 0);

    const l = await tx.dailyLog.upsert({
      where: { batchId_date_meal: { batchId: input.batchId, date: safeDate, meal: input.meal } },
      create: {
        batchId: input.batchId, date: safeDate, meal: input.meal,
        pelletSizeMm: plan.pelletMm, feedTargetKg: feedTarget, feedActualKg: input.feedActualKg,
        feedProductId: input.feedProductId ?? null, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
        doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
        notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, enteredById: userId, syncedAt: new Date(),
      },
      update: {
        feedActualKg: input.feedActualKg, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
        doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
        notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, syncedAt: new Date(),
        feedProductId: input.feedProductId ?? null,
      },
    });

    let feedCostDelta = 0;

    if (existing?.feedProductId && existing.feedProductId !== input.feedProductId) {
      await tx.feedProduct.update({ where: { id: existing.feedProductId }, data: { stockKg: { increment: priorFeed } } });
      // Add back to the latest receipt of the old product
      const oldReceipt = await tx.inputReceipt.findFirst({ 
        where: { feedProductId: existing.feedProductId }, 
        orderBy: { deliveryDate: 'desc' },
        include: { feedProduct: { select: { kgPerBag: true } } }
      });
      if (oldReceipt) {
         const kgPerUnit = oldReceipt.unit === 'bag' ? (oldReceipt.feedProduct?.kgPerBag || 1) : 1;
         const oldUnits = priorFeed / kgPerUnit;
         await tx.inputReceipt.update({ where: { id: oldReceipt.id }, data: { remainingQty: { increment: oldUnits } } });
      }
    }

    if (input.feedProductId) {
      const adjustAmount = (existing?.feedProductId === input.feedProductId) ? (input.feedActualKg - priorFeed) : input.feedActualKg;

      if (adjustAmount > 0) {
        const feed = await tx.feedProduct.findUnique({ where: { id: input.feedProductId } });
        if (!feed) throw new Error('Feed product not found');
        if (feed.stockKg < adjustAmount) {
          throw Object.assign(new Error(`Insufficient stock. Only ${feed.stockKg}kg left.`), { status: 400 });
        }

        // FIFO Deduction (Mathematically correct for kg vs bags)
        let remainingToDeduct = adjustAmount;
        const receipts = await tx.inputReceipt.findMany({
          where: { feedProductId: input.feedProductId, remainingQty: { gt: 0 } },
          orderBy: { deliveryDate: 'asc' },
          include: { feedProduct: { select: { kgPerBag: true } } }
        });

        for (const r of receipts) {
          if (remainingToDeduct <= 0) break;
          
          // Convert available remaining quantity to kg
          const kgPerUnit = r.unit === 'bag' ? (r.feedProduct?.kgPerBag || 1) : 1;
          const availableKg = (r.remainingQty ?? 0) * kgPerUnit;
          
          const takeKg = Math.min(availableKg, remainingToDeduct);
          const takeUnits = takeKg / kgPerUnit; // Convert back to units for deduction

          feedCostDelta += takeUnits * r.unitPrice;
          await tx.inputReceipt.update({
            where: { id: r.id },
            data: { remainingQty: { decrement: takeUnits } }
          });
          
          remainingToDeduct -= takeKg;
        }

        // Fallback if receipts don't cover it
        if (remainingToDeduct > 0) {
          feedCostDelta += remainingToDeduct * feed.costPerKg;
        }

        await tx.feedProduct.update({ where: { id: input.feedProductId }, data: { stockKg: { decrement: adjustAmount } } });
      } else if (adjustAmount < 0) {
        // Refunding feed (user edited log to use less)
        const refundKg = Math.abs(adjustAmount);
        const latestReceipt = await tx.inputReceipt.findFirst({
          where: { feedProductId: input.feedProductId },
          orderBy: { deliveryDate: 'desc' },
          include: { feedProduct: { select: { kgPerBag: true } } }
        });
        if (latestReceipt) {
           const kgPerUnit = latestReceipt.unit === 'bag' ? (latestReceipt.feedProduct?.kgPerBag || 1) : 1;
           const refundUnits = refundKg / kgPerUnit;
           await tx.inputReceipt.update({ where: { id: latestReceipt.id }, data: { remainingQty: { increment: refundUnits } } });
           feedCostDelta -= refundUnits * latestReceipt.unitPrice;
        } else {
           const feed = await tx.feedProduct.findUnique({ where: { id: input.feedProductId } });
           feedCostDelta -= refundKg * (feed?.costPerKg || 0);
        }
        await tx.feedProduct.update({ where: { id: input.feedProductId }, data: { stockKg: { increment: refundKg } } });
      }
    }

    if (input.feedProductId && feedCostDelta !== 0) {
      const currentLog = await tx.dailyLog.findUnique({ where: { id: l.id }, select: { feedCost: true } });
      await tx.dailyLog.update({
        where: { id: l.id },
        data: { feedCost: (currentLog?.feedCost || 0) + feedCostDelta }
      });
    }

    return { log: l, survivorsAfterToday, deathDelta };
  });

  const drafts = evaluateWater({ ph: input.ph, tanMgL: input.tanMgL, doMgL: input.doMgL }, day, input.deaths, log.survivorsAfterToday);
  await raiseAlerts(input.batchId, drafts, { pondCode: batch.pond.code });
  await audit('DailyLog', log.log.id, 'upsert', userId, null, log.log);

  return {
    id: log.log.id, alerts: drafts.length,
    recommendedKg: recommendedFeedKg({ survivors: log.survivorsAfterToday, meanWeightG: baseline.meanWeightG, day }).kg,
    baselineStale: baseline.daysSinceBaseline > 21,
    daysSinceBaseline: baseline.daysSinceBaseline,
  };
}