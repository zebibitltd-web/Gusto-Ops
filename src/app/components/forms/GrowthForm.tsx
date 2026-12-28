'use client';
import { useMemo, useState } from 'react';
import { useOnlineMutation } from '@/lib/offline/useMutation';
import { summarizeWeights, summarizeBulk, RECOMMENDED_SAMPLE, type Rating } from '@/lib/automation/weigh-stats';
import { recountDeaths } from '@/lib/automation/recount';

const RATING_LABEL: Record<Rating, string> = { HIGH: 'High precision', OK: 'Acceptable', LOW: 'Low precision' };
const RATING_STYLE: Record<Rating, string> = {
  HIGH: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  OK: 'bg-amber-50 text-amber-900 border-amber-200',
  LOW: 'bg-rose-50 text-rose-800 border-rose-200',
};

interface Result {
  mean: number; intervalSgr: number | null; sgrMarginPct: number | null; cumFcr: number | null; recommendedDailyKg: number;
  deathsAdjusted?: number | null;
  precision: { n: number; marginPct: number; rating: Rating };
}

export function GrowthForm({ batchId, defaultDay, stage = 'GROW_OUT', fishAccountedFor = null, recordedAlive = null }: {
  batchId: string; defaultDay: number; stage?: string;
  /** Fish stocked less those moved out and harvested (so the rest are alive or dead). Enables the recount field. */
  fishAccountedFor?: number | null; recordedAlive?: number | null;
}) {
  const { submit, online, pending } = useOnlineMutation<Result>('/api/growth');

  const [dayNumber, setDayNumber] = useState(defaultDay);
  const [rawWeights, setRawWeights] = useState('');
  const [deathsToDate, setDeathsToDate] = useState('0');
  const [counted, setCounted] = useState('');
  const recount = useMemo(() => fishAccountedFor != null && recordedAlive != null && counted !== ''
    ? recountDeaths({ fishAccountedFor, recordedAlive, counted: Number(counted) }) : null, [fishAccountedFor, recordedAlive, counted]);
  // Nursery fingerlings are too small to weigh one by one: weigh counted scoops together.
  const [mode, setMode] = useState<'INDIVIDUAL' | 'BULK'>(stage === 'NURSERY' ? 'BULK' : 'INDIVIDUAL');
  const [scoops, setScoops] = useState<{ count: string; totalG: string }[]>([{ count: '', totalG: '' }, { count: '', totalG: '' }]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);

  const weights = useMemo(() => rawWeights.split(/[\s,;]+/).map(Number).filter(n => Number.isFinite(n) && n > 0), [rawWeights]);
  const valid = useMemo(() => scoops.map(s => ({ count: Math.floor(Number(s.count)), totalG: Number(s.totalG) })).filter(s => s.count >= 20 && s.totalG > 0), [scoops]);
  const stats = useMemo(() => (mode === 'BULK' ? summarizeBulk(valid) : summarizeWeights(weights)), [mode, valid, weights]);

  function removeFlagged() {
    if (!stats || mode !== 'INDIVIDUAL') return;
    const bad = new Set(stats.outliers);
    setRawWeights(weights.filter((_, i) => !bad.has(i)).join(', '));
    setWarn(null);
  }

  async function send(confirm: boolean) {
    let payload: Record<string, unknown>;
    if (recount?.status === 'IMPOSSIBLE') { setMsg(recount.message); return; }
    const base = { batchId, dayNumber, deathsToDate: recount?.deathsToDate ?? (Number(deathsToDate) || 0), confirm: confirm || undefined };
    if (mode === 'BULK') {
      if (valid.length === 0) { setMsg('Enter count (20+) and total weight for at least one sample'); return; }
      payload = { ...base, bulkSamples: valid };
    } else {
      if (weights.length < 10) { setMsg('Enter at least 10 weights'); return; }
      payload = { ...base, weights };
    }
    if (busy) return;
    setBusy(true);
    const res = await submit(payload);
    setBusy(false);
    if (res.code === 'WEIGHT_CHECK') { setWarn(res.error ?? 'Check these weights.'); setMsg(null); return; }
    setWarn(null);
    if (res.queued) { setMsg(`Queued offline (${pending + 1})`); return; }
    if (res.error || !res.data) { setMsg(`Error: ${res.error}`); return; }
    const d = res.data;
    const sgr = d.intervalSgr != null ? `${d.intervalSgr.toFixed(2)}${d.sgrMarginPct != null ? ` ±${d.sgrMarginPct.toFixed(2)}` : ''} %/d` : 'n/a';
    setMsg(`Mean ${d.mean.toFixed(1)} g ±${d.precision.marginPct.toFixed(1)}% · SGR ${sgr} · FCR ${d.cumFcr?.toFixed(2) ?? 'n/a'} · Plan ${d.recommendedDailyKg} kg/d${d.deathsAdjusted ? ` · Deaths to date set to ${d.deathsAdjusted} (daily logs already record that many)` : ''}`);
  }

  const setScoop = (i: number, k: 'count' | 'totalG', v: string) => setScoops(scoops.map((s, j) => (j === i ? { ...s, [k]: v } : s)));

  return (
    <form onSubmit={e => { e.preventDefault(); void send(false); }} className="card p-6 space-y-3">
      <div className="text-xs text-slate-500">{online ? 'Online' : 'Offline. Entries will sync later.'}</div>
      <div><label className="label">Day number</label><input type="number" min={1} value={dayNumber} onChange={e => { setDayNumber(Number(e.target.value)); setWarn(null); }} className="input" required /></div>
      <div className="flex gap-2 text-sm">
        <button type="button" onClick={() => setMode('INDIVIDUAL')} className={mode === 'INDIVIDUAL' ? 'btn' : 'btn-secondary'}>Individual weights</button>
        <button type="button" onClick={() => setMode('BULK')} className={mode === 'BULK' ? 'btn' : 'btn-secondary'}>Bulk samples{stage === 'NURSERY' ? ' (nursery)' : ''}</button>
      </div>
      {mode === 'BULK' ? (
        <div className="space-y-2">
          {scoops.map((s, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
              <div><label className="label">{i === 0 ? 'Fish in sample' : `Sample ${i + 1}: fish`}</label><input type="number" min={20} value={s.count} onChange={e => setScoop(i, 'count', e.target.value)} className="input" placeholder="50" /></div>
              <div><label className="label">Total weight (g)</label><input type="number" step="any" min={0} value={s.totalG} onChange={e => setScoop(i, 'totalG', e.target.value)} className="input" placeholder="120" /></div>
              {scoops.length > 1 ? <button type="button" aria-label={`Remove sample ${i + 1}`} onClick={() => setScoops(scoops.filter((_, j) => j !== i))} className="btn-sm mb-0.5">✕</button> : <span />}
            </div>
          ))}
          {scoops.length < 10 && <button type="button" onClick={() => setScoops([...scoops, { count: '', totalG: '' }])} className="btn-sm">Add sample</button>}
          <p className="text-xs text-slate-500">Weigh 2+ separate samples of 20+ fish. Their spread gives the precision.</p>
        </div>
      ) : (
        <div>
          <label className="label">Individual weights (g, comma-separated)</label>
          <textarea value={rawWeights} onChange={e => { setRawWeights(e.target.value); setWarn(null); }} className="input" rows={4} placeholder="95, 98, 92, 101, 96, 99, 94, 100, 97, 93" inputMode="decimal" />
          <p className="text-xs text-slate-500 mt-1">Weigh {RECOMMENDED_SAMPLE}+ fish, netted from different spots.</p>
        </div>
      )}

      {stats && (
        <div className={`rounded-lg border px-3 py-2 text-xs ${RATING_STYLE[stats.rating]}`} aria-live="polite">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong>{RATING_LABEL[stats.rating]}</strong>
            <span>{stats.n} fish</span>
            <span>Mean {stats.meanG.toFixed(1)} g{stats.marginPct > 0 && ` ±${stats.marginPct.toFixed(1)}%`}</span>
            {stats.cvPct > 0 && <span>CV {stats.cvPct.toFixed(0)}%</span>}
          </div>
          {stats.moreFishFor5Pct > 0 && mode === 'INDIVIDUAL' && <div className="mt-1">Weigh about {stats.moreFishFor5Pct} more for ±5%.</div>}
          {mode === 'BULK' && valid.length < 2 && <div className="mt-1">Add a second sample to measure precision.</div>}
          {stats.outliers.length > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span>{stats.outliers.length} unusual {mode === 'BULK' ? 'sample' : 'weight'}{stats.outliers.length > 1 ? 's' : ''}: {mode === 'BULK' ? stats.outliers.map(i => i + 1).join(', ') : stats.outliers.slice(0, 5).map(i => `${weights[i]} g`).join(', ')}.</span>
              {mode === 'INDIVIDUAL' && <button type="button" onClick={removeFlagged} className="underline font-medium">Remove</button>}
            </div>
          )}
        </div>
      )}

      {fishAccountedFor != null && recordedAlive != null && (
        <div>
          <label className="label">Fish counted alive (optional)</label>
          <input type="number" min={0} inputMode="numeric" value={counted} onChange={e => { setCounted(e.target.value); setWarn(null); }} className="input" placeholder={`Records say ${recordedAlive.toLocaleString('en-US')}`} />
          {recount?.message && <p className={`mt-1 text-xs ${recount.status === 'IMPOSSIBLE' ? 'text-rose-700' : recount.status === 'MATCH' ? 'text-teal-700' : 'text-amber-800'}`}>{recount.message}</p>}
        </div>
      )}
      <div><label className="label">Deaths to date</label><input type="number" min={0} value={recount?.deathsToDate ?? deathsToDate} disabled={recount?.deathsToDate != null} onChange={e => { setDeathsToDate(e.target.value); setWarn(null); }} className="input" />{recount?.deathsToDate != null && <p className="mt-1 text-xs text-slate-500">Worked out from your count. Clear the count to type it yourself.</p>}</div>

      {warn && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-2">
          <div>{warn}</div>
          <button type="button" disabled={busy} onClick={() => void send(true)} className="btn-secondary !py-1">Values are correct. Save</button>
        </div>
      )}
      <button className="btn w-full" disabled={busy}>{busy ? 'Saving…' : 'Submit'}</button>
      {msg && <p className="text-sm text-teal-800">{msg}</p>}
    </form>
  );
}
