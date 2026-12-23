'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';

export async function importBuyers(csvText: string): Promise<ActionResult<{ count: number; skipped: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const lines = csvText.trim().split('\n').filter(l => l.trim());
  if (lines.length < 2) return err('validation', 'CSV must have a header and at least one row');

  if (lines.length > 501) return err('validation', 'Import at most 500 rows at a time');
  const BUYER_TYPES = ['wholesaler', 'retailer', 'restaurant', 'institution', 'consumer'];
  let count = 0;
  let skipped = 0;
  for (let i = 1; i < lines.length; i++) {
    const [name, type, phone, creditLimit] = lines[i].split(',').map(s => s.trim());
    if (!name) continue;
    if (type && !BUYER_TYPES.includes(type.toLowerCase())) { skipped++; continue; }
    
    await prisma.buyer.create({
      data: {
        farmId: scope.farmId,
        name,
        type: (type || 'wholesaler').toLowerCase(),
        phone: phone || null,
        creditLimit: Number(creditLimit) || 0,
      }
    }).then(() => { count++; }).catch(() => { skipped++; }); // duplicates are skipped, not counted
  }
  await audit('Buyer', 'bulk', 'import', scope.userId, null, { count, skipped });
  revalidatePath('/admin/buyers');
  return ok({ count, skipped });
}

export async function importVendors(csvText: string): Promise<ActionResult<{ count: number; skipped: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');

  const lines = csvText.trim().split('\n').filter(l => l.trim());
  if (lines.length > 501) return err('validation', 'Import at most 500 rows at a time');
  const VENDOR_TYPES = ['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER'];
  let count = 0;
  let skipped = 0;
  for (let i = 1; i < lines.length; i++) {
    const [name, type, phone] = lines[i].split(',').map(s => s.trim());
    if (!name) continue;
    if (type && !VENDOR_TYPES.includes(type.toUpperCase())) { skipped++; continue; }
    
    await prisma.vendor.create({
      data: {
        farmId: scope.farmId,
        name,
        type: ((type || 'OTHER').toUpperCase() as any),
        phone: phone || null,
        active: true,
      }
    }).then(() => { count++; }).catch(() => { skipped++; });
  }
  await audit('Vendor', 'bulk', 'import', scope.userId, null, { count, skipped });
  revalidatePath('/admin/vendors');
  return ok({ count, skipped });
}
