import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordPayment } from '@/server/services/sale.service';

export const runtime = 'nodejs';

const schema = z.object({
  saleId: z.string(),
  date: z.string(),
  amount: z.number().positive(),
  method: z.string(),
  reference: z.string().optional(),
  confirmDuplicate: z.boolean().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await recordPayment(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId,
      scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}
