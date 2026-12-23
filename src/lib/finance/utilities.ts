/**
 * Pure billing rules for pond utilities. No database access: everything is passed in
 * so the rules can be unit-tested and reused by the page (preview) and the actions (write).
 *
 * Rules (owner-approved):
 *  - Rent and flat power are set per pond by a Manager/Owner as a MONTHLY amount with an effective date.
 *  - A pond is only billed for the days it has an active batch (stocking day .. closing day, inclusive).
 *  - Each active day costs monthlyRate / daysInMonth, using the rate in force on that day.
 *  - The current month accrues only up to today.
 *  - Empty / resting ponds are never billed.
 */
export interface BillBatch { id: string; pondId: string; stockingDate: Date; closedAt: Date | null }
export interface BillRate { id: string; pondId: string; type: string; amount: number; effectiveFrom: Date; createdAt: Date }
export interface FixedBill { pondId: string; batchId: string; type: 'RENT' | 'POWER'; amount: number; activeDays: number }
export interface MissingRate { pondId: string; batchId: string; type: 'RENT' | 'POWER' }

export const FIXED_TYPES = ['RENT', 'POWER'] as const;

export function isValidMonth(m: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
}

const DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

export function monthBounds(month: string): { start: number; end: number; days: number } {
  const [y, m] = month.split('-').map(Number);
  const start = Date.UTC(y, m - 1, 1);
  const end = Date.UTC(y, m, 0);
  return { start, end, days: (end - start) / DAY + 1 };
}

/** The rate in force on `day`: latest effectiveFrom <= day; ties broken by creation time (newest wins). */
export function rateInForce(rates: BillRate[], pondId: string, type: string, day: number): BillRate | null {
  let best: BillRate | null = null;
  for (const r of rates) {
    if (r.pondId !== pondId || r.type !== type) continue;
    if (utcDay(r.effectiveFrom) > day) continue;
    if (!best
      || utcDay(r.effectiveFrom) > utcDay(best.effectiveFrom)
      || (utcDay(r.effectiveFrom) === utcDay(best.effectiveFrom) && r.createdAt.getTime() > best.createdAt.getTime())) best = r;
  }
  return best;
}

export function computeFixedBills(input: { month: string; today: Date; batches: BillBatch[]; rates: BillRate[] }) {
  const { start, end, days } = monthBounds(input.month);
  const lastBillable = Math.min(end, utcDay(input.today));
  const bills: FixedBill[] = [];
  const missing: MissingRate[] = [];

  for (const b of input.batches) {
    const from = Math.max(start, utcDay(b.stockingDate));
    const to = Math.min(lastBillable, b.closedAt ? utcDay(b.closedAt) : lastBillable);
    if (to < from) continue;
    const activeDays = (to - from) / DAY + 1;

    for (const type of FIXED_TYPES) {
      let amount = 0;
      let sawMissing = false;
      for (let d = from; d <= to; d += DAY) {
        const r = rateInForce(input.rates, b.pondId, type, d);
        if (!r) { sawMissing = true; continue; }
        amount += r.amount / days;
      }
      if (sawMissing) missing.push({ pondId: b.pondId, batchId: b.id, type });
      amount = Math.round(amount * 100) / 100;
      if (amount > 0) bills.push({ pondId: b.pondId, batchId: b.id, type, amount, activeDays });
    }
  }
  return { bills, missing };
}

/** Split `amount` across weighted targets; shares are rounded to kobo and sum EXACTLY to amount. */
export function allocateShares(amount: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const total = weights.reduce((a, w) => a + Math.max(w, 0), 0);
  const w = total > 0 ? weights.map(x => Math.max(x, 0)) : weights.map(() => 1);
  const wt = w.reduce((a, x) => a + x, 0);
  const cents = Math.round(amount * 100);
  const raw = w.map(x => (x / wt) * cents);
  const shares = raw.map(Math.floor);
  let rem = cents - shares.reduce((a, x) => a + x, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; rem > 0; k = (k + 1) % order.length, rem--) shares[order[k].i]++;
  return shares.map(x => x / 100);
}

/** Batches that held their pond on `day` (stocking day through closing day, inclusive). */
export function activeOn<T extends { stockingDate: Date; closedAt: Date | null }>(batches: T[], day: Date): T[] {
  const d = utcDay(day);
  return batches.filter(b => utcDay(b.stockingDate) <= d && (!b.closedAt || utcDay(b.closedAt) >= d));
}

/** Inclusive list of 'YYYY-MM' from `from` to `to` (capped so a bad date cannot create hundreds of months). */
export function monthRange(from: string, to: string, cap = 36): string[] {
  if (!isValidMonth(from) || !isValidMonth(to) || from > to) return [];
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while ((y < ty || (y === ty && m <= tm)) && out.length < cap) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
