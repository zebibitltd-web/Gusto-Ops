/**
 * Pure rules for voiding an approved sale and for correcting a harvest weight.
 * A voided sale is kept (invoice number stays used) and marked REJECTED with "Voided: <reason>", so every existing total,
 * stock check and credit check already ignores it. To correct a wrong invoice: void it, then enter a new one.
 */
export type Check = { ok: true } | { ok: false; message: string; status: number };

const VOIDABLE = ['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE'];
export const VOID_PREFIX = 'Voided: ';
export const isVoided = (s: { status: string; rejectionReason: string | null }) => s.status === 'REJECTED' && (s.rejectionReason ?? '').startsWith(VOID_PREFIX);

export function canVoidSale(i: { role: string; status: string; livePayments: number; batchStatus: string | null; reason: string }): Check {
  if (i.role !== 'OWNER' && i.role !== 'MANAGER') return { ok: false, status: 403, message: 'Manager or Owner only.' };
  if ((i.reason ?? '').trim().length < 3) return { ok: false, status: 400, message: 'Give a reason (at least 3 characters).' };
  if (i.status === 'PENDING_APPROVAL') return { ok: false, status: 409, message: 'This sale is waiting for approval. Reject it instead.' };
  if (i.status === 'REJECTED') return { ok: false, status: 409, message: 'This sale is already rejected or voided.' };
  if (!VOIDABLE.includes(i.status)) return { ok: false, status: 409, message: 'This sale cannot be voided.' };
  if (i.livePayments > 0) return { ok: false, status: 409, message: 'Payments are recorded on this invoice. Reverse them first (Payments, Reverse), then void the invoice.' };
  if (i.batchStatus === 'ARCHIVED') return { ok: false, status: 409, message: 'This batch is archived.' };
  return { ok: true };
}

/**
 * What to do with the harvest linked to a voided sale.
 * A pond-side harvest was created only to record that sale, so it goes with it (the fish return to the pond) unless something else
 * depends on it. A harvest recorded on its own stays: those fish really were harvested, and their weight is simply unsold again.
 */
export function planHarvestUndo(h: { method: string | null; otherLiveSales: number; costCount: number }, otherHarvests: number, batchStatus: string | null) {
  const remove = h.method === 'pond-side' && h.otherLiveSales === 0 && h.costCount === 0;
  return { removeHarvest: remove, reopenBatch: remove && otherHarvests === 0 && batchStatus === 'HARVESTING' };
}

const tol = (kg: number) => Math.max(kg * 0.01, 0.5);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function planHarvestWeight(i: {
  role: string; reason: string; oldKg: number; newKg: number; fishCount: number;
  soldOnHarvestKg: number; batchHarvestedKg: number; batchSoldKg: number; batchStatus: string;
}): (Check & { ok: false }) | { ok: true; factor: number; avgWeightG: number; unchanged: boolean } {
  if (i.role !== 'OWNER' && i.role !== 'MANAGER') return { ok: false, status: 403, message: 'Manager or Owner only.' };
  if (i.reason.trim().length < 3) return { ok: false, status: 400, message: 'Give a reason (at least 3 characters).' };
  if (i.batchStatus === 'ARCHIVED') return { ok: false, status: 409, message: 'This batch is archived.' };
  if (!Number.isFinite(i.newKg) || i.newKg <= 0 || i.newKg > 1_000_000) return { ok: false, status: 400, message: 'Enter a weight greater than zero.' };
  if (i.newKg + tol(i.newKg) < i.soldOnHarvestKg) {
    return { ok: false, status: 409, message: `${r2(i.soldOnHarvestKg)} kg of this harvest is already invoiced, so the weight cannot be lower than that. Void the invoice first if it was wrong.` };
  }
  const batchAfter = i.batchHarvestedKg - i.oldKg + i.newKg;
  if (batchAfter + tol(batchAfter) < i.batchSoldKg) {
    return { ok: false, status: 409, message: `The batch has ${r2(i.batchSoldKg)} kg invoiced, which is more than the ${r2(batchAfter)} kg harvested after this change.` };
  }
  return { ok: true, factor: i.oldKg > 0 ? i.newKg / i.oldKg : 1, avgWeightG: (i.newKg * 1000) / Math.max(i.fishCount, 1), unchanged: Math.abs(i.newKg - i.oldKg) < 0.0005 };
}

/** Scale grade weights to the corrected total; the rounding remainder goes on the first line so they sum exactly. */
export function scaleLines<T extends { weightKg: number }>(lines: T[], factor: number, newKg: number): number[] {
  if (lines.length === 0) return [];
  const w = lines.map(l => r2(l.weightKg * factor));
  w[0] = r2(w[0] + (r2(newKg) - w.reduce((a, x) => a + x, 0)));
  return w;
}
