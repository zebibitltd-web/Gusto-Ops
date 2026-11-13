import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { createSale } from '@/server/services/sale.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  buyerId: z.string(),
  harvestId: z.string().optional(),
  date: z.string(),
  paymentTermsDays: z.number().int().min(0).max(365),
  lines: z.array(z.object({
    gradeCode: z.string(),
    weightKg: z.number().positive(),
    unitPrice: z.number().positive(),
  })).min(1),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await createSale(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId, scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
