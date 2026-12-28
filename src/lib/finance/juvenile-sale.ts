/**
 * Juveniles are sold by the fish, not by the kilogram. The sale line stores the count and the price per fish; the weight
 * (count x average weight) is kept alongside so harvest and stock totals still add up.
 */
import { round2 } from './money';

export const JUVENILE_GRADE = 'JUVENILE';
export const MAX_JUVENILE_COUNT = 1_000_000;
export const MAX_PRICE_PER_FISH = 100_000;
/** Juveniles are sold small. Above this the fish are not juveniles and should be sold by weight. */
export const MAX_JUVENILE_AVG_G = 500;

export interface JuvenileInput { fishCount: number; avgWeightG: number; pricePerFish: number }
export type JuvenilePlan =
  | { ok: true; fishCount: number; weightKg: number; pricePerFish: number; lineTotal: number; pricePerKgEquivalent: number }
  | { ok: false; message: string };

export function planJuvenileSale(i: JuvenileInput): JuvenilePlan {
  if (!Number.isInteger(i.fishCount) || i.fishCount < 1 || i.fishCount > MAX_JUVENILE_COUNT) return { ok: false, message: `Enter a whole number of fish from 1 to ${MAX_JUVENILE_COUNT.toLocaleString('en-US')}.` };
  if (!(i.avgWeightG > 0) || i.avgWeightG > MAX_JUVENILE_AVG_G) return { ok: false, message: `Enter the average weight of these fish in grams, up to ${MAX_JUVENILE_AVG_G} g. Larger fish are sold by weight.` };
  if (!(i.pricePerFish > 0) || i.pricePerFish > MAX_PRICE_PER_FISH) return { ok: false, message: `Enter a price per fish above zero and up to ₦${MAX_PRICE_PER_FISH.toLocaleString('en-US')}.` };
  const weightKg = Math.round(((i.fishCount * i.avgWeightG) / 1000) * 1000) / 1000;
  const lineTotal = round2(i.fishCount * i.pricePerFish);
  return { ok: true, fishCount: i.fishCount, weightKg, pricePerFish: i.pricePerFish, lineTotal, pricePerKgEquivalent: weightKg > 0 ? round2(lineTotal / weightKg) : 0 };
}

/** Naira per kg of a sale, or null when it is not a plain by-weight sale. A per-fish line has a price per fish, not per kg, so it must never feed a price-per-kg projection. */
export function pricePerKgOfSale(lines: { weightKg: number; unitPrice: number; lineTotal: number; priceBasis?: string | null }[]): number | null {
  if (!lines.length || lines.some(l => l.priceBasis === 'FISH')) return null;
  const kg = lines.reduce((a, l) => a + l.weightKg, 0);
  return kg > 0 ? lines.reduce((a, l) => a + l.lineTotal, 0) / kg : null;
}

/** The quantity and price columns of one invoice or sale line, in the unit it was sold in. */
export function describeLine(l: { weightKg: number; unitPrice: number; priceBasis?: string | null; fishCount?: number | null }): { qty: string; price: string } {
  const n = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (l.priceBasis === 'FISH' && l.fishCount) return { qty: `${l.fishCount.toLocaleString('en-US')} fish`, price: `₦${n(l.unitPrice)} per fish` };
  return { qty: `${n(l.weightKg)} kg`, price: `₦${n(l.unitPrice)} per kg` };
}
