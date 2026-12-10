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

    if (existing?.feedProductId && existing.feedProductId !== input.feedProductId) {
      await tx.feedProduct.update({ where: { id: existing.feedProductId }, data: { stockKg: { increment: priorFeed } } });
    }

    if (input.feedProductId) {
      const adjustAmount = (existing?.feedProductId === input.feedProductId) ? (input.feedActualKg - priorFeed) : input.feedActualKg;
      
      if (adjustAmount > 0) {
        const feed = await tx.feedProduct.findUnique({ where: { id: input.feedProductId } });
        if (!feed) throw new Error('Feed product not found');
        // FIX H2-R2 (b): Prevent negative stock
        if (feed.stockKg < adjustAmount) {
          throw Object.assign(new Error(`Insufficient stock. Only ${feed.stockKg}kg left.`), { status: 400 });
        }
        await tx.feedProduct.update({ where: { id: input.feedProductId }, data: { stockKg: { decrement: adjustAmount } } });
      } else if (adjustAmount < 0) {
        await tx.feedProduct.update({ where: { id: input.feedProductId }, data: { stockKg: { increment: Math.abs(adjustAmount) } } });
      }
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
