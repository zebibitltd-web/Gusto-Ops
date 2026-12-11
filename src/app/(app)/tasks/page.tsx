import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { TaskList, type TaskItem } from '@/app/components/TaskList';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function TasksPage({ 
  searchParams 
}: { 
  searchParams: Promise<{ filter?: string }> 
}) {
  const { filter } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const currentFilter = filter || 'open';
  
  let statusFilter: any = { in: ['PENDING', 'IN_PROGRESS'] };
  if (currentFilter === 'overdue') statusFilter = 'OVERDUE';
  if (currentFilter === 'completed') statusFilter = 'COMPLETED';
  if (currentFilter === 'skipped') statusFilter = 'SKIPPED';
  if (currentFilter === 'all') statusFilter = { not: undefined };

  const tasks = await prisma.task.findMany({
    where: { siteId: { in: scope.siteIds }, status: statusFilter },
    include: { pond: { select: { code: true } }, site: { select: { code: true } } },
    orderBy: { dueAt: 'asc' },
    take: 100,
  });

  const items: TaskItem[] = tasks.map(t => ({
    id: t.id, title: t.title, description: t.description,
    dueAt: t.dueAt.toISOString(), status: t.status, type: t.type,
    pondCode: t.pond ? t.pond.code : null, siteCode: t.site.code,
  }));

  const tabs = [
    { id: 'open', label: 'Open' },
    { id: 'overdue', label: 'Overdue' },
    { id: 'completed', label: 'Completed' },
    { id: 'skipped', label: 'Skipped' },
    { id: 'all', label: 'All Tasks' },
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header flex-col sm:flex-row items-start sm:items-center gap-4">
        <div>
          <h1 className="page-title">Tasks</h1>
          <p className="page-subtitle">Operations across all your sites</p>
        </div>
        {scope.role !== 'FARM_HAND' && <Link href="/tasks/new" className="btn w-full sm:w-auto">+ New Task</Link>}
      </div>

      <div className="flex gap-2 border-b border-slate-200 pb-2 mb-4 overflow-x-auto">
        {tabs.map(t => (
          <Link 
            key={t.id} 
            href={`/tasks?filter=${t.id}`}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${currentFilter === t.id ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <TaskList tasks={items} />
    </div>
  );
}