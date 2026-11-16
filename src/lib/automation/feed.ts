export interface Phase {
  phase: number; startDay: number; endDay: number;
  startWeightG: number; endWeightG: number;
  pelletMm: number; startKg: number; endKg: number; feedPctBody: number;
}

export const DEFAULT_PHASES: Phase[] = [
  { phase: 1, startDay: 1, endDay: 15, startWeightG: 60, endWeightG: 100, pelletMm: 3, startKg: 2.5, endKg: 3.5, feedPctBody: 4.0 },
  { phase: 2, startDay: 16, endDay: 50, startWeightG: 100, endWeightG: 250, pelletMm: 4, startKg: 3.5, endKg: 6.3, feedPctBody: 3.0 },
  { phase: 3, startDay: 51, endDay: 87, startWeightG: 250, endWeightG: 500, pelletMm: 6, startKg: 6.4, endKg: 9.8, feedPctBody: 2.3 },
  { phase: 4, startDay: 88, endDay: 133, startWeightG: 500, endWeightG: 960, pelletMm: 9, startKg: 9.9, endKg: 14.7, feedPctBody: 1.8 },
];

export function phaseForDay(day: number): Phase {
  return DEFAULT_PHASES.find(p => day >= p.startDay && day <= p.endDay) ?? DEFAULT_PHASES[DEFAULT_PHASES.length - 1];
}

// NEW: Centralized target weight logic
export function targetWeightForDay(day: number): number {
  const p = phaseForDay(day);
  const t = Math.max(0, Math.min(1, (day - p.startDay) / Math.max(p.endDay - p.startDay, 1)));
  return Math.round((p.startWeightG + t * (p.endWeightG - p.startWeightG)) * 10) / 10;
}

export function plannedFeedForDay(day: number) {
  const p = phaseForDay(day);
  const t = (day - p.startDay) / Math.max(p.endDay - p.startDay, 1);
  const total = p.startKg + t * (p.endKg - p.startKg);
  return { phase: p.phase, pelletMm: p.pelletMm, amKg: r2(total * 0.4), pmKg: r2(total * 0.6), totalKg: r2(total) };
}

export function recommendedFeedKg(o: { survivors: number; meanWeightG: number; day: number }) {
  const p = phaseForDay(o.day);
  const bodyKg = (o.survivors * o.meanWeightG) / 1000;
  const fromBody = bodyKg * (p.feedPctBody / 100);
  const ceiling = plannedFeedForDay(o.day).totalKg;
  return { kg: r2(Math.min(fromBody, ceiling)), capped: fromBody > ceiling };
}

const r2 = (n: number) => Math.round(n * 100) / 100;
