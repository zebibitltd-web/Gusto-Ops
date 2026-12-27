import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { BackButton } from '@/app/components/ui/BackButton';
import { MessagingLogClient } from './MessagingLogClient';
import { DEFAULT_KEEP_DAYS, MIN_KEEP_DAYS } from '@/lib/whatsapp/log-purge';

export const dynamic = 'force-dynamic';

export default async function MessagingLogPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role !== 'OWNER') redirect('/dashboard');

  const grouped = await prisma.whatsAppMessage.groupBy({ by: ['status'], where: { user: { farmId: scope.farmId } }, _count: { _all: true } });
  const counts = Object.fromEntries(grouped.map(g => [g.status, g._count._all]));

  return (
    <div className="space-y-6 max-w-3xl mx-auto animate-fade-in">
      <BackButton href="/admin" label="Admin" />
      <div className="page-header">
        <div>
          <h1 className="page-title">WhatsApp message log</h1>
          <p className="page-subtitle">Clear old delivered and failed messages. Messages still waiting to send are never removed.</p>
        </div>
      </div>
      <MessagingLogClient counts={counts} defaultDays={DEFAULT_KEEP_DAYS} minDays={MIN_KEEP_DAYS} />
    </div>
  );
}
