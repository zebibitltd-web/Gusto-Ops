'use client';
import { useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';

export interface TaskItem {
  id: string; title: string; description: string | null;
  dueAt: string; status: string; type: string;
  pondCode: string | null; siteCode: string;
}

export function TaskList({ tasks: initial }: { tasks: TaskItem[] }) {
  const [tasks, setTasks] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { submit, online } = useOnlineMutation<{ id: string; status: string }>('/api/tasks/complete');

  async function complete(id: string) {
    setBusy(id); setMsg(null);
    const res = await submit({ taskId: id });
    if (res.queued) {
      setTasks(ts => ts.map(t => t.id === id ? { ...t, status: 'COMPLETED' } : t));
      setMsg('Task queued — will sync when online.');
    } else if (res.error) setMsg(`Failed: ${res.error}`);
    else {
      setTasks(ts => ts.map(t => t.id === id ? { ...t, status: 'COMPLETED' } : t));
      setMsg('Task completed.');
    }
    setBusy(null);
  }

  if (tasks.length === 0) {
    return (
      <div className="card p-12">
        <div className="empty-state">
          <div className="empty-state-icon">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </div>
          <div className="empty-state-title">No pending tasks</div>
          <div className="empty-state-desc">You&apos;re all caught up.</div>
        </div>
      </div>
    );
  }

  const now = Date.now();
  return (
    <div className="space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline — completions will sync'}</div>
      {msg && <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-sm text-sky-800">{msg}</div>}
      
      {/* MOBILE CARDS & DESKTOP LIST UNIFIED */}
      <div className="grid grid-cols-1 gap-3">
        {tasks.map(t => {
          const due = new Date(t.dueAt).getTime();
          const overdue = t.status === 'PENDING' && due < now;
          return (
            <div key={t.id} className={`card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${overdue ? 'border-rose-200 bg-rose-50/50' : ''}`}>
              <div className="flex items-start gap-3 flex-1 min-w-0">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${overdue ? 'bg-rose-100 text-rose-600' : 'bg-slate-100 text-slate-600'}`}>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900 text-sm">{t.pondCode ? `${t.pondCode} · ` : ''}{t.title}</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {new Date(t.dueAt).toISOString().replace('T', ' ').slice(0, 16)}
                    <span className="mx-1.5">·</span>{t.type.toLowerCase().replace(/_/g, ' ')}
                    <span className="mx-1.5">·</span>{t.siteCode}
                  </div>
                  {t.description && <div className="text-xs text-slate-400 mt-1 line-clamp-2">{t.description}</div>}
                </div>
              </div>
              <div className="flex-shrink-0 self-start sm:self-center w-full sm:w-auto mt-2 sm:mt-0">
                {t.status === 'PENDING' || t.status === 'OVERDUE' || t.status === 'IN_PROGRESS' ? (
                  <button className="btn-sm w-full sm:w-auto" disabled={busy === t.id} onClick={() => complete(t.id)}>
                    {busy === t.id ? '…' : 'Mark done'}
                  </button>
                ) : (
                  <span className="badge-success block text-center">{t.status.toLowerCase()}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
