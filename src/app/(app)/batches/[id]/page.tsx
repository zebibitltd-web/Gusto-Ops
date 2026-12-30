import { Notices } from '@/app/components/Notices';
import { tCritical95 } from '@/lib/automation/weigh-stats';
import { EmptyState } from '@/app/components/EmptyState';
import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { sgr } from '@/lib/automation/metrics';
import { targetWeightForDay } from '@/lib/automation/feed';
import { DeleteBatchButton } from './DeleteBatchButton';
import { BackButton } from '@/app/components/ui/BackButton';
import { getBatchCost } from '@/server/services/cost.service';
import { OpeningCosts } from './OpeningCosts';
import { BatchFeedingCard } from './BatchFeedingCard';
import { ProjectionCard } from '@/app/components/ProjectionCard';
import { getProjection } from '@/server/services/projection.service';
import { getBatchFeedState } from '@/server/services/batch-state.service';
import { getBatchPerformance } from '@/server/services/performance.service';
import { getBatchBaseline } from '@/lib/automation/baseline';
import { FeedPlanPanel, type FeedPlanView } from './FeedPlanPanel';
import { WeighInBanner } from '@/app/components/WeighInBanner';
import { DensityNote } from '@/app/components/DensityNote';
import { LotAndGateCard } from './LotAndGateCard';
import { FeedByPelletCard } from '@/app/components/FeedByPelletCard';
import { feedByPellet } from '@/lib/finance/feed-by-pellet';
import { HarvestsCard } from './HarvestsCard';
import { weighInStatus, harvestDayNumber } from '@/lib/automation/weigh-in-gate';
import { hasWeighInOverride } from '@/server/services/weigh-in-gate.service';
import { watDateKey } from '@/lib/utils/date';
import { scheduleInForce, holdState, REASON_LABEL, type FeedReason } from '@/lib/automation/feed-plan';

export default async function BatchDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const b = await prisma.batch.findUnique({
    where: { id },
    include: {
      pond: { include: { site: true } },
      logs: { orderBy: { date: 'desc' }, take: 10 },
      checks: { orderBy: { dayNumber: 'asc' } },
      harvests: { include: { sales: { where: { status: { notIn: ['PENDING_APPROVAL', 'REJECTED'] } }, select: { lines: { select: { weightKg: true } } } } }, orderBy: { date: 'asc' } },
      closeOut: true,
      onboarding: true,
    },
  });
  if (!b || !scope.siteIds.includes(b.pond.siteId)) notFound();

  // Everything below depends only on the batch and the person, so it is read in one go instead of one round trip after another.
  const isOpen = b.status === 'ACTIVE' || b.status === 'HARVESTING';
  const canSeeCosts = scope.role !== 'FARM_HAND';
  const [feedSchedules, feedHolds, liveBaseline, pelletLogs, feedState, perf, cost, projection, openingRecords] = await Promise.all([
    prisma.feedSchedule.findMany({ where: { batchId: b.id }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] }),
    prisma.feedHold.findMany({ where: { batchId: b.id }, orderBy: { startedOn: 'desc' } }),
    // After transfers/harvests a batch can be left with no fish but still open, so its pond keeps accruing rent/power.
    isOpen ? getBatchBaseline(b.id) : Promise.resolve(null),
    prisma.dailyLog.findMany({ where: { batchId: b.id, feedActualKg: { gt: 0 } }, select: { pelletSizeMm: true, feedActualKg: true, feedCost: true } }),
    isOpen ? getBatchFeedState(b.id) : Promise.resolve(null),
    isOpen ? getBatchPerformance(b.id) : Promise.resolve(null),
    canSeeCosts ? getBatchCost(b.id) : Promise.resolve(null),
    isOpen && canSeeCosts ? getProjection(b.id).catch(() => null) : Promise.resolve(null),
    canSeeCosts
      ? prisma.costRecord.findMany({ where: { batchId: b.id, category: { startsWith: 'OPENING_' } }, select: { category: true, amount: true } })
      : Promise.resolve([] as { category: string; amount: number }[]),
  ]);
  const noFishLeft = !!liveBaseline && liveBaseline.survivors <= 0;
  // Feeding schedule + holds (AM/PM/both, open-ended holds) for the plan panel.
  const todayD = todayFarm();
  const curSched = scheduleInForce(feedSchedules, todayD);
  const curHold = holdState(feedHolds, todayD);
  const openHold = feedHolds.find(h => !h.endedOn) ?? null;
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const feedPlanView: FeedPlanView = {
    meals: curSched.meals, rationPct: curSched.rationPct, amSharePct: curSched.amSharePct,
    hold: openHold ? { id: openHold.id, startedOn: ymd(openHold.startedOn), days: Math.max(1, daysBetween(openHold.startedOn, todayD) + 1), levelPct: openHold.levelPct, reason: openHold.reason } : null,
    rampNote: curHold.state === 'RAMP' ? `Ramp-up: ${Math.round(curHold.multiplier * 100)}% of plan today.` : null,
    history: [
      ...feedSchedules.map(s => ({ kind: 'Schedule', label: `${s.meals.replace('_', ' ').toLowerCase()} · ${s.rationPct}%`, when: ymd(s.effectiveFrom) })),
      ...feedHolds.map(h => ({ kind: 'Hold', label: `${h.levelPct === 0 ? 'withheld' : `${h.levelPct}%`} · ${REASON_LABEL[h.reason as FeedReason] ?? h.reason}${h.endedOn ? ` · resumed ${ymd(h.endedOn)}` : ' · open'}`, when: ymd(h.startedOn) })),
    ].sort((a, c) => c.when.localeCompare(a.when)).slice(0, 8),
  };
  const opening = {
    feed: openingRecords.find(r => r.category === 'OPENING_FEED')?.amount ?? 0,
    fingerlings: openingRecords.find(r => r.category === 'OPENING_FINGERLINGS')?.amount ?? 0,
    other: openingRecords.find(r => r.category === 'OPENING_OTHER')?.amount ?? 0,
  };

  const day = daysBetween(b.stockingDate, todayFarm()) + 1;
  const needsOnboarding = !b.onboarding && !b.checks.length && day > 7;
  
  const latestCheck = b.checks[b.checks.length - 1];
  const currentWeight = latestCheck?.meanWeightG ?? b.onboarding?.actualMeanWeightG ?? b.avgStartWeightG;
  const cumSgr = sgr(b.avgStartWeightG, currentWeight, day);

  // The planned cycle belongs to the batch (nursery batches are short); the phase markers apply only to the standard 133-day plan.
  const nurseryBatch = b.stage === 'NURSERY';
  const cycleDays = b.targetCycleDays || (nurseryBatch ? 42 : 133);
  const standardPlan = !nurseryBatch && cycleDays === 133;
  const progressPct = Math.min((day / cycleDays) * 100, 100);
  const latestPartial = b.harvests.filter(h => h.type === 'PARTIAL').sort((x, y) => y.date.getTime() - x.date.getTime())[0];
  const weighStatus = isOpen ? weighInStatus({ stage: b.stage, dayNumber: day, lastCheckDay: latestCheck?.dayNumber ?? null, partialHarvestDay: latestPartial ? harvestDayNumber(b.stockingDate, latestPartial.date) : null }) : null;
  const weighOverridden = weighStatus?.blocksFeedLog ? await hasWeighInOverride(b.id, watDateKey()) : false;
  const daysRemaining = Math.max(cycleDays - day, 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href={"/batches"} label="Batches" />
      {feedState && (b.status === 'ACTIVE' || b.status === 'HARVESTING') && <DensityNote stage={feedState.stage} count={feedState.survivors} />}
      {weighStatus && <WeighInBanner batchId={b.id} status={weighStatus} canOverride={scope.role !== 'FARM_HAND'} overridden={weighOverridden} />}
      
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="page-title">{b.pond.code} · Day {day}</h1>
            {/* COHORT CODE DISPLAY */}
            {b.cohortCode && <span className="badge-info">Cohort: {b.cohortCode}</span>}
          </div>
          <p className="page-subtitle">
            {b.fingerlingsStocked} fish · {b.feedBrand} {b.proteinPct}% ·
            <span className={`ml-2 badge ${b.status === 'ACTIVE' ? 'badge-success' : b.status === 'HARVESTING' ? 'badge-warning' : 'badge-neutral'}`}>{b.status.toLowerCase()}</span>
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <a href={`/api/batches/${b.id}/export`} download className="btn-secondary text-sm">Export CSV Log</a>
          <Link href={`/batches/${b.id}/lineage`} className="btn-secondary text-sm">Lineage / Sorting</Link>
        </div>
      </div>

      {needsOnboarding && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm flex items-center justify-between">
          <div><strong className="text-amber-900">Onboarding required.</strong><span className="text-amber-800 ml-1">Batch is {day} days old but has no growth baseline.</span></div>
          <Link href={`/batches/${b.id}/onboard`} className="btn-sm">Onboard</Link>
        </div>
      )}

      <section className="card p-6 bg-gradient-to-br from-slate-800 to-slate-900 text-white">
        <div className="flex justify-between items-end mb-4">
          <div>
            <h2 className="text-lg font-bold">{cycleDays}-Day {nurseryBatch ? 'Nursery' : 'Grow-Out'} Timeline</h2>
            <p className="text-slate-400 text-sm">Cumulative SGR: <strong className="text-teal-400">{cumSgr.toFixed(2)}% / day</strong></p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold">{progressPct.toFixed(0)}%</div>
            <div className="text-xs text-slate-500">{daysRemaining} days remaining</div>
          </div>
        </div>
        
        <div className="relative w-full h-4 bg-slate-700 rounded-full overflow-hidden">
          <div className="absolute top-0 left-0 h-full bg-teal-500 transition-all duration-1000" style={{ width: `${progressPct}%` }}></div>
          {standardPlan && <><div className="absolute top-0 left-[11%] h-full w-0.5 bg-slate-900"></div>
          <div className="absolute top-0 left-[37%] h-full w-0.5 bg-slate-900"></div>
          <div className="absolute top-0 left-[65%] h-full w-0.5 bg-slate-900"></div></>}
        </div>
        
        <div className="flex justify-between text-[10px] text-slate-500 mt-2">
          {standardPlan ? (<>
            <span>Day 1 (60g)</span>
            <span>Day 15 (100g)</span>
            <span>Day 50 (250g)</span>
            <span>Day 87 (500g)</span>
            <span>Day 133 (960g)</span>
          </>) : (<>
            <span>Day 1 ({Math.round(b.avgStartWeightG)}g)</span>
            <span>Day {cycleDays}{b.targetWeightG ? ` (${Math.round(b.targetWeightG)}g)` : ''}</span>
          </>)}
        </div>
      </section>

      <div className="flex gap-2 flex-wrap">
        <Link href={`/batches/${b.id}/log`} className="btn">Daily log</Link>
        <Link href={`/batches/${b.id}/growth`} className="btn-secondary">Growth check</Link>
        <Link href={`/batches/${b.id}/harvest`} className="btn-secondary">Record harvest</Link>
        <Link href={`/batches/${b.id}/transfer`} className="btn-secondary">Sort / Transfer</Link>
        <Link href={`/batches/${b.id}/closeout`} className="btn-secondary">Close-out</Link>
        <DeleteBatchButton batchId={b.id} status={b.status} />
      </div>

      {noFishLeft && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>No fish left in this batch.</strong> It is still open, so this pond keeps being billed rent and power. If all fish have been moved or sold, <Link href={`/batches/${b.id}/closeout`} className="underline font-medium">close it out</Link>.
        </div>
      )}

      {projection && <ProjectionCard projection={projection} />}
      <LotAndGateCard
        batchId={b.id} stage={b.stage} open={!!isOpen} canEdit={scope.role !== 'FARM_HAND'} showCosts={canSeeCosts}
        stocked={b.fingerlingsStocked} canCorrectStocked={!!isOpen && !b.parentBatchId} onboardingSurvivors={b.onboarding?.actualSurvivors ?? null}
        lotId={b.lotId} hatchDate={b.hatchDate} supplierName={b.supplierName} purchasePricePerFish={b.purchasePricePerFish} stockingDate={b.stockingDate}
        meanWeightG={feedState?.weight.weightG ?? null} survivors={feedState?.survivors ?? null} totalCost={cost?.total ?? null} dayNumber={day}
        graduationG={feedState?.settings.targetWeightNurseryG ?? 60} nurseryExpectedDays={feedState?.settings.nurseryExpectedDays ?? 60}
        sortTriggerG={feedState?.settings.sortTriggerWeightG ?? 300} juvenileBenchmark={feedState?.settings.juvenilePriceBenchmark ?? 300}
      />
      <HarvestsCard canEdit={scope.role !== 'FARM_HAND'} rows={b.harvests.map(h => ({ id: h.id, date: h.date.toISOString().slice(0, 10), type: h.type, method: h.method, fishCount: h.fishCount, liveWeightKg: h.liveWeightKg, avgWeightG: h.avgWeightG, sold: h.sales.reduce((a, s) => a + s.lines.reduce((x, l) => x + l.weightKg, 0), 0) }))} />
      <FeedByPelletCard bands={feedByPellet(pelletLogs)} />
      {feedState && <BatchFeedingCard state={feedState} perf={perf} canEdit={scope.role !== 'FARM_HAND'} batchId={b.id} targetWeightG={b.targetWeightG} rationFactor={b.rationFactor} />}

      {(b.status === 'ACTIVE' || b.status === 'HARVESTING') && (
        <FeedPlanPanel batchId={b.id} view={feedPlanView} canEdit={scope.role !== 'FARM_HAND'} today={ymd(todayD)} />
      )}

      {cost && (
        <section className="card p-5">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="font-semibold text-slate-900">Cost to date</h2>
              <p className="text-xs text-slate-500">Feed is costed first-in-first-out from your receipts.</p>
            </div>
            <div className="text-right">
              <div className="text-xl font-bold text-slate-900">₦{Math.round(cost.total).toLocaleString('en-US')}</div>
              {cost.estimatedTotal > 0 && <div className="text-[11px] text-amber-700">incl. ₦{Math.round(cost.estimatedTotal).toLocaleString('en-US')} estimated</div>}
            </div>
          </div>
          {cost.lines.length === 0 ? <p className="text-sm text-slate-500">No costs recorded yet.</p> : (
            <table className="data-table"><tbody>
              {cost.lines.map(l => (
                <tr key={l.key}>
                  <td>{l.label}{l.isEstimate && <span className="badge badge-warning ml-2">estimate</span>}</td>
                  <td className="text-right font-medium">₦{Math.round(l.amount).toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <Notices items={cost.warnings.filter(w => !w.startsWith('Includes'))} className="mt-2" />
          {b.status !== 'CLOSED' && b.status !== 'ARCHIVED' && <div className="mt-3"><OpeningCosts batchId={b.id} initial={opening} /></div>}
        </section>
      )}

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Growth checks & Pace</h2>
        {b.checks.length === 0 ? <EmptyState title="No checks yet" message="Add a growth check to monitor weight." icon="⚖️" /> : (
          <div className="overflow-x-auto">
            <div className="overflow-x-auto w-full"><table className="data-table">
              <thead>
                <tr><th>Day</th><th className="text-right">Actual (g)</th><th className="text-right">Sample</th><th className="text-right">Target (g)</th><th className="text-right">Interval SGR</th><th className="text-right">Target SGR</th><th className="text-center">Pace vs Plan</th></tr>
              </thead>
              <tbody>
                {b.checks.map((c, i) => {
                  const prev = b.checks[i - 1];
                  const intervalDays = prev ? c.dayNumber - prev.dayNumber : c.dayNumber;
                  const intervalSgr = prev ? sgr(prev.meanWeightG, c.meanWeightG, intervalDays) : null;
                  
                  const startTarget = targetWeightForDay(prev ? prev.dayNumber : 1);
                  const endTarget = targetWeightForDay(c.dayNumber);
                  const targetSgr = sgr(startTarget, endTarget, intervalDays);
                  
                  let paceBadge = null;
                  if (intervalSgr) {
                    if (intervalSgr >= targetSgr * 1.05) paceBadge = <span className="badge badge-info">Ahead 🔵</span>;
                    else if (intervalSgr >= targetSgr * 0.95) paceBadge = <span className="badge badge-success">On Track 🟢</span>;
                    else paceBadge = <span className="badge badge-danger">Lagging 🔴</span>;
                  }

                  return (
                    <tr key={c.id}>
                      <td>{c.dayNumber}</td>
                      <td className="text-right font-medium">{c.meanWeightG.toFixed(0)}</td>
                      <td className="text-right text-slate-500">{c.sampleSize}{c.sdG && c.sampleSize > 1 ? ` · ±${(100 * tCritical95(c.sampleSize - 1) * c.sdG / Math.sqrt(c.sampleSize) / c.meanWeightG).toFixed(0)}%` : ''}</td>
                      <td className="text-right text-slate-500">{endTarget.toFixed(0)}</td>
                      <td className="text-right text-teal-700 font-medium">{intervalSgr ? `${intervalSgr.toFixed(2)}%` : '—'}</td>
                      <td className="text-right text-slate-500">{targetSgr.toFixed(2)}%</td>
                      <td className="text-center">{paceBadge}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          </div>
        )}
      </section>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900 mb-3">Recent logs</h2>
        {b.logs.length === 0 ? <p className="text-sm text-slate-500">No logs yet.</p> : (
          <div className="overflow-x-auto w-full"><table className="data-table">
            <thead><tr><th>Date</th><th>Meal</th><th className="text-right">Feed (kg)</th><th className="text-right">pH</th><th className="text-right">TAN</th><th className="text-right">DO</th><th className="text-right">Deaths</th></tr></thead>
            <tbody>
              {b.logs.map(l => (
                <tr key={l.id}><td>{new Date(l.date).toISOString().split('T')[0]}</td><td>{l.meal}</td><td className="text-right">{l.feedActualKg ?? '—'}</td><td className="text-right">{l.ph ?? '—'}</td><td className="text-right">{l.tanMgL ?? '—'}</td><td className="text-right">{l.doMgL ?? '—'}</td><td className="text-right">{l.deaths}</td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      {b.closeOut && (
        <section className="card p-5">
          <h2 className="font-semibold text-slate-900 mb-3">Close-out</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-slate-500 text-xs">Final FCR</dt><dd className="font-semibold text-slate-900">{b.closeOut.finalFcr.toFixed(2)}</dd></div>
            <div><dt className="text-slate-500 text-xs">Survival</dt><dd className="font-semibold text-slate-900">{b.closeOut.finalSurvivalPct.toFixed(1)}%</dd></div>
            <div><dt className="text-slate-500 text-xs">Cost/kg</dt><dd className="text-slate-900">₦{b.closeOut.costPerKg.toLocaleString('en-US')}</dd></div>
            <div><dt className="text-slate-500 text-xs">Revenue</dt><dd className="text-slate-900">₦{b.closeOut.totalRevenue.toLocaleString('en-US')}</dd></div>
            <div><dt className="text-slate-500 text-xs">Cost</dt><dd className="text-slate-900">₦{b.closeOut.totalCost.toLocaleString('en-US')}</dd></div>
            <div><dt className="text-slate-500 text-xs">Reconciliation gap</dt><dd className="text-slate-900">{b.closeOut.reconciliationGapKg.toFixed(1)} kg</dd></div>
          </dl>
        </section>
      )}
    </div>
  );
}
