/**
 * Single source of truth for "how many fish are in the pond right now".
 *
 * Fish leave a batch four ways: recorded deaths, harvest mortality, fish
 * harvested (sold), and fish transferred to another pond. Every consumer
 * (feed recommendation, mortality alerts, projection) must use this so the
 * numbers cannot drift apart.
 */
export interface SurvivorInput {
  stocked: number;
  transferredOut: number;
  /** Deaths already accounted for (e.g. growth check "deaths to date" or prior deaths). */
  deathsRecorded: number;
  /** Daily-log deaths logged AFTER the baseline above was captured. */
  deathsSinceBaseline?: number;
  /** Fish removed by harvest events (Σ fishCount). */
  harvestedFish?: number;
  /** Deaths during harvest (Σ harvestMortalityCount). */
  harvestMortality?: number;
}

export function computeSurvivors(i: SurvivorInput): number {
  const out =
    i.transferredOut +
    i.deathsRecorded +
    (i.deathsSinceBaseline ?? 0) +
    (i.harvestedFish ?? 0) +
    (i.harvestMortality ?? 0);
  return Math.max(i.stocked - out, 0);
}

/** UTC-midnight date of a given batch day number (day 1 = stocking date). */
export function dateOfBatchDay(stockingDate: Date, dayNumber: number): Date {
  return new Date(
    Date.UTC(stockingDate.getUTCFullYear(), stockingDate.getUTCMonth(), stockingDate.getUTCDate()) +
      (dayNumber - 1) * 86_400_000,
  );
}

/** Sum deaths from daily logs strictly after the baseline date. */
export function deathsAfter(logs: { date: Date; deaths: number }[], baselineDate: Date): number {
  return logs.reduce((a, l) => (l.date.getTime() > baselineDate.getTime() ? a + l.deaths : a), 0);
}

/**
 * Fish lost before a batch was onboarded: the larger of the prior deaths the person typed and what the headcount implies
 * (stocked minus the survivors they counted). The counted survivors are the more reliable figure, so a batch onboarded with
 * 4,500 of 5,000 fish is treated as 4,500 even when "prior deaths" was left blank.
 */
export function onboardingLoss(stocked: number, ob: { actualSurvivors: number; priorDeaths: number } | null | undefined): number {
  if (!ob) return 0;
  return Math.max(ob.priorDeaths ?? 0, Math.max(stocked - ob.actualSurvivors, 0));
}
