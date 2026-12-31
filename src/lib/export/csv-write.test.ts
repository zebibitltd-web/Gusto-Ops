import { describe, it, expect } from 'vitest';
import { csvCell, toCsv, parseRange, isExportKind } from './csv-write';
import { parseCsv } from '../csv';

describe('csvCell', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('a,b')).toBe('"a,b"'); expect(csvCell('say "hi"')).toBe('"say ""hi"""'); expect(csvCell('x\ny')).toBe('"x\ny"');
  });
  it('keeps formulas as text', () => {
    for (const t of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx']) expect(csvCell(t).replace(/^"/, '').startsWith("'")).toBe(true);
  });
  it('numbers, dates, booleans, empties', () => {
    expect(csvCell(1234.5)).toBe('1234.5'); expect(csvCell(0.1 + 0.2)).toBe('0.3'); expect(csvCell(NaN)).toBe('');
    expect(csvCell(new Date('2026-12-30T10:00:00Z'))).toBe('2026-12-30'); expect(csvCell(true)).toBe('Yes'); expect(csvCell(null)).toBe(''); expect(csvCell(undefined)).toBe('');
  });
  it('a negative number is a number, not a formula', () => { expect(csvCell(-500)).toBe('-500'); });
});

describe('toCsv', () => {
  it('has a BOM, CRLF and round-trips', () => {
    const out = toCsv(['Name', 'Note'], [['Mama, Put', 'a "b"'], ['x', '=HYPERLINK("http://e")']]);
    expect(out.startsWith('\uFEFF')).toBe(true); expect(out).toContain('\r\n');
    const rows = parseCsv(out);
    expect(rows[1]).toEqual(['Mama, Put', 'a "b"']);
    expect(rows[2][1].startsWith("'")).toBe(true);
  });
});

describe('parseRange', () => {
  const today = new Date('2026-12-31T10:00:00Z');
  it('defaults to this year to date', () => { const r = parseRange(null, null, today); expect(r).toMatchObject({ ok: true, fromKey: '2026-01-01', toKey: '2026-12-31' }); });
  it('includes the whole end day', () => { const r = parseRange('2026-12-01', '2026-12-31', today); expect(r.ok && r.to.toISOString()).toBe('2026-12-31T23:59:59.999Z'); });
  it('rejects bad, impossible, reversed and huge ranges', () => {
    expect(parseRange('12/01/2026', '2026-12-31', today).ok).toBe(false);
    expect(parseRange('2026-02-31', '2026-03-05', today).ok).toBe(false);
    expect(parseRange('2026-12-31', '2026-12-01', today).ok).toBe(false);
    expect(parseRange('2015-01-01', '2026-12-31', today).ok).toBe(false);
  });
  it('knows the kinds', () => { expect(isExportKind('sales')).toBe(true); expect(isExportKind('users')).toBe(false); });
});
