'use server';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';
import { ok, err, type ActionResult } from '@/lib/types/action-result';
import { revalidatePath } from 'next/cache';
import { parseCsv } from '@/lib/csv';

const MAX_ROWS = 500;

/** Parse, validate every row first, then write all or nothing. Names already on file are skipped, not duplicated. */
function readRows(csvText: string): { rows: string[][]; error?: string } {
  const all = parseCsv(String(csvText ?? ''));
  if (all.length < 2) return { rows: [], error: 'CSV must have a header row and at least one data row' };
  if (all.length > MAX_ROWS + 1) return { rows: [], error: `Import at most ${MAX_ROWS} rows at a time` };
  return { rows: all.slice(1) };
}

const fail = (errors: string[]): ActionResult<{ count: number; skipped: number }> => err('validation', `Nothing was imported. ${errors.slice(0, 5).join(' ')}${errors.length > 5 ? ` (+${errors.length - 5} more)` : ''}`);

export async function importBuyers(csvText: string): Promise<ActionResult<{ count: number; skipped: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const { rows, error } = readRows(csvText);
  if (error) return err('validation', error);

  const BUYER_TYPES = ['wholesaler', 'retailer', 'restaurant', 'institution', 'consumer'];
  const errors: string[] = [];
  const clean: { name: string; type: string; phone: string | null; creditLimit: number }[] = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    const [name, type, phone, limit] = r;
    if (!name) { errors.push(`Row ${line}: name is missing.`); return; }
    if (type && !BUYER_TYPES.includes(type.toLowerCase())) { errors.push(`Row ${line}: type "${type}" is not one of ${BUYER_TYPES.join(', ')}.`); return; }
    const credit = limit ? Number(limit.replace(/[₦,\s]/g, '')) : 0;
    if (!Number.isFinite(credit) || credit < 0) { errors.push(`Row ${line}: credit limit "${limit}" is not a number.`); return; }
    clean.push({ name, type: (type || 'wholesaler').toLowerCase(), phone: phone || null, creditLimit: credit });
  });
  if (errors.length) return fail(errors);

  const existing = new Set((await prisma.buyer.findMany({ where: { farmId: scope.farmId }, select: { name: true } })).map(b => b.name.trim().toLowerCase()));
  const seen = new Set<string>();
  const toCreate = clean.filter(b => { const k = b.name.toLowerCase(); if (existing.has(k) || seen.has(k)) return false; seen.add(k); return true; });
  await prisma.$transaction(toCreate.map(b => prisma.buyer.create({ data: { farmId: scope.farmId, ...b } })));
  const result = { count: toCreate.length, skipped: clean.length - toCreate.length };
  await audit('Buyer', 'bulk', 'import', scope.userId, null, result);
  revalidatePath('/admin/buyers'); revalidatePath('/buyers');
  return ok(result);
}

export async function importVendors(csvText: string): Promise<ActionResult<{ count: number; skipped: number }>> {
  const scope = await getSessionScope();
  if (!scope) return err('unauthorized', 'Sign in');
  if (scope.role === 'FARM_HAND') return err('forbidden', 'Manager or Owner only');
  const { rows, error } = readRows(csvText);
  if (error) return err('validation', error);

  const VENDOR_TYPES = ['FINGERLING_SUPPLIER', 'FEED_SUPPLIER', 'MEDICATION', 'CHEMICALS', 'EQUIPMENT', 'TRANSPORT', 'ICE_PACKAGING', 'OTHER'];
  const errors: string[] = [];
  const clean: { name: string; type: string; phone: string | null }[] = [];
  rows.forEach((r, i) => {
    const line = i + 2;
    const [name, type, phone] = r;
    if (!name) { errors.push(`Row ${line}: name is missing.`); return; }
    if (type && !VENDOR_TYPES.includes(type.toUpperCase())) { errors.push(`Row ${line}: type "${type}" is not one of ${VENDOR_TYPES.join(', ')}.`); return; }
    clean.push({ name, type: (type || 'OTHER').toUpperCase(), phone: phone || null });
  });
  if (errors.length) return fail(errors);

  const existing = new Set((await prisma.vendor.findMany({ where: { farmId: scope.farmId }, select: { name: true } })).map(v => v.name.trim().toLowerCase()));
  const seen = new Set<string>();
  const toCreate = clean.filter(v => { const k = v.name.toLowerCase(); if (existing.has(k) || seen.has(k)) return false; seen.add(k); return true; });
  await prisma.$transaction(toCreate.map(v => prisma.vendor.create({ data: { farmId: scope.farmId, name: v.name, type: v.type as never, phone: v.phone, active: true } })));
  const result = { count: toCreate.length, skipped: clean.length - toCreate.length };
  await audit('Vendor', 'bulk', 'import', scope.userId, null, result);
  revalidatePath('/admin/vendors'); revalidatePath('/inputs');
  return ok(result);
}
