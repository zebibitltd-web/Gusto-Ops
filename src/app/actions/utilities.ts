'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { isValidMonth } from '@/lib/finance/utilities';
import { refreshFixedBills, reallocateShared, SHARED_TYPES, previewBackfill, backfillFixedBills, type BackfillRow } from '@/server/services/utilities.service';
import { rateInForce } from '@/lib/finance/utilities';

async function managerScope() {
  const scope = await getSessionScope();
  if (!scope) return { ok: false, code: 'unauthorized', message: 'Sign in' } as const;
  if (scope.role === 'FARM_HAND') return { ok: false, code: 'forbidden', message: 'Manager or Owner only' } as const;
  return { ok: true, scope } as const;
}
const refresh = () => { revalidatePath('/finance/utilities'); revalidatePath('/analytics'); revalidatePath('/ponds'); };

/** Create/refresh rent + flat power bills for every pond that had an active batch in the month. */
export async function generateMonthlyBills(month: string): Promise<ActionResult<Awaited<ReturnType<typeof refreshFixedBills>>>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  if (!isValidMonth(month)) return err('validation', 'Invalid month');
  try {
    const r = await refreshFixedBills(g.scope.siteIds, month);
    await audit('PondBill', 'bulk', 'generate_fixed_bills', g.scope.userId, null, { month, ...r, missing: r.missing.length });
    refresh();
    return ok(r);
  } catch { return err('db_error', 'Internal error'); }
}

const sharedSchema = z.object({
  siteId: z.string().min(1),
  type: z.enum(SHARED_TYPES),
  amount: z.number().positive().max(1e10),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  litres: z.number().positive().max(1e6).optional(),
  notes: z.string().max(500).optional(),
});

/** Log a site-level expense (e.g. emergency diesel). Allocated to ponds with an active batch on that date. */
export async function logSharedExpense(input: unknown): Promise<ActionResult<{ id: string; allocated: boolean }>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  const p = sharedSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  if (!g.scope.siteIds.includes(p.data.siteId)) return err('forbidden', 'Wrong site');
  const date = new Date(`${p.data.date}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return err('validation', 'Invalid date');
  if (date.getTime() > Date.now() + 86_400_000) return err('validation', 'Date cannot be in the future');
  const month = p.data.date.slice(0, 7);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const ev = await tx.sharedExpense.create({
        data: { siteId: p.data.siteId, type: p.data.type, amount: p.data.amount, date, litres: p.data.litres ?? null, notes: p.data.notes ?? null, createdById: g.scope.userId },
      });
      await reallocateShared(tx, p.data.siteId, month);
      const after = await tx.sharedExpense.findUnique({ where: { id: ev.id } });
      await audit('SharedExpense', ev.id, 'create', g.scope.userId, null, after, undefined, tx);
      return { id: ev.id, allocated: (after?.allocatedAmount ?? 0) > 0 };
    });
    refresh();
    return ok(result);
  } catch { return err('db_error', 'Internal error'); }
}

/** Void (never delete) a shared expense. Unpaid allocations are removed; paid ones are left and flagged. */
export async function voidSharedExpense(input: { id: string; reason: string }): Promise<ActionResult<{ id: string }>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  const reason = (input.reason ?? '').trim();
  if (reason.length < 3) return err('validation', 'Give a reason for voiding');
  const ev = await prisma.sharedExpense.findUnique({ where: { id: input.id } });
  if (!ev || !g.scope.siteIds.includes(ev.siteId)) return err('forbidden', 'Wrong site');
  if (ev.status === 'VOIDED') return err('conflict', 'Already voided');
  try {
    await prisma.$transaction(async (tx) => {
      await tx.sharedExpense.update({ where: { id: ev.id }, data: { status: 'VOIDED', voidReason: reason, voidedById: g.scope.userId, voidedAt: new Date(), allocatedAmount: 0 } });
      await reallocateShared(tx, ev.siteId, ev.date.toISOString().slice(0, 7));
      await audit('SharedExpense', ev.id, 'void', g.scope.userId, ev, { status: 'VOIDED', reason }, undefined, tx);
    });
    refresh();
    return ok({ id: ev.id });
  } catch { return err('db_error', 'Internal error'); }
}

const bulkRateSchema = z.object({
  pondIds: z.array(z.string()).min(1).max(100),
  type: z.enum(['RENT', 'POWER']),
  amount: z.number().nonnegative().max(1e10),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** Set the same monthly rent or flat power rate on several ponds at once. */
export async function setPondRatesBulk(input: unknown): Promise<ActionResult<{ count: number; skipped: number }>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  const p = bulkRateSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const effective = new Date(`${p.data.effectiveFrom}T00:00:00.000Z`);
  if (Number.isNaN(effective.getTime())) return err('validation', 'Invalid date');
  try {
    const ponds = await prisma.pond.findMany({ where: { id: { in: p.data.pondIds }, siteId: { in: g.scope.siteIds } }, select: { id: true } });
    if (ponds.length !== p.data.pondIds.length) return err('forbidden', 'One or more ponds are outside your sites');
    // Skip ponds that already have exactly this rate in force on that date (avoids duplicate rows on repeat saves).
    const existing = await prisma.pondRate.findMany({
      where: { pondId: { in: ponds.map(x => x.id) }, type: p.data.type, isTest: false },
      select: { id: true, pondId: true, type: true, amount: true, effectiveFrom: true, createdAt: true },
    });
    const todo = ponds.filter(pd => rateInForce(existing, pd.id, p.data.type, effective.getTime())?.amount !== p.data.amount);
    await prisma.$transaction(async (tx) => {
      for (const pd of todo) {
        const rate = await tx.pondRate.create({ data: { pondId: pd.id, type: p.data.type, amount: p.data.amount, effectiveFrom: effective } });
        await audit('PondRate', rate.id, 'create', g.scope.userId, null, rate, undefined, tx);
      }
    });
    refresh();
    return ok({ count: todo.length, skipped: ponds.length - todo.length });
  } catch { return err('db_error', 'Internal error'); }
}

export async function markBillPaid(id: string): Promise<ActionResult<{ id: string }>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  const bill = await prisma.pondBill.findUnique({ where: { id }, include: { pond: { select: { siteId: true } } } });
  if (!bill || !g.scope.siteIds.includes(bill.pond.siteId)) return err('forbidden', 'Wrong site');
  if (bill.status === 'PAID') return err('conflict', 'Already paid');
  try {
    await prisma.pondBill.update({ where: { id }, data: { status: 'PAID' } });
    await audit('PondBill', id, 'mark_paid', g.scope.userId, { status: bill.status }, { status: 'PAID' });
    refresh();
    return ok({ id });
  } catch { return err('db_error', 'Internal error'); }
}

/** Read-only preview of every month that rent/power bills would be created or changed for. */
export async function previewBillBackfill(): Promise<ActionResult<{ rows: BackfillRow[] }>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  try { return ok({ rows: await previewBackfill(g.scope.siteIds) }); } catch { return err('db_error', 'Internal error'); }
}

/** Create/refresh rent and power bills for every month from the first stocking to now (paid bills untouched). */
export async function runBillBackfill(): Promise<ActionResult<{ months: number; created: number; updated: number }>> {
  const g = await managerScope();
  if (!g.ok) return err(g.code, g.message);
  try {
    const r = await backfillFixedBills(g.scope.siteIds);
    const created = r.results.reduce((a, x) => a + x.created, 0);
    const updated = r.results.reduce((a, x) => a + x.updated, 0);
    await audit('PondBill', 'bulk', 'backfill_fixed_bills', g.scope.userId, null, { months: r.months, created, updated });
    refresh();
    return ok({ months: r.months, created, updated });
  } catch { return err('db_error', 'Internal error'); }
}
