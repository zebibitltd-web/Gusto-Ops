/** Cohort code: C-yymmdd-POND from the stocking date; a second batch for the same pond and day gets -2, -3 ... */
export function buildCohortCode(stockingDate: Date, pondCode: string, taken: Iterable<string | null | undefined>): string {
  const base = `C-${new Date(stockingDate).toISOString().slice(2, 10).replace(/-/g, '')}-${pondCode}`;
  const used = new Set<string>();
  for (const t of taken) if (t) used.add(t);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
