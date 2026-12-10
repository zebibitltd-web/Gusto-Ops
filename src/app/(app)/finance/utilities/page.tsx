import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { UtilitiesClient } from './UtilitiesClient';

export const dynamic = 'force-dynamic';

export default async function UtilitiesPage({ 
  searchParams 
}: { 
  searchParams: Promise<{ month?: string }> 
}) {
  const { month } = await searchParams;
  const scope = await getSessionScope();
  if (!scope) redirect('/login');
  if (scope.role === 'FARM_HAND') redirect('/dashboard');

  const selectedMonth = month || new Date().toISOString().slice(0, 7);

  const bills = await prisma.pondBill.findMany({
    where: { pond: { site: { farmId: scope.farmId } }, month: selectedMonth },
    include: { pond: { select: { code: true } }, batch: { select: { id: true } } },
    orderBy: [{ pond: { code: 'asc' } }, { type: 'asc' }],
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in">
      <div className="page-header">
        <div>
          <h1 className="page-title">Utilities & Billing</h1>
          <p className="page-subtitle">Generate and allocate monthly operational costs</p>
        </div>
      </div>
      <UtilitiesClient initialBills={bills} currentMonth={selectedMonth} />
    </div>
  );
}
