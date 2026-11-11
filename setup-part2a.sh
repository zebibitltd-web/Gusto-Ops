#!/usr/bin/env bash
set -euo pipefail

echo "Gusto Ops v3 — Part 2a (12 server services)"
[ -f "src/lib/prisma.ts" ] || { echo "✗ Part 1 not run"; exit 1; }
[ -d "src/server/services" ] || mkdir -p src/server/services
echo "✓ Prerequisites OK"

# ============================================================
# 1. WHATSAPP SERVICE
# ============================================================
cat > src/server/services/whatsapp.service.ts <<'SVC_WA'
import { prisma } from '@/lib/prisma';
import { getProvider } from '@/lib/whatsapp';
import { TEMPLATES, type TemplateKey } from '@/lib/whatsapp/templates';

export async function enqueueText(
  to: string,
  body: string,
  meta?: { userId?: string; batchId?: string; alertId?: string },
) {
  return prisma.whatsAppMessage.create({
    data: { toPhone: to, kind: 'text', body, payload: meta ?? {}, ...meta },
  });
}

export async function enqueueTemplate(
  to: string,
  key: TemplateKey,
  params: string[],
  meta?: { userId?: string; batchId?: string; alertId?: string },
) {
  return prisma.whatsAppMessage.create({
    data: {
      toPhone: to, kind: 'template', templateName: TEMPLATES[key].name,
      body: params.join(' | '), payload: { params, key }, ...meta,
    },
  });
}

export async function drainQueue(limit = 25) {
  const provider = getProvider();
  if (!provider) return { sent: 0, failed: 0, skipped: 'no-provider' as const };

  const due = await prisma.whatsAppMessage.findMany({
    where: { status: 'QUEUED', direction: 'OUTBOUND', nextRetryAt: { lte: new Date() } },
    orderBy: { createdAt: 'asc' }, take: limit,
  });

  let sent = 0, failed = 0;
  for (const m of due) {
    try {
      const r = m.kind === 'template' && m.templateName
        ? await provider.sendTemplate(m.toPhone, m.templateName, 'en', (m.payload as any)?.params ?? [])
        : await provider.sendText(m.toPhone, m.body);
      await prisma.whatsAppMessage.update({
        where: { id: m.id },
        data: { status: 'SENT', sentAt: new Date(), providerId: r.id, lastError: null },
      });
      sent++;
    } catch (e) {
      const attempts = m.attempts + 1;
      const backoff = Math.min(30_000 * 2 ** attempts, 3_600_000);
      const terminal = attempts >= 5;
      await prisma.whatsAppMessage.update({
        where: { id: m.id },
        data: {
          attempts,
          status: terminal ? 'FAILED' : 'QUEUED',
          lastError: (e as Error).message.slice(0, 500),
          nextRetryAt: terminal ? new Date(9_999_999_999_000) : new Date(Date.now() + backoff),
        },
      });
      failed++;
    }
  }
  return { sent, failed };
}
SVC_WA

# ============================================================
# 2. ALERTS SERVICE
# ============================================================
cat > src/server/services/alerts.service.ts <<'SVC_AL'
import { prisma } from '@/lib/prisma';
import { type AlertDraft } from '@/lib/automation/alerts';
import { enqueueTemplate } from './whatsapp.service';

export async function raiseAlerts(
  batchId: string,
  drafts: AlertDraft[],
  ctx: { pondCode: string },
) {
  if (drafts.length === 0) return;

  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: { pond: { include: { site: { include: { farm: { include: { users: true } } } } } } },
  });
  if (!batch) return;

  const farmId = batch.pond.site.farmId;
  const tpl = await prisma.messageTemplate.findUnique({
    where: { farmId_key_channel: { farmId, key: 'critical_alert', channel: 'whatsapp' } },
  });
  if (tpl && !tpl.enabled) return;

  const recipients = batch.pond.site.farm.users.filter(
    u => u.whatsappOptIn && u.whatsappPhone && (u.role === 'OWNER' || u.role === 'MANAGER'),
  );

  for (const d of drafts) {
    const alert = await prisma.alert.create({ data: { batchId, ...d } });
    for (const u of recipients) {
      const exists = await prisma.alertDelivery.findUnique({
        where: { alertId_channel_recipient: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone! } },
      }).catch(() => null);
      if (exists) continue;

      const params = [ctx.pondCode, d.type, String(d.actualValue ?? d.thresholdValue ?? ''), d.message.slice(0, 120)];
      await enqueueTemplate(u.whatsappPhone!, 'critical_alert', params, {
        userId: u.id, alertId: alert.id, batchId,
      });
      await prisma.alertDelivery.create({
        data: { alertId: alert.id, channel: 'whatsapp', recipient: u.whatsappPhone!, status: 'QUEUED' },
      }).catch(() => {});
    }
  }
}
SVC_AL

# ============================================================
# 3. DAILY LOG SERVICE
# ============================================================
cat > src/server/services/daily-log.service.ts <<'SVC_LOG'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { plannedFeedForDay, recommendedFeedKg } from '@/lib/automation/feed';
import { evaluateWater } from '@/lib/automation/alerts';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { raiseAlerts } from './alerts.service';

export interface LogInput {
  batchId: string; date: string; meal: 'AM' | 'PM';
  feedActualKg: number; ph?: number; tanMgL?: number; doMgL?: number; flowHp?: number;
  deaths: number; notes?: string; photoUrl?: string;
}

export async function submitLog(input: LogInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({
    where: { id: input.batchId }, include: { pond: true },
  });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const baseline = await getBatchBaseline(input.batchId);
  if (!baseline) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!baseline.hasBaseline && baseline.dayNumber > 7) {
    throw Object.assign(
      new Error(`Batch stocked ${baseline.dayNumber} days ago has no baseline. Complete onboarding first.`),
      { status: 428 },
    );
  }

  const day = baseline.dayNumber;
  const plan = plannedFeedForDay(day);
  const feedTarget = input.meal === 'AM' ? plan.amKg : plan.pmKg;
  const survivorsAfterToday = Math.max(baseline.survivors - input.deaths, 0);

  const log = await prisma.dailyLog.upsert({
    where: { batchId_date_meal: { batchId: input.batchId, date: new Date(input.date), meal: input.meal } },
    create: {
      batchId: input.batchId, date: new Date(input.date), meal: input.meal,
      pelletSizeMm: plan.pelletMm, feedTargetKg: feedTarget, feedActualKg: input.feedActualKg,
      ph: input.ph ?? null, tanMgL: input.tanMgL ?? null, doMgL: input.doMgL ?? null,
      flowHp: input.flowHp ?? null, deaths: input.deaths, notes: input.notes ?? null,
      photoUrl: input.photoUrl ?? null, enteredById: userId, syncedAt: new Date(),
    },
    update: {
      feedActualKg: input.feedActualKg, ph: input.ph ?? null, tanMgL: input.tanMgL ?? null,
      doMgL: input.doMgL ?? null, flowHp: input.flowHp ?? null, deaths: input.deaths,
      notes: input.notes ?? null, photoUrl: input.photoUrl ?? null, syncedAt: new Date(),
    },
  });

  const drafts = evaluateWater(
    { ph: input.ph, tanMgL: input.tanMgL, doMgL: input.doMgL },
    day, input.deaths, survivorsAfterToday,
  );
  await raiseAlerts(input.batchId, drafts, { pondCode: batch.pond.code });
  await audit('DailyLog', log.id, 'upsert', userId, null, log);

  return {
    id: log.id, alerts: drafts.length,
    recommendedKg: recommendedFeedKg({ survivors: survivorsAfterToday, meanWeightG: baseline.meanWeightG, day }).kg,
    baselineStale: baseline.daysSinceBaseline > 21,
    daysSinceBaseline: baseline.daysSinceBaseline,
  };
}
SVC_LOG

# ============================================================
# 4. GROWTH SERVICE
# ============================================================
cat > src/server/services/growth.service.ts <<'SVC_GR'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { sgr, fcr, biomassKg } from '@/lib/automation/metrics';
import { recommendedFeedKg } from '@/lib/automation/feed';

export interface GrowthInput {
  batchId: string; dayNumber: number; weights: number[]; deathsToDate: number;
}

export async function submitGrowth(input: GrowthInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (input.weights.length < 10) {
    throw Object.assign(new Error('Growth checks require at least 10 weights. Aim for 20.'), { status: 400 });
  }

  const mean = input.weights.reduce((a, b) => a + b, 0) / input.weights.length;
  const sd = Math.sqrt(input.weights.reduce((a, b) => a + (b - mean) ** 2, 0) / input.weights.length);

  const check = await prisma.growthCheck.upsert({
    where: { batchId_dayNumber: { batchId: input.batchId, dayNumber: input.dayNumber } },
    create: {
      batchId: input.batchId, dayNumber: input.dayNumber, sampleSize: input.weights.length,
      meanWeightG: mean, sdG: sd, individualWeights: input.weights,
      deathsToDate: input.deathsToDate, checkedById: userId,
    },
    update: {
      sampleSize: input.weights.length, meanWeightG: mean, sdG: sd,
      individualWeights: input.weights, deathsToDate: input.deathsToDate, checkedById: userId,
    },
  });

  const prev = await prisma.growthCheck.findFirst({
    where: { batchId: input.batchId, dayNumber: { lt: input.dayNumber } },
    orderBy: { dayNumber: 'desc' },
  });
  const intervalSgr = prev ? sgr(prev.meanWeightG, mean, input.dayNumber - prev.dayNumber) : null;
  const survivors = Math.max(batch.fingerlingsStocked - input.deathsToDate, 0);
  const feed = await prisma.dailyLog.aggregate({
    where: { batchId: input.batchId }, _sum: { feedActualKg: true },
  });
  const gainKg = biomassKg(survivors, mean) - (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const cumFcr = gainKg > 0 ? fcr(feed._sum.feedActualKg ?? 0, gainKg) : null;
  const rec = recommendedFeedKg({ survivors, meanWeightG: mean, day: input.dayNumber });

  await audit('GrowthCheck', check.id, 'upsert', userId, null, check);
  return { id: check.id, mean, sd, intervalSgr, cumFcr, recommendedDailyKg: rec.kg };
}
SVC_GR

# ============================================================
# 5. HARVEST SERVICE (audit in tx)
# ============================================================
cat > src/server/services/harvest.service.ts <<'SVC_HV'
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
      await tx.batch.update({
        where: { id: input.batchId },
        data: {
          status: input.type === 'FINAL' ? 'CLOSED' : 'HARVESTING',
          closedAt: input.type === 'FINAL' ? new Date() : null,
        },
      });
      // CRITICAL: pass tx to avoid deadlock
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
SVC_HV

# ============================================================
# 6. SALE SERVICE (audit in tx)
# ============================================================
cat > src/server/services/sale.service.ts <<'SVC_SL'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';

export interface SaleInput {
  clientId?: string;
  batchId: string; buyerId: string; harvestId?: string;
  date: string; paymentTermsDays: number;
  lines: { gradeCode: string; weightKg: number; unitPrice: number }[];
}

export async function createSale(input: SaleInput, userId: string, siteIds: string[]) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  if (input.clientId) {
    const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const total = input.lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0);
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${input.batchId.slice(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  try {
    return await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.create({
        data: {
          clientId: input.clientId ?? null,
          batchId: input.batchId, harvestId: input.harvestId ?? null, buyerId: input.buyerId,
          invoiceNo, date: new Date(input.date), dueDate, totalAmount: total,
          paidAmount: input.paymentTermsDays === 0 ? total : 0,
          paymentTermsDays: input.paymentTermsDays,
          status: input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID',
          lines: { create: input.lines.map(l => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
        },
      });
      if (input.paymentTermsDays === 0) {
        await tx.payment.create({
          data: {
            clientId: input.clientId ? `${input.clientId}-cash` : null,
            saleId: sale.id, date: new Date(input.date), amount: total,
            method: 'cash', recordedById: userId,
          },
        });
      }
      await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
      return sale;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.sale.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}

export async function recordPayment(
  input: { clientId?: string; saleId: string; date: string; amount: number; method: string; reference?: string },
  userId: string,
) {
  const sale = await prisma.sale.findUnique({ where: { id: input.saleId } });
  if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
  if (sale.paidAmount + input.amount > sale.totalAmount + 0.01) {
    throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });
  }

  if (input.clientId) {
    const existing = await prisma.payment.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({
        data: {
          clientId: input.clientId ?? null, saleId: input.saleId,
          date: new Date(input.date), amount: input.amount,
          method: input.method, reference: input.reference, recordedById: userId,
        },
      });
      const newPaid = sale.paidAmount + input.amount;
      const status = newPaid >= sale.totalAmount - 0.01 ? 'PAID' : 'PARTIAL';
      await tx.sale.update({ where: { id: input.saleId }, data: { paidAmount: newPaid, status } });
      await audit('Payment', p.id, 'create', userId, null, p, undefined, tx);
      return p;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
SVC_SL

# ============================================================
# 7. CLOSEOUT SERVICE
# ============================================================
cat > src/server/services/closeout.service.ts <<'SVC_CO'
import { prisma } from '@/lib/prisma';
import { fcr } from '@/lib/automation/metrics';

export async function computeCloseOut(batchId: string, userId: string, siteIds: string[]) {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      pond: true, logs: true, checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      harvests: { include: { lines: true, costs: true } },
      sales: true, costs: true, onboarding: true, inputReceipts: true,
    },
  });
  if (!b) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(b.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const systemFeedKg = b.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
  const backfilledFeedKg = b.inputReceipts
    .filter(i => i.itemType === 'FEED' && i.isBackfill && i.unit === 'kg')
    .reduce((a, i) => a + i.quantity, 0);
  const priorFeedKg = backfilledFeedKg > 0 ? backfilledFeedKg : (b.onboarding?.priorFeedKg ?? 0);
  const totalFeed = systemFeedKg + priorFeedKg;

  const inputCost = b.inputReceipts.reduce((a, i) => a + i.totalAmount, 0);
  const miscCost = b.costs.reduce((a, c) => a + c.amount, 0);
  const harvestCost = b.harvests.reduce((a, h) => a + h.costs.reduce((x, c) => x + c.amount, 0), 0);
  const cost = inputCost + miscCost + harvestCost;

  const harvestedKg = b.harvests.reduce((a, h) => a + h.liveWeightKg, 0);
  const harvestDeaths = b.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);
  const dailyDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  const priorDeaths = b.onboarding?.priorDeaths ?? 0;
  const survivors = Math.max(b.fingerlingsStocked - (dailyDeaths + harvestDeaths + priorDeaths), 0);
  const mean = b.checks[0]?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG;

  const mortalityBiomass = (harvestDeaths * mean) / 1000;
  const initialBiomass = (b.fingerlingsStocked * b.avgStartWeightG) / 1000;
  const gain = harvestedKg + mortalityBiomass - initialBiomass;
  const finalFcr = gain > 0 ? fcr(totalFeed, gain) : 0;
  const revenue = b.sales.reduce((a, s) => a + s.totalAmount, 0) + (b.onboarding?.priorRevenue ?? 0);
  const expectedKg = (survivors * mean) / 1000;
  const gapKg = expectedKg - harvestedKg;

  return prisma.batchCloseOut.upsert({
    where: { batchId },
    create: {
      batchId, closeDate: new Date(),
      totalHarvestedKg: harvestedKg, totalRevenue: revenue, totalCost: cost,
      finalFcr, finalSurvivalPct: (survivors / b.fingerlingsStocked) * 100,
      costPerKg: harvestedKg > 0 ? cost / harvestedKg : 0,
      breakEvenPrice: harvestedKg > 0 ? cost / harvestedKg : 0,
      reconciliationGapKg: gapKg, closedById: userId,
    },
    update: {
      totalHarvestedKg: harvestedKg, totalRevenue: revenue, totalCost: cost,
      finalFcr, finalSurvivalPct: (survivors / b.fingerlingsStocked) * 100,
      reconciliationGapKg: gapKg,
    },
  });
}
SVC_CO

# ============================================================
# 8. TASK SERVICE
# ============================================================
cat > src/server/services/task.service.ts <<'SVC_TK'
import { prisma } from '@/lib/prisma';
import { todayUTC } from '@/lib/utils/date';
import { enqueueText } from './whatsapp.service';

export async function generateUpcomingTasks() {
  const templates = await prisma.taskTemplate.findMany({ where: { active: true } });
  const today = todayUTC();
  let created = 0;
  for (const t of templates) {
    if (t.recurrence === 'EVERY_N_DAYS' && t.intervalDays && t.intervalDays > 0) {
      for (let d = 0; d <= 14; d++) {
        const cand = new Date(today.getTime() + d * 86_400_000);
        const since = Math.floor((cand.getTime() - t.createdAt.getTime()) / 86_400_000);
        if (since >= 0 && since % t.intervalDays === 0) {
          const r = await prisma.task.upsert({
            where: { templateId_dueAt: { templateId: t.id, dueAt: cand } },
            create: { templateId: t.id, siteId: t.siteId, pondId: t.pondId, title: t.title, description: t.description, type: t.type, dueAt: cand },
            update: {},
          }).catch(() => null);
          if (r) created++;
        }
      }
    } else if (t.recurrence === 'WEEKLY' && t.dayOfWeek != null) {
      for (let d = 0; d <= 14; d++) {
        const cand = new Date(today.getTime() + d * 86_400_000);
        if (cand.getUTCDay() === t.dayOfWeek) {
          const r = await prisma.task.upsert({
            where: { templateId_dueAt: { templateId: t.id, dueAt: cand } },
            create: { templateId: t.id, siteId: t.siteId, pondId: t.pondId, title: t.title, description: t.description, type: t.type, dueAt: cand },
            update: {},
          }).catch(() => null);
          if (r) created++;
        }
      }
    }
  }
  return created;
}

export async function generateBatchTasks(batchId: string) {
  const batch = await prisma.batch.findUnique({ where: { id: batchId }, include: { pond: true } });
  if (!batch) return 0;
  const weighDays = [14, 28, 42, 56, 70, 84, 98, 112, 126, 133];
  const today = todayUTC();
  let created = 0;
  for (const day of weighDays) {
    const dueAt = new Date(batch.stockingDate.getTime() + day * 86_400_000);
    const isPast = dueAt < today;
    const existing = await prisma.task.findFirst({
      where: { batchId, type: 'WEIGH', dueAt: { gte: new Date(dueAt.getTime() - 86_400_000), lte: new Date(dueAt.getTime() + 86_400_000) } },
    });
    if (existing) continue;
    await prisma.task.create({
      data: {
        siteId: batch.pond.siteId, pondId: batch.pondId, batchId,
        title: `Weigh 20 fish — Day ${day}`,
        description: 'Sample 20 fish. Record individual weights.',
        type: 'WEIGH', dueAt,
        status: isPast ? 'SKIPPED' : 'PENDING',
      },
    });
    if (!isPast) created++;
  }
  return created;
}

export async function sendTaskReminders() {
  const now = new Date();
  const lookahead = new Date(now.getTime() + 36 * 3_600_000);
  const due = await prisma.task.findMany({
    where: {
      status: 'PENDING',
      dueAt: { lte: lookahead, gte: new Date(now.getTime() - 86_400_000) },
      OR: [{ reminderSentAt: null }, { reminderSentAt: { lt: new Date(now.getTime() - 86_400_000) } }],
    },
    include: { site: { include: { farm: { include: { users: true } } } }, pond: true },
    take: 50,
  });
  let sent = 0;
  for (const task of due) {
    const recips = task.site.farm.users.filter(
      u => u.whatsappOptIn && u.whatsappPhone && u.siteId === task.siteId && (u.role === 'MANAGER' || u.role === 'OWNER'),
    );
    if (recips.length === 0) continue;
    const urgency = task.dueAt < now ? '🔴 OVERDUE' : task.dueAt < new Date(now.getTime() + 12 * 3_600_000) ? '🟡 Due today' : '🟢 Due tomorrow';
    const pondLabel = task.pond ? `Pond ${task.pond.code} · ` : '';
    const msg = `${urgency}\n${pondLabel}${task.title}\nDue: ${task.dueAt.toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}`;
    for (const u of recips) {
      await enqueueText(u.whatsappPhone!, msg, { userId: u.id, batchId: task.batchId ?? undefined });
      sent++;
    }
    await prisma.task.update({ where: { id: task.id }, data: { reminderSentAt: now } });
  }
  return sent;
}

export async function markOverdueTasks() {
  const cutoff = new Date(Date.now() - 86_400_000);
  const r = await prisma.task.updateMany({
    where: { status: 'PENDING', dueAt: { lt: cutoff } },
    data: { status: 'OVERDUE' },
  });
  return r.count;
}
SVC_TK

# ============================================================
# 9. INPUT SERVICE (audit in tx)
# ============================================================
cat > src/server/services/input.service.ts <<'SVC_IN'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export interface InputInput {
  siteId: string; vendorId: string; batchId?: string;
  itemType: 'FINGERLINGS' | 'FEED' | 'MEDICATION' | 'CHEMICALS' | 'EQUIPMENT' | 'PACKAGING' | 'ICE' | 'TRANSPORT' | 'OTHER';
  itemName: string; quantity: number; unit: string; unitPrice: number; deliveryDate: string;
  receiptNo?: string; notes?: string; photoUrl?: string;
  isBackfill?: boolean; source?: 'receipt' | 'estimate'; dueDate?: string;
  clientId?: string;
}

export async function recordInput(input: InputInput, userId: string, allowedSiteIds: string[]) {
  if (!allowedSiteIds.includes(input.siteId)) {
    throw Object.assign(new Error('Forbidden'), { status: 403 });
  }

  if (input.isBackfill && input.itemType === 'FEED' && input.unit !== 'kg') {
    throw Object.assign(new Error('Backfilled feed must be in kg.'), { status: 400 });
  }

  if (input.isBackfill && input.itemType === 'FEED' && input.batchId) {
    const onboarding = await prisma.batchOnboarding.findUnique({ where: { batchId: input.batchId } });
    if (onboarding && onboarding.priorFeedKg > 0) {
      throw Object.assign(
        new Error(`This batch already has ${onboarding.priorFeedKg} kg of prior feed as an estimate. Reset it first.`),
        { status: 409 },
      );
    }
  }

  if (input.clientId) {
    const existing = await prisma.inputReceipt.findUnique({ where: { clientId: input.clientId } });
    if (existing) return existing;
  }

  const totalAmount = input.quantity * input.unitPrice;

  try {
    return await prisma.$transaction(async (tx) => {
      const receipt = await tx.inputReceipt.create({
        data: {
          clientId: input.clientId ?? null,
          siteId: input.siteId, vendorId: input.vendorId, batchId: input.batchId ?? null,
          itemType: input.itemType, itemName: input.itemName,
          quantity: input.quantity, unit: input.unit,
          unitPrice: input.unitPrice, totalAmount,
          deliveryDate: new Date(input.deliveryDate),
          receiptNo: input.receiptNo ?? null, notes: input.notes ?? null, photoUrl: input.photoUrl ?? null,
          recordedById: userId,
          isBackfill: input.isBackfill ?? false,
          backfilledAt: input.isBackfill ? new Date() : null,
          source: input.source ?? 'receipt',
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
        },
      });

      if (input.itemType === 'FEED' && !input.isBackfill) {
        const site = await tx.site.findUnique({ where: { id: input.siteId } });
        if (site) {
          const feed = await tx.feedProduct.findFirst({ where: { farmId: site.farmId } });
          if (feed) {
            const kg = input.unit === 'kg' ? input.quantity
              : input.unit === 'bag' ? input.quantity * feed.kgPerBag : 0;
            if (kg > 0) {
              await tx.feedProduct.update({ where: { id: feed.id }, data: { stockKg: { increment: kg } } });
            }
          }
        }
      }

      // CRITICAL: pass tx to avoid deadlock
      await audit('InputReceipt', receipt.id, input.isBackfill ? 'backfill' : 'create', userId, null, receipt, undefined, tx);
      return receipt;
    });
  } catch (e: any) {
    if (e.code === 'P2002' && input.clientId) {
      const existing = await prisma.inputReceipt.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }
    throw e;
  }
}
SVC_IN

# ============================================================
# 10. BATCH SERVICE (audit in tx)
# ============================================================
cat > src/server/services/batch.service.ts <<'SVC_BA'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { daysBetween, todayUTC } from '@/lib/utils/date';
import { generateBatchTasks } from './task.service';

export async function createBatch(
  input: {
    pondId: string; stockingDate: string; fingerlingsStocked: number;
    avgStartWeightG: number; feedBrand: string; proteinPct: number;
    parentBatchId?: string;
  },
  userId: string,
  siteIds: string[],
) {
  const pond = await prisma.pond.findUnique({ where: { id: input.pondId } });
  if (!pond) throw Object.assign(new Error('Pond not found'), { status: 404 });
  if (!siteIds.includes(pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const active = await prisma.batch.findFirst({
    where: { pondId: pond.id, status: { in: ['ACTIVE', 'HARVESTING'] } },
  });
  if (active) throw Object.assign(new Error('Pond already has an active batch.'), { status: 409 });

  const batch = await prisma.batch.create({
    data: {
      pondId: input.pondId, stockingDate: new Date(input.stockingDate),
      fingerlingsStocked: input.fingerlingsStocked,
      avgStartWeightG: input.avgStartWeightG,
      feedBrand: input.feedBrand, proteinPct: input.proteinPct,
      parentBatchId: input.parentBatchId ?? null,
    },
  });
  await audit('Batch', batch.id, 'create', userId, null, batch);
  await generateBatchTasks(batch.id);
  return batch;
}

export async function onboardBatch(
  input: {
    batchId: string; meanWeightG: number; survivors: number;
    priorFeedKg?: number; priorDeaths?: number; priorRevenue?: number; notes?: string;
  },
  userId: string,
  siteIds: string[],
) {
  const batch = await prisma.batch.findUnique({
    where: { id: input.batchId },
    include: { pond: true, onboarding: true },
  });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
  if (batch.onboarding) throw Object.assign(new Error('Batch already onboarded'), { status: 409 });

  const existingFeedReceipts = await prisma.inputReceipt.count({
    where: { batchId: input.batchId, itemType: 'FEED', isBackfill: true },
  });
  if (existingFeedReceipts > 0 && (input.priorFeedKg ?? 0) > 0) {
    throw Object.assign(
      new Error(`This batch has ${existingFeedReceipts} backfilled feed receipt(s). Leave priorFeedKg at 0.`),
      { status: 409 },
    );
  }

  const dayNumber = daysBetween(batch.stockingDate, todayUTC()) + 1;
  if (dayNumber <= 7) {
    throw Object.assign(new Error('Batch is too recent to need onboarding.'), { status: 400 });
  }
  if (input.meanWeightG <= 0 || input.survivors <= 0) {
    throw Object.assign(new Error('Invalid baseline'), { status: 400 });
  }

  return prisma.$transaction(async (tx) => {
    await tx.batchOnboarding.create({
      data: {
        batchId: batch.id, actualDayNumber: dayNumber,
        actualMeanWeightG: input.meanWeightG, actualSurvivors: input.survivors,
        priorFeedKg: input.priorFeedKg ?? 0,
        priorDeaths: input.priorDeaths ?? 0,
        priorRevenue: input.priorRevenue ?? 0,
        notes: input.notes ?? null, onboardedById: userId,
      },
    });
    await tx.growthCheck.upsert({
      where: { batchId_dayNumber: { batchId: batch.id, dayNumber } },
      create: {
        batchId: batch.id, dayNumber, sampleSize: 20,
        meanWeightG: input.meanWeightG, deathsToDate: input.priorDeaths ?? 0,
        checkedById: userId, individualWeights: [input.meanWeightG],
      },
      update: { meanWeightG: input.meanWeightG, deathsToDate: input.priorDeaths ?? 0 },
    });
    await audit('BatchOnboarding', batch.id, 'create', userId, null, { dayNumber, ...input }, undefined, tx);
    return { batchId: batch.id, dayNumber };
  });
}
SVC_BA

# ============================================================
# 11. CHART DATA SERVICE
# ============================================================
cat > src/server/services/chart-data.service.ts <<'SVC_CH'
import { prisma } from '@/lib/prisma';
import { daysBetween } from '@/lib/utils/date';
import { DEFAULT_PHASES } from '@/lib/automation/feed';

export interface GrowthPoint { day: number; actual: number | null; target: number; }
export interface FcrPoint    { day: number; fcr: number | null; target: number; }
export interface FeedPoint   { date: string; target: number; actual: number; }
export interface MortalityPoint { date: string; daily: number; cumulative: number; }
export interface WaterPoint  { date: string; ph: number | null; tan: number | null; do: number | null; }

export interface ChartData {
  growth: GrowthPoint[];
  fcr: FcrPoint[];
  feed: FeedPoint[];
  mortality: MortalityPoint[];
  water: WaterPoint[];
  hasData: boolean;
}

const EMPTY: ChartData = { growth: [], fcr: [], feed: [], mortality: [], water: [], hasData: false };

function targetWeightForDay(day: number): number {
  const p = DEFAULT_PHASES.find(p => day >= p.startDay && day <= p.endDay)
    ?? DEFAULT_PHASES[DEFAULT_PHASES.length - 1];
  const t = Math.max(0, Math.min(1, (day - p.startDay) / Math.max(p.endDay - p.startDay, 1)));
  return Math.round((p.startWeightG + t * (p.endWeightG - p.startWeightG)) * 10) / 10;
}

export async function getChartData(batchId: string): Promise<ChartData> {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      logs: { orderBy: [{ date: 'asc' }, { meal: 'asc' }] },
      checks: { orderBy: { dayNumber: 'asc' } },
      onboarding: true,
      inputReceipts: { where: { itemType: 'FEED', isBackfill: true, unit: 'kg' } },
    },
  });
  if (!batch) return EMPTY;

  const currentDay = Math.max(1, daysBetween(batch.stockingDate, new Date()) + 1);
  const priorFeedKg = batch.inputReceipts.reduce((a, r) => a + r.quantity, 0)
    || batch.onboarding?.priorFeedKg || 0;

  const checkByDay = new Map<number, number>();
  for (const c of batch.checks) checkByDay.set(c.dayNumber, c.meanWeightG);
  if (batch.onboarding && !checkByDay.has(batch.onboarding.actualDayNumber)) {
    checkByDay.set(batch.onboarding.actualDayNumber, batch.onboarding.actualMeanWeightG);
  }
  const growth: GrowthPoint[] = [];
  for (let d = 1; d <= currentDay; d++) {
    growth.push({ day: d, target: targetWeightForDay(d), actual: checkByDay.get(d) ?? null });
  }

  const feedByDay = new Map<number, number>();
  for (const log of batch.logs) {
    const day = daysBetween(batch.stockingDate, log.date) + 1;
    if (day < 1) continue;
    feedByDay.set(day, (feedByDay.get(day) ?? 0) + (log.feedActualKg ?? 0));
  }
  const initialBiomass = (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const fcr: FcrPoint[] = [];
  for (const check of batch.checks) {
    let feedToCheck = priorFeedKg;
    for (const [day, kg] of feedByDay) if (day <= check.dayNumber) feedToCheck += kg;
    const survivors = Math.max(batch.fingerlingsStocked - check.deathsToDate, 0);
    const gainKg = (survivors * check.meanWeightG) / 1000 - initialBiomass;
    fcr.push({
      day: check.dayNumber,
      fcr: gainKg > 0 ? Math.round((feedToCheck / gainKg) * 100) / 100 : null,
      target: 1.2,
    });
  }

  const feedMap = new Map<string, { target: number; actual: number }>();
  for (const log of batch.logs) {
    const key = log.date.toISOString().slice(0, 10);
    const cur = feedMap.get(key) ?? { target: 0, actual: 0 };
    feedMap.set(key, {
      target: cur.target + log.feedTargetKg,
      actual: cur.actual + (log.feedActualKg ?? 0),
    });
  }
  const feed: FeedPoint[] = Array.from(feedMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, v]) => ({
      date,
      target: Math.round(v.target * 10) / 10,
      actual: Math.round(v.actual * 10) / 10,
    }));

  const deathsMap = new Map<string, number>();
  for (const log of batch.logs) {
    if (log.deaths > 0) {
      const key = log.date.toISOString().slice(0, 10);
      deathsMap.set(key, (deathsMap.get(key) ?? 0) + log.deaths);
    }
  }
  let cumulative = batch.onboarding?.priorDeaths ?? 0;
  const mortality: MortalityPoint[] = [];
  for (const [date, daily] of Array.from(deathsMap.entries()).sort(([a], [b]) => a.localeCompare(b))) {
    cumulative += daily;
    mortality.push({ date, daily, cumulative });
  }

  const waterMap = new Map<string, { ph: number[]; tan: number[]; do: number[] }>();
  for (const log of batch.logs) {
    const key = log.date.toISOString().slice(0, 10);
    const cur = waterMap.get(key) ?? { ph: [], tan: [], do: [] };
    if (log.ph != null) cur.ph.push(log.ph);
    if (log.tanMgL != null) cur.tan.push(log.tanMgL);
    if (log.doMgL != null) cur.do.push(log.doMgL);
    waterMap.set(key, cur);
  }
  const avg = (a: number[]): number | null =>
    a.length ? Math.round((a.reduce((s, v) => s + v, 0) / a.length) * 100) / 100 : null;
  const water: WaterPoint[] = Array.from(waterMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([date, v]) => ({ date, ph: avg(v.ph), tan: avg(v.tan), do: avg(v.do) }));

  return {
    growth, fcr, feed, mortality, water,
    hasData: batch.logs.length > 0 || batch.checks.length > 0,
  };
}
SVC_CH

# ============================================================
# 12. PROJECTION SERVICE
# ============================================================
cat > src/server/services/projection.service.ts <<'SVC_PR'
import { prisma } from '@/lib/prisma';
import { daysBetween } from '@/lib/utils/date';
import { DEFAULT_PHASES } from '@/lib/automation/feed';

export type Confidence = 'INSUFFICIENT' | 'LOW' | 'MEDIUM' | 'HIGH';
export interface Range3 { point: number; low: number; high: number; }

export interface Projection {
  confidence: Confidence;
  inputs: {
    checksUsed: number; logsUsed: number; daysSinceLastCheck: number;
    currentDay: number; currentWeightG: number; currentSurvivors: number;
    currentBiomassKg: number; currentFcr: number | null;
    currentFeedStockKg: number | null; recentMortalityRate: number;
  };
  harvest: {
    targetWeightG: number; projectedDate: Date; daysFromNow: number;
    weightAtHarvest: Range3; finalSurvivalPct: Range3; finalFcr: Range3;
    finalBiomassKg: Range3; onTrackVsPlan: number;
  } | null;
  feed: {
    kgRequiredToHarvest: Range3; daysOfStockRemaining: number | null;
    reorderBy: Date | null; currentStockKg: number | null;
  } | null;
  finance: {
    projectedTotalCost: number | null; projectedCostPerKg: number | null;
    projectedRevenue: number | null; projectedProfit: number | null;
    priceUsedPerKg: number | null; totalCostSoFar: number | null;
  } | null;
  warnings: string[];
}

interface CheckPoint { day: number; weight: number; }

function targetWeightForDay(day: number): number {
  const p = DEFAULT_PHASES.find(p => day >= p.startDay && day <= p.endDay)
    ?? DEFAULT_PHASES[DEFAULT_PHASES.length - 1];
  const t = Math.max(0, Math.min(1, (day - p.startDay) / Math.max(p.endDay - p.startDay, 1)));
  return p.startWeightG + t * (p.endWeightG - p.startWeightG);
}

function fitSgrModel(points: CheckPoint[]): ((w: number) => number) | null {
  if (points.length < 3) return null;
  const xs: number[] = []; const ys: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]; const b = points[i + 1];
    const days = b.day - a.day;
    if (days <= 0 || a.weight <= 0 || b.weight <= 0) continue;
    xs.push(Math.log(Math.sqrt(a.weight * b.weight)));
    ys.push((100 * Math.log(b.weight / a.weight)) / days);
  }
  if (xs.length < 2) return null;
  const n = xs.length;
  const sx = xs.reduce((a, v) => a + v, 0); const sy = ys.reduce((a, v) => a + v, 0);
  const sxx = xs.reduce((a, v) => a + v * v, 0); const sxy = xs.reduce((a, v, i) => a + v * ys[i], 0);
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  return (w: number) => Math.max(0.05, intercept + slope * Math.log(Math.max(w, 1)));
}

function projectHarvestDay(startDay: number, startWeight: number, targetWeight: number, sgrFn: (w: number) => number, maxDays: number): number | null {
  let w = startWeight;
  for (let d = 0; d < maxDays; d++) {
    if (w >= targetWeight) return startDay + d;
    w = w * Math.exp(sgrFn(w) / 100);
  }
  return w >= targetWeight ? startDay + maxDays : null;
}

export async function getProjection(batchId: string, targetWeightG = 959): Promise<Projection> {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      pond: true, logs: { orderBy: { date: 'asc' } },
      checks: { orderBy: { dayNumber: 'asc' } }, onboarding: true,
      inputReceipts: { where: { itemType: 'FEED', isBackfill: true, unit: 'kg' } },
      sales: { orderBy: { date: 'desc' }, take: 5, include: { lines: true } },
      costs: true, harvests: { include: { costs: true } },
    },
  });
  if (!batch) throw new Error('Batch not found');

  const currentDay = Math.max(1, daysBetween(batch.stockingDate, new Date()) + 1);
  const priorFeedKg = batch.inputReceipts.reduce((a, r) => a + r.quantity, 0)
    || batch.onboarding?.priorFeedKg || 0;

  const points: CheckPoint[] = [];
  if (batch.onboarding) points.push({ day: batch.onboarding.actualDayNumber, weight: batch.onboarding.actualMeanWeightG });
  for (const c of batch.checks) points.push({ day: c.dayNumber, weight: c.meanWeightG });
  points.sort((a, b) => a.day - b.day);
  const uniquePoints = points.filter((p, i, arr) => i === 0 || p.day !== arr[i - 1].day);

  const latest = uniquePoints[uniquePoints.length - 1];
  const currentWeightG = latest?.weight ?? batch.avgStartWeightG;
  const daysSinceLastCheck = latest ? currentDay - latest.day : currentDay;

  const priorDeaths = batch.onboarding?.priorDeaths ?? 0;
  const dailyDeaths = batch.logs.reduce((a, l) => a + l.deaths, 0);
  const harvestDeaths = batch.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);
  const currentSurvivors = Math.max(batch.fingerlingsStocked - (priorDeaths + dailyDeaths + harvestDeaths), 0);
  const currentBiomassKg = (currentSurvivors * currentWeightG) / 1000;

  const fourteenDaysAgo = new Date(Date.now() - 14 * 86_400_000);
  const recentLogs = batch.logs.filter(l => l.date >= fourteenDaysAgo);
  const recentDeaths = recentLogs.reduce((a, l) => a + l.deaths, 0);
  const recentDays = Math.max(new Set(recentLogs.map(l => l.date.toISOString().slice(0, 10))).size, 1);
  const recentMortalityRate = currentSurvivors > 0 ? recentDeaths / recentDays / currentSurvivors : 0;

  const initialBiomassKg = (batch.fingerlingsStocked * batch.avgStartWeightG) / 1000;
  const systemFeedKg = batch.logs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0);
  const currentFeedKg = priorFeedKg + systemFeedKg;
  const currentGainKg = currentBiomassKg - initialBiomassKg;
  const currentFcr = currentGainKg > 0 ? currentFeedKg / currentGainKg : null;

  const lastCheckRecent = daysSinceLastCheck <= 10;
  const hasSpike = batch.logs.some(l => l.date >= new Date(Date.now() - 7 * 86_400_000)
    && l.deaths > Math.max(currentSurvivors * 0.01, 5));

  let confidence: Confidence = 'INSUFFICIENT';
  if (uniquePoints.length >= 4 && lastCheckRecent && batch.logs.length >= 20 && !hasSpike) confidence = 'HIGH';
  else if (uniquePoints.length >= 3 && daysSinceLastCheck <= 14 && batch.logs.length >= 10) confidence = 'MEDIUM';
  else if (uniquePoints.length >= 2 && daysSinceLastCheck <= 21 && batch.logs.length >= 5) confidence = 'LOW';

  const rangeFactor = confidence === 'HIGH' ? 0.05 : confidence === 'MEDIUM' ? 0.10 : 0.25;
  const warnings: string[] = [];
  if (confidence === 'INSUFFICIENT') warnings.push('Need at least 2 growth checks to project reliably.');
  if (daysSinceLastCheck > 14 && uniquePoints.length >= 2) warnings.push(`Last growth check ${daysSinceLastCheck}d ago — weigh again.`);
  if (hasSpike) warnings.push('Mortality spike in last 7 days — confidence downgraded.');
  if (currentFcr && currentFcr > 1.5) warnings.push(`Current FCR ${currentFcr.toFixed(2)} is above plan target 1.20.`);

  let predictSgr: ((w: number) => number) | null = fitSgrModel(uniquePoints);
  if (!predictSgr && uniquePoints.length >= 2) {
    const a = uniquePoints[uniquePoints.length - 2];
    const b = uniquePoints[uniquePoints.length - 1];
    const days = b.day - a.day;
    if (days > 0) {
      const lastSgr = (100 * Math.log(b.weight / a.weight)) / days;
      predictSgr = (w: number) => Math.max(0.05, lastSgr * Math.pow(b.weight / Math.max(w, 1), 0.15));
    }
  }

  let harvest: Projection['harvest'] = null;
  if (predictSgr && latest) {
    const daysToTarget = projectHarvestDay(latest.day, latest.weight, targetWeightG, predictSgr, 200);
    if (daysToTarget != null) {
      const daysFromNow = Math.max(0, daysToTarget - currentDay);
      let surv = currentSurvivors;
      for (let d = 0; d < daysFromNow; d++) surv = surv * (1 - recentMortalityRate);
      const projectedHarvestWeightG = Math.max(targetWeightG, currentWeightG);
      const finalBiomassKg = (surv * projectedHarvestWeightG) / 1000;
      const fcrBase = Math.max(1.15, currentFcr ?? 1.20);
      const survivalPct = (surv / batch.fingerlingsStocked) * 100;

      harvest = {
        targetWeightG: projectedHarvestWeightG,
        projectedDate: new Date(Date.now() + daysFromNow * 86_400_000),
        daysFromNow,
        weightAtHarvest: {
          point: Math.round(projectedHarvestWeightG),
          low: Math.round(projectedHarvestWeightG * (1 - rangeFactor)),
          high: Math.round(projectedHarvestWeightG * (1 + rangeFactor)),
        },
        finalSurvivalPct: {
          point: Math.round(survivalPct * 10) / 10,
          low: Math.max(0, Math.round((survivalPct - 2) * 10) / 10),
          high: Math.min(100, Math.round((survivalPct + 2) * 10) / 10),
        },
        finalFcr: {
          point: Math.round(fcrBase * 100) / 100,
          low: Math.round(fcrBase * (1 - rangeFactor) * 100) / 100,
          high: Math.round(fcrBase * (1 + rangeFactor) * 100) / 100,
        },
        finalBiomassKg: {
          point: Math.round(finalBiomassKg * 10) / 10,
          low: Math.round(finalBiomassKg * (1 - rangeFactor) * 10) / 10,
          high: Math.round(finalBiomassKg * (1 + rangeFactor) * 10) / 10,
        },
        onTrackVsPlan: Math.round(currentWeightG - targetWeightForDay(currentDay)),
      };
    }
  }

  const feedProduct = await prisma.feedProduct.findFirst({
    where: { farm: { sites: { some: { ponds: { some: { id: batch.pondId } } } } } },
  });
  const currentStockKg = feedProduct?.stockKg ?? null;

  let feed: Projection['feed'] = null;
  if (harvest) {
    const gainNeeded = Math.max(0, harvest.finalBiomassKg.point - currentBiomassKg);
    const kgRequired = gainNeeded * harvest.finalFcr.point;
    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);
    const recentFeedLogs = batch.logs.filter(l => l.date >= sevenDaysAgo && l.feedActualKg != null);
    const recentFeedDays = new Set(recentFeedLogs.map(l => l.date.toISOString().slice(0, 10))).size;
    const dailyConsumption = recentFeedDays > 0
      ? recentFeedLogs.reduce((a, l) => a + (l.feedActualKg ?? 0), 0) / recentFeedDays : null;

    let daysOfStockRemaining: number | null = null;
    let reorderBy: Date | null = null;
    if (currentStockKg != null && dailyConsumption && dailyConsumption > 0) {
      daysOfStockRemaining = Math.floor(currentStockKg / dailyConsumption);
      reorderBy = new Date(Date.now() + Math.max(0, daysOfStockRemaining - 7) * 86_400_000);
    }

    feed = {
      kgRequiredToHarvest: {
        point: Math.round(kgRequired),
        low: Math.round(gainNeeded * harvest.finalFcr.low),
        high: Math.round(gainNeeded * harvest.finalFcr.high),
      },
      daysOfStockRemaining, reorderBy, currentStockKg,
    };
  }

  let finance: Projection['finance'] = null;
  if (harvest && feed) {
    const inputAgg = await prisma.inputReceipt.aggregate({ where: { batchId }, _sum: { totalAmount: true } });
    const miscCost = batch.costs.reduce((a, c) => a + c.amount, 0);
    const harvestCost = batch.harvests.reduce((a, h) => a + h.costs.reduce((x, c) => x + c.amount, 0), 0);
    const totalCostSoFar = (inputAgg._sum.totalAmount ?? 0) + miscCost + harvestCost;
    const feedUnitPrice = feedProduct?.costPerKg ?? 0;
    const projectedTotalCost = totalCostSoFar + feed.kgRequiredToHarvest.point * feedUnitPrice;
    const lastSaleWithLines = batch.sales.find(s => s.lines.length > 0);
    const priceUsedPerKg = lastSaleWithLines
      ? lastSaleWithLines.lines.reduce((a, l) => a + l.weightKg * l.unitPrice, 0)
        / Math.max(lastSaleWithLines.lines.reduce((a, l) => a + l.weightKg, 0), 1)
      : null;
    const projectedRevenue = priceUsedPerKg ? harvest.finalBiomassKg.point * priceUsedPerKg : null;

    finance = {
      totalCostSoFar, projectedTotalCost,
      projectedCostPerKg: harvest.finalBiomassKg.point > 0 ? Math.round(projectedTotalCost / harvest.finalBiomassKg.point) : 0,
      projectedRevenue,
      projectedProfit: projectedRevenue != null ? Math.round(projectedRevenue - projectedTotalCost) : null,
      priceUsedPerKg,
    };
  }

  return {
    confidence,
    inputs: {
      checksUsed: uniquePoints.length, logsUsed: batch.logs.length, daysSinceLastCheck,
      currentDay, currentWeightG, currentSurvivors, currentBiomassKg, currentFcr,
      currentFeedStockKg: currentStockKg, recentMortalityRate,
    },
    harvest, feed, finance, warnings,
  };
}
SVC_PR

echo ""
echo "════════════════════════════════════════════"
echo "✓ Part 2a complete — 12 services"
echo "════════════════════════════════════════════"
echo ""
echo "Verify:"
echo "  npm run typecheck"
echo ""
echo "Then run Part 2b (14 API routes)."