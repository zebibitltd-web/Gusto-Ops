import { describe, it, expect } from 'vitest';
import { parseYmd, toYmd, todayLagos, fmtDate, parseYm, fmtMonth, isOutOfRange, splitDateTime, joinDateTime } from './date-input';

describe('parseYmd / toYmd', () => {
  it('round-trips without shifting the day', () => {
    for (const s of ['2026-01-01', '2026-12-31', '2026-03-29', '2024-02-29']) expect(toYmd(parseYmd(s)!)).toBe(s);
  });
  it('rejects impossible dates and junk', () => {
    expect(parseYmd('2026-02-31')).toBeUndefined();
    expect(parseYmd('2026-13-01')).toBeUndefined();
    expect(parseYmd('12/12/2026')).toBeUndefined();
    expect(parseYmd('')).toBeUndefined();
    expect(parseYmd(null)).toBeUndefined();
  });
});

describe('todayLagos', () => {
  it('uses the Lagos calendar day, not UTC', () => {
    // 23:30 UTC on 14 Dec is already 00:30 on 15 Dec in Lagos (UTC+1).
    expect(todayLagos(new Date('2026-12-14T23:30:00Z'))).toBe('2026-12-15');
    expect(todayLagos(new Date('2026-12-15T12:00:00Z'))).toBe('2026-12-15');
  });
});

describe('formatting', () => {
  it('formats dates and months for display', () => {
    expect(fmtDate('2026-12-09')).toBe('9 Dec 2026');
    expect(fmtDate('nope')).toBe('');
    expect(fmtMonth('2026-12')).toBe('December 2026');
  });
  it('parses months strictly', () => {
    expect(parseYm('2026-07')).toEqual({ year: 2026, month: 7 });
    expect(parseYm('2026-00')).toBeUndefined();
    expect(parseYm('2026-13')).toBeUndefined();
  });
});

describe('range and date-time helpers', () => {
  it('compares plain strings safely', () => {
    expect(isOutOfRange('2026-12-16', undefined, '2026-12-15')).toBe(true);
    expect(isOutOfRange('2026-12-15', '2026-12-01', '2026-12-15')).toBe(false);
    expect(isOutOfRange('2026-11-30', '2026-12-01')).toBe(true);
  });
  it('splits and joins datetime-local strings', () => {
    expect(splitDateTime('2026-12-15T08:30')).toEqual({ date: '2026-12-15', time: '08:30' });
    expect(splitDateTime('')).toEqual({ date: '', time: '' });
    expect(joinDateTime('2026-12-15', '08:30')).toBe('2026-12-15T08:30');
    expect(joinDateTime('2026-12-15', '')).toBe('2026-12-15T00:00');
    expect(joinDateTime('', '08:30')).toBe('');
  });
});
