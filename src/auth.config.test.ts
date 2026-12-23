import { describe, it, expect } from 'vitest';
import { applyIdleLimit, IDLE_LIMIT_MS } from './auth.config';

describe('applyIdleLimit', () => {
  const now = 1_000_000_000_000;
  it('signs out a manager idle for more than 12 hours', () => {
    expect(applyIdleLimit({ role: 'MANAGER', lastActive: now - IDLE_LIMIT_MS - 1 }, now)).toBeNull();
  });
  it('keeps a manager who was active recently and refreshes the stamp', () => {
    const t = applyIdleLimit({ role: 'MANAGER', lastActive: now - 10 * 60 * 1000 }, now);
    expect(t.lastActive).toBe(now);
  });
  it('does not expire farm hands on the idle limit', () => {
    expect(applyIdleLimit({ role: 'FARM_HAND', lastActive: now - 3 * IDLE_LIMIT_MS }, now)).not.toBeNull();
  });
  it('treats an old token without a stamp as active now (no surprise logout on rollout)', () => {
    expect(applyIdleLimit({ role: 'OWNER' }, now).lastActive).toBe(now);
  });
});
