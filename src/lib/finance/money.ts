/**
 * Money is stored as floating point, so every amount is rounded to the kobo (2 decimals) where it is written. That stops
 * 0.1 + 0.2 style drift from accumulating in totals, balances and "paid in full" checks.
 */
export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** quantity x price, rounded to the kobo. */
export const lineAmount = (qty: number, price: number): number => round2(qty * price);

/** Sum of amounts, each rounded first, rounded again. */
export const sumAmounts = (xs: number[]): number => round2(xs.reduce((a, x) => a + round2(x), 0));

/** INV-2026-0007 */
export const formatInvoiceNo = (year: number, n: number): string => `INV-${year}-${String(n).padStart(4, '0')}`;

/** Mean of values weighted by `weight`; falls back to a plain mean when no weight is positive. */
export function weightedMean(items: { value: number; weight: number }[]): number {
  if (!items.length) return 0;
  const w = items.reduce((a, i) => a + Math.max(i.weight, 0), 0);
  if (w <= 0) return items.reduce((a, i) => a + i.value, 0) / items.length;
  return items.reduce((a, i) => a + i.value * Math.max(i.weight, 0), 0) / w;
}
