import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { computeCloseOut } from '@/server/services/closeout.service';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(),
  wastageKg: z.number().nonnegative().default(0),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await computeCloseOut(p.data.batchId, scope.userId, scope.siteIds, p.data.wastageKg);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
