import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordBuyerPayment } from '@/server/services/sale.service';
import { revalidatePath } from 'next/cache';

export const runtime = 'nodejs';

const schema = z.object({
  buyerId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amount: z.number().positive().max(1e11),
  method: z.string().min(1).max(30), reference: z.string().max(100).optional(), confirmDuplicate: z.boolean().optional(),
});

/** Manager/Owner: one payment from a buyer, spread over their open invoices, oldest due first. */
export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });
  try {
    const r = await recordBuyerPayment({ ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined }, scope.userId, scope.farmId, scope.siteIds);
    revalidatePath(`/buyers/${p.data.buyerId}`); revalidatePath('/buyers'); revalidatePath('/sales'); revalidatePath('/analytics'); revalidatePath('/dashboard');
    return NextResponse.json({ count: r.allocations.length, allocations: r.allocations });
  } catch (e) {
    return apiError(e);
  }
}
