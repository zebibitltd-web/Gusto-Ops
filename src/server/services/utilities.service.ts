import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { computeFixedBills, allocateShares, activeOn, monthBounds, monthRange, FIXED_TYPES } from '@/lib/finance/utilities';

export const SHARED_TYPES = ['DIESEL', 'WATER', 'LABOR', 'DEPRECIATION'] as const;
/** Diesel is an emergency expense: split equally per active pond. Others follow biomass. */
const ALLOCATION: Record<string, 'EQUAL' | 'BIOMASS'> = { DIESEL: 'EQUAL', WATER: 'BIOMASS', LABOR: 'BIOMASS', DEPRECIATION: 'BIOMASS' };

type Tx = Prisma.TransactionClient;

function overlap(month: string) {
  const { start, end } = monthBounds(month);
  return {
    stockingDate: { lte: new Date(end + 86_400_000 - 1) },
    OR: [{ closedAt: null }, { closedAt: { gte: new Date(start) } }],
  };
}

/** Read-only: what rent/power would be billed for this month, and which active ponds have no rate. */
export async function previewFixedBills(siteIds: string[], month: string, today = new Date()) {
  const batches = await prisma.batch.findMany({
    where: { pond: { siteId: { in: siteIds } }, isTest: false, ...overlap(month) },
    select: { id: true, pondId: true, stockingDate: true, closedAt: true, pond: { select: { code: true, site: { select: { code: true } } } } },
  });
  const rates = await prisma.pondRate.findMany({
    where: { pondId: { in: [...new Set(batches.map(b => b.pondId))] }, isTest: false },
    select: { id: true, pondId: true, type: true, amount: true, effectiveFrom: true, createdAt: true },
  });
  const computed = computeFixedBills({ month, today, batches, rates });
  // Pond codes repeat across sites, so labels carry the site.
  const code = new Map(batches.map(b => [b.pondId, `${b.pond.site.code} · ${b.pond.code}`]));
  const missing = [...new Map(computed.missing.map(m => [`${m.pondId}|${m.type}`, { pond: code.get(m.pondId) ?? m.pondId, type: m.type }])).values()]
    .sort((a, b) => a.pond.localeCompare(b.pond));
  return { batches, computed, missing };
}

/** Create or refresh rent/power bills. PAID bills are never touched. */
export async function refreshFixedBills(siteIds: string[], month: string) {
  const { batches, computed, missing } = await previewFixedBills(siteIds, month);
  const dueDate = new Date(monthBounds(month).end);
  return prisma.$transaction(async (tx) => {
    let created = 0, updated = 0, unchanged = 0, skippedPaid = 0, removed = 0;
    const keep = new Set<string>();
    for (const b of computed.bills) {
      keep.add(`${b.pondId}|${b.batchId}|${b.type}`);
      const where = { pondId_batchId_month_type: { pondId: b.pondId, batchId: b.batchId, month, type: b.type } };
      const existing = await tx.pondBill.findUnique({ where });
      if (!existing) {
        await tx.pondBill.create({ data: { pondId: b.pondId, batchId: b.batchId, month, type: b.type, amount: b.amount, dueDate } });
        created++;
      } else if (existing.status === 'PAID') {
        skippedPaid++;
      } else if (Math.abs(existing.amount - b.amount) > 0.005) {
        await tx.pondBill.update({ where: { id: existing.id }, data: { amount: b.amount } });
        updated++;
      } else unchanged++;
    }
    // Unpaid bills that no longer apply (rate removed, batch re-dated) are cleaned up.
    const stale = await tx.pondBill.findMany({
      where: { month, type: { in: [...FIXED_TYPES] }, status: 'PENDING', batchId: { in: batches.map(b => b.id) } },
    });
    for (const s of stale) {
      if (!keep.has(`${s.pondId}|${s.batchId}|${s.type}`)) { await tx.pondBill.delete({ where: { id: s.id } }); removed++; }
    }
    return { created, updated, unchanged, skippedPaid, removed, missing };
  });
}

/** Mean weight on a day: the latest weigh-in on or before it (so a later growth spurt does not rewrite how an old expense was split). */
function weightOn(b: { stockingDate: Date; avgStartWeightG: number; checks: { dayNumber: number; meanWeightG: number }[] }, day: Date): number {
  const dayNo = Math.floor((Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) - Date.UTC(b.stockingDate.getUTCFullYear(), b.stockingDate.getUTCMonth(), b.stockingDate.getUTCDate())) / 86_400_000) + 1;
  let w = b.avgStartWeightG;
  for (const c of b.checks) if (c.dayNumber <= dayNo) w = c.meanWeightG;
  return w;
}

/** Re-derive every shared-expense bill for one site + month from its ACTIVE events. */
export async function reallocateShared(tx: Tx, siteId: string, month: string) {
  const { start, end } = monthBounds(month);
  const events = await tx.sharedExpense.findMany({
    where: { siteId, status: 'ACTIVE', date: { gte: new Date(start), lt: new Date(end + 86_400_000) } },
  });
  const batches = await tx.batch.findMany({
    where: { pond: { siteId }, isTest: false, ...overlap(month) },
    select: {
      id: true, pondId: true, stockingDate: true, closedAt: true, fingerlingsStocked: true, fishTransferredOut: true,
      avgStartWeightG: true, checks: { orderBy: { dayNumber: 'asc' }, select: { dayNumber: true, meanWeightG: true } },
    },
  });

  const totals = new Map<string, { pondId: string; batchId: string; type: string; amount: number }>();
  for (const ev of events) {
    const act = activeOn(batches, ev.date);
    const method = ALLOCATION[ev.type] ?? 'EQUAL';
    const weights = act.map(b => method === 'EQUAL' ? 1
      : Math.max(b.fingerlingsStocked - b.fishTransferredOut, 0) * weightOn(b, ev.date));
    const shares = allocateShares(ev.amount, weights);
    act.forEach((b, i) => {
      const k = `${b.pondId}|${b.id}|${ev.type}`;
      const cur = totals.get(k) ?? { pondId: b.pondId, batchId: b.id, type: ev.type, amount: 0 };
      cur.amount = Math.round((cur.amount + shares[i]) * 100) / 100;
      totals.set(k, cur);
    });
    await tx.sharedExpense.update({ where: { id: ev.id }, data: { allocatedAmount: act.length ? ev.amount : 0 } });
  }

  const dueDate = new Date(end);
  let paidLocked = 0;
  for (const t of totals.values()) {
    const where = { pondId_batchId_month_type: { pondId: t.pondId, batchId: t.batchId, month, type: t.type } };
    const existing = await tx.pondBill.findUnique({ where });
    if (!existing) await tx.pondBill.create({ data: { ...t, month, dueDate } });
    else if (existing.status === 'PAID') { if (Math.abs(existing.amount - t.amount) > 0.005) paidLocked++; }
    else if (Math.abs(existing.amount - t.amount) > 0.005) await tx.pondBill.update({ where: { id: existing.id }, data: { amount: t.amount } });
  }
  // Remove unpaid shared bills whose events were voided or no longer have an active pond.
  const existingShared = await tx.pondBill.findMany({
    where: { month, status: 'PENDING', type: { in: [...SHARED_TYPES] }, pond: { siteId } },
  });
  for (const b of existingShared) {
    if (!totals.has(`${b.pondId}|${b.batchId}|${b.type}`)) await tx.pondBill.delete({ where: { id: b.id } });
  }
  return { events: events.length, paidLocked };
}

/**
 * Nightly job: keep rent/power bills and shared-expense allocations current for every site.
 * Only unpaid bills change (PAID are never touched). Also covers the previous month for the first
 * days of a new month so late-entered stocking/closing dates still land correctly.
 */
export async function refreshAllBills(today: Date) {
  const sites = await prisma.site.findMany({ where: { active: true }, select: { id: true } });
  const siteIds = sites.map(s => s.id);
  const ym = (d: Date) => d.toISOString().slice(0, 7);
  const months = [ym(today)];
  if (today.getUTCDate() <= 5) months.push(ym(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1))));

  const summary: Record<string, unknown> = {};
  for (const month of months) {
    const fixed = await refreshFixedBills(siteIds, month);
    let shared = 0;
    for (const siteId of siteIds) {
      await prisma.$transaction(async (tx) => { await reallocateShared(tx, siteId, month); });
      shared++;
    }
    summary[month] = { created: fixed.created, updated: fixed.updated, removed: fixed.removed, skippedPaid: fixed.skippedPaid, missingRates: fixed.missing.length, sitesReallocated: shared };
  }
  await prisma.auditLog.create({ data: { entity: 'PondBill', entityId: 'nightly', action: 'nightly_refresh', userId: null, afterJson: summary as any } });
  return summary;
}

export interface BackfillRow { month: string; expectedTotal: number; billedTotal: number; missingRates: number }

/** Read-only: for every month from the first stocking to now, what rent/power should be billed vs what is. */
export async function previewBackfill(siteIds: string[], today = new Date()): Promise<BackfillRow[]> {
  const first = await prisma.batch.findFirst({
    where: { pond: { siteId: { in: siteIds } }, isTest: false }, orderBy: { stockingDate: 'asc' }, select: { stockingDate: true },
  });
  if (!first) return [];
  const months = monthRange(first.stockingDate.toISOString().slice(0, 7), today.toISOString().slice(0, 7));
  const rows: BackfillRow[] = [];
  for (const month of months) {
    const [pv, billed] = await Promise.all([
      previewFixedBills(siteIds, month, today),
      prisma.pondBill.aggregate({ where: { month, type: { in: [...FIXED_TYPES] }, pond: { siteId: { in: siteIds } } }, _sum: { amount: true } }),
    ]);
    rows.push({
      month, expectedTotal: Math.round(pv.computed.bills.reduce((a, b) => a + b.amount, 0) * 100) / 100,
      billedTotal: Math.round((billed._sum.amount ?? 0) * 100) / 100, missingRates: pv.missing.length,
    });
  }
  return rows;
}

/** Create or refresh rent/power bills for every month that needs it. Paid bills are never changed. */
export async function backfillFixedBills(siteIds: string[], today = new Date()) {
  const rows = await previewBackfill(siteIds, today);
  const todo = rows.filter(r => Math.abs(r.expectedTotal - r.billedTotal) > 0.005);
  const results: { month: string; created: number; updated: number; skippedPaid: number; removed: number }[] = [];
  for (const r of todo) {
    const x = await refreshFixedBills(siteIds, r.month);
    results.push({ month: r.month, created: x.created, updated: x.updated, skippedPaid: x.skippedPaid, removed: x.removed });
  }
  return { months: todo.length, results };
}
