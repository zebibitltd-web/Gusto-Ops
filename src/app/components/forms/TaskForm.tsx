'use client';
import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { createTask, updateTask } from '@/app/actions/tasks';

interface SiteOpt { id: string; code: string; name: string; }
interface PondOpt { id: string; code: string; siteId: string; }
interface BatchOpt { id: string; label: string; pondId: string; }
interface UserOpt { id: string; name: string; role: string; siteId: string; }

const TASK_TYPES = [
  { value: 'WEIGH', label: 'Weigh sample', preset: 'Weigh 20 fish' },
  { value: 'POND_CLEANING', label: 'Pond cleaning', preset: 'Clean pond' },
  { value: 'SORTING', label: 'Sorting / grading', preset: 'Sort fish by size' },
  { value: 'MEDICATION', label: 'Medication / treatment', preset: 'Apply medication' },
  { value: 'WATER_TEST', label: 'Water test', preset: 'Test pH / TAN / DO' },
  { value: 'FEED_DELIVERY', label: 'Feed delivery', preset: 'Receive feed delivery' },
  { value: 'EQUIPMENT_MAINTENANCE', label: 'Equipment maintenance', preset: 'Service equipment' },
  { value: 'HARVEST_PREP', label: 'Harvest prep', preset: 'Prepare for harvest' },
  { value: 'CUSTOM', label: 'Custom task', preset: '' },
] as const;

type TaskTypeValue = typeof TASK_TYPES[number]['value'];

export interface TaskFormInitial {
  id?: string;
  siteId?: string;
  pondId?: string | null;
  batchId?: string | null;
  title?: string;
  description?: string | null;
  type?: TaskTypeValue;
  dueAt?: string;
  assignedToId?: string | null;
}

export function TaskForm({
  mode, initial, sites, ponds, batches, users, defaultSiteId,
}: {
  mode: 'create' | 'edit';
  initial?: TaskFormInitial;
  sites: SiteOpt[];
  ponds: PondOpt[];
  batches: BatchOpt[];
  users: UserOpt[];
  defaultSiteId: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    siteId: initial?.siteId ?? defaultSiteId,
    pondId: initial?.pondId ?? '',
    batchId: initial?.batchId ?? '',
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    type: (initial?.type ?? 'CUSTOM') as TaskTypeValue,
    dueAt: initial?.dueAt ?? toLocalInput(new Date(Date.now() + 86_400_000)),
    assignedToId: initial?.assignedToId ?? '',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pondOptions = useMemo(() => ponds.filter(p => p.siteId === form.siteId), [ponds, form.siteId]);
  const batchOptions = useMemo(
    () => (form.pondId ? batches.filter(b => b.pondId === form.pondId) : []),
    [batches, form.pondId],
  );
  const userOptions = useMemo(
    () => users.filter(u => u.siteId === form.siteId),
    [users, form.siteId],
  );

  function onSiteChange(id: string) {
    setForm(prev => ({ ...prev, siteId: id, pondId: '', batchId: '', assignedToId: '' }));
  }

  function onPondChange(id: string) {
    setForm(prev => ({ ...prev, pondId: id, batchId: '' }));
  }

  function onTypeChange(t: TaskTypeValue) {
    const meta = TASK_TYPES.find(x => x.value === t);
    setForm(prev => ({ ...prev, type: t, title: prev.title || meta?.preset || '' }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);

    const payload = {
      siteId: form.siteId,
      pondId: form.pondId || null,
      batchId: form.batchId || null,
      title: form.title.trim(),
      description: form.description.trim() || undefined,
      type: form.type,
      dueAt: new Date(form.dueAt).toISOString(),
      assignedToId: form.assignedToId || null,
    };

    if (mode === 'create') {
      const res = await createTask(payload);
      setBusy(false);
      if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
      router.push(`/tasks/${res.data?.id}`);
    } else if (initial?.id) {
      const res = await updateTask({
        taskId: initial.id,
        title: payload.title,
        description: payload.description ?? null,
        dueAt: payload.dueAt,
        assignedToId: payload.assignedToId,
      });
      setBusy(false);
      if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
      setMsg('Task updated.');
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="card p-6 space-y-4">
      <div>
        <label className="label">Task type</label>
        <select value={form.type} onChange={e => onTypeChange(e.target.value as TaskTypeValue)} className="input">
          {TASK_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </div>

      <div>
        <label className="label">Title</label>
        <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="input" required maxLength={200} placeholder="e.g. Clean pond P1" />
      </div>

      <div>
        <label className="label">Description (optional)</label>
        <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="input" rows={3} maxLength={1000} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Site</label>
          <select value={form.siteId} onChange={e => onSiteChange(e.target.value)} className="input" required disabled={mode === 'edit'}>
            {sites.map(s => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Pond (optional)</label>
          <select value={form.pondId} onChange={e => onPondChange(e.target.value)} className="input" disabled={mode === 'edit'}>
            <option value="">— none —</option>
            {pondOptions.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Batch (optional)</label>
          <select value={form.batchId} onChange={e => setForm({ ...form, batchId: e.target.value })} className="input" disabled={!form.pondId || mode === 'edit'}>
            <option value="">— none —</option>
            {batchOptions.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Assign to</label>
          <select value={form.assignedToId} onChange={e => setForm({ ...form, assignedToId: e.target.value })} className="input">
            <option value="">— unassigned —</option>
            {userOptions.map(u => <option key={u.id} value={u.id}>{u.name} ({u.role.toLowerCase()})</option>)}
          </select>
        </div>
      </div>

      <div>
        <label className="label">Due at</label>
        <input type="datetime-local" value={form.dueAt} onChange={e => setForm({ ...form, dueAt: e.target.value })} className="input" required />
      </div>

      <div className="flex gap-2">
        <button className="btn" disabled={busy}>
          {busy ? (mode === 'create' ? 'Creating…' : 'Saving…') : mode === 'create' ? 'Create task' : 'Save changes'}
        </button>
        <button type="button" className="btn-ghost" onClick={() => router.back()}>Cancel</button>
      </div>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
