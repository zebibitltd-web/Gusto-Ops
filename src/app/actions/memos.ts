'use server';

import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { canAccessThread, canDeleteMessage, canDeleteThread } from '@/lib/memo-access';

export async function createMemoThread(input: unknown): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const schema = z.object({
    siteId: z.string().optional().nullable(),
    title: z.string().trim().min(1).max(120),
    targetRole: z.enum(['ALL', 'OWNER', 'MANAGER', 'FARM_HAND']).default('ALL'),
    firstMessage: z.string().trim().min(1).max(2000),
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
  } catch (e) { 
    return err('db_error', 'Internal error'); 
  }
}

export async function getThreadMessages(threadId: string): Promise<ActionResult<any[]>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  try {
    const thread = await prisma.memoThread.findUnique({ where: { id: threadId } });
    if (!thread || !canAccessThread(thread, scope)) return err('not_found', 'Thread not found');

    const messages = await prisma.memoMessage.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
      include: { 
        fromUser: { select: { name: true } } 
      }
    });

    // Removed messages carry no text; the chat shows a placeholder. `canDelete` tells the screen which ones to offer a delete on.
    return ok(messages.map(m => ({
      ...m, body: m.deletedAt ? '' : m.body, canDelete: canDeleteMessage(m, thread, scope),
    })));
  } catch (e) {
    return err('db_error', 'Failed to fetch messages');
  }
}

export async function sendMemoMessage(input: { threadId: string, body: string }): Promise<ActionResult<{ id: string }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const body = String(input.body ?? '').trim();
  if (body.length < 1 || body.length > 2000) return err('validation', 'A message must be 1 to 2000 characters');

  try {
    const thread = await prisma.memoThread.findUnique({ where: { id: input.threadId } });
    if (!thread || !canAccessThread(thread, scope)) return err('not_found', 'Thread not found');

    await prisma.$transaction([
      prisma.memoMessage.create({
        data: {
          threadId: input.threadId,
          fromUserId: scope.userId,
          body,
          readBy: [scope.userId]
        }
      }),
      prisma.memoThread.update({
        where: { id: input.threadId },
        data: { updatedAt: new Date() }
      })
    ]);
    
	revalidatePath('/', 'layout'); // Forces the notification bell to re-fetch
    revalidatePath('/memos');
    return ok({ id: input.threadId });
  } catch (e) { 
    return err('db_error', 'Internal error'); 
  }
}

export async function markThreadRead(threadId: string): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  try {
    // AUTHZ FIX: Verify thread belongs to the farm before allowing modifications
    const thread = await prisma.memoThread.findUnique({ where: { id: threadId } });
    if (!thread || !canAccessThread(thread, scope)) return err('not_found', 'Thread not found');

    const unread = await prisma.memoMessage.findMany({
      where: { threadId, NOT: { readBy: { has: scope.userId } } },
      select: { id: true }
    });

    if (unread.length > 0) {
      // Update all unread messages in parallel
      await Promise.all(
        unread.map(msg => 
          prisma.memoMessage.update({
            where: { id: msg.id },
            data: { readBy: { push: scope.userId } }
          })
        )
      );
    }
    
    revalidatePath('/memos');
    return ok({ ok: true });
  } catch (e) { 
    return err('db_error', 'Internal error'); 
  }
}

export async function toggleMemoReaction(messageId: string, emoji: string): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const msg = await prisma.memoMessage.findUnique({ 
    where: { id: messageId }, include: { thread: { select: { farmId: true, createdById: true, targetRole: true, siteId: true } } } 
  });
  if (!msg || !canAccessThread(msg.thread, scope)) return err('not_found', 'Message not found');
  if (emoji.length < 1 || emoji.length > 8) return err('validation', 'Invalid reaction');

  const currentReactions = (msg.reactions as Record<string, string[]>) || {};
  const users = currentReactions[emoji] || [];
  
  if (users.includes(scope.userId)) {
    currentReactions[emoji] = users.filter((id: string) => id !== scope.userId);
  } else {
    currentReactions[emoji] = [...users, scope.userId];
  }

  await prisma.memoMessage.update({ where: { id: messageId }, data: { reactions: currentReactions } });
  return ok({ ok: true });
}

/** Remove one message: its text is blanked and a placeholder stays in the thread. The original text is kept in the audit log. */
export async function deleteMemoMessage(messageId: string): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const msg = await prisma.memoMessage.findUnique({
    where: { id: String(messageId) },
    include: { thread: { select: { farmId: true, createdById: true, targetRole: true, siteId: true } } },
  });
  if (!msg || !canAccessThread(msg.thread, scope)) return err('not_found', 'Message not found');
  if (msg.deletedAt) return err('conflict', 'Already removed');
  if (!canDeleteMessage(msg, msg.thread, scope)) return err('forbidden', 'You can only remove your own messages');
  try {
    await prisma.memoMessage.update({
      where: { id: msg.id },
      data: { body: '', reactions: {}, deletedAt: new Date(), deletedById: scope.userId },
    });
    await audit('MemoMessage', msg.id, 'delete', scope.userId, { threadId: msg.threadId, fromUserId: msg.fromUserId, body: msg.body }, null);
    revalidatePath('/', 'layout'); revalidatePath('/memos');
    return ok({ ok: true });
  } catch { return err('db_error', 'Internal error'); }
}

/** Delete a whole thread and its messages. The title, the people involved and the full text are kept in the audit log. */
export async function deleteMemoThread(threadId: string): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  const thread = await prisma.memoThread.findUnique({ where: { id: String(threadId) }, include: { messages: { select: { fromUserId: true, body: true, createdAt: true, deletedAt: true } } } });
  if (!thread || !canAccessThread(thread, scope)) return err('not_found', 'Thread not found');
  if (!canDeleteThread(thread, scope)) return err('forbidden', 'Only the sender, a manager of the site or the owner can delete this thread');
  try {
    await audit('MemoThread', thread.id, 'delete', scope.userId,
      { title: thread.title, targetRole: thread.targetRole, siteId: thread.siteId, createdById: thread.createdById, messages: thread.messages.filter(m => !m.deletedAt) }, null);
    await prisma.memoThread.delete({ where: { id: thread.id } });
    revalidatePath('/', 'layout'); revalidatePath('/memos');
    return ok({ ok: true });
  } catch { return err('db_error', 'Internal error'); }
}
