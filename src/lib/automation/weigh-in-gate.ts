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

export type WeighState = 'OK' | 'DUE_SOON' | 'DUE_TODAY' | 'OVERDUE' | 'BLOCKED';

export interface WeighStatus {
  state: WeighState;
  /** Batch day on which the next weigh-in is due. */
  dueDay: number;
  /** Positive = days until due, 0 = due today, negative = days overdue. */
  daysToDue: number;
  intervalDays: number;
  lastCheckDay: number | null;
  /** True when new feed logs for this batch are refused (unless overridden). */
  blocksFeedLog: boolean;
}

export function weighInterval(stage: string): number {
  return WEIGH_INTERVAL_DAYS[stage] ?? WEIGH_INTERVAL_DAYS.GROW_OUT;
}

/** `dayNumber` = batch day the status is judged on (stocking day = 1); `lastCheckDay` = day of the latest growth check. */
export function weighInStatus(o: { stage: string; dayNumber: number; lastCheckDay: number | null }): WeighStatus {
  const intervalDays = weighInterval(o.stage);
  const dueDay = (o.lastCheckDay ?? 0) + intervalDays;
  const daysToDue = dueDay - o.dayNumber;
  let state: WeighState;
  if (daysToDue < -(WEIGH_GRACE_DAYS - 1)) state = 'BLOCKED';
  else if (daysToDue < 0) state = 'OVERDUE';
  else if (daysToDue === 0) state = 'DUE_TODAY';
  else if (daysToDue <= WEIGH_WARN_DAYS) state = 'DUE_SOON';
  else state = 'OK';
  return { state, dueDay, daysToDue, intervalDays, lastCheckDay: o.lastCheckDay, blocksFeedLog: state === 'BLOCKED' };
}

export function weighInMessage(s: WeighStatus): string {
  switch (s.state) {
    case 'BLOCKED': return `Weigh-in overdue by ${-s.daysToDue} days. Record a growth check, or ask a Manager or Owner to override for today.`;
    case 'OVERDUE': return `Weigh-in overdue by ${-s.daysToDue} day${s.daysToDue === -1 ? '' : 's'}. Feed logging stops after ${WEIGH_GRACE_DAYS} days.`;
    case 'DUE_TODAY': return 'Weigh-in due today.';
    case 'DUE_SOON': return `Weigh-in due in ${s.daysToDue} day${s.daysToDue === 1 ? '' : 's'}.`;
    default: return `Next weigh-in on day ${s.dueDay}.`;
  }
}
