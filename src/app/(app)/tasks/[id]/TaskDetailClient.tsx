'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { skipTask, assignTask, updateTask } from '@/app/actions/tasks';

interface TaskData {
  id: string; title: string; description: string | null;
  type: string; status: string; dueAt: string;
  assignedToId: string | null; assignedToName: string | null;
  pondCode: string | null; siteCode: string; siteName: string;
  batchId: string | null; batchPondCode: string | null;
  completedByName: string | null; completedAt: string | null;
  notes: string | null; photoUrl: string | null;
  createdByName: string | null; createdAt: string; updatedAt: string;
  templateTitle: string | null;
}

interface UserOpt { id: string; name: string; role: string; }
interface AuditRow { id: string; action: string; userId: string | null; createdAt: string; }

export function TaskDetailClient({
  task, users, auditLogs, canManage, canComplete,
}: {
  task: TaskData;
  users: UserOpt[];
  auditLogs: AuditRow[];
  canManage: boolean;
  canComplete: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showComplete, setShowComplete] = useState(false);
  const [showSkip, setShowSkip] = useState(false);
  const [completeNotes, setCompleteNotes] = useState('');
  const [skipReason, setSkipReason] = useState('');

  async function doComplete() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch('/api/tasks/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskId: task.id, notes: completeNotes || undefined }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setMsg(`Error: ${body.error ?? res.status}`);
      } else {
        setMsg('Task completed.');
        setShowComplete(false);
        router.refresh();
      }
    } catch (e: any) {
      setMsg(`Error: ${(e as Error).message}`);
    }
    setBusy(false);
  }

  async function doSkip() {
    setBusy(true); setMsg(null);
    const res = await skipTask({ taskId: task.id, reason: skipReason || undefined });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Task skipped.');
    setShowSkip(false);
    router.refresh();
  }

  async function doAssign(newUserId: string) {
    setBusy(true); setMsg(null);
    const res = await assignTask({ taskId: task.id, assignedToId: newUserId || null });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg(newUserId ? 'Task reassigned.' : 'Task unassigned.');
    router.refresh();
  }

  async function doUpdateDue(newDue: string) {
    if (!newDue) return;
    setBusy(true); setMsg(null);
    const res = await updateTask({ taskId: task.id, dueAt: new Date(newDue).toISOString() });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Due date updated.');
    router.refresh();
  }

  const isOpen = task.status === 'PENDING' || task.status === 'OVERDUE' || task.status === 'IN_PROGRESS';

  return (
    <div className="space-y-4">
      <div className="page-header">
        <div className="flex-1 min-w-0">
          <h1 className="page-title break-words">{task.title}</h1>
          <p className="page-subtitle">
            {task.type.replace(/_/g, ' ').toLowerCase()} · {task.siteCode}
            {task.pondCode && ` · Pond ${task.pondCode}`}
            {task.templateTitle && ` · from template "${task.templateTitle}"`}
          </p>
        </div>
        <StatusBadge status={task.status} />
      </div>

      {msg && (
        <div className="rounded-lg bg-sky-50 border border-sky-200 p-3 text-sm text-sky-800">{msg}</div>
      )}

      {task.description && (
        <div className="card p-6">
          <div className="text-xs text-slate-500 mb-1">Description</div>
          <p className="text-sm text-slate-900 whitespace-pre-wrap">{task.description}</p>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <div className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Details</h2>
          <dl className="text-sm space-y-2">
            <Row label="Due">
              {isOpen && canManage ? (
                <input
                  type="datetime-local"
                  defaultValue={toLocalInput(new Date(task.dueAt))}
                  onBlur={e => {
                    const v = e.target.value;
                    if (v && toLocalInput(new Date(task.dueAt)) !== v) doUpdateDue(v);
                  }}
                  className="input text-xs"
                />
              ) : (
                <span>{new Date(task.dueAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</span>
              )}
            </Row>
            <Row label="Assigned to">
              {canManage && isOpen ? (
                <select
                  value={task.assignedToId ?? ''}
                  onChange={e => doAssign(e.target.value)}
                  className="input text-xs"
                  disabled={busy}
                >
                  <option value="">— unassigned —</option>
                  {users.map(u => (
                    <option key={u.id} value={u.id}>{u.name} ({u.role.toLowerCase()})</option>
                  ))}
                </select>
              ) : (
                <span>{task.assignedToName ?? 'Unassigned'}</span>
              )}
            </Row>
            <Row label="Site"><span>{task.siteName} ({task.siteCode})</span></Row>
            {task.pondCode && <Row label="Pond"><span>{task.pondCode}</span></Row>}
            {task.batchId && (
              <Row label="Batch">
                <Link href={`/batches/${task.batchId}`} className="text-teal-700 hover:underline">
                  Pond {task.batchPondCode}
                </Link>
              </Row>
            )}
            <Row label="Created">
              <span className="text-xs">{new Date(task.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}{task.createdByName && ` · ${task.createdByName}`}</span>
            </Row>
          </dl>
        </div>

        <div className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">Status</h2>
          {task.completedAt ? (
            <div className="space-y-2 text-sm">
              <Row label="Completed">
                <span>{new Date(task.completedAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</span>
              </Row>
              <Row label="By"><span>{task.completedByName ?? 'Unknown'}</span></Row>
              {task.notes && (
                <div>
                  <div className="text-xs text-slate-500 mb-1">Notes</div>
                  <p className="text-slate-900 whitespace-pre-wrap bg-slate-50 p-2 rounded">{task.notes}</p>
                </div>
              )}
              {task.photoUrl && (
                <div>
                  <div className="text-xs text-slate-500 mb-1">Photo</div>
                  <a href={task.photoUrl} target="_blank" rel="noopener noreferrer">
                    <img src={task.photoUrl} alt="task" className="w-full max-h-48 object-cover rounded border border-slate-200" />
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-slate-600">Mark this task complete when the work is done. Or skip if it no longer applies.</p>
              {canComplete && (
                <>
                  {showComplete ? (
                    <div className="space-y-2">
                      <textarea
                        value={completeNotes}
                        onChange={e => setCompleteNotes(e.target.value)}
                        placeholder="Optional notes…"
                        className="input"
                        rows={2}
                        maxLength={1000}
                      />
                      <div className="flex gap-2">
                        <button onClick={doComplete} disabled={busy} className="btn">
                          {busy ? 'Saving…' : 'Confirm complete'}
                        </button>
                        <button onClick={() => setShowComplete(false)} className="btn-ghost">Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <button onClick={() => setShowComplete(true)} className="btn w-full">
                      ✓ Mark as complete
                    </button>
                  )}
                  {canManage && (
                    <>
                      {showSkip ? (
                        <div className="space-y-2">
                          <input
                            value={skipReason}
                            onChange={e => setSkipReason(e.target.value)}
                            placeholder="Why skipping? (optional)"
                            className="input"
                            maxLength={500}
                          />
                          <div className="flex gap-2">
                            <button onClick={doSkip} disabled={busy} className="btn-ghost text-rose-700">
                              {busy ? '…' : 'Confirm skip'}
                            </button>
                            <button onClick={() => setShowSkip(false)} className="btn-ghost">Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <button onClick={() => setShowSkip(true)} className="btn-ghost w-full text-rose-700">
                          Skip this task
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="card p-6">
        <h2 className="font-semibold text-slate-900 mb-3">Activity</h2>
        {auditLogs.length === 0 ? (
          <p className="text-sm text-slate-500">No activity yet.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {auditLogs.map(a => (
              <li key={a.id} className="flex items-center gap-3 text-slate-600">
                <span className="w-2 h-2 rounded-full bg-slate-300 flex-shrink-0" />
                <span className="font-medium text-slate-900">{a.action}</span>
                <span className="text-xs">{new Date(a.createdAt).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-900 text-right">{children}</dd>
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

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
