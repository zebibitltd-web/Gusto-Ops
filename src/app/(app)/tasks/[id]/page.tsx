import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { TaskDetailClient } from './TaskDetailClient';

export const dynamic = 'force-dynamic';

export default async function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const task = await prisma.task.findUnique({
    where: { id },
    include: {
      pond: { select: { code: true } },
      site: { select: { code: true, name: true } },
      batch: { select: { id: true, pond: { select: { code: true } } } },
      assignedTo: { select: { id: true, name: true, role: true } },
      completedBy: { select: { name: true } },
      createdBy: { select: { name: true } },
      template: { select: { title: true, recurrence: true, intervalDays: true, dayOfWeek: true } },
    },
  });
  if (!task || !scope.siteIds.includes(task.siteId)) notFound();

  const [users, auditLogs] = await Promise.all([
    prisma.user.findMany({
      where: { siteId: task.siteId, active: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: 'asc' },
    }),
    prisma.auditLog.findMany({
      where: { entity: 'Task', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
  ]);

  const canManage = scope.role === 'OWNER' || scope.role === 'MANAGER';
  const isAssignedToMe = task.assignedToId === scope.userId;
  const canComplete = (canManage || isAssignedToMe) && (task.status === 'PENDING' || task.status === 'OVERDUE' || task.status === 'IN_PROGRESS');

  return (
    <div className="space-y-4 max-w-3xl animate-fade-in">
      <Link href="/tasks" className="text-sm text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
        ← Tasks
      </Link>
      <TaskDetailClient
        task={{
          id: task.id,
          title: task.title,
          description: task.description,
          type: task.type,
          status: task.status,
          dueAt: task.dueAt.toISOString(),
          assignedToId: task.assignedToId,
          assignedToName: task.assignedTo?.name ?? null,
          pondCode: task.pond?.code ?? null,
          siteCode: task.site.code,
          siteName: task.site.name,
          batchId: task.batch?.id ?? null,
          batchPondCode: task.batch?.pond.code ?? null,
          completedByName: task.completedBy?.name ?? null,
          completedAt: task.completedAt ? task.completedAt.toISOString() : null,
          notes: task.notes,
          photoUrl: task.photoUrl,
          createdByName: task.createdBy?.name ?? null,
          createdAt: task.createdAt.toISOString(),
          updatedAt: task.updatedAt.toISOString(),
          templateTitle: task.template?.title ?? null,
        }}
        users={users.map(u => ({ id: u.id, name: u.name, role: u.role }))}
        auditLogs={auditLogs.map(a => ({
          id: a.id,
          action: a.action,
          userId: a.userId,
          createdAt: a.createdAt.toISOString(),
        }))}
        canManage={canManage}
        canComplete={canComplete}
      />
    </div>
  );
}
