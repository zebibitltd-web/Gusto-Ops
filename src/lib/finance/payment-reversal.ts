/**
 * Pure rules for reversing a recorded payment (sales and vendor receipts).
 * A payment is never deleted: it is marked reversed with who/when/why, and the cached paid amount is
 * recomputed from the payments that still count, so the balance can never drift.
 */
import { paymentStatusFor } from './receipt-edit';

const EPS = 0.01;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type Check = { ok: true } | { ok: false; message: string };

export function reasonOk(reason: string | null | undefined): Check {
  return (reason ?? '').trim().length >= 3 ? { ok: true } : { ok: false, message: 'Give a reason (at least 3 characters).' };
}

export function canReversePayment(p: { reversedAt: Date | string | null }, role: string): Check {
  if (role !== 'OWNER' && role !== 'MANAGER') return { ok: false, message: 'Manager or Owner only.' };
  if (p.reversedAt) return { ok: false, message: 'This payment is already reversed.' };
  return { ok: true };
}

/** Sum of the payments that still count, excluding the one being reversed. */
export function remainingPaid(payments: { id: string; amount: number; reversedAt: Date | string | null }[], reversingId: string): number {
  return r2(payments.filter(p => p.id !== reversingId && !p.reversedAt).reduce((a, p) => a + p.amount, 0));
}

export type SaleStatus = 'PENDING_APPROVAL' | 'UNPAID' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'REJECTED';

/** New paid amount and status for a sale after a reversal. Overdue is re-applied by the nightly check. */
export function saleAfterReversal(total: number, remaining: number, status: SaleStatus):
  { ok: false; message: string } | { ok: true; paidAmount: number; status: 'UNPAID' | 'PARTIAL' | 'PAID' } {
  if (status === 'PENDING_APPROVAL' || status === 'REJECTED') return { ok: false, message: 'This sale is not approved, so it has no payments to reverse.' };
  const paidAmount = Math.min(Math.max(r2(remaining), 0), r2(total));
  return { ok: true, paidAmount, status: paymentStatusFor(paidAmount, total) };
}

export function receiptAfterReversal(total: number, remaining: number) {
  const paidAmount = Math.min(Math.max(r2(remaining), 0), r2(total));
  return { paidAmount, status: paymentStatusFor(paidAmount, total) };
}

export { EPS };
