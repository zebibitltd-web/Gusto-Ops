import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordHarvest } from '@/server/services/harvest.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  date: z.string(),
  type: z.enum(['PARTIAL', 'FINAL']),
  method: z.string().optional(),
  fishCount: z.number().int().positive().optional(),
  liveWeightKg: z.number().positive(),
  deliveredWeightKg: z.number().positive().optional(),
  harvestMortalityCount: z.number().int().nonnegative().optional(),
  cullWeightKg: z.number().nonnegative().optional(),
  confirmDuplicate: z.boolean().optional(),
  confirmWeight: z.boolean().optional(),
  photoUrl: z.string().url().startsWith("https://res.cloudinary.com/").optional(),
  lines: z.array(z.object({
    gradeCode: z.string().min(1),
    count: z.number().int().nonnegative(),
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
    const data = await recordHarvest(
      { ...p.data, clientId: req.headers.get('Idempotency-Key') ?? undefined },
      scope.userId, scope.siteIds,
    );
    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}
