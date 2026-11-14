'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireManagerOrOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const schema = z.object({
  name: z.string().min(1).max(120),
  brand: z.string().min(1).max(80),
  proteinPct: z.number().min(0).max(100),
  pelletSizeMm: z.number().positive(),
  kgPerBag: z.number().positive(),
  costPerKg: z.number().nonnegative(),
  stockKg: z.number().nonnegative().default(0),
});

export async function createFeedProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const f = await prisma.feedProduct.create({ data: { farmId: g.farmId, ...p.data } });
    await audit('FeedProduct', f.id, 'create', g.userId, null, f);
    revalidatePath('/admin/feed-products');
    revalidatePath('/inputs');
    return ok({ id: f.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function adjustStock(input: { feedProductId: string; stockKg: number }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const s = z.object({ feedProductId: z.string(), stockKg: z.number().nonnegative() }).safeParse(input);
  if (!s.success) return err('validation', s.error.issues[0].message);
  try {
    await prisma.feedProduct.update({ where: { id: s.data.feedProductId, farmId: g.farmId }, data: { stockKg: s.data.stockKg } });
    await audit('FeedProduct', s.data.feedProductId, 'adjust_stock', g.userId, null, { stockKg: s.data.stockKg });
    revalidatePath('/admin/feed-products');
    return ok({ id: s.data.feedProductId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Feed product not found');
    return err('db_error', 'Internal error');
  }
}
