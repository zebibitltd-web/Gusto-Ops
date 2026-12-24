'use client';
import { confirmAction, notify } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createTaskTemplate, toggleTaskTemplate, deleteTaskTemplate } from '@/app/actions/task-templates';

interface TemplateRow {
  id: string; title: string; description: string | null;
  type: string; recurrence: string;
  intervalDays: number | null; dayOfWeek: number | null;
  active: boolean; pondCode: string | null; siteCode: string;
}

interface SiteOpt { id: string; code: string; name: string; }
interface PondOpt { id: string; code: string; siteId: string; }

const TYPES = ['POND_CLEANING', 'SORTING', 'WATER_TEST', 'WEIGH', 'MEDICATION', 'EQUIPMENT_MAINTENANCE', 'CUSTOM'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function TemplatesClient({
  templates, sites, ponds, defaultSiteId,
}: {
  templates: TemplateRow[];
  sites: SiteOpt[];
  ponds: PondOpt[];
  defaultSiteId: string;
}) {
  const router = useRouter();
  const [show, setShow] = useState(templates.length === 0);
  const [form, setForm] = useState({
    siteId: defaultSiteId,
    pondId: '',
    title: '',
    description: '',
    type: 'POND_CLEANING',
    recurrence: 'EVERY_N_DAYS' as 'EVERY_N_DAYS' | 'WEEKLY',
    intervalDays: '7',
    dayOfWeek: '1',
  });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pondOptions = ponds.filter(p => p.siteId === form.siteId);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await createTaskTemplate({
      siteId: form.siteId,
      pondId: form.pondId || null,
      title: form.title,
      description: form.description || undefined,
      type: form.type as any,
      recurrence: form.recurrence,
      intervalDays: form.recurrence === 'EVERY_N_DAYS' ? Number(form.intervalDays) : undefined,
      dayOfWeek: form.recurrence === 'WEEKLY' ? Number(form.dayOfWeek) : undefined,
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Template created.');
    setForm({ ...form, title: '', description: '', pondId: '' });
    router.refresh();
  }

  async function toggle(id: string, active: boolean) {
    const res = await toggleTaskTemplate({ templateId: id, active });
    if (!res.ok) notify(`Error: ${res.message}`);
    else router.refresh();
  }

  async function remove(id: string, title: string) {
    if (!await confirmAction(`Delete template "${title}"? Generated tasks stay.`, { title: 'Delete template', confirmLabel: 'Delete', danger: true })) return;
    const res = await deleteTaskTemplate(id);
    if (!res.ok) notify(`Error: ${res.message}`);
    else router.refresh();
  }

  return (
    <div className="space-y-4">
      {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">{msg}</div>}

      {show ? (
        <form onSubmit={save} className="card p-6 space-y-3">
          <h2 className="font-semibold text-slate-900">New template</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Site</label>
              <select value={form.siteId} onChange={e => setForm({ ...form, siteId: e.target.value, pondId: '' })} className="input" required>
                {sites.map(s => <option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Pond (optional)</label>
              <select value={form.pondId} onChange={e => setForm({ ...form, pondId: e.target.value })} className="input">
                <option value="">— all ponds in site —</option>
                {pondOptions.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Title</label>
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="input" required maxLength={200} placeholder="Weekly pond cleaning" />
          </div>
          <div>
            <label className="label">Description (optional)</label>
            <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="input" rows={2} maxLength={1000} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Task type</label>
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className="input">
                {TYPES.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ').toLowerCase()}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Recurrence</label>
              <select value={form.recurrence} onChange={e => setForm({ ...form, recurrence: e.target.value as any })} className="input">
                <option value="EVERY_N_DAYS">Every N days</option>
                <option value="WEEKLY">Weekly on a day</option>
              </select>
            </div>
          </div>

          {form.recurrence === 'EVERY_N_DAYS' ? (
            <div>
              <label className="label">Every how many days?</label>
              <input type="number" value={form.intervalDays} onChange={e => setForm({ ...form, intervalDays: e.target.value })} className="input" min={1} max={365} required />
            </div>
          ) : (
            <div>
              <label className="label">Day of week</label>
              <select value={form.dayOfWeek} onChange={e => setForm({ ...form, dayOfWeek: e.target.value })} className="input">
                {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
              </select>
            </div>
          )}

          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create template'}</button>
            {templates.length > 0 && <button type="button" className="btn-ghost" onClick={() => setShow(false)}>Cancel</button>}
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setShow(true)}>+ New template</button>
      )}

      <div className="card overflow-hidden p-0">
        {templates.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No templates yet.</div>
        ) : (
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Recurrence</th>
                <th>Site · Pond</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {templates.map(t => (
                <tr key={t.id}>
                  <td>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    {t.description && <div className="text-xs text-slate-500 mt-0.5">{t.description}</div>}
                  </td>
                  <td className="text-slate-600 text-sm">{t.type.replace(/_/g, ' ').toLowerCase()}</td>
                  <td className="text-slate-600 text-sm">
                    {t.recurrence === 'EVERY_N_DAYS' && `Every ${t.intervalDays} day${t.intervalDays === 1 ? '' : 's'}`}
                    {t.recurrence === 'WEEKLY' && `Weekly on ${DAYS[t.dayOfWeek ?? 0]}`}
                  </td>
                  <td className="text-slate-600 text-sm">{t.siteCode}{t.pondCode && ` · ${t.pondCode}`}</td>
                  <td><span className={`badge ${t.active ? 'badge-success' : 'badge-neutral'}`}>{t.active ? 'active' : 'inactive'}</span></td>
                  <td className="text-right">
                    <div className="flex gap-1 justify-end">
                      <button onClick={() => toggle(t.id, !t.active)} className="btn-sm">
                        {t.active ? 'Pause' : 'Resume'}
                      </button>
                      <button onClick={() => remove(t.id, t.title)} className="btn-sm text-rose-700">Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
