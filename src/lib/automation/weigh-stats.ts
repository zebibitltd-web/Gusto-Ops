/**
 * Weigh-in statistics: how good is this sample, and does it make sense.
 *
 * A mean weight from n fish is an estimate. We report its 95% confidence margin so a thin or noisy sample is
 * visible, flag individual weights that look like typing slips, and sanity-check the result against the last
 * weigh-in. Nothing here changes the stored mean; it only adds precision information and warnings.
 */

// Two-sided 95% Student-t critical values for df = 1..30. Beyond 30 the normal value is used.
const T95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
  2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042,
];
export function tCritical95(df: number): number {
  if (!(df >= 1)) return NaN;
  return df > 30 ? 1.96 : T95[Math.floor(df) - 1];
}

export type Rating = 'HIGH' | 'OK' | 'LOW';
/** Target precision: the mean is within this share of the truth, 95% of the time. */
export const TARGET_MARGIN_PCT = 5;
export const ACCEPTABLE_MARGIN_PCT = 10;
export const RECOMMENDED_SAMPLE = 30;

export interface WeighSummary {
  n: number;
  meanG: number;
  medianG: number;
  /** Sample standard deviation (n - 1). */
  sdG: number;
  cvPct: number;
  /** Half-width of the 95% confidence interval, grams and as % of the mean. */
  marginG: number;
  marginPct: number;
  rating: Rating;
  /** Additional fish to weigh to reach TARGET_MARGIN_PCT at the current spread (0 when already there). */
  moreFishFor5Pct: number;
  /** Indexes of weights that look like slips (modified z-score > 3.5). */
  outliers: number[];
}

const rate = (marginPct: number): Rating => (marginPct <= TARGET_MARGIN_PCT ? 'HIGH' : marginPct <= ACCEPTABLE_MARGIN_PCT ? 'OK' : 'LOW');

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Individually weighed fish. */
export function summarizeWeights(weights: number[], finitePopulation?: number): WeighSummary | null {
  const w = weights.filter(x => Number.isFinite(x) && x > 0);
  const n = w.length;
  if (n < 2) return null;
  const mean = w.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(w.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  let se = sd / Math.sqrt(n);
  // Finite population correction: weighing a big share of a small population is more precise.
  if (finitePopulation && finitePopulation > n) se *= Math.sqrt((finitePopulation - n) / (finitePopulation - 1));
  const marginG = tCritical95(n - 1) * se;
  const marginPct = mean > 0 ? (marginG / mean) * 100 : 0;
  const med = median(w);
  const mad = median(w.map(x => Math.abs(x - med)));
  // 1.4826 x MAD estimates the SD without being pulled by the very outlier we are looking for.
  const outliers = mad > 0 ? w.map((x, i) => (Math.abs(0.6745 * (x - med)) / mad > 3.5 ? i : -1)).filter(i => i >= 0) : [];
  const cv = mean > 0 ? sd / mean : 0;
  const needed = Math.ceil(((1.96 * cv) / (TARGET_MARGIN_PCT / 100)) ** 2);
  return {
    n, meanG: mean, medianG: med, sdG: sd, cvPct: cv * 100, marginG, marginPct, rating: rate(marginPct),
    moreFishFor5Pct: marginPct <= TARGET_MARGIN_PCT ? 0 : Math.max(needed - n, 0), outliers,
  };
}

/**
 * Bulk weighing: several counted scoops, each weighed together. Pooled mean = total weight / total fish.
 * With two or more scoops the spread between scoop means gives a real precision estimate.
 */
export function summarizeBulk(samples: { count: number; totalG: number }[]): WeighSummary | null {
  const s = samples.filter(x => x.count > 0 && x.totalG > 0);
  if (s.length === 0) return null;
  const fish = s.reduce((a, x) => a + x.count, 0);
  const mean = s.reduce((a, x) => a + x.totalG, 0) / fish;
  const means = s.map(x => x.totalG / x.count);
  const base = { n: fish, meanG: mean, medianG: mean, outliers: [] as number[] };
  if (s.length === 1) return { ...base, sdG: 0, cvPct: 0, marginG: 0, marginPct: 0, rating: 'LOW', moreFishFor5Pct: Math.max(RECOMMENDED_SAMPLE - fish, 0) };
  const k = s.length;
  const mm = means.reduce((a, b) => a + b, 0) / k;
  const sdMeans = Math.sqrt(means.reduce((a, b) => a + (b - mm) ** 2, 0) / (k - 1));
  const marginG = tCritical95(k - 1) * (sdMeans / Math.sqrt(k));
  const marginPct = mean > 0 ? (marginG / mean) * 100 : 0;
  // Spread of single fish implied by the scoop means (each mean averages count fish).
  const avgCount = fish / k;
  const sdG = sdMeans * Math.sqrt(avgCount);
  return {
    ...base, sdG, cvPct: mean > 0 ? (sdG / mean) * 100 : 0, marginG, marginPct, rating: rate(marginPct),
    moreFishFor5Pct: 0,
    // Outlier scoops are listed by index.
    outliers: (() => { const med = median(means); const mad = median(means.map(x => Math.abs(x - med))); return mad > 0 ? means.map((x, i) => (Math.abs(0.6745 * (x - med)) / mad > 3.5 ? i : -1)).filter(i => i >= 0) : []; })(),
  };
}

export interface PlausibilityInput {
  meanG: number;
  /** Previous measured mean and the number of days since it, if any. */
  last?: { meanG: number; days: number; deathsToDate: number };
  deathsToDate: number;
  stage: string;
}

/** Fastest believable specific growth rate, %/day. Nursery fry can grow very fast; grow-out cannot. */
export function maxPlausibleSgr(stage: string): number { return stage === 'NURSERY' ? 12 : 6; }

export function plausibilityWarnings(i: PlausibilityInput): string[] {
  const out: string[] = [];
  if (i.last && i.last.days > 0 && i.last.meanG > 0) {
    const ratio = i.meanG / i.last.meanG;
    if (ratio < 0.9) out.push(`Mean ${i.meanG.toFixed(1)} g is ${Math.round((1 - ratio) * 100)}% below the last weigh-in (${i.last.meanG.toFixed(1)} g).`);
    const sgr = (100 * Math.log(ratio)) / i.last.days;
    if (sgr > maxPlausibleSgr(i.stage)) out.push(`Growth of ${sgr.toFixed(1)}%/day since the last weigh-in is above ${maxPlausibleSgr(i.stage)}%/day.`);
    if (i.deathsToDate < i.last.deathsToDate) out.push(`Deaths to date (${i.deathsToDate}) is lower than at the last weigh-in (${i.last.deathsToDate}).`);
  }
  return out;
}

/** Uncertainty of an interval SGR (%/day) from the two weigh-ins' standard errors (delta method on ln W). */
export function sgrMarginPctPerDay(a: { meanG: number; seG: number }, b: { meanG: number; seG: number }, days: number, df = 30): number | null {
  if (!(days > 0) || !(a.meanG > 0) || !(b.meanG > 0)) return null;
  const v = (a.seG / a.meanG) ** 2 + (b.seG / b.meanG) ** 2;
  return (100 * tCritical95(df) * Math.sqrt(v)) / days;
}
