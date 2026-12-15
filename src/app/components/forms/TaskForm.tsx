'use client';
import { useState } from 'react';
import { createTask } from '@/app/actions/tasks';
import { useRouter } from 'next/navigation';
import { DateTimePicker } from '@/app/components/ui/DatePicker';

export function TaskForm({ sites, ponds, batches, users, activeTasks }: any) {
  const router = useRouter();
  const [form, setForm] = useState({
    siteId: sites[0]?.id ?? '', pondId: '', batchId: '', title: '', description: '',
    type: 'CUSTOM', dueAt: '', assignedToId: '', dependsOnTaskId: '',
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg('');
    const res = await createTask({ ...form, dependsOnTaskId: form.dependsOnTaskId || undefined });
    setBusy(false);
    if (!res.ok) setMsg(res.message);
    else router.push('/tasks');
  }

  return (
    <form onSubmit={handleSubmit} className="card p-6 space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div><label className="label">Site</label><select value={form.siteId} onChange={e => setForm({...form, siteId: e.target.value})} className="input">{sites.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="label">Assignee</label><select value={form.assignedToId} onChange={e => setForm({...form, assignedToId: e.target.value})} className="input"><option value="">— Unassigned —</option>{users.map((u: any) => <option key={u.id} value={u.id}>{u.name} ({u.role})</option>)}</select></div>
        <div><label className="label">Title</label><input required value={form.title} onChange={e => setForm({...form, title: e.target.value})} className="input" placeholder="e.g. Clean Pond 1" /></div>
        <div><label className="label">Due Date</label><DateTimePicker value={form.dueAt} className="input" required onChange={(v) => setForm({...form, dueAt: v})} /></div>
        <div><label className="label">Type</label><select value={form.type} onChange={e => setForm({...form, type: e.target.value})} className="input"><option value="CUSTOM">Custom</option><option value="WEIGH">Weigh</option><option value="POND_CLEANING">Pond Cleaning</option><option value="WATER_TEST">Water Test</option><option value="MEDICATION">Medication</option></select></div>
        <div><label className="label">Depends On (Optional)</label><select value={form.dependsOnTaskId} onChange={e => setForm({...form, dependsOnTaskId: e.target.value})} className="input"><option value="">— No Dependency —</option>{(activeTasks || []).map((t: any) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></div>
      </div>
      <div><label className="label">Description</label><textarea value={form.description} onChange={e => setForm({...form, description: e.target.value})} className="input" rows={3} /></div>
      
      {form.type === 'WEIGH' && (
        <div className="p-3 bg-amber-50 text-amber-800 text-sm rounded-lg border border-amber-200">
          ⚠️ Note: Weigh tasks cannot be completed ahead of the scheduled biological window.
        </div>
      )}

      <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Create Task'}</button>
      {msg && <p className="text-sm text-rose-600">{msg}</p>}
    </form>
  );
}
