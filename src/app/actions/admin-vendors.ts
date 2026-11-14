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

const vendorSchema = z.object({
  name: z.string().min(1).max(120),
  type: z.enum(['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER']),
  phone: z.string().max(30).optional(),
});

export async function createVendor(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const p = vendorSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const vendor = await prisma.vendor.create({ data: { farmId: g.farmId, ...p.data, phone: p.data.phone || null, active: true } });
    await audit('Vendor', vendor.id, 'create', g.userId, null, { name: p.data.name });
    revalidatePath('/admin/vendors');
    return ok({ id: vendor.id });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function updateVendor(input: { vendorId: string, name: string, type: any, phone?: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  try {
    await prisma.vendor.update({ where: { id: input.vendorId, farmId: g.farmId }, data: { name: input.name, type: input.type, phone: input.phone || null } });
    await audit('Vendor', input.vendorId, 'update', g.userId, null, input);
    revalidatePath('/admin/vendors');
    return ok({ id: input.vendorId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function toggleVendorActive(input: { vendorId: string, active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  try {
    await prisma.vendor.update({ where: { id: input.vendorId, farmId: g.farmId }, data: { active: input.active } });
    await audit('Vendor', input.vendorId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/vendors');
    return ok({ id: input.vendorId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function deleteVendor(vendorId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, farmId: g.farmId }, include: { _count: { select: { inputs: true } } } });
  if (!vendor) return err('not_found', 'Vendor not found');
  if (vendor._count.inputs > 0) return err('conflict', 'Cannot delete a vendor with purchase history. Deactivate instead.');
  try {
    await prisma.vendor.delete({ where: { id: vendorId } });
    await audit('Vendor', vendorId, 'delete', g.userId, null, null);
    revalidatePath('/admin/vendors');
    return ok({ id: vendorId });
  } catch (e) { return err('db_error', 'Internal error'); }
}
