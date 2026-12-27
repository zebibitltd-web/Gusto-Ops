import { describe, it, expect } from 'vitest';
import { canAccessThread, canDeleteMessage, canDeleteThread } from './memo-access';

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

describe('canDeleteMessage', () => {
  const m = (o: Partial<{ fromUserId: string; deletedAt: Date | null }> = {}) => ({ fromUserId: 'x', ...o });
  it('lets anyone remove their own message', () => { expect(canDeleteMessage(m({ fromUserId: 'u' }), t(), { ...scope, role: 'FARM_HAND' })).toBe(true); });
  it('stops a farm hand removing someone else\'s message', () => { expect(canDeleteMessage(m(), t(), { ...scope, role: 'FARM_HAND' })).toBe(false); });
  it('lets a manager remove others\' messages in a thread they can access', () => { expect(canDeleteMessage(m(), t(), scope)).toBe(true); });
  it('does not let a manager reach a thread outside their sites', () => { expect(canDeleteMessage(m(), t({ siteId: 's2' }), scope)).toBe(false); });
  it('lets the owner remove any message in the farm, not another farm\'s', () => {
    expect(canDeleteMessage(m(), t({ siteId: 's9' }), { ...scope, role: 'OWNER' })).toBe(true);
    expect(canDeleteMessage(m(), t({ farmId: 'other' }), { ...scope, role: 'OWNER' })).toBe(false);
  });
  it('does not remove a message twice', () => { expect(canDeleteMessage(m({ fromUserId: 'u', deletedAt: new Date() }), t(), scope)).toBe(false); });
});

describe('canDeleteThread', () => {
  it('lets the creator delete their thread', () => { expect(canDeleteThread(t({ createdById: 'u' }), { ...scope, role: 'FARM_HAND' })).toBe(true); });
  it('stops a farm hand deleting someone else\'s thread', () => { expect(canDeleteThread(t(), { ...scope, role: 'FARM_HAND' })).toBe(false); });
  it('lets a manager delete a thread of their own site only', () => {
    expect(canDeleteThread(t({ siteId: 's1' }), scope)).toBe(true);
    expect(canDeleteThread(t({ siteId: 's2' }), scope)).toBe(false);
    expect(canDeleteThread(t({ siteId: null }), scope)).toBe(false);
  });
  it('lets the owner delete any thread in the farm only', () => {
    expect(canDeleteThread(t({ siteId: 's9' }), { ...scope, role: 'OWNER' })).toBe(true);
    expect(canDeleteThread(t({ farmId: 'other' }), { ...scope, role: 'OWNER' })).toBe(false);
  });
});
