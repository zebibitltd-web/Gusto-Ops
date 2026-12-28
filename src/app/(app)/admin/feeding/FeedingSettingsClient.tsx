'use client';
import { confirmAction } from '@/lib/ui/dialogs';
import { MultiPick } from '@/app/components/ui/MultiPick';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveFeedingSettings, applyScheduleToBatches, reevaluateLogs } from '@/app/actions/feed-settings';

interface S { sortTriggerWeightG: number; nurseryExpectedDays: number; juvenilePriceBenchmark: number; rationFactor: number; rationFactorNursery: number; shortfallTolerance: number; defaultTempC: number; fcrTargetGrowout: number; fcrTargetNursery: number; fcrAlertMultiplier: number; fcrScenarios: string; targetWeightGrowoutG: number; targetWeightNurseryG: number; staleWeightDays: number }

export function FeedingSettingsClient({ settings, batches }: { settings: S; batches: { id: string; label: string; stage: string; schedule: string }[] }) {
  const router = useRouter();
  const [s, setS] = useState({ ...settings, rationFactor: String(Math.round(settings.rationFactor * 100)), rationFactorNursery: String(Math.round(settings.rationFactorNursery * 100)), shortfallTolerance: String(Math.round(settings.shortfallTolerance * 100)), fcrAlertMultiplier: String(settings.fcrAlertMultiplier) } as unknown as Record<string, string>);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [sch, setSch] = useState({ meals: 'BOTH', amSharePct: '40', rationPct: '100' });
  const [days, setDays] = useState('30');

  const say = (ok: boolean, text: string) => setMsg({ ok, text });
  const num = (k: string) => Number(s[k]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const r = await saveFeedingSettings({
      rationFactor: num('rationFactor') / 100, rationFactorNursery: num('rationFactorNursery') / 100, shortfallTolerance: num('shortfallTolerance') / 100, defaultTempC: num('defaultTempC'),
      fcrTargetGrowout: num('fcrTargetGrowout'), fcrTargetNursery: num('fcrTargetNursery'), fcrAlertMultiplier: num('fcrAlertMultiplier'),
      fcrScenarios: s.fcrScenarios, targetWeightGrowoutG: num('targetWeightGrowoutG'), targetWeightNurseryG: num('targetWeightNurseryG'), staleWeightDays: num('staleWeightDays'),
      sortTriggerWeightG: num('sortTriggerWeightG'), nurseryExpectedDays: num('nurseryExpectedDays'), juvenilePriceBenchmark: num('juvenilePriceBenchmark'),
    });
    setBusy(false);
    if (r.ok) { say(true, 'Settings saved. Values outside safe ranges were adjusted.'); router.refresh(); } else say(false, r.message);
  }
  async function apply() {
    setBusy(true); setMsg(null);
    const r = await applyScheduleToBatches({ batchIds: pick, meals: sch.meals, amSharePct: sch.meals === 'BOTH' ? Number(sch.amSharePct) : undefined, rationPct: Number(sch.rationPct) });
    setBusy(false);
    if (r.ok) { say(true, `Schedule set on ${r.data.count} batch(es)${r.data.skipped ? `, ${r.data.skipped} already matched` : ''}.`); setPick([]); router.refresh(); } else say(false, r.message);
  }
  async function reeval() {
    if (!await confirmAction(`Re-evaluate feed status for the last ${days} days of logs with the current rules?`, { title: 'Re-evaluate logs', confirmLabel: 'Re-evaluate' })) return;
    setBusy(true); setMsg(null);
    const r = await reevaluateLogs({ sinceDays: Number(days) });
    setBusy(false);
    if (r.ok) { say(true, `Checked ${r.data.checked} logs, updated ${r.data.changed}, ${r.data.toNormal} now correctly normal.`); router.refresh(); } else say(false, r.message);
  }

  const F = ({ k, label, hint, step = '1' }: { k: string; label: string; hint: string; step?: string }) => (
    <div><label className="label">{label}</label><input type={k === 'fcrScenarios' ? 'text' : 'number'} step={step} className="input" value={s[k]} onChange={e => setS({ ...s, [k]: e.target.value })} /><p className="text-[11px] text-slate-500 mt-1">{hint}</p></div>
  );

  return (
    <div className="space-y-6">
      {msg && <p className={`text-sm font-medium p-3 rounded-lg border ${msg.ok ? 'text-teal-700 bg-teal-50 border-teal-200' : 'text-rose-700 bg-rose-50 border-rose-200'}`}>{msg.text}</p>}

      <form onSubmit={save} className="card p-5 space-y-4">
        <div><h2 className="font-semibold text-slate-900">Farm defaults</h2><p className="text-xs text-slate-500">Ration factor scales the FAO reference. Calibrate against measured FCR.</p></div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <F k="rationFactor" label="Ration, grow-out (% of FAO)" hint="Default 75. Raise it if FCR is good but growth is slow." />
          <F k="rationFactorNursery" label="Ration, nursery (% of FAO)" hint="Default 75. Bulk sampling confirms it. A batch can override it." />
          <F k="shortfallTolerance" label="Reduced-feed threshold (%)" hint="Feeding below this share of target asks for a reason." />
          <F k="defaultTempC" label="Assumed water temp (°C)" hint="Used until a temperature is logged." step="0.5" />
          <F k="fcrTargetGrowout" label="FCR target: grow-out" hint="FAO: about 1.2 achievable, typical 1.1–1.6." step="0.05" />
          <F k="fcrTargetNursery" label="FCR target: nursery" hint="FAO: commonly below 1 for 1–24 g fish." step="0.05" />
          <F k="fcrAlertMultiplier" label="FCR 'high' multiplier" hint="FCR above target × this is flagged high." step="0.05" />
          <F k="fcrScenarios" label="FCR scenarios (projections)" hint="Comma-separated, e.g. 1.2, 1.4, 1.6." />
          <F k="targetWeightGrowoutG" label="Grow-out target weight (g)" hint="Default harvest weight." />
          <F k="targetWeightNurseryG" label="Nursery target weight (g)" hint="Weight at which fish graduate to grow-out." />
           <F k="sortTriggerWeightG" label="Sort and first harvest at (g)" hint="Pond mean weight that triggers a sort. Default 300." />
          <F k="nurseryExpectedDays" label="Nursery expected days" hint="Days to reach the graduation weight. Default 60." />
          <F k="juvenilePriceBenchmark" label="Bought-in juvenile price (₦)" hint="Supplier price per fish at the graduation weight. Default 300." step="1" />
          <F k="staleWeightDays" label="Weight 'stale' after (days)" hint="Older weights are estimated forward and marked." />
        </div>
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
      </form>

      <div className="card p-5 space-y-3">
        <div><h2 className="font-semibold text-slate-900">Shift schedule for several batches</h2><p className="text-xs text-slate-500">Applies from today. Past days are unchanged.</p></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div><label className="label">Shifts that feed</label><select className="input" value={sch.meals} onChange={e => setSch({ ...sch, meals: e.target.value })}><option value="BOTH">Day and evening</option><option value="AM_ONLY">Day shift only</option><option value="PM_ONLY">Evening shift only</option></select></div>
          {sch.meals === 'BOTH' && <div><label className="label">Day shift share %</label><input type="number" min="5" max="95" className="input" value={sch.amSharePct} onChange={e => setSch({ ...sch, amSharePct: e.target.value })} /></div>}
          <div><label className="label">Ration % of target</label><input type="number" min="10" max="150" className="input" value={sch.rationPct} onChange={e => setSch({ ...sch, rationPct: e.target.value })} /></div>
        </div>
        <MultiPick noun="batches" selected={pick} onChange={setPick} items={batches.map(b => ({ id: b.id, label: b.label, hint: `${b.stage === 'NURSERY' ? 'nursery' : 'grow-out'} · ${b.schedule}` }))} />
        <div className="flex gap-2"><button className="btn" disabled={busy || pick.length === 0} onClick={apply}>Apply to {pick.length || ''} selected</button><button className="btn-secondary" type="button" onClick={() => setPick(pick.length === batches.length ? [] : batches.map(b => b.id))}>{pick.length === batches.length ? 'Clear' : 'Select all'}</button></div>
      </div>

      <div className="card p-5 space-y-3">
        <div><h2 className="font-semibold text-slate-900">Re-evaluate recent logs</h2><p className="text-xs text-slate-500">Re-checks recent entries against current rules. Changes are audited.</p></div>
        <div className="flex gap-2 items-end"><div><label className="label">Last N days</label><input type="number" min="1" max="120" className="input w-28" value={days} onChange={e => setDays(e.target.value)} /></div><button className="btn" disabled={busy} onClick={reeval}>Re-evaluate</button></div>
      </div>
    </div>
  );
}
