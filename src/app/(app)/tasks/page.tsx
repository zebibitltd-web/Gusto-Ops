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

  const isHand = scope.role === 'FARM_HAND';
  // Farm hands cannot approve, so the Pending Approval tab is hidden from them.
  const currentFilter = isHand && filter === 'verify' ? 'open' : (filter || 'open');
  const threeDaysFromNow = new Date();
  threeDaysFromNow.setDate(threeDaysFromNow.getDate() + 3);

  const baseWhere: any = { siteId: { in: scope.siteIds } };
  const activeWhere = { ...baseWhere, dueAt: { lte: threeDaysFromNow } };

  let whereClause: any = activeWhere;
  if (currentFilter === 'open') whereClause.status = { in: ['PENDING', 'IN_PROGRESS'] };
  if (currentFilter === 'overdue') whereClause.status = 'OVERDUE';
  if (currentFilter === 'verify') whereClause.status = 'PENDING_VERIFICATION';
  if (currentFilter === 'completed') whereClause = { ...baseWhere, status: 'COMPLETED' };
  if (currentFilter === 'skipped') whereClause = { ...baseWhere, status: 'SKIPPED' };
  if (currentFilter === 'all') whereClause = baseWhere;

  const [tasks, openCount, overdueCount, verifyCount, completedCount] = await Promise.all([
    prisma.task.findMany({
      where: whereClause,
      include: { pond: { select: { code: true } }, site: { select: { code: true } } },
      orderBy: { dueAt: 'asc' },
      take: 100,
    }),
    prisma.task.count({ where: { ...activeWhere, status: { in: ['PENDING', 'IN_PROGRESS'] } } }),
    prisma.task.count({ where: { ...activeWhere, status: 'OVERDUE' } }),
    prisma.task.count({ where: { ...baseWhere, status: 'PENDING_VERIFICATION' } }),
    prisma.task.count({ where: { ...baseWhere, status: 'COMPLETED' } }),
  ]);

  const items: TaskItem[] = tasks.map(t => ({
    id: t.id, title: t.title, description: t.description,
    dueAt: t.dueAt.toISOString(), status: t.status, type: t.type,
    pondCode: t.pond ? t.pond.code : null, siteCode: t.site.code,
  }));

  const allTabs = [
    { id: 'open', label: 'Open', count: openCount },
    { id: 'overdue', label: 'Overdue', count: overdueCount },
    { id: 'verify', label: 'Pending Approval', count: verifyCount },
    { id: 'completed', label: 'Completed', count: completedCount },
    { id: 'all', label: 'All Tasks', count: null },
  ];
  const tabs = isHand ? allTabs.filter(t => t.id !== 'verify') : allTabs;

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
            className={`flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${currentFilter === t.id ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            {t.label}
            {t.count !== null && t.count > 0 && (
              <span className={`px-2 py-0.5 rounded-full text-xs ${currentFilter === t.id ? 'bg-teal-200 text-teal-800' : 'bg-slate-200 text-slate-600'}`}>
                {t.count}
              </span>
            )}
          </Link>
        ))}
      </div>

      <TaskList tasks={items} role={scope.role} />
    </div>
  );
}
