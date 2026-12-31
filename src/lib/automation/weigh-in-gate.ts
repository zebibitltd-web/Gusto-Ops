/**
 * Weigh-in schedule. A batch is weighed every `intervalDays` (nursery weekly, grow-out every two weeks).
 * Logging is never refused: the weigh-in is chased instead. Late by 1 to 4 days the batch is OVERDUE (banner, Manager alert);
 * from 5 days late it is STALE (red, Owner-level alert). While late, rations rest on an estimated weight that stops growing
 * at the weigh-in due day (see batch-state.service), so the ration cannot keep climbing on old data.
 */
export const WEIGH_INTERVAL_DAYS: Record<string, number> = { NURSERY: 7, GROW_OUT: 14 };
/** From this many days late the weigh-in is STALE. */
export const WEIGH_STALE_DAYS = 5;
/** The "due soon" banner starts this many days before the due day. */
export const WEIGH_WARN_DAYS = 2;
/**
 * After a partial harvest the fish left are no longer the fish last weighed (the biggest were sold), so the remaining fish
 * are weighed within this many days of the harvest, unless the regular weigh-in falls sooner.
 */
export const POST_HARVEST_WEIGH_DAYS = 2;

export type WeighState = 'OK' | 'DUE_SOON' | 'DUE_TODAY' | 'OVERDUE' | 'STALE';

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
  if (daysToDue <= -WEIGH_STALE_DAYS) state = 'STALE';
  else if (daysToDue < 0) state = 'OVERDUE';
  else if (daysToDue === 0) state = 'DUE_TODAY';
  else if (daysToDue <= WEIGH_WARN_DAYS) state = 'DUE_SOON';
  else state = 'OK';
  return { state, dueDay, daysToDue, intervalDays, lastCheckDay: o.lastCheckDay, afterHarvest };
}

/** Batch day of a harvest date (stocking day = 1). */
export function harvestDayNumber(stockingDate: Date, harvestDate: Date): number {
  const d0 = Date.UTC(stockingDate.getUTCFullYear(), stockingDate.getUTCMonth(), stockingDate.getUTCDate());
  const d1 = Date.UTC(harvestDate.getUTCFullYear(), harvestDate.getUTCMonth(), harvestDate.getUTCDate());
  return Math.round((d1 - d0) / 86_400_000) + 1;
}

export function weighInMessage(s: WeighStatus): string {
  const late = -s.daysToDue;
  const lateText = `${late} day${late === 1 ? '' : 's'}`;
  if (s.afterHarvest && s.state !== 'OK') {
    const lead = 'Fish were harvested since the last weigh-in, so the fish left need weighing (the biggest were sold). ';
    if (s.state === 'STALE') return lead + `Overdue by ${lateText}. Weigh 20 of the remaining fish now. Rations are held until then.`;
    if (s.state === 'OVERDUE') return lead + `Overdue by ${lateText}. Weigh 20 of the remaining fish. Keep logging feed as usual.`;
    if (s.state === 'DUE_TODAY') return lead + 'Weigh 20 of the remaining fish today.';
    return lead + `Weigh 20 of the remaining fish within ${s.daysToDue} day${s.daysToDue === 1 ? '' : 's'}.`;
  }
  switch (s.state) {
    case 'STALE': return `Weigh-in overdue by ${lateText}. Weigh 20 fish now. Rations are held at the last estimate until you do. Keep logging feed as usual.`;
    case 'OVERDUE': return `Weigh-in overdue by ${lateText}. Weigh 20 fish. Keep logging feed as usual.`;
    case 'DUE_TODAY': return 'Weigh-in due today.';
    case 'DUE_SOON': return `Weigh-in due in ${s.daysToDue} day${s.daysToDue === 1 ? '' : 's'}.`;
    default: return `Next weigh-in on day ${s.dueDay}.`;
  }
}

export type WeighAlertAction = 'CREATE_WARNING' | 'CREATE_CRITICAL' | 'NONE' | 'CLEAR';

/**
 * What the daily job should do about a batch's weigh-in alerts.
 * `open` = severities of this batch's unacknowledged WEIGH_IN_OVERDUE alerts.
 * OVERDUE raises one Warning, STALE one Critical (even when the Warning is still open), never the same one twice;
 * a weigh-in back on schedule clears whatever is open.
 */
export function weighAlertAction(state: WeighState, open: ('WARNING' | 'CRITICAL' | 'INFO')[]): WeighAlertAction {
  if (state === 'OVERDUE') return open.length === 0 ? 'CREATE_WARNING' : 'NONE';
  if (state === 'STALE') return open.includes('CRITICAL') ? 'NONE' : 'CREATE_CRITICAL';
  return open.length > 0 ? 'CLEAR' : 'NONE';
}
