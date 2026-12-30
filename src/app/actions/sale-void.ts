'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { voidSale, correctHarvestWeight } from '@/server/services/sale-void.service';

function fromError<T>(e: unknown): ActionResult<T> {
  const status = (e as { status?: number })?.status;
  if ((e as { code?: string })?.code === 'WEIGHT_CHECK') return err('weight_check', (e as Error).message);
  if (status && status < 500) return err(status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : 'validation', (e as Error).message);
  return err('db_error', 'Internal error');
}
async function guard() {
  const scope = await getSessionScope();
  if (!scope) return { ok: false, code: 'unauthorized', message: 'Sign in' } as const;
  if (scope.role === 'FARM_HAND') return { ok: false, code: 'forbidden', message: 'Manager or Owner only' } as const;
  return { ok: true, scope } as const;
}
const refresh = (batchId?: string | null, saleId?: string) => {
  revalidatePath('/sales'); revalidatePath('/analytics'); revalidatePath('/dashboard'); revalidatePath('/buyers');
  if (saleId) revalidatePath(`/sales/${saleId}`);
  if (batchId) revalidatePath(`/batches/${batchId}`);
};

/** Void an approved sale (reverse its payments first). */
export async function voidSaleAction(input: unknown): Promise<ActionResult<{ saleId: string; harvestRemoved: boolean }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = z.object({ saleId: z.string().min(1), reason: z.string().trim().min(3, 'Give a reason (at least 3 characters).').max(300) }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const r = await voidSale(p.data.saleId, p.data.reason, g.scope.userId, g.scope.role, g.scope.siteIds);
    refresh(r.batchId, p.data.saleId);
    return ok({ saleId: p.data.saleId, harvestRemoved: r.harvestRemoved });
  } catch (e) { return fromError(e); }
}

/** Correct the live weight of a harvest. */
export async function correctHarvestWeightAction(input: unknown): Promise<ActionResult<{ harvestId: string }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = z.object({
    harvestId: z.string().min(1), liveWeightKg: z.number().positive().max(1_000_000),
    reason: z.string().trim().min(3, 'Give a reason (at least 3 characters).').max(300), confirmWeight: z.boolean().optional(),
  }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const h = await correctHarvestWeight(p.data, g.scope.userId, g.scope.role, g.scope.siteIds);
    refresh(h.batchId);
    return ok({ harvestId: h.id });
  } catch (e) { return fromError(e); }
}
