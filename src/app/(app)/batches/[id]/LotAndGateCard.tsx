import { LotForm } from './LotForm';
import { StockedCountForm } from './StockedCountForm';
import { lotAgeDays } from '@/lib/automation/lot';
import { nurseryGate, growOutSortGate, juvenileCost } from '@/lib/automation/stage-gates';

const fmtDate = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Origin and age of the fish, the next stage gate, and (for nursery batches) what one fish costs against a bought-in juvenile. */
export function LotAndGateCard(p: {
  batchId: string; stage: string; open: boolean; canEdit: boolean; showCosts: boolean;
  /** Stocked count, and whether it can be corrected here (open batch not created by a transfer). */
  stocked: number; canCorrectStocked: boolean; onboardingSurvivors: number | null;
  lotId: string | null; hatchDate: Date | null; supplierName: string | null; purchasePricePerFish: number | null; stockingDate: Date;
  meanWeightG: number | null; survivors: number | null; totalCost: number | null; dayNumber: number;
  graduationG: number; nurseryExpectedDays: number; sortTriggerG: number; juvenileBenchmark: number;
}) {
  const now = new Date();
  const ageNow = lotAgeDays(p.hatchDate, now);
  const ageAtStocking = lotAgeDays(p.hatchDate, p.stockingDate);
  const gate = p.open && p.meanWeightG != null
    ? (p.stage === 'NURSERY'
      ? nurseryGate({ meanWeightG: p.meanWeightG, targetG: p.graduationG, daysInStage: p.dayNumber, expectedDays: p.nurseryExpectedDays })
      : growOutSortGate({ meanWeightG: p.meanWeightG, triggerG: p.sortTriggerG }))
    : null;
  const ready = gate != null && ('ready' in gate ? gate.ready : gate.due);
  const jc = p.stage === 'NURSERY' && p.showCosts && p.totalCost != null && p.survivors != null ? juvenileCost({ totalCost: p.totalCost, survivors: p.survivors, benchmark: p.juvenileBenchmark }) : null;

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-slate-900">Origin and stage</h3>
          <p className="text-xs text-slate-500">Where these fish came from, how old they are, and when they move on.</p>
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
        {p.canEdit && p.canCorrectStocked && <StockedCountForm batchId={p.batchId} stocked={p.stocked} onboardingSurvivors={p.onboardingSurvivors} />}
        {p.canEdit && <LotForm batchId={p.batchId} lotId={p.lotId} hatchDate={p.hatchDate ? p.hatchDate.toISOString().slice(0, 10) : null} supplierName={p.supplierName} purchasePricePerFish={p.purchasePricePerFish} />}
        </div>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 text-sm">
        <div><dt className="text-slate-500 text-xs">Hatched</dt><dd className="font-medium text-slate-900">{p.hatchDate ? fmtDate(p.hatchDate) : <span className="text-amber-700">Not recorded</span>}</dd></div>
        <div><dt className="text-slate-500 text-xs">Age now</dt><dd className="font-medium text-slate-900">{ageNow != null ? `${ageNow} days` : '—'}</dd></div>
        <div><dt className="text-slate-500 text-xs">Age when stocked</dt><dd className="font-medium text-slate-900">{ageAtStocking != null ? `${ageAtStocking} days` : '—'}</dd></div>
        <div><dt className="text-slate-500 text-xs">Lot</dt><dd className="font-medium text-slate-900 break-words">{p.lotId || '—'}</dd></div>
        <div><dt className="text-slate-500 text-xs">Supplier</dt><dd className="font-medium text-slate-900">{p.supplierName || '—'}</dd></div>
        {p.showCosts && <div><dt className="text-slate-500 text-xs">Price paid per fish</dt><dd className="font-medium text-slate-900">{p.purchasePricePerFish != null ? `₦${p.purchasePricePerFish.toLocaleString()}` : '—'}</dd></div>}
      </dl>

      {gate && (
        <div className={`rounded-lg border px-3 py-2 text-sm ${ready ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
          <div className="font-medium">{p.stage === 'NURSERY' ? 'Nursery to grow-out' : 'Sort and first harvest'}</div>
          <div className="text-xs mt-0.5">{gate.message}</div>
          {'progressPct' in gate && <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-teal-600" style={{ width: `${gate.progressPct}%` }} /></div>}
        </div>
      )}

      {jc && (
        <div className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
          <div className="font-medium text-slate-900">Cost per fish raised: ₦{jc.perFish.toLocaleString()}</div>
          <div className="text-xs text-slate-600 mt-0.5">
            A bought-in juvenile costs ₦{jc.benchmark.toLocaleString()} at the graduation weight.{' '}
            {jc.verdict === 'CHEAPER' && `Raising them costs ₦${jc.savingPerFish.toLocaleString()} less per fish so far.`}
            {jc.verdict === 'DEARER' && `Raising them costs ₦${Math.abs(jc.savingPerFish).toLocaleString()} more per fish so far.`}
            {jc.verdict === 'LEVEL' && 'About the same so far.'}
            {p.meanWeightG != null && p.meanWeightG < p.graduationG ? ` Still growing (${Math.round(p.meanWeightG)} g of ${p.graduationG} g), so cost will rise before they graduate.` : ''}
          </div>
        </div>
      )}
    </div>
  );
}
