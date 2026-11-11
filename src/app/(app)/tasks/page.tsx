import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { redirect } from 'next/navigation';
import { TasksClient } from './TasksClient';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

type SP = Record<string, string | string[] | undefined>;
function str(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

const PAGE_SIZE = 25;

export default async function TasksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const params = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const tabRaw = str(params.tab) ?? 'open';
  const tab = ['open', 'pending', 'overdue', 'in_progress', 'completed', 'skipped', 'all'].includes(tabRaw) ? tabRaw : 'open';
  const pondId = str(params.pond);
  const type = str(params.type);
  const assignedToId = str(params.assignee);
  const search = str(params.q);
  const page = Math.max(1, parseInt(str(params.page) ?? '1', 10) || 1);

  const baseWhere: Prisma.TaskWhereInput = { siteId: { in: scope.siteIds } };
  const where: Prisma.TaskWhereInput = { ...baseWhere };

  if (tab === 'open') where.status = { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] };
  else if (tab === 'pending') where.status = 'PENDING';
  else if (tab === 'overdue') where.status = 'OVERDUE';
  else if (tab === 'in_progress') where.status = 'IN_PROGRESS';
  else if (tab === 'completed') where.status = 'COMPLETED';
  else if (tab === 'skipped') where.status = 'SKIPPED';

  if (pondId) where.pondId = pondId;
  if (type) where.type = type as any;
  if (assignedToId) where.assignedToId = assignedToId;
  if (search) where.title = { contains: search, mode: 'insensitive' };

  const [tasks, total, counts, sites, ponds, users] = await Promise.all([
    prisma.task.findMany({
      where,
      include: {
        pond: { select: { code: true } },
        site: { select: { code: true } },
        assignedTo: { select: { id: true, name: true, role: true } },
        completedBy: { select: { name: true } },
      },
      orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.task.count({ where }),
    Promise.all([
      prisma.task.count({ where: { ...baseWhere, status: { in: ['PENDING', 'OVERDUE', 'IN_PROGRESS'] } } }),
      prisma.task.count({ where: { ...baseWhere, status: 'PENDING' } }),
      prisma.task.count({ where: { ...baseWhere, status: 'OVERDUE' } }),
      prisma.task.count({ where: { ...baseWhere, status: 'IN_PROGRESS' } }),
      prisma.task.count({ where: { ...baseWhere, status: 'COMPLETED' } }),
      prisma.task.count({ where: { ...baseWhere, status: 'SKIPPED' } }),
      prisma.task.count({ where: baseWhere }),
    ]),
    prisma.site.findMany({ where: { id: { in: scope.siteIds } }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } }),
    prisma.pond.findMany({ where: { siteId: { in: scope.siteIds } }, include: { site: { select: { code: true } } }, orderBy: { code: 'asc' } }),
    prisma.user.findMany({ where: { farmId: scope.farmId, active: true }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' } }),
  ]);

  const [countOpen, countPending, countOverdue, countInProgress, countCompleted, countSkipped, countAll] = counts;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tasks</h1>
          <p className="page-subtitle">Operational task management across all sites and ponds</p>
        </div>
      </div>
      <TasksClient
        tasks={tasks.map(t => ({
          id: t.id, title: t.title, description: t.description,
          type: t.type, status: t.status, dueAt: t.dueAt.toISOString(),
          pondCode: t.pond?.code ?? null, siteCode: t.site.code,
          assignedToName: t.assignedTo?.name ?? null,
          completedByName: t.completedBy?.name ?? null,
        }))}
        counts={{
          open: countOpen, pending: countPending, overdue: countOverdue,
          in_progress: countInProgress, completed: countCompleted,
          skipped: countSkipped, all: countAll,
        }}
        tab={tab} page={page} pageSize={PAGE_SIZE} total={total}
        filters={{ pondId: pondId ?? '', type: type ?? '', assignee: assignedToId ?? '', q: search ?? '' }}
        sites={sites}
        ponds={ponds.map(p => ({ id: p.id, code: p.code, siteCode: p.site.code }))}
        users={users.map(u => ({ id: u.id, name: u.name, role: u.role }))}
        canManage={scope.role === 'OWNER' || scope.role === 'MANAGER'}
      />
    </div>
  );
}
