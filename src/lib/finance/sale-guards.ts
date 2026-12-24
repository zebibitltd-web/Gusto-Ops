/**
 * Pure rules that stop double recording and overselling. Services call these inside a transaction,
 * after locking the batch row, so two people saving at the same moment cannot both pass.
 */

/** Live weight is measured once and sold weight is rounded, so allow a small tolerance. */
export function stockTolerance(harvestedKg: number): number {
  return Math.max(0.5, harvestedKg * 0.01);
}

export interface StockCheck {
  ok: boolean;
  harvestedKg: number;
  soldKg: number;
  availableKg: number;
  requestedKg: number;
  message: string | null;
}

/** Can `requestedKg` be sold from a batch that has harvested `harvestedKg` and already sold `soldKg`? */
export function checkSaleStock(harvestedKg: number, soldKg: number, requestedKg: number): StockCheck {
  const availableKg = Math.max(harvestedKg - soldKg, 0);
  const ok = requestedKg <= availableKg + stockTolerance(harvestedKg);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  let message: string | null = null;
  if (!ok) {
    message = harvestedKg <= 0
      ? 'No harvest has been recorded for this batch yet. Record the harvest first, then record the sale.'
      : `Only ${r1(availableKg)} kg of the ${r1(harvestedKg)} kg harvested is still unsold, but this sale is ${r1(requestedKg)} kg. ` +
        'Check the weights, or record the missing harvest first.';
  }
  return { ok, harvestedKg, soldKg, availableKg, requestedKg, message };
}

const sameDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);

/** A sale is a probable duplicate when buyer, day and invoice total all match one entered in the last 7 days. */
export function isLikelyDuplicateSale(
  incoming: { buyerId: string; date: Date; totalAmount: number },
  existing: { buyerId: string; date: Date; totalAmount: number; createdAt: Date },
  now: Date = new Date(),
): boolean {
  if (existing.buyerId !== incoming.buyerId) return false;
  if (!sameDay(existing.date, incoming.date)) return false;
  if (Math.abs(existing.totalAmount - incoming.totalAmount) > 0.5) return false;
  return now.getTime() - existing.createdAt.getTime() <= 7 * 86_400_000;
}

/**
 * A payment is a probable duplicate when the same bank/POS reference was already used on this sale,
 * or the same amount and method was recorded for the same day in the last 15 minutes (a double tap).
 */
export function isLikelyDuplicatePayment(
  incoming: { amount: number; method: string; date: Date; reference?: string | null },
  existing: { amount: number; method: string; date: Date; reference?: string | null; createdAt: Date },
  now: Date = new Date(),
): boolean {
  const ref = (incoming.reference ?? '').trim().toLowerCase();
  if (ref && ref === (existing.reference ?? '').trim().toLowerCase()) return true;
  return Math.abs(existing.amount - incoming.amount) < 0.01
    && existing.method === incoming.method
    && sameDay(existing.date, incoming.date)
    && now.getTime() - existing.createdAt.getTime() <= 15 * 60_000;
}

/** A harvest is a probable duplicate when the same batch already has one that day with the same fish count and weight. */
export function isLikelyDuplicateHarvest(
  incoming: { date: Date; fishCount: number; liveWeightKg: number },
  existing: { date: Date; fishCount: number; liveWeightKg: number },
): boolean {
  return sameDay(existing.date, incoming.date)
    && existing.fishCount === incoming.fishCount
    && Math.abs(existing.liveWeightKg - incoming.liveWeightKg) < 0.05;
}

/** Fish being harvested (plus harvest deaths) cannot exceed the fish believed to be left in the pond. */
export function checkHarvestCount(survivors: number, fishCount: number, harvestMortality: number): { ok: boolean; message: string | null } {
  const need = fishCount + harvestMortality;
  const slack = Math.max(5, Math.round(survivors * 0.02));
  if (need <= survivors + slack) return { ok: true, message: null };
  return {
    ok: false,
    message: `This harvest is ${need.toLocaleString('en-US')} fish, but the records show only about ${survivors.toLocaleString('en-US')} left in the pond. ` +
      'Check the count, or record missing mortalities first.',
  };
}

/**
 * A purchase receipt is a probable duplicate when the same vendor, item, quantity, unit price and delivery day were
 * recorded in the last 15 minutes (a double tap on a slow connection), or the same vendor receipt number is reused.
 */
export function isLikelyDuplicateInput(
  incoming: { vendorId: string; itemName: string; quantity: number; unitPrice: number; deliveryDate: Date; receiptNo?: string | null },
  existing: { vendorId: string; itemName: string; quantity: number; unitPrice: number; deliveryDate: Date; receiptNo?: string | null; recordedAt: Date },
  now: Date = new Date(),
): boolean {
  if (existing.vendorId !== incoming.vendorId) return false;
  const no = (incoming.receiptNo ?? '').trim().toLowerCase();
  if (no && no === (existing.receiptNo ?? '').trim().toLowerCase()) return true;
  return existing.itemName.trim().toLowerCase() === incoming.itemName.trim().toLowerCase()
    && Math.abs(existing.quantity - incoming.quantity) < 1e-9
    && Math.abs(existing.unitPrice - incoming.unitPrice) < 0.005
    && sameDay(existing.deliveryDate, incoming.deliveryDate)
    && now.getTime() - existing.recordedAt.getTime() <= 15 * 60_000;
}

/** An invoice is overdue only once its whole due day has passed (due 24 Dec: overdue from 25 Dec). */
export function isInvoiceOverdue(dueDate: Date, today: Date): boolean {
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return day(dueDate) < day(today);
}

/**
 * What a buyer owes plus invoices still waiting for approval (they become debt the moment they are approved).
 * `limit` 0 means no limit has been set.
 */
export function creditCheck(limit: number, openBalance: number, pendingApprovalTotal: number, newSale: number):
  { ok: boolean; exposure: number; unlimited: boolean } {
  const exposure = Math.max(openBalance, 0) + Math.max(pendingApprovalTotal, 0) + newSale;
  if (!(limit > 0)) return { ok: true, exposure, unlimited: true };
  return { ok: exposure <= limit + 0.005, exposure, unlimited: false };
}

/**
 * The average weight of harvested fish against the batch's latest mean weight. A final harvest takes everything, so its
 * average should be close to the mean; a partial harvest picks the larger fish, so it may be well above it.
 */
export function harvestWeightCheck(avgG: number, meanG: number | null, type: 'PARTIAL' | 'FINAL' = 'PARTIAL'):
  { ok: boolean; message: string | null } {
  if (!meanG || meanG <= 0 || !(avgG > 0)) return { ok: true, message: null };
  const [lo, hi] = type === 'FINAL' ? [0.6, 1.6] : [0.5, 2.5];
  const ratio = avgG / meanG;
  if (ratio >= lo && ratio <= hi) return { ok: true, message: null };
  const g = (n: number) => `${Math.round(n).toLocaleString('en-US')} g`;
  return {
    ok: false,
    message: `These fish average ${g(avgG)} each, but the latest weigh-in puts the batch at about ${g(meanG)}. ` +
      'Check the fish count and the weight, or record a new weigh-in first.',
  };
}

/**
 * Fish sold by weight have no count. Estimate it from the batch's latest mean weight, never more than the fish believed to
 * remain (and at least 1). Returns null when no mean weight is known.
 */
export function estimateFishCount(kg: number, meanG: number | null | undefined, survivors?: number | null): number | null {
  if (!meanG || meanG <= 0 || !(kg > 0)) return null;
  const est = Math.max(1, Math.round((kg * 1000) / meanG));
  return survivors != null && survivors > 0 ? Math.min(est, survivors) : est;
}

/** The person who recorded a sale cannot be the one who approves it (a hand later promoted to manager, say). */
export function canApproveSale(recordedById: string | null | undefined, approverId: string): { ok: boolean; message: string | null } {
  if (recordedById && recordedById === approverId) return { ok: false, message: 'You recorded this sale, so someone else must approve it. Ask the owner or another manager.' };
  return { ok: true, message: null };
}
