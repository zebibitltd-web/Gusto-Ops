import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { createSale } from '@/server/services/sale.service';
import { apiError } from '@/lib/api-error';

export const runtime = 'nodejs';

const schema = z.object({
  saleType: z.enum(['OWN_FARM', 'AGGREGATED', 'BROKERED']).default('OWN_FARM'),
  batchId: z.string().optional(),
  referralSiteId: z.string().optional(),
  brokerageFee: z.number().nonnegative().optional(),
  buyerId: z.string(),
  harvestId: z.string().optional(),
  date: z.string(),
  paymentTermsDays: z.number().int().min(0).max(365),
  confirmDuplicate: z.boolean().optional(),
  confirmWeight: z.boolean().optional(),
  oversellReason: z.string().max(300).optional(),
  pondSide: z.object({ fishCount: z.number().int().positive().optional(), harvestMortalityCount: z.number().int().nonnegative().optional() }).optional(),
  juvenile: z.object({
    fishCount: z.number().int().positive(),
    avgWeightG: z.number().positive(),
    pricePerFish: z.number().positive(),
    harvestMortalityCount: z.number().int().nonnegative().optional(),
  }).optional(),
  // Weight lines are priced per kg. Per-fish pricing is only reachable through `juvenile`, so a caller cannot send a forged per-fish line.
  lines: z.array(z.object({
    gradeCode: z.string(),
    weightKg: z.number().positive(),
    unitPrice: z.number().positive(),
  })),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await createSale(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId, scope.siteIds, scope.role
    );
    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}
