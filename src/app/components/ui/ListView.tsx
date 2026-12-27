'use client';
import { useMemo, useState } from 'react';
import { applyListView } from '@/lib/ui/list-view';

export interface ListFilter<T> { key: string; label: string; test: (item: T) => boolean }
export interface ListSort<T> { key: string; label: string; compare: (a: T, b: T) => number }

interface Opts<T> {
  pageSize?: number;
  text: (item: T) => string;
  filters?: ListFilter<T>[];
  sorts?: ListSort<T>[];
}

/** State and results for a long list: search, filter chips, sort and "show more". */
export function useListView<T>(items: T[], o: Opts<T>) {
  const pageSize = o.pageSize ?? 25;
  const [query, setQuery] = useState('');
  const [filterKey, setFilterKey] = useState(o.filters?.[0]?.key ?? '');
  const [sortKey, setSortKey] = useState(o.sorts?.[0]?.key ?? '');
  const [limit, setLimit] = useState(pageSize);
  const filter = o.filters?.find(f => f.key === filterKey)?.test;
  const sort = o.sorts?.find(s => s.key === sortKey)?.compare;
  const result = useMemo(
    () => applyListView(items, { query, text: o.text, filter, sort, limit }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, query, filter, sort, limit],
  );
  // Any change to what is shown starts again at the first page.
  const reset = () => setLimit(pageSize);
  return {
    ...result, query, filterKey, sortKey,
    setQuery: (v: string) => { setQuery(v); reset(); },
    setFilterKey: (v: string) => { setFilterKey(v); reset(); },
    setSortKey: (v: string) => { setSortKey(v); reset(); },
    showMore: () => setLimit(l => l + pageSize),
    showAll: () => setLimit(Number.MAX_SAFE_INTEGER),
  };
}

type View<T> = ReturnType<typeof useListView<T>>;

/** Search box, filter chips (with counts) and sort picker for a list. */
export function ListToolbar<T>({ view, items, filters, sorts, placeholder = 'Search' }: {
  view: View<T>; items: T[]; filters?: ListFilter<T>[]; sorts?: ListSort<T>[]; placeholder?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-col sm:flex-row gap-2">
        <input type="search" inputMode="search" value={view.query} onChange={e => view.setQuery(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="input flex-1" />
        {sorts && sorts.length > 1 && (
          <select value={view.sortKey} onChange={e => view.setSortKey(e.target.value)} aria-label="Sort by" className="input sm:w-48">
            {sorts.map(s => <option key={s.key} value={s.key}>Sort: {s.label}</option>)}
          </select>
        )}
      </div>
      {filters && filters.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1" role="group" aria-label="Filter">
          {filters.map(f => {
            const n = items.filter(f.test).length;
            const on = view.filterKey === f.key;
            return (
              <button key={f.key} type="button" onClick={() => view.setFilterKey(f.key)} aria-pressed={on}
                className={`whitespace-nowrap rounded-full px-3 min-h-9 text-xs font-medium border transition-colors ${on ? 'bg-teal-600 border-teal-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                {f.label} <span className={on ? 'text-teal-100' : 'text-slate-400'}>{n}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** "Showing 25 of 80" with Show more / Show all. */
export function ShowMore<T>({ view, noun = 'items' }: { view: View<T>; noun?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 px-1 py-2">
      <span aria-live="polite">{view.matched === 0 ? `No ${noun} match.` : `Showing ${view.rows.length} of ${view.matched} ${noun}${view.matched !== view.total ? ` (${view.total} in all)` : ''}`}</span>
      {view.hasMore && (
        <span className="flex gap-2">
          <button type="button" onClick={view.showMore} className="btn-secondary">Show {Math.min(view.remaining, 25)} more</button>
          {view.remaining > 25 && <button type="button" onClick={view.showAll} className="btn-ghost">Show all</button>}
        </span>
      )}
    </div>
  );
}

/** A card whose body folds away. Closed by default so a form does not push a long list off the screen. */
export function CollapsibleCard({ title, subtitle, defaultOpen = false, children }: { title: string; subtitle?: string; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details className="card group" open={defaultOpen}>
      <summary className="flex items-center justify-between gap-3 p-4 cursor-pointer list-none min-h-14 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block font-semibold text-slate-900">{title}</span>
          {subtitle && <span className="block text-sm text-slate-500">{subtitle}</span>}
        </span>
        <svg className="w-5 h-5 text-slate-400 transition-transform group-open:rotate-180 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </summary>
      <div className="px-5 pb-5">{children}</div>
    </details>
  );
}
