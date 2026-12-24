import { prisma } from '@/lib/prisma';
import { daysBetween, todayFarm } from '@/lib/utils/date';
import { computeSurvivors, dateOfBatchDay, deathsAfter, onboardingLoss } from './survivors';

export interface Baseline {
  meanWeightG: number;
  survivors: number;
  dayNumber: number;
  source: 'growth_check' | 'onboarding' | 'start_weight';
  hasBaseline: boolean;
  daysSinceBaseline: number;
}

export async function getBatchBaseline(batchId: string): Promise<Baseline | null> {
  const b = await prisma.batch.findUnique({
    where: { id: batchId },
    include: {
      checks: { orderBy: { dayNumber: 'desc' }, take: 1 },
      onboarding: true,
      logs: { select: { deaths: true, date: true } },
      harvests: { select: { fishCount: true, harvestMortalityCount: true } },
    },
  });
  if (!b) return null;

  const dayNumber = daysBetween(b.stockingDate, todayFarm()) + 1;
  const harvestedFish = b.harvests.reduce((a, h) => a + h.fishCount, 0);
  const harvestMortality = b.harvests.reduce((a, h) => a + h.harvestMortalityCount, 0);

  if (b.checks[0]) {
    return {
      meanWeightG: b.checks[0].meanWeightG,
      // Deaths logged AFTER the check are not in deathsToDate, so add them here.
      survivors: computeSurvivors({
        stocked: b.fingerlingsStocked, transferredOut: b.fishTransferredOut,
        // Never below what onboarding established (4,500 counted of 5,000 stocked is 500 lost, whatever "prior deaths" says).
        deathsRecorded: Math.max(
          b.checks[0].deathsToDate,
          b.onboarding && b.checks[0].dayNumber >= b.onboarding.actualDayNumber ? onboardingLoss(b.fingerlingsStocked, b.onboarding) : 0,
        ),
        deathsSinceBaseline: deathsAfter(b.logs, dateOfBatchDay(b.stockingDate, b.checks[0].dayNumber)),
        harvestedFish, harvestMortality,
      }),
      dayNumber,
      source: 'growth_check',
      hasBaseline: true,
      daysSinceBaseline: dayNumber - b.checks[0].dayNumber,
    };
  }
  if (b.onboarding) {
    return {
      meanWeightG: b.onboarding.actualMeanWeightG,
      survivors: computeSurvivors({
        stocked: b.onboarding.actualSurvivors, transferredOut: b.fishTransferredOut,
        deathsRecorded: 0,
        deathsSinceBaseline: deathsAfter(b.logs, dateOfBatchDay(b.stockingDate, b.onboarding.actualDayNumber)),
        harvestedFish, harvestMortality,
      }),
      dayNumber,
      source: 'onboarding',
      hasBaseline: true,
      daysSinceBaseline: dayNumber - b.onboarding.actualDayNumber,
    };
  }

  const priorDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  return {
    meanWeightG: b.avgStartWeightG,
    survivors: computeSurvivors({
      stocked: b.fingerlingsStocked, transferredOut: b.fishTransferredOut,
      deathsRecorded: priorDeaths, harvestedFish, harvestMortality,
    }),
    dayNumber,
    source: 'start_weight',
    hasBaseline: false,
    daysSinceBaseline: dayNumber,
  };
}
