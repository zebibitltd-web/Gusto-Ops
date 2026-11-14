'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

const schema = z.object({
  siteId: z.string(),
  toUserId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(2000),
});

export async function createMemo(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  if (!scope.siteIds.includes(p.data.siteId)) return err('forbidden', 'Wrong site');

  if (p.data.toUserId) {
    const target = await prisma.user.findUnique({ where: { id: p.data.toUserId } });
    if (!target || target.farmId !== scope.farmId || !target.active) return err('validation', 'Invalid recipient');
    if (scope.role === 'FARM_HAND' && target.role === 'FARM_HAND') return err('forbidden', 'Can only send memos to Manager or Owner');
  }

  const memo = await prisma.memo.create({
    data: {
      fromUserId: scope.userId, toUserId: p.data.toUserId ?? null,
      siteId: p.data.siteId, title: p.data.title, body: p.data.body,
    },
  });
  await audit('Memo', memo.id, 'create', scope.userId, null, null);
  revalidatePath('/memos');
  return ok({ id: memo.id });
}

export async function markMemoRead(memoId: string): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const memo = await prisma.memo.findUnique({ where: { id: memoId } });
  if (!memo || memo.toUserId !== scope.userId) return err('not_found', 'Memo not found');
  
  await prisma.memo.update({ where: { id: memoId }, data: { readAt: new Date() } });
  revalidatePath('/memos');
  return ok({ id: memoId });
}
