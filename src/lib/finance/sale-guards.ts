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
