import { describe, it, expect } from 'vitest';
import { canAccessThread } from './memo-access';

const scope = { farmId: 'f', userId: 'u', role: 'MANAGER', siteIds: ['s1'] };
const t = (o: Partial<{ farmId: string; createdById: string; targetRole: string; siteId: string | null }> = {}) =>
  ({ farmId: 'f', createdById: 'x', targetRole: 'ALL', siteId: null, ...o });

describe('canAccessThread', () => {
  it('allows farm-wide threads for everyone', () => { expect(canAccessThread(t(), scope)).toBe(true); });
  it('blocks threads for another role', () => { expect(canAccessThread(t({ targetRole: 'OWNER' }), scope)).toBe(false); });
  it('allows your own thread whatever its target', () => { expect(canAccessThread(t({ targetRole: 'OWNER', createdById: 'u' }), scope)).toBe(true); });
  it('blocks a thread tied to a site you cannot access', () => { expect(canAccessThread(t({ siteId: 's2' }), scope)).toBe(false); });
  it('lets the owner see everything in the farm only', () => {
    expect(canAccessThread(t({ targetRole: 'MANAGER', siteId: 's9' }), { ...scope, role: 'OWNER' })).toBe(true);
    expect(canAccessThread(t({ farmId: 'other' }), { ...scope, role: 'OWNER' })).toBe(false);
  });
});
