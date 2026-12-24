import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { submitLog } from '@/server/services/daily-log.service';
import { FEED_REASONS } from '@/lib/automation/feed-plan';

export const runtime = 'nodejs';

const schema = z.object({
  batchId: z.string(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'), meal: z.enum(['AM', 'PM']),
  feedProductId: z.string().optional(),
  feedActualKg: z.number().nonnegative().max(1000),
  ph: z.number().min(0).max(14).optional(),
  tanMgL: z.number().nonnegative().max(100).optional(),
  doMgL: z.number().nonnegative().max(30).optional(),
  flowHp: z.number().nonnegative().optional(),
  waterTempC: z.number().min(5).max(42).optional(),
  deaths: z.number().int().nonnegative().max(50000).default(0),
  notes: z.string().max(500).optional(),
  feedReason: z.enum(FEED_REASONS).optional(),
  confirmDeaths: z.boolean().optional(),
  photoUrl: z.string().url().startsWith("https://res.cloudinary.com/").optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });
  try {
    const data = await submitLog(p.data, scope.userId, scope.siteIds);
    return NextResponse.json(data);
  } catch (e) {
    return apiError(e);
  }
}
