/**
 * Sanity check on deaths entered in a daily log, against the fish believed to be in the pond.
 * A typing slip (500 instead of 5) otherwise silently removes fish from every later ration and projection.
 */
export interface DeathsCheck { level: 'OK' | 'CONFIRM' | 'BLOCK'; message: string | null }

/** Share of the pond lost in one log above which the person must confirm. */
export const DEATHS_CONFIRM_PCT = 0.05;

export function checkDeaths(deaths: number, survivorsBefore: number, previousDeathsInLog = 0): DeathsCheck {
  const added = Math.max(deaths - previousDeathsInLog, 0);
  const fmt = (n: number) => n.toLocaleString('en-US');
  if (survivorsBefore > 0 && added > survivorsBefore) {
    return { level: 'BLOCK', message: `${fmt(deaths)} deaths is more than the ${fmt(survivorsBefore)} fish recorded in the pond. Check the number.` };
  }
  if (survivorsBefore <= 0 && added > 0) {
    return { level: 'CONFIRM', message: 'No fish are recorded in this pond, so these deaths cannot be placed. Check the counts first.' };
  }
  if (survivorsBefore > 0 && added >= Math.max(10, survivorsBefore * DEATHS_CONFIRM_PCT)) {
    return { level: 'CONFIRM', message: `${fmt(deaths)} deaths is ${Math.round((added / survivorsBefore) * 100)}% of the ${fmt(survivorsBefore)} fish in the pond. Confirm it is correct.` };
  }
  return { level: 'OK', message: null };
}
