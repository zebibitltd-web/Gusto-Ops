/**
 * Recount: the farm counts the fish alive during a weigh-in and the app works out the deaths that were never logged.
 * A growth check carries "deaths to date"; from a count that is  (fish stocked, less moved and harvested) - (fish counted).
 */
export type RecountStatus = 'NONE' | 'MATCH' | 'FEWER' | 'MORE' | 'IMPOSSIBLE';

export interface RecountResult {
  status: RecountStatus;
  /** Deaths to date to record with the growth check, or null when no count was given. */
  deathsToDate: number | null;
  /** Counted minus the records' number alive (negative: fewer fish than the records say). */
  difference: number;
  message: string | null;
}

const fmt = (n: number) => n.toLocaleString('en-US');

export function recountDeaths(o: { fishAccountedFor: number; recordedAlive: number; counted: number | null }): RecountResult {
  if (o.counted == null || !Number.isFinite(o.counted) || o.counted < 0) return { status: 'NONE', deathsToDate: null, difference: 0, message: null };
  const counted = Math.floor(o.counted);
  const difference = counted - o.recordedAlive;
  if (counted > o.fishAccountedFor) {
    return {
      status: 'IMPOSSIBLE', deathsToDate: null, difference,
      message: `You counted ${fmt(counted)} but only ${fmt(o.fishAccountedFor)} fish were stocked, less those moved or harvested. Check the count, or ask a Manager or Owner to correct the stocked number.`,
    };
  }
  const deathsToDate = o.fishAccountedFor - counted;
  if (difference === 0) return { status: 'MATCH', deathsToDate, difference, message: `Count matches the records (${fmt(counted)} alive).` };
  if (difference < 0) {
    return { status: 'FEWER', deathsToDate, difference, message: `Records say ${fmt(o.recordedAlive)} alive, you counted ${fmt(counted)}. ${fmt(-difference)} fish were lost without being logged; deaths to date become ${fmt(deathsToDate)}.` };
  }
  return { status: 'MORE', deathsToDate, difference, message: `You counted ${fmt(counted)}, ${fmt(difference)} more than the records say (${fmt(o.recordedAlive)}). Earlier deaths may have been over-logged; deaths to date become ${fmt(deathsToDate)}.` };
}
