import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { createBatch } from '@/server/services/batch.service';

export const runtime = 'nodejs';

const schema = z.object({
  pondId: z.string(),
  stockingDate: z.string(),
  fingerlingsStocked: z.number().int().positive(),
  avgStartWeightG: z.number().positive(),
  feedProductId: z.string(),
  parentBatchId: z.string().optional(),
  forceOverrideResting: z.boolean().optional(),
  restingOverrideReason: z.string().trim().max(300).optional(),
  stage: z.enum(['NURSERY', 'GROW_OUT']).optional(),
  targetWeightG: z.number().positive().max(5000).optional(),
  targetCycleDays: z.number().int().min(7).max(400).optional(),
  lotId: z.string().trim().max(60).optional(),
  hatchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  supplierName: z.string().trim().max(80).optional(),
  purchasePricePerFish: z.number().min(0).max(100000).optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await createBatch(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
