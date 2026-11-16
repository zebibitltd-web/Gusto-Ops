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
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const schema = z.object({
    siteId: z.string().optional().nullable(),
    category: z.string().min(1).max(50),
    amount: z.number().positive(),
    note: z.string().max(500).optional(),
    date: z.string(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const expense = await prisma.expense.create({
      data: {
        farmId: scope.farmId,
        siteId: p.data.siteId || scope.siteIds[0] || null,
        category: p.data.category,
        amount: p.data.amount,
        note: p.data.note ?? null,
        date: new Date(p.data.date),
        recordedById: scope.userId,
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
