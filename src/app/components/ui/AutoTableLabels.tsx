'use client';
import { useEffect } from 'react';

/** Copy each column heading onto its cells (data-label) so the stacked mobile layout can print "Heading: value" on every row. */
export function labelTables(root: ParentNode = document) {
  root.querySelectorAll<HTMLTableElement>('table.data-table:not(.table-scroll)').forEach((table) => {
    const heads = Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th')).map(th => th.textContent?.trim() ?? '');
    if (heads.length === 0) return;
    table.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((tr) => {
      const cells = Array.from(tr.children) as HTMLTableCellElement[];
      // A row that spans columns (empty state, totals) keeps the plain layout.
      if (cells.some(c => c.colSpan > 1)) { tr.dataset.plain = 'true'; return; }
      cells.forEach((c, i) => {
        if (c.tagName !== 'TD') return;
        const label = heads[i] ?? '';
        if (c.dataset.label !== label) c.dataset.label = label;
      });
    });
  });
}

/** Tables stack into cards below the md breakpoint (see globals.css). This labels their cells as pages render and change. */
export function AutoTableLabels() {
  useEffect(() => {
    labelTables();
    let raf = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => labelTables()); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
