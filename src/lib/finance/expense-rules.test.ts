import { describe, it, expect } from 'vitest';
import { canEditExpense, canDecideExpense, canReverseExpense, decisionNoteOk, canViewExpense } from './expense-rules';

const hand = { id: 'h1', role: 'FARM_HAND' };
const mgr = { id: 'm1', role: 'MANAGER' };
const exp = (status: 'PENDING' | 'APPROVED' | 'REJECTED', recordedById = 'h1') => ({ status, recordedById });

describe('canEditExpense', () => {
  it('lets the author and any manager edit a pending expense', () => {
    expect(canEditExpense(exp('PENDING'), hand).ok).toBe(true);
    expect(canEditExpense(exp('PENDING'), mgr).ok).toBe(true);
  });
  it('blocks other farm hands and any non-pending expense', () => {
    expect(canEditExpense(exp('PENDING', 'someone-else'), hand).ok).toBe(false);
    expect(canEditExpense(exp('APPROVED'), mgr).ok).toBe(false);
    expect(canEditExpense(exp('REJECTED'), mgr).ok).toBe(false);
  });
});

describe('decide / reverse', () => {
  it('only managers decide, and only once', () => {
    expect(canDecideExpense(exp('PENDING'), mgr).ok).toBe(true);
    expect(canDecideExpense(exp('PENDING'), hand).ok).toBe(false);
    expect(canDecideExpense(exp('APPROVED'), mgr).ok).toBe(false);
  });
  it('only managers reverse, and only approved expenses', () => {
    expect(canReverseExpense(exp('APPROVED'), mgr).ok).toBe(true);
    expect(canReverseExpense(exp('PENDING'), mgr).ok).toBe(false);
    expect(canReverseExpense(exp('APPROVED'), hand).ok).toBe(false);
  });
  it('rejections and reversals need a reason; approvals do not', () => {
    expect(decisionNoteOk('APPROVE', '').ok).toBe(true);
    expect(decisionNoteOk('REJECT', '  ').ok).toBe(false);
    expect(decisionNoteOk('REVERSE', 'duplicate entry').ok).toBe(true);
  });
});

describe('canViewExpense', () => {
  it('farm hands see only their own; managers see their sites and farm-wide', () => {
    expect(canViewExpense({ ...exp('PENDING'), siteId: 's1' }, hand, ['s1'])).toBe(true);
    expect(canViewExpense({ ...exp('PENDING', 'other'), siteId: 's1' }, hand, ['s1'])).toBe(false);
    expect(canViewExpense({ ...exp('APPROVED'), siteId: 's2' }, mgr, ['s1'])).toBe(false);
    expect(canViewExpense({ ...exp('APPROVED'), siteId: null }, mgr, ['s1'])).toBe(true);
  });
});
