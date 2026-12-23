'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { FEED_REASONS, STANDARD_RAMP } from '@/lib/automation/feed-plan';
import { todayLagos } from '@/lib/utils/date-input';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const utcMidnight = (s: string) => new Date(`${s}T00:00:00.000Z`);
const todayStr = () => todayLagos();

async function loadBatch(batchId: string) {
  const scope = await getSessionScope();
  if (!scope) return { ok: false, code: 'unauthorized', message: 'Sign in' } as const;
  if (scope.role === 'FARM_HAND') return { ok: false, code: 'forbidden', message: 'Manager or Owner only' } as const;
  const batch = await prisma.batch.findUnique({ where: { id: batchId }, include: { pond: { select: { siteId: true } } } });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return { ok: false, code: 'forbidden', message: 'Wrong site' } as const;
  if (batch.status !== 'ACTIVE' && batch.status !== 'HARVESTING') return { ok: false, code: 'conflict', message: 'Batch is not active' } as const;
  return { ok: true, scope, batch } as const;
}
const done = (batchId: string) => { revalidatePath(`/batches/${batchId}`); revalidatePath('/dashboard'); };

const scheduleSchema = z.object({
  batchId: z.string().min(1),
  meals: z.enum(['BOTH', 'AM_ONLY', 'PM_ONLY']),
  rationPct: z.number().min(10).max(150),
  /** Day-shift share of the daily ration when both shifts feed (default 40). */
  amSharePct: z.number().min(5).max(95).optional(),
  effectiveFrom: ymd,
  note: z.string().max(300).optional(),
});

/** Change which meals a batch is fed (effective-dated; earlier days keep their old schedule). */
export async function setFeedSchedule(input: unknown): Promise<ActionResult<{ id: string }>> {
  const p = scheduleSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const g = await loadBatch(p.data.batchId);
  if (!g.ok) return err(g.code, g.message);
  const from = utcMidnight(p.data.effectiveFrom);
  if (p.data.effectiveFrom > todayStr()) return err('validation', 'The schedule cannot start in the future');
  if (from < utcMidnight(g.batch.stockingDate.toISOString().slice(0, 10))) return err('validation', 'Date is before the batch was stocked');
  try {
    const row = await prisma.feedSchedule.create({
      data: { batchId: g.batch.id, effectiveFrom: from, meals: p.data.meals, rationPct: p.data.rationPct, amSharePct: p.data.meals === 'BOTH' ? (p.data.amSharePct ?? null) : null, note: p.data.note ?? null, createdById: g.scope.userId },
    });
    await audit('FeedSchedule', row.id, 'create', g.scope.userId, null, row);
    done(g.batch.id);
    return ok({ id: row.id });
  } catch { return err('db_error', 'Internal error'); }
}

const holdSchema = z.object({
  batchId: z.string().min(1),
  levelPct: z.number().min(0).max(90),
  reason: z.enum(FEED_REASONS),
  startedOn: ymd,
  note: z.string().max(300).optional(),
});

/** Start an open-ended feed hold (no fixed length). Ended by resumeFeeding. */
export async function startFeedHold(input: unknown): Promise<ActionResult<{ id: string }>> {
  const p = holdSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const g = await loadBatch(p.data.batchId);
  if (!g.ok) return err(g.code, g.message);
  if (p.data.startedOn > todayStr()) return err('validation', 'A hold cannot start in the future');
  const open = await prisma.feedHold.findFirst({ where: { batchId: g.batch.id, endedOn: null }, select: { id: true } });
  if (open) return err('conflict', 'A feed hold is already open for this batch. Resume feeding first.');
  try {
    const row = await prisma.feedHold.create({
      data: { batchId: g.batch.id, startedOn: utcMidnight(p.data.startedOn), levelPct: p.data.levelPct, reason: p.data.reason, note: p.data.note ?? null, startedById: g.scope.userId },
    });
    await audit('FeedHold', row.id, 'start', g.scope.userId, null, row);
    done(g.batch.id);
    return ok({ id: row.id });
  } catch { return err('db_error', 'Internal error'); }
}

const resumeSchema = z.object({
  holdId: z.string().min(1),
  resumedOn: ymd,
  ramp: z.enum(['NONE', 'STANDARD']),
});

/** End a hold. `resumedOn` is the first day feeding is back (optionally ramped up). */
export async function resumeFeeding(input: unknown): Promise<ActionResult<{ id: string }>> {
  const p = resumeSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const hold = await prisma.feedHold.findUnique({ where: { id: p.data.holdId } });
  if (!hold) return err('not_found', 'Hold not found');
  if (hold.endedOn) return err('conflict', 'This hold has already ended');
  const g = await loadBatch(hold.batchId);
  if (!g.ok) return err(g.code, g.message);
  if (p.data.resumedOn > todayStr()) return err('validation', 'Resume date cannot be in the future');
  const resumed = utcMidnight(p.data.resumedOn);
  try {
    if (resumed <= hold.startedOn) {
      // Started and ended with no held day in between: nothing to keep, but record that it happened.
      await prisma.feedHold.delete({ where: { id: hold.id } });
      await audit('FeedHold', hold.id, 'cancel', g.scope.userId, hold, null);
    } else {
      const upd = await prisma.feedHold.update({
        where: { id: hold.id },
        data: { endedOn: resumed, endedById: g.scope.userId, rampPcts: p.data.ramp === 'STANDARD' ? STANDARD_RAMP.join(',') : null },
      });
      await audit('FeedHold', hold.id, 'resume', g.scope.userId, hold, upd);
    }
    done(g.batch.id);
    return ok({ id: hold.id });
  } catch { return err('db_error', 'Internal error'); }
}
