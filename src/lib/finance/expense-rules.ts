/** Who may do what to an expense, and when. Pure so the rules are testable and shared by UI and server. */
export type ExpenseStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export interface ExpenseState { status: ExpenseStatus; recordedById: string }
export interface Actor { id: string; role: string }
export type Check = { ok: true } | { ok: false; reason: string };

const isManager = (a: Actor) => a.role === 'OWNER' || a.role === 'MANAGER';

export function canEditExpense(e: ExpenseState, a: Actor): Check {
  if (e.status !== 'PENDING') return { ok: false, reason: 'Only pending expenses can be edited. To correct an approved expense, reverse it and log it again.' };
  if (isManager(a) || e.recordedById === a.id) return { ok: true };
  return { ok: false, reason: 'You can only edit expenses you logged.' };
}

export function canDecideExpense(e: ExpenseState, a: Actor): Check {
  if (!isManager(a)) return { ok: false, reason: 'Manager or Owner only.' };
  if (e.status !== 'PENDING') return { ok: false, reason: 'This expense has already been decided.' };
  return { ok: true };
}

export function canReverseExpense(e: ExpenseState, a: Actor): Check {
  if (!isManager(a)) return { ok: false, reason: 'Manager or Owner only.' };
  if (e.status !== 'APPROVED') return { ok: false, reason: 'Only approved expenses can be reversed.' };
  return { ok: true };
}

/** A rejection or reversal must say why (at least 3 characters). */
export function decisionNoteOk(kind: 'APPROVE' | 'REJECT' | 'REVERSE', note: string | undefined | null): Check {
  if (kind === 'APPROVE') return { ok: true };
  return (note ?? '').trim().length >= 3 ? { ok: true } : { ok: false, reason: 'Give a reason (at least 3 characters).' };
}

/** Farm hands only see what they logged; managers see their sites plus farm-wide items. */
export function canViewExpense(e: ExpenseState & { siteId: string | null }, a: Actor, siteIds: string[]): boolean {
  if (isManager(a)) return e.siteId === null || siteIds.includes(e.siteId);
  return e.recordedById === a.id;
}
