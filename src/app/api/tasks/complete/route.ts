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

  const task = await prisma.task.findUnique({ 
    where: { id: p.data.taskId },
    include: { batch: { select: { stockingDate: true } }, dependsOn: { select: { title: true, status: true } } }
  });

  if (!task || !scope.siteIds.includes(task.siteId)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  if (['COMPLETED', 'SKIPPED', 'PENDING_VERIFICATION'].includes(task.status)) {
    return NextResponse.json({ error: 'This task has already been submitted or finished.' }, { status: 409 });
  }

  // Dependencies were stored but never enforced.
  if (task.dependsOn && !['COMPLETED', 'SKIPPED'].includes(task.dependsOn.status)) {
    return NextResponse.json({ error: `Complete "${task.dependsOn.title}" first.` }, { status: 409 });
  }

  // Prevent early completion of WEIGH tasks
  if (task.type === 'WEIGH' && task.batch) {
    const daysSinceStocking = Math.floor((new Date().getTime() - new Date(task.batch.stockingDate).getTime()) / 86400000);
    const match = task.title.match(/Day (\d+)/);
    const targetDay = match ? parseInt(match[1]) : 0;

    if (targetDay > 0 && daysSinceStocking < targetDay - 2) {
      return NextResponse.json({ 
        error: `Cannot complete this task early. The batch is on Day ${daysSinceStocking}, but this task targets Day ${targetDay}.` 
      }, { status: 400 });
    }
  }

  // NEW: Auto-approve for Managers and Owners
  const isManager = scope.role === 'OWNER' || scope.role === 'MANAGER';
  const newStatus = isManager ? 'COMPLETED' : 'PENDING_VERIFICATION';

  const updated = await prisma.task.update({
    where: { id: p.data.taskId },
    data: {
      status: newStatus,
      completedAt: new Date(),
      completedById: scope.userId,
      notes: p.data.notes || task.notes,
      photoUrl: p.data.photoUrl || task.photoUrl,
    },
  });
  return NextResponse.json(updated);
}
