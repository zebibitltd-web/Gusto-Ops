'use server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function updateProfile(input: unknown): Promise<ActionResult<{ ok: true }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');

  const schema = z.object({
    name: z.string().min(1).max(120),
    whatsappPhone: z.string().max(20).optional(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    await prisma.user.update({
      where: { id: scope.userId },
      data: { name: p.data.name, whatsappPhone: p.data.whatsappPhone ?? null },
    });
    revalidatePath('/', 'layout');
    return ok({ ok: true });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
