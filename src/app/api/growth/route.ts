import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { submitGrowth } from '@/server/services/growth.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  dayNumber: z.number().int().positive(),
  weights: z.array(z.number().positive().max(5000)).min(10).max(300).optional(),
  bulk: z.object({ count: z.number().int().min(20).max(5000), totalG: z.number().positive() }).optional(),
  bulkSamples: z.array(z.object({ count: z.number().int().min(20).max(5000), totalG: z.number().positive() })).min(1).max(10).optional(),
  confirm: z.boolean().optional(),
  deathsToDate: z.number().int().nonnegative(),
}).refine(v => !!v.weights || !!v.bulk || !!v.bulkSamples, { message: 'Enter individual weights or a bulk sample' });

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await submitGrowth(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}
