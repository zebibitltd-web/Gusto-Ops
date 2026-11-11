import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';

const schema = z.object({
  taskId: z.string(),
  notes: z.string().max(1000).optional(),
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

  if (task.status === 'COMPLETED') {
    return NextResponse.json({ error: 'Task already completed' }, { status: 409 });
  }
  if (task.status === 'SKIPPED') {
    return NextResponse.json({ error: 'Task was skipped' }, { status: 409 });
  }

  if (task.assignedToId && task.assignedToId !== scope.userId) {
    if (scope.role === 'FARM_HAND') {
      return NextResponse.json({ error: 'This task is assigned to someone else' }, { status: 403 });
    }
  }

  const updated = await prisma.task.update({
    where: { id: p.data.taskId },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(),
      completedById: scope.userId,
      notes: p.data.notes ?? task.notes,
      photoUrl: p.data.photoUrl ?? task.photoUrl,
    },
  });

  await audit('Task', updated.id, 'complete', scope.userId, task, updated);

  return NextResponse.json(updated);
}
