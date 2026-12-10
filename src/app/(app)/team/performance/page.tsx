import { EmptyState } from '@/app/components/EmptyState';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { daysBetween } from '@/lib/utils/date';

export const dynamic = 'force-dynamic';

export default async function PerformancePage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const team = await prisma.user.findMany({
    where: { farmId: scope.farmId, role: 'FARM_HAND', active: true },
    include: {
      attendance: { where: { date: { gte: thirtyDaysAgo } } },
      completedTasks: { where: { completedAt: { gte: thirtyDaysAgo } }, select: { id: true, dueAt: true, completedAt: true } },
      logs: { where: { date: { gte: thirtyDaysAgo } }, select: { id: true } },
    },
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl mx-auto">
      <div className="page-header">
        <div>
          <h1 className="page-title">Team Performance</h1>
          <p className="page-subtitle">Last 30 days overview for Farm Hands</p>
        </div>
      </div>

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead>
            <tr><th>Name</th><th className="text-right">Attendance</th><th className="text-right">Tasks Done</th><th className="text-right">Logs Submitted</th></tr>
          </thead>
          <tbody>
            {team.map(u => {
              const attendancePct = Math.round((u.attendance.length / 30) * 100);
              return (
                <tr key={u.id}>
                  <td className="font-medium text-slate-900">{u.name}</td>
                  <td className="text-right">{attendancePct}%</td>
                  <td className="text-right">{u.completedTasks.length}</td>
                  <td className="text-right">{u.logs.length}</td>
                </tr>
              );
            })}
{team.length === 0 && <tr><td colSpan={4} className="p-8"><EmptyState title="No farm hands" message="Active staff members will appear here." icon="👥" /></td></tr>}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}

