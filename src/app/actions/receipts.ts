'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { updateReceipt, recordReceiptPayment, voidReceipt } from '@/server/services/receipt.service';

async function guard() {
  const scope = await getSessionScope();
  if (!scope) return { ok: false, code: 'unauthorized', message: 'Sign in' } as const;
  if (scope.role === 'FARM_HAND') return { ok: false, code: 'forbidden', message: 'Manager or Owner only' } as const;
  return { ok: true, scope } as const;
}
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const done = () => { revalidatePath('/inputs'); revalidatePath('/analytics'); revalidatePath('/admin/feed-products'); revalidatePath('/batches'); };
const fromError = <T,>(e: unknown): ActionResult<T> => {
  const status = (e as { status?: number })?.status;
  if ((e as { code?: string })?.code === 'DUPLICATE') return err('duplicate', (e as Error).message);
  return status && status < 500 ? err(status === 403 ? 'forbidden' : status === 404 ? 'not_found' : 'validation', (e as Error).message) : err('db_error', 'Internal error');
};

const editSchema = z.object({
  id: z.string().min(1),
  quantity: z.number().positive().max(1e9).optional(),
  unitPrice: z.number().nonnegative().max(1e9).optional(),
  deliveryDate: ymd.optional(),
});
export async function editInputReceipt(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = editSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try { await updateReceipt(p.data.id, p.data, g.scope.userId, g.scope.siteIds); done(); return ok({ id: p.data.id }); }
  catch (e) { return fromError(e); }
}

const paySchema = z.object({
  id: z.string().min(1), amount: z.number().positive().max(1e10), date: ymd,
  method: z.enum(['CASH', 'TRANSFER', 'POS', 'CHEQUE', 'OTHER']), reference: z.string().max(120).optional(), confirmDuplicate: z.boolean().optional(),
});
export async function payInputReceipt(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = paySchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try { await recordReceiptPayment(p.data.id, p.data, g.scope.userId, g.scope.siteIds); done(); return ok({ id: p.data.id }); }
  catch (e) { return fromError(e); }
}

const voidSchema = z.object({ id: z.string().min(1), reason: z.string().trim().min(3).max(300) });
export async function voidInputReceipt(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = voidSchema.safeParse(input);
  if (!p.success) return err('validation', 'Give a reason (at least 3 characters)');
  try { await voidReceipt(p.data.id, p.data.reason, g.scope.userId, g.scope.siteIds); done(); return ok({ id: p.data.id }); }
  catch (e) { return fromError(e); }
}
