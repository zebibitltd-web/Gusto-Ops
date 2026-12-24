'use client';
import { promptText, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { skipTask, assignTask, updateTask } from '@/app/actions/tasks';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { Dialog } from '@/app/components/ui/Dialog';
import { DateTimePicker } from '@/app/components/ui/DatePicker';

export function TaskDetailClient({ task, users, role }: { task: any, users: any[], role: string }) {
  const router = useRouter();
  const { submit } = useOnlineMutation('/api/tasks/complete');
  
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState('');

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ title: task.title, description: task.description || '', dueAt: task.dueAt.slice(0, 16), assignedToId: task.assignedToId || '' });

  const isManager = role === 'OWNER' || role === 'MANAGER';
  const isCompleted = task.status === 'COMPLETED';

  async function handleComplete() {
    setBusy(true); setMsg('');
    const res = await submit({ taskId: task.id, notes });
    setBusy(false);
    if (res.queued) setMsg('Queued offline.');
    else if (res.error) setMsg(`Error: ${res.error}`);
    else { router.refresh(); setMsg('Task completed successfully.'); }
  }

  async function handleSkip() {
    const reason = await promptText('Reason for skipping this task', { title: 'Skip task', multiline: true });
    if (!reason) return;
    setBusy(true);
    const res = await skipTask({ taskId: task.id, reason });
    setBusy(false);
    if (res.ok) router.refresh(); else notify(res.message);
  }

  async function handleEditSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await updateTask({
      taskId: task.id,
      title: editForm.title,
      description: editForm.description,
      dueAt: new Date(editForm.dueAt).toISOString(),
      assignedToId: editForm.assignedToId || null
    });
    setBusy(false);
    if (res.ok) { setIsEditOpen(false); router.refresh(); } else notify(res.message);
  }

  return (
    <div className="space-y-6">
      <div className="card p-6">
        <h2 className="font-semibold text-slate-900 border-b border-slate-100 pb-2 mb-4">Task Details</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div><dt className="text-slate-500 text-xs">Due Date</dt><dd className="font-medium text-slate-900">{new Date(task.dueAt).toLocaleString()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Type</dt><dd className="font-medium text-slate-900 capitalize">{task.type.toLowerCase()}</dd></div>
          <div><dt className="text-slate-500 text-xs">Assigned To</dt><dd className="font-medium text-slate-900">{task.assignedToName || 'Unassigned'}</dd></div>
          <div><dt className="text-slate-500 text-xs">Created By</dt><dd className="font-medium text-slate-900">{task.createdByName || 'System'}</dd></div>
        </dl>
        {task.description && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <dt className="text-slate-500 text-xs mb-1">Description</dt>
            <dd className="text-sm text-slate-800 whitespace-pre-wrap">{task.description}</dd>
          </div>
        )}
        {isCompleted && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <dt className="text-slate-500 text-xs mb-1">Completed By</dt>
            <dd className="text-sm font-medium text-emerald-700">{task.completedByName} on {new Date(task.completedAt).toLocaleString()}</dd>
            {task.notes && <dd className="text-sm text-slate-800 mt-2 whitespace-pre-wrap">{task.notes}</dd>}
          </div>
        )}
      </div>

      {!isCompleted && (
        <div className="card p-6 border-teal-100">
          <h2 className="font-semibold text-slate-900 mb-3">Complete Task</h2>
          <div className="space-y-3">
            <div><label className="label">Notes (optional)</label><textarea value={notes} onChange={e => setNotes(e.target.value)} className="input" rows={2} placeholder="E.g. Water tested, pH is 7.2" /></div>
            <div className="flex flex-col sm:flex-row gap-3">
              <button onClick={handleComplete} disabled={busy} className="btn flex-1">{busy ? 'Saving…' : 'Mark as Completed'}</button>
              {isManager && <button onClick={handleSkip} disabled={busy} className="btn-secondary flex-1">Skip Task</button>}
            </div>
          </div>
          {msg && <p className="text-sm text-teal-800 mt-3">{msg}</p>}
        </div>
      )}

      {isManager && (
        <div className="flex justify-end">
          <button onClick={() => setIsEditOpen(true)} className="btn-secondary">Edit Task Details</button>
        </div>
      )}

      <Dialog isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Task">
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <div><label className="label">Title</label><input required value={editForm.title} onChange={e => setEditForm({...editForm, title: e.target.value})} className="input" /></div>
          <div><label className="label">Due Date</label><DateTimePicker value={editForm.dueAt} className="input" required onChange={(v) => setEditForm({...editForm, dueAt: v})} /></div>
          <div>
            <label className="label">Assignee</label>
            <select value={editForm.assignedToId} onChange={e => setEditForm({...editForm, assignedToId: e.target.value})} className="input">
              <option value="">— Unassigned —</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}
            </select>
          </div>
          <div><label className="label">Description</label><textarea value={editForm.description} onChange={e => setEditForm({...editForm, description: e.target.value})} className="input" rows={3} /></div>
          <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
        </form>
      </Dialog>
    </div>
  );
}
