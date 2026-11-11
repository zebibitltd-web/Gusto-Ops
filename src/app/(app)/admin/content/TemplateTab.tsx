'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { updateTemplate } from '@/app/actions/admin-templates';
import type { TemplateRow } from './AdminContentClient';

const KNOWN = [
  { key: 'critical_alert',  label: 'Critical water / mortality alert', hint: 'Params: pond, type, value, action' },
  { key: 'missed_log',      label: 'Missed log',                        hint: 'Params: pond, meal' },
  { key: 'daily_digest',    label: 'Daily digest',                      hint: 'Params: pond, day, feed, fcr, alerts' },
  { key: 'overdue_invoice', label: 'Overdue invoice',                   hint: 'Params: buyer, amount, days' },
  { key: 'biomass_gap',     label: 'Harvest biomass gap',               hint: 'Params: pond, expected, actual, gap' },
];

export function TemplateTab({ templates }: { templates: TemplateRow[] }) {
  return (
    <div className="space-y-3">
      {KNOWN.map(k => {
        const existing = templates.find(t => t.key === k.key);
        return <TemplateEditor key={k.key} meta={k} existing={existing} />;
      })}
      <p className="text-xs text-slate-500 mt-4">
        The body registered with Meta Business Manager is what WhatsApp actually delivers.
        This edits the fallback text shown in-app and used in the 24-hour free-form window.
      </p>
    </div>
  );
}

function TemplateEditor({
  meta, existing,
}: {
  meta: { key: string; label: string; hint: string };
  existing?: TemplateRow;
}) {
  const router = useRouter();
  const [body, setBody] = useState(existing?.body ?? defaultBodyFor(meta.key));
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true); setMsg(null);
    const res = await updateTemplate({ key: meta.key, body, enabled });
    setBusy(false);
    if (!res.ok) { setMsg(`Error: ${res.message}`); return; }
    setMsg('Saved.');
    router.refresh();
  }

  return (
    <div className="card p-5 space-y-3">
      <div className="flex justify-between items-start gap-2">
        <div>
          <div className="font-semibold text-sm text-slate-900">{meta.label}</div>
          <div className="text-xs text-slate-500">{meta.hint}</div>
        </div>
        {existing?.approved && <span className="badge-success">Meta-approved</span>}
      </div>
      <textarea value={body} onChange={e => setBody(e.target.value)} className="input font-mono text-xs" rows={3} />
      <div className="flex items-center gap-3">
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Enabled
        </label>
        <button onClick={save} className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        {msg && <span className="text-xs text-teal-800">{msg}</span>}
      </div>
    </div>
  );
}

function defaultBodyFor(key: string): string {
  switch (key) {
    case 'critical_alert':  return 'Alert on {{pond}}: {{type}} - {{value}}. Action: {{action}}';
    case 'missed_log':      return 'Reminder: {{pond}} {{meal}} log not submitted.';
    case 'daily_digest':    return 'Daily digest - {{pond}} - Day {{day}} - Feed {{feed}} - FCR {{fcr}}';
    case 'overdue_invoice': return 'Invoice overdue: {{buyer}} owes for {{days}} days.';
    case 'biomass_gap':     return 'Harvest gap on {{pond}}: expected {{expected}} kg, actual {{actual}} kg';
    default:                return '';
  }
}
