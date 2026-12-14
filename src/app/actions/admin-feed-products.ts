'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { setFeedStock, reconcileFeedStock } from '@/server/services/feed-stock.service';

async function requireManagerOrOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

const feedSchema = z.object({
  name: z.string().min(1).max(120),
  brand: z.string().min(1).max(80),
  proteinPct: z.number().min(0).max(100),
  pelletSizeMm: z.number().positive(),
  kgPerBag: z.number().positive(),
  costPerKg: z.number().nonnegative(),
  stockKg: z.number().nonnegative(),
  lowStockThresholdKg: z.number().min(0).default(100),
});

export async function createFeedProduct(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  
  const p = feedSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  
  try {
    const f = await prisma.feedProduct.create({ 
      data: { 
        farmId: g.farmId, 
        ...p.data // p.data contains all validated fields including lowStockThresholdKg
      } 
    });
    await audit('FeedProduct', f.id, 'create', g.userId, null, f);
    revalidatePath('/admin/feed-products'); 
    revalidatePath('/inputs'); 
    revalidatePath('/batches/new');
    return ok({ id: f.id });
  } catch (e: any) { 
    return err('db_error', 'Internal error'); 
  }
}

export async function updateFeedProduct(input: { 
  feedProductId: string, 
  name: string, 
  brand: string, 
  proteinPct: number, 
  pelletSizeMm: number, 
  kgPerBag: number, 
  costPerKg: number,
  lowStockThresholdKg: number // <--- Added to signature
}): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  
  try {
    const { feedProductId, ...updateData } = input;
    await prisma.feedProduct.update({ 
      where: { id: feedProductId, farmId: g.farmId }, 
      data: updateData 
    });
    await audit('FeedProduct', feedProductId, 'update', g.userId, null, input);
    revalidatePath('/admin/feed-products');
    return ok({ id: feedProductId });
  } catch (e: any) { 
    return err('db_error', 'Internal error'); 
  }
}

const stockSchema = z.object({ feedProductId: z.string(), stockKg: z.number().nonnegative().max(1e7), reason: z.string().trim().min(3).max(300) });
const stockError = <T,>(e: unknown): ActionResult<T> => {
  const status = (e as { status?: number })?.status;
  return status && status < 500 ? err(status === 404 ? 'not_found' : 'validation', (e as Error).message) : err('db_error', 'Internal error');
};

/** Physical stock count. A reason is required; the change is written against the receipt layers (FIFO) and audited. */
export async function adjustStock(input: { feedProductId: string; stockKg: number; reason: string }): Promise<ActionResult<{ id: string; deltaKg: number }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const s = stockSchema.safeParse(input);
  if (!s.success) return err('validation', 'Enter the new stock and a reason (at least 3 characters)');
  try {
    const r = await setFeedStock(s.data.feedProductId, s.data.stockKg, s.data.reason, g.userId, g.farmId);
    revalidatePath('/admin/feed-products'); revalidatePath('/analytics');
    return ok({ id: s.data.feedProductId, deltaKg: r.deltaKg });
  } catch (e) { return stockError(e); }
}

/** Align receipt layers with the shelf count by writing the difference off the oldest receipts. */
export async function reconcileStock(feedProductId: string): Promise<ActionResult<{ writtenOffKg: number; cost: number }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  try {
    const r = await reconcileFeedStock(feedProductId, g.userId, g.farmId);
    revalidatePath('/admin/feed-products'); revalidatePath('/analytics');
    return ok({ writtenOffKg: r.driftKg, cost: r.writeOffCost });
  } catch (e) { return stockError(e); }
}

export async function deleteFeedProduct(feedProductId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const product = await prisma.feedProduct.findFirst({ where: { id: feedProductId, farmId: g.farmId }, include: { _count: { select: { dailyLogs: true, inputReceipts: true } } } });
  if (!product) return err('not_found', 'Feed product not found');
  if (product._count.dailyLogs > 0 || product._count.inputReceipts > 0) return err('conflict', 'Cannot delete a feed product with usage history.');
  try {
    await prisma.feedProduct.delete({ where: { id: feedProductId } });
    await audit('FeedProduct', feedProductId, 'delete', g.userId, null, null);
    revalidatePath('/admin/feed-products');
    return ok({ id: feedProductId });
  } catch (e) { return err('db_error', 'Internal error'); }
}
