import { BatchSettingsForm } from './BatchSettingsForm';
import type { BatchFeedState } from '@/server/services/batch-state.service';
import type { BatchPerformance } from '@/server/services/performance.service';
import type { WindowResult } from '@/lib/automation/performance';
import { Notices } from '@/app/components/Notices';

const f2 = (n: number | null | undefined, d = 2) => (n == null ? '—' : n.toFixed(d));
const when = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Row({ label, w }: { label: string; w: WindowResult | null }) {
  if (!w) return <tr><td className="text-slate-600">{label}</td><td colSpan={5} className="text-xs text-slate-500">Needs a weigh-in</td></tr>;
  return (
    <tr>
      <td className="text-slate-600">{label}</td>
      <td className="text-right">{w.days} d</td>
      <td className="text-right">{w.feedKg.toFixed(1)} kg</td>
      <td className="text-right">{f2(w.sgr)}%/d</td>
      <td className="text-right font-semibold">{f2(w.fcr)}</td>
      <td className="text-right text-slate-500">{f2(w.fcrBiological)}</td>
    </tr>
  );
}

export function BatchFeedingCard({ state, perf, canEdit, batchId, targetWeightG, rationFactor }: {
  state: BatchFeedState; perf: BatchPerformance | null; canEdit: boolean; batchId: string; targetWeightG: number | null; rationFactor: number | null;
}) {
  const klass = perf?.fcrClass;
  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-slate-900">Feeding & performance <span className={`badge ml-2 ${state.stage === 'NURSERY' ? 'badge-info' : 'badge-neutral'}`}>{state.stage === 'NURSERY' ? 'Nursery' : 'Grow-out'}</span></h2>
          <p className="text-xs text-slate-500">FAO reference × ration factor. SGR and FCR use measured weigh-ins.</p>
        </div>
        {canEdit && <BatchSettingsForm batchId={batchId} stage={state.stage} targetWeightG={targetWeightG} rationFactor={rationFactor} farmFactor={state.stage === 'NURSERY' ? state.settings.rationFactorNursery : state.settings.rationFactor} farmTarget={state.stage === 'NURSERY' ? state.settings.targetWeightNurseryG : state.settings.targetWeightGrowoutG} />}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4 text-sm">
        <div><div className="text-xs text-slate-500">Mean weight</div><div className="font-semibold">{state.weight.weightG.toFixed(state.weight.weightG < 10 ? 1 : 0)} g</div><div className="text-[11px] text-slate-500">{state.weight.estimated ? `estimated (${state.weight.daysSinceMeasured} d since weigh-in)` : 'measured'} · band {state.band} g</div></div>
        <div><div className="text-xs text-slate-500">Survivors · biomass</div><div className="font-semibold">{state.survivors.toLocaleString('en-US')} · {state.biomassKg.toFixed(1)} kg</div></div>
        <div><div className="text-xs text-slate-500">Water temperature</div><div className="font-semibold">{state.tempC} °C</div><div className="text-[11px] text-slate-500">{state.tempSource === 'LOGGED' ? 'last reading' : 'default, log a reading'}</div></div>
        <div><div className="text-xs text-slate-500">Daily ration</div><div className="font-semibold">{state.ration.targetDailyKg} kg <span className="text-xs font-normal text-slate-500">target</span></div><div className="text-[11px] text-slate-500">FAO {state.ration.referenceDailyKg} kg · {state.ration.referencePct}% → {state.ration.targetPct}%</div></div>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="data-table">
          <thead><tr><th></th><th className="text-right">Days</th><th className="text-right">Feed</th><th className="text-right">SGR</th><th className="text-right">FCR</th><th className="text-right">FCR (incl. dead)</th></tr></thead>
          <tbody>
            <Row label={perf ? `Since ${perf.baseline.kind === 'ONBOARDING' ? 'onboarding' : 'stocking'} (${when(perf.baseline.date)})` : 'Since baseline'} w={perf?.sinceBaseline ?? null} />
            <Row label="Last two weigh-ins" w={perf?.lastInterval ?? null} />
          </tbody>
        </table>
      </div>

      {perf && (
        <div className="mt-3 text-xs text-slate-600 space-y-1">
          <div>
            FCR target <strong>{perf.fcrTarget}</strong> · FAO achievable ~{perf.benchmark.achievable} (typical {perf.benchmark.typicalMin}–{perf.benchmark.typicalMax})
            {klass && <span className={`badge ml-2 ${klass === 'GOOD' ? 'badge-success' : klass === 'WATCH' ? 'badge-warning' : 'badge-danger'}`}>{klass === 'GOOD' ? 'on target' : klass === 'WATCH' ? 'above target' : 'high'}</span>}
            <span className="text-slate-500"> · Growth ceiling ~{f2(perf.expectedSgr)}%/day</span>
          </div>
          {/* The table rows already say "Needs a weigh-in", so that note is not repeated. */}
          <Notices items={[perf.sinceBaseline || perf.lastInterval ? perf.note : null]} />
        </div>
      )}
    </section>
  );
}
