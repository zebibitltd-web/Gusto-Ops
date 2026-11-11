import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { onboardBatch } from '@/server/services/batch.service';

export const runtime = 'nodejs';

const schema = z.object({
  meanWeightG: z.number().positive(),
  survivors: z.number().int().positive(),
  priorFeedKg: z.number().nonnegative().optional(),
  priorDeaths: z.number().int().nonnegative().optional(),
  priorRevenue: z.number().nonnegative().optional(),
  notes: z.string().max(500).optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  try {
    const data = await onboardBatch({ batchId: id, ...p.data }, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e.status ?? 500 });
  }
}
