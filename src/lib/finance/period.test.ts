import { describe, it, expect } from 'vitest';
import { resolvePeriod, buildBuckets, billShare, inWindow } from './period';

const today = '2026-12-23';

describe('resolvePeriod', () => {
  it('this month runs from the 1st to today', () => {
    const p = resolvePeriod({ range: 'this-month' }, today);
    expect([p.from, p.to]).toEqual(['2026-12-01', '2026-12-23']);
  });
  it('last month is the whole previous month', () => {
    const p = resolvePeriod({ range: 'last-month' }, today);
    expect([p.from, p.to]).toEqual(['2026-11-01', '2026-11-30']);
  });
  it('last month in January is December of the year before', () => {
    const p = resolvePeriod({ range: 'last-month' }, '2027-01-10');
    expect([p.from, p.to]).toEqual(['2026-12-01', '2026-12-31']);
  });
  it('year to date starts on 1 January and is the default', () => {
    expect(resolvePeriod({}, today).from).toBe('2026-01-01');
    expect(resolvePeriod({ range: 'nonsense' }, today).preset).toBe('ytd');
  });
  it('custom uses the dates, swapping them if reversed', () => {
    const p = resolvePeriod({ range: 'custom', from: '2026-11-20', to: '2026-10-05' }, today);
    expect([p.from, p.to]).toEqual(['2026-10-05', '2026-11-20']);
  });
  it('custom with bad dates falls back to year to date', () => {
    expect(resolvePeriod({ range: 'custom', from: '2026-02-31', to: 'x' }, today).preset).toBe('ytd');
  });
  it('all time starts at the earliest record', () => {
    expect(resolvePeriod({ range: 'all' }, today, '2026-03-04').from).toBe('2026-03-04');
  });
  it('the window includes the last day', () => {
    const p = resolvePeriod({ range: 'this-month' }, today);
    expect(inWindow(new Date('2026-12-23T12:00:00Z'), p.window)).toBe(true);
    expect(inWindow(new Date('2026-12-24T00:00:00Z'), p.window)).toBe(false);
  });
});

describe('buildBuckets', () => {
  it('this month is weekly', () => {
    const b = buildBuckets(resolvePeriod({ range: 'this-month' }, today));
    expect(b.length).toBe(4);
  });
  it('year to date is monthly and clipped to the period', () => {
    const b = buildBuckets(resolvePeriod({}, today));
    expect(b.length).toBe(12);
    expect(b[11].window.toExclusive.toISOString().slice(0, 10)).toBe('2026-12-24');
  });
  it('buckets tile the period with no gaps or overlaps', () => {
    const p = resolvePeriod({}, today);
    const b = buildBuckets(p);
    for (let i = 1; i < b.length; i++) expect(b[i].window.from.getTime()).toBe(b[i - 1].window.toExclusive.getTime());
    expect(b[0].window.from.getTime()).toBe(p.window.from.getTime());
  });
});

describe('billShare', () => {
  it('a whole month window gets the whole bill', () => {
    const p = resolvePeriod({ range: 'last-month' }, today);
    expect(billShare('2026-11', p.window)).toBeCloseTo(1, 6);
  });
  it('a bill outside the window gets nothing', () => {
    expect(billShare('2026-09', resolvePeriod({ range: 'last-month' }, today).window)).toBe(0);
  });
  it('weekly slices of a month add up to the full bill', () => {
    const b = buildBuckets({ ...resolvePeriod({ range: 'custom', from: '2026-11-01', to: '2026-11-30' }, today) });
    const sum = b.reduce((a, x) => a + billShare('2026-11', x.window), 0);
    expect(sum).toBeCloseTo(1, 6);
  });
});
