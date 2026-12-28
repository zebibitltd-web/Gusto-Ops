/**
 * Stage gates: the points where fish change stage, and the cost yardstick for the nursery.
 *   Nursery to grow-out: ready at the graduation weight (about 60 g), expected in about 60 days.
 *   Grow-out: sort / partial harvest when the pond mean reaches the trigger weight (300 g).
 * These are advisories. Nothing here blocks a transfer or a harvest.
 */
export interface NurseryGate {
  ready: boolean;
  meanWeightG: number;
  targetG: number;
  gramsToGo: number;
  /** Share of the way to the graduation weight, 0 to 100. */
  progressPct: number;
  daysInStage: number;
  expectedDays: number;
  message: string;
}

export function nurseryGate(o: { meanWeightG: number; targetG: number; daysInStage: number; expectedDays: number }): NurseryGate {
  const w = Math.max(0, o.meanWeightG);
  const ready = w >= o.targetG;
  const gramsToGo = Math.max(0, Math.round((o.targetG - w) * 10) / 10);
  const progressPct = Math.min(100, Math.round((w / o.targetG) * 100));
  const behind = !ready && o.daysInStage > o.expectedDays;
  const message = ready
    ? `Ready for grow-out: mean ${Math.round(w)} g has reached the ${o.targetG} g graduation weight.`
    : behind
      ? `${gramsToGo} g short of the ${o.targetG} g graduation weight and already ${o.daysInStage - o.expectedDays} days past the expected ${o.expectedDays} days in the nursery. Check feeding, density and water.`
      : `${gramsToGo} g to go to the ${o.targetG} g graduation weight (day ${o.daysInStage} of about ${o.expectedDays}).`;
  return { ready, meanWeightG: w, targetG: o.targetG, gramsToGo, progressPct, daysInStage: o.daysInStage, expectedDays: o.expectedDays, message };
}

export interface SortGate { due: boolean; meanWeightG: number; triggerG: number; message: string }

export function growOutSortGate(o: { meanWeightG: number; triggerG: number }): SortGate {
  const due = o.meanWeightG >= o.triggerG;
  return {
    due, meanWeightG: o.meanWeightG, triggerG: o.triggerG,
    message: due
      ? `Pond mean ${Math.round(o.meanWeightG)} g has reached ${o.triggerG} g: time to sort and make the first harvest.`
      : `Sort and first harvest at ${o.triggerG} g (now ${Math.round(o.meanWeightG)} g).`,
  };
}

export interface JuvenileCost {
  perFish: number;
  benchmark: number;
  /** Positive: raising the fish costs less than buying a juvenile. */
  savingPerFish: number;
  verdict: 'CHEAPER' | 'DEARER' | 'LEVEL';
}

/** Cost to raise one surviving juvenile against what a supplier charges for one. */
export function juvenileCost(o: { totalCost: number; survivors: number; benchmark: number }): JuvenileCost | null {
  if (!(o.survivors > 0) || !(o.benchmark > 0) || !Number.isFinite(o.totalCost)) return null;
  const perFish = Math.round((o.totalCost / o.survivors) * 100) / 100;
  const saving = Math.round((o.benchmark - perFish) * 100) / 100;
  return { perFish, benchmark: o.benchmark, savingPerFish: saving, verdict: Math.abs(saving) < 1 ? 'LEVEL' : saving > 0 ? 'CHEAPER' : 'DEARER' };
}
