'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { setFeedSchedule, startFeedHold, resumeFeeding } from '@/app/actions/feed-plan';
import { FEED_REASONS, REASON_LABEL, type FeedReason } from '@/lib/automation/feed-plan';
import { DatePicker } from '@/app/components/ui/DatePicker';

const MEALS_LABEL: Record<string, string> = { BOTH: 'Day and evening shifts', AM_ONLY: 'Day shift only', PM_ONLY: 'Evening shift only' };

export interface FeedPlanView {
  meals: string; rationPct: number; amSharePct: number;
  hold: { id: string; startedOn: string; days: number; levelPct: number; reason: string } | null;
  rampNote: string | null;
  history: { kind: string; label: string; when: string }[];
}

export function FeedPlanPanel({ batchId, view, canEdit, today }: { batchId: string; view: FeedPlanView; canEdit: boolean; today: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<'schedule' | 'hold' | 'resume' | null>(null);
  const [sch, setSch] = useState({ meals: view.meals, rationPct: String(view.rationPct), amSharePct: String(view.amSharePct), effectiveFrom: today, note: '' });
  const [hold, setHold] = useState({ levelPct: '0', reason: 'MEDICATION' as FeedReason, startedOn: today, note: '' });
  const [res, setRes] = useState({ resumedOn: today, ramp: 'STANDARD' as 'NONE' | 'STANDARD' });

  async function go(fn: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(true); setMsg('');
    const r = await fn();
    setBusy(false);
    if (r.ok) { setOpen(null); router.refresh(); } else setMsg(r.message ?? 'Failed');
  }

  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-slate-900">Feeding plan</h2>
          <p className="text-xs text-slate-500">Schedule: <strong>{MEALS_LABEL[view.meals] ?? view.meals}</strong>{view.meals === 'BOTH' ? ` (day ${Math.round(view.amSharePct)}% / evening ${Math.round(100 - view.amSharePct)}%)` : ''} · ration {view.rationPct}% of target</p>
        </div>
        {canEdit && (
          <div className="flex gap-2 flex-wrap">
            <button className="btn-sm" onClick={() => setOpen(open === 'schedule' ? null : 'schedule')}>Change schedule</button>
            {view.hold
              ? <button className="btn-sm" onClick={() => setOpen(open === 'resume' ? null : 'resume')}>Resume feeding</button>
              : <button className="btn-sm" onClick={() => setOpen(open === 'hold' ? null : 'hold')}>Start feed hold</button>}
          </div>
        )}
      </div>

      {view.hold && (
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Feed hold active</strong> since {view.hold.startedOn} ({view.hold.days} day{view.hold.days === 1 ? '' : 's'}) ·{' '}
          {view.hold.levelPct === 0 ? 'feed withheld' : `feeding ${view.hold.levelPct}% of plan`} · {REASON_LABEL[view.hold.reason as FeedReason] ?? view.hold.reason}.
          Keep logging with the actual kg and the water readings.
        </div>
      )}
      {!view.hold && view.rampNote && <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">{view.rampNote}</div>}

      {open === 'schedule' && (
        <form className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 items-end" onSubmit={e => { e.preventDefault(); go(() => setFeedSchedule({ batchId, meals: sch.meals, rationPct: Number(sch.rationPct), amSharePct: sch.meals === 'BOTH' ? Number(sch.amSharePct) : undefined, effectiveFrom: sch.effectiveFrom, note: sch.note || undefined })); }}>
          <div><label className="label">Shifts that feed</label><select className="input" value={sch.meals} onChange={e => setSch({ ...sch, meals: e.target.value })}><option value="BOTH">Day and evening</option><option value="AM_ONLY">Day shift only</option><option value="PM_ONLY">Evening shift only</option></select></div>
          {sch.meals === 'BOTH' && <div><label className="label">Day shift share %</label><input type="number" min="5" max="95" className="input" value={sch.amSharePct} onChange={e => setSch({ ...sch, amSharePct: e.target.value })} /></div>}
          <div><label className="label">Ration % of plan</label><input type="number" min="10" max="150" className="input" value={sch.rationPct} onChange={e => setSch({ ...sch, rationPct: e.target.value })} /></div>
          <div><label className="label">From</label><DatePicker value={sch.effectiveFrom} max={today} className="input" onChange={(v) => setSch({ ...sch, effectiveFrom: v })} /></div>
          <div><label className="label">Note</label><input className="input" value={sch.note} onChange={e => setSch({ ...sch, note: e.target.value })} /></div>
          <button className="btn col-span-2 md:col-span-4" disabled={busy}>{busy ? 'Saving…' : 'Save schedule'}</button>
          <p className="text-xs text-slate-500 col-span-2 md:col-span-4">The full daily ration moves into the meal(s) you keep. Earlier days keep their old schedule. The unfed meal stops raising missed-log alerts.</p>
        </form>
      )}

      {open === 'hold' && (
        <form className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-3 items-end" onSubmit={e => { e.preventDefault(); go(() => startFeedHold({ batchId, levelPct: Number(hold.levelPct), reason: hold.reason, startedOn: hold.startedOn, note: hold.note || undefined })); }}>
          <div><label className="label">Feed level</label><select className="input" value={hold.levelPct} onChange={e => setHold({ ...hold, levelPct: e.target.value })}><option value="0">Withhold (0%)</option><option value="25">Reduced to 25%</option><option value="50">Reduced to 50%</option><option value="75">Reduced to 75%</option></select></div>
          <div><label className="label">Reason</label><select className="input" value={hold.reason} onChange={e => setHold({ ...hold, reason: e.target.value as FeedReason })}>{FEED_REASONS.map(r => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}</select></div>
          <div><label className="label">Started</label><DatePicker value={hold.startedOn} max={today} className="input" onChange={(v) => setHold({ ...hold, startedOn: v })} /></div>
          <div><label className="label">Note</label><input className="input" value={hold.note} onChange={e => setHold({ ...hold, note: e.target.value })} placeholder="e.g. treatment name" /></div>
          <button className="btn col-span-2 md:col-span-4" disabled={busy}>{busy ? 'Saving…' : 'Start hold'}</button>
          <p className="text-xs text-slate-500 col-span-2 md:col-span-4">No end date: the hold stays open until you press Resume. Logs are still required (enter the kg actually fed and the water readings). You are warned if it runs 3+ days.</p>
        </form>
      )}

      {open === 'resume' && view.hold && (
        <form className="mt-3 grid grid-cols-2 md:grid-cols-3 gap-3 items-end" onSubmit={e => { e.preventDefault(); go(() => resumeFeeding({ holdId: view.hold!.id, resumedOn: res.resumedOn, ramp: res.ramp })); }}>
          <div><label className="label">Feeding resumes on</label><DatePicker value={res.resumedOn} max={today} className="input" onChange={(v) => setRes({ ...res, resumedOn: v })} /></div>
          <div><label className="label">Ramp back up</label><select className="input" value={res.ramp} onChange={e => setRes({ ...res, ramp: e.target.value as 'NONE' | 'STANDARD' })}><option value="STANDARD">Gentle: 50% then 75% then full</option><option value="NONE">None: straight to full</option></select></div>
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Resume feeding'}</button>
        </form>
      )}

      {msg && <p className="text-sm text-rose-600 mt-2">{msg}</p>}
      {view.history.length > 0 && (
        <details className="mt-3 text-xs text-slate-600">
          <summary className="cursor-pointer">Schedule and hold history</summary>
          <ul className="mt-2 space-y-1">{view.history.map((h, i) => <li key={i}><span className="font-medium">{h.when}</span> · {h.kind}: {h.label}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
