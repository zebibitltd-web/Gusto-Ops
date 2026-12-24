import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { TaskDetailClient } from './TaskDetailClient';
import { BackButton } from '@/app/components/ui/BackButton';

export default async function TaskDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const task = await prisma.task.findUnique({
    where: { id },
    include: { 
      site: true, 
      pond: true, 
      batch: true,
      assignedTo: true, 
      completedBy: true,
      createdBy: true
    }
  });

  if (!task || !scope.siteIds.includes(task.siteId)) notFound();

  const users = await prisma.user.findMany({ where: { farmId: scope.farmId, active: true }, orderBy: { name: 'asc' } });
  
  return (
    <div className="space-y-6 max-w-3xl mx-auto animate-fade-in">
      <BackButton href={"/tasks"} label="Tasks" />
      <div className="page-header">
        <div>
          <h1 className="page-title">{task.title}</h1>
          <p className="page-subtitle">
            {task.site.code} {task.pond ? `· Pond ${task.pond.code}` : ''} 
            <span className={`ml-2 badge ${task.status === 'COMPLETED' ? 'badge-success' : task.status === 'OVERDUE' ? 'badge-danger' : 'badge-warning'}`}>{task.status === 'PENDING_VERIFICATION' ? 'Pending Approval' : task.status.replace(/_/g, ' ')}</span>
          </p>
        </div>
      </div>
      
      <TaskDetailClient 
        task={{
          id: task.id, title: task.title, description: task.description,
          status: task.status, type: task.type, dueAt: task.dueAt.toISOString(),
          assignedToId: task.assignedToId, assignedToName: task.assignedTo?.name,
          completedByName: task.completedBy?.name, completedAt: task.completedAt?.toISOString(),
          notes: task.notes, createdByName: task.createdBy?.name
        }} 
        users={users.map(u => ({ id: u.id, name: u.name, role: u.role }))}
        role={scope.role}
      />
    </div>
  );
}
