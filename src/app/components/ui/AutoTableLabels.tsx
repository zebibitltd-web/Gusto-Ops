'use client';
import { useEffect } from 'react';
import { summaryColumns } from '@/lib/ui/table-collapse';

/** Copy each column heading onto its cells (data-label) so the stacked mobile layout can print "Heading: value" on every row. */
export function labelTables(root: ParentNode = document) {
  root.querySelectorAll<HTMLTableElement>('table.data-table:not(.table-scroll)').forEach((table) => {
    const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th'));
    const heads = ths.map(th => th.textContent?.trim() ?? '');
    const marked = ths.map(th => th.hasAttribute('data-summary'));
    if (heads.length === 0) return;
    table.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((tr) => {
      const cells = Array.from(tr.children) as HTMLTableCellElement[];
      // A row that spans columns (empty state, totals) keeps the plain layout.
      if (cells.some(c => c.colSpan > 1)) { tr.dataset.plain = 'true'; return; }
      const keep = summaryColumns(marked, cells.length);
      if (keep) { if (tr.dataset.fold !== 'true') tr.dataset.fold = 'true'; } else if (tr.dataset.fold) { delete tr.dataset.fold; delete tr.dataset.open; }
      cells.forEach((c, i) => {
        if (c.tagName !== 'TD') return;
        const label = heads[i] ?? '';
        if (c.dataset.label !== label) c.dataset.label = label;
        const sum = !keep || keep.has(i);
        if (sum) { if (c.dataset.summary !== 'true') c.dataset.summary = 'true'; } else if (c.dataset.summary) delete c.dataset.summary;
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
    // Phones: tapping a folded row opens or closes its details (taps on links, buttons and fields are left alone).
    const onClick = (e: MouseEvent) => {
      if (!window.matchMedia('(max-width: 767px)').matches) return;
      const t = e.target as HTMLElement;
      if (t.closest('a, button, input, select, textarea, label, summary')) return;
      const tr = t.closest<HTMLTableRowElement>('table.data-table:not(.table-scroll) tbody tr[data-fold]');
      if (!tr) return;
      if (tr.dataset.open) delete tr.dataset.open; else tr.dataset.open = 'true';
    };
    document.addEventListener('click', onClick);
    return () => { mo.disconnect(); cancelAnimationFrame(raf); document.removeEventListener('click', onClick); };
  }, []);
  return null;
}
