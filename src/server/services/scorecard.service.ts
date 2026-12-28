import { prisma } from '@/lib/prisma';
import { groupByOrigin, scoreBatch, withWeightAtAge, median, type OriginGroup, type ScoreInput, type ScoreRow } from '@/lib/automation/scorecard';

export const COMPARE_AGES = [30, 45, 60, 90, 120] as const;

export interface Scorecard {
  rows: ScoreRow[];
  origins: OriginGroup[];
  compareAge: number;
  /** Median weight at the compare age across rows that have one. Null with fewer than two such rows. */
  medianWeightAtAge: number | null;
}

export const SCORE_SELECT = {
  id: true, cohortCode: true, stage: true, status: true, parentBatchId: true, lotId: true, supplierName: true, hatchDate: true,
  purchasePricePerFish: true, stockingDate: true, fingerlingsStocked: true, avgStartWeightG: true, fishTransferredOut: true,
  pond: { select: { code: true, site: { select: { code: true } } } },
  transfersOut: { select: { fishCount: true, avgWeightG: true } },
  harvests: { select: { fishCount: true, harvestMortalityCount: true } },
  logs: { select: { date: true, deaths: true } },
  checks: { select: { dayNumber: true, meanWeightG: true, deathsToDate: true } },
  onboarding: { select: { actualDayNumber: true, actualMeanWeightG: true, actualSurvivors: true, priorDeaths: true } },
} as const;

type ScoreBatch = {
  id: string; cohortCode: string | null; stage: string; status: string; parentBatchId: string | null; lotId: string | null; supplierName: string | null;
  hatchDate: Date | null; purchasePricePerFish: number | null; stockingDate: Date; fingerlingsStocked: number; avgStartWeightG: number; fishTransferredOut: number;
  pond: { code: string; site: { code: string } };
  transfersOut: { fishCount: number; avgWeightG: number }[]; harvests: { fishCount: number; harvestMortalityCount: number }[];
  logs: { date: Date; deaths: number }[]; checks: { dayNumber: number; meanWeightG: number; deathsToDate: number }[];
  onboarding: { actualDayNumber: number; actualMeanWeightG: number; actualSurvivors: number; priorDeaths: number } | null;
};

/** One batch record (read with SCORE_SELECT) as plain scorecard input. */
export function scoreInputFromBatch(b: ScoreBatch): ScoreInput {
  return {
    id: b.id, label: b.cohortCode ?? b.id.slice(0, 8), pond: b.pond.code, site: b.pond.site.code, stage: b.stage, status: b.status,
    parentBatchId: b.parentBatchId, lotId: b.lotId, supplierName: b.supplierName, hatchDate: b.hatchDate, purchasePricePerFish: b.purchasePricePerFish,
    stockingDate: b.stockingDate, stocked: b.fingerlingsStocked, avgStartWeightG: b.avgStartWeightG, transferredOut: b.fishTransferredOut,
    transfersOut: b.transfersOut, harvestedFish: b.harvests.reduce((a, h) => a + h.fishCount, 0),
    harvestMortality: b.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0), logs: b.logs, checks: b.checks, onboarding: b.onboarding,
  };
}

/** Scorecard for every non-test batch the person can see. Read-only: nothing here writes or changes a record. */
export async function getScorecard(siteIds: string[], compareAge: number, asOf: Date = new Date()): Promise<Scorecard> {
  const batches = await prisma.batch.findMany({
    where: { isTest: false, pond: { siteId: { in: siteIds } } },
    select: SCORE_SELECT,
    orderBy: [{ stockingDate: 'asc' }],
  });

  const inputs: ScoreInput[] = batches.map(scoreInputFromBatch);

  const rows = withWeightAtAge(inputs.map(i => scoreBatch(i, asOf)), inputs, asOf, compareAge);
  const lots = new Map<string, { supplierName: string | null; hatchDate: Date | null; purchasePricePerFish: number | null }>();
  for (const b of batches) {
    if (b.lotId && !lots.has(b.lotId)) lots.set(b.lotId, { supplierName: b.supplierName, hatchDate: b.hatchDate, purchasePricePerFish: b.purchasePricePerFish });
  }
  const atAge = rows.filter(r => r.readyToJudge && r.weightAtAgeG !== null).map(r => r.weightAtAgeG as number);
  return { rows, origins: groupByOrigin(rows, lots), compareAge, medianWeightAtAge: atAge.length >= 2 ? median(atAge) : null };
}
