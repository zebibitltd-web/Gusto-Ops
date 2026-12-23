import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { audit } from '@/lib/audit';

export const runtime = 'nodejs';
const schema = z.object({ taskId: z.string() });

export async function POST(req: Request) {
  const scope = await getSessionScope();
  if (!scope) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (scope.role === 'FARM_HAND') return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });

  const task = await prisma.task.findUnique({ where: { id: p.data.taskId } });
  if (!task || !scope.siteIds.includes(task.siteId)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  // Four-eyes: whoever did the work cannot also approve it.
  if (task.completedById && task.completedById === scope.userId) {
    return NextResponse.json({ error: 'You cannot approve a task you completed yourself. Ask another manager or the owner.' }, { status: 403 });
  }

  if (task.status !== 'PENDING_VERIFICATION') {
    return NextResponse.json({ error: 'Only tasks pending approval can be approved.' }, { status: 409 });
  }

  const updated = await prisma.task.update({
    where: { id: p.data.taskId },
    data: { status: 'COMPLETED' },
  });
  await audit('Task', task.id, 'approve', scope.userId, { status: task.status }, { status: 'COMPLETED' });
  return NextResponse.json(updated);
}
