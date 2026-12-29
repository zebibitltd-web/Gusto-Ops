/**
 * Which open weigh tasks a growth check settles.
 *
 * A weigh task means "get a current weight". A weigh-in on day D therefore settles every open task due on or before day D:
 * - due within `window` days of the check: completed (the weigh was done, close to on time);
 * - due longer ago than that: superseded (the weigh was late, so it is closed with a note, not counted as done on time).
 * Tasks due after day D are left alone, except that when nothing is due yet the nearest one within `window` days ahead is
 * completed, so an early weigh-in still ticks off the next task. Only that one: a check between two weekly nursery tasks never ticks off both.
 */
export interface WeighTaskSettlement<T> { completed: T[]; superseded: T[] }

export function settleWeighTasks<T extends { title: string }>(open: T[], dayNumber: number, window = 4): WeighTaskSettlement<T> {
  const dated = open.flatMap(t => {
    const m = /Day (\d+)/.exec(t.title);
    return m ? [{ t, day: Number(m[1]) }] : [];
  });
  const due = dated.filter(x => x.day <= dayNumber);
  if (due.length > 0) {
    return {
      completed: due.filter(x => dayNumber - x.day <= window).map(x => x.t),
      superseded: due.filter(x => dayNumber - x.day > window).map(x => x.t),
    };
  }
  let next: { t: T; diff: number } | null = null;
  for (const x of dated) {
    const diff = x.day - dayNumber;
    if (diff <= window && (!next || diff < next.diff)) next = { t: x.t, diff };
  }
  return { completed: next ? [next.t] : [], superseded: [] };
}

/** True when a recorded weigh-in covers the task due on `taskDay`: it was done on or after the due day, or up to `window` days early. */
export function weighInCoversTask(checkDays: number[], taskDay: number, window = 4): boolean {
  return checkDays.some(d => d >= taskDay - window);
}
