import type { Projection, Range3 } from '@/server/services/projection.service';
import { Notices } from './Notices';

const STYLE: Record<string, string> = {
  HIGH: 'badge-success',
  MEDIUM: 'badge-info',
  LOW: 'badge-warning',
  INSUFFICIENT: 'badge-neutral',
};

function fmtDate(d: Date | string) {
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function Range({ value, unit = '' }: { value: Range3; unit?: string }) {
  return (
    <span>
      <span className="font-semibold text-slate-900">{value.point.toLocaleString()}{unit}</span>
      <span className="text-xs text-slate-500"> ({value.low.toLocaleString()}–{value.high.toLocaleString()}{unit})</span>
    </span>
  );
}

export function ProjectionCard({ projection }: { projection: Projection }) {
  const { confidence, inputs, harvest, feed, finance, warnings } = projection;

  return (
    <div className="card p-5">
      <div className="flex justify-between items-center mb-4">
        <h2 className="text-lg font-semibold text-slate-900">Projections</h2>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500">Day {inputs.currentDay}</span>
          <span className={STYLE[confidence] ?? STYLE.INSUFFICIENT}>{confidence.toLowerCase()}</span>
        </div>
      </div>

      {confidence === 'INSUFFICIENT' || !harvest ? (
        <div className="text-sm text-slate-600 space-y-1">
          <p>Not enough data to project yet.</p>
          <p className="text-xs text-slate-500">{inputs.checksUsed} {inputs.checksUsed === 1 ? 'check' : 'checks'} · {inputs.logsUsed} logs · last check {inputs.daysSinceLastCheck}d ago</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Harvest outlook</h3>
            <dl className="text-sm space-y-1.5">
              <div className="flex justify-between"><dt className="text-slate-600">Harvest date</dt><dd className="font-semibold text-slate-900">{fmtDate(harvest.projectedDate)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Days from now</dt><dd className="font-semibold text-slate-900">~{harvest.daysFromNow}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Final weight</dt><dd><Range value={harvest.weightAtHarvest} unit="g" /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Survival</dt><dd><Range value={harvest.finalSurvivalPct} unit="%" /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Final FCR</dt><dd><Range value={harvest.finalFcr} /></dd></div>
              <div className="flex justify-between"><dt className="text-slate-600">Biomass</dt><dd><Range value={harvest.finalBiomassKg} unit="kg" /></dd></div>
              <div className="flex justify-between pt-2 border-t border-slate-200">
                <dt className="text-slate-600">On-track vs plan</dt>
                <dd className={`font-semibold ${harvest.onTrackVsPlan < -20 ? 'text-rose-600' : harvest.onTrackVsPlan < 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {harvest.onTrackVsPlan > 0 ? '+' : ''}{harvest.onTrackVsPlan} g
                </dd>
              </div>
            </dl>
          </section>
          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Inputs & economics</h3>
            {feed && (
              <dl className="text-sm space-y-1.5">
                <div className="flex justify-between"><dt className="text-slate-600">Feed to harvest</dt><dd><Range value={feed.kgRequiredToHarvest} unit=" kg" /></dd></div>
                {feed.currentStockKg != null && (
                  <>
                    <div className="flex justify-between"><dt className="text-slate-600">Stock on hand</dt><dd className="text-slate-900">{feed.currentStockKg.toFixed(0)} kg</dd></div>
                    <div className="flex justify-between"><dt className="text-slate-600">Days of stock</dt><dd className={feed.daysOfStockRemaining != null && feed.daysOfStockRemaining < 14 ? 'text-rose-600 font-semibold' : 'text-slate-900'}>{feed.daysOfStockRemaining != null ? `${feed.daysOfStockRemaining} days` : '—'}</dd></div>
                    {feed.reorderBy && <div className="flex justify-between"><dt className="text-slate-600">Reorder by</dt><dd className="font-semibold text-slate-900">{fmtDate(feed.reorderBy)}</dd></div>}
                  </>
                )}
              </dl>
            )}
            {feed && feed.scenarios.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-200">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Feed scenarios (FCR)</h3>
                <div className="overflow-x-auto"><table className="w-full text-sm">
                  <thead><tr className="text-xs text-slate-500 text-left"><th className="font-medium">FCR</th><th className="font-medium text-right">Feed</th><th className="font-medium text-right">Feed cost</th><th className="font-medium text-right">Per kg fish</th></tr></thead>
                  <tbody>
                    {feed.scenarios.map(sc => (
                      <tr key={sc.fcr}>
                        <td className="font-semibold text-slate-900">{sc.fcr.toFixed(2)}</td>
                        <td className="text-right text-slate-900">{sc.kgRequired.toLocaleString()} kg</td>
                        <td className="text-right text-slate-900">{sc.feedCost != null ? `₦${sc.feedCost.toLocaleString()}` : '—'}</td>
                        <td className="text-right text-slate-900">{sc.costPerKg != null ? `₦${sc.costPerKg.toLocaleString()}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
                <p className="text-xs text-slate-500 mt-1">FCR basis: {harvest.fcrBasis === 'MEASURED' ? 'measured' : `farm target (${harvest.fcrTarget.toFixed(2)})`}. Edit in Admin &gt; Feeding.</p>
              </div>
            )}
            {finance && (
              <dl className="text-sm space-y-1.5 mt-4 pt-4 border-t border-slate-200">
                <div className="flex justify-between"><dt className="text-slate-600">Cost so far</dt><dd className="text-slate-900">₦{(finance.totalCostSoFar ?? 0).toLocaleString()}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-600">Projected cost</dt><dd className="text-slate-900">₦{(finance.projectedTotalCost ?? 0).toLocaleString()}</dd></div>
                {finance.revenueSoFar > 0 && <div className="flex justify-between"><dt className="text-slate-600">Sold so far{finance.harvestedKg > 0 ? ` (${Math.round(finance.harvestedKg).toLocaleString()} kg)` : ''}</dt><dd className="text-slate-900">₦{finance.revenueSoFar.toLocaleString()}</dd></div>}
                <div className="flex justify-between"><dt className="text-slate-600">Cost/kg</dt><dd className="text-slate-900">₦{(finance.projectedCostPerKg ?? 0).toLocaleString()}</dd></div>
                {finance.projectedProfit != null && (
                  <div className="flex justify-between"><dt className="text-slate-600">Projected profit</dt><dd className={`font-semibold ${finance.projectedProfit < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>₦{finance.projectedProfit.toLocaleString()}</dd></div>
                )}
                {finance.priceUsedPerKg != null && <p className="text-xs text-slate-500 mt-2">Price: ₦{Math.round(finance.priceUsedPerKg).toLocaleString()}/kg</p>}
              </dl>
            )}
          </section>
        </div>
      )}

      {warnings.length > 0 && <Notices items={warnings} className="mt-4 pt-4 border-t border-slate-200" />}
      {confidence !== 'INSUFFICIENT' && harvest && <p className="text-xs text-slate-500 mt-3">Based on {inputs.checksUsed} {inputs.checksUsed === 1 ? 'check' : 'checks'} and {inputs.logsUsed} logs.</p>}
    </div>
  );
}
