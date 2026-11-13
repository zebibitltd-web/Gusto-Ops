import { prisma } from '@/lib/prisma';
import { daysBetween, todayUTC } from '@/lib/utils/date';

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
      logs: { select: { deaths: true } },
    },
  });
  if (!b) return null;

  const dayNumber = daysBetween(b.stockingDate, todayUTC()) + 1;

  if (b.checks[0]) {
    return {
      meanWeightG: b.checks[0].meanWeightG,
      survivors: Math.max(b.fingerlingsStocked - b.fishTransferredOut - b.checks[0].deathsToDate, 0),
      dayNumber,
      source: 'growth_check',
      hasBaseline: true,
      daysSinceBaseline: dayNumber - b.checks[0].dayNumber,
    };
  }
  if (b.onboarding) {
    return {
      meanWeightG: b.onboarding.actualMeanWeightG,
      survivors: Math.max(b.onboarding.actualSurvivors - b.fishTransferredOut, 0),
      dayNumber,
      source: 'onboarding',
      hasBaseline: true,
      daysSinceBaseline: dayNumber - b.onboarding.actualDayNumber,
    };
  }

  const priorDeaths = b.logs.reduce((a, l) => a + l.deaths, 0);
  return {
    meanWeightG: b.avgStartWeightG,
    survivors: Math.max(b.fingerlingsStocked - b.fishTransferredOut - priorDeaths, 0),
    dayNumber,
    source: 'start_weight',
    hasBaseline: false,
    daysSinceBaseline: dayNumber,
  };
}
