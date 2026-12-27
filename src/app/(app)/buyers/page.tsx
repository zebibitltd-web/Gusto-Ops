import { getSessionScope } from '@/lib/sites';
import { prisma } from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { BuyersClient } from './BuyersClient';
import { BackButton } from '@/app/components/ui/BackButton';

export const dynamic = 'force-dynamic';

export default async function BuyersPage() {
  const scope = await getSessionScope();
  if (!scope) redirect('/login');

  const buyers = await prisma.buyer.findMany({
    where: { farmId: scope.farmId },
    include: { sales: { select: { totalAmount: true, paidAmount: true } } },
    orderBy: { name: 'asc' },
  });

  return (
    <div className="space-y-6 animate-fade-in max-w-4xl mx-auto">
      <BackButton href="/sales" label="Sales" />
      <div className="page-header">
        <div>
          <h1 className="page-title">Buyers</h1>
          <p className="page-subtitle">Manage customers and credit limits</p>
        </div>
      </div>
      <BuyersClient buyers={buyers} />
    </div>
  );
}
