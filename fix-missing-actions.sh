#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "▶ Restoring full action files with all existing + new functions..."

# ============================================================
# 1. admin-farms.ts — createSite, createPond, toggleSiteActive, deletePond
# ============================================================
cat > src/app/actions/admin-farms.ts << 'EOF_FARMS'
'use server';
import { z } from 'zod';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

async function requireOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

async function requireManagerOrOwner(): Promise<{ error: 'unauthorized' | 'forbidden' } | { userId: string, farmId: string }> {
  const session = await auth();
  if (!session?.user) return { error: 'unauthorized' };
  if (session.user.role !== 'OWNER' && session.user.role !== 'MANAGER') return { error: 'forbidden' };
  return { userId: session.user.id, farmId: session.user.farmId };
}

// --- SITES ---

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
    revalidatePath('/ponds');
    return ok({ id: site.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Site code already exists');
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

// --- PONDS ---

export async function createPond(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  const schema = z.object({
    siteId: z.string(),
    code: z.string().min(1).max(20),
    lengthFt: z.number().positive(),
    widthFt: z.number().positive(),
    depthFt: z.number().positive(),
  });
  const p = schema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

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
    revalidatePath('/ponds');
    return ok({ id: pond.id });
  } catch (e: any) {
    if (e.code === 'P2002') return err('conflict', 'Pond code already exists in this site');
    return err('db_error', 'Internal error');
  }
}

export async function deletePond(pondId: string): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  const pond = await prisma.pond.findFirst({
    where: { id: pondId, site: { farmId: g.farmId } },
    include: { _count: { select: { batches: true } } }
  });

  if (!pond) return err('not_found', 'Pond not found');
  if (pond._count.batches > 0) return err('conflict', 'Cannot delete a pond that has history of batches.');

  try {
    await prisma.pond.delete({ where: { id: pondId } });
    await audit('Pond', pondId, 'delete', g.userId, null, null);
    revalidatePath('/ponds');
    revalidatePath('/admin/farms');
    return ok({ id: pondId });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}
EOF_FARMS

# ============================================================
# 2. admin-users.ts — createUser, toggleUserActive, resetUserPin, changeUserRole
# ============================================================
cat > src/app/actions/admin-users.ts << 'EOF_USERS'
'use server';
import { z } from 'zod';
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

const createSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().min(6).max(20),
  role: z.enum(['OWNER', 'MANAGER', 'FARM_HAND']),
  pin: z.string().min(4).max(12),
  siteId: z.string().min(1),
  whatsappPhone: z.string().max(20).optional(),
});

export async function createUser(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, g.error === 'forbidden' ? 'Owner only' : 'Sign in');

  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const formattedPhone = formatPhone(p.data.phone);
  if (!formattedPhone) return err('validation', 'Invalid phone number');

  const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
  if (!site) return err('not_found', 'Site not found in your farm');

  try {
    const pinHash = await bcrypt.hash(p.data.pin, 10);
    const user = await prisma.user.create({
      data: {
        farmId: g.farmId, siteId: p.data.siteId, name: p.data.name, phone: formattedPhone,
        role: p.data.role, pinHash, mustChangePin: true, whatsappPhone: p.data.whatsappPhone ?? null,
      },
    });
    if (p.data.role !== 'OWNER') {
      await prisma.siteAccess.upsert({
        where: { userId_siteId: { userId: user.id, siteId: p.data.siteId } },
        update: {}, create: { userId: user.id, siteId: p.data.siteId },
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

export async function toggleUserActive(input: { userId: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId && !input.active) return err('forbidden', 'Cannot deactivate your own account');
  try {
    await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { active: input.active } });
    await audit('User', input.userId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/admin/users');
    return ok({ id: input.userId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}

export async function resetUserPin(input: { userId: string; newPin: string }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  const p = z.object({ userId: z.string(), newPin: z.string().min(4).max(12) }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);
  try {
    const pinHash = await bcrypt.hash(p.data.newPin, 10);
    await prisma.user.update({ where: { id: p.data.userId, farmId: g.farmId }, data: { pinHash, mustChangePin: true } });
    await audit('User', p.data.userId, 'reset_pin', g.userId, null, null);
    return ok({ id: p.data.userId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}

export async function changeUserRole(input: { userId: string, role: 'OWNER' | 'MANAGER' | 'FARM_HAND' }): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, 'Owner only');
  if (input.userId === g.userId) return err('forbidden', 'Cannot change your own role');

  try {
    const user = await prisma.user.update({
      where: { id: input.userId, farmId: g.farmId },
      data: { role: input.role },
    });
    await audit('User', user.id, 'change_role', g.userId, null, { role: input.role });
    revalidatePath('/admin/users');
    return ok({ id: user.id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}
EOF_USERS

# ============================================================
# 3. buyers.ts — createBuyer, updateBuyerCredit, toggleBuyerActive
# ============================================================
cat > src/app/actions/buyers.ts << 'EOF_BUYERS'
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
  type: z.enum(['wholesaler', 'retailer', 'restaurant', 'institution', 'consumer']),
  phone: z.string().max(30).optional(),
  creditLimit: z.number().min(0).default(0),
});

export async function createBuyer(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  const p = createSchema.safeParse(input);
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
    revalidatePath('/admin/buyers');
    revalidatePath('/sales/new');
    return ok({ id: buyer.id });
  } catch (e) {
    return err('db_error', 'Internal error');
  }
}

export async function updateBuyerCredit(input: { buyerId: string; creditLimit: number }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  const p = z.object({ buyerId: z.string(), creditLimit: z.number().min(0) }).safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  try {
    await prisma.buyer.update({
      where: { id: p.data.buyerId, farmId: g.farmId },
      data: { creditLimit: p.data.creditLimit },
    });
    await audit('Buyer', p.data.buyerId, 'update_credit', g.userId, null, { creditLimit: p.data.creditLimit });
    revalidatePath('/buyers');
    return ok({ id: p.data.buyerId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Buyer not found');
    return err('db_error', 'Internal error');
  }
}

export async function toggleBuyerActive(input: { buyerId: string, active: boolean }): Promise<ActionResult<{ id: string }>> {
  const g = await requireManagerOrOwner();
  if ('error' in g) return err(g.error, 'Manager or Owner only');

  try {
    await prisma.buyer.update({
      where: { id: input.buyerId, farmId: g.farmId },
      data: { active: input.active },
    });
    await audit('Buyer', input.buyerId, input.active ? 'activate' : 'deactivate', g.userId, null, null);
    revalidatePath('/buyers');
    revalidatePath('/admin/buyers');
    return ok({ id: input.buyerId });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'Buyer not found');
    return err('db_error', 'Internal error');
  }
}
EOF_BUYERS

echo "✓ All 3 action files restored with complete function sets"
echo ""
echo "▶ Running typecheck..."
npm run typecheck