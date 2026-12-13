import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { plannedFeedForDay, recommendedFeedKg } from '@/lib/automation/feed';
import { evaluateWater } from '@/lib/automation/alerts';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { planFifo, sliceCost } from '@/lib/automation/fifo';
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
    // Serialise concurrent logs touching the same feed product so FIFO cannot double-spend a receipt.
    const lockIds = [...new Set([existing?.feedProductId, input.feedProductId].filter((x): x is string => !!x))].sort();
    for (const pid of lockIds) await tx.$queryRaw`SELECT id FROM "FeedProduct" WHERE id = ${pid} FOR UPDATE`;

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

    // ---- FIFO feed costing -------------------------------------------------
    // 1) Reverse exactly what this log consumed before (receipts + stock), 2) consume afresh.
    //    Reverse-then-apply keeps edits, product switches and re-submits exact and idempotent.
    const stockBack = new Map<string, number>();
    const layers = await tx.feedConsumption.findMany({
      where: { dailyLogId: l.id },
      include: { receipt: { select: { unit: true, feedProduct: { select: { kgPerBag: true } } } } },
    });
    if (layers.length > 0) {
      for (const layer of layers) {
        if (layer.receiptId && layer.receipt && layer.kind === 'CONSUMPTION') {
          const kgPerUnit = layer.receipt.unit === 'bag' ? (layer.receipt.feedProduct?.kgPerBag || 1) : 1;
          await tx.inputReceipt.update({ where: { id: layer.receiptId }, data: { remainingQty: { increment: layer.quantityKg / kgPerUnit } } });
        }
        stockBack.set(layer.feedProductId, (stockBack.get(layer.feedProductId) ?? 0) + layer.quantityKg);
      }
      await tx.feedConsumption.deleteMany({ where: { dailyLogId: l.id } });
    } else if (existing?.feedProductId && priorFeed > 0) {
      // Pre-layer log: it only ever touched product stock, so restore stock only.
      stockBack.set(existing.feedProductId, priorFeed);
    }
    for (const [pid, kgBack] of stockBack) {
      await tx.feedProduct.update({ where: { id: pid }, data: { stockKg: { increment: kgBack } } });
    }

    let feedCost: number | null = null;
    if (input.feedProductId && input.feedActualKg > 0) {
      const feed = await tx.feedProduct.findUnique({ where: { id: input.feedProductId } });
      if (!feed) throw new Error('Feed product not found');
      if (feed.stockKg + 1e-9 < input.feedActualKg) {
        throw Object.assign(new Error(`Insufficient stock. Only ${feed.stockKg}kg left.`), { status: 400 });
      }
      const receipts = await tx.inputReceipt.findMany({
        where: { feedProductId: input.feedProductId, remainingQty: { gt: 0 } },
        orderBy: [{ deliveryDate: 'asc' }, { recordedAt: 'asc' }],
        include: { feedProduct: { select: { kgPerBag: true } } },
      });
      const slices = planFifo(
        receipts.map(r => ({
          id: r.id, remainingUnits: r.remainingQty ?? 0, unitPrice: r.unitPrice,
          kgPerUnit: r.unit === 'bag' ? (r.feedProduct?.kgPerBag || 1) : 1,
        })),
        input.feedActualKg, feed.costPerKg,
      );
      for (const sl of slices) {
        if (sl.receiptId) {
          await tx.inputReceipt.update({ where: { id: sl.receiptId }, data: { remainingQty: { decrement: sl.unitsTaken } } });
        }
        await tx.feedConsumption.create({
          data: {
            dailyLogId: l.id, batchId: input.batchId, receiptId: sl.receiptId,
            feedProductId: input.feedProductId, quantityKg: sl.quantityKg,
            unitCostPerKg: sl.unitCostPerKg, isEstimate: sl.isEstimate,
          },
        });
      }
      await tx.feedProduct.update({ where: { id: input.feedProductId }, data: { stockKg: { decrement: input.feedActualKg } } });
      feedCost = sliceCost(slices);
    }
    await tx.dailyLog.update({ where: { id: l.id }, data: { feedCost } });

    return { log: l, survivorsAfterToday, deathDelta };
  }, { timeout: 20_000, maxWait: 10_000 });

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