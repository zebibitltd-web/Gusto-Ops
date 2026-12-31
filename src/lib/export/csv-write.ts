/** CSV writer for the accountant exports: RFC 4180 quoting, Excel-friendly BOM, and a guard against spreadsheet formula injection. */
export type Cell = string | number | boolean | null | undefined | Date;

export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round((v + Number.EPSILON) * 100) / 100) : '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  let t = String(v);
  // Text that starts like a formula would be run by Excel/Sheets: keep it text.
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function toCsv(headers: string[], rows: Cell[][]): string {
  const lines = [headers.map(csvCell).join(','), ...rows.map(r => r.map(csvCell).join(','))];
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export const EXPORT_KINDS = ['sales', 'payments', 'expenses', 'vendor-receipts', 'receivables'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const isExportKind = (k: string): k is ExportKind => (EXPORT_KINDS as readonly string[]).includes(k);

/** Validate a yyyy-mm-dd range (inclusive). Defaults to the current calendar year to date. Max 5 years. */
export function parseRange(from: string | null, to: string | null, today = new Date()): { ok: true; from: Date; to: Date; fromKey: string; toKey: string } | { ok: false; message: string } {
  const key = (d: Date) => d.toISOString().slice(0, 10);
  const t = new Date(today.getTime() + 3_600_000);
  const toKey = to ?? key(t);
  const fromKey = from ?? `${toKey.slice(0, 4)}-01-01`;
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(fromKey) || !re.test(toKey)) return { ok: false, message: 'Use dates like 2026-01-31.' };
  const f = new Date(`${fromKey}T00:00:00.000Z`), e = new Date(`${toKey}T23:59:59.999Z`);
  // JavaScript rolls 31 February into March, so the date must read back the same.
  if (Number.isNaN(f.getTime()) || Number.isNaN(e.getTime()) || key(f) !== fromKey || key(e) !== toKey) return { ok: false, message: 'That date does not exist.' };
  if (f > e) return { ok: false, message: 'The start date is after the end date.' };
  if (e.getTime() - f.getTime() > 5 * 366 * 86_400_000) return { ok: false, message: 'Choose a range of 5 years or less.' };
  return { ok: true, from: f, to: e, fromKey, toKey };
}
