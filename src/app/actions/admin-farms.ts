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

export async function createSite(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  const schema = z.object({
    code: z.string().min(1).max(20),
    name: z.string().min(1).max(120),
    address: z.string().max(200).optional(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    const site = await prisma.site.create({
      data: {
        farmId: g.farmId,
        code: p.data.code.toUpperCase(),
        name: p.data.name,
        address: p.data.address ?? null,
        active: true,
      },
    });
    await audit('Site', site.id, 'create', g.userId, null, site);
    revalidatePath('/admin/farms');
    return ok({ id: site.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Site code already exists');
    return err('db_error', 'Internal error');
  }
}

export async function createPond(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');

  const schema = z.object({
    siteId: z.string(),
    code: z.string().min(1).max(20),
    lengthFt: z.number().positive(),
    widthFt: z.number().positive(),
    depthFt: z.number().positive(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  // Verify site belongs to this farm
  const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
  if (!site) return err('not_found', 'Site not found in your farm');

  const surfaceM2 = p.data.lengthFt * p.data.widthFt * 0.092903;
  const volumeM3 = surfaceM2 * p.data.depthFt * 0.3048;

  try {
    const pond = await prisma.pond.create({
      data: {
        siteId: p.data.siteId,
        code: p.data.code.toUpperCase(),
        lengthFt: p.data.lengthFt,
        widthFt: p.data.widthFt,
        depthFt: p.data.depthFt,
        surfaceM2,
        volumeM3,
      },
    });
    await audit('Pond', pond.id, 'create', g.userId, null, pond);
    revalidatePath('/admin/farms');
    return ok({ id: pond.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Pond code already exists in this site');
    return err('db_error', 'Internal error');
  }
}

export async function toggleSiteActive(input: { siteId: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.site.update({
      where: { id: input.siteId, farmId: g.farmId },
      data: { active: input.active },
    });
    await audit('Site', input.siteId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/farms');
    return ok({ id: input.siteId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Site not found');
    return err('db_error', 'Internal error');
  }
}
