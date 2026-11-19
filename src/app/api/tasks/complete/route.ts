import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

const schema = z.object({
  taskId: z.string(),
  notes: z.string().optional(),
  photoUrl: z.string().url().optional(),
});

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0].message }, { status: 400 });

  const task = await prisma.task.findUnique({ where: { id: p.data.taskId } });
  if (!task || !scope.siteIds.includes(task.siteId)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const updated = await prisma.task.update({
    where: { id: p.data.taskId },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(),
      completedById: scope.userId,
      notes: p.data.notes || task.notes,
      photoUrl: p.data.photoUrl || task.photoUrl,
    },
  });
  return NextResponse.json(updated);
}
