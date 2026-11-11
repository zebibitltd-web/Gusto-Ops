import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { submitGrowth } from '@/server/services/growth.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  dayNumber: z.number().int().positive(),
  weights: z.array(z.number().positive()).min(10).max(100),
  deathsToDate: z.number().int().nonnegative(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await submitGrowth(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
