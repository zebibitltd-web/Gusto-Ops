import { prisma } from '@/lib/prisma';
import { getSessionScope } from '@/lib/sites';
import { AlertsList } from '@/app/components/AlertsList';
import { redirect } from 'next/navigation';

export default async function AlertsPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const alerts = await prisma.alert.findMany({
    where: {
      batch: { pond: { site: { id: { in: scope.siteIds } } } },
      acknowledgedAt: null,
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Alerts</h1>
          <p className="page-subtitle">{alerts.length} open alert{alerts.length !== 1 ? 's' : ''}</p>
        </div>
      </div>
      <div className="card p-5"><AlertsList alerts={alerts} /></div>
    </div>
  );
}
