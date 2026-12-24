/**
 * Cost that travels with fish when part of a batch is moved to another pond.
 * Only fish-linked cost moves (fingerlings, feed, inputs, opening/transferred cost).
 * Location-bound cost (pond rent/power/diesel, pond expenses) and harvest costs stay where incurred;
 * the destination pond accrues its own utilities from the transfer date.
 */
import type { CostBreakdown } from './cost-breakdown';

export interface TransferBasis { recorded: number; estimated: number }

export function transferBasis(b: CostBreakdown): TransferBasis {
  let recorded = 0, estimated = 0;
  for (const l of b.lines) {
    if (l.key.startsWith('bill_') || l.key === 'pond_expenses' || l.key === 'harvest') continue;
    if (l.isEstimate) estimated += l.amount; else recorded += l.amount;
  }
  return { recorded: Math.max(recorded, 0), estimated: Math.max(estimated, 0) };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Cost moved for a given share (0..1) of the batch's fish-linked cost. */
export function transferShareByRatio(basis: TransferBasis, ratio: number): { ratio: number; recorded: number; estimated: number } {
  const r = Math.min(Math.max(Number.isFinite(ratio) ? ratio : 0, 0), 1);
  return { ratio: r, recorded: r2(basis.recorded * r), estimated: r2(basis.estimated * r) };
}

/** Share by fish count: moved / fish that have shared the cost so far. */
export function transferShare(basis: TransferBasis, fishMoved: number, fishSharingCost: number):
  { ratio: number; recorded: number; estimated: number } {
  return transferShareByRatio(basis, fishSharingCost > 0 ? fishMoved / fishSharingCost : 0);
}

export type CostSplit = 'COUNT' | 'BIOMASS';

export interface SplitInput {
  method: CostSplit;
  fishMoved: number; movedAvgWeightG: number;
  /** Fish alive in the source now, and their estimated mean weight. */
  fishAvailable: number; sourceWeightG: number;
  /** Fish and live weight already harvested from the source (harvest mortality included in the count). They shared
   *  the cost too and keep their part of it with the source, so they stay in the denominator. */
  harvestedFish: number; harvestedKg: number;
}

/**
 * Share of the source's fish-linked cost that travels with the moved fish.
 * COUNT: by number of fish (right for small nursery fish of similar size).
 * BIOMASS: by live weight, so moving the biggest fish carries a bigger share of the feed they ate.
 */
export function costSplitRatio(i: SplitInput): number {
  if (i.method === 'BIOMASS' && i.sourceWeightG > 0 && i.movedAvgWeightG > 0) {
    const movedKg = (i.fishMoved * i.movedAvgWeightG) / 1000;
    const total = (i.fishAvailable * i.sourceWeightG) / 1000 + i.harvestedKg;
    return total > 0 ? Math.min(movedKg / total, 1) : 0;
  }
  const total = i.fishAvailable + i.harvestedFish;
  return total > 0 ? Math.min(i.fishMoved / total, 1) : 0;
}
