'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { isValidReceiptUrl, canAttachReceipt, canRemoveReceipt } from '@/lib/finance/receipt-photo';
import { canEditExpense, canDecideExpense, canReverseExpense, decisionNoteOk, canViewExpense } from '@/lib/finance/expense-rules';

const refresh = () => { revalidatePath('/expenses'); revalidatePath('/dashboard'); revalidatePath('/analytics'); };

const fields = {
  category: z.string().min(1).max(50),
  amount: z.number().positive().max(1e10).transform((n) => Math.round((n + Number.EPSILON) * 100) / 100).refine((n) => n > 0, 'Amount must be at least ₦0.01'),
  note: z.string().max(500).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  pondId: z.string().optional().nullable(),
  receiptUrl: z.string().max(500).optional().nullable(),
};

const badPhoto = (url?: string | null) => !!url && !isValidReceiptUrl(url, process.env.CLOUDINARY_CLOUD_NAME);

async function pondSite(scopeSiteIds: string[], pondId?: string | null) {
  if (!pondId) return { ok: true as const, siteId: null as string | null };
  const pond = await prisma.pond.findUnique({ where: { id: pondId }, select: { siteId: true } });
  if (!pond || !scopeSiteIds.includes(pond.siteId)) return { ok: false as const };
  return { ok: true as const, siteId: pond.siteId };
}

export async function createExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const p = z.object({ ...fields, siteId: z.string().optional().nullable() }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const date = new Date(`${p.data.date}T12:00:00.000Z`);
  if (date.getTime() > Date.now() + 86_400_000) return err('validation', 'Date cannot be in the future');

  if (badPhoto(p.data.receiptUrl)) return err('validation', 'That receipt photo is not valid. Upload it again.');

  try {
    const isHand = scope.role === 'FARM_HAND';
    if (p.data.siteId && !scope.siteIds.includes(p.data.siteId)) return err('forbidden', 'Wrong site');
    const pond = await pondSite(scope.siteIds, p.data.pondId);
    if (!pond.ok) return err('forbidden', 'Wrong pond');

    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        // A pond-tagged expense belongs to that pond's site (previously it could be filed under a different site).
        siteId: pond.siteId ?? (p.data.siteId || scope.siteId || scope.siteIds[0] || null),
        pondId: p.data.pondId || null,
        category: p.data.category, amount: p.data.amount, note: p.data.note ?? null, date,
        receiptUrl: p.data.receiptUrl || null,
        recordedById: scope.userId,
        status: isHand ? 'PENDING' : 'APPROVED',
        // Manager entries are auto-approved: record that, so the approver is never blank.
        ...(isHand ? {} : { approvedById: scope.userId, approvedAt: new Date() }),
      },
    });
    await audit('Expense', expense.id, 'create', scope.userId, null, expense);
    refresh();
    return ok({ id: expense.id });
  } catch { return err('db_error', 'Internal error'); }
}

async function loadFor(scope: NonNullable<Awaited<ReturnType<typeof getSessionScope>>>, id: string) {
  const e = await prisma.expense.findFirst({ where: { id, farmId: scope.farmId } });
  if (!e) return { ok: false as const, code: 'not_found', message: 'Expense not found' };
  if (!canViewExpense({ status: e.status, recordedById: e.recordedById, siteId: e.siteId }, { id: scope.userId, role: scope.role }, scope.siteIds)) {
    return { ok: false as const, code: 'forbidden', message: 'Wrong site' };
  }
  return { ok: true as const, e };
}

/** Correct a PENDING expense (author or manager). */
export async function updateExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const p = z.object({ id: z.string().min(1), ...fields }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  const l = await loadFor(scope, p.data.id);
  if (!l.ok) return err(l.code, l.message);
  const chk = canEditExpense({ status: l.e.status, recordedById: l.e.recordedById }, { id: scope.userId, role: scope.role });
  if (!chk.ok) return err('conflict', chk.reason);
  const date = new Date(`${p.data.date}T12:00:00.000Z`);
  if (date.getTime() > Date.now() + 86_400_000) return err('validation', 'Date cannot be in the future');
  const pond = await pondSite(scope.siteIds, p.data.pondId);
  if (!pond.ok) return err('forbidden', 'Wrong pond');
  if (badPhoto(p.data.receiptUrl)) return err('validation', 'That receipt photo is not valid. Upload it again.');
  try {
    const updated = await prisma.expense.update({
      where: { id: l.e.id },
      data: {
        category: p.data.category, amount: p.data.amount, note: p.data.note ?? null, date,
        pondId: p.data.pondId || null, ...(pond.siteId ? { siteId: pond.siteId } : {}),
        ...(p.data.receiptUrl !== undefined && (p.data.receiptUrl || canRemoveReceipt({ id: scope.userId, role: scope.role }).ok) ? { receiptUrl: p.data.receiptUrl || null } : {}),
      },
    });
    await audit('Expense', l.e.id, 'edit', scope.userId, l.e, updated);
    refresh();
    return ok({ id: l.e.id });
  } catch { return err('db_error', 'Internal error'); }
}

/** Approve or reject a PENDING expense. Records who decided, when, and why (reason required to reject). */
export async function decideExpense(input: { id: string; decision: 'APPROVE' | 'REJECT'; note?: string }): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const l = await loadFor(scope, input.id);
  if (!l.ok) return err(l.code, l.message);
  const actor = { id: scope.userId, role: scope.role };
  const can = canDecideExpense({ status: l.e.status, recordedById: l.e.recordedById }, actor);
  if (!can.ok) return err(can.reason.startsWith('Manager') ? 'forbidden' : 'conflict', can.reason);
  const note = decisionNoteOk(input.decision, input.note);
  if (!note.ok) return err('validation', note.reason);
  try {
    const updated = await prisma.expense.update({
      where: { id: l.e.id },
      data: { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', approvedById: scope.userId, approvedAt: new Date(), decisionNote: input.note?.trim() || null },
    });
    await audit('Expense', l.e.id, input.decision === 'APPROVE' ? 'approve' : 'reject', scope.userId, { status: l.e.status }, { status: updated.status, note: updated.decisionNote });
    refresh();
    return ok({ id: l.e.id });
  } catch { return err('db_error', 'Internal error'); }
}

/** Reverse an approved expense (e.g. entered wrongly). It stops counting in costs; the record and reason are kept. */
export async function reverseExpense(input: { id: string; reason: string }): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const l = await loadFor(scope, input.id);
  if (!l.ok) return err(l.code, l.message);
  const can = canReverseExpense({ status: l.e.status, recordedById: l.e.recordedById }, { id: scope.userId, role: scope.role });
  if (!can.ok) return err(can.reason.startsWith('Manager') ? 'forbidden' : 'conflict', can.reason);
  const note = decisionNoteOk('REVERSE', input.reason);
  if (!note.ok) return err('validation', note.reason);
  try {
    const updated = await prisma.expense.update({ where: { id: l.e.id }, data: { status: 'REJECTED', decisionNote: `Reversed: ${input.reason.trim()}`, approvedById: scope.userId, approvedAt: new Date() } });
    await audit('Expense', l.e.id, 'reverse', scope.userId, { status: l.e.status, amount: l.e.amount }, { status: updated.status, reason: input.reason.trim() });
    refresh();
    return ok({ id: l.e.id });
  } catch { return err('db_error', 'Internal error'); }
}

/** Attach or replace the receipt photo (author or manager, any status except rejected). */
export async function attachExpenseReceipt(input: { id: string; url: string }): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (!isValidReceiptUrl(input.url, process.env.CLOUDINARY_CLOUD_NAME)) return err('validation', 'That receipt photo is not valid. Upload it again.');
  const l = await loadFor(scope, input.id);
  if (!l.ok) return err(l.code, l.message);
  const can = canAttachReceipt({ status: l.e.status, recordedById: l.e.recordedById }, { id: scope.userId, role: scope.role });
  if (!can.ok) return err('forbidden', can.reason);
  try {
    await prisma.expense.update({ where: { id: l.e.id }, data: { receiptUrl: input.url } });
    await audit('Expense', l.e.id, l.e.receiptUrl ? 'receipt_replace' : 'receipt_add', scope.userId, { receiptUrl: l.e.receiptUrl }, { receiptUrl: input.url, note: 'Receipt photo' });
    refresh();
    return ok({ id: l.e.id });
  } catch { return err('db_error', 'Internal error'); }
}

/** Remove the receipt photo (Manager or Owner). The audit log keeps the old link. */
export async function removeExpenseReceipt(input: { id: string }): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const can = canRemoveReceipt({ id: scope.userId, role: scope.role });
  if (!can.ok) return err('forbidden', can.reason);
  const l = await loadFor(scope, input.id);
  if (!l.ok) return err(l.code, l.message);
  if (!l.e.receiptUrl) return ok({ id: l.e.id });
  try {
    await prisma.expense.update({ where: { id: l.e.id }, data: { receiptUrl: null } });
    await audit('Expense', l.e.id, 'receipt_remove', scope.userId, { receiptUrl: l.e.receiptUrl }, { receiptUrl: null, note: 'Receipt photo removed' });
    refresh();
    return ok({ id: l.e.id });
  } catch { return err('db_error', 'Internal error'); }
}

// Kept for older callers.
export async function approveExpense(id: string) { return decideExpense({ id, decision: 'APPROVE' }); }
export async function rejectExpense(id: string, note = 'Rejected') { return decideExpense({ id, decision: 'REJECT', note }); }

export interface ExpenseEvent { at: string; action: string; by: string; detail: string | null }

/** Activity trail for the details view. */
export async function getExpenseHistory(id: string): Promise<ActionResult<{ events: ExpenseEvent[] }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const l = await loadFor(scope, id);
  if (!l.ok) return err(l.code, l.message);
  const rows = await prisma.auditLog.findMany({ where: { entity: 'Expense', entityId: id }, orderBy: { createdAt: 'asc' } });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map(r => r.userId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } });
  const name = new Map(users.map(u => [u.id, u.name]));
  const label: Record<string, string> = { create: 'Logged', edit: 'Edited', approve: 'Approved', reject: 'Rejected', reverse: 'Reversed', receipt_add: 'Receipt photo added', receipt_replace: 'Receipt photo replaced', receipt_remove: 'Receipt photo removed' };
  const events = rows.map(r => {
    const after = (r.afterJson ?? {}) as Record<string, unknown>;
    const detail = typeof after.note === 'string' ? after.note : typeof after.reason === 'string' ? after.reason : null;
    return { at: r.createdAt.toISOString(), action: label[r.action] ?? r.action, by: (r.userId && name.get(r.userId)) || 'System', detail };
  });
  return ok({ events });
}
