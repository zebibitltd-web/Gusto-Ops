/** Age of a hatchery lot. Hatch date is the farm's only record of how old bought-in fish are. */
const DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

/** Whole days from hatching to `onDate`; null when the hatch date is unknown or after that date. */
export function lotAgeDays(hatchDate: Date | null | undefined, onDate: Date): number | null {
  if (!hatchDate) return null;
  const n = Math.round((utcDay(onDate) - utcDay(hatchDate)) / DAY);
  return n >= 0 ? n : null;
}

export interface LotInfo { lotId: string | null; hatchDate: Date | null; supplierName: string | null; purchasePricePerFish: number | null }

/** Fields a transfer hands on to the batch it creates, so a fish's age and origin follow it. */
export function inheritLot(src: Partial<LotInfo>): LotInfo {
  return { lotId: src.lotId ?? null, hatchDate: src.hatchDate ?? null, supplierName: src.supplierName ?? null, purchasePricePerFish: src.purchasePricePerFish ?? null };
}
