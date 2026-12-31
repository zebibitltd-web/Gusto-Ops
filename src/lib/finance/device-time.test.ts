import { describe, it, expect } from 'vitest';
import { clampDeviceTime } from './device-time';

const now = new Date('2026-12-31T09:00:00Z');
describe('clampDeviceTime', () => {
  it('uses the device time when it is recent', () => { expect(clampDeviceTime('2026-12-31T06:30:00Z', now).toISOString()).toBe('2026-12-31T06:30:00.000Z'); });
  it('falls back to now for missing or invalid input', () => { expect(clampDeviceTime(undefined, now)).toBe(now); expect(clampDeviceTime('nope', now)).toBe(now); });
  it('rejects the future and anything over 36 hours old', () => {
    expect(clampDeviceTime('2026-12-31T10:00:00Z', now)).toBe(now);
    expect(clampDeviceTime('2026-12-29T00:00:00Z', now)).toBe(now);
  });
  it('allows a small clock difference', () => { expect(clampDeviceTime('2026-12-31T09:01:00Z', now).toISOString()).toBe('2026-12-31T09:01:00.000Z'); });
});
