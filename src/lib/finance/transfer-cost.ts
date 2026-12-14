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

export function transferShare(basis: TransferBasis, fishMoved: number, fishAvailable: number):
  { ratio: number; recorded: number; estimated: number } {
  const ratio = fishAvailable > 0 ? Math.min(Math.max(fishMoved / fishAvailable, 0), 1) : 0;
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { ratio, recorded: r2(basis.recorded * ratio), estimated: r2(basis.estimated * ratio) };
}
