'use client';

import { confirmAction, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export interface TaskItem {
  id: string;
  title: string;
  description: string | null;
  dueAt: string;
  status: string;
  type: string;
  pondCode: string | null;
  siteCode: string;
}

export function TaskList({ tasks, role }: { tasks: TaskItem[]; role: string }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  const canVerify = role === 'OWNER' || role === 'MANAGER';

  async function handleComplete(taskId: string) {
    const msg = canVerify 
      ? 'Mark this task as completed?' 
      : 'Submit this task for manager approval?';
    if (!await confirmAction(msg, { confirmLabel: canVerify ? 'Complete' : 'Submit' })) return;
    
    setBusyId(taskId);
    try {
      const res = await fetch('/api/tasks/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId }),
      });
      if (!res.ok) {
        const data = await res.json();
        notify(data.error || 'Failed to complete task');
      } else {
        router.refresh();
      }
    } catch (e) {
      notify('Network error. Try again.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleVerify(taskId: string) {
    if (!await confirmAction('Approve this task as completed?', { confirmLabel: 'Approve' })) return;
    setBusyId(taskId);
    try {
      const res = await fetch('/api/tasks/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId }),
      });
      if (!res.ok) {
        const data = await res.json();
        notify(data.error || 'Failed to verify task');
      } else {
        router.refresh();
      }
    } catch (e) {
      notify('Network error. Try again.');
    } finally {
      setBusyId(null);
    }
  }

  if (tasks.length === 0) {
    return (
      <div className="card p-12 text-center">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-slate-100 mb-4">
          <svg className="w-6 h-6 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
          </svg>
        </div>
        <h3 className="text-lg font-semibold text-slate-900">No tasks found</h3>
        <p className="text-sm text-slate-500 mt-1">There are no tasks in this view right now.</p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto w-full">
        <table className="data-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Pond</th>
              <th>Due Date</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id}>
                <td>
                  <Link href={`/tasks/${t.id}`} className="font-medium text-slate-900 hover:text-teal-700">
                    {t.title}
                  </Link>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {t.type.replace(/_/g, ' ').toLowerCase()} · {t.siteCode}
                  </div>
                </td>
                <td className="text-slate-600 text-sm">{t.pondCode ?? '—'}</td>
                <td className="text-slate-600 text-sm whitespace-nowrap">
                  {new Date(t.dueAt).toLocaleString('en-GB', {
                    timeZone: 'Africa/Lagos',
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </td>
                <td>
                  <StatusBadge status={t.status} />
                </td>
                <td className="text-right space-x-2 whitespace-nowrap">
                  {/* APPROVE BUTTON */}
                  {t.status === 'PENDING_VERIFICATION' && canVerify && (
                    <button
                      onClick={() => handleVerify(t.id)}
                      disabled={busyId === t.id}
                      className="btn-sm bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {busyId === t.id ? '...' : 'Approve'}
                    </button>
                  )}

                  {/* COMPLETE BUTTON */}
                  {['PENDING', 'IN_PROGRESS', 'OVERDUE'].includes(t.status) && (
                    <button
                      onClick={() => handleComplete(t.id)}
                      disabled={busyId === t.id}
                      className="btn-sm bg-slate-800 text-white hover:bg-slate-900 disabled:opacity-50"
                    >
                      {busyId === t.id ? '...' : 'Complete'}
                    </button>
                  )}

                  <Link href={`/tasks/${t.id}`} className="btn-sm">
                    View
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    PENDING: 'badge-neutral',
    OVERDUE: 'badge-danger',
    IN_PROGRESS: 'badge-info',
    PENDING_VERIFICATION: 'badge-warning',
    COMPLETED: 'badge-success',
    SKIPPED: 'badge-neutral',
  };

  const label = status === 'PENDING_VERIFICATION' 
    ? 'Pending Approval' 
    : status.toLowerCase().replace(/_/g, ' ');

  return <span className={map[status] ?? 'badge-neutral'}>{label}</span>;
}
