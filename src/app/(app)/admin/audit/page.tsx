import { EmptyState } from '@/app/components/EmptyState';
import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function AuditLogPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role !== 'OWNER') redirect('/dashboard');

  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <BackButton href={"/admin"} label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">System Audit Log</h1>
          <p className="page-subtitle">Last 100 recorded actions across the farm</p>
        </div>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto w-full"><table className="data-table">
          <thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>User ID</th><th>Details</th></tr></thead>
          <tbody>
            {logs.map(l => (
              <tr key={l.id}>
                <td className="whitespace-nowrap text-xs text-slate-500">{new Date(l.createdAt).toLocaleString('en-GB')}</td>
                <td><span className={`badge ${l.action.includes('create') ? 'badge-success' : l.action.includes('delete') ? 'badge-danger' : 'badge-info'}`}>{l.action}</span></td>
                <td className="font-medium">{l.entity}</td>
                <td className="text-xs">{l.userId?.slice(0, 8) || 'System'}</td>
                <td className="text-xs text-slate-500 truncate max-w-xs">{l.afterJson ? JSON.stringify(l.afterJson).slice(0, 60) : '—'}</td>
              </tr>
            ))}
            
{logs.length === 0 && <tr><td colSpan={5} className="p-8"><EmptyState title="No audit logs" message="System activity will appear here." icon="📋" /></td></tr>}          </tbody>
        </table></div>
      </div>
    </div>
  );
}

