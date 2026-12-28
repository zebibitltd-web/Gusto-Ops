/**
 * Feeding rations for African catfish (Clarias gariepinus), referenced to FAO.
 *
 * Source: FAO AFFRIS, "Recommended daily ration for North African catfish", Table 9 (Hogendoorn 1983;
 * Hecht, Uys & Britz 1988): ration as % of body weight per day, by water temperature and fish size.
 * These are SATIATION-level guidelines from controlled culture. The app multiplies them by a farm-set
 * "ration factor" (operational flexibility) to get the daily TARGET, and always shows the FAO reference.
 */
export const FAO_TEMPS = [16, 18, 20, 22, 24, 26, 28, 30, 32] as const;

/** Weight bands in grams (upper bounds). Fish above the last bound use the last band. */
export const FAO_BANDS = [
  { key: '1-10', fromG: 0, toG: 10 },
  { key: '10-25', fromG: 10, toG: 25 },
  { key: '25-50', fromG: 25, toG: 50 },
  { key: '50-100', fromG: 50, toG: 100 },
  { key: '100-300', fromG: 100, toG: 300 },
  { key: '300+', fromG: 300, toG: Infinity },
] as const;

// rows = FAO_TEMPS, columns = FAO_BANDS
const TABLE: number[][] = [
  [1.0, 0.6, 0.4, 0.3, 0.2, 0.2],      // 16 C
  [3.0, 1.6, 1.0, 0.8, 0.6, 0.5],      // 18
  [5.0, 3.0, 2.0, 1.5, 1.2, 1.0],      // 20
  [6.8, 4.5, 3.0, 2.4, 2.0, 1.7],      // 22
  [8.1, 6.0, 4.0, 3.0, 2.5, 2.2],      // 24
  [9.5, 6.6, 5.1, 3.6, 3.2, 2.8],      // 26
  [10.0, 7.0, 5.5, 4.0, 3.5, 3.1],     // 28
  [9.8, 6.8, 5.3, 3.7, 3.2, 2.9],      // 30
  [9.5, 6.5, 5.0, 3.5, 3.0, 2.8],      // 32
];

export function bandIndex(weightG: number): number {
  const w = Number.isFinite(weightG) && weightG > 0 ? weightG : 1;
  const i = FAO_BANDS.findIndex(b => w < b.toG);
  return i === -1 ? FAO_BANDS.length - 1 : i;
}

export function bandKey(weightG: number): string {
  return FAO_BANDS[bandIndex(weightG)].key;
}

/** FAO reference ration (% body weight/day). Temperature is interpolated linearly and clamped to 16-32 C. */
export function faoRationPct(weightG: number, tempC: number): number {
  const col = bandIndex(weightG);
  const t = Math.min(Math.max(Number.isFinite(tempC) ? tempC : 28, FAO_TEMPS[0]), FAO_TEMPS[FAO_TEMPS.length - 1]);
  const hi = FAO_TEMPS.findIndex(x => x >= t);
  if (hi <= 0) return TABLE[0][col];
  const lo = hi - 1;
  const f = (t - FAO_TEMPS[lo]) / (FAO_TEMPS[hi] - FAO_TEMPS[lo]);
  return TABLE[lo][col] + f * (TABLE[hi][col] - TABLE[lo][col]);
}

export interface Ration {
  /** FAO reference, % body weight/day. */
  referencePct: number;
  /** Operational target %, after the farm's ration factor. */
  targetPct: number;
  referenceDailyKg: number;
  targetDailyKg: number;
  band: string;
}

export function dailyRation(o: { biomassKg: number; weightG: number; tempC: number; factor: number }): Ration {
  const referencePct = faoRationPct(o.weightG, o.tempC);
  const targetPct = referencePct * o.factor;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    referencePct: r2(referencePct), targetPct: r2(targetPct),
    referenceDailyKg: r2(o.biomassKg * referencePct / 100),
    targetDailyKg: r2(o.biomassKg * targetPct / 100),
    band: bandKey(o.weightG),
  };
}

/**
 * Pellet size by fish weight (guide only: the feed product label is the authority).
 * Above 150 g the farm feeds Aqua G on the 6 mm pellet as its base; from 300 g a 9 mm pellet is recommended.
 */
export const PELLET_BASE_LARGE_MM = 6;
export const PELLET_RECOMMEND_FROM_G = 300;
export const PELLET_RECOMMENDED_LARGE_MM = 9;

export function typicalPelletMm(weightG: number): number {
  if (weightG <= 5) return 1;
  if (weightG <= 15) return 2;
  if (weightG <= 50) return 3;
  if (weightG <= 150) return 4;
  return PELLET_BASE_LARGE_MM;
}

/** The pellet the farm feeds as its base and the larger one advised at this weight (null while there is no advice). */
export function pelletAdvice(weightG: number): { baseMm: number; recommendedMm: number | null } {
  const baseMm = typicalPelletMm(weightG);
  return { baseMm, recommendedMm: weightG >= PELLET_RECOMMEND_FROM_G ? PELLET_RECOMMENDED_LARGE_MM : null };
}
