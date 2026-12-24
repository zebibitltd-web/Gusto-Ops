'use client';
import { confirmAction } from '@/lib/ui/dialogs';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { upsertNotice, deleteNotice } from '@/app/actions/admin-notices';
import type { NoticeRow } from './AdminContentClient';
import { DateTimePicker } from '@/app/components/ui/DatePicker';

const EMPTY = {
  id: undefined as string | undefined,
  type: 'DASHBOARD_BANNER',
  title: '',
  body: '',
  audience: 'ALL',
  active: true,
  startsAt: '',
  endsAt: '',
};

export function NoticeTab({ notices }: { notices: NoticeRow[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ ...EMPTY });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function edit(n: NoticeRow) {
    setForm({
      id: n.id, type: n.type, title: n.title, body: n.body,
      audience: n.audience, active: n.active,
      startsAt: n.startsAt ? n.startsAt.slice(0, 16) : '',
      endsAt: n.endsAt ? n.endsAt.slice(0, 16) : '',
    });
    setMsg(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const res = await upsertNotice({
      ...form,
      startsAt: form.startsAt || null,
      endsAt: form.endsAt || null,
    });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Saved.');
    setForm({ ...EMPTY });
    router.refresh();
  }

  async function remove(id: string) {
    if (!await confirmAction('Delete this notice?', { title: 'Delete notice', confirmLabel: 'Delete', danger: true })) return;
    setBusy(true);
    const res = await deleteNotice(id);
    setBusy(false);
    if (!res.ok) setMsg(`Error: ${res.message}`);
    else { setMsg('Deleted.'); router.refresh(); }
  }

  return (
    <div className="grid md:grid-cols-2 gap-4">
      <form onSubmit={save} className="card p-6 space-y-3">
        <h2 className="font-semibold text-slate-900">{form.id ? 'Edit notice' : 'Create notice'}</h2>
        <div>
          <label className="label">Type</label>
          <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })} className="input">
            <option value="DASHBOARD_BANNER">Dashboard banner</option>
            <option value="LOGIN_NOTICE">Login notice</option>
            <option value="SALES_NOTICE">Sales page notice</option>
            <option value="INVOICE_FOOTER">Invoice footer</option>
            <option value="BUYER_WHATSAPP">Buyer WhatsApp text</option>
          </select>
        </div>
        <div>
          <label className="label">Audience</label>
          <select value={form.audience} onChange={e => setForm({ ...form, audience: e.target.value })} className="input">
            <option value="ALL">Everyone</option>
            <option value="OWNER">Owner</option>
            <option value="MANAGER">Manager</option>
            <option value="FARM_HAND">Farm hand</option>
            <option value="BUYER">Buyer</option>
          </select>
        </div>
        <div>
          <label className="label">Title</label>
          <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="input" required maxLength={120} />
        </div>
        <div>
          <label className="label">Body</label>
          <textarea value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} className="input" rows={4} required maxLength={2000} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Starts (optional)</label>
            <DateTimePicker value={form.startsAt} className="input" onChange={(v) => setForm({ ...form, startsAt: v })} />
          </div>
          <div>
            <label className="label">Ends (optional)</label>
            <DateTimePicker value={form.endsAt} className="input" onChange={(v) => setForm({ ...form, endsAt: v })} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.active} onChange={e => setForm({ ...form, active: e.target.checked })} />
          Active
        </label>
        <div className="flex gap-2">
          <button className="btn" disabled={busy}>{form.id ? 'Update' : 'Create'}</button>
          {form.id && <button type="button" className="btn-ghost" onClick={() => setForm({ ...EMPTY })}>Cancel</button>}
        </div>
        {msg && <p className="text-sm text-teal-800">{msg}</p>}
      </form>

      <div className="space-y-2">
        <h2 className="font-semibold text-slate-900">Existing notices</h2>
        {notices.length === 0 && <p className="text-sm text-slate-500">None yet.</p>}
        {notices.map(n => (
          <div key={n.id} className="card p-4">
            <div className="flex justify-between items-start gap-2">
              <div className="flex-1 min-w-0">
                <div className="text-xs text-slate-500 mb-1">
                  {n.type} · {n.audience} · {n.active ? <span className="badge-success">active</span> : <span className="badge-neutral">inactive</span>}
                </div>
                <div className="font-semibold text-sm text-slate-900">{n.title}</div>
                <div className="text-xs text-slate-700 whitespace-pre-wrap mt-1 line-clamp-3">{n.body}</div>
              </div>
              <div className="flex flex-col gap-1">
                <button className="btn-sm" onClick={() => edit(n)}>Edit</button>
                <button className="btn-sm text-rose-700" onClick={() => remove(n.id)}>Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
