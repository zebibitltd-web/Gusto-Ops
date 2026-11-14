#!/usr/bin/env bash
set -euo pipefail

echo "▶ Fixing TypeScript errors..."

# 1. Fix sale.service.ts (Restore recordPayment)
cat > src/server/services/sale.service.ts << 'EOF_SALE'
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import crypto from 'crypto';

export async function createSale(input: any, userId: string, siteIds: string[], userRole: string) {
  const batch = await prisma.batch.findUnique({ where: { id: input.batchId }, include: { pond: true } });
  if (!batch) throw Object.assign(new Error('Batch not found'), { status: 404 });
  if (!siteIds.includes(batch.pond.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });

  const buyer = await prisma.buyer.findUnique({ where: { id: input.buyerId } });
  if (!buyer) throw Object.assign(new Error('Buyer not found'), { status: 404 });
  
  const outstanding = await prisma.sale.aggregate({
    where: { buyerId: buyer.id, status: { in: ['UNPAID', 'PARTIAL', 'OVERDUE'] } },
    _sum: { totalAmount: true, paidAmount: true }
  });
  const currentDebt = (outstanding._sum.totalAmount ?? 0) - (outstanding._sum.paidAmount ?? 0);
  const saleTotal = input.lines.reduce((a: number, l: any) => a + l.weightKg * l.unitPrice, 0);

  if (buyer.creditLimit > 0 && (currentDebt + saleTotal) > buyer.creditLimit) {
    throw Object.assign(new Error(`Credit limit exceeded. Limit: ₦${buyer.creditLimit}, Current Debt: ₦${currentDebt}`), { status: 400 });
  }

  const needsApproval = userRole === 'FARM_HAND';
  const dueDate = new Date(input.date);
  dueDate.setDate(dueDate.getDate() + input.paymentTermsDays);
  const invoiceNo = `INV-${input.batchId.slice(0, 6).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const initialStatus = needsApproval ? 'PENDING_APPROVAL' : (input.paymentTermsDays === 0 ? 'PAID' : 'UNPAID');
  const initialPaid = (!needsApproval && input.paymentTermsDays === 0) ? saleTotal : 0;

  return await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.create({
      data: {
        clientId: input.clientId ?? null, batchId: input.batchId, harvestId: input.harvestId ?? null,
        buyerId: input.buyerId, invoiceNo, date: new Date(input.date), dueDate, totalAmount: saleTotal,
        paidAmount: initialPaid, paymentTermsDays: input.paymentTermsDays, status: initialStatus,
        lines: { create: input.lines.map((l: any) => ({ ...l, lineTotal: l.weightKg * l.unitPrice })) },
      },
    });
    if (!needsApproval && input.paymentTermsDays === 0) {
      await tx.payment.create({
        data: { clientId: input.clientId ? `${input.clientId}-cash` : null, saleId: sale.id, date: new Date(input.date), amount: saleTotal, method: 'cash', recordedById: userId },
      });
    }
    await audit('Sale', sale.id, 'create', userId, null, sale, undefined, tx);
    return sale;
  });
}

export async function recordPayment(input: any, userId: string, siteIds: string[]) {
  return await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ paidAmount: number; totalAmount: number; siteId: string; status: string }>>`
      SELECT s."paidAmount", s."totalAmount", p."siteId", s.status::text
      FROM "Sale" s JOIN "Batch" b ON b.id = s."batchId" JOIN "Pond" p ON p.id = b."pondId"
      WHERE s.id = ${input.saleId} FOR UPDATE OF s
    `;
    const sale = rows[0];
    if (!sale) throw Object.assign(new Error('Sale not found'), { status: 404 });
    if (!siteIds.includes(sale.siteId)) throw Object.assign(new Error('Forbidden'), { status: 403 });
    if (sale.status === 'PENDING_APPROVAL' || sale.status === 'REJECTED') throw Object.assign(new Error('Cannot pay an unapproved sale'), { status: 400 });
    if (sale.paidAmount + input.amount > sale.totalAmount + 0.01) throw Object.assign(new Error('Payment exceeds invoice balance'), { status: 400 });

    if (input.clientId) {
      const existing = await tx.payment.findUnique({ where: { clientId: input.clientId } });
      if (existing) return existing;
    }

    const p = await tx.payment.create({
      data: {
        clientId: input.clientId ?? null, saleId: input.saleId, date: new Date(input.date), amount: input.amount,
        method: input.method, reference: input.reference, recordedById: userId,
      },
    });
    const newPaid = sale.paidAmount + input.amount;
    const status = newPaid >= sale.totalAmount - 0.01 ? 'PAID' : 'PARTIAL';
    await tx.sale.update({ where: { id: input.saleId }, data: { paidAmount: newPaid, status } });
    await audit('Payment', p.id, 'create', userId, null, p, undefined, tx);
    return p;
  });
}
EOF_SALE

# 2. Fix admin-users.ts (Restore missing functions & fix types)
cat > src/app/actions/admin-users.ts << 'EOF_ADMINUSERS'
'use server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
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

const createSchema = z.object({
  name: z.string().min(1).max(120), phone: z.string().min(6).max(20),
  role: z.enum(['OWNER', 'MANAGER', 'FARM_HAND']), pin: z.string().min(4).max(12),
  siteId: z.string().min(1), whatsappPhone: z.string().max(20).optional(),
});

export async function createUser(input: unknown): Promise<ActionResult<{ id: string }>> {
  const g = await requireOwner();
  if ('error' in g) return err(g.error, g.error === 'forbidden' ? 'Owner only' : 'Sign in');

  const p = createSchema.safeParse(input);
  if (!p.success) return err('validation', p.error.issues[0].message);

  const site = await prisma.site.findFirst({ where: { id: p.data.siteId, farmId: g.farmId } });
  if (!site) return err('not_found', 'Site not found in your farm');

  try {
    const pinHash = await bcrypt.hash(p.data.pin, 10);
    const user = await prisma.user.create({
      data: {
        farmId: g.farmId, siteId: p.data.siteId, name: p.data.name, phone: p.data.phone,
        role: p.data.role, pinHash, mustChangePin: true, whatsappPhone: p.data.whatsappPhone ?? null,
      },
    });
    if (p.data.role !== 'OWNER') {
      await prisma.siteAccess.upsert({
        where: { userId_siteId: { userId: user.id, siteId: p.data.siteId } },
        update: {}, create: { userId: user.id, siteId: p.data.siteId },
      });
    }
    await audit('User', user.id, 'create', g.userId, null, { name: p.data.name, phone: p.data.phone, role: p.data.role });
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
    const user = await prisma.user.update({ where: { id: input.userId, farmId: g.farmId }, data: { role: input.role } });
    await audit('User', user.id, 'change_role', g.userId, null, { role: input.role });
    revalidatePath('/admin/users');
    return ok({ id: user.id });
  } catch (e: any) {
    if (e.code === 'P2025') return err('not_found', 'User not found');
    return err('db_error', 'Internal error');
  }
}
EOF_ADMINUSERS

# 3. Fix admin-vendors.ts (Restore missing function & fix types)
cat > src/app/actions/admin-vendors.ts << 'EOF_VENDOR'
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
EOF_VENDOR

# 4. Fix admin-feed-products.ts (Fix types)
cat > src/app/actions/admin-feed-products.ts << 'EOF_FEED'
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
EOF_FEED

echo "▶ Running typecheck..."
npm run typecheck
echo "✓ Fixed."