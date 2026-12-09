'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function createMemoThread(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const schema = z.object({
    siteId: z.string().optional().nullable(),
    title: z.string().min(1).max(120),
    targetRole: z.enum(['ALL', 'OWNER', 'MANAGER', 'FARM_HAND']).default('ALL'),
    firstMessage: z.string().min(1).max(2000),
  });
  
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  if (p.data.siteId && !scope.siteIds.includes(p.data.siteId)) return err('forbidden', 'Wrong site');

  try {
    const thread = await prisma.memoThread.create({
      data: {
        farmId: scope.farmId,
        siteId: p.data.siteId || null,
        title: p.data.title,
        targetRole: p.data.targetRole,
        createdById: scope.userId,
        messages: {
          create: {
            fromUserId: scope.userId,
            body: p.data.firstMessage,
            readBy: [scope.userId]
          }
        }
      }
    });
    await audit('MemoThread', thread.id, 'create', scope.userId, null, null);
    revalidatePath('/memos');
    return ok({ id: thread.id });
  } catch (e) { return err('db_error', 'Internal error'); }
}

export async function sendMemoMessage(input: { threadId: string, body: string }): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const thread = await prisma.memoThread.findUnique({ where: { id: input.threadId } });
  if (!thread || thread.farmId !== scope.farmId) return err('not_found', 'Thread not found');

  try {
    await prisma.$transaction([
      prisma.memoMessage.create({
        data: {
          threadId: input.threadId,
          fromUserId: scope.userId,
          body: input.body,
          readBy: [scope.userId]
        }
      }),
      prisma.memoThread.update({
        where: { id: input.threadId },
        data: { updatedAt: new Date() }
      })
    ]);
    revalidatePath('/memos');
    return ok({ id: input.threadId });
  } catch (e) { return err('db_error', 'Internal error'); }
}

export async function markThreadRead(threadId: string): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  try {
    const unread = await prisma.memoMessage.findMany({
      where: { threadId, NOT: { readBy: { has: scope.userId } } }
    });

    for (const msg of unread) {
      await prisma.memoMessage.update({
        where: { id: msg.id },
        data: { readBy: { push: scope.userId } }
      });
    }
    revalidatePath('/memos');
    return ok({ ok: true });
  } catch (e) { return err('db_error', 'Internal error'); }
}
