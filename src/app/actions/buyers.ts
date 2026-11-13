'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner(): Promise<
  { error: 'unauthorized' | 'forbidden' } | { userId: string; farmId: string }
> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') {
    return { error: 'forbidden' };
  }
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createBuyer(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const schema = z.object({
    name: z.string().min(1).max(120),
    type: z.enum(['wholesaler', 'retailer', 'restaurant', 'institution', 'consumer']),
    phone: z.string().max(30).optional(),
    creditLimit: z.number().min(0).default(0),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const buyer = await prisma.buyer.create({
      data: {
        farmId: g.farmId,
        name: p.data.name,
        type: p.data.type,
        phone: p.data.phone ?? null,
        creditLimit: p.data.creditLimit,
      },
    });
    await audit('Buyer', buyer.id, 'create', g.userId, null, { name: buyer.name });
    revalidatePath('/buyers');
    revalidatePath('/sales/new');
    return ok({ id: buyer.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function updateBuyerCredit(input: {
  buyerId: string;
  creditLimit: number;
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error ?? 'forbidden', 'Manager or Owner only');

  const schema = z.object({ buyerId: z.string(), creditLimit: z.number().min(0) });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    await prisma.buyer.update({
      where: { id: p.data.buyerId, farmId: g.farmId },
      data: { creditLimit: p.data.creditLimit },
    });
    await audit('Buyer', p.data.buyerId, 'update_credit', g.userId, null, {
      creditLimit: p.data.creditLimit,
    });
    revalidatePath('/buyers');
    return ok({ id: p.data.buyerId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Buyer not found');
    return err('db_error', 'Internal error');
  }
}
