/** The weigh task a growth check completes: the one whose "Day N" title is nearest the day checked, within 4 days.
 *  Only one, so a check between two weekly nursery tasks does not tick off both. A tie goes to the earlier (more overdue) task. */
export function pickWeighTask<T extends { title: string }>(open: T[], dayNumber: number, window = 4): T | null {
  let best: { t: T; diff: number; day: number } | null = null;
  for (const t of open) {
    const m = /Day (\d+)/.exec(t.title);
    if (!m) continue;
    const day = Number(m[1]);
    const diff = Math.abs(day - dayNumber);
    if (diff > window) continue;
    if (!best || diff < best.diff || (diff === best.diff && day < best.day)) best = { t, diff, day };
  }
  return best ? best.t : null;
}
