/**
 * Reporting periods for analytics. All dates are plain 'YYYY-MM-DD' strings in the farm's (Lagos) calendar;
 * windows are half-open [from, toExclusive) in UTC midnights, matching how dates are stored (YYYY-MM-DD at UTC).
 */
export type Preset = 'this-month' | 'last-month' | 'ytd' | 'all' | 'custom';
export const PRESETS: { key: Preset; label: string }[] = [
  { key: 'this-month', label: 'This month' },
  { key: 'last-month', label: 'Last month' },
  { key: 'ytd', label: 'Year to date' },
  { key: 'all', label: 'All time' },
  { key: 'custom', label: 'Custom' },
];

export interface Window { from: Date; toExclusive: Date }
export interface Period {
  preset: Preset;
  /** Inclusive first and last day, YYYY-MM-DD. */
  from: string;
  to: string;
  label: string;
  window: Window;
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const utc = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const validYmd = (s: unknown): s is string => typeof s === 'string' && YMD.test(s) && ymd(utc(s)) === s;
const monthName = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const fmtShort = (s: string) => utc(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Pick the period from the page's query string. Unknown or broken input falls back to year to date. */
export function resolvePeriod(q: { range?: string; from?: string; to?: string }, today: string, earliest?: string): Period {
  const t = utc(today);
  const y = t.getUTCFullYear(), m = t.getUTCMonth();
  const make = (preset: Preset, from: string, to: string, label: string): Period =>
    ({ preset, from, to, label, window: { from: utc(from), toExclusive: addDays(utc(to), 1) } });

  switch (q.range) {
    case 'this-month':
      return make('this-month', ymd(new Date(Date.UTC(y, m, 1))), today, monthName(t));
    case 'last-month': {
      const first = new Date(Date.UTC(y, m - 1, 1));
      return make('last-month', ymd(first), ymd(new Date(Date.UTC(y, m, 0))), monthName(first));
    }
    case 'all': {
      const from = validYmd(earliest) && earliest <= today ? earliest : today;
      return make('all', from, today, 'All time');
    }
    case 'custom':
      if (validYmd(q.from) && validYmd(q.to)) {
        const [a, b] = q.from <= q.to ? [q.from, q.to] : [q.to, q.from];
        return make('custom', a, b, `${fmtShort(a)} to ${fmtShort(b)}`);
      }
    // falls through to year to date when the custom dates are missing or invalid
    default:
      return make('ytd', `${y}-01-01`, today, `${y} year to date`);
  }
}

export function inWindow(d: Date | null | undefined, w: Window): boolean {
  return !!d && d.getTime() >= w.from.getTime() && d.getTime() < w.toExclusive.getTime();
}

export interface Bucket { label: string; window: Window }

/** Chart buckets: weekly for periods up to about two months, otherwise calendar months (last 18 at most). */
export function buildBuckets(p: Period): Bucket[] {
  const spanDays = Math.round((p.window.toExclusive.getTime() - p.window.from.getTime()) / 86_400_000);
  const out: Bucket[] = [];
  if (spanDays <= 62) {
    for (let s = p.window.from; s < p.window.toExclusive; s = addDays(s, 7)) {
      const e = new Date(Math.min(addDays(s, 7).getTime(), p.window.toExclusive.getTime()));
      out.push({ label: s.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), window: { from: s, toExclusive: e } });
    }
    return out;
  }
  let cur = new Date(Date.UTC(p.window.from.getUTCFullYear(), p.window.from.getUTCMonth(), 1));
  while (cur < p.window.toExclusive) {
    const next = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
    out.push({
      label: cur.toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
      window: { from: new Date(Math.max(cur.getTime(), p.window.from.getTime())), toExclusive: new Date(Math.min(next.getTime(), p.window.toExclusive.getTime())) },
    });
    cur = next;
  }
  return out.slice(-18);
}

/**
 * Share of a monthly bill ('YYYY-MM') that falls inside the window, by days.
 * Monthly rent and power are spread evenly over the month so weekly and partial-month views add up exactly.
 */
export function billShare(month: string, w: Window): number {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return 0;
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  const overlap = Math.min(end.getTime(), w.toExclusive.getTime()) - Math.max(start.getTime(), w.from.getTime());
  if (overlap <= 0) return 0;
  return overlap / (end.getTime() - start.getTime());
}
