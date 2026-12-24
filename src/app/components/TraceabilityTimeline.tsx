import { daysBetween, todayFarm } from '@/lib/utils/date';

interface TraceabilityProps {
  batch: {
    cohortCode: string | null;
    stockingDate: string | Date;
    fingerlingsStocked: number;
    pond: { code: string; site: { name: string } };
    onboarding?: { 
      priorFeedKg: number; 
      actualMeanWeightG: number; 
    } | null;
    harvests: { date: string | Date; fishCount: number; liveWeightKg: number; type: string }[];
    logs: { feedActualKg: number | null }[];
  };
}

export function TraceabilityTimeline({ batch }: TraceabilityProps) {
  const totalFeed = batch.logs.reduce((sum, log) => sum + (log.feedActualKg || 0), 0) + (batch.onboarding?.priorFeedKg || 0);
  const latestHarvest = batch.harvests[batch.harvests.length - 1];
  const dayCount = latestHarvest 
    ? daysBetween(new Date(batch.stockingDate), new Date(latestHarvest.date))
    : daysBetween(new Date(batch.stockingDate), todayFarm());

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
      <div className="mb-6">
        <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <span className="bg-teal-100 text-teal-700 p-1.5 rounded-md">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
          </span>
          Production Traceability
        </h3>
        <p className="text-sm text-slate-500 mt-1">Origin: {batch.pond.site.name} · Pond {batch.pond.code} · {batch.cohortCode || 'Uncoded Batch'}</p>
      </div>

      <div className="relative border-l-2 border-teal-100 ml-3 space-y-8 pb-4">
        
        {/* 1. Stocking */}
        <div className="relative pl-6">
          <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-teal-500 border-4 border-white shadow-sm"></div>
          <div className="text-xs font-bold text-teal-600 uppercase tracking-wider mb-1">Stage 1: Stocking</div>
          <div className="text-sm text-slate-900 font-medium">
            {new Date(batch.stockingDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          </div>
          <div className="text-sm text-slate-500 mt-1">
            Stocked {batch.fingerlingsStocked.toLocaleString()} fingerlings
            {batch.onboarding?.actualMeanWeightG && ` at avg ${batch.onboarding.actualMeanWeightG}g`}
          </div>
        </div>

        {/* 2. Grow-out */}
        <div className="relative pl-6">
          <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-teal-500 border-4 border-white shadow-sm"></div>
          <div className="text-xs font-bold text-teal-600 uppercase tracking-wider mb-1">Stage 2: Grow-Out Cycle</div>
          <div className="text-sm text-slate-900 font-medium">{dayCount} Days in Pond</div>
          <ul className="text-sm text-slate-500 mt-2 space-y-1 list-disc list-inside">
            <li>Total Feed Consumed: <strong className="text-slate-700">{totalFeed.toLocaleString()} kg</strong></li>
            {batch.onboarding && batch.onboarding.priorFeedKg > 0 && (
              <li>Prior Feed (Estimated): {batch.onboarding.priorFeedKg} kg</li>
            )}
            <li>Feed Conversion Ratio (FCR): Calculated upon harvest</li>
          </ul>
        </div>

        {/* 3. Harvest */}
        {batch.harvests.length > 0 ? (
          batch.harvests.map((h, i) => (
            <div key={i} className="relative pl-6">
              <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-amber-500 border-4 border-white shadow-sm"></div>
              <div className="text-xs font-bold text-amber-600 uppercase tracking-wider mb-1">Stage 3: Harvest ({h.type})</div>
              <div className="text-sm text-slate-900 font-medium">
                {new Date(h.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
              </div>
              <div className="text-sm text-slate-500 mt-1">
                Harvested {h.fishCount.toLocaleString()} fish · {h.liveWeightKg.toLocaleString()} kg live weight
              </div>
            </div>
          ))
        ) : (
          <div className="relative pl-6">
            <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-slate-300 border-4 border-white shadow-sm"></div>
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Stage 3: Harvest</div>
            <div className="text-sm text-slate-500 italic">Pending harvest</div>
          </div>
        )}

        {/* 4. Post-Production */}
        <div className="relative pl-6">
          <div className="absolute -left-[9px] top-1 w-4 h-4 rounded-full bg-sky-500 border-4 border-white shadow-sm"></div>
          <div className="text-xs font-bold text-sky-600 uppercase tracking-wider mb-1">Stage 4: Post-Production / Sale</div>
          <div className="text-sm text-slate-500">
            Sold to buyer (See invoice details below).
          </div>
        </div>

      </div>
    </div>
  );
}
