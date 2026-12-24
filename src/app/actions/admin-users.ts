'use server';
import { z } from 'zod';
import { isWeakPin } from '@/lib/pin-rules';
import bcrypt from 'bcryptjs';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { formatPhone } from '@/lib/utils/phone';

async function requireOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

export async function createUser(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  
  const p = z.object({ 
    name: z.string().min(1).max(120), 
    phone: z.string().min(6).max(20), 
    role: z.enum(['OWNER', 'MANAGER', 'FARM_HAND']), 
    pin: z.string().min(4).max(12), 
    siteId: z.string().optional().nullable(), 
    whatsappPhone: z.string().max(20).optional().nullable()
  }).safeParse(input);
  
  if (!p.success) return err('validation', p.error.issues[0].message);
  
  const formattedPhone = formatPhone(p.data.phone);
  if (!formattedPhone) return err('validation', 'Invalid phone number');
  if (isWeakPin(p.data.pin)) return err('validation', 'Choose a PIN that is not a repeated or sequential number');
  
  // Validate: Non-Owners MUST have a site
  if (p.data.role !== 'OWNER') {
    if (!p.data.siteId) return err('validation', 'A Site is required for Managers and Farm Hands');
    const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
    if (!site) return err('not_found', 'Site not found in your farm');
  }

  try {
    const pinHash = await bcrypt.hash(p.data.pin, 10);
    
    // Build the user data object conditionally
    const userData: any = {
      farmId: g.farmId,
      name: p.data.name,
      phone: formattedPhone,
      role: p.data.role,
      pinHash,
      mustChangePin: true,
      whatsappPhone: p.data.whatsappPhone || null,
    };

    // Only assign a site if they are NOT an owner
    if (p.data.role !== 'OWNER') {
      userData.siteId = p.data.siteId;
    }

    const user = await prisma.user.create({ data: userData });
    
    // Assign site access
    if (p.data.role !== 'OWNER' && p.data.siteId) {
      await prisma.siteAccess.upsert({ 
        where: { userId_siteId: { userId: user.id, siteId: p.data.siteId } }, 
        update: {}, 
        create: { userId: user.id, siteId: p.data.siteId } 
      });
    }
    
    await audit('User', user.id, 'create', g.userId, null, { name: p.data.name, phone: formattedPhone, role: p.data.role });
    revalidatePath('/admin/users');
    return ok({ id: user.id });
  } catch (e: any) { 
    if (e.code === 'P2002') return err('conflict', 'Phone number already exists'); 
    return err('db_error', 'Internal error'); 
  }
}

export async function updateUser(input: { userId: string, name: string, siteId?: string | null, whatsappPhone?: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  
  const targetUser = await prisma.user.findUnique({ where: { id: input.userId, farmId: g.farmId } });
  if (!targetUser) return err('not_found', 'User not found');
  
  if (targetUser.role !== 'OWNER' && !input.siteId) {
    return err('validation', 'A Site is required for Managers and Farm Hands');
  }

  try {
    const updateData: any = { 
      name: input.name, 
      whatsappPhone: input.whatsappPhone || null 
    };
    
    if (targetUser.role !== 'OWNER') {
      updateData.siteId = input.siteId;
    }

    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: updateData });
    
    if (targetUser.role !== 'OWNER' && input.siteId) {
      await prisma.siteAccess.deleteMany({ where: { userId: input.userId } });
      await prisma.siteAccess.create({ data: {  userId: input.userId, siteId: input.siteId } });
    }
    
    await audit('User', input.userId, 'update_details', g.userId, null, input);
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) { 
    return err('db_error', 'Internal error'); 
  }
}

export async function toggleUserActive(input: { userId: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId && !input.active) return err('forbidden', 'Cannot deactivate your own account');
  try {
    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { sessionVersion: { increment: 1 },  active: input.active } });
    await audit('User', input.userId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function deleteUser(userId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (userId === g.userId) return err('forbidden', 'Cannot delete yourself');
  
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { _count: { select: { logs: true, checks: true, harvests: true, payments: true, memosSent: true } } } });
  if (!user || user.farmId !== g.farmId) return err('not_found', 'User not found');
  if (user._count.logs > 0 || user._count.checks > 0 || user._count.harvests > 0 || user._count.payments > 0 || user._count.memosSent > 0) {
    return err('conflict', 'Cannot delete a user with historical records. Deactivate them instead.');
  }

  try {
    await prisma.user.delete({ where: { id: userId } });
    await audit('User', userId, 'delete', g.userId, null, null);
    revalidatePath('/admin/users');
    return ok({ id: userId });
  } catch (e) { return err('db_error', 'Internal error'); }
}

export async function resetUserPin(input: { userId: string; newPin: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const p = z.object({ userId: z.string(), newPin: z.string().min(4).max(12) }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  if (isWeakPin(p.data.newPin)) return err('validation', 'Choose a PIN that is not a repeated or sequential number');
  try {
    const pinHash = await bcrypt.hash(p.data.newPin, 10);
    await prisma.user.update({ where: { id: p.data.userId, farmId: g.farmId }, data: { sessionVersion: { increment: 1 },  pinHash, mustChangePin: true } });
    await audit('User', p.data.userId, 'reset_pin', g.userId, null, null);
    return ok({ id: p.data.userId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}

export async function changeUserRole(input: { userId: string, role: 'OWNER' | 'MANAGER' | 'FARM_HAND' }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId) return err('forbidden', 'Cannot change your own role');
  
  try {
    const user = await prisma.user.findUnique({ where: { id: input.userId } });
    if (!user || user.farmId !== g.farmId) return err('not_found', 'User not found');

    // Never leave a farm with no active owner (that would lock everyone out of admin).
    if (user.role === 'OWNER' && input.role !== 'OWNER') {
      const otherOwners = await prisma.user.count({ where: { farmId: g.farmId, role: 'OWNER', active: true, id: { not: user.id } } });
      if (otherOwners === 0) return err('conflict', 'This is the only active Owner. Promote another Owner first.');
    }

    // If demoting an Owner to a site-based role, they need a site
    if (user.role === 'OWNER' && input.role !== 'OWNER' && !user.siteId) {
      return err('validation', 'Please edit the user and assign a site before changing their role from OWNER.');
    }

    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { sessionVersion: { increment: 1 },  role: input.role } });
    await audit('User', input.userId, 'change_role', g.userId, null, { role: input.role });
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) { return err('db_error', 'Internal error'); }
}
