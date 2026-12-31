import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { AlertsList } from '@/app/components/AlertsList';
import { redirect } from 'next/navigation';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function AlertsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const alerts = await prisma.alert.findMany({
    where: {
      acknowledgedAt: null,
      OR: [
        { batch: { pond: { site: { id: { in: scope.siteIds } } } } },
        { batchId: null, type: 'OVERDUE_RECEIVABLE' },
        { batchId: null, type: 'SYSTEM_CHECK', farmId: scope.farmId },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <BackButton href="/dashboard" label="Dashboard" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Alerts</h1>
          <p className="page-subtitle">
            {alerts.length} open alert{alerts.length !== 1 ? 's' : ''}
          </p>
        </div>
      </div>
      <div className="card p-5">
        <AlertsList alerts={alerts} allowAcknowledge />
      </div>
    </div>
  );
}
