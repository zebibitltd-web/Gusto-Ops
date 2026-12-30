'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { reverseSalePayment } from '@/server/services/sale.service';
import { reverseReceiptPayment } from '@/server/services/receipt.service';

const schema = z.object({ paymentId: z.string().min(1), reason: z.string().trim().min(3, 'Give a reason (at least 3 characters).').max(300) });

function fromError<T>(e: unknown): ActionResult<T> {
  const status = (e as { status?: number })?.status;
  if (status && status < 500) {
    return err(status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : 'validation', (e as Error).message);
  }
  return err('db_error', 'Internal error');
}

async function guard() {
  const scope = await getSessionScope();
  if (!scope) return { ok: false, code: 'unauthorized', message: 'Sign in' } as const;
  if (scope.role === 'FARM_HAND') return { ok: false, code: 'forbidden', message: 'Manager or Owner only' } as const;
  return { ok: true, scope } as const;
}

/** Reverse a payment received from a buyer. Kept for audit; the invoice balance is recomputed. */
export async function reverseSalePaymentAction(input: unknown): Promise<ActionResult<{ saleId: string }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const r = await reverseSalePayment(p.data.paymentId, p.data.reason, g.scope.userId, g.scope.role, g.scope.siteIds);
    revalidatePath(`/sales/${r.saleId}`); revalidatePath('/sales'); revalidatePath('/analytics'); revalidatePath('/buyers'); revalidatePath('/dashboard');
    return ok({ saleId: r.saleId });
  } catch (e) { return fromError(e); }
}

/** Reverse a payment made to a vendor. Kept for audit; the receipt's paid amount is recomputed. */
export async function reverseInputPaymentAction(input: unknown): Promise<ActionResult<{ receiptId: string }>> {
  const g = await guard(); if (!g.ok) return err(g.code, g.message);
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const r = await reverseReceiptPayment(p.data.paymentId, p.data.reason, g.scope.userId, g.scope.role, g.scope.siteIds);
    revalidatePath('/inputs'); revalidatePath('/analytics');
    return ok({ receiptId: r.receiptId });
  } catch (e) { return fromError(e); }
}
