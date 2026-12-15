/**
 * Date-picker helpers. Dates travel as plain strings: 'YYYY-MM-DD', 'YYYY-MM' or 'YYYY-MM-DDTHH:mm'
 * (the same formats the native inputs used), so no server code changes. All parsing is LOCAL-calendar
 * based, never via UTC, so a date can't shift by a day around midnight in Lagos.
 */
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const YM = /^(\d{4})-(\d{2})$/;

export function parseYmd(s: string | null | undefined): Date | undefined {
  const m = s ? YMD.exec(s) : null;
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  // Reject impossible dates like 2026-02-31 (JS would roll them over).
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d : undefined;
}

export function toYmd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Today's date in Lagos as YYYY-MM-DD (the server's UTC date is wrong for the first hour of each Lagos day). */
export function todayLagos(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function fmtDate(s: string | null | undefined): string {
  const d = parseYmd(s);
  return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

export function parseYm(s: string | null | undefined): { year: number; month: number } | undefined {
  const m = s ? YM.exec(s) : null;
  if (!m) return undefined;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : undefined;
}

export function fmtMonth(s: string | null | undefined): string {
  const p = parseYm(s);
  return p ? new Date(p.year, p.month - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
}

export function isOutOfRange(ymd: string, min?: string, max?: string): boolean {
  return (!!min && ymd < min) || (!!max && ymd > max);
}

export function splitDateTime(s: string | null | undefined): { date: string; time: string } {
  const [date = '', time = ''] = (s ?? '').split('T');
  return { date, time: time.slice(0, 5) };
}

export function joinDateTime(date: string, time: string): string {
  return date ? `${date}T${time || '00:00'}` : '';
}
