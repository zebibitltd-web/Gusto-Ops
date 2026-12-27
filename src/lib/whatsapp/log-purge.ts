/** Rules for clearing the WhatsApp message log. Messages still waiting to send are never cleared. */
export const MIN_KEEP_DAYS = 30;
export const DEFAULT_KEEP_DAYS = 90;
/** Only messages in these end states can be cleared. QUEUED means "still to be sent". */
export const PURGEABLE_STATUSES = ['SENT', 'DELIVERED', 'READ', 'FAILED'] as const;

/** Cut-off date: messages created before it may be cleared. Throws below the minimum so a typo cannot wipe the recent log. */
export function purgeCutoff(keepDays: number, now: Date = new Date()): Date {
  if (!Number.isFinite(keepDays) || !Number.isInteger(keepDays)) throw new Error('Enter a whole number of days');
  if (keepDays < MIN_KEEP_DAYS) throw new Error(`Keep at least ${MIN_KEEP_DAYS} days of messages`);
  return new Date(now.getTime() - keepDays * 86_400_000);
}
