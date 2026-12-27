import { EmptyState } from '@/app/components/EmptyState';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function PerformancePage({ 
  searchParams 
}: { 
  searchParams: Promise<{ role?: string }> 
}) {
  const { role } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const selectedRole = role === 'MANAGER' ? 'MANAGER' : 'FARM_HAND';
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const team = await prisma.user.findMany({
    where: { farmId: scope.farmId, role: selectedRole, active: true },
    include: {
      attendance: { where: { date: { gte: thirtyDaysAgo } } },
      completedTasks: { 
        where: { completedAt: { gte: thirtyDaysAgo } }, 
        select: { id: true, createdAt: true, completedAt: true } 
      },
      logs: { where: { date: { gte: thirtyDaysAgo } }, select: { id: true, date: true, meal: true } },
      checks: { where: { checkedAt: { gte: thirtyDaysAgo } }, select: { id: true } },
      harvests: { where: { createdAt: { gte: thirtyDaysAgo } }, select: { id: true } },
      expenses: { where: { createdAt: { gte: thirtyDaysAgo } }, select: { id: true } },
    },
    orderBy: { name: 'asc' }
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-5xl mx-auto">
      <BackButton href="/dashboard" label="Dashboard" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Team Performance</h1>
          <p className="page-subtitle">Accountability and coaching dashboard (Last 30 Days)</p>
        </div>
      </div>

      {/* Role Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2 mb-4">
        <Link 
          href="/team/performance?role=FARM_HAND"
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${selectedRole === 'FARM_HAND' ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          Farm Hands
        </Link>
        <Link 
          href="/team/performance?role=MANAGER"
          className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${selectedRole === 'MANAGER' ? 'bg-teal-50 text-teal-700' : 'text-slate-600 hover:bg-slate-50'}`}
        >
          Management
        </Link>
      </div>

      {team.length === 0 ? (
        <div className="card p-8">
          <EmptyState title={`No ${selectedRole === 'MANAGER' ? 'managers' : 'farm hands'}`} message="Active staff members will appear here." icon="👥" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {team.map(u => {
            const attendancePct = Math.min(100, Math.round((u.attendance.length / 30) * 100));
            let avgTaskHrs = 0;
            if (u.completedTasks.length > 0) {
              const totalMs = u.completedTasks.reduce((sum, t) => {
                return sum + (new Date(t.completedAt!).getTime() - new Date(t.createdAt).getTime());
              }, 0);
              avgTaskHrs = Math.round(totalMs / (u.completedTasks.length * 3600000));
            }
            const dataEntries = u.checks.length + u.harvests.length + u.expenses.length;
            const initials = u.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();

            return (
              <div key={u.id} className="bg-white rounded-xl shadow-sm border border-slate-200 p-5 flex flex-col">
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-sm border border-slate-200">
                    {initials}
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 leading-tight">{u.name}</h3>
                    <p className="text-xs text-slate-500">{u.role.replace('_', ' ')}</p>
                  </div>
                </div>

                <div className="mb-4 space-y-2">
                  <div className="flex justify-between text-xs font-medium">
                    <span className="text-slate-600">Attendance</span>
                    <span className="text-slate-900">{attendancePct}%</span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                    <div className={`h-1.5 rounded-full ${attendancePct > 80 ? 'bg-emerald-500' : attendancePct > 50 ? 'bg-amber-400' : 'bg-rose-500'}`} style={{ width: `${attendancePct}%` }}></div>
                  </div>
                  <div className="text-xs text-slate-500 flex justify-between pt-1">
                    <span>Logs Submitted</span>
                    <strong className="text-slate-700">{u.logs.length}</strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 mt-auto">
                  <div className="text-center p-2 bg-slate-50 rounded-lg">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold mb-1">Tasks Done</div>
                    <div className="text-lg font-bold text-slate-900">{u.completedTasks.length}</div>
                  </div>
                  <div className="text-center p-2 bg-slate-50 rounded-lg">
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold mb-1">Avg. Turnaround</div>
                    <div className="text-lg font-bold text-slate-900">{avgTaskHrs > 0 ? `${avgTaskHrs}h` : '—'}</div>
                  </div>
                </div>

                <div className="mt-3 text-xs text-center text-slate-500 bg-sky-50 text-sky-800 py-1.5 rounded-md font-medium border border-sky-100">
                  {dataEntries} operations logged
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}