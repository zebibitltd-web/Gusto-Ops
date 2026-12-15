/** Quantities are floats; never show or compare raw float residue (e.g. -1.77e-15). */
export function cleanQty(n: number | null | undefined, dp = 2): number {
  if (n === null || n === undefined || !Number.isFinite(n)) return 0;
  if (Math.abs(n) < 0.000001) return 0;
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

/** Display form: no scientific notation, no trailing noise, thousands separators. */
export function fmtQty(n: number | null | undefined, dp = 2): string {
  return cleanQty(n, dp).toLocaleString('en-US', { maximumFractionDigits: dp });
}
