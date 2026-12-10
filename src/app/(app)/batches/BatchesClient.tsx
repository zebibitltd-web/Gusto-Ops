'use client';
import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';

interface BatchItem {
  id: string;
  pondCode: string;
  siteCode: string;
  status: string;
  stockingDate: string;
  fingerlingsStocked: number;
  feedBrand: string;
  proteinPct: number;
  cohortCode: string | null;
  day: number;
}

interface Props {
  batches: BatchItem[];
  total: number;
  currentPage: number;
  totalPages: number;
  filter: string;
  query: string;
  canManage: boolean;
}

const TABS = [
  { id: 'active', label: 'Active & Harvesting' },
  { id: 'closed', label: 'Closed & Archived' },
  { id: 'all', label: 'All Batches' },
];

export function BatchesClient({ batches, total, currentPage, totalPages, filter, query, canManage }: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const [searchInput, setSearchInput] = useState(query);

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== query) {
        const next = new URLSearchParams(sp.toString());
        if (searchInput) next.set('q', searchInput);
        else next.delete('q');
        next.delete('page'); // Reset to page 1 on search
        router.push(`/batches?${next.toString()}`);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [searchInput, query, sp, router]);

  const firstShown = total === 0 ? 0 : (currentPage - 1) * 20 + 1;
  const lastShown = Math.min((currentPage - 1) * 20 + batches.length, total);

  return (
    <div className="space-y-4">
      {/* Search and Tabs */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex gap-1 border-b border-slate-200 overflow-x-auto w-full sm:w-auto">
          {TABS.map(t => {
            const active = filter === t.id;
            const href = `/batches?status=${t.id}${query ? `&q=${query}` : ''}`;
            return (
              <Link
                key={t.id}
                href={href}
                className={`px-4 py-2 text-sm whitespace-nowrap transition-colors ${active ? 'border-b-2 border-teal-700 font-semibold text-teal-800' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {t.label}
              </Link>
            );
          })}
        </div>
        <input
          type="search"
          placeholder="Search cohort or pond..."
          value={searchInput}
          onChange={e => setSearchInput(e.target.value)}
          className="input max-w-xs"
        />
      </div>

      {/* Batch List */}
      {batches.length === 0 ? (
        <div className="card p-12 text-center flex flex-col items-center justify-center">
          <h3 className="text-lg font-semibold text-slate-900">No batches found</h3>
          <p className="text-sm text-slate-500 mt-1">
            {query ? 'No batches match your search.' : `There are no ${filter} batches to display.`}
          </p>
          {canManage && !query && filter === 'active' && (
            <Link href="/batches/new" className="btn mt-4">Create first batch</Link>
          )}
        </div>
      ) : (
        <div className="grid gap-3">
          {batches.map(b => {
            const isActive = b.status === 'ACTIVE' || b.status === 'HARVESTING';
            return (
              <Link key={b.id} href={`/batches/${b.id}`} className="card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 group hover:border-teal-300 transition-colors">
                <div className="flex items-center gap-4 min-w-0">
                  {/* Pond Code Badge */}
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-lg font-bold flex-shrink-0 ${isActive ? 'bg-teal-50 text-teal-700' : 'bg-slate-100 text-slate-500'}`}>
                    {b.pondCode}
                  </div>
                  
                  {/* Info */}
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 flex flex-wrap items-center gap-2">
                      {b.cohortCode || `Batch ${b.id.slice(0, 4).toUpperCase()}`}
                      <span className="text-[10px] uppercase tracking-wider bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded-sm">{b.siteCode}</span>
                    </div>
                    <div className="text-sm text-slate-500 mt-0.5 truncate">
                      {b.fingerlingsStocked.toLocaleString()} fish · {b.feedBrand} {b.proteinPct}%
                    </div>
                  </div>
                </div>

                {/* Stats & Status */}
                <div className="flex items-center justify-between sm:justify-end gap-6 sm:w-1/2">
                  <div className="text-left sm:text-right">
                    <div className="text-sm font-medium text-slate-900">Day {isActive ? b.day : '—'}</div>
                    <div className="text-xs text-slate-500">Stocked {new Date(b.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>
                      {b.status.toLowerCase()}
                    </span>
                    <svg className="w-4 h-4 text-slate-400 group-hover:text-teal-600 group-hover:translate-x-0.5 transition-all" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600 pt-4">
          <div>Showing {firstShown}–{lastShown} of {total}</div>
          <div className="flex gap-1 items-center">
            <button
              onClick={() => {
                const next = new URLSearchParams(sp.toString());
                next.set('page', String(Math.max(1, currentPage - 1)));
                router.push(`/batches?${next.toString()}`);
              }}
              disabled={currentPage === 1}
              className="btn-sm"
            >
              ← Prev
            </button>
            <span className="px-3 py-1.5 text-slate-900">Page {currentPage} of {totalPages}</span>
            <button
              onClick={() => {
                const next = new URLSearchParams(sp.toString());
                next.set('page', String(Math.min(totalPages, currentPage + 1)));
                router.push(`/batches?${next.toString()}`);
              }}
              disabled={currentPage === totalPages}
              className="btn-sm"
            >
              Next →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
