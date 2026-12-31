import { apiError } from '@/lib/api-error';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { recordCheckIn, recordCheckOut } from '@/server/services/attendance.service';
import { revalidatePath } from 'next/cache';

export const runtime = 'nodejs';

const schema = z.object({ kind: z.enum(['in', 'out']), at: z.string().max(40).optional() });

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });
  try {
    const log = p.data.kind === 'in' ? await recordCheckIn(scope, p.data.at) : await recordCheckOut(scope, p.data.at);
    revalidatePath('/dashboard'); revalidatePath('/team/performance');
    return NextResponse.json({ id: log.id });
  } catch (e) {
    return apiError(e);
  }
}
