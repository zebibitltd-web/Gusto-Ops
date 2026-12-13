'use server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

const schema = z.object({
  batchId: z.string().min(1),
  feed: z.number().nonnegative().max(1e10),
  fingerlings: z.number().nonnegative().max(1e10),
  other: z.number().nonnegative().max(1e10),
});

const CATEGORY = { feed: 'OPENING_FEED', fingerlings: 'OPENING_FINGERLINGS', other: 'OPENING_OTHER' } as const;

/**
 * Record what a batch had already cost BEFORE it was onboarded into the system
 * (prior feed, fingerlings, other). Idempotent: one record per category; 0 removes it.
 * Replaces list-price estimates with real figures. Every change is audited.
 */
export async function setOpeningCosts(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const batch = await prisma.batch.findUnique({ where: { id: p.data.batchId }, include: { pond: { select: { siteId: true } } } });
  if (!batch || !scope.siteIds.includes(batch.pond.siteId)) return err('forbidden', 'Wrong site');
  if (batch.status === 'CLOSED' || batch.status === 'ARCHIVED') return err('conflict', 'Batch is closed');

  try {
    await prisma.$transaction(async (tx) => {
      for (const key of ['feed', 'fingerlings', 'other'] as const) {
        const amount = p.data[key];
        const category = CATEGORY[key];
        const existing = await tx.costRecord.findFirst({ where: { batchId: batch.id, category } });
        if (existing && amount === existing.amount) continue;
        if (existing && amount === 0) {
          await tx.costRecord.delete({ where: { id: existing.id } });
          await audit('CostRecord', existing.id, 'opening_cost_remove', scope.userId, existing, null, undefined, tx);
        } else if (existing) {
          const updated = await tx.costRecord.update({ where: { id: existing.id }, data: { amount } });
          await audit('CostRecord', existing.id, 'opening_cost_update', scope.userId, existing, updated, undefined, tx);
        } else if (amount > 0) {
          const created = await tx.costRecord.create({
            data: { batchId: batch.id, category, amount, date: batch.stockingDate, note: 'Opening balance (before system onboarding)' },
          });
          await audit('CostRecord', created.id, 'opening_cost_create', scope.userId, null, created, undefined, tx);
        }
      }
    });
    revalidatePath(`/batches/${batch.id}`);
    return ok({ id: batch.id });
  } catch {
    return err('db_error', 'Internal error');
  }
}
