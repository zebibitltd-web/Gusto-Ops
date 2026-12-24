'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { getSessionScope } from '@/lib/sites';

async function requireOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

/** Owners reach every site of the farm; managers only the sites they are assigned to. */
async function canReachSite(siteId: string): Promise<boolean> {
  const scope = await getSessionScope();
  return !!scope && scope.siteIds.includes(siteId);
}

async function requireManagerOrOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createSite(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const schema = z.object({ code: z.string().min(1).max(20), name: z.string().min(1).max(120), address: z.string().max(200).optional() });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const site = await prisma.site.create({ data: { farmId: g.farmId, code: p.data.code.toUpperCase(), name: p.data.name, address: p.data.address ?? null, active: true } });
    await audit('Site', site.id, 'create', g.userId, null, site);
    revalidatePath('/admin/farms'); revalidatePath('/ponds');
    return ok({ id: site.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Site code already exists');
    return err('db_error', 'Internal error');
  }
}

export async function updateSite(input: { siteId: string, name: string, code: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.site.update({ where: { id: input.siteId, farmId: g.farmId }, data: { name: input.name, code: input.code.toUpperCase() } });
    await audit('Site', input.siteId, 'update', g.userId, null, input);
    revalidatePath('/admin/farms'); revalidatePath('/ponds');
    return ok({ id: input.siteId });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Site code already exists');
    return err('db_error', 'Internal error');
  }
}

export async function toggleSiteActive(input: { siteId: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  try {
    await prisma.site.update({ where: { id: input.siteId, farmId: g.farmId }, data: { active: input.active } });
    await audit('Site', input.siteId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/farms');
    return ok({ id: input.siteId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function deleteSite(siteId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const site = await prisma.site.findFirst({ where: { id: siteId, farmId: g.farmId }, include: { _count: { select: { ponds: true, users: true } } } });
  if (!site) return err('not_found', 'Site not found');
  if (site._count.ponds > 0 || site._count.users > 0) return err('conflict', 'Cannot delete a site that has ponds or users. Deactivate it instead.');
  try {
    await prisma.site.delete({ where: { id: siteId } });
    await audit('Site', siteId, 'delete', g.userId, null, null);
    revalidatePath('/admin/farms');
    return ok({ id: siteId });
  } catch (e) { return err('db_error', 'Internal error'); }
}

export async function createPond(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const schema = z.object({ siteId: z.string(), code: z.string().min(1).max(20), lengthFt: z.number().positive(), widthFt: z.number().positive(), depthFt: z.number().positive() });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  
  const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
  if (!site) return err('not_found', 'Site not found in your farm');
  if (!(await canReachSite(site.id))) return err('forbidden', 'This site is not in your scope');
  const surfaceM2 = p.data.lengthFt * p.data.widthFt * 0.092903;
  const volumeM3 = surfaceM2 * p.data.depthFt * 0.3048;
  
  try {
    const pond = await prisma.pond.create({ 
      data: { 
        siteId: p.data.siteId, code: p.data.code.toUpperCase(), lengthFt: p.data.lengthFt, widthFt: p.data.widthFt, depthFt: p.data.depthFt, 
        surfaceM2, volumeM3 
      } 
    });
    await audit('Pond', pond.id, 'create', g.userId, null, pond);
    revalidatePath('/admin/farms'); revalidatePath('/ponds');
    return ok({ id: pond.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Pond code already exists in this site');
    return err('db_error', 'Internal error');
  }
}

export async function deletePond(pondId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const pond = await prisma.pond.findFirst({ where: { id: pondId, site: { farmId: g.farmId } }, include: { _count: { select: { batches: true } } } });
  if (!pond) return err('not_found', 'Pond not found');
  if (!(await canReachSite(pond.siteId))) return err('forbidden', 'This pond is not in your scope');
  if (pond._count.batches > 0) return err('conflict', 'Cannot delete a pond that has history of batches.');
  try {
    await prisma.pond.delete({ where: { id: pondId } });
    await audit('Pond', pondId, 'delete', g.userId, null, null);
    revalidatePath('/ponds'); revalidatePath('/admin/farms');
    return ok({ id: pondId });
  } catch (e) { return err('db_error', 'Internal error'); }
}

// --- NEW PHASE 11 ACTIONS ---

export async function setPondRate(input: { pondId: string, type: 'RENT'|'POWER', amount: number, effectiveFrom: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  
  if (input.type !== 'RENT' && input.type !== 'POWER') return err('validation', 'Invalid rate type');
  if (!Number.isFinite(input.amount) || input.amount < 0) return err('validation', 'Amount must be zero or more');
  const effective = new Date(input.effectiveFrom);
  if (Number.isNaN(effective.getTime())) return err('validation', 'Invalid effective date');

  try {
    // The pond must belong to the caller's farm (previously unchecked).
    const pond = await prisma.pond.findFirst({ where: { id: input.pondId, site: { farmId: g.farmId } }, select: { id: true, siteId: true } });
    if (!pond) return err('not_found', 'Pond not found');
    if (!(await canReachSite(pond.siteId))) return err('forbidden', 'This pond is not in your scope');
    // Saving the same rate again must not stack duplicate rows.
    const same = await prisma.pondRate.findFirst({ where: { pondId: input.pondId, type: input.type, amount: input.amount, effectiveFrom: effective, isTest: false }, select: { id: true } });
    if (same) return ok({ id: same.id });
    const rate = await prisma.pondRate.create({
      data: { pondId: input.pondId, type: input.type, amount: input.amount, effectiveFrom: effective }
    });
    await audit('PondRate', rate.id, 'create', g.userId, null, rate);
    revalidatePath('/ponds');
    return ok({ id: rate.id });
  } catch (e) { return err('db_error', 'Internal error'); }
}

export async function forceEndResting(pondId: string, reason: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');
  const why = String(reason ?? '').trim();
  if (why.length < 5) return err('validation', 'Give a reason (at least 5 characters)');

  try {
    const pond = await prisma.pond.findFirst({ where: { id: pondId, site: { farmId: g.farmId } }, select: { id: true, siteId: true, status: true, restingUntil: true } });
    if (!pond) return err('not_found', 'Pond not found');
    if (!(await canReachSite(pond.siteId))) return err('forbidden', 'This pond is not in your scope');
    if (pond.status !== 'RESTING') return err('conflict', 'This pond is not resting.');
    await prisma.pond.update({ where: { id: pondId }, data: { status: 'ACTIVE', restingUntil: null } });
    await audit('Pond', pondId, 'force_end_resting', g.userId, { status: pond.status, restingUntil: pond.restingUntil }, { reason: why });
    revalidatePath('/ponds');
    return ok({ id: pondId });
  } catch (e) { return err('db_error', 'Internal error'); }
}
