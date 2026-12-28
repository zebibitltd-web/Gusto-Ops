/**
 * Farm-level feeding and performance settings (operational flexibility on top of the FAO references).
 * Stored as JSON in the Config table under FEED_SETTINGS_KEY; every field is optional and clamped.
 */
import { parseScenarios } from './performance';

export const FEED_SETTINGS_KEY = 'feed.settings';

export interface FeedSettings {
  /** Share of the FAO satiation ration used as the operational daily target for GROW-OUT batches (0.3 to 1.2). */
  rationFactor: number;
  /** Same, for NURSERY batches. Starts equal to the grow-out value; set it apart once sampling shows the difference. */
  rationFactorNursery: number;
  /** Fed below this share of the target counts as reduced (and asks for a reason). */
  shortfallTolerance: number;
  /** Water temperature assumed when none has been logged recently. */
  defaultTempC: number;
  fcrTargetGrowout: number;
  fcrTargetNursery: number;
  /** FCR above target x this is shown as HIGH. */
  fcrAlertMultiplier: number;
  /** FCR scenarios shown in projections. */
  fcrScenarios: number[];
  targetWeightGrowoutG: number;
  targetWeightNurseryG: number;
  /** Grow-out pond mean weight (g) at which a sort and first partial harvest is advised. */
  sortTriggerWeightG: number;
  /** Days the nursery is expected to take to reach the graduation weight. */
  nurseryExpectedDays: number;
  /** What a supplier charges for one bought-in juvenile at the graduation weight (naira). The nursery's cost per fish is compared with it. */
  juvenilePriceBenchmark: number;
  /** A weight older than this many days is treated as stale and estimated forward. */
  staleWeightDays: number;
}

export const DEFAULT_FEED_SETTINGS: FeedSettings = {
  rationFactor: 0.75,
  rationFactorNursery: 0.75,
  shortfallTolerance: 0.75,
  defaultTempC: 28,
  fcrTargetGrowout: 1.3,
  fcrTargetNursery: 1.1,
  fcrAlertMultiplier: 1.25,
  fcrScenarios: [1.2, 1.4, 1.6],
  targetWeightGrowoutG: 960,
  targetWeightNurseryG: 60,
  sortTriggerWeightG: 300,
  nurseryExpectedDays: 60,
  juvenilePriceBenchmark: 300,
  staleWeightDays: 3,
};

const clamp = (n: unknown, lo: number, hi: number, d: number) => {
  const x = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(x) ? Math.min(Math.max(x, lo), hi) : d;
};

export function normalizeFeedSettings(raw: unknown): FeedSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_FEED_SETTINGS;
  const rationFactor = clamp(r.rationFactor, 0.3, 1.2, d.rationFactor);
  return {
    rationFactor,
    // Farms that saved settings before the nursery value existed keep feeding the nursery at their single ration factor.
    rationFactorNursery: clamp(r.rationFactorNursery, 0.3, 1.2, rationFactor),
    shortfallTolerance: clamp(r.shortfallTolerance, 0.3, 1, d.shortfallTolerance),
    defaultTempC: clamp(r.defaultTempC, 16, 34, d.defaultTempC),
    fcrTargetGrowout: clamp(r.fcrTargetGrowout, 0.8, 3, d.fcrTargetGrowout),
    fcrTargetNursery: clamp(r.fcrTargetNursery, 0.6, 3, d.fcrTargetNursery),
    fcrAlertMultiplier: clamp(r.fcrAlertMultiplier, 1.05, 2, d.fcrAlertMultiplier),
    fcrScenarios: parseScenarios(r.fcrScenarios as string | number[] | undefined, d.fcrScenarios),
    targetWeightGrowoutG: clamp(r.targetWeightGrowoutG, 100, 3000, d.targetWeightGrowoutG),
    targetWeightNurseryG: clamp(r.targetWeightNurseryG, 3, 100, d.targetWeightNurseryG),
    sortTriggerWeightG: clamp(r.sortTriggerWeightG, 100, 2000, d.sortTriggerWeightG),
    nurseryExpectedDays: clamp(r.nurseryExpectedDays, 14, 200, d.nurseryExpectedDays),
    juvenilePriceBenchmark: clamp(r.juvenilePriceBenchmark, 1, 10000, d.juvenilePriceBenchmark),
    staleWeightDays: clamp(r.staleWeightDays, 1, 21, d.staleWeightDays),
  };
}

export function fcrTargetFor(stage: string, s: FeedSettings): number {
  return stage === 'NURSERY' ? s.fcrTargetNursery : s.fcrTargetGrowout;
}

/** Ration factor in force: the batch's own override, else the farm value for its stage. */
export function rationFactorFor(stage: string, batchFactor: number | null | undefined, s: FeedSettings): number {
  if (batchFactor != null) return batchFactor;
  return stage === 'NURSERY' ? s.rationFactorNursery : s.rationFactor;
}
