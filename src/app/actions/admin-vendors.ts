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

const createSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER']),
  phone: z.string().max(30).optional(),
});

export async function createVendor(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const vendor = await prisma.vendor.create({ data: { farmId: g.farmId, ...p.data, active: true } });
    await audit('Vendor', vendor.id, 'create', g.userId, null, { name: p.data.name });
    revalidatePath('/admin/vendors');
    return ok({ id: vendor.id });
  } catch (e: any) {
    return err('db_error', 'Internal error');
  }
}

export async function toggleVendorActive(input: { vendorId: string, active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  try {
    await prisma.vendor.update({ where: { id: input.vendorId, farmId: g.farmId }, data: { active: input.active } });
    await audit('Vendor', input.vendorId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/vendors');
    return ok({ id: input.vendorId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Vendor not found');
    return err('db_error', 'Internal error');
  }
}
