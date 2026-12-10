'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

interface TaskRow {
  id: string; title: string; description: string | null;
  type: string; status: string; dueAt: string;
  pondCode: string | null; siteCode: string;
  assignedToName: string | null;
  completedByName: string | null;
}

interface Counts {
  open: number; pending: number; overdue: number; in_progress: number;
  completed: number; skipped: number; all: number;
}

interface Filters { pondId: string; type: string; assignee: string; q: string; }
interface PondOpt { id: string; code: string; siteCode: string; }
interface UserOpt { id: string; name: string; role: string; }

const TABS: { value: string; label: string; countKey: keyof Counts }[] = [
  { value: 'open', label: 'Open', countKey: 'open' },
  { value: 'pending', label: 'Pending', countKey: 'pending' },
  { value: 'overdue', label: 'Overdue', countKey: 'overdue' },
  { value: 'in_progress', label: 'In progress', countKey: 'in_progress' },
  { value: 'completed', label: 'Completed', countKey: 'completed' },
  { value: 'skipped', label: 'Skipped', countKey: 'skipped' },
  { value: 'all', label: 'All', countKey: 'all' },
];

const TYPES = ['WEIGH', 'POND_CLEANING', 'SORTING', 'MEDICATION', 'WATER_TEST', 'FEED_DELIVERY', 'EQUIPMENT_MAINTENANCE', 'HARVEST_PREP', 'CUSTOM'];

export function TasksClient({
  tasks, counts, tab, page, pageSize, total, filters, ponds, users, canManage,
}: {
  tasks: TaskRow[];
  counts: Counts;
  tab: string;
  page: number;
  pageSize: number;
  total: number;
  filters: Filters;
  sites: { id: string; code: string; name: string }[];
  ponds: PondOpt[];
  users: UserOpt[];
  canManage: boolean;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [searchInput, setSearchInput] = useState(filters.q);

  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== filters.q) updateFilter('q', searchInput);
    }, 400);
    return () => clearTimeout(t);
  }, [searchInput]);

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(sp.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    router.push(`/tasks?${next.toString()}`);
  }

  function setTab(newTab: string) {
    const next = new URLSearchParams(sp.toString());
    if (newTab === 'open') next.delete('tab');
    else next.set('tab', newTab);
    next.delete('page');
    router.push(`/tasks?${next.toString()}`);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const firstShown = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastShown = Math.min((page - 1) * pageSize + tasks.length, total);
  const hasFilters = !!(filters.pondId || filters.type || filters.assignee || filters.q);

  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-slate-200 overflow-x-auto">
        {TABS.map(t => {
          const active = t.value === tab;
          const count = counts[t.countKey];
          return (
            <button
              key={t.value}
              onClick={() => setTab(t.value)}
              className={`px-4 py-2 text-sm whitespace-nowrap transition-colors ${active ? 'border-b-2 border-teal-700 font-semibold text-teal-800' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {t.label}
              <span className={`ml-1.5 text-xs ${active ? 'text-teal-700' : 'text-slate-400'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder="Search title…" className="input max-w-xs" />
        <select value={filters.pondId} onChange={e => updateFilter('pond', e.target.value)} className="input max-w-[160px]">
          <option value="">All ponds</option>
          {ponds.map(p => <option key={p.id} value={p.id}>{p.siteCode} · {p.code}</option>)}
        </select>
        <select value={filters.type} onChange={e => updateFilter('type', e.target.value)} className="input max-w-[180px]">
          <option value="">All types</option>
          {TYPES.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ').toLowerCase()}</option>)}
        </select>
        <select value={filters.assignee} onChange={e => updateFilter('assignee', e.target.value)} className="input max-w-[180px]">
          <option value="">All assignees</option>
          {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        {hasFilters && <button onClick={() => router.push('/tasks')} className="btn-ghost text-xs">Clear filters</button>}
        <div className="ml-auto">
          {canManage && <Link href="/tasks/new" className="btn">+ New task</Link>}
        </div>
      </div>

      {tasks.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="empty-state">
            <div className="empty-state-icon mx-auto">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
            </div>
            <div className="empty-state-title">{hasFilters ? 'No tasks match these filters' : 'No tasks yet'}</div>
            <div className="empty-state-desc">{hasFilters ? 'Try clearing filters or checking a different tab.' : 'Tasks appear from batches or from manual creation.'}</div>
            {canManage && !hasFilters && <Link href="/tasks/new" className="btn mt-4">Create first task</Link>}
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <div className="overflow-x-auto w-full"><table className="data-table">
              <thead>
                <tr>
                  <th>Task</th><th>Pond</th><th>Due</th><th>Assignee</th><th>Status</th><th></th>
                </tr>
              </thead>
              <tbody>
                {tasks.map(t => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/tasks/${t.id}`} className="font-medium text-slate-900 hover:text-teal-700">{t.title}</Link>
                      <div className="text-xs text-slate-500 mt-0.5">{t.type.replace(/_/g, ' ').toLowerCase()} · {t.siteCode}</div>
                    </td>
                    <td className="text-slate-600 text-sm">{t.pondCode ?? '—'}</td>
                    <td className="text-slate-600 text-sm whitespace-nowrap">
                      {new Date(t.dueAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="text-slate-600 text-sm">{t.assignedToName ?? '—'}</td>
                    <td><StatusBadge status={t.status} /></td>
                    <td className="text-right"><Link href={`/tasks/${t.id}`} className="btn-sm">View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <div>Showing {firstShown}–{lastShown} of {total}</div>
          <div className="flex gap-1 items-center">
            <button onClick={() => updateFilter('page', String(Math.max(1, page - 1)))} disabled={page === 1} className="btn-sm">← Prev</button>
            <span className="px-3 py-1.5 text-slate-900">Page {page} of {totalPages}</span>
            <button onClick={() => updateFilter('page', String(Math.min(totalPages, page + 1)))} disabled={page === totalPages} className="btn-sm">Next →</button>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    PENDING: 'badge-neutral',
    OVERDUE: 'badge-danger',
    IN_PROGRESS: 'badge-info',
    COMPLETED: 'badge-success',
    SKIPPED: 'badge-warning',
  };
  return <span className={map[status] ?? 'badge-neutral'}>{status.toLowerCase().replace(/_/g, ' ')}</span>;
}
