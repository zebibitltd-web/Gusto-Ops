/**
 * Weigh-in schedule and the feed-log gate.
 * A batch is weighed every `intervalDays` (nursery weekly, grow-out every two weeks). Two days after the
 * due day with no growth check, new feed logs for the batch are refused until a weigh-in is recorded or a
 * Manager/Owner overrides for that day (audited). Feeding itself is never blocked, only the record.
 */
export const WEIGH_INTERVAL_DAYS: Record<string, number> = { NURSERY: 7, GROW_OUT: 14 };
export const WEIGH_GRACE_DAYS = 2;
/** The "due soon" banner starts this many days before the due day. */
export const WEIGH_WARN_DAYS = 2;
/**
 * After a partial harvest the fish left are no longer the fish last weighed (the biggest were sold), so the remaining fish
 * are weighed within this many days of the harvest, unless the regular weigh-in falls sooner.
 */
export const POST_HARVEST_WEIGH_DAYS = 2;

export type WeighState = 'OK' | 'DUE_SOON' | 'DUE_TODAY' | 'OVERDUE' | 'BLOCKED';

export interface WeighStatus {
  state: WeighState;
  /** Batch day on which the next weigh-in is due. */
  dueDay: number;
  /** Positive = days until due, 0 = due today, negative = days overdue. */
  daysToDue: number;
  intervalDays: number;
  lastCheckDay: number | null;
  /** The due day was brought forward because fish were harvested after the last weigh-in. */
  afterHarvest: boolean;
  /** True when new feed logs for this batch are refused (unless overridden). */
  blocksFeedLog: boolean;
}

export function weighInterval(stage: string): number {
  return WEIGH_INTERVAL_DAYS[stage] ?? WEIGH_INTERVAL_DAYS.GROW_OUT;
}

/** `dayNumber` = batch day the status is judged on (stocking day = 1); `lastCheckDay` = day of the latest growth check. */
export function weighInStatus(o: { stage: string; dayNumber: number; lastCheckDay: number | null; partialHarvestDay?: number | null }): WeighStatus {
  const intervalDays = weighInterval(o.stage);
  const regularDue = (o.lastCheckDay ?? 0) + intervalDays;
  // A partial harvest after the last weigh-in asks for a fresh weigh-in of the fish left.
  const afterHarvest = o.partialHarvestDay != null && (o.lastCheckDay ?? 0) < o.partialHarvestDay
    && o.partialHarvestDay + POST_HARVEST_WEIGH_DAYS < regularDue;
  const dueDay = afterHarvest ? (o.partialHarvestDay as number) + POST_HARVEST_WEIGH_DAYS : regularDue;
  const daysToDue = dueDay - o.dayNumber;
  let state: WeighState;
  if (daysToDue < -(WEIGH_GRACE_DAYS - 1)) state = 'BLOCKED';
  else if (daysToDue < 0) state = 'OVERDUE';
  else if (daysToDue === 0) state = 'DUE_TODAY';
  else if (daysToDue <= WEIGH_WARN_DAYS) state = 'DUE_SOON';
  else state = 'OK';
  return { state, dueDay, daysToDue, intervalDays, lastCheckDay: o.lastCheckDay, afterHarvest, blocksFeedLog: state === 'BLOCKED' };
}

/** Batch day of a harvest date (stocking day = 1). */
export function harvestDayNumber(stockingDate: Date, harvestDate: Date): number {
  const d0 = Date.UTC(stockingDate.getUTCFullYear(), stockingDate.getUTCMonth(), stockingDate.getUTCDate());
  const d1 = Date.UTC(harvestDate.getUTCFullYear(), harvestDate.getUTCMonth(), harvestDate.getUTCDate());
  return Math.round((d1 - d0) / 86_400_000) + 1;
}

export function weighInMessage(s: WeighStatus): string {
  if (s.afterHarvest && s.state !== 'OK') {
    const lead = 'Fish were harvested since the last weigh-in, so the fish left need weighing (the biggest were sold). ';
    if (s.state === 'BLOCKED') return lead + `Overdue by ${-s.daysToDue} days. Record a growth check, or ask a Manager or Owner to override for today.`;
    if (s.state === 'OVERDUE') return lead + `Overdue by ${-s.daysToDue} day${s.daysToDue === -1 ? '' : 's'}. Feed logging stops after ${WEIGH_GRACE_DAYS} days.`;
    if (s.state === 'DUE_TODAY') return lead + 'Weigh 20 of the remaining fish today.';
    return lead + `Weigh 20 of the remaining fish within ${s.daysToDue} day${s.daysToDue === 1 ? '' : 's'}.`;
  }
  switch (s.state) {
    case 'BLOCKED': return `Weigh-in overdue by ${-s.daysToDue} days. Record a growth check, or ask a Manager or Owner to override for today.`;
    case 'OVERDUE': return `Weigh-in overdue by ${-s.daysToDue} day${s.daysToDue === -1 ? '' : 's'}. Feed logging stops after ${WEIGH_GRACE_DAYS} days.`;
    case 'DUE_TODAY': return 'Weigh-in due today.';
    case 'DUE_SOON': return `Weigh-in due in ${s.daysToDue} day${s.daysToDue === 1 ? '' : 's'}.`;
    default: return `Next weigh-in on day ${s.dueDay}.`;
  }
}
