'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const noticeSchema = z.object({
  id: z.string().optional(),
  type: z.enum(['DASHBOARD_BANNER', 'LOGIN_NOTICE', 'SALES_NOTICE', 'INVOICE_FOOTER', 'BUYER_WHATSAPP']),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(2000),
  audience: z.enum(['ALL', 'MANAGER', 'FARM_HAND', 'OWNER', 'BUYER']),
  active: z.boolean().default(true),
  startsAt: z.string().nullable().optional(),
  endsAt: z.string().nullable().optional(),
});

export async function upsertNotice(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, g.error === 'forbidden' ? 'Owner only' : 'Sign in');

  const p = noticeSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const d = p.data;
  try {
    const notice = d.id
      ? await prisma.notice.update({
          where: { id: d.id, farmId: g.farmId },
          data: {
            type: d.type, title: d.title, body: d.body, audience: d.audience, active: d.active,
            startsAt: d.startsAt ? new Date(d.startsAt) : null,
            endsAt: d.endsAt ? new Date(d.endsAt) : null,
          },
        })
      : await prisma.notice.create({
          data: {
            farmId: g.farmId, type: d.type, title: d.title, body: d.body,
            audience: d.audience, active: d.active,
            startsAt: d.startsAt ? new Date(d.startsAt) : null,
            endsAt: d.endsAt ? new Date(d.endsAt) : null,
            createdById: g.userId,
          },
        });

    await audit('Notice', notice.id, d.id ? 'update' : 'create', g.userId, null, notice);
    revalidatePath('/admin/content');
    revalidatePath('/dashboard');
    revalidatePath('/login');
    return ok({ id: notice.id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Notice not found');
    return err('db_error', 'Internal error');
  }
}

export async function deleteNotice(id: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.notice.delete({ where: { id, farmId: g.farmId } });
    await audit('Notice', id, 'delete', g.userId, null, null);
    revalidatePath('/admin/content');
    revalidatePath('/dashboard');
    revalidatePath('/login');
    return ok({ id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Notice not found');
    return err('db_error', 'Internal error');
  }
}
