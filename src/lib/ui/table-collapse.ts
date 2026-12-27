/** Phone layout: which columns stay visible while a table row is folded. */
export const SUMMARY_COLUMNS = 3;
/** Rows with this many cells or fewer are never folded. */
export const FOLD_ABOVE = 4;

/**
 * `marked` = which headings carry data-summary. Marked columns win; with none marked the first three are kept.
 * Returns the indexes to keep visible, or null when the row is short enough to show in full.
 */
export function summaryColumns(marked: boolean[], cellCount: number): Set<number> | null {
  if (cellCount <= FOLD_ABOVE) return null;
  const picked = marked.map((m, i) => (m && i < cellCount ? i : -1)).filter(i => i >= 0);
  const keep = picked.length ? picked : Array.from({ length: Math.min(SUMMARY_COLUMNS, cellCount) }, (_, i) => i);
  return new Set(keep);
}
