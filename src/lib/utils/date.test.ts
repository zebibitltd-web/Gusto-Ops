import { describe, it, expect } from 'vitest';
import { watHour, watDateKey, daysBetween } from './date';

describe('Date Utilities', () => {
  it('calculates WAT hour correctly (UTC+1)', () => {
    // 09:00 UTC is 10:00 WAT
    const date = new Date('2026-12-10T09:00:00Z');
    expect(watHour(date)).toBe(10);

    // 23:00 UTC is 00:00 WAT the next day
    const lateDate = new Date('2026-12-10T23:00:00Z');
    expect(watHour(lateDate)).toBe(0);
  });

  it('calculates WAT date key correctly', () => {
    // 23:30 UTC on Dec 10th is 00:30 WAT on Dec 11th
    const date = new Date('2026-12-10T23:30:00Z');
    expect(watDateKey(date)).toBe('2026-12-11');
  });

  it('calculates daysBetween correctly', () => {
    const a = new Date('2026-12-01T12:00:00Z');
    const b = new Date('2026-12-10T12:00:00Z');
    expect(daysBetween(a, b)).toBe(9);
  });
});

import { todayFarm } from './date';
describe('todayFarm', () => {
  it('is already the next Lagos day at 23:30 UTC', () => {
    expect(todayFarm(new Date('2026-12-23T23:30:00Z')).toISOString()).toBe('2026-12-24T00:00:00.000Z');
  });
  it('is the same day at 12:00 UTC', () => {
    expect(todayFarm(new Date('2026-12-23T12:00:00Z')).toISOString()).toBe('2026-12-23T00:00:00.000Z');
  });
  it('is still the same day at 22:59 UTC', () => {
    expect(todayFarm(new Date('2026-12-23T22:59:00Z')).toISOString()).toBe('2026-12-23T00:00:00.000Z');
  });
});
