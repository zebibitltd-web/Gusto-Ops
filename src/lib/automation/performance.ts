/**
 * SGR and FCR, defined once.
 *
 *  SGR  (%/day)  = 100 x ln(W1 / W0) / days
 *  FCR (economic) = feed given / net biomass gain, where net gain = end biomass + biomass removed
 *                   (harvested or moved to other ponds) - start biomass.
 *  FCR (biological) additionally counts the estimated biomass of fish that died.
 *
 * Benchmarks come from FAO's catfish feed-management review (Hecht): FCR commonly below 1 for 1-24 g fish,
 * about 1.2 achievable from 25 g to 800 g, tank results 1.1-1.6, and 1.0 "not uncommon" in well-managed
 * ponds. Farm TARGETS are separate, configurable settings.
 */
export function sgrPctPerDay(w0: number, w1: number, days: number): number | null {
  if (!(w0 > 0) || !(w1 > 0) || !(days > 0)) return null;
  return (100 * Math.log(w1 / w0)) / days;
}

export interface WindowInput {
  startWeightG: number;
  startSurvivors: number;
  endWeightG: number;
  endSurvivors: number;
  days: number;
  feedKg: number;
  /** Biomass that left the batch during the window (harvest + fish moved to other ponds), kg. */
  removedBiomassKg?: number;
  /** Fish that died during the window (for the biological FCR). */
  deadFish?: number;
}

export type WindowQuality = 'OK' | 'SHORT' | 'NO_GAIN' | 'NO_FEED';

export interface WindowResult {
  days: number;
  feedKg: number;
  startBiomassKg: number;
  endBiomassKg: number;
  gainKg: number;
  sgr: number | null;
  fcr: number | null;
  fcrBiological: number | null;
  quality: WindowQuality;
}

const MIN_DAYS = 7;

export function windowPerformance(i: WindowInput): WindowResult {
  const startBiomassKg = (i.startSurvivors * i.startWeightG) / 1000;
  const endBiomassKg = (i.endSurvivors * i.endWeightG) / 1000;
  const removed = i.removedBiomassKg ?? 0;
  const gainKg = endBiomassKg + removed - startBiomassKg;
  const deadKg = ((i.deadFish ?? 0) * ((i.startWeightG + i.endWeightG) / 2)) / 1000;
  let quality: WindowQuality = 'OK';
  if (i.feedKg <= 0) quality = 'NO_FEED';
  else if (gainKg <= 0.0001) quality = 'NO_GAIN';
  else if (i.days < MIN_DAYS) quality = 'SHORT';
  const usable = gainKg > 0.0001 && i.feedKg > 0;
  return {
    days: i.days, feedKg: i.feedKg, startBiomassKg, endBiomassKg, gainKg,
    sgr: sgrPctPerDay(i.startWeightG, i.endWeightG, i.days),
    fcr: usable ? i.feedKg / gainKg : null,
    fcrBiological: usable ? i.feedKg / (gainKg + deadKg) : null,
    quality,
  };
}

export interface FcrBenchmark { achievable: number; typicalMin: number; typicalMax: number; label: string }

export function fcrBenchmark(weightG: number): FcrBenchmark {
  return weightG < 25
    ? { achievable: 1.0, typicalMin: 0.8, typicalMax: 1.3, label: 'FAO: commonly below 1 for 1-24 g fish' }
    : { achievable: 1.2, typicalMin: 1.0, typicalMax: 1.6, label: 'FAO: about 1.2 achievable (25-800 g); tanks 1.1-1.6' };
}

export type FcrClass = 'GOOD' | 'WATCH' | 'HIGH';

export function classifyFcr(fcr: number | null, target: number, alertMultiplier: number): FcrClass | null {
  if (fcr === null) return null;
  if (fcr <= target) return 'GOOD';
  return fcr <= target * alertMultiplier ? 'WATCH' : 'HIGH';
}

/** Parse "1.2, 1.4,1.6" (or an array) into 1-5 sorted unique plausible FCRs. */
export function parseScenarios(input: string | number[] | null | undefined, fallback: number[] = [1.2, 1.4, 1.6]): number[] {
  const raw = Array.isArray(input) ? input : (input ?? '').split(/[,\s]+/).filter(Boolean).map(Number);
  const ok = [...new Set(raw.filter(n => Number.isFinite(n) && n >= 0.8 && n <= 3).map(n => Math.round(n * 100) / 100))].sort((a, b) => a - b);
  return ok.length ? ok.slice(0, 5) : fallback;
}

/**
 * FCR for a closed-out batch, on the same baseline logic as everywhere else:
 *  - onboarded batch: growth and feed are measured FROM onboarding (earlier history is unknown),
 *  - otherwise: from stocking, including any backfilled prior feed.
 */
export function closeoutFcr(o: {
  onboarded: boolean;
  baselineWeightG: number; baselineSurvivors: number;
  harvestedKg: number; harvestMortalityKg: number;
  systemFeedKg: number; priorFeedKg: number;
  /** Biomass moved out alive (e.g. fish transferred to a new pond) that is part of this batch's output. */
  transferredOutKg?: number;
}): number {
  const baselineBiomass = (o.baselineSurvivors * o.baselineWeightG) / 1000;
  const gain = o.harvestedKg + o.harvestMortalityKg + (o.transferredOutKg ?? 0) - baselineBiomass;
  const feed = o.onboarded ? o.systemFeedKg : o.systemFeedKg + o.priorFeedKg;
  return gain > 0 && feed > 0 ? feed / gain : 0;
}
