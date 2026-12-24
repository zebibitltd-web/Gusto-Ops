'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { farmId: string; userId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { farmId: session.user.farmId, userId: session.user.id };
}

export async function updateFarm(input: { name: string, location: string, logoUrl?: string }): Promise<ActionResult<{ ok: true }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  try {
    await prisma.farm.update({
      where: { id: g.farmId },
      data: { name: input.name, location: input.location, logoUrl: input.logoUrl || null }
    });
    await audit('Farm', g.farmId, 'update', g.userId, null, input);
    revalidatePath('/', 'layout');
    return ok({ ok: true });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
