import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { TaskForm } from '@/app/components/forms/TaskForm';
import { daysBetween } from '@/lib/utils/date';

export const dynamic = 'force-dynamic';

export default async function NewTaskPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/tasks');

  const [sites, ponds, batches, users, activeTasks] = await Promise.all([
    prisma.site.findMany({ where: { id: { in: scope.siteIds } }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } }),
    prisma.pond.findMany({ where: { siteId: { in: scope.siteIds } }, orderBy: { code: 'asc' }, select: { id: true, code: true, siteId: true } }),
    prisma.batch.findMany({
      where: { pond: { siteId: { in: scope.siteIds } }, status: { in: ['ACTIVE', 'HARVESTING'] } },
      include: { pond: { select: { code: true, id: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.user.findMany({ where: { farmId: scope.farmId, active: true }, select: { id: true, name: true, role: true, siteId: true }, orderBy: { name: 'asc' } }),
    // NEW: Fetch active tasks for the dependency dropdown
    prisma.task.findMany({ 
      where: { siteId: { in: scope.siteIds }, status: { in: ['PENDING', 'IN_PROGRESS', 'OVERDUE'] } }, 
      select: { id: true, title: true }, 
      orderBy: { dueAt: 'asc' },
      take: 50
    }),
  ]);

  return (
    <div className="space-y-4 max-w-2xl animate-fade-in">
      <Link href="/tasks" className="text-sm text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">
        ← Tasks
      </Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">New task</h1>
          <p className="page-subtitle">Create an operational task for your team</p>
        </div>
      </div>
      <TaskForm
        mode="create"
        defaultSiteId={scope.siteId}
        sites={sites}
        ponds={ponds}
        batches={batches.map(b => ({ id: b.id, pondId: b.pond.id, label: `${b.pond.code} · Day ${daysBetween(b.stockingDate, new Date()) + 1}` }))}
        users={users}
        activeTasks={activeTasks} // <-- PASSED HERE
      />
    </div>
  );
}
