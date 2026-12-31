/**
 * Which scheduled runs should already have happened, and which are missing.
 * The morning job records `missed_am` at about 10:00 WAT and the evening job `missed_pm` at about 19:00 WAT
 * (Vercel may start a daily job anywhere in its hour, so a run is only "due" a couple of hours later).
 * A job that crashed releases its claim, so a crashed run shows up as missing too.
 */
export interface ExpectedRun { job: 'missed_am' | 'missed_pm'; dateKey: string; label: string }

const DUE_UTC_HOUR = { AM: 11, PM: 20 } as const; // after the 09:00 and 18:00 UTC schedules, plus 2 hours of slack

const wat = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);
const addDays = (key: string, n: number) => new Date(Date.parse(`${key}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Runs that should have happened by `now`, for today and yesterday (Lagos dates). */
export function expectedRuns(now: Date): ExpectedRun[] {
  const today = wat(now);
  const utcHour = now.getUTCHours() + now.getUTCMinutes() / 60;
  const list: ExpectedRun[] = [
    { job: 'missed_am', dateKey: `${addDays(today, -1)}:AM`, label: `morning check of ${addDays(today, -1)}` },
    { job: 'missed_pm', dateKey: `${addDays(today, -1)}:PM`, label: `evening check of ${addDays(today, -1)}` },
  ];
  if (utcHour >= DUE_UTC_HOUR.AM) list.push({ job: 'missed_am', dateKey: `${today}:AM`, label: `morning check of ${today}` });
  if (utcHour >= DUE_UTC_HOUR.PM) list.push({ job: 'missed_pm', dateKey: `${today}:PM`, label: `evening check of ${today}` });
  return list;
}

export function missingRuns(now: Date, done: { job: string; dateKey: string }[]): ExpectedRun[] {
  const have = new Set(done.map(d => `${d.job}|${d.dateKey}`));
  return expectedRuns(now).filter(r => !have.has(`${r.job}|${r.dateKey}`));
}

export function cronAlertMessage(missing: ExpectedRun[]): string {
  const what = missing.map(m => m.label).join(', ');
  return `Scheduled job did not run: ${what}. Overdue-invoice and missed-log alerts may be late. If this repeats, check the cron jobs in Vercel.`;
}
