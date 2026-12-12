'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function createExpense(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  
  const schema = z.object({
    siteId: z.string().optional().nullable(),
    pondId: z.string().optional().nullable(),
    category: z.string().min(1).max(50),
    amount: z.number().positive(),
    note: z.string().max(500).optional(),
    date: z.string(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const isHand = scope.role === 'FARM_HAND';

    if (p.data.siteId && !scope.siteIds.includes(p.data.siteId)) return err('forbidden', 'Wrong site');
    if (p.data.pondId) {
      const pond = await prisma.pond.findUnique({ where: { id: p.data.pondId }, select: { siteId: true } });
      if (!pond || !scope.siteIds.includes(pond.siteId)) return err('forbidden', 'Wrong pond');
    }

    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        siteId: p.data.siteId || scope.siteId || scope.siteIds[0] || null,
        pondId: p.data.pondId || null,
        category: p.data.category,
        amount: p.data.amount,
        note: p.data.note ?? null,
        date: new Date(p.data.date),
        recordedById: scope.userId,
        status: isHand ? 'PENDING' : 'APPROVED',
      },
    });
    await audit('Expense', expense.id, 'create', scope.userId, null, expense);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id: expense.id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function approveExpense(id: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  try {
    const target = await prisma.expense.findFirst({ where: { id, farmId: scope.farmId }, select: { siteId: true } });
    if (!target) return err('not_found', 'Expense not found');
    if (target.siteId && !scope.siteIds.includes(target.siteId)) return err('forbidden', 'Wrong site');
    await prisma.expense.update({ where: { id, farmId: scope.farmId }, data: { status: 'APPROVED' } });
    await audit('Expense', id, 'approve', scope.userId, null, null);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function rejectExpense(id: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  try {
    const target = await prisma.expense.findFirst({ where: { id, farmId: scope.farmId }, select: { siteId: true } });
    if (!target) return err('not_found', 'Expense not found');
    if (target.siteId && !scope.siteIds.includes(target.siteId)) return err('forbidden', 'Wrong site');
    await prisma.expense.update({ where: { id, farmId: scope.farmId }, data: { status: 'REJECTED' } });
    await audit('Expense', id, 'reject', scope.userId, null, null);
    revalidatePath('/expenses');
    revalidatePath('/dashboard');
    return ok({ id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
