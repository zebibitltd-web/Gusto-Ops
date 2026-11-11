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

const schema = z.object({
  key: z.string().min(1).max(60),
  body: z.string().min(1).max(2000),
  enabled: z.boolean(),
});

export async function updateTemplate(input: unknown): Promise<ActionResult<{ key: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const tpl = await prisma.messageTemplate.upsert({
      where: {
        farmId_key_channel: { farmId: g.farmId, key: p.data.key, channel: 'whatsapp' },
      },
      create: {
        farmId: g.farmId, key: p.data.key, channel: 'whatsapp',
        body: p.data.body, enabled: p.data.enabled,
      },
      update: { body: p.data.body, enabled: p.data.enabled },
    });
    await audit('MessageTemplate', tpl.id, 'upsert', g.userId, null, tpl);
    revalidatePath('/admin/content');
    return ok({ key: tpl.key });
  } catch (e) {
    return err('db_error', (e as Error).message);
  }
}
