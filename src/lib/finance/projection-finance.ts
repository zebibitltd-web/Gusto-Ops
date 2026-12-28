/**
 * Projected money for a batch that may already have had partial harvests.
 * Cost so far covers the whole batch, so revenue and kilograms must too: what has been sold already counts,
 * and cost per kg is spread over fish already harvested plus fish still to harvest.
 */
export interface ProjectionFinanceInput {
  totalCostSoFar: number;
  /** Feed still needed to reach the target weight, times the price per kg of feed. */
  remainingFeedCost: number;
  /** Sales already recorded for this batch (including revenue brought in at onboarding). */
  revenueSoFar: number;
  /** Live weight already harvested. */
  harvestedKg: number;
  /** Projected weight still to harvest from the fish that remain. */
  remainingBiomassKg: number;
  /** Price per kg used for the fish still to sell (from the latest sale), or null if there has been no sale. */
  pricePerKg: number | null;
}

export interface ProjectionFinanceResult {
  projectedTotalCost: number;
  totalKg: number;
  projectedCostPerKg: number;
  revenueSoFar: number;
  remainingRevenue: number | null;
  projectedRevenue: number | null;
  projectedProfit: number | null;
  harvestedKg: number;
}

export function projectFinance(i: ProjectionFinanceInput): ProjectionFinanceResult {
  const projectedTotalCost = i.totalCostSoFar + i.remainingFeedCost;
  const totalKg = i.harvestedKg + i.remainingBiomassKg;
  const remainingRevenue = i.pricePerKg != null ? i.remainingBiomassKg * i.pricePerKg : null;
  // With no price for the fish left, revenue is only known once something has been sold.
  const projectedRevenue = remainingRevenue != null ? i.revenueSoFar + remainingRevenue : (i.revenueSoFar > 0 ? i.revenueSoFar : null);
  return {
    projectedTotalCost,
    totalKg,
    projectedCostPerKg: totalKg > 0 ? Math.round(projectedTotalCost / totalKg) : 0,
    revenueSoFar: i.revenueSoFar,
    remainingRevenue,
    projectedRevenue,
    projectedProfit: projectedRevenue != null ? Math.round(projectedRevenue - projectedTotalCost) : null,
    harvestedKg: i.harvestedKg,
  };
}
