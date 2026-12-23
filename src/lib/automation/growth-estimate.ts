/**
 * Progressive growth: fish grow between weigh-ins, so feed must not stay pinned to a stale weight.
 * Between checks we ESTIMATE the current mean weight and always flag it as an estimate.
 * The next weigh-in replaces the estimate.
 */
export interface WeightPoint { day: number; weightG: number }

export interface WeightEstimate {
  weightG: number;
  estimated: boolean;
  basis: 'MEASURED' | 'OBSERVED_SGR' | 'EXPECTED_SGR' | 'START_WEIGHT';
  daysSinceMeasured: number;
  sgrPctPerDay: number | null;
}

export function sgrPctPerDay(w0: number, w1: number, days: number): number | null {
  if (!(w0 > 0) || !(w1 > 0) || !(days > 0)) return null;
  return (100 * Math.log(w1 / w0)) / days;
}

export interface EstimateOpts {
  /** Measured points (e.g. growth checks / onboarding), any order. At least one required. */
  points: WeightPoint[];
  todayDay: number;
  /** Feed-limited SGR to assume when there is no observed trend (derived from ration / FCR target). */
  expectedSgrPct: number;
  /** Do not extrapolate further than this many days past the last measurement. */
  maxHorizonDays?: number;
  /** A measurement this recent counts as current. */
  freshDays?: number;
}

export function estimateWeightNow(o: EstimateOpts): WeightEstimate {
  const pts = [...o.points].filter(p => p.weightG > 0).sort((a, b) => a.day - b.day);
  const horizon = o.maxHorizonDays ?? 14;
  const fresh = o.freshDays ?? 3;
  if (pts.length === 0) return { weightG: 0, estimated: true, basis: 'START_WEIGHT', daysSinceMeasured: 0, sgrPctPerDay: null };
  const last = pts[pts.length - 1];
  const gap = Math.max(o.todayDay - last.day, 0);
  if (gap <= fresh) return { weightG: last.weightG, estimated: false, basis: 'MEASURED', daysSinceMeasured: gap, sgrPctPerDay: null };

  let sgr: number | null = null;
  let basis: WeightEstimate['basis'] = 'EXPECTED_SGR';
  if (pts.length >= 2) {
    const prev = pts[pts.length - 2];
    const obs = sgrPctPerDay(prev.weightG, last.weightG, last.day - prev.day);
    if (obs !== null && last.day - prev.day >= 5) {
      // Never assume faster than the feed-limited ceiling, never negative growth.
      sgr = Math.min(Math.max(obs, 0), o.expectedSgrPct);
      basis = 'OBSERVED_SGR';
    }
  }
  if (sgr === null) sgr = o.expectedSgrPct * 0.5; // single point: be conservative
  const days = Math.min(gap, horizon);
  return { weightG: last.weightG * Math.exp((sgr / 100) * days), estimated: true, basis, daysSinceMeasured: gap, sgrPctPerDay: sgr };
}

/** Feed-limited growth ceiling: biomass gain = feed / FCR, so SGR is roughly ration% / FCR. */
export function expectedSgrFromRation(targetRationPct: number, fcrTarget: number): number {
  return fcrTarget > 0 ? targetRationPct / fcrTarget : 0;
}
