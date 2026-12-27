import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { evaluateWater } from '@/lib/automation/alerts';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { planFifo, sliceCost } from '@/lib/automation/fifo';
import { raiseAlerts } from './alerts.service';
import { mealPlan, classifyFeed, resolveReason, scheduleInForce, holdState } from '@/lib/automation/feed-plan';
import { dailyRation } from '@/lib/automation/ration';
import { getBatchFeedState } from './batch-state.service';
import { appError } from '@/lib/api-error';
import { checkDeaths } from '@/lib/automation/deaths-check';
import { assertWeighInGate } from './weigh-in-gate.service';

export interface LogInput {
  batchId: string; date: string; meal: 'AM' | 'PM';
  feedProductId?: string;
  feedActualKg: number; ph?: number; tanMgL?: number; doMgL?: number; flowHp?: number;
  /** Water temperature (C): sets the FAO ration and the toxicity of ammonia. */
  waterTempC?: number;
  deaths: number; notes?: string; photoUrl?: string;
  /** Why feed was below plan (required when short and no feed hold explains it). */
  feedReason?: string;
  /** The person confirmed an unusually large number of deaths. */
  confirmDeaths?: boolean;
}

export async function submitLog(input: LogInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') throw Object.assign(new Error('This batch is closed and no longer accepts new records.'), { status: 409 });

  const baseline = await getBatchBaseline(input.batchId);
  if (!baseline) throw Object.assign(new Error('Batch not found'), { status: 404 });

  const safeDate = new Date(`${input.date}T12:00:00.000Z`);
  if (Number.isNaN(safeDate.getTime())) throw Object.assign(new Error('Invalid date'), { status: 400 });
  if (safeDate.getTime() > Date.now() + 36 * 3_600_000) throw Object.assign(new Error('A log cannot be dated in the future.'), { status: 400 });
  if (safeDate.getTime() < batch.stockingDate.getTime() - 86_400_000) throw Object.assign(new Error('A log cannot be dated before the batch was stocked.'), { status: 400 });

  // Weigh-in gate: a batch overdue for its growth check cannot take new feed logs until weighed or overridden (Manager/Owner, audited).
  await assertWeighInGate(batch, input.date, safeDate, input.meal);

  // Deaths sanity check: a typing slip silently removes fish from every later ration and projection.
  if (!input.confirmDeaths && input.deaths > 0) {
    const saved = await prisma.dailyLog.findUnique({
      where: { batchId_date_meal: { batchId: input.batchId, date: safeDate, meal: input.meal } }, select: { deaths: true },
    });
    const dc = checkDeaths(input.deaths, baseline.survivors + (saved?.deaths ?? 0), saved?.deaths ?? 0);
    if (dc.level !== 'OK') throw appError(409, 'DEATHS_CHECK', dc.message ?? 'Check the number of deaths.');
  }

  // Effective plan for THIS log's date: ration (biomass x FAO band/temperature x farm factor)
  // x feeding schedule (day/evening shifts and split) x feed hold / ramp.
  const state = await getBatchFeedState(input.batchId, safeDate);
  const day = state.dayNumber;
  const tempC = input.waterTempC ?? state.tempC;
  const ration = input.waterTempC != null
    ? dailyRation({ biomassKg: state.biomassKg, weightG: state.weight.weightG, tempC, factor: state.factor })
    : state.ration;
  const [schedules, holds] = await Promise.all([
    prisma.feedSchedule.findMany({ where: { batchId: input.batchId } }),
    prisma.feedHold.findMany({ where: { batchId: input.batchId } }),
  ]);
  const mp = mealPlan({ date: safeDate, meal: input.meal, schedules, holds, ration: { targetDailyKg: ration.targetDailyKg, referenceDailyKg: ration.referenceDailyKg } });
  const feedStatus = classifyFeed({ actualKg: input.feedActualKg, planKg: mp.planKg, tolerance: state.settings.shortfallTolerance });
  const rr = resolveReason({ status: feedStatus, inputReason: input.feedReason, hold: mp.hold });
  if (rr.missing) {
    throw Object.assign(new Error('Feed was below plan: choose a reason (medication, stress, low appetite, ...), or ask a manager to start a feed hold.'), { status: 400 });
  }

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
        pelletSizeMm: state.pelletMm, waterTempC: input.waterTempC ?? null, feedTargetKg: mp.targetKg, feedPlanKg: mp.planKg, feedStatus, feedReason: rr.reason,
        feedActualKg: input.feedActualKg,
        feedProductId: input.feedProductId ?? null, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
        doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
        notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, enteredById: userId, syncedAt: new Date(),
      },
      update: {
        feedActualKg: input.feedActualKg, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
        doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
        notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, syncedAt: new Date(),
        feedProductId: input.feedProductId ?? null,
        waterTempC: input.waterTempC ?? null,
        feedTargetKg: mp.targetKg, feedPlanKg: mp.planKg, feedStatus, feedReason: rr.reason,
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
        where: { feedProductId: input.feedProductId, remainingQty: { gt: 0 }, voidedAt: null },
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

    await audit('DailyLog', l.id, 'upsert', userId, null, l, undefined, tx);
    return { log: l, survivorsAfterToday, deathDelta };
  }, { timeout: 20_000, maxWait: 10_000 });

  const drafts = evaluateWater({ ph: input.ph, tanMgL: input.tanMgL, doMgL: input.doMgL, tempC: input.waterTempC }, day, input.deaths, log.survivorsAfterToday);
  await raiseAlerts(input.batchId, drafts, { pondCode: batch.pond.code });

  return {
    id: log.log.id, alerts: drafts.length,
    // Daily target for the whole batch after the schedule's ration % and any active hold / ramp.
    recommendedKg: Math.round(ration.targetDailyKg * (scheduleInForce(schedules, safeDate).rationPct / 100) * holdState(holds, safeDate).multiplier * 100) / 100,
    referenceDailyKg: ration.referenceDailyKg, weightG: Math.round(state.weight.weightG * 10) / 10,
    weightEstimated: state.weight.estimated, band: state.band, tempC,
    baselineStale: baseline.daysSinceBaseline > 21,
    daysSinceBaseline: baseline.daysSinceBaseline,
  };
}