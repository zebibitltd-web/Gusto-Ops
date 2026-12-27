'use client';
import { useMemo, useState } from 'react';
import { filterPickItems, groupPickItems, setSelected, type PickItem } from '@/lib/ui/multi-pick';

/**
 * Checklist for choosing several items from a long list (ponds, batches). One column on phones, grouped, with search,
 * "select all" per group and a running count. Rows are full-width tap targets.
 */
export function MultiPick({ items, selected, onChange, noun = 'items', flagNote, searchAbove = 8 }: {
  items: PickItem[]; selected: string[]; onChange: (ids: string[]) => void; noun?: string;
  /** Meaning of the warning mark on flagged items, shown once under the list. */
  flagNote?: string; searchAbove?: number;
}) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => filterPickItems(items, query), [items, query]);
  const groups = useMemo(() => groupPickItems(shown), [shown]);
  const sel = new Set(selected);
  const shownIds = shown.map(i => i.id);
  const allShown = shownIds.length > 0 && shownIds.every(id => sel.has(id));

  return (
    <div className="space-y-2">
      {items.length > searchAbove && (
        <input type="search" inputMode="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${noun}`} aria-label={`Search ${noun}`} className="input" />
      )}
      <div className="flex items-center justify-between text-xs text-slate-600 px-0.5">
        <span aria-live="polite">{selected.length} of {items.length} selected</span>
        <span className="flex gap-3">
          <button type="button" className="text-teal-700 font-medium min-h-9 px-1" onClick={() => onChange(setSelected(selected, shownIds, !allShown))}>{allShown ? 'Clear shown' : query ? 'Select shown' : 'Select all'}</button>
          {selected.length > 0 && <button type="button" className="text-slate-500 min-h-9 px-1" onClick={() => onChange([])}>Clear</button>}
        </span>
      </div>
      <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
        {groups.length === 0 && <div className="p-4 text-sm text-slate-500 text-center">No {noun} match.</div>}
        {groups.map(g => {
          const ids = g.items.map(i => i.id);
          const all = ids.every(id => sel.has(id));
          const some = !all && ids.some(id => sel.has(id));
          return (
            <div key={g.name || 'all'}>
              {g.name && (
                <label className="flex items-center gap-3 px-3 min-h-11 bg-slate-50 text-sm font-semibold text-slate-800 sticky top-0 cursor-pointer">
                  <input type="checkbox" className="h-5 w-5" checked={all} ref={el => { if (el) el.indeterminate = some; }} onChange={() => onChange(setSelected(selected, ids, !all))} />
                  <span className="flex-1">{g.name}</span>
                  <span className="text-xs font-normal text-slate-500">{ids.filter(id => sel.has(id)).length}/{ids.length}</span>
                </label>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2">
                {g.items.map(i => (
                  <label key={i.id} className="flex items-center gap-3 px-3 min-h-11 text-sm cursor-pointer hover:bg-slate-50">
                    <input type="checkbox" className="h-5 w-5" checked={sel.has(i.id)} onChange={() => onChange(setSelected(selected, [i.id], !sel.has(i.id)))} />
                    <span className="flex-1 min-w-0">{i.label}{i.hint && <span className="block text-xs text-slate-500">{i.hint}</span>}</span>
                    {i.flag && <span className="text-amber-600" title={flagNote} aria-label={flagNote ?? 'Needs attention'}>⚠</span>}
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {flagNote && items.some(i => i.flag) && <p className="text-xs text-slate-500">⚠ {flagNote}</p>}
    </div>
  );
}
